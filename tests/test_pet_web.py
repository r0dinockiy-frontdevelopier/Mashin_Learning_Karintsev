"""HTTP integration checks for the container demonstration."""
import base64
import json
import tempfile
import threading
import unittest
from unittest.mock import patch
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from pet_web_server import make_server


class WebTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.static = Path(self.tmp.name) / 'static'
        self.static.mkdir()
        (self.static / 'index.html').write_text('RomaAI', encoding='utf-8')
        self.server = make_server('127.0.0.1', 0, self.static, Path(self.tmp.name) / 'data')
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f'http://127.0.0.1:{self.server.server_port}'

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.tmp.cleanup()

    def call(self, body=None, route='/api/pet', origin=None):
        headers = {'Content-Type': 'application/json'}
        if origin:
            headers['Origin'] = origin
        data = json.dumps(body).encode() if body is not None else None
        with urlopen(Request(self.url + route, data=data, headers=headers), timeout=80) as r:
            return json.load(r)

    def test_speak_route_passes_audio_to_browser(self):
        with patch('pet_web_server.proxy_audio', return_value=b'RIFF-audio') as synthesize:
            result = self.call({'text': 'Добрый день'}, '/api/speak')
            self.assertEqual(base64.b64decode(result['audioBase64']), b'RIFF-audio')
            self.assertEqual(synthesize.call_args.args[1], {'text': 'Добрый день'})

    def test_demo_match_export_and_saved_decision(self):
        self.assertTrue(self.call(route='/health')['ready'])
        demo = self.call({'action': 'demo'})
        self.assertEqual([len(demo[s]['products']) for s in ['left', 'right']], [240, 256])
        result = self.call({'action': 'match', 'left': demo['left']['products'], 'right': demo['right']['products']})
        self.assertEqual(result['summary'], {'match': 115, 'review': 57, 'unmatched': 68})
        result['rows'][0]['status'] = 'accepted'
        state = {'version': 1, **demo, 'result': result}
        self.call({'action': 'session:set', 'state': state})
        self.assertEqual(self.call({'action': 'session:get'}), state)
        self.assertEqual(json.loads((Path(self.tmp.name) / 'data/session.json').read_text(encoding='utf-8')), state)
        csv = self.call({'action': 'export', 'rows': result['rows']})['csv']
        self.assertEqual(len(csv.strip().splitlines()), 241)

    def test_import_and_invalid_input(self):
        data = base64.b64encode('id,title\n1,Корм для кошек 1 кг'.encode()).decode()
        catalog = self.call({'action': 'import', 'filename': 'test.csv', 'data': data})
        self.assertEqual(len(catalog['products']), 1)
        for request in [{'action': 'unknown'}, {'action': 'import', 'filename': 'bad.csv', 'data': '??'}, {'action': 'session:set', 'state': {'version': 99}}]:
            with self.assertRaises(HTTPError) as caught:
                self.call(request)
            self.assertEqual(caught.exception.code, 400)
        with self.assertRaises(HTTPError) as caught:
            self.call({'action': 'status'}, origin='https://unrelated.example')
        self.assertEqual(caught.exception.code, 403)


if __name__ == '__main__':
    unittest.main()
