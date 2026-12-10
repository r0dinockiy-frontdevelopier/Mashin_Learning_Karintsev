import io
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from pet_matching.core import load_catalog, normalize_product, conflicts, match_catalogs, export_csv, load_model


class CatalogTests(unittest.TestCase):
    def test_russian_csv_delimiter_encoding_and_quotes(self):
        raw = 'Артикул;Название;Бренд;Цена\n001;"Корм; для кошек 2 кг";ЛапаПлюс;"1 200,50"\n'.encode('cp1251')
        data = load_catalog(raw, 'catalog.csv')
        self.assertEqual(data['products'][0]['id'], '001')
        self.assertEqual(data['products'][0]['amount'], 2000)
        self.assertEqual(data['products'][0]['price'], 1200.5)

    def test_reject_duplicate_ids_and_missing_title(self):
        with self.assertRaisesRegex(ValueError, 'повтор'):
            load_catalog(b'id,title\na,Food\na,Food\n', 'a.csv')
        with self.assertRaisesRegex(ValueError, '[Нн]азван'):
            load_catalog(b'id,price\na,1\n', 'a.csv')
        with self.assertRaisesRegex(ValueError, 'повтор'):
            load_catalog(b'id,title\n1,Food\n 1 ,Food\n', 'a.csv')

    def test_xlsx_and_limits(self):
        from openpyxl import Workbook
        buf = io.BytesIO()
        book = Workbook()
        book.active.append(['id', 'title', 'weight_g'])
        book.active.append(['001', 'Корм', 400])
        book.save(buf)
        self.assertEqual(load_catalog(buf.getvalue(), 'a.xlsx')['products'][0]['amount'], 400)
        with self.assertRaisesRegex(ValueError, '2000'):
            load_catalog(('id,title\n' + '\n'.join(f'{i},Корм' for i in range(2001))).encode(), 'a.csv')
        with self.assertRaisesRegex(ValueError, '8 МБ'):
            load_catalog(b'0' * (8 * 1024 * 1024 + 1), 'a.csv')

    def test_different_flavor_pack_and_unit_amount_are_not_identical(self):
        a = normalize_product({'id': 'a', 'title': 'Royal Canin корм кошкам курица 6x85 г'})
        b = normalize_product({'id': 'b', 'title': 'Роял Канин корм кошкам курица 510 г'})
        self.assertIn('Фасовка', ' '.join(conflicts(a, b)))
        c = normalize_product({'id': 'c', 'title': 'Royal Canin корм кошкам лосось 6x85 г'})
        self.assertIn('Вкус', ' '.join(conflicts(a, c)))
        self.assertEqual(a['pack'], 6)
        self.assertEqual(a['amount'], 85)

    def test_structured_attributes_use_same_normalization_as_titles(self):
        a = normalize_product({'id': 'a', 'title': 'Корм для кошек с курицей 2 кг', 'animal': 'для кошек', 'flavor': 'с курицей', 'category': 'Сухой корм для кошек'})
        b = normalize_product({'id': 'b', 'title': 'Сухой корм кошкам курица 2000 г'})
        self.assertEqual(conflicts(a, b), [])

    def test_explicit_flavor_does_not_discard_extra_ingredients(self):
        a = normalize_product({'id': 'a', 'title': 'Корм 2 кг', 'flavor': 'курица и рис'})
        b = normalize_product({'id': 'b', 'title': 'Корм 2 кг', 'flavor': 'курица'})
        self.assertTrue(any('Вкус' in reason for reason in conflicts(a, b)))

    def test_csv_export_formula_injection_is_neutralized(self):
        raw = export_csv([{'leftId': '=1+1', 'leftTitle': '@evil', 'rightId': '001', 'rightTitle': 'text', 'score': 0.9, 'status': 'review', 'reasons': ['Проверить']}])
        self.assertIn("'=1+1", raw)
        self.assertIn("'@evil", raw)


class ModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = load_model()

    def test_identical_with_reordered_title_and_units(self):
        a = normalize_product({'id': 'a', 'title': 'ЛапаПлюс сухой корм кошкам курица 2 кг', 'brand': 'ЛапаПлюс'})
        b = normalize_product({'id': 'b', 'title': 'Кошкам корм сухой ЛапаПлюс, курица, 2000 г', 'brand': 'ЛапаПлюс'})
        result = match_catalogs([a], [b], self.model)
        self.assertEqual(result['rows'][0]['rightId'], 'b')
        self.assertEqual(result['rows'][0]['status'], 'match')

    def test_close_competitors_require_review(self):
        a = normalize_product({'id': 'a', 'title': 'ЛапаПлюс сухой корм кошкам курица 2 кг', 'brand': 'ЛапаПлюс'})
        b = dict(a, id='b')
        c = dict(a, id='c')
        self.assertEqual(match_catalogs([a], [b, c], self.model)['rows'][0]['status'], 'review')

    def test_one_sided_variant_requires_review(self):
        a = normalize_product({'id': 'a', 'title': 'ЛапаПлюс шампунь 250 мл', 'brand': 'ЛапаПлюс'})
        b = normalize_product({'id': 'b', 'title': 'ЛапаПлюс шампунь 250 мл sensitive', 'brand': 'ЛапаПлюс', 'size': 'sensitive'})
        self.assertNotEqual(match_catalogs([a], [b], self.model)['rows'][0]['status'], 'match')

    def test_special_formula_in_title_is_not_silently_auto_matched(self):
        a = normalize_product({'id': 'a', 'title': 'ЛапаПлюс сухой корм кошкам курица 2 кг'})
        b = normalize_product({'id': 'b', 'title': 'ЛапаПлюс сухой корм стерилизованным кошкам курица 2 кг'})
        self.assertNotEqual(match_catalogs([a], [b], self.model)['rows'][0]['status'], 'match')

    def test_conflicts_and_unknown_attributes_do_not_auto_match(self):
        a = normalize_product({'id': 'a', 'title': 'ЛапаПлюс корм кошкам курица 2 кг'})
        b = normalize_product({'id': 'b', 'title': 'ЛапаПлюс корм кошкам курица 400 г'})
        self.assertEqual(match_catalogs([a], [b], self.model)['rows'][0]['status'], 'unmatched')
        x = normalize_product({'id': 'x', 'title': 'Неизвестный товар'})
        y = dict(x, id='y')
        self.assertNotEqual(match_catalogs([x], [y], self.model)['rows'][0]['status'], 'match')

    def test_held_out_product_families_do_not_overlap(self):
        report = self.model['evaluation']
        groups = report['splitGroups']
        self.assertFalse(set(groups['train']) & set(groups['test']))
        self.assertFalse(set(groups['train']) & set(groups['validation']))
        self.assertFalse(set(groups['test']) & set(groups['validation']))
        self.assertGreater(report['test']['positives'], 0)
        self.assertGreater(report['test']['negatives'], 0)
        self.assertGreaterEqual(report['test']['precision'], 0.8)


if __name__ == '__main__':
    unittest.main()
