"""Shared retrieval for the browser chat and voice routes."""
import hashlib
import json
import os

import psycopg

DATABASE = os.environ['ROMAAI_RAG_DB']
EMBED_MODEL = 'qwen3-embedding:4b'
CHAT_MODEL = 'qwen2.5:3b'


def embed(post, texts):
    response = post('http://ollama:11434/api/embed', {
        'model': EMBED_MODEL, 'input': texts, 'keep_alive': 0,
    })
    vectors = response['embeddings']
    if len(vectors) != len(texts) or any(len(v) != 2560 for v in vectors):
        raise ValueError('Неожиданный размер вектора Qwen.')
    return [json.dumps(v, allow_nan=False) for v in vectors]


class Knowledge:
    def __init__(self, path, post):
        self.post = post
        docs = {f.name: f.read_text(encoding='utf-8') for f in sorted(path.glob('*.md'))}
        if not docs:
            raise RuntimeError('Empty knowledge directory')
        self.sources = list(docs)
        with psycopg.connect(DATABASE) as db:
            db.execute('CREATE EXTENSION IF NOT EXISTS vector')
            db.execute("""CREATE TABLE IF NOT EXISTS romaai_knowledge (
                source text PRIMARY KEY, digest text NOT NULL,
                body text NOT NULL, embedding vector(2560) NOT NULL)""")
            existing = dict(db.execute('SELECT source, digest FROM romaai_knowledge').fetchall())
        changed = []
        for source, body in docs.items():
            digest = hashlib.sha256((EMBED_MODEL + body).encode()).hexdigest()
            if existing.get(source) != digest:
                changed.append((source, digest, body))
        if changed:
            vectors = embed(post, [row[2] for row in changed])
            with psycopg.connect(DATABASE) as db:
                for row, vector in zip(changed, vectors):
                    db.execute("""INSERT INTO romaai_knowledge VALUES (%s, %s, %s, %s::vector)
                        ON CONFLICT (source) DO UPDATE SET digest = excluded.digest,
                        body = excluded.body, embedding = excluded.embedding""", (*row, vector))
        print(f'Knowledge ready: {len(docs)} documents, {len(changed)} updated', flush=True)

    def prepare(self, messages, voice):
        history = [{'role': m['role'], 'content': m['content'][:3000]} for m in messages[-6:]
                   if m.get('role') in ('user', 'assistant') and isinstance(m.get('content'), str)]
        if not history or history[-1]['role'] != 'user':
            raise ValueError('Введите вопрос.')
        query = history[-1]['content']
        vector, = embed(self.post, ['Instruct: Retrieve relevant documents for this query\nQuery: ' + query])
        with psycopg.connect(DATABASE) as db:
            source, body = db.execute("""SELECT source, body FROM romaai_knowledge
                WHERE source = ANY(%s) ORDER BY embedding <=> %s::vector LIMIT 1""",
                (self.sources, vector)).fetchone()
        prompt = 'Отвечай по-русски. Используй справку, только если она относится к вопросу.'
        if voice:
            prompt += ' Ответь кратко, одним или двумя предложениями без разметки и ссылок.'
        context = {'role': 'system', 'content': prompt + '\nСправка:\n' + body}
        return {'model': CHAT_MODEL, 'messages': [context, *history], 'stream': False,
                'max_tokens': 160 if voice else 600}, [source]
