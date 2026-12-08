"""Извлекает встроенные фото в порядке основного текста DOCX."""
import base64
import io
import posixpath
import re
from urllib.parse import unquote
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile
from zlib import error as ZipCompressionError
from PIL import Image

from .gemini_latex import PhotoLatexError, prepare_image


MAX_XML_BYTES = 4 * 1024 * 1024
MAX_IMAGE_BYTES = 25 * 1024 * 1024
MAX_PHOTOS = 40
MAX_DOCX_BYTES = 45 * 1024 * 1024
MAX_RESULT_BYTES = 24 * 1024 * 1024
DOCUMENT_PART = 'word/document.xml'
RELATIONSHIPS_PART = 'word/_rels/document.xml.rels'
MARKUP_COMPATIBILITY = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
OFFICE_RELATIONSHIPS = (
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    'http://purl.oclc.org/ooxml/officeDocument/relationships',
)
DRAWING_TAGS = {
    '{http://schemas.openxmlformats.org/drawingml/2006/main}blip': 'embed',
    '{http://purl.oclc.org/ooxml/drawingml/main}blip': 'embed',
    '{urn:schemas-microsoft-com:vml}imagedata': 'id',
}
WORD_NAMESPACES = ('http://schemas.openxmlformats.org/wordprocessingml/2006/main',
                   'http://purl.oclc.org/ooxml/wordprocessingml/main')
PARAGRAPH_TAGS = {f'{{{namespace}}}p' for namespace in WORD_NAMESPACES}
TEXT_TAGS = {f'{{{namespace}}}t' for namespace in WORD_NAMESPACES}
TASK_NUMBER = re.compile(r'(?i)\s*(?:(?:задание|задача)\s+)?(?:№\s*)?([1-9][0-9]{0,2})\s*(?:[.):]|$)\s*')


def read_part(archive, path, limit):
    part = archive.getinfo(path)
    if part.file_size > limit:
        raise PhotoLatexError('Часть документа слишком большая для импорта')
    return archive.read(part)


def document_elements(root):
    # Word может хранить одну картинку и в Choice, и в Fallback. Берём одну ветку.
    alternate = f'{{{MARKUP_COMPATIBILITY}}}AlternateContent'
    stack = [root]
    while stack:
        element = stack.pop()
        if element.tag == alternate:
            branch = element.find(f'{{{MARKUP_COMPATIBILITY}}}Choice')
            if branch is None:
                branch = element.find(f'{{{MARKUP_COMPATIBILITY}}}Fallback')
            if branch is not None:
                stack.append(branch)
            continue
        yield element
        stack.extend(reversed(element))


def photo_groups(document, targets):
    groups = []
    current = None
    for element in document_elements(document):
        if element.tag in PARAGRAPH_TAGS:
            title = ''.join(node.text or '' for node in document_elements(element) if node.tag in TEXT_TAGS)
            number = TASK_NUMBER.fullmatch(title)
            if number:
                current = (int(number[1]), [])
                groups.append(current)
        attribute = DRAWING_TAGS.get(element.tag)
        if attribute:
            for namespace in OFFICE_RELATIONSHIPS:
                key = element.get(f'{{{namespace}}}{attribute}')
                if key in targets:
                    if current:
                        current[1].append(key)
                    else:
                        groups.append((None, [key]))
                    break
    return [(number, keys) for number, keys in groups if keys]


def extract_docx_photos(uploaded):
    try:
        with ZipFile(uploaded) as archive:
            document = ElementTree.fromstring(read_part(archive, DOCUMENT_PART, MAX_XML_BYTES))
            try:
                rels = ElementTree.fromstring(read_part(archive, RELATIONSHIPS_PART, MAX_XML_BYTES))
            except KeyError:
                raise PhotoLatexError('В основном тексте DOCX нет встроенных фотографий')
            targets = {
                rel.get('Id'): rel.get('Target', '') for rel in rels
                if rel.get('Type', '').endswith('/image') and rel.get('TargetMode') != 'External'
            }
            groups = photo_groups(document, targets)
            keys = [key for _, group_keys in groups for key in group_keys]
            if len(keys) > MAX_PHOTOS:
                raise PhotoLatexError(f'В одном DOCX можно импортировать до {MAX_PHOTOS} фотографий')

            photos = []
            warnings = []
            total_bytes = 0
            for index, key in enumerate(keys, start=1):
                target = unquote(targets[key])
                path = posixpath.normpath(target.lstrip('/') if target.startswith('/') else f'word/{target}')
                try:
                    if not path.startswith('word/media/'):
                        raise PhotoLatexError('Изображение находится вне части word/media')
                    data = read_part(archive, path, MAX_IMAGE_BYTES)
                    with Image.open(io.BytesIO(data)) as original:
                        fmt = original.format
                        original.verify()
                    if fmt in ('PNG', 'JPEG') and len(data) <= 10 * 1024 * 1024:
                        mime = 'image/png' if fmt == 'PNG' else 'image/jpeg'
                    else:
                        data = prepare_image(io.BytesIO(data), 'JPEG')
                        mime = 'image/jpeg'
                except (KeyError, PhotoLatexError, OSError, SyntaxError, Image.DecompressionBombError):
                    warnings.append(f'Фото {index} пропущено: не удалось открыть изображение из DOCX')
                    continue
                total_bytes += len(data)
                if total_bytes > MAX_RESULT_BYTES:
                    raise PhotoLatexError('Фотографии из DOCX слишком большие для одного импорта')
                photos.append({'index': index, 'mime': mime, 'content': base64.b64encode(data).decode('ascii')})
    except (BadZipFile, KeyError, ElementTree.ParseError, OSError, RuntimeError, ZipCompressionError) as error:
        raise PhotoLatexError('Не удалось прочитать DOCX. Откройте его в Word и сохраните заново.') from error

    if not photos:
        if warnings:
            raise PhotoLatexError('В DOCX есть изображения, но ни одно не удалось открыть')
        raise PhotoLatexError('В основном тексте DOCX нет встроенных фотографий')
    available = {photo['index'] for photo in photos}
    imported_groups = []
    index = 1
    for number, group_keys in groups:
        indices = list(range(index, index + len(group_keys)))
        index += len(indices)
        if all(photo_index in available for photo_index in indices):
            imported_groups.append({'number': number, 'photo_indices': indices})
        elif len(indices) > 1:
            warnings.append(f'Задание {number} пропущено: часть фотографий не удалось открыть')
    return {'photos': photos, 'groups': imported_groups, 'warnings': warnings}
