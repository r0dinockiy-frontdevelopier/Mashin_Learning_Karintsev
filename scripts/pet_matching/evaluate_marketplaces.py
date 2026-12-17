"""Evaluate unchanged model on independent synthetic catalogs, without fitting."""
import hashlib
import json
import sys
import time
from collections import Counter
from pathlib import Path
from sklearn.neighbors import NearestNeighbors

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pet_matching.core import ASSETS, load_catalog, load_model, match_catalogs, export_csv, vectorizer_from_model, score_features
from pet_matching.generate_marketplaces import CATALOGS, OUT
from pet_matching.train import matrix, metrics


def catalog_metrics(rows, expected):
    """All denominator definitions are explicit; abstention is not a match."""
    positive = [r for r in rows if expected[r['leftId']]]
    absent = [r for r in rows if not expected[r['leftId']]]
    automatic = [r for r in rows if r['status'] == 'match']
    correct_auto = sum(r['rightId'] in expected[r['leftId']] for r in automatic)
    top1 = sum(bool(r['candidates']) and r['candidates'][0]['rightId'] in expected[r['leftId']] for r in positive)
    top3 = sum(any(c['rightId'] in expected[r['leftId']] for c in r['candidates']) for r in positive)
    return {'leftProducts': len(rows), 'withCounterpart': len(positive), 'withoutCounterpart': len(absent),
            'automaticMatches': len(automatic), 'correctAutomatic': correct_auto,
            'wrongAutomatic': len(automatic) - correct_auto,
            'automaticPrecision': correct_auto / len(automatic) if automatic else None,
            'correctAutomaticRecall': correct_auto / len(positive) if positive else None,
            'automaticCoverage': len(automatic) / len(rows) if rows else None,
            'review': sum(r['status'] == 'review' for r in rows),
            'unmatched': sum(r['status'] == 'unmatched' for r in rows),
            'correctTop1Candidate': top1, 'candidateRecallAt1': top1 / len(positive) if positive else None,
            'correctWithinTop3': top3, 'candidateRecallAt3': top3 / len(positive) if positive else None,
            'correctAbsence': sum(r['status'] == 'unmatched' for r in absent),
            'falseAutomaticOnAbsent': sum(r['status'] == 'match' for r in absent),
            'reviewOnAbsent': sum(r['status'] == 'review' for r in absent)}


def main():
    manifest = json.loads((OUT / 'manifest.json').read_text(encoding='utf-8'))
    for name, digest in manifest['sha256'].items():
        source = CATALOGS if name.endswith('.csv') else OUT
        assert hashlib.sha256((source / name).read_bytes()).hexdigest() == digest, f'Changed input: {name}'
    truth = json.loads((OUT / 'ground-truth.json').read_text(encoding='utf-8'))
    expected = {r['leftId']: set(r['expectedRightIds']) for r in truth['left']}
    cases = {r['leftId']: r['case'] for r in truth['left']}
    catalogs = {k: load_catalog((CATALOGS / f'{k}-synthetic.csv').read_bytes(), f'{k}-synthetic.csv') for k in ('ozon', 'wb')}
    left, right = catalogs['ozon']['products'], catalogs['wb']['products']
    model_path = ASSETS / 'model.json'
    model_hash = hashlib.sha256(model_path.read_bytes()).hexdigest()
    model = load_model()
    started = time.perf_counter()
    matched = match_catalogs(left, right, model)
    seconds = time.perf_counter() - started
    all_metrics = catalog_metrics(matched['rows'], expected)
    slices = {case: catalog_metrics([r for r in matched['rows'] if cases[r['leftId']] == case], expected)
              for case in sorted(set(cases.values()))}
    # Diagnose the cutoff separately from the returned, filtered top-three list.
    vectorizer = vectorizer_from_model(model)
    lv, rv = vectorizer.transform([p['text'] for p in left]), vectorizer.transform([p['text'] for p in right])
    neighbors = NearestNeighbors(n_neighbors=min(15, len(right)), metric='cosine', algorithm='brute', n_jobs=1).fit(rv)
    _, indices = neighbors.kneighbors(lv)
    retrieval = {}
    for case in sorted(set(cases.values())):
        eligible = [i for i, p in enumerate(left) if cases[p['id']] == case and expected[p['id']]]
        raw_count = augmented_count = 0
        for i in eligible:
            a = left[i]
            raw_ids = {right[int(j)]['id'] for j in indices[i]}
            augmented = raw_ids | {b['id'] for b in right if a['gtin'] and a['gtin'] == b['gtin']}
            raw_count += bool(raw_ids & expected[a['id']])
            augmented_count += bool(augmented & expected[a['id']])
        retrieval[case] = {'withCounterpart': len(eligible), 'correctWithinTextTop15': raw_count,
                           'correctAfterGtinOverride': augmented_count,
                           'rescuedByGtin': augmented_count - raw_count,
                           'missingBeforeConflictFiltering': len(eligible) - augmented_count}
    # All cross-market pairs within each independently generated family,
    # including no-match near neighbours and duplicate seller offers.
    import csv
    def raw_rows(market):
        with (CATALOGS / f'{market}-synthetic.csv').open(encoding='utf-8-sig', newline='') as stream:
            return list(csv.DictReader(stream, delimiter=';'))
    raw_left, raw_right = raw_rows('ozon'), raw_rows('wb')
    offers = truth['offers']
    pairs = [(a, b, int(offers[a['id']]['productId'] == offers[b['id']]['productId']))
             for a in raw_left for b in raw_right
             if offers[a['id']]['familyId'] == offers[b['id']]['familyId']]
    x, y, _, _ = matrix(pairs, vectorizer_from_model(model))
    pair_metrics = metrics(y, score_features(x, model) >= model['threshold'])
    report = {'date': '2026-12-09', 'synthetic': True, 'seed': manifest['seed'],
              'modelVersion': model['version'], 'modelSha256': model_hash,
              'inputSha256': manifest['sha256'], 'threshold': model['threshold'],
              'reviewThreshold': model['reviewThreshold'], 'modelRefitted': False,
              'catalogMatching': all_metrics, 'rightOffers': len(right),
              'slices': slices, 'candidateRetrieval': retrieval, 'hardPairClassification': pair_metrics,
              'caseCounts': dict(Counter(cases.values())),
              'importWarnings': {k: v['warnings'] for k, v in catalogs.items()},
              'inferenceSeconds': round(seconds, 6),
              'definitions': {
                  'automaticPrecision': 'Correct automatic / all automatic. Null if none.',
                  'correctAutomaticRecall': 'Correct automatic / left offers with a counterpart. Wrong matches do not count.',
                  'automaticCoverage': 'All automatic / all 240 left offers; not an accuracy metric.',
                  'candidateRecallAt1': 'Correct first returned surviving candidate / left offers with a counterpart, irrespective of decision status.',
                  'candidateRecallAt3': 'A valid counterpart among up to three returned surviving candidates / left offers with a counterpart. Includes retrieval, conflict filtering and ranking.',
                  'correctAbsence': 'True no-match left offers assigned unmatched; not classifier TN.',
                  'hardPairClassification': 'All cross-market same-family pairs, before candidate retrieval/conflict filtering/abstention. Not all Cartesian pairs.'},
              'limitations': 'Artificial marketplace-like data, not official exports or scraped cards. Brands, prices and barcodes are educational. No real-marketplace generalisation claim.'}
    assert hashlib.sha256(model_path.read_bytes()).hexdigest() == model_hash, 'Model was changed'
    (OUT / 'evaluation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (OUT / 'matching-results.csv').write_text(export_csv(matched['rows']), encoding='utf-8', newline='')
    per_row = [{**r, 'case': cases[r['leftId']], 'expectedRightIds': sorted(expected[r['leftId']]),
                'selectedCorrect': r['rightId'] in expected[r['leftId']],
                'absenceCorrect': not expected[r['leftId']] and r['status'] == 'unmatched'} for r in matched['rows']]
    (OUT / 'row-evaluation.json').write_text(json.dumps(per_row, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({k: report[k] for k in ('catalogMatching', 'hardPairClassification', 'caseCounts', 'inferenceSeconds')}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
