"""Проверка матрицы расстояний из ячеек Yandex OCR и поиск кратчайшего пути."""
import heapq
import io
import re

from PIL import Image

from .ege_solvers import clean_ocr_text, format_task


CITY = r'[A-ZАВЕКМНОРСТУХ]'
HOMOGLYPHS = str.maketrans('АВЕКМНОРСТУХ', 'ABEKMHOPCTYX')
ROAD_TASK = re.compile(
    rf'^(Между населенными пунктами ((?:{CITY},\s*){{2,15}}{CITY}) построены дороги, .{{1,180}}?в таблице\.)'
    rf'\s*.*?(Определите длину кратчайшего пути между пунктами ({CITY}) и ({CITY})\. '
    r'Передвигаться можно только по дорогам, (?:протяженность которых указана|указанным) в таблице\.'
    r'(?: Каждый пункт можно посетить только один раз\.)?)$',
)


def match_road_table(text):
    return ROAD_TASK.fullmatch(' '.join(clean_ocr_text(text).split()).replace('ё', 'е'))


def cropped_cell_is_blank(image, cell):
    points = cell['boundingBox']['vertices']
    xs = [int(point['x']) for point in points]
    ys = [int(point['y']) for point in points]
    left, top, right, bottom = min(xs), min(ys), max(xs), max(ys)
    margin = max(3, (bottom - top) // 6)
    if right - left <= 2 * margin or bottom - top <= 2 * margin:
        return False
    inner = image.crop((left + margin, top + margin, right - margin, bottom - margin))
    return not any(inner.histogram()[:110])


def road_matrix(table, labels, image):
    size = len(labels)
    if int(table['rowCount']) != size + 1 or int(table['columnCount']) != size + 1:
        return None
    cells = {(int(cell['rowIndex']), int(cell['columnIndex'])): cell for cell in table['cells']}
    if len(cells) != (size + 1) ** 2:
        return None
    for index, label in enumerate(labels, start=1):
        for key in ((0, index), (index, 0)):
            title = cells[key]['text'].strip().translate(HOMOGLYPHS)
            if title and title != label:
                return None

    matrix = [[0] * size for _ in labels]
    for i in range(size):
        if cells[i + 1, i + 1]['text'].strip() not in ('', '-', '—', '0'):
            return None
        for j in range(i + 1, size):
            a, b = cells[i + 1, j + 1], cells[j + 1, i + 1]
            distances = {cell['text'].strip() for cell in (a, b)} - {'', '-', '—'}
            if not distances:
                if any(not cell['text'].strip() and not cropped_cell_is_blank(image, cell) for cell in (a, b)):
                    return None
                continue
            if len(distances) != 1 or not re.fullmatch(r'[1-9][0-9]{0,5}', distance := distances.pop()):
                return None
            matrix[i][j] = matrix[j][i] = int(distance)
    return matrix


def shortest_distance(matrix, start, end):
    distances = {start: 0}
    queue = [(0, start)]
    while queue:
        distance, node = heapq.heappop(queue)
        if distance != distances[node]:
            continue
        if node == end:
            return distance
        for next_node, weight in enumerate(matrix[node]):
            proposal = distance + weight
            if weight and (next_node not in distances or proposal < distances[next_node]):
                distances[next_node] = proposal
                heapq.heappush(queue, (proposal, next_node))
    return None


def solve_road_table(match, annotation, jpeg):
    intro, names, question, start, end = match.groups()
    labels = [label.strip().translate(HOMOGLYPHS) for label in names.split(',')]
    if len(labels) != len(set(labels)):
        return None
    try:
        with Image.open(io.BytesIO(jpeg)) as source:
            image = source.convert('L')
        tables = [matrix for table in annotation.get('tables', []) if (matrix := road_matrix(table, labels, image))]
        if len(tables) != 1:
            return None
        matrix = tables[0]
        distance = shortest_distance(matrix, labels.index(start.translate(HOMOGLYPHS)), labels.index(end.translate(HOMOGLYPHS)))
    except (KeyError, TypeError, ValueError, OSError):
        return None
    if distance is None:
        return None
    rows = [['', *labels], *[[label, *(str(value) if value else '' for value in row)]
                            for label, row in zip(labels, matrix)]]
    columns = 'c' * (len(labels) + 1)
    table = ('\\begin{tabular}{' + columns + '}\n'
             + '\n'.join(' & '.join(row) + r' \\' for row in rows) + '\n\\end{tabular}')
    return format_task(intro) + '\n\n' + table + '\n\n' + format_task(question), str(distance)
