"""Облачный PaddleOCR-VL. Каждый запрос обслуживает один шаг фоновой задачи."""
import json
import time
from urllib.parse import quote, urlsplit

import requests
from django.conf import settings


JOB_URL = 'https://paddleocr.aistudio-app.com/api/v2/ocr/jobs'
MODEL = 'PaddleOCR-VL-1.8'
MAX_RESULT_BYTES = 8 * 1024 * 1024
MAX_TEXT_LENGTH = 200_000


class PaddleOcrError(Exception):
    pass


class PaddleQueueFull(PaddleOcrError):
    pass


def request_json(method, url, **kwargs):
    if not settings.PADDLE_OCR_TOKEN:
        raise PaddleOcrError('На сервере не настроен токен PaddleOCR')
    try:
        response = requests.request(method, url, headers={'Authorization': f'bearer {settings.PADDLE_OCR_TOKEN}'},
                                    timeout=(6, 18), allow_redirects=False, **kwargs)
        if response.status_code in (401, 403):
            raise PaddleOcrError('PaddleOCR отклонил токен или доступ к модели')
        if response.status_code == 429:
            raise PaddleOcrError('Достигнут лимит PaddleOCR. Попробуйте позже.')
        if response.status_code == 400:
            try:
                queue_full = response.json().get('code') == 10010
            except (ValueError, AttributeError):
                queue_full = False
            if queue_full:
                raise PaddleQueueFull('Очередь PaddleOCR заполнена. Попробуйте позже.')
        if not 200 <= response.status_code < 300:
            raise PaddleOcrError(f'PaddleOCR ответил HTTP {response.status_code}')
        return response.json()['data']
    except (requests.RequestException, ValueError, KeyError, TypeError) as error:
        raise PaddleOcrError('Не удалось получить ответ от PaddleOCR') from error


def submit_image(jpeg):
    options = {'useDocOrientationClassify': False, 'useDocUnwarping': False, 'useChartRecognition': False}
    for delay in (2, 4, 0):
        try:
            result = request_json('POST', JOB_URL, files={'file': ('task.jpg', jpeg, 'image/jpeg')},
                                  data={'model': MODEL, 'optionalPayload': json.dumps(options)})
            break
        except PaddleQueueFull:
            if not delay:
                raise
            time.sleep(delay)
    job = result.get('jobId') if isinstance(result, dict) else None
    if not isinstance(job, str) or not job or len(job) > 160:
        raise PaddleOcrError('PaddleOCR не вернул номер обработки')
    return job


def read_markdown(url):
    if not isinstance(url, str) or urlsplit(url).scheme != 'https':
        raise PaddleOcrError('PaddleOCR не вернул HTTPS-ссылку на результат')
    try:
        with requests.get(url, timeout=(6, 18), stream=True, allow_redirects=False) as response:
            if not 200 <= response.status_code < 300:
                raise PaddleOcrError('Не удалось скачать результат PaddleOCR')
            data = bytearray()
            for block in response.iter_content(chunk_size=65536):
                data.extend(block)
                if len(data) > MAX_RESULT_BYTES:
                    raise PaddleOcrError('Ответ PaddleOCR слишком большой')
        pages = [page['markdown']['text'] for line in data.decode('utf-8-sig').splitlines() if line.strip()
                 for page in json.loads(line)['result']['layoutParsingResults']]
        text = '\n\n'.join(pages).strip()
        if len(text) > MAX_TEXT_LENGTH:
            raise PaddleOcrError('Распознанный текст PaddleOCR слишком длинный')
        return text
    except (requests.RequestException, ValueError, KeyError, TypeError) as error:
        raise PaddleOcrError('Не удалось прочитать результат PaddleOCR') from error


def poll_job(job):
    data = request_json('GET', f'{JOB_URL}/{quote(job, safe="")}')
    state = data.get('state') if isinstance(data, dict) else None
    if state in ('pending', 'running'):
        return {'state': state}
    if state == 'done' and isinstance(data.get('resultUrl'), dict):
        return {'state': state, 'ocr_text': read_markdown(data['resultUrl'].get('jsonUrl'))}
    raise PaddleOcrError('PaddleOCR не смог завершить распознавание')
