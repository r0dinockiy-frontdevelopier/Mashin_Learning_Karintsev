"""Catalog import, shared feature extraction and conservative product matching.

All inference parameters come from model.json, produced by train.py. No pickle
or code from uploaded catalogs is evaluated.
"""
import csv
import io
import json
import math
import re
import unicodedata
import zipfile
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.neighbors import NearestNeighbors

ASSETS = Path(__file__).parent / 'assets'
MAX_ROWS = 2000
MAX_BYTES = 8 * 1024 * 1024
ATTRS = ('brand', 'category', 'animal', 'flavor', 'amount', 'unit', 'pack', 'size', 'color', 'variant')
LABELS = {'brand': 'Бренд', 'category': 'Категория', 'animal': 'Вид животного',
          'flavor': 'Вкус / состав', 'amount': 'Фасовка', 'unit': 'Единица измерения',
          'pack': 'Количество в упаковке', 'size': 'Размер', 'color': 'Цвет', 'variant': 'Вариант / назначение', 'gtin': 'Штрихкод'}
ALIASES = {
    'id': ('id', 'sku', 'артикул', 'код', 'идентификатор'),
    'title': ('title', 'name', 'название', 'наименование', 'наименование товара', 'название товара'),
    'brand': ('brand', 'бренд', 'производитель'),
    'category': ('category', 'категория', 'тип'),
    'animal': ('animal', 'species', 'вид животного', 'животное'),
    'flavor': ('flavor', 'вкус', 'состав'),
    'weight_g': ('weight_g', 'вес г', 'масса г', 'вес_г'),
    'volume_ml': ('volume_ml', 'объем мл', 'объём мл', 'объем_мл'),
    'pack': ('pack', 'pack_count', 'количество', 'штук в упаковке', 'упаковка'),
    'size': ('size', 'размер'), 'color': ('color', 'цвет'),
    'variant': ('variant', 'вариант', 'назначение', 'особенности'),
    'gtin': ('gtin', 'ean', 'barcode', 'штрихкод', 'штрих-код'),
    'price': ('price', 'цена', 'стоимость'), 'url': ('url', 'ссылка'),
}


def text(value):
    return unicodedata.normalize('NFKC', str(value or '')).lower().replace('ё', 'е').strip()


def words(value):
    value = text(value)
    translations = {
        'royal canin': 'роял канин', 'pro plan': 'про план',
        'pet field': 'petfield', 'animal way': 'animalway',
        'chicken': 'курица', 'turkey': 'индейка', 'salmon': 'лосось',
        'beef': 'говядина', 'cats': 'кошка', 'cat': 'кошка', 'dogs': 'собака', 'dog': 'собака',
        'dry': 'сухой', 'wet': 'влажный', 'food': 'корм', 'shampoo': 'шампунь',
        'litter': 'наполнитель', 'treat': 'лакомство', 'kg': 'кг', 'ml': 'мл',
    }
    for old, new in translations.items():
        value = re.sub(r'(?<!\w)' + re.escape(old) + r'(?!\w)', new, value)
    value = re.sub(r'кош(?:ек|кам|ки|ка|ачий|ачьи|ачьих|ек)', 'кошка', value)
    value = re.sub(r'собак(?:ам|и|а|у|ой)?', 'собака', value)
    value = re.sub(r'куриц(?:ей|а|ы|у)', 'курица', value)
    value = re.sub(r'индейк(?:ой|а|и|у)', 'индейка', value)
    return ' '.join(re.findall(r'[a-zа-я0-9]+', value))


def number(value):
    if value in ('', None):
        return None
    try:
        result = float(str(value).replace('\u00a0', '').replace(' ', '').replace(',', '.'))
        return result if math.isfinite(result) and result >= 0 else None
    except (ValueError, TypeError):
        return None


def valid_gtin(value):
    value = str(value or '').strip()
    if len(value) not in (8, 12, 13, 14) or not value.isdigit():
        return ''
    total = sum(int(c) * (3 if i % 2 == 0 else 1) for i, c in enumerate(value[-2::-1]))
    return value.zfill(14) if (10 - total % 10) % 10 == int(value[-1]) else ''


def normalize_product(row):
    title = str(row.get('title', '')).strip()
    value = words(title)
    raw = text(title).replace('×', 'x').replace('х', 'x')
    unit_match = re.search(r'(\d+(?:[.,]\d+)?)\s*(кг|kg|мл|ml|гр|г|g|л|l)\b', raw)
    amount, unit = None, ''
    if unit_match:
        amount = number(unit_match[1])
        unit = unit_match[2]
        amount *= 1000 if unit in ('кг', 'kg', 'л', 'l') else 1
        unit = 'g' if unit in ('кг', 'kg', 'г', 'гр', 'g') else 'ml'
    if row.get('weight_g') not in ('', None):
        amount, unit = number(row['weight_g']), 'g'
    elif row.get('volume_ml') not in ('', None):
        amount, unit = number(row['volume_ml']), 'ml'
    pack_match = re.search(r'(\d+)\s*x\s*\d+(?:[.,]\d+)?\s*(?:кг|kg|мл|ml|гр|г|g|л|l)\b', raw)
    trailing_pack = re.search(r'(?:кг|kg|мл|ml|гр|г|g|л|l)\s*x\s*(\d+)\b', raw)
    pieces = re.search(r'(\d+)\s*(?:шт|pcs)\b', raw)
    pack = number(row.get('pack')) or (int(pack_match[1]) if pack_match else
        int(trailing_pack[1]) if trailing_pack else int(pieces[1]) if pieces else 1)
    brand = words(row.get('brand', ''))
    if not brand:
        for candidate in ('лапаплюс', 'мурлайн', 'petfield', 'хвосток', 'барсикпро', 'animalway',
                          'роял канин', 'про план', 'whiskas', 'felix', 'purina'):
            if candidate in value:
                brand = candidate
                break
    animal = words(row.get('animal', ''))
    if not animal or any(x in animal for x in ('кошка', 'собака')):
        hits = [x for x in ('кошка', 'собака') if x in (animal or value)]
        animal = hits[0] if len(hits) == 1 else ''
    category = words(row.get('category', ''))
    category_text = category or value
    for marker, label in [('наполнитель', 'наполнитель'), ('шампунь', 'шампунь'),
                              ('лакомство', 'лакомство'), ('влажн', 'влажный корм'),
                              ('сух', 'сухой корм'), ('корм', 'корм'), ('игрушк', 'игрушка')]:
        if marker in category_text:
            category = label
            break
    flavor = words(row.get('flavor', ''))
    if flavor:
        flavor = ' '.join(sorted(set(w for w in flavor.split() if w not in ('с', 'со', 'из', 'и'))))
    else:
        flavor = ' '.join(x for x in ('курица', 'индейка', 'лосось', 'говядина', 'ягненок', 'кролик') if x in value)
    variant = words(row.get('variant', ''))
    if not variant:
        markers = {'стерилиз': 'sterilised', 'steriliz': 'sterilised', 'sterilis': 'sterilised',
                   'sensitive': 'sensitive', 'чувствител': 'sensitive', 'котят': 'kitten', 'kitten': 'kitten',
                   'щен': 'puppy', 'puppy': 'puppy', 'adult': 'adult', 'взросл': 'adult',
                   'senior': 'senior', 'пожил': 'senior', 'hypoallergenic': 'hypoallergenic', 'гипоаллерген': 'hypoallergenic'}
        variant = ' '.join(sorted(set(label for marker, label in markers.items() if marker in value)))
    return {'id': str(row.get('id', '')).strip(), 'title': title, 'text': value,
            'brand': brand, 'category': category, 'animal': animal, 'flavor': flavor,
            'amount': amount, 'unit': unit, 'pack': int(pack),
            'size': words(row.get('size', '')), 'color': words(row.get('color', '')), 'variant': variant,
            'gtin': valid_gtin(row.get('gtin')), 'price': number(row.get('price')),
            'url': str(row.get('url', ''))[:2000]}


def load_catalog(raw, filename):
    if len(raw) > MAX_BYTES:
        raise ValueError('Размер каталога превышает 8 МБ.')
    warnings = []
    if filename.lower().endswith('.xlsx'):
        from openpyxl import load_workbook
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                if sum(x.file_size for x in archive.infolist()) > 64 * 1024 * 1024:
                    raise ValueError('Распакованный XLSX слишком велик (не более 64 МБ).')
            workbook = load_workbook(io.BytesIO(raw), read_only=True, data_only=True, keep_links=False)
            if len(workbook.sheetnames) > 1:
                warnings.append('Прочитан только первый лист XLSX.')
            rows = workbook.worksheets[0].iter_rows(values_only=True)
            headers = next(rows, ())
            data = []
            for line in rows:
                if any(x not in ('', None) for x in line):
                    data.append(list(line))
                if len(data) > MAX_ROWS:
                    raise ValueError('В каталоге допускается не более 2000 товаров.')
            workbook.close()
        except (zipfile.BadZipFile, KeyError, OSError) as error:
            raise ValueError('Не удалось прочитать XLSX. Сохраните каталог в CSV или XLSX.') from error
    elif filename.lower().endswith('.csv'):
        try:
            decoded = raw.decode('utf-8-sig')
        except UnicodeDecodeError:
            decoded = raw.decode('cp1251')
            warnings.append('Использована кодировка Windows-1251.')
        try:
            dialect = csv.Sniffer().sniff(decoded[:16384], delimiters=',;\t')
        except csv.Error:
            dialect = csv.excel
        reader = csv.reader(io.StringIO(decoded, newline=''), dialect)
        headers = next(reader, ())
        data = []
        for line in reader:
            if any(x.strip() for x in line):
                data.append(line)
            if len(data) > MAX_ROWS:
                raise ValueError('В каталоге допускается не более 2000 товаров.')
    else:
        raise ValueError('Выберите каталог CSV или XLSX.')
    mapped = []
    for header in headers:
        h = text(header)
        mapped.append(next((key for key, aliases in ALIASES.items() if h in aliases), None))
    if 'title' not in mapped:
        raise ValueError('Нужен столбец title или «Название».')
    if len([k for k in mapped if k]) != len(set(k for k in mapped if k)):
        raise ValueError('Несколько столбцов обозначают одно поле. Оставьте один столбец для каждого поля.')
    products, ids = [], set()
    for i, values in enumerate(data, start=2):
        if any(len(str(v or '')) > 2000 for v in values) or len(values) > 100:
            raise ValueError(f'Строка {i}: слишком длинное поле или более 100 столбцов.')
        row = {k: values[j] for j, k in enumerate(mapped) if k and j < len(values)}
        if not str(row.get('title') or '').strip():
            raise ValueError(f'Строка {i}: отсутствует название товара.')
        if not str(row.get('id') or '').strip():
            row['id'] = f'row-{i}'
        row['id'] = str(row['id']).strip()
        if str(row['id']) in ids:
            raise ValueError(f'Строка {i}: повтор идентификатора {row["id"]}.')
        for field in ('weight_g', 'volume_ml', 'pack', 'price'):
            v = row.get(field)
            if v not in ('', None) and (number(v) is None or (field != 'price' and number(v) <= 0)):
                raise ValueError(f'Строка {i}: некорректное значение {field}.')
        if row.get('weight_g') not in ('', None) and row.get('volume_ml') not in ('', None):
            raise ValueError(f'Строка {i}: укажите вес или объем, а не оба поля.')
        if row.get('pack') not in ('', None) and number(row['pack']) % 1:
            raise ValueError(f'Строка {i}: количество в упаковке должно быть целым.')
        ids.add(str(row['id']))
        products.append(normalize_product(row))
    if not products:
        raise ValueError('Каталог пуст. Добавьте хотя бы один товар.')
    missing = sum(not p['brand'] or not p['amount'] for p in products)
    if missing:
        warnings.append(f'У {missing} товаров не определен бренд или фасовка; совпадения потребуют проверки.')
    return {'name': filename, 'products': products, 'warnings': warnings}


def conflicts(a, b):
    out = []
    for key in (*ATTRS, 'gtin'):
        av, bv = a.get(key), b.get(key)
        if av not in ('', None) and bv not in ('', None) and av != bv:
            # Generic "food" is compatible with a more detailed food category.
            if key == 'category' and 'корм' in (av, bv) and 'корм' in av and 'корм' in bv:
                continue
            out.append(f'{LABELS[key]} различается: {av} / {bv}')
    return out


FEATURE_NAMES = ['char_cosine', 'token_jaccard', 'sequence_ratio'] + [
    f'{attr}_{state}' for attr in (*ATTRS, 'gtin') for state in ('same', 'different')
] + ['missing_fraction']


def feature_row(a, b, cosine):
    aa, bb = set(a['text'].split()), set(b['text'].split())
    out = [float(cosine), len(aa & bb) / max(1, len(aa | bb)), SequenceMatcher(None, a['text'], b['text']).ratio()]
    missing = 0
    for key in (*ATTRS, 'gtin'):
        av, bv = a.get(key), b.get(key)
        known = av not in ('', None) and bv not in ('', None)
        out += [float(known and av == bv), float(known and av != bv)]
        missing += not known
    return out + [missing / (len(ATTRS) + 1)]


def load_model():
    return json.loads((ASSETS / 'model.json').read_text(encoding='utf-8'))


def vectorizer_from_model(model):
    v = TfidfVectorizer(analyzer='char_wb', ngram_range=(3, 5), vocabulary=model['vocabulary'], sublinear_tf=True)
    v.idf_ = np.asarray(model['idf'])
    return v


def score_features(features, model):
    z = np.asarray(features) @ np.asarray(model['coefficients']) + model['intercept']
    return 1 / (1 + np.exp(-np.clip(z, -35, 35)))


def match_catalogs(left, right, model):
    if not 0 < len(left) <= MAX_ROWS or not 0 < len(right) <= MAX_ROWS:
        raise ValueError('В каждом каталоге должно быть от 1 до 2000 товаров.')
    v = vectorizer_from_model(model)
    lv, rv = v.transform([p['text'] for p in left]), v.transform([p['text'] for p in right])
    search = NearestNeighbors(n_neighbors=min(15, len(right)), metric='cosine', algorithm='brute', n_jobs=1).fit(rv)
    distances, indices = search.kneighbors(lv)
    gtins = {}
    for i, p in enumerate(right):
        if p['gtin']:
            gtins.setdefault(p['gtin'], []).append(i)
    output = []
    for i, a in enumerate(left):
        pool = {int(j): float(1 - d) for j, d in zip(indices[i], distances[i])}
        for j in gtins.get(a['gtin'], []):
            pool[j] = float((lv[i] @ rv[j].T).toarray()[0, 0])
        ranked = []
        rejected = []
        for j, cos in pool.items():
            b = right[j]
            bad = conflicts(a, b)
            if bad:
                rejected.append((cos, bad))
                continue
            score = float(score_features([feature_row(a, b, cos)], model)[0])
            reasons = [f'{LABELS[k]} совпадает' for k in ('brand', 'amount', 'pack', 'animal', 'flavor', 'gtin')
                       if a.get(k) not in ('', None) and a.get(k) == b.get(k)]
            ranked.append({'rightId': b['id'], 'rightTitle': b['title'], 'score': round(score, 6),
                           'price': b['price'], 'reasons': reasons, 'product': b})
        ranked.sort(key=lambda x: (-x['score'], x['rightId']))
        top = ranked[0] if ranked else None
        status = 'unmatched'
        reasons = top['reasons'][:] if top else max(rejected, default=(0, ['Подходящих кандидатов нет.']), key=lambda x: x[0])[1]
        if top and top['score'] >= model['reviewThreshold']:
            status = 'review'
            b = top['product']
            enough = a['brand'] and b['brand'] and a['amount'] and b['amount'] and a['category'] and b['category']
            gtin_same = a['gtin'] and a['gtin'] == b['gtin']
            incomplete_variant = any(bool(a.get(k)) != bool(b.get(k)) for k in ('flavor', 'size', 'color', 'variant'))
            margin = top['score'] - (ranked[1]['score'] if len(ranked) > 1 else 0)
            if top['score'] >= model['threshold'] and (enough or gtin_same) and not incomplete_variant and margin >= 0.08:
                status = 'match'
            elif margin < 0.08:
                reasons.append('Несколько близких кандидатов — выберите подходящий вручную.')
            elif incomplete_variant or (not enough and not gtin_same):
                reasons.append('Не хватает подтвержденных атрибутов для автоматического решения.')
            else:
                reasons.append('Оценка ниже порога автоматического сопоставления.')
        elif top:
            reasons = ['Низкая оценка сходства. Совпадение не подтверждено.']
        output.append({'leftId': a['id'], 'leftTitle': a['title'], 'leftPrice': a['price'],
                       'rightId': top['rightId'] if top and status != 'unmatched' else '',
                       'rightTitle': top['rightTitle'] if top and status != 'unmatched' else '',
                       'rightPrice': top['price'] if top else None,
                       'score': top['score'] if top else 0, 'status': status, 'reasons': reasons,
                       'candidates': [{k: val for k, val in p.items() if k != 'product'} for p in ranked[:3]]})
    return {'rows': output, 'summary': {k: sum(r['status'] == k for r in output) for k in ('match', 'review', 'unmatched')},
            'modelVersion': model['version'], 'threshold': model['threshold']}


def export_csv(rows):
    out = io.StringIO(newline='')
    writer = csv.writer(out, delimiter=';')
    writer.writerow(['ID A', 'Название A', 'ID B', 'Название B', 'Оценка модели', 'Решение', 'Основания'])
    statuses = {'match': 'Совпадение', 'review': 'Проверить', 'unmatched': 'Не найдено', 'accepted': 'Подтверждено вручную', 'rejected': 'Отклонено вручную'}
    def safe(x):
        s = str(x if x is not None else '')
        return "'" + s if s.lstrip().startswith(('=', '+', '-', '@')) or s.startswith(('\t', '\r', '\n')) else s
    for row in rows[:MAX_ROWS]:
        writer.writerow([safe(row.get(k)) for k in ('leftId', 'leftTitle', 'rightId', 'rightTitle')] +
                        [safe(round(float(row.get('score', 0)) * 100, 2)), safe(statuses.get(row.get('status'), 'Проверить')),
                         safe('; '.join(row.get('reasons', [])))])
    return '\ufeff' + out.getvalue()
