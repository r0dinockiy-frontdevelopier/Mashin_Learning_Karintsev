"""Serve the existing product workspace and bounded local Python worker."""
import json
import os
import subprocess
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
LIMIT = 24 * 1024 * 1024
ACTIONS = {'status', 'demo', 'import', 'match', 'export'}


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
            if self.path != '/api/pet':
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
                action = request.get('action')
                if action == 'session:get':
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
                        import base64
                        assets = ROOT / 'scripts/pet_matching/assets/marketplaces'
                        value = {side: run_worker({'action': 'import', 'filename': name, 'data': base64.b64encode((assets / name).read_bytes()).decode()})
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
    server = make_server('0.0.0.0', int(os.environ.get('PORT', '8080')),
                         ROOT / 'dist-web', os.environ.get('ROMAAI_DATA_DIR', '/data'))
    print(f'RomaAI: http://0.0.0.0:{server.server_port}', flush=True)
    server.serve_forever()
