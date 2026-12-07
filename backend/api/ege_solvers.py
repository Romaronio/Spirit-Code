"""Решатели распознаваемых форм задач. Хеш относится к шаблону, параметры берутся из условия."""
import hashlib
import math
import re
from dataclasses import dataclass

from .oge_solvers import OGE_TEMPLATES, python_runs


INTEGER = r'[+-]?[0-9]{1,30}'
NATURAL = r'[0-9]{1,30}'
COMMAND = r'(?:найдите|вычислите|определите)'
HEADING = re.compile(r'(?im)^[ \t]*(?:задание|задача)[ \t]+(?:№[ \t]*)?[0-9]+(?![0-9])[ \t]*[.:)]?[ \t]*')
INLINE_NUMBER = re.compile(r'(?<!\w)[+−-]?[0-9]+(?!\w)')
MATH_NUMBER = re.compile(r'(?<!\\)\$\s*([+−-]?[0-9]+)\s*\$')
LINE_HYPHEN = re.compile(r'(?<=[а-яА-ЯёЁ])-[ \t]*\n[ \t]*(?=[а-яё])')
WATERMARK = re.compile(r'(?:oge\.)?sdamgia\.ru|решуогэ\.рф', re.IGNORECASE)


def count_divisible(start, end, divisor, excluded=0):
    start, end, divisor, excluded = map(int, (start, end, divisor, excluded or 0))
    if start > end or divisor <= 0 or excluded < 0:
        return None

    def multiples(step):
        return end // step - (start - 1) // step

    return multiples(divisor) - (multiples(math.lcm(divisor, excluded)) if excluded else 0)


def to_base(number, base):
    return format(int(number), {'двоичную': 'b', 'восьмеричную': 'o', 'шестнадцатеричную': 'X'}[base])


WIDTH_WORDS = {
    'двух': 2, 'трех': 3, 'четырех': 4, 'пяти': 5, 'шести': 6, 'семи': 7,
    'восьми': 8, 'девяти': 9, 'десяти': 10, 'шестнадцати': 16,
}
WIDTH = rf'(?:[0-9]{{1,3}}[ -]?|{"|".join(WIDTH_WORDS)})'


def binary_code(number, width):
    width = WIDTH_WORDS[width] if width in WIDTH_WORDS else int(width.strip(' -'))
    code = format(int(number), 'b')
    return code.zfill(width) if len(code) <= width <= 256 else None


def encoding_bits(values):
    values = int(values)
    return (values - 1).bit_length() if values > 1 else None


def solver_key(signature):
    return hashlib.sha256(f'spirit-ege:v1:{signature}'.encode()).hexdigest()


# Шаблоны должны совпадать с условием целиком: лишнее ограничение не должно потеряться.
TEMPLATES = (
    ('sum(integer,integer)', rf'{COMMAND} сумму(?: чисел)? ({INTEGER}) и ({INTEGER})',
     lambda left, right: int(left) + int(right)),
    ('product(integer,integer)', rf'{COMMAND} произведение(?: чисел)? ({INTEGER}) и ({INTEGER})',
     lambda left, right: int(left) * int(right)),
    ('difference(integer,integer)', rf'{COMMAND} разность(?: чисел)? ({INTEGER}) и ({INTEGER})',
     lambda left, right: int(left) - int(right)),
    ('multiples(from,to,divisor,excluded)',
     rf'сколько(?: целых)? чисел от ({INTEGER}) до ({INTEGER})(?: включительно)? (?:делятся на|кратны) ({NATURAL})'
     rf'(?:,? (?:и|но) не (?:делятся на|кратны) ([1-9][0-9]{{0,29}}))?', count_divisible),
    ('base(decimal,target)', rf'переведите (?:десятичное )?число ({NATURAL})'
     r'(?: из десятичной системы счисления)? в (двоичную|восьмеричную|шестнадцатеричную) систему счисления', to_base),
    ('binary(decimal,width)', rf'запишите число ({NATURAL}) (?:как |в виде )({WIDTH})(?:разрядный|битный|разрядного|битного)'
     r' двоичн(?:ый код|ого кода)', binary_code),
    ('bits_per_value(count)', rf'сколько бит (?:минимально )?(?:нужно|необходимо) для кодирования'
     rf' одного из ({NATURAL})(?: различных)? значений', encoding_bits),
)

SOLVERS_BY_HASH = {solver_key(signature): solve for signature, _, solve in TEMPLATES}
SOLVERS_BY_HASH.update({solver_key(signature): solve for signature, _, solve in OGE_TEMPLATES})
PYTHON_RUNS_KEY = solver_key('python-program-runs')
SOLVERS_BY_HASH[PYTHON_RUNS_KEY] = python_runs
TASK_PATTERNS = [(re.compile(pattern), signature, solver_key(signature))
                 for signature, pattern, _ in TEMPLATES + OGE_TEMPLATES]


@dataclass(frozen=True)
class SolvedTask:
    solver_key: str
    parameters: tuple[str, ...]
    answer: str
    latex: str | None = None


def solve_task(text):
    if (program := SOLVERS_BY_HASH[PYTHON_RUNS_KEY](text)) is not None:
        signature, answer, start = program
        code = text[:start].strip()
        code = re.sub(r'^\s*= int\(input\(\)\)', 't = int(input())', code, flags=re.MULTILINE)
        code = re.sub(r'^\s*(print\()', r'    \1', code, flags=re.MULTILINE)
        latex = f'\\begin{{verbatim}}\n{code}\n\\end{{verbatim}}\n\n{format_task(text[start:])}'
        return SolvedTask(PYTHON_RUNS_KEY, (signature, text), answer, latex)
    normalized = MATH_NUMBER.sub(r'\1', ' '.join(clean_ocr_text(text).split())).casefold()
    normalized = normalized.replace('ё', 'е').replace('−', '-').replace('–', '-').removesuffix('.')
    for pattern, signature, key in TASK_PATTERNS:
        match = pattern.fullmatch(normalized) or pattern.fullmatch(normalized.removesuffix('?').removesuffix('!'))
        if match is None:
            continue
        parameters = tuple(value or '' for value in match.groups())
        answer = SOLVERS_BY_HASH[key](*parameters)
        if answer is not None:
            if signature == 'mixed-bases(binary,octal,hex)':
                binary, first, octal, second, hexadecimal = parameters
                latex = ('Вычислите значение арифметического выражения:\n\n'
                         rf'\[ {binary}_{{2}} {first} {octal}_{{8}} {second} {hexadecimal.upper()}_{{16}} \]'
                         '\n\nВ ответе запишите десятичное число, основание системы счисления указывать не нужно.')
                return SolvedTask(key, parameters, str(answer), latex)
            if signature == 'ipv4-fragments(parts)':
                intro, question = re.split(r'восстановите', clean_ocr_text(text), maxsplit=1, flags=re.IGNORECASE)
                intro = intro.split(':', 1)[0].strip()
                rows = [' & '.join('АБВГ'), ' & '.join(parameters)]
                table = '\\begin{tabular}{cccc}\n' + '\n'.join(row + r' \\' for row in rows) + '\n\\end{tabular}'
                latex = f'{intro}:\n\n{table}\n\nВосстановите{question}'
                return SolvedTask(key, parameters, str(answer), latex)
            return SolvedTask(key, parameters, str(answer))
    return None


def split_numbered_tasks(text):
    return [part.strip() for part in HEADING.split(text.strip()) if part.strip()]


def clean_ocr_text(text):
    return WATERMARK.sub('', LINE_HYPHEN.sub('', text))


def format_task(text):
    plain = MATH_NUMBER.sub(r'\1', clean_ocr_text(text).strip())
    plain = re.sub(r'([&#%])', r'\\\1', plain)
    return INLINE_NUMBER.sub(lambda match: f"${match[0].replace('−', '-')}$", plain)
