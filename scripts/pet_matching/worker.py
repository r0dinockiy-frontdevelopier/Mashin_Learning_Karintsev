"""One bounded stdin/stdout JSON request per process; no listener or remote API."""
import base64
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pet_matching.core import ASSETS, load_catalog, load_model, match_catalogs, export_csv


def dispatch(request):
    action = request.get('action')
    if action == 'status':
        model = load_model()
        return {'ready': True, 'version': model['version'], 'threshold': model['threshold'], 'evaluation': model['evaluation']}
    if action == 'demo':
        return {'left': load_catalog((ASSETS / 'catalog-a.csv').read_bytes(), 'Учебный каталог A.csv'),
                'right': load_catalog((ASSETS / 'catalog-b.csv').read_bytes(), 'Учебный каталог B.csv')}
    if action == 'import':
        return load_catalog(base64.b64decode(request['data'], validate=True), request['filename'])
    if action == 'match':
        return match_catalogs(request['left'], request['right'], load_model())
    if action == 'export':
        return {'csv': export_csv(request['rows'])}
    raise ValueError('Неизвестное действие модуля сопоставления.')


if __name__ == '__main__':
    try:
        raw = sys.stdin.buffer.read(32 * 1024 * 1024 + 1)
        if len(raw) > 32 * 1024 * 1024:
            raise ValueError('Запрос слишком велик.')
        result = dispatch(json.loads(raw))
        print(json.dumps({'ok': True, 'result': result}, ensure_ascii=False, allow_nan=False))
    except Exception as error:
        print(json.dumps({'ok': False, 'error': str(error)}, ensure_ascii=False))
        sys.exit(1)
