"""Exercise the published stack with Chrome and real models on disposable volumes."""
import base64
import csv
import json
import os
import tempfile
import urllib.request
import wave
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

URL = os.environ.get('ROMAAI_TEST_URL', 'http://127.0.0.1:8095')
ROOT = Path(__file__).resolve().parents[1]


def verify(page, folder):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('response', lambda r: print(r.url, r.status, flush=True) if r.status >= 400 else None)
    page.set_default_timeout(30000)
    page.goto(URL)
    button = lambda name: page.get_by_role('button', name=name, exact=True)

    def call(path, action):
        with page.expect_response(URL + '/api/' + path, timeout=360000) as event:
            action()
        response = event.value
        result = response.json()
        assert response.ok, (path, response.status, result.get('error'))
        return result

    button('Зоотовары').click()
    button('Учебный пример').click()
    page.get_by_text('Обработано 240').wait_for(timeout=90000)
    for count in ['115', '57', '68']:
        page.get_by_text(count, exact=True).first.wait_for()
    with page.expect_download() as download:
        button('Экспорт CSV').click()
    with download.value.path().open(encoding='utf-8-sig', newline='') as exported:
        rows = list(csv.reader(exported, delimiter=';'))
        assert len(rows) == 241 and 'OZ-SYN-' in str(rows[1])
    page.reload()
    page.get_by_text('Восстановлены каталоги').wait_for()
    print('::notice::Products: 240 rows, 115/57/68, exported CSV, restored session', flush=True)

    button('Chat').click()
    page.get_by_label('Сообщение для Chat').fill('Как расшифровывается КНИТУ? Назови полное название вуза.')
    answer = call('chat', button('Отправить').click)
    assert 'knrtu.md' in answer['sources'] and 'технологич' in answer['answer'].lower(), answer
    page.locator('article.assistant').get_by_text('knrtu.md', exact=False).wait_for()
    print('::notice::Chat: Qwen + knrtu.md', answer['answer'][:140], flush=True)

    button('Voice').click()
    orb = page.locator('.voice-orb')
    orb.click()
    page.get_by_text('Слушаю…', exact=False).wait_for()
    page.wait_for_timeout(duration + 200)
    with page.expect_response(URL + '/api/speak', timeout=420000) as speech:
        with page.expect_response(URL + '/api/chat', timeout=380000) as chat:
            transcript = call('transcribe', orb.click)
            recognized = transcript['text'].lower()
            if 'казан' not in recognized or 'город' not in recognized:
                errors.append(f'Unexpected transcription: {transcript}')
        assert chat.value.ok and chat.value.json()['answer'], chat.value.status
    assert speech.value.ok and len(speech.value.json()['audioBase64']) > 5000
    page.get_by_text('Готово. Нажмите круг', exact=False).wait_for(timeout=180000)
    print('::notice::Voice: recorded, recognized, answered, played', transcript, flush=True)

    button('Foto').click()
    page.locator('input[type=file]').set_input_files(folder / 'portrait.jpg')
    photo = call('vision', button('Найти объекты').click)
    assert any(d['label'] == 'person' for d in photo['detections']), photo['detections']
    page.wait_for_function("document.querySelector('img.annotated')?.naturalWidth > 100")
    print('::notice::Foto: detected person, decoded annotated image', flush=True)

    button('Video').click()
    page.locator('input[type=file]').set_input_files(folder / 'portrait.jpg')
    page.locator('#video-text').fill('Добрый день!')
    for mode in ['text', 'recording']:
        if mode == 'recording':
            page.locator('#video-text').fill('')
            button('Записать голос').click()
            button('Остановить запись').wait_for()
            page.wait_for_timeout(2200)
            button('Остановить запись').click()
        previous = page.locator('video').get_attribute('src') if page.locator('video').count() else None
        result = call('video', button('Создать Video').click)
        assert result['mimeType'] == 'video/mp4'
        page.wait_for_function("""old => {
            const v = document.querySelector('video')
            return v && v.src !== old && v.readyState >= 2 && v.videoWidth > 100 && v.duration > 0.3
        }""", arg=previous)
        page.locator('video').evaluate('v => v.play()')
        page.wait_for_function("""() => {
            const v = document.querySelector('video')
            return v.currentTime > .2 && v.webkitAudioDecodedByteCount > 0
        }""")
        print('::notice::Video:', mode, 'played MP4 with sound', len(result['videoBase64']), flush=True)

    button('Settings').click()
    page.get_by_role('heading', name='Settings').wait_for()
    page.get_by_text('Все сервисы подключены', exact=False).wait_for()
    print('::notice::Settings: visible', flush=True)
    assert not errors, errors


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as work, sync_playwright() as pw:
        directory = Path(work)
        # Reuse the input portrait in the existing lab screenshot.
        with Image.open(ROOT / 'docs/labs/assets/video-result.jpg') as screenshot:
            screenshot.crop((802, 24, 1048, 430)).save(directory / 'portrait.jpg')
        question = json.dumps({'text': 'Скажи, пожалуйста, где находится город Казань?'}).encode()
        request = urllib.request.Request(URL + '/api/speak', question, {'Content-Type': 'application/json'})
        wav = directory / 'input.wav'
        with urllib.request.urlopen(request, timeout=120) as response:
            wav.write_bytes(base64.b64decode(json.load(response)['audioBase64']))
        with wave.open(str(wav)) as stream:
            duration = round(stream.getnframes() * 1000 / stream.getframerate())
            assert duration > 1000
        browser = pw.chromium.launch(channel=os.getenv('ROMAAI_BROWSER', 'chrome'), args=[
            '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
            f'--use-file-for-fake-audio-capture={wav}',
        ])
        try:
            verify(browser.new_page(), directory)
        except Exception as exc:
            print('::error::' + (str(exc) or type(exc).__name__).splitlines()[0][:400], flush=True)
            raise
        finally:
            browser.close()
