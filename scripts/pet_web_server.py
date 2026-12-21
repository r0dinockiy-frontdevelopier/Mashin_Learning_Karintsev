"""Serve the existing product workspace and bounded local Python worker."""
import json
import os
import subprocess
import sys
import threading
import base64
import mimetypes
import urllib.error
import urllib.request
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
CATALOGS = Path(os.environ.get('ROMAAI_CATALOG_DIR', str(ROOT)))
LIMIT = 24 * 1024 * 1024
ACTIONS = {'status', 'demo', 'import', 'match', 'export'}
CHAT_BASE_URL = os.environ.get('ROMAAI_CHAT_URL', 'http://127.0.0.1:8080').rstrip('/')
VISION_BASE_URL = os.environ.get('ROMAAI_VISION_URL', 'http://127.0.0.1:8092').rstrip('/')
VIDEO_BASE_URL = os.environ.get('ROMAAI_VIDEO_URL', 'http://127.0.0.1:8094').rstrip('/')
VOICE_BASE_URL = os.environ.get('ROMAAI_VOICE_URL', 'http://127.0.0.1:8093').rstrip('/')
TTS_BASE_URL = os.environ.get('ROMAAI_TTS_URL', 'http://127.0.0.1:8091').rstrip('/')
PROXY_TIMEOUT = int(os.environ.get('ROMAAI_PROXY_TIMEOUT', '45'))
chat_token = None
knowledge = None


def proxy_json(url, payload):
    raw = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    request = urllib.request.Request(url, data=raw, headers={'Content-Type': 'application/json'}, method='POST')
    with urllib.request.urlopen(request, timeout=PROXY_TIMEOUT) as response:
        return json.loads(response.read().decode('utf-8'))


def chat_headers():
    global chat_token
    if not chat_token:
        session = proxy_json(f'{CHAT_BASE_URL}/api/v1/auths/signin', {'email': 'admin@localhost', 'password': 'admin'})
        chat_token = session.get('token') if isinstance(session, dict) else None
    if not chat_token:
        raise RuntimeError('Open WebUI signin failed')
    return {'Content-Type': 'application/json', 'Authorization': f'Bearer {chat_token}'}


def proxy_chat(payload, retry=True):
    global chat_token
    headers = chat_headers()
    raw = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    request = urllib.request.Request(f'{CHAT_BASE_URL}/api/chat/completions', data=raw, headers=headers, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=PROXY_TIMEOUT) as response:
            return json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError as error:
        if error.code == 401 and retry:
            chat_token = None
            return proxy_chat(payload, False)
        raise


def multipart(parts):
    boundary = f'----RomaAI{uuid.uuid4().hex}'
    chunks = []
    for name, value, content_type, filename in parts:
        chunks.append(f'--{boundary}\r\n'.encode())
        disposition = f'Content-Disposition: form-data; name="{name}"'
        if filename:
            disposition += f'; filename="{filename}"'
        chunks.append((disposition + '\r\n').encode())
        if content_type:
            chunks.append(f'Content-Type: {content_type}\r\n'.encode())
        chunks.append(b'\r\n')
        chunks.append(value if isinstance(value, bytes) else str(value).encode())
        chunks.append(b'\r\n')
    chunks.append(f'--{boundary}--\r\n'.encode())
    return boundary, b''.join(chunks)


def proxy_multipart(url, parts, accept_json=True, timeout=None):
    boundary, body = multipart(parts)
    request = urllib.request.Request(
        url,
        data=body,
        headers={'Content-Type': f'multipart/form-data; boundary={boundary}'},
        method='POST',
    )
    with urllib.request.urlopen(request, timeout=timeout or PROXY_TIMEOUT) as response:
        raw = response.read()
        if accept_json:
            return json.loads(raw.decode('utf-8'))
        return {'videoBase64': base64.b64encode(raw).decode('ascii'), 'mimeType': response.headers.get_content_type()}


def proxy_audio(url, payload):
    raw = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    request = urllib.request.Request(url, data=raw, headers={'Content-Type': 'application/json'}, method='POST')
    with urllib.request.urlopen(request, timeout=PROXY_TIMEOUT) as response:
        audio = response.read()
        if not audio:
            raise ValueError('Сервис озвучки вернул пустое аудио.')
        return audio


def proxy_transcription(payload, filename, mime_type):
    value = proxy_multipart(f'{VOICE_BASE_URL}/transcribe', [('file', payload, mime_type, filename)])
    text = value.get('text') if isinstance(value, dict) else None
    if not isinstance(text, str) or not text.strip():
        raise ValueError('Сервис распознавания вернул пустой текст.')
    return {'text': text.strip()}


def proxy_error(error, route):
    service = {'/api/transcribe': 'Whisper', '/api/speak': 'Piper', '/api/chat': 'Chat / RAG',
               '/api/vision': 'YOLO', '/api/video': 'Video'}.get(route, 'RomaAI')
    print(f'{service}: {type(error).__name__}', file=sys.stderr, flush=True)
    if isinstance(error, TimeoutError):
        return f'{service} не ответил вовремя. Попробуйте ещё раз.'
    if isinstance(error, urllib.error.HTTPError):
        try:
            detail = json.loads(error.read().decode('utf-8')).get('detail')
        except Exception:
            detail = None
        if isinstance(detail, str) and service not in ('Chat / RAG', 'RomaAI'):
            return detail[:250]
        return f'{service} вернул HTTP {error.code}. Проверьте журнал Docker.'
    return f'Нет соединения с {service}. Проверьте состояние контейнеров Docker.'


def run_worker(request):
    result = subprocess.run(
        [sys.executable, str(ROOT / 'scripts/pet_matching/worker.py')],
        input=json.dumps(request, ensure_ascii=False).encode(), capture_output=True,
        timeout=65, env={**os.environ, 'PYTHONIOENCODING': 'utf-8', 'OPENBLAS_NUM_THREADS': '1', 'OMP_NUM_THREADS': '1'},
    )
    payload = json.loads(result.stdout)
    if not payload.get('ok'):
        raise ValueError(payload.get('error', 'Ошибка сопоставления.'))
    return payload['result']


def make_server(host, port, static_dir, data_dir):
    data_dir = Path(data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    session_file = data_dir / 'session.json'
    lock = threading.Lock()
    slots = threading.BoundedSemaphore(2)

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(static_dir), **kwargs)

        def json_response(self, value, status=200):
            raw = json.dumps(value, ensure_ascii=False, allow_nan=False).encode()
            self.send_response(status)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(raw)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if self.path == '/health':
                try:
                    self.json_response(run_worker({'action': 'status'}))
                except Exception:
                    self.json_response({'ready': False}, 503)
            elif self.path.startswith('/api/'):
                self.json_response({'error': 'Маршрут не найден.'}, 404)
            else:
                super().do_GET()

        def do_POST(self):
            if self.path not in {'/api/pet', '/api/chat', '/api/vision', '/api/video', '/api/transcribe', '/api/speak'}:
                self.json_response({'error': 'Маршрут не найден.'}, 404)
                return
            origin = self.headers.get('Origin')
            if origin and urlparse(origin).netloc != self.headers.get('Host'):
                self.json_response({'error': 'Недопустимый источник запроса.'}, 403)
                return
            if not slots.acquire(blocking=False):
                self.json_response({'error': 'Обработка уже выполняется. Повторите позже.'}, 429)
                return
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 < length <= LIMIT:
                    self.json_response({'error': 'Запрос должен быть не больше 24 МБ.'}, 413)
                    self.close_connection = True
                    return
                request = json.loads(self.rfile.read(length))
                if not isinstance(request, dict):
                    raise ValueError('Ожидается объект JSON.')
                if self.path == '/api/chat':
                    model_request = {
                        'model': request.get('model', 'Qwen'),
                        'messages': request.get('messages', []),
                        'stream': False,
                    }
                    try:
                        sources = []
                        if knowledge:
                            model_request, sources = knowledge.prepare(model_request['messages'], request.get('voice'))
                        upstream = proxy_chat(model_request)
                        answer = upstream.get('choices', [{}])[0].get('message', {}).get('content', '')
                        if not answer:
                            raise ValueError('Модель не вернула текст ответа.')
                        value = {'answer': answer, 'sources': sources}
                    except Exception as error:
                        self.json_response({'error': proxy_error(error, self.path)}, 503)
                        return
                elif self.path == '/api/vision':
                    payload = base64.b64decode(request.get('dataBase64', ''), validate=True)
                    filename = request.get('filename') or 'image.jpg'
                    mime_type = request.get('mimeType') or mimetypes.guess_type(filename)[0] or 'image/jpeg'
                    try:
                        value = proxy_multipart(
                            f'{VISION_BASE_URL}/detect',
                            [('image', payload, mime_type, filename)],
                        )
                    except Exception as error:
                        self.json_response({'error': proxy_error(error, self.path)}, 503)
                        return
                elif self.path == '/api/transcribe':
                    payload = base64.b64decode(request.get('dataBase64', ''), validate=True)
                    if not payload:
                        raise ValueError('Аудиозапись пустая.')
                    filename = request.get('filename') or 'voice.webm'
                    mime_type = request.get('mimeType') or mimetypes.guess_type(filename)[0] or 'audio/webm'
                    try:
                        value = proxy_transcription(payload, filename, mime_type)
                    except Exception as error:
                        self.json_response({'error': proxy_error(error, self.path)}, 503)
                        return
                elif self.path == '/api/speak':
                    try:
                        audio = proxy_audio(f'{TTS_BASE_URL}/speak', {'text': request.get('text', '')})
                        value = {'audioBase64': base64.b64encode(audio).decode('ascii')}
                    except Exception as error:
                        self.json_response({'error': proxy_error(error, self.path)}, 503)
                        return
                elif self.path == '/api/video':
                    image = base64.b64decode(request.get('imageBase64', ''), validate=True)
                    text = str(request.get('text', '')).strip()
                    audio_value = request.get('audioBase64', '')
                    audio = base64.b64decode(audio_value, validate=True)
                    filename = request.get('filename') or 'portrait.jpg'
                    if not audio:
                        if not text:
                            raise ValueError('Для видео нужен текст или записанное аудио.')
                        try:
                            audio = proxy_audio(f'{TTS_BASE_URL}/speak', {'text': text})
                        except Exception as error:
                            self.json_response({'error': proxy_error(error, self.path)}, 503)
                            return
                    try:
                        value = proxy_multipart(
                            f'{VIDEO_BASE_URL}/generate',
                            [
                                ('image', image, request.get('mimeType') or 'image/jpeg', filename),
                                ('audio', audio, request.get('audioType') or 'audio/wav', 'speech.wav'),
                                ('text', text, None, None),
                            ],
                            accept_json=False,
                            timeout=max(PROXY_TIMEOUT, 300),
                        )
                    except Exception as error:
                        self.json_response({'error': proxy_error(error, self.path)}, 503)
                        return
                elif self.path != '/api/pet':
                    self.json_response({'error': 'Маршрут не найден.'}, 404)
                    return
                action = request.get('action')
                if self.path != '/api/pet':
                    pass
                elif action == 'session:get':
                    with lock:
                        value = json.loads(session_file.read_text(encoding='utf-8')) if session_file.exists() else None
                elif action == 'session:set':
                    value = request.get('state')
                    if not isinstance(value, dict) or value.get('version') != 1 or not {'left', 'right', 'result'} <= value.keys():
                        raise ValueError('Некорректная сессия.')
                    with lock:
                        temporary = session_file.with_suffix('.tmp')
                        temporary.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False), encoding='utf-8')
                        temporary.replace(session_file)
                    value = {'saved': True}
                elif action in ACTIONS:
                    if action == 'demo':
                        value = {side: run_worker({'action': 'import', 'filename': name, 'data': base64.b64encode((CATALOGS / name).read_bytes()).decode()})
                                 for side, name in [('left', 'ozon-synthetic.csv'), ('right', 'wb-synthetic.csv')]}
                    else:
                        value = run_worker(request)
                else:
                    raise ValueError('Неизвестное действие.')
                self.json_response(value)
            except subprocess.TimeoutExpired:
                self.json_response({'error': 'Превышено время обработки каталога.'}, 504)
            except (ValueError, KeyError, TypeError) as error:
                self.json_response({'error': str(error)}, 400)
            except Exception as error:
                self.log_error('Request failed: %s', type(error).__name__)
                self.json_response({'error': 'Не удалось обработать запрос. Проверьте журнал контейнера.'}, 500)
            finally:
                slots.release()

    return ThreadingHTTPServer((host, port), Handler)


if __name__ == '__main__':
    if os.environ.get('ROMAAI_RAG_DB'):
        from docker_rag import CHAT_MODEL, Knowledge
        models = urllib.request.Request(f'{CHAT_BASE_URL}/api/models', headers=chat_headers())
        with urllib.request.urlopen(models, timeout=PROXY_TIMEOUT) as response:
            if CHAT_MODEL not in {m['id'] for m in json.load(response)['data']}:
                raise RuntimeError(f'Open WebUI does not see {CHAT_MODEL}')
        knowledge = Knowledge(CATALOGS / 'knowledge', proxy_json)
    server = make_server('0.0.0.0', int(os.environ.get('PORT', '8080')),
                         ROOT / 'dist-web', os.environ.get('ROMAAI_DATA_DIR', '/data'))
    print(f'RomaAI: http://0.0.0.0:{server.server_port}', flush=True)
    server.serve_forever()
