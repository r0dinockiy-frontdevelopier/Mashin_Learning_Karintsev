"""Independent, explicitly synthetic Ozon/WB-like catalogs; never fits a model."""
import copy
import csv
import hashlib
import json
import random
from pathlib import Path

SEED = 20261209
PROJECT_ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).parent / 'assets' / 'marketplaces'
CATALOGS = PROJECT_ROOT
BRANDS = ('ВетроЛап', 'FurVista', 'НосоДом', 'Tailyra', 'МурСфера', 'PawVerde', 'Лапория', 'Zooriko')
LINES = (
    ('сухой корм', 'кошка', 'Норма', 'курица', 'g', 400),
    ('сухой корм', 'собака', 'Энергия', 'индейка', 'g', 800),
    ('влажный корм', 'кошка', 'Нежность', 'лосось', 'g', 85),
    ('лакомство', 'собака', 'Награда', 'говядина', 'g', 100),
    ('наполнитель', 'кошка', 'Чистый дом', '', 'ml', 5000),
    ('шампунь', '', 'Мягкий уход', '', 'ml', 200),
)
FIELDS = ('id', 'title', 'brand', 'category', 'animal', 'flavor', 'weight_g', 'volume_ml',
          'pack', 'size', 'color', 'variant', 'gtin', 'price', 'url', 'marketplace', 'data_origin')


def gtin(index):
    # Educational 13-digit identifiers with a checksum; no GS1 registration claim.
    base = f'2998{index:08d}'
    total = sum(int(c) * (3 if i % 2 == 0 else 1) for i, c in enumerate(base[::-1]))
    return base + str((-total) % 10)


def build_dataset(seed=SEED):
    rng = random.Random(seed)
    offer_ids = iter(rng.sample(range(10000000, 99999999), 496))
    duplicate_indices = set(rng.sample(range(1, 193), 16))
    catalogs = {'ozon': [], 'wb': []}
    truth = {'schemaVersion': 1, 'synthetic': True, 'seed': seed,
             'createdFor': 'RomaAI coursework, 2026-12-09',
             'products': {}, 'offers': {}, 'left': []}
    positive_index = 0

    def offer(product, product_id, family, market, case, duplicate=False):
        row = {k: '' for k in FIELDS}
        for field in ('brand', 'category', 'animal', 'flavor', 'weight_g', 'volume_ml',
                      'pack', 'size', 'color', 'variant'):
            row[field] = product.get(field, '')
        row['id'] = ('OZ-SYN-' if market == 'ozon' else 'WB-SYN-') + str(next(offer_ids))
        row['marketplace'] = 'Ozon (synthetic)' if market == 'ozon' else 'Wildberries (synthetic)'
        row['data_origin'] = 'synthetic'
        row['price'] = round(product['basePrice'] * rng.uniform(.72, 1.28), 2)
        amount = product['weight_g'] or product['volume_ml']
        unit = 'g' if product['weight_g'] else 'ml'
        animal = {'кошка': 'для кошек', 'собака': 'для собак', '': ''}[product['animal']]
        flavor = product['flavor']
        variant = product['variant']
        brand = product['brand']
        category = product['category']
        line = product['line']
        # Cases assigned before inference, without consulting the saved model.
        if market == 'wb' and case == 'missing_attributes':
            row['flavor'] = ''
            row['variant'] = ''
            flavor = ''
            variant = ''
        elif market == 'wb' and case == 'reworded':
            flavor = {'курица': 'chicken', 'индейка': 'turkey', 'лосось': 'salmon',
                      'говядина': 'beef', 'кролик': 'кролик'}.get(flavor, flavor)
            row['flavor'] = flavor
            row['weight_g'] = ''
            row['volume_ml'] = ''
            row['pack'] = ''
        if market == 'ozon':
            label = f'{amount / 1000:g} кг' if unit == 'g' and amount >= 1000 else f'{amount} {"г" if unit == "g" else "мл"}'
            row['title'] = f'{brand} {line}: {category} {animal}, {flavor}, {label}, {product["pack"]} шт {variant}'.strip()
        else:
            # Comma decimals and litre/millilitre spellings test normal import.
            if case == 'complete' and amount >= 1000:
                label = f'{amount / 1000:g}'.replace('.', ',') + (' кг' if unit == 'g' else ' л')
                quantity = f'{label} x {product["pack"]}'
            else:
                quantity = f'{product["pack"]} × {amount}{unit}'
            row['title'] = f'{category.capitalize()} {animal} / {line} / {brand} / {quantity} / {flavor} {variant}'.strip()
            if duplicate:
                row['title'] += ' — другой продавец'
        # Roughly one fifth of shared products has a GTIN on both sides; no
        # random unregistered external barcode is borrowed from a real product.
        if product['barcode']:
            row['gtin'] = product['barcode']
        catalogs[market].append(row)
        truth['offers'][row['id']] = {'productId': product_id, 'familyId': family,
                                    'marketplace': market, 'case': case, 'duplicateSeller': duplicate}
        return row['id']

    for bi, brand in enumerate(BRANDS):
        for li, (category, animal, line, flavor, unit, base_amount) in enumerate(LINES):
            fi = bi * len(LINES) + li
            family = f'independent-family-{fi + 1:02d}'
            absent_variant = fi % 5
            for vi in range(5):
                amount = base_amount * (3 if vi == 2 else 1)
                variant = ('adult' if flavor else 'standard')
                if vi == 4:
                    variant = 'sensitive'
                product_id = f'canonical-eval-{fi * 5 + vi + 1:03d}'
                product = {'brand': brand, 'category': category, 'animal': animal,
                           'flavor': ('кролик' if vi == 1 else flavor) if flavor else '',
                           'weight_g': amount if unit == 'g' else '',
                           'volume_ml': amount if unit == 'ml' else '',
                           'pack': 3 if vi == 3 else 1, 'size': '', 'color': '',
                           'variant': ('wood' if vi == 1 else variant) if not flavor else variant,
                           'line': line, 'basePrice': rng.randint(150, 4500),
                           'barcode': gtin(fi * 5 + vi + 1) if (fi * 5 + vi) % 5 == 0 else ''}
                truth['products'][product_id] = product
                if vi == absent_variant:
                    case = 'no_match'
                else:
                    case = ('complete', 'reworded', 'missing_attributes')[positive_index % 3]
                    positive_index += 1
                left_id = offer(product, product_id, family, 'ozon', case)
                expected = []
                if case != 'no_match':
                    expected.append(offer(product, product_id, family, 'wb', case))
                    if positive_index in duplicate_indices:
                        expected.append(offer(product, product_id, family, 'wb', case, duplicate=True))
                else:
                    # Near neighbour only on B: same line/flavor but distinct
                    # amount. Not an intentionally mislabeled genuine match.
                    extra = copy.deepcopy(product)
                    field = 'weight_g' if unit == 'g' else 'volume_ml'
                    extra[field] += 7137
                    extra['barcode'] = gtin(1000 + fi) if product['barcode'] else ''
                    extra_id = f'canonical-extra-{fi + 1:02d}'
                    truth['products'][extra_id] = extra
                    offer(extra, extra_id, family, 'wb', 'wb_only')
                truth['left'].append({'leftId': left_id, 'case': case, 'expectedRightIds': expected})
    for rows in catalogs.values():
        rng.shuffle(rows)
    rng.shuffle(truth['left'])
    return catalogs, truth


def write_dataset(output=OUT, catalogs_output=CATALOGS):
    output = Path(output)
    catalogs_output = Path(catalogs_output)
    output.mkdir(parents=True, exist_ok=True)
    catalogs_output.mkdir(parents=True, exist_ok=True)
    catalogs, truth = build_dataset()
    for market, rows in catalogs.items():
        with (catalogs_output / f'{market}-synthetic.csv').open('w', encoding='utf-8-sig', newline='') as stream:
            writer = csv.DictWriter(stream, fieldnames=FIELDS, delimiter=';')
            writer.writeheader()
            writer.writerows(rows)
    (output / 'ground-truth.json').write_text(json.dumps(truth, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    names = ('ozon-synthetic.csv', 'wb-synthetic.csv', 'ground-truth.json')
    manifest = {'synthetic': True, 'seed': SEED, 'date': '2026-12-09',
                'note': 'Artificial educational cards. Not scraped, not official Ozon/WB export schemas. Prices and GTINs are invented.',
                'catalogs': {'ozon': 240, 'wb': 256}, 'sharedProducts': 192,
                'ozonOnly': 48, 'wbOnly': 48, 'extraWbSellerOffers': 16,
                'sha256': {name: hashlib.sha256(((catalogs_output if name.endswith('.csv') else output) / name).read_bytes()).hexdigest() for name in names}}
    (output / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return manifest


if __name__ == '__main__':
    print(json.dumps(write_dataset(), ensure_ascii=False, indent=2))
