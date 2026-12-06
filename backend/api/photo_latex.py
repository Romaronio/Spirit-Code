"""Фото задания → LaTeX в стиле Spirit Code.

1. Tesseract переписывает текст с картинки — он точно передаёт числа и слова.
2. GigaChat получает уже готовый текст и только оформляет его: \\zadacha{N},
   жирные команды, переменные в $...$. Картинку модели не показываем — по фото
   она путала числа и «Направо/Налево».
3. Числа из текста Tesseract сравниваются с числами в LaTeX: если модель
   что-то потеряла или добавила, учитель видит предупреждение.

Настройки (переменные окружения): GIGACHAT_AUTH_KEY — ключ из кабинета
developers.sber.ru, GIGACHAT_SCOPE, GIGACHAT_MODEL. Сертификат GigaChat выдан
удостоверяющим центром Минцифры, его корневой сертификат лежит в certs/.
"""
import base64
import io
import json
import re
import ssl
import subprocess
import threading
import time
import uuid
from collections import Counter
from urllib import request as urlrequest
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode

from django.conf import settings
from PIL import Image, ImageOps, UnidentifiedImageError

OAUTH_URL = 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth'
CHAT_URL = 'https://gigachat.devices.sberbank.ru/api/v1/chat/completions'
YANDEX_OCR_URL = 'https://ocr.api.cloud.yandex.net/ocr/v1/recognizeText'

# Фото с телефона уменьшаем: на 12 Мп Tesseract работает в разы дольше, а точнее не становится
MAX_IMAGE_SIDE = 3000
OCR_TIMEOUT = 60
GIGACHAT_TIMEOUT = 38
GIGACHAT_AUTH_TIMEOUT = 7
YANDEX_OCR_TIMEOUT = 12

PROMPT = r"""Ниже текст задания, распознанный с фото программой OCR. Оформи его в LaTeX для платформы Spirit Code.
Правила:
- Выведи ТОЛЬКО тело документа, без преамбулы и \begin{document}. Без пояснений, без ```.
- Начни строкой \zadacha{NUM}.
- Текст сохраняй дословно. НЕ меняй числа, названия команд, слова «Направо/Налево», «по/против часовой» — даже если кажется, что там ошибка. Исправляй только явные ошибки распознавания: русская буква вместо латинской переменной (п, л → n; т → m; К → k), «Ha» вместо «на». Буквы-переменные не заменяй на другие: если в тексте S — пиши $S$.
- Одиночные латинские буквы-переменные (n, m, k, S, x …) оформляй как $n$. Формулы — в $...$. Обычные слова и названия команд в $...$ не заключай. Слова с номерами вроде «Команда1 Команда2 … КомандаS» пиши обычным текстом как есть — без $, без индексов, без \dots.
- Названия команд исполнителя в описании (например «Поднять хвост», «Вперёд n») и строки алгоритма выделяй \textbf{...}.
- Строки алгоритма, программы или кода переноси так же, как в исходном тексте: одна строка исходника — одна строка, в конце строки \\ . Не разбивай строку на отдельные команды.
- Дефис между словами, означающий тире, заменяй на «—».
- Абзацы разделяй пустой строкой. Указания авторов задач (например «(Л. Шастин)») удаляй.

Текст:
"""


class PhotoLatexError(Exception):
    """Ошибка, текст которой можно показать учителю"""


DOCX_TASK_RULES = r"""- На фото может быть несколько самостоятельных задач. Начинай каждую с отдельной строки \zadacha{N}, нумеруй подряд. Пункты одной задачи оставляй вместе. Не придумывай условия или ответы.
"""
TASK_HEADING = re.compile(r'(?m)^[ \t]*\\zadacha[ \t]*\{[^}\r\n]*\}[ \t]*')
TASK_SEPARATOR = re.compile(r'(?m)^[ \t]*\\razdel[ \t]*$')


def prepare_image(uploaded, image_format='PNG'):
    """Поворачивает фото по EXIF и уменьшает слишком большое изображение."""
    try:
        with Image.open(uploaded) as source:
            image = ImageOps.exif_transpose(source)
        image.thumbnail((MAX_IMAGE_SIDE, MAX_IMAGE_SIDE))
        if image.has_transparency_data:
            rgba = image.convert('RGBA')
            background = Image.new('RGBA', rgba.size, 'white')
            image = Image.alpha_composite(background, rgba)
        out = io.BytesIO()
        image.convert('L').save(out, format=image_format, quality=92)
        return out.getvalue()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise PhotoLatexError('Не получилось открыть картинку. Подойдут JPG, PNG, WEBP, BMP.')


def run_ocr(png):
    """Текст с картинки через Tesseract (русский + английский)"""
    try:
        result = subprocess.run(
            [settings.TESSERACT_CMD, 'stdin', 'stdout', '-l', 'rus+eng', '--psm', '6'],
            input=png, capture_output=True, timeout=OCR_TIMEOUT, check=True,
        )
    except FileNotFoundError:
        raise PhotoLatexError('На сервере не установлен Tesseract')
    except subprocess.TimeoutExpired:
        raise PhotoLatexError('Распознавание текста заняло слишком много времени')
    except subprocess.CalledProcessError:
        raise PhotoLatexError('Tesseract не смог прочитать картинку')
    text = result.stdout.decode('utf-8', errors='replace')
    # Курсивную S Tesseract читает как «$» («Команда$», «из $ команд»). Настоящий
    # доллар в заданиях почти не встречается, а одиночный «$» ломает формулы у модели
    text = text.replace('$', 'S')
    # Лишние пустые строки и пробелы в концах строк
    text = re.sub(r'[ \t]+\n', '\n', text)
    return re.sub(r'\n{3,}', '\n\n', text).strip()


def run_yandex_ocr(jpeg):
    if not settings.YANDEX_OCR_API_KEY:
        raise PhotoLatexError('Yandex OCR не настроен: на сервере нет ключа YANDEX_OCR_API_KEY')
    payload = {
        'mimeType': 'image/jpeg',
        'languageCodes': ['ru', 'en'],
        'model': 'page',
        'content': base64.b64encode(jpeg).decode('ascii'),
    }
    request = urlrequest.Request(YANDEX_OCR_URL, data=json.dumps(payload).encode(), headers={
        'Authorization': f'Api-Key {settings.YANDEX_OCR_API_KEY}',
        'Content-Type': 'application/json',
    }, method='POST')
    try:
        with urlrequest.urlopen(request, timeout=YANDEX_OCR_TIMEOUT) as response:
            data = json.load(response)
    except HTTPError as error:
        if error.code == 429:
            raise PhotoLatexError('Исчерпан лимит Yandex OCR — попробуйте позже') from error
        if error.code in (401, 403):
            raise PhotoLatexError('Yandex OCR отклонил запрос — проверьте API-ключ и роль ai.vision.user') from error
        raise PhotoLatexError(f'Yandex OCR ответил ошибкой {error.code}') from error
    except (URLError, TimeoutError, OSError, ValueError) as error:
        raise PhotoLatexError('Не удалось получить ответ от Yandex OCR — попробуйте позже') from error
    try:
        return data['result']['textAnnotation'].get('fullText', '').strip()
    except (KeyError, TypeError, AttributeError) as error:
        raise PhotoLatexError('Yandex OCR вернул ответ без распознанного текста') from error


class GigaChat:
    """Клиент GigaChat: токен живёт 30 минут, берём новый заранее"""

    def __init__(self):
        self._token = None
        self._expires_at = 0
        self._lock = threading.Lock()
        self._ssl = None

    def _context(self):
        if self._ssl is None:
            self._ssl = ssl.create_default_context(cafile=str(settings.GIGACHAT_CA_BUNDLE))
        return self._ssl

    def _post(self, url, headers, body, timeout=GIGACHAT_TIMEOUT):
        # Без системного прокси: GigaChat работает только из России
        opener = urlrequest.build_opener(
            urlrequest.ProxyHandler({}), urlrequest.HTTPSHandler(context=self._context()),
        )
        req = urlrequest.Request(url, data=body, headers=headers, method='POST')
        try:
            with opener.open(req, timeout=timeout) as resp:
                return json.loads(resp.read())
        except HTTPError as e:
            if e.code == 429:
                raise PhotoLatexError('Закончился лимит GigaChat — попробуйте позже')
            if e.code in (401, 403):
                raise PhotoLatexError('GigaChat не принял ключ — проверьте GIGACHAT_AUTH_KEY на сервере')
            raise PhotoLatexError(f'GigaChat ответил ошибкой {e.code}')
        except (URLError, TimeoutError, ssl.SSLError):
            raise PhotoLatexError('Нет связи с GigaChat — попробуйте позже')

    def token(self):
        with self._lock:
            if self._token and time.time() < self._expires_at - 60:
                return self._token
            data = self._post(OAUTH_URL, {
                'Authorization': f'Basic {settings.GIGACHAT_AUTH_KEY}',
                'RqUID': str(uuid.uuid4()),
                'Content-Type': 'application/x-www-form-urlencoded',
                'Accept': 'application/json',
            }, urlencode({'scope': settings.GIGACHAT_SCOPE}).encode(), timeout=GIGACHAT_AUTH_TIMEOUT)
            self._token = data['access_token']
            self._expires_at = data.get('expires_at', 0) / 1000  # приходит в миллисекундах
            return self._token

    def complete(self, prompt):
        data = self._post(CHAT_URL, {
            'Authorization': f'Bearer {self.token()}',
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        }, json.dumps({
            'model': settings.GIGACHAT_MODEL,
            'temperature': 0.01,
            'messages': [{'role': 'user', 'content': prompt}],
        }).encode())
        try:
            choice = data['choices'][0]
            if choice.get('finish_reason') == 'length':
                raise PhotoLatexError('GigaChat не уместил ответ целиком — разделите фото на части')
            content = choice['message']['content']
            if isinstance(content, str) and content.strip():
                return content
        except (AttributeError, KeyError, IndexError, TypeError):
            raise PhotoLatexError('GigaChat вернул пустой ответ')
        raise PhotoLatexError('GigaChat вернул пустой ответ')


gigachat = GigaChat()


def clean_answer(text):
    """Убирает обёртку ```latex ... ```, если модель её всё-таки добавила"""
    text = text.strip()
    match = re.fullmatch(r'```[a-zA-Z]*\n(.*?)\n?```', text, flags=re.S)
    return (match.group(1) if match else text).strip()


def unwrap_text_math(latex):
    """Снимает $...$ с русских слов: модель любит писать «$Команда1$ Команда2$ …» формулой.
    Настоящие формулы (с индексами, степенями, знаками сравнения) не трогаем"""
    def repl(match):
        inner = match.group(1)
        if re.search(r'[А-Яа-яЁё]', inner) and not re.search(r'[_^{}=+<>]', inner):
            return re.sub(r'\\l?dots\b', '...', inner)
        return match.group(0)
    return re.sub(r'(?<!\\)\$([^$]*)(?<!\\)\$', repl, latex)


def numbers_diff(ocr_text, latex):
    """Какие числа пропали из LaTeX и какие появились — по сравнению с OCR"""
    latex = re.sub(r'\\zadacha\{\d+\}', '', latex)
    source = Counter(re.findall(r'\d+', ocr_text))
    result = Counter(re.findall(r'\d+', latex))
    return sorted((source - result).elements(), key=int), sorted((result - source).elements(), key=int)


def split_latex_tasks(latex):
    prefix, *sections = TASK_HEADING.split(latex)
    if sections:
        sections[0] = prefix + sections[0]
    else:
        sections = [prefix]
    return [body for section in sections if (body := TASK_SEPARATOR.sub('', section).strip())]


def photo_to_latex(uploaded, number=1, *, use_yandex=False):
    """Главная функция: фото → {latex, ocr_text, warnings}"""
    if not settings.GIGACHAT_AUTH_KEY:
        raise PhotoLatexError('Распознавание не настроено: на сервере нет ключа GigaChat')
    ocr_text = (run_yandex_ocr(prepare_image(uploaded, 'JPEG')) if use_yandex
                else run_ocr(prepare_image(uploaded)))
    if len(re.sub(r'\W', '', ocr_text)) < 10:
        if use_yandex:
            return {'latex': '', 'ocr_text': ocr_text, 'tasks': [], 'warnings': ['На фото не найден текст задания']}
        raise PhotoLatexError('На фото не найден текст. Попробуйте снимок чётче и ровнее.')
    prompt = PROMPT.replace('NUM', str(number))
    if use_yandex:
        prompt = prompt.removesuffix('Текст:\n') + DOCX_TASK_RULES + '\nТекст:\n'
    latex = unwrap_text_math(clean_answer(gigachat.complete(prompt + ocr_text)))
    tasks = None
    if use_yandex:
        tasks = split_latex_tasks(latex)
        if not tasks:
            return {'latex': '', 'ocr_text': ocr_text, 'tasks': [], 'warnings': ['GigaChat не вернул условия заданий']}
        latex = '\n\n\\razdel\n\n'.join(f'\\zadacha{{{i}}}\n\n{task}' for i, task in enumerate(tasks, number))
    elif not latex.startswith('\\zadacha'):
        latex = f'\\zadacha{{{number}}}\n\n{latex}'

    warnings = []
    lost, added = numbers_diff(ocr_text, latex)
    if lost or added:
        parts = []
        if lost:
            parts.append('пропали ' + ', '.join(lost))
        if added:
            parts.append('появились ' + ', '.join(added))
        warnings.append(
            'Проверьте числа: по сравнению с распознанным текстом ' + '; '.join(parts) + '. '
            'Иногда это исправленная ошибка распознавания (например, «7» вместо буквы «т»), '
            'но лучше сверить с фото.'
        )
    if len(re.findall(r'(?<!\\)\$', latex)) % 2:
        warnings.append('Похоже, в тексте есть незакрытая формула (нечётное число знаков $) — '
                        'проверьте предпросмотр.')
    result = {'latex': latex, 'ocr_text': ocr_text, 'warnings': warnings}
    if tasks is not None:
        result['tasks'] = tasks
    return result
