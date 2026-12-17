"""Build the coursework by transplanting an authored body into the supplied DOCX.

Requires Python with python-docx, Pillow and lxml. The original file is read-only.
Word refresh/export is a separate step. All untouched package members retain
their original bytes, including template styles, numbering, footer and logo.
"""
import copy
import hashlib
import io
import os
import json
import re
import zipfile
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.enum.text import WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.shared import Cm, Pt, RGBColor
from PIL import Image, ImageDraw, ImageFont
from front_matter import add_assignment_form, add_normcontrol_form, SUPERVISOR_NAME, SUPERVISOR_POSITION

ROOT = Path(__file__).resolve().parents[2]
REF = ROOT / 'docs/coursework/template/Курсовая работа Каринцев.docx'
OUT = Path(os.environ.get('ROMA_REPORT_OUTPUT', str(ROOT / 'docs/artifacts/Курсовая работа — сопоставление зоотоваров — итог.docx')))
SOURCE = Path(os.environ.get('ROMA_REPORT_SOURCE', str(ROOT / 'docs/coursework/pet-product-matching.md')))
LAB_MODE = os.environ.get('ROMA_REPORT_KIND') == 'labs'
TMP = ROOT / '.roma-local/coursework'
SOURCE_HASH = '1fcd72ab441827aa975b5e3ac6501a0237dde5ca34db52a9947d73277c61baea'
TOPIC = 'Разработка модели машинного обучения для автоматического сопоставления идентичных зоотоваров на различных маркетплейсах'


def run_font(run, size=14, bold=False, italic=False):
    run.font.name = 'Times New Roman'
    run.font.size = Pt(size)
    run.font.color.rgb = RGBColor(0, 0, 0)
    run.font.bold = bold
    run.font.italic = italic
    rpr = run._r.get_or_add_rPr()
    for element in rpr.findall(qn('w:color')):
        for key in ('themeColor', 'themeTint', 'themeShade'):
            element.attrib.pop(qn('w:' + key), None)
    rpr.get_or_add_rFonts().set(qn('w:eastAsia'), 'Times New Roman')


def format_body(p, indent=True, size=14):
    p.style = 'Normal'
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    pf = p.paragraph_format
    pf.first_line_indent = Cm(1.25) if indent else Cm(0)
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    pf.line_spacing = 1.5
    pf.widow_control = True
    for r in p.runs:
        run_font(r, size)
    return p


def add_body(d, value):
    paragraph = format_body(d.add_paragraph())
    if re.fullmatch(r'https://\S+', value):
        link = OxmlElement('w:hyperlink')
        link.set(qn('r:id'), d.part.relate_to(value, RT.HYPERLINK, is_external=True))
        run = OxmlElement('w:r')
        properties = OxmlElement('w:rPr')
        fonts = OxmlElement('w:rFonts'); fonts.set(qn('w:ascii'), 'Times New Roman'); fonts.set(qn('w:hAnsi'), 'Times New Roman')
        size = OxmlElement('w:sz'); size.set(qn('w:val'), '28')
        color = OxmlElement('w:color'); color.set(qn('w:val'), '0563C1')
        underline = OxmlElement('w:u'); underline.set(qn('w:val'), 'single')
        for element in (fonts, size, color, underline): properties.append(element)
        run.append(properties)
        text = OxmlElement('w:t'); text.text = value; run.append(text)
        link.append(run); paragraph._p.append(link)
    else:
        run_font(paragraph.add_run(value))
    if value.rstrip().endswith(':'):
        paragraph.paragraph_format.keep_with_next = True
    return paragraph


def add_qr_links(d):
    table = d.add_table(rows=1, cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    properties = table._tbl.tblPr
    borders = OxmlElement('w:tblBorders')
    for edge in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
        border = OxmlElement('w:' + edge); border.set(qn('w:val'), 'nil'); borders.append(border)
    properties.append(borders)
    table.rows[0]._tr.get_or_add_trPr().append(OxmlElement('w:cantSplit'))
    for cell, filename, title in zip(table.rows[0].cells, ('repository-qr.png', 'docker-qr.png'), ('Репозиторий проекта', 'Инструкция запуска в Docker')):
        cell.width = Cm(8.25)
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
        p = format_body(cell.paragraphs[0], indent=False)
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.line_spacing = 1.0
        p.paragraph_format.keep_with_next = True
        p.add_run().add_picture(str(ROOT / 'docs/coursework/assets' / filename), width=Cm(5.5))
        p = format_body(cell.add_paragraph(title), indent=False, size=12)
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.line_spacing = 1.0
    return table


def add_heading(d, value, level, number):
    p = format_body(d.add_paragraph(value), indent=level != 1)
    p.paragraph_format.keep_with_next = True
    p.paragraph_format.keep_together = True
    if level == 1:
        p.style = 'Heading 1'
        p.paragraph_format.page_break_before = True
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(6)
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.first_line_indent = Cm(0)
    else:
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.space_before = Pt(6)
        p.paragraph_format.space_after = Pt(0)
        outline = OxmlElement('w:outlineLvl')
        outline.set(qn('w:val'), '1')
        p._p.get_or_add_pPr().append(outline)
    for r in p.runs:
        run_font(r, bold=True)
    if level == 1:
        start = OxmlElement('w:bookmarkStart')
        start.set(qn('w:id'), str(10000 + number))
        start.set(qn('w:name'), f'chapter_{number}')
        end = OxmlElement('w:bookmarkEnd')
        end.set(qn('w:id'), str(10000 + number))
        p._p.insert(1, start)
        p._p.append(end)
    return p


def caption(d, value, figure=False):
    p = format_body(d.add_paragraph(value), indent=False)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER if figure else WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_before = Pt(3)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.keep_with_next = not figure
    return p


def add_table(d, rows, title):
    caption(d, title)
    table = d.add_table(rows=1, cols=len(rows[0]))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    if len(rows[0]) == 6:
        widths = [6.0, 2.4, 2.2, 2.2, 1.8, 1.9]
    elif len(rows[0]) == 5:
        widths = [3.8, 2.3, 2.3, 4.0, 4.1]
    elif len(rows[0]) == 3:
        widths = [4.8, 6.0, 5.7]
    else:
        widths = [8.2, 8.3]
    widths = [w * 16.5 / sum(widths) for w in widths]
    for col, width in zip(table.columns, widths):
        col.width = Cm(width)
    borders = OxmlElement('w:tblBorders')
    for edge in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
        b = OxmlElement('w:' + edge)
        for key, val in {'val': 'single', 'sz': '4', 'color': '000000'}.items():
            b.set(qn('w:' + key), val)
        borders.append(b)
    table._tbl.tblPr.append(borders)
    for index, values in enumerate(rows):
        cells = table.rows[0].cells if index == 0 else table.add_row().cells
        trpr = table.rows[index]._tr.get_or_add_trPr()
        trpr.append(OxmlElement('w:cantSplit'))
        if index == 0:
            trpr.append(OxmlElement('w:tblHeader'))
        for i, (cell, value) in enumerate(zip(cells, values)):
            cell.width = Cm(widths[i])
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            tcpr = cell._tc.get_or_add_tcPr()
            margins = OxmlElement('w:tcMar')
            for edge in ('top', 'bottom', 'left', 'right'):
                margin = OxmlElement('w:' + edge)
                margin.set(qn('w:w'), '70')
                margin.set(qn('w:type'), 'dxa')
                margins.append(margin)
            tcpr.append(margins)
            if index == 0:
                shade = OxmlElement('w:shd'); shade.set(qn('w:fill'), 'E7E6E6'); tcpr.append(shade)
            p = cell.paragraphs[0]
            p.text = value
            cell_size = 10 if i == 0 and index > 0 and 'Изменения в группе' in title else 11
            format_body(p, indent=False, size=cell_size)
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT if i == 0 or len(values) < 5 else WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.line_spacing = 1.0
            p.paragraph_format.keep_with_next = index == 0
            for r in p.runs:
                run_font(r, size=cell_size, bold=index == 0)
    after = d.add_paragraph()
    after.paragraph_format.space_after = Pt(0)
    after.paragraph_format.space_before = Pt(0)
    after.paragraph_format.line_spacing = 0.25
    after.paragraph_format.keep_with_next = True
    run_font(after.add_run(''), size=2)


def architecture():
    image = Image.new('RGB', (1600, 620), 'white')
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype('C:/Windows/Fonts/times.ttf', 34)
    small = ImageFont.truetype('C:/Windows/Fonts/times.ttf', 30)
    boxes = [(25, 45, 505, 230), (560, 45, 1040, 230), (1095, 45, 1575, 230),
             (1095, 385, 1575, 570), (560, 385, 1040, 570), (25, 385, 505, 570)]
    texts = [('Каталоги A и B', 'CSV или XLSX'), ('Импорт и нормализация', 'Единая схема и фасовки'),
             ('Поиск кандидатов', 'TF-IDF и GTIN'), ('Классификатор', '26 признаков пары'),
             ('Проверка характеристик', 'Решение и альтернативы'), ('Интерфейс RomaAI', 'Проверка и CSV-выгрузка')]
    for (x0,y0,x1,y1), (title, line) in zip(boxes,texts):
        draw.rectangle((x0,y0,x1,y1), outline='black', width=3)
        draw.text(((x0+x1)/2,y0+60),title,font=font,anchor='mm',fill='black')
        draw.text(((x0+x1)/2,y0+115),line,font=small,anchor='mm',fill='black')
    for a,b in [((505,137),(560,137)),((1040,137),(1095,137)),((1335,230),(1335,385)),((1095,477),(1040,477)),((560,477),(505,477))]:
        draw.line((a,b),fill='black',width=4)
        x,y=b; dx,dy=b[0]-a[0],b[1]-a[1]
        triangle=[(x,y),(x-14 if dx>0 else x+14 if dx<0 else x-9,y-9 if dx else y-14),
                  (x-14 if dx>0 else x+14 if dx<0 else x+9,y+9 if dx else y-14)]
        draw.polygon(triangle,fill='black')
    image.save(TMP / 'architecture.png', dpi=(240,240))


def system_architecture():
    image = Image.new('RGB', (1600, 900), 'white')
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype('C:/Windows/Fonts/times.ttf', 37)
    small = ImageFont.truetype('C:/Windows/Fonts/times.ttf', 29)
    def box(x, y, title, lines, width=480, height=150):
        draw.rectangle((x,y,x+width,y+height),outline='black',width=3)
        draw.text((x+width/2,y+32),title,font=font,anchor='mm',fill='black')
        for i,line in enumerate(lines):
            draw.text((x+width/2,y+77+34*i),line,font=small,anchor='mm',fill='black')
    def arrow(points):
        draw.line(points,fill='black',width=3)
        x,y=points[-1]
        draw.polygon([(x,y),(x-8,y-14),(x+8,y-14)],fill='black')
    box(560,15,'Интерфейс RomaAI',['Svelte в браузере','Импорт и ручная проверка'])
    box(560,210,'HTTP API',['POST /api/pet','Проверка входных данных'])
    box(25,440,'Каталог A',['CSV или XLSX','До 2000 товаров'])
    box(560,440,'Модуль сопоставления',['Нормализация и признаки','Поиск кандидатов'])
    box(1095,440,'Каталог B',['CSV или XLSX','Товары для поиска'])
    box(25,695,'Docker',['Один переносимый образ','Порт 8095 → 8080'])
    box(560,695,'Сохранённая модель',['pet-match-1.0','JSON без переобучения'])
    box(1095,695,'Python и scikit-learn',['TF-IDF и 26 признаков','Логистическая регрессия'])
    arrow([(800,165),(800,210)])
    for center in (265,800,1335):
        arrow([(800,360),(800,397),(center,397),(center,440)])
        arrow([(center,590),(center,695)])
    asset = ROOT / 'docs/coursework/assets/system-architecture.png'
    asset.parent.mkdir(parents=True,exist_ok=True)
    image.save(asset,dpi=(240,240))


def expanded_content():
    base = ROOT / 'docs/coursework'
    content = SOURCE.read_text(encoding='utf-8')
    for _ in range(5):
        if '{{INCLUDE:' not in content: break
        content = re.sub(r'\{\{INCLUDE:([^}]+)\}\}',
                         lambda match: (base / match.group(1)).read_text(encoding='utf-8'),content)
    assert '{{INCLUDE:' not in content, 'Unresolved document include'
    table_number = 0
    table_references = {}
    def table_caption(match):
        nonlocal table_number
        table_number += 1
        table_references.setdefault(int(match.group(1)),table_number)
        return 'Таблица ' + str(table_number) + ' — '
    content = re.sub(r'^Таблица (\d+) — ',table_caption,content,flags=re.M)
    content = re.sub(r'(?<=таблице )(\d+)',
                     lambda match: str(table_references.get(int(match.group(1)),int(match.group(1)))),content)
    figure_number = 0
    def figure_caption(match):
        nonlocal figure_number
        figure_number += 1
        return 'Рисунок ' + str(figure_number) + ' — '
    return re.sub(r'Рисунок \d+ — ',figure_caption,content)


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    TMP.mkdir(parents=True, exist_ok=True)
    assert hashlib.sha256(REF.read_bytes()).hexdigest() == SOURCE_HASH, 'Reference template changed'
    with zipfile.ZipFile(REF) as z:
        inventory = {n: {'size': len(z.read(n)), 'sha256': hashlib.sha256(z.read(n)).hexdigest()} for n in z.namelist()}
    (TMP / 'template-inventory.json').write_text(json.dumps({'referenceSha256': SOURCE_HASH, 'parts': inventory}, indent=2), encoding='utf-8')
    architecture()
    document = Document(REF)
    paragraphs = document.paragraphs
    toc_properties = copy.deepcopy(paragraphs[29]._p.pPr)
    # Keep the title-page runs, formatting and logo; apply the user's signer correction.
    for index in (19, 21):
        matches = [r for r in paragraphs[index].runs if r.text == 'доц. кафедры ИСУИР Бахтеев С.А.']
        assert len(matches) == 1, 'Expected one source signer run'
        matches[0].text = SUPERVISOR_POSITION + ' ' + SUPERVISOR_NAME
        # Wrap the longer position/name within the right-hand signature column.
        # Retain the source font, underline, blank dates and all title paragraphs.
        pf = paragraphs[index].paragraph_format
        pf.left_indent = Cm(8)
        pf.first_line_indent = Cm(-8)
        pf.tab_stops.clear_all()
        pf.tab_stops.add_tab_stop(Cm(8), WD_TAB_ALIGNMENT.LEFT)
        pf.line_spacing = 1.0
        paragraphs[index].alignment = WD_ALIGN_PARAGRAPH.LEFT
        paragraphs[index + 1].paragraph_format.line_spacing = 1.0
    topic_p = paragraphs[16]
    first = topic_p.runs[0]
    for r in list(topic_p._p.findall(qn('w:r'))): topic_p._p.remove(r)
    run = topic_p.add_run('на тему «' + TOPIC + '»')
    run_font(run)
    if not LAB_MODE:
        for index, value in ((14, 'КУРСОВАЯ РАБОТА'),
                             (15, 'по дисциплине «Машинное обучение»')):
            p = paragraphs[index]
            p.runs[0].text = value
            for r in p.runs[1:]: r.text = ''
    if LAB_MODE:
        for index, value in ((14, 'ОТЧЁТ ПО ЛАБОРАТОРНЫМ РАБОТАМ № 1–4'),
                             (16, 'Развертывание Open WebUI, RAG, голос, распознавание объектов и синхронизация губ')):
            p = paragraphs[index]
            p.runs[0].text = value
            for r in p.runs[1:]: r.text = ''
        for p in paragraphs[21:27]:
            p._p.getparent().remove(p._p)
        for r in paragraphs[19].runs:
            r.text = r.text.replace('Руководитель', 'Проверил')
    # Remove the old body only; keep sectPr and all template page furniture.
    body = document._element.body
    start = list(body).index(paragraphs[28]._p)
    for element in list(body)[start:]:
        if element.tag != qn('w:sectPr'):
            body.remove(element)
    content = expanded_content()
    headings = [line[2:].strip() for line in content.splitlines() if line.startswith('# ')]
    p = document.add_paragraph('СОДЕРЖАНИЕ')
    format_body(p, indent=False)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.page_break_before = True
    p.paragraph_format.space_after = Pt(10)
    for r in p.runs: run_font(r, bold=True)
    for i, heading in enumerate(headings):
        p = document.add_paragraph()
        p._p.insert(0, copy.deepcopy(toc_properties))
        p.paragraph_format.first_line_indent = Cm(0)
        p.paragraph_format.line_spacing = 1.5
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        run_font(p.add_run(heading + '\t'))
        field = OxmlElement('w:fldSimple')
        field.set(qn('w:instr'), f' PAGEREF chapter_{i} \\h ')
        r = OxmlElement('w:r'); t = OxmlElement('w:t'); t.text = '0'; r.append(t); field.append(r); p._p.append(field)
    lines = content.splitlines()
    i = 0; chapter = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line: i += 1; continue
        if line.startswith('# '):
            heading = line[2:]
            display = 'З А Д А Н И Е' if heading == 'ЗАДАНИЕ НА КУРСОВОЙ ПРОЕКТ' else heading
            add_heading(document,display,1,chapter); chapter += 1
        elif line.startswith('## '):
            add_heading(document,line[3:],2,chapter)
        elif line == '{{ASSIGNMENT_FORM}}':
            add_assignment_form(document, TOPIC)
        elif line == '{{NORMCONTROL_FORM}}':
            add_normcontrol_form(document)
        elif line == '{{QR_LINKS}}':
            add_qr_links(document)
        elif line.startswith('|'):
            table_lines=[]
            while i < len(lines) and lines[i].strip().startswith('|'):
                table_lines.append(lines[i].strip()); i+=1
            rows = [[v.strip() for v in l.strip('|').split('|')] for l in table_lines if not re.match(r'^\|\s*[-:]+',l)]
            while i < len(lines) and not lines[i].strip(): i+=1
            title = lines[i].strip() if i < len(lines) and lines[i].strip().startswith('Таблица ') else ''
            add_table(document, rows, title)
            if title: i+=1
            continue
        elif line.startswith('{{FIGURE:'):
            filename, title = line.removeprefix('{{FIGURE:').removesuffix('}}').split('|',1)
            p = format_body(document.add_paragraph(),indent=False)
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.keep_with_next = True
            p.paragraph_format.space_before = Pt(6)
            asset_dir = ROOT / ('docs/labs/assets' if LAB_MODE else 'docs/coursework/assets')
            asset = TMP / filename if filename == 'architecture.png' else asset_dir / filename
            p.add_run().add_picture(str(asset),width=Cm(16.5))
            caption(document,title,figure=True)
        elif line.startswith('$$'):
            p = format_body(document.add_paragraph(), indent=False)
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_before = Pt(3)
            p.paragraph_format.space_after = Pt(3)
            math = OxmlElement('m:oMath'); mr=OxmlElement('m:r'); mt=OxmlElement('m:t'); mt.text=line[2:-2]; mr.append(mt); math.append(mr); p._p.append(math)
        elif line.startswith('```'):
            i+=1
            code_end = i
            while code_end < len(lines) and not lines[code_end].startswith('```'):
                code_end += 1
            while i < len(lines) and not lines[i].startswith('```'):
                # Commands are editable monospaced text and wrap at legal spaces.
                p = format_body(document.add_paragraph(lines[i]),indent=False,size=10)
                p.alignment = WD_ALIGN_PARAGRAPH.LEFT
                p.paragraph_format.line_spacing = 1.0
                p.paragraph_format.space_after = Pt(5)
                p.paragraph_format.keep_with_next = code_end - i <= 12 and i < code_end - 1
                for r in p.runs: r.font.name='Consolas'; r.font.size=Pt(10)
                i+=1
        else:
            add_body(document, line)
        i+=1
    # Do not let Word's theme apply a blue heading color; direct source-like black is explicit.
    settings = document.settings.element
    update = OxmlElement('w:updateFields'); update.set(qn('w:val'),'true'); settings.append(update)
    buf = io.BytesIO(); document.save(buf)
    allowed = {'word/document.xml','word/_rels/document.xml.rels','[Content_Types].xml','word/settings.xml'}
    with zipfile.ZipFile(REF) as original, zipfile.ZipFile(buf) as authored, zipfile.ZipFile(OUT,'w',zipfile.ZIP_DEFLATED) as target:
        for info in original.infolist():
            target.writestr(info, authored.read(info.filename) if info.filename in allowed else original.read(info.filename))
        for info in authored.infolist():
            if info.filename not in original.namelist():
                target.writestr(info,authored.read(info.filename))
    with zipfile.ZipFile(OUT) as final:
        changed = [n for n, meta in inventory.items() if hashlib.sha256(final.read(n)).hexdigest()!=meta['sha256']]
    assert set(changed) <= allowed, changed
    print(json.dumps({'output':str(OUT),'changedParts':changed,'characters':len(content),'headings':headings},ensure_ascii=False,indent=2))


if __name__ == '__main__': main()
