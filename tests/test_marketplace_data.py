"""Independent checks of synthetic benchmark identity and import contracts."""
import csv
import io
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from pet_matching.core import load_catalog, normalize_product, conflicts, valid_gtin
from pet_matching.train import BRANDS


class MarketplaceDataTests(unittest.TestCase):
    def dataset(self):
        from pet_matching.generate_marketplaces import build_dataset
        return build_dataset()

    def test_generator_is_available_and_deterministic(self):
        try:
            from pet_matching.generate_marketplaces import build_dataset
        except ImportError:
            self.fail('Independent marketplace dataset generator is missing')
        self.assertEqual(build_dataset(), build_dataset())
        self.assertNotEqual(build_dataset(), build_dataset(seed=17))

    def test_truth_covers_offers_without_training_identity_leakage(self):
        catalogs, truth = self.dataset()
        self.assertEqual([len(catalogs[k]) for k in ('ozon', 'wb')], [240, 256])
        all_ids = [r['id'] for rows in catalogs.values() for r in rows]
        self.assertEqual(len(set(all_ids)), 496)
        self.assertEqual(set(all_ids), set(truth['offers']))
        self.assertEqual(len(truth['left']), 240)
        self.assertEqual(sum(not r['expectedRightIds'] for r in truth['left']), 48)
        self.assertEqual(sum(len(r['expectedRightIds']) == 2 for r in truth['left']), 16)
        self.assertTrue(truth['synthetic'])
        for rows in catalogs.values():
            for row in rows:
                self.assertNotIn(row['brand'], BRANDS)
                self.assertEqual(row['data_origin'], 'synthetic')
                self.assertNotIn(truth['offers'][row['id']]['productId'], str(row))
                self.assertEqual(row['url'], '')
                if row['gtin']:
                    self.assertTrue(valid_gtin(row['gtin']))
        right_ids = {r['id'] for r in catalogs['wb']}
        for case in truth['left']:
            product_id = truth['offers'][case['leftId']]['productId']
            expected = {i for i in right_ids if truth['offers'][i]['productId'] == product_id}
            self.assertEqual(set(case['expectedRightIds']), expected)

    def test_catalogs_import_and_genuine_pairs_do_not_conflict(self):
        catalogs, truth = self.dataset()
        imported = {}
        for marketplace, rows in catalogs.items():
            stream = io.StringIO(newline='')
            writer = csv.DictWriter(stream, fieldnames=list(rows[0]), delimiter=';')
            writer.writeheader()
            writer.writerows(rows)
            result = load_catalog(stream.getvalue().encode('utf-8-sig'), marketplace + '.csv')
            self.assertEqual(len(result['products']), len(rows))
            imported.update({p['id']: p for p in result['products']})
        for case in truth['left']:
            for right_id in case['expectedRightIds']:
                self.assertEqual(conflicts(imported[case['leftId']], imported[right_id]), [],
                                 (case['leftId'], right_id))

    def test_different_canonical_products_have_different_full_identity(self):
        _, truth = self.dataset()
        fields = ('brand', 'category', 'animal', 'flavor', 'weight_g', 'volume_ml',
                  'pack', 'size', 'color', 'variant')
        signatures = [tuple(p.get(k, '') for k in fields) for p in truth['products'].values()]
        self.assertEqual(len(signatures), len(set(signatures)))

    def test_metrics_distinguish_absence_abstention_and_wrong_selection(self):
        from pet_matching.evaluate_marketplaces import catalog_metrics
        def result(left, right, status, candidates):
            return {'leftId': left, 'rightId': right, 'status': status,
                    'candidates': [{'rightId': i} for i in candidates]}
        rows = [result('a', 'good-a', 'match', ['good-a']),
                result('b', 'wrong', 'match', ['wrong', 'good-b']),
                result('c', 'good-c', 'review', ['good-c']),
                result('d', '', 'unmatched', []),
                result('e', 'wrong', 'review', ['wrong'])]
        expected = {'a': {'good-a'}, 'b': {'good-b'}, 'c': {'good-c'}, 'd': set(), 'e': set()}
        report = catalog_metrics(rows, expected)
        self.assertEqual(report['automaticPrecision'], 1 / 2)
        self.assertEqual(report['correctAutomaticRecall'], 1 / 3)
        self.assertEqual(report['automaticCoverage'], 2 / 5)
        self.assertEqual(report['candidateRecallAt1'], 2 / 3)
        self.assertEqual(report['candidateRecallAt3'], 1)
        self.assertEqual(report['correctAbsence'], 1)
        self.assertEqual(report['reviewOnAbsent'], 1)
        self.assertIsNone(catalog_metrics([], {})['automaticPrecision'])


if __name__ == '__main__':
    unittest.main()
