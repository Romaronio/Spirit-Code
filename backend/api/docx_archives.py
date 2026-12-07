"""Читает список файлов в ZIP и RAR без распаковки содержимого."""
import ctypes
import ctypes.util
import re
import stat
import subprocess
import sys
import tempfile
from collections import defaultdict, Counter
from pathlib import PurePosixPath
from zipfile import ZipFile


MAX_ARCHIVE_BYTES = 45 * 1024 * 1024
MAX_ENTRIES = 100_000
FILE_COUNT = re.compile(r'сколько файлов с расширением\s*(\.[a-z0-9]{1,10}) содержится в подкаталогах каталога '
                        r'([\w-]{1,100})\? в ответе укажите только число\. выполните задание, распаковав архив '
                        r'на своем компьютере\. [\w-]+\.(?:rar|zip)', re.IGNORECASE)


def load_libarchive():
    library = ctypes.util.find_library('archive')
    if not library:
        raise ValueError('На сервере не установлен libarchive')
    archive = ctypes.CDLL(library)
    void = ctypes.c_void_p
    signatures = {
        'archive_read_new': ([], void),
        'archive_read_support_format_all': ([void], ctypes.c_int),
        'archive_read_open_memory': ([void, void, ctypes.c_size_t], ctypes.c_int),
        'archive_read_next_header': ([void, ctypes.POINTER(void)], ctypes.c_int),
        'archive_entry_pathname_utf8': ([void], ctypes.c_char_p),
        'archive_entry_filetype': ([void], ctypes.c_uint),
        'archive_read_free': ([void], ctypes.c_int),
    }
    for symbol, (args, result) in signatures.items():
        function = getattr(archive, symbol)
        function.argtypes, function.restype = args, result
    return archive


def rar_names(uploaded):
    if sys.platform == 'win32':
        with tempfile.TemporaryDirectory() as directory:
            path = f'{directory}/input.rar'
            with open(path, 'wb') as output:
                output.write(uploaded.read())
            result = subprocess.run(['tar.exe', '-tf', path], capture_output=True, timeout=15, check=True)
            yield from result.stdout.decode('utf-8').splitlines()
        return

    archive = load_libarchive()
    handle = archive.archive_read_new()
    if not handle:
        raise ValueError('Не удалось открыть RAR')
    try:
        archive.archive_read_support_format_all(handle)
        buffer = ctypes.create_string_buffer(uploaded.read())
        if archive.archive_read_open_memory(handle, buffer, len(buffer) - 1) != 0:
            raise ValueError('Не удалось прочитать RAR')
        entry = ctypes.c_void_p()
        while (status := archive.archive_read_next_header(handle, ctypes.byref(entry))) == 0:
            if archive.archive_entry_filetype(entry) == stat.S_IFREG:
                name = archive.archive_entry_pathname_utf8(entry)
                if name is None:
                    raise ValueError('Не удалось прочитать имена файлов в RAR')
                yield name.decode('utf-8')
        if status != 1:
            raise ValueError('Не удалось прочитать список файлов в RAR')
    finally:
        archive.archive_read_free(handle)


def archive_counts(uploaded):
    counts = defaultdict(Counter)
    if uploaded.name.lower().endswith('.zip'):
        with ZipFile(uploaded) as archive:
            entries = [item.filename for item in archive.infolist() if not item.is_dir()]
        names = iter(entries)
    else:
        names = rar_names(uploaded)
    try:
        for index, name in enumerate(names):
            if index >= MAX_ENTRIES:
                raise ValueError('В архиве слишком много файлов')
            path = PurePosixPath(name.replace('\\', '/'))
            if path.is_absolute() or '..' in path.parts or name.endswith(('/', '\\')):
                continue
            if len(path.parts) >= 2:
                extensions = counts[path.parts[0].casefold()]
                if len(path.parts) >= 3 and path.suffix:
                    extensions[path.suffix.casefold()] += 1
    finally:
        if uploaded.name.lower().endswith('.rar'):
            names.close()
    return {root: dict(extensions) for root, extensions in counts.items()}


def solve_file_count(text, archives):
    match = FILE_COUNT.fullmatch(' '.join(text.split()).replace('ё', 'е'))
    if match is None:
        return None
    extension, folder = (value.casefold() for value in match.groups())
    matches = [archive[folder] for archive in archives if isinstance(archive.get(folder), dict)]
    if not matches or any(counts != matches[0] for counts in matches):
        return None
    count = matches[0].get(extension, 0)
    return str(count) if type(count) is int and 0 <= count <= MAX_ENTRIES else None
