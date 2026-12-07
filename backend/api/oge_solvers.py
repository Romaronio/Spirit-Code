"""Решатели задач ОГЭ с полностью распознаваемыми условиями."""
import ipaddress
import itertools
import operator
import re
from collections import deque
from fractions import Fraction


def deleted_text(bits, text, removed_bytes, *, comma=False):
    removed_bits = int(removed_bytes) * 8
    bits = int(bits)
    if not bits or removed_bits % bits:
        return None
    if comma:
        entries = [item.strip() for item in re.split(r'\s*,\s*', text.split('—')[0])]
    else:
        entries = re.findall(r'[^\W\d_]+', text)
    size = removed_bits // bits - (2 if comma else 1)
    candidates = {entry for entry in entries if len(entry) == size}
    return next(iter(candidates)) if len(candidates) == 1 else None


def executor_divisor(step, repeated_step, before, after, start, end):
    step, repeated_step, start, end = map(int, (step, repeated_step, start, end))
    divisor = Fraction(start + len(before) * step, end - len(after) * step) if end > len(after) * step else 0
    return divisor.numerator if step == repeated_step and divisor >= 2 and divisor.denominator == 1 else None


def executor_square(step, repeated_step, start, target, limit):
    step, repeated_step, start, target, limit = map(int, (step, repeated_step, start, target, limit))
    if not (step == repeated_step > 0 and 1 <= limit <= 15 and start > 0 and target > 0):
        return None
    queue = deque([(start, '')])
    visited = {start}
    while queue:
        value, path = queue.popleft()
        if value == target:
            return path or None
        remaining = limit - len(path) - 1
        if remaining < 0:
            continue
        for command, result in (('1', value - step), ('2', value * value)):
            if 0 < result <= target + remaining * step and result not in visited:
                visited.add(result)
                queue.append((result, path + command))
    return None


def alphabet_cipher(values):
    def decode(text):
        if not text:
            return ['']
        if text[0] == '0':
            return []
        return [chr(64 + number) + tail for length in (1, 2) if len(text) >= length
                and 1 <= (number := int(text[:length])) <= 26 for tail in decode(text[length:])][:2]

    solutions = [decoded[0] for value in values.split() if len(decoded := decode(value)) == 1]
    return solutions[0] if len(solutions) == 1 else None


def ip_fragments(a, b, c, d):
    solutions = []
    for parts in itertools.permutations(zip('АБВГ', (a, b, c, d))):
        try:
            ipaddress.IPv4Address(''.join(part for _, part in parts))
        except ipaddress.AddressValueError:
            continue
        solutions.append(''.join(label for label, _ in parts))
    return solutions[0] if len(solutions) == 1 else None


def address_fragments(filename, host, protocol, encoded):
    fragments = dict(re.findall(r'([а-яabe])\)\s*(\S+)', encoded))
    labels = str.maketrans('abe', 'аве')
    fragments = {key.translate(labels): value for key, value in fragments.items()}
    if not 2 <= len(fragments) <= 8:
        return None
    address = f'{protocol}://{host}/{filename}'
    solutions = [''.join(order) for order in itertools.permutations(fragments)
                 if ''.join(fragments[key] for key in order) == address]
    return solutions[0].upper() if len(solutions) == 1 else None


def search_union(a, b, overlap):
    a, b, overlap = map(int, (a, b, overlap))
    return a + b - overlap if 0 <= overlap <= min(a, b) else None


def search_missing(union, overlap, known):
    union, overlap, known = map(int, (union, overlap, known))
    missing = union - known + overlap
    return missing if 0 <= overlap <= known <= union else None


def evaluate_bases(binary, first, octal, second, hexadecimal):
    operations = {'+': operator.add, '-': operator.sub}
    return operations[second](operations[first](int(binary, 2), int(octal, 8)), int(hexadecimal, 16))


def minimum_with_parity(lower, parity):
    lower = int(lower)
    wanted = int(parity == 'нечетное')
    return lower + (wanted - lower) % 2


def minimum_false(upper, less_than, greater_than):
    upper, less_than, greater_than = map(int, (upper, less_than, greater_than))
    candidate = max(1, greater_than + 1)
    return candidate if candidate <= upper and candidate < less_than else None


OGE_TEMPLATES = (
    ('deleted-item(bits,words,bytes)',
     r'в (?:одной из кодировок |кодировке ).{1,40}? каждый символ кодируется (\d{1,3}) битами\. '
     r'.{1,200}?«([^»]{1,1200})»\.? ученик вычеркнул из списка название одной [а-я]+\. '
     r'заодно он вычеркнул ставшие лишними запятые и пробелы.{0,160}?'
     r'при этом размер нового предложения в данной кодировке оказался на (\d{1,8}) байт(?:а|ов)? меньше, '
     r'чем размер исходного предложения\. напишите в ответе вычеркнутое название [а-я]+',
     lambda bits, text, size: deleted_text(bits, text, size, comma=True)),
    ('deleted-word(bits,text,bytes)',
     r'в кодировке .{1,40}? каждый символ кодируется (\d{1,3}) битами\. .{1,200}?«([^»]{1,1200})»\.? '
     r'ученик вычеркнул из текста одно слово\. заодно он вычеркнул ставший лишним пробел.{0,160}?'
     r'при этом размер нового предложения в данной кодировке оказался на (\d{1,8}) байт(?:а|ов)? меньше, '
     r'чем размер исходного предложения\. напишите в ответе? вычеркнутое слово', deleted_text),
    ('executor-unknown-divisor(step,program,start,end)',
     r'у исполнителя [а-я]+ две команды, которым присвоены номера: 1\. прибавь (\d{1,10})[;.]? '
     r'2\. раздели на [bв] \([bв] — неизвестное натуральное число; [bв] (?:≥\s*|>=\s*)?2\)\. '
     r'выполняя первую из них, [а-я]+ увеличивает число на экране на (\d{1,10}), а выполняя вторую, делит '
     r'это число на [bв]\. программа для исполнителя [а-я]+ — это последовательность номеров команд\. '
     r'известно, что программа (1{0,30})2(1{0,30}) переводит число (\d{1,10}) в число (\d{1,10})\. '
     r'определите значение [bв]', executor_divisor),
    ('executor-square-path(step,start,end,limit)',
     r'у исполнителя [а-я]+ две команды, которым присвоены номера: 1\. вычти (\d{1,8})[;.]? '
     r'2\. возведи в квадрат[;.]? первая из них уменьшает число на экране на (\d{1,8})\s*, '
     r'вторая возводит его во вторую степень\. исполнитель работает только с натуральными числами\. '
     r'составьте алгоритм получения из числа (\d{1,10}) числа (\d{1,10}), содержащий не более (\d{1,2}) команд\. '
     r'в ответе запишите только номера команд\. (?:\(например,.{1,1700}?\)\s*)?'
     r'если таких алгоритмов более одного, то запишите любой из них', executor_square),
    ('alphabet-code(candidates)',
     r'[а-я]+ шифрует английские слова, записывая вместо каждой буквы ее номер в алфавите \(без пробелов\)\. '
     r'.{1,700}?даны (?:четыре|три|две) шифровки: ((?:[0-9]{1,10} ){1,7}[0-9]{1,10}) '
     r'только одна из них расшифровывается единственным способом\. найдите ее и расшифруйте\. '
     r'то, что получилось, запишите в качестве ответа', alphabet_cipher),
    ('ipv4-fragments(parts)',
     r'на месте преступления были обнаружены четыре обрывка бумаги\. следствие установило, что на них записаны '
     r'фрагменты одного ip-адреса\. криминалисты обозначили эти фрагменты буквами а, б, в и г: '
     r'([\d.]{1,10}) ([\d.]{1,10}) ([\d.]{1,10}) ([\d.]{1,10}) (?:[а-яabг]\s+){0,4}'
     r'восстановите ip-адрес\. в ответе укажите последовательность букв, обозначающих фрагменты, в порядке, '
     r'соответствующем ip-адресу', ip_fragments),
    ('url-fragments(filename,host,protocol,parts)',
     r'доступ к файлу (\S+), находящемуся на сервере (\S+), осуществляется по протоколу (https?|ftp)\. '
     r'фрагменты адреса файла закодированы буквами от [а-яa] до [а-я]\. запишите последовательность этих букв, '
     r'кодирующую адрес указанного файла в сети интернет\. ((?:[а-яabe]\)\s*\S+ ?){2,8})', address_fragments),
    ('search-union(left,right,intersection)',
     r'в таблице приведены запросы и количество страниц, которые нашел поисковый сервер по этим запросам '
     r'в некотором сегменте интернета: запрос количество страниц \(тыс\.\) '
     r'(?P<left>[а-я]+) & (?P<right>[а-я]+) (?P<overlap>\d{1,12}) '
     r'(?P=left) (?P<first>\d{1,12}) (?P=right) (?P<second>\d{1,12}) '
     r'сколько страниц \(в тысячах\) будет найдено по запросу (?P=left) \| (?P=right)',
     lambda left, right, overlap, first, second: search_union(first, second, overlap)),
    ('search-missing(union,intersection,known)',
     r'в языке запросов поискового сервера .{1,450}?запрос найдено страниц \(в тысячах\) '
     r'(?P<left>[а-я]+) \| (?P<right>[а-я]+) (?P<union>\d{1,12}) '
     r'(?P=left) & (?P=right) (?P<overlap>\d{1,12}) (?P=right) (?P<known>\d{1,12}) '
     r'какое количество страниц \(в тысячах\) будет найдено по запросу (?P=left)\?'
     r'(?: считается, что все запросы .{1,220})?',
     lambda left, right, union, overlap, known: search_missing(union, overlap, known)),
    ('binary-to-decimal(binary)', r'некоторое число в двоичной системе счисления записывается как ([01]{1,100})\. '
     r'запишите это число в десятичной системе счисления', lambda value: str(int(value, 2))),
    ('minimum-parity(lower,parity)', r'напишите наименьшее целое число [xх], для которого истинно высказывание: '
     r'не \([xх] < (-?\d{1,15})\) и \([xх] (четное|нечетное)\)', minimum_with_parity),
    ('minimum-false-interval(upper,less-than,greater-than)',
     r'напишите наименьшее натуральное число [xх], для которого ложно высказывание: '
     r'\([xх] > (-?\d{1,15})\) или не \(\([xх] < (-?\d{1,15})\) и \([xх] > (-?\d{1,15})\)\)', minimum_false),
    ('mixed-bases(binary,octal,hex)',
     r'вычислите значение арифметического выражения: ([01]{1,30})(?:_\{?2\}?|₂|2) ([+-]) '
     r'([0-7]{1,30})(?:_\{?8\}?|₈|8) ([+-]) ([0-9a-f]{1,25})(?:_\{?16\}?|₁₆|16)\.? '
     r'в ответе запишите десятичное число, основание системы счисления указывать не нужно', evaluate_bases),
)


COMPARISONS = {'>': operator.gt, '<': operator.lt, '>=': operator.ge, '<=': operator.le}
PYTHON_RUNS = re.compile(
    r's = int\(input\(\)\)\s+t?\s*= int\(input\(\)\)\s+'
    r'(?:(a) = int\(input\(\)\)\s+)?if \(?s (<|>|<=|>=) (-?\d{1,10})\)? (and|or) '
    r'\(?t (<|>|<=|>=) (-?\d{1,10}|a)\)?:\s*print\(["«]yes["»]\)\s*else:\s*print\(["«]no["»]\)\s*'
    r'(было проведено (\d{1,3}) запуск(?:а|ов)? программы, при которых в качестве значений переменных s и t '
    r'вводились следующие пары чисел:\s*((?:\(-?\d{1,10},\s*-?\d{1,10}\)[;.]?\s*)+)\s*(.*))', re.DOTALL,
)
YES_COUNT = re.compile(r'сколько было запусков, при которых программа напечатала «yes»\?')
YES_PARAMETER = re.compile(r'укажите целое\s+значение параметра [aа], при котором для указанных входных данных '
                           r'программа напечатает «yes» (\d+|пять|четыре|шесть|семь|восемь|девять) раз\.?')
COUNT_WORDS = {'четыре': 4, 'пять': 5, 'шесть': 6, 'семь': 7, 'восемь': 8, 'девять': 9}


def python_runs(text):
    normalized = ' '.join(text.casefold().replace('−', '-').replace('–', '-').split())
    match = PYTHON_RUNS.fullmatch(normalized)
    if not match:
        return None
    parameter, left_op, left, logic, right_op, right, _, count, pairs, question = match.groups()
    values = [(int(s), int(t)) for s, t in re.findall(r'\((-?\d+),\s*(-?\d+)\)', pairs)]
    if len(values) != int(count) or bool(parameter) != (right == 'a'):
        return None
    combine = all if logic == 'and' else any

    def count_yes(threshold):
        return sum(combine((COMPARISONS[left_op](s, int(left)), COMPARISONS[right_op](t, threshold))) for s, t in values)

    start = re.search(r'было\s+проведено', text, re.IGNORECASE).start()
    if not parameter and YES_COUNT.fullmatch(question):
        return ('python-count-yes', str(count_yes(int(right))), start)
    expected = YES_PARAMETER.fullmatch(' '.join(question.split()))
    if not parameter or not expected:
        return None
    goal = COUNT_WORDS[expected[1]] if expected[1] in COUNT_WORDS else int(expected[1])
    candidates = {t + offset for _, t in values for offset in (-1, 0, 1)}
    answers = [candidate for candidate in candidates if count_yes(candidate) == goal]
    if len(answers) == 1:
        candidate = answers[0]
        if all(count_yes(candidate + offset) != goal for offset in (-1, 1)):
            return ('python-parameter', str(candidate), start)
    return None
