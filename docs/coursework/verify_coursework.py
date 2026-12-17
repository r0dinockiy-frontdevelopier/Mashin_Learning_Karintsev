"""Finalize Word-refreshed page-reference fields and render pages for inspection."""
import hashlib
import copy
import argparse
import json
import re
import zipfile
import shutil
from pathlib import Path
from lxml import etree
import pypdfium2 as pdfium
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[2]
TMP = ROOT / '.roma-local/coursework'
FINAL = ROOT / 'docs/artifacts/Курсовая работа — сопоставление зоотоваров — итог.docx'
NS = {'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
      'r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}


def rels(z):
    tree = etree.fromstring(z.read('word/_rels/document.xml.rels'))
    return {e.get('Id'): e.get('Target') for e in tree}


def main():
    global TMP, FINAL
    parser = argparse.ArgumentParser()
    parser.add_argument('--qa-dir', type=Path)
    parser.add_argument('--input', type=Path)
    options = parser.parse_args()
    if options.input: FINAL = options.input
    inventory_path = TMP / 'template-inventory.json'
    if options.qa_dir:
        TMP = options.qa_dir
    with zipfile.ZipFile(FINAL) as final, zipfile.ZipFile(TMP / 'word-refresh.docx') as word:
        updated = word.read('word/document.xml')
        tree = etree.fromstring(updated)
        needed = set(tree.xpath('//@r:embed | //@r:id', namespaces=NS))
        before, after = rels(final), rels(word)
        # Word renumbers used relationships and image filenames when saving.
        # Remap by semantic target, and by SHA-256 for media, to retain the
        # original package and its untouched styles/footer/media byte-for-byte.
        remap = {}
        for key in needed:
            target = after[key]
            if target.startswith('media/'):
                digest = hashlib.sha256(word.read('word/' + target)).hexdigest()
                matches = [old for old, value in before.items() if value.startswith('media/') and
                           hashlib.sha256(final.read('word/' + value)).hexdigest() == digest]
            else:
                matches = [old for old, value in before.items() if value == target]
            assert len(matches) == 1, (key,target,matches)
            remap[key] = matches[0]
        for element in tree.iter():
            for local in ('id','embed','link'):
                attr = '{' + NS['r'] + '}' + local
                if attr in element.attrib:
                    element.set(attr,remap[element.get(attr)])
        template_tree = etree.fromstring(final.read('word/document.xml'))
        section = tree.find('.//w:sectPr',NS)
        section.getparent().replace(section,copy.deepcopy(template_tree.find('.//w:sectPr',NS)))
        updated = etree.tostring(tree,xml_declaration=True,encoding='UTF-8',standalone=True)
        newpath = TMP / 'finalized.docx'
        with zipfile.ZipFile(newpath,'w',zipfile.ZIP_DEFLATED) as out:
            for item in final.infolist():
                out.writestr(item, updated if item.filename == 'word/document.xml' else final.read(item.filename))
    try:
        newpath.replace(FINAL)
    except PermissionError:
        # A document preview may allow writing but deny Windows delete/rename.
        # Reuse the fully written QA copy without changing the OOXML package.
        shutil.copyfile(newpath, FINAL)
    inventory = json.loads(inventory_path.read_text())
    editable = {'word/document.xml','word/settings.xml','word/_rels/document.xml.rels','[Content_Types].xml'}
    with zipfile.ZipFile(FINAL) as final:
        changed = [n for n, info in inventory['parts'].items() if hashlib.sha256(final.read(n)).hexdigest() != info['sha256']]
        assert set(changed) <= editable, changed
        original = etree.fromstring(zipfile.ZipFile(ROOT / 'docs/coursework/template/Курсовая работа Каринцев.docx').read('word/document.xml'))
        for part in ('pgSz','pgMar','titlePg','footerReference'):
            a,b = original.find('.//w:sectPr/w:'+part,NS), tree.find('.//w:sectPr/w:'+part,NS)
            assert a.attrib == b.attrib, 'Section geometry changed'
        text = ''.join(tree.xpath('//w:t/text()',namespaces=NS))
        assert 'ПУЛЬС' not in text and 'на базе React' not in text
        assert ('Разработка модели машинного обучения' in text or 'ОТЧЁТ ПО ЛАБОРАТОРНЫМ РАБОТАМ' in text)
    pdf = PdfReader(TMP / 'final.pdf')
    pages = []
    for i,p in enumerate(pdf.pages):
        text = p.extract_text() or ''
        pages.append({'page':i+1,'characters':len(text),'text':text})
    (TMP / 'final-page-text.json').write_text(json.dumps(pages,ensure_ascii=False,indent=2),encoding='utf-8')
    render = TMP / 'final-pages'; render.mkdir(exist_ok=True)
    doc = pdfium.PdfDocument(str(TMP / 'final.pdf'))
    for i in range(len(doc)):
        doc[i].render(scale=1.3).to_pil().save(render / f'page-{i+1}.png')
    print(json.dumps({'pages':len(pages),'changedParts':changed,'contents':pages[1]['text'],
                      'referenceUnchanged':hashlib.sha256((ROOT/'docs/coursework/template/Курсовая работа Каринцев.docx').read_bytes()).hexdigest()==inventory['referenceSha256'],
                      'pageDensity':[(p['page'],p['characters']) for p in pages]},ensure_ascii=False,indent=2))


if __name__ == '__main__': main()
