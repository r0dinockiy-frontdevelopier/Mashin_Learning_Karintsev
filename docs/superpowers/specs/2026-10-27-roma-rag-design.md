# RomaWebUI Knowledge Assistant Design

## Intent

RomaWebUI must open one local Qwen chat that always has access to a curated Russian knowledge base about KNRTU, Kazan landmarks and Udmurtia. The interface must not offer a model picker.

## Root Cause

The existing custom Qwen model has no knowledge collection attached. Open WebUI currently stores vectors in Chroma with the default English-oriented embedding model, while the available Ollama embedding model is qwen3-embedding:4b. The running PostgreSQL server does not yet have the pgvector extension enabled.

## Chosen Approach

Use the existing local PostgreSQL instance as Open WebUI's pgvector backend; enable its vector extension, switch embeddings to Ollama qwen3-embedding:4b, and re-index a single curated knowledge collection. Keep qwen3.5:latest as the one chat model, attach the collection to its custom RomaWebUI model configuration, make it the default, and hide model selection in the embedded desktop UI.

## Constraints

- Bind the service to loopback only and keep authentication disabled only for the local desktop path.
- Preserve existing chats and the current knowledge base until a replacement has been successfully indexed.
- Source factual content from official or primary public sources and retain source URLs in the knowledge documents.
- Verify retrieval with representative questions from all three topics and an out-of-scope question.

## Non Goals

- Do not fine-tune model weights: the task is knowledge retrieval, not supervised training.
- Do not expose or print database credentials, tokens, or session secrets.
