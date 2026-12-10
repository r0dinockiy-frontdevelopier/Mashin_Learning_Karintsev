"""Evaluate the saved model without refitting or choosing new thresholds."""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pet_matching.core import ASSETS, load_model, vectorizer_from_model, score_features, normalize_product, match_catalogs
from pet_matching.train import build_records, make_pairs, matrix, metrics


def main():
    model = load_model()
    corpus = [json.loads(line) for line in (ASSETS / 'training-corpus.jsonl').read_text(encoding='utf-8').splitlines()]
    families = model['evaluation']['splitGroups']['test']
    pairs = make_pairs(corpus, families)
    x, y, _, _ = matrix(pairs, vectorizer_from_model(model))
    pair_metrics = metrics(y, score_features(x, model) >= model['threshold'])
    assert pair_metrics == model['evaluation']['test'], 'Saved-model evaluation differs from training report'
    subset = [r for r in corpus if r['_family'] in families]
    left = [r for r in subset if r['_market'] == 0]
    right = [r for r in subset if r['_market'] == 1]
    truth = {r['id']: r['_sku'] for r in subset}
    start = time.perf_counter()
    matched = match_catalogs([normalize_product(r) for r in left], [normalize_product(r) for r in right], model)
    seconds = time.perf_counter() - start
    auto = [r for r in matched['rows'] if r['status'] == 'match']
    correct_auto = sum(truth[r['leftId']] == truth[r['rightId']] for r in auto)
    correct_top = sum(truth[r['leftId']] == truth.get(r['rightId']) for r in matched['rows'])
    report = {'pairClassification': pair_metrics,
              'catalogMatching': {'leftProducts': len(left), 'rightProducts': len(right),
                  'automaticMatches': len(auto), 'correctAutomatic': correct_auto,
                  'automaticPrecision': correct_auto / max(len(auto), 1),
                  'automaticCoverage': len(auto) / len(left), 'correctTopCandidate': correct_top,
                  'summary': matched['summary'], 'inferenceSeconds': seconds},
              'note': 'Synthetic held-out families. Catalog metrics include candidate generation and abstention; pair metrics do not.'}
    (ASSETS / 'catalog-evaluation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
