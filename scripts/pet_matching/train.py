"""Reproducible educational corpus and supervised training.

Run: <app-python> scripts/pet_matching/train.py
All catalog records are synthetic. Families, not individual pairs, are split
before TF-IDF fitting. Validation selects the threshold; test stays held out.
"""
import csv
import hashlib
import itertools
import json
import random
import sys
from pathlib import Path

import numpy as np
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pet_matching.core import ASSETS, FEATURE_NAMES, normalize_product, feature_row, conflicts

SEED = 42
BRANDS = ['ЛапаПлюс', 'МурЛайн', 'PetField', 'ХвостОК', 'БарсикПро', 'AnimalWay']
LINES = [
    ('сухой корм', 'кошка', 'Daily', 'курица', 'g', [400, 2000, 10000, 2000]),
    ('сухой корм', 'собака', 'Active', 'индейка', 'g', [800, 3000, 12000, 3000]),
    ('влажный корм', 'кошка', 'Delicate', 'лосось', 'g', [85, 85, 85, 100]),
    ('лакомство', 'собака', 'Reward', 'говядина', 'g', [50, 100, 200, 100]),
    ('наполнитель', 'кошка', 'Clean', '', 'ml', [5000, 10000, 20000, 10000]),
    ('шампунь', '', 'Care', '', 'ml', [200, 250, 500, 250]),
]


def gtin_for(i):
    base = f'2900000{i:05d}'
    total = sum(int(c) * (3 if k % 2 == 0 else 1) for k, c in enumerate(base[::-1]))
    return base + str((10 - total % 10) % 10)


def build_records():
    records = []
    sku_index = 0
    for bi, brand in enumerate(BRANDS):
        for li, (category, animal, line, flavor, unit, amounts) in enumerate(LINES):
            family = f'family-{bi}-{li}'
            for variant, amount in enumerate(amounts):
                sku_index += 1
                sku = f'product-{sku_index:03d}'
                pack = (1, 6, 12, 1)[variant] if category == 'влажный корм' else 1
                actual_flavor = 'кролик' if variant == 3 and flavor else flavor
                formulation = 'sensitive' if variant == 3 and not flavor else ''
                amount_label = f'{amount / 1000:g} кг' if unit == 'g' and amount >= 1000 else f'{amount} {"г" if unit == "g" else "мл"}'
                animal_label = {'кошка': 'для кошек', 'собака': 'для собак', '': ''}[animal]
                for market in range(3):
                    titles = [
                        f'{brand} {line} {category} {animal_label} {actual_flavor} {amount_label} {pack} шт {formulation}',
                        f'{category.capitalize()} {brand}, {actual_flavor}, {animal_label}, {line}, {pack}x{amount}{"g" if unit == "g" else "ml"} {formulation}',
                        f'{line} / {brand} / {animal_label} / {category} {actual_flavor} {amount_label}, упаковка {pack} шт {formulation}',
                    ]
                    row = {'id': f'{"ABC"[market]}-{sku_index:03d}', 'title': ' '.join(titles[market].split()),
                           'brand': brand, 'category': category, 'animal': animal, 'flavor': actual_flavor,
                           'weight_g': amount if unit == 'g' else '', 'volume_ml': amount if unit == 'ml' else '',
                           'pack': pack, 'size': '', 'color': '', 'variant': formulation, 'gtin': gtin_for(sku_index) if (sku_index + market) % 4 == 0 else '',
                           'price': 100 + sku_index * 13 + market * 17,
                           '_sku': sku, '_family': family, '_market': market}
                    records.append(row)
    return records


def make_pairs(records, families):
    subset = [r for r in records if r['_family'] in families]
    pairs = []
    for a, b in itertools.combinations(subset, 2):
        if a['_market'] == b['_market']:
            continue
        positive = a['_sku'] == b['_sku']
        hard = a['_family'] == b['_family'] or (a['category'] == b['category'] and a['weight_g'] == b['weight_g'] and a['volume_ml'] == b['volume_ml'])
        if positive or hard:
            pairs.append((a, b, int(positive)))
    negatives = [p for p in pairs if not p[2]]
    positives = [p for p in pairs if p[2]]
    rng = random.Random(SEED)
    # Keep a useful imbalance and hard negatives rather than a huge easy Cartesian product.
    negatives = rng.sample(negatives, min(len(negatives), len(positives) * 4))
    result = positives + negatives
    rng.shuffle(result)
    return result


def matrix(pairs, vectorizer):
    aa = [normalize_product(a) for a, _, _ in pairs]
    bb = [normalize_product(b) for _, b, _ in pairs]
    av = vectorizer.transform([a['text'] for a in aa])
    bv = vectorizer.transform([b['text'] for b in bb])
    cosine = np.asarray(av.multiply(bv).sum(axis=1)).ravel()
    return np.asarray([feature_row(a, b, cos) for a, b, cos in zip(aa, bb, cosine)]), np.array([label for _, _, label in pairs]), aa, bb


def metrics(y, predicted):
    precision, recall, f1, _ = precision_recall_fscore_support(y, predicted, average='binary', zero_division=0)
    tn, fp, fn, tp = confusion_matrix(y, predicted, labels=[0, 1]).ravel()
    return {'pairs': len(y), 'positives': int(sum(y)), 'negatives': int(len(y) - sum(y)),
            'precision': float(precision), 'recall': float(recall), 'f1': float(f1),
            'tp': int(tp), 'fp': int(fp), 'fn': int(fn), 'tn': int(tn)}


def write_catalog(path, rows):
    fields = [k for k in rows[0] if not k.startswith('_')]
    with path.open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=fields, extrasaction='ignore', delimiter=';')
        writer.writeheader()
        writer.writerows(rows)


def main():
    ASSETS.mkdir(parents=True, exist_ok=True)
    records = build_records()
    families = sorted(set(r['_family'] for r in records))
    random.Random(SEED).shuffle(families)
    splits = {'train': families[:24], 'validation': families[24:30], 'test': families[30:]}
    partitions = {key: make_pairs(records, values) for key, values in splits.items()}
    vectorizer = TfidfVectorizer(analyzer='char_wb', ngram_range=(3, 5), sublinear_tf=True, max_features=12000)
    vectorizer.fit([normalize_product(r)['text'] for r in records if r['_family'] in splits['train']])
    matrices = {key: matrix(pairs, vectorizer) for key, pairs in partitions.items()}
    x, y, _, _ = matrices['train']
    classifier = LogisticRegression(C=2.0, class_weight='balanced', random_state=SEED, max_iter=1000)
    classifier.fit(x, y)
    vx, vy, _, _ = matrices['validation']
    validation_scores = classifier.predict_proba(vx)[:, 1]
    thresholds = np.arange(0.50, 0.991, 0.01)
    threshold = float(max(thresholds, key=lambda t: (metrics(vy, validation_scores >= t)['f1'], t)))
    report = {'dataOrigin': 'Полностью синтетические учебные данные; не выгрузка маркетплейсов.',
              'seed': SEED, 'records': len(records), 'canonicalProducts': len(records) // 3,
              'families': len(families), 'splitGroups': splits, 'sklearnVersion': sklearn.__version__,
              'thresholdSelection': 'Maximum validation F1; highest threshold breaks ties.',
              'threshold': round(threshold, 2), 'vocabularySize': len(vectorizer.vocabulary_),
              'features': FEATURE_NAMES, 'splits': {}}
    for key, (px, py, aa, bb) in matrices.items():
        scores = classifier.predict_proba(px)[:, 1]
        report[key] = metrics(py, scores >= threshold)
        report['splits'][key] = {'families': len(splits[key]), 'pairs': len(py)}
        if key == 'test':
            report['baseline'] = metrics(py, px[:, 0] >= 0.70)
            gated = np.asarray([s >= threshold and not conflicts(a, b) for s, a, b in zip(scores, aa, bb)])
            report['withAttributeChecks'] = metrics(py, gated)
    model = {'version': 'pet-match-1.0', 'threshold': round(threshold, 2), 'reviewThreshold': 0.35,
             'vocabulary': {k: int(v) for k, v in vectorizer.vocabulary_.items()},
             'idf': vectorizer.idf_.tolist(), 'coefficients': classifier.coef_[0].tolist(),
             'intercept': float(classifier.intercept_[0]), 'evaluation': report}
    corpus_text = '\n'.join(json.dumps(r, ensure_ascii=False, sort_keys=True) for r in records) + '\n'
    report['corpusSha256'] = hashlib.sha256(corpus_text.encode()).hexdigest()
    (ASSETS / 'training-corpus.jsonl').write_text(corpus_text, encoding='utf-8')
    (ASSETS / 'model.json').write_text(json.dumps(model, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (ASSETS / 'evaluation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    test_rows = [r for r in records if r['_family'] in splits['test'][:3]]
    a = [r.copy() for r in test_rows if r['_market'] == 0]
    b = [r.copy() for r in test_rows if r['_market'] == 1]
    # A has a missing item, an incomplete item and one ambiguous duplicate offer in B.
    missing_id = a[-1]['_sku']
    b = [r for r in b if r['_sku'] != missing_id]
    b.append(dict(b[0], id='B-duplicate'))
    a.append({'id': 'A-unknown', 'title': 'Игрушка для питомца', 'brand': '', 'price': 120})
    write_catalog(ASSETS / 'catalog-a.csv', a)
    write_catalog(ASSETS / 'catalog-b.csv', b)
    truth = {r['id']: [p['id'] for p in b if p.get('_sku') == r.get('_sku') and r.get('_sku')] for r in a}
    (ASSETS / 'demo-truth.json').write_text(json.dumps(truth, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({k: report[k] for k in ('records', 'canonicalProducts', 'threshold', 'test', 'baseline', 'withAttributeChecks')}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
