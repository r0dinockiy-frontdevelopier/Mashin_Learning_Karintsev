"""Editable assignment and norm-control sheets matching the supplied examples."""
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT, WD_ROW_HEIGHT_RULE
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

SUPERVISOR_NAME = 'Ахметшин Д.А.'
SUPERVISOR_POSITION = 'зав. кафедрой ИСУИР'


def form_paragraph(document, value='', *, size=14, center=False, before=0, after=0):
    p = document.add_paragraph(value)
    p.style = 'Normal'
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER if center else WD_ALIGN_PARAGRAPH.JUSTIFY
    pf = p.paragraph_format
    pf.first_line_indent = Cm(0)
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.15
    pf.keep_together = True
    for r in p.runs:
        r.font.name = 'Times New Roman'
        r.font.size = Pt(size)
        r.font.color.rgb = RGBColor(0, 0, 0)
    return p


def field(document, label, value='', *, blank_lines=0, before=7):
    p = form_paragraph(document, before=before)
    for content, underline in ((label, False), (value, True)):
        r = p.add_run(content)
        r.font.name = 'Times New Roman'
        r.font.size = Pt(14)
        r.font.color.rgb = RGBColor(0, 0, 0)
        r.underline = underline
    for _ in range(blank_lines):
        line = form_paragraph(document, ' ', after=2)
        borders = OxmlElement('w:pBdr')
        bottom = OxmlElement('w:bottom')
        for key, value in (('val', 'single'), ('sz', '4'), ('space', '0'), ('color', '000000')):
            bottom.set(qn('w:' + key), value)
        borders.append(bottom)
        line._p.get_or_add_pPr().append(borders)
    return p


def signature(document, role, name):
    # Native borderless table keeps the writing area, line and labels together.
    table = document.add_table(rows=1, cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    widths = (10.2, 6.3)
    row = table.rows[0]
    row.height = Cm(2.5)
    row.height_rule = WD_ROW_HEIGHT_RULE.AT_LEAST
    row._tr.get_or_add_trPr().append(OxmlElement('w:cantSplit'))
    for column_index, (col, cell, width, values) in enumerate(zip(table.columns, row.cells, widths,
                                      ((role + ' ___________________', '(подпись)'),
                                       (name, '(инициалы, фамилия)')))):
        col.width = Cm(width)
        cell.width = Cm(width)
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.BOTTOM
        for index, value in enumerate(values):
            p = cell.paragraphs[0] if index == 0 else cell.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            pf = p.paragraph_format
            pf.first_line_indent = Cm(0)
            pf.space_before = pf.space_after = Pt(0)
            pf.line_spacing = 1.0
            pf.keep_with_next = index == 0
            r = p.add_run(value)
            r.font.name = 'Times New Roman'
            r.font.size = Pt(12 if index else 14)
            r.font.color.rgb = RGBColor(0, 0, 0)
            if index == 0 and column_index == 1:
                r.underline = True
    return table


def add_assignment_form(document, topic):
    field(document, 'на курсовую работу (проект) студенту кафедры ИСУИР ',
          'Каринцеву Роману Руслановичу, группа 831-71.', before=8, blank_lines=1)
    field(document, 'Тема работы (проекта): ', '«' + topic + '».')
    field(document, 'Исходные данные к проекту: ',
          'предметная область зоотоваров; локальный проект RomaAI на основе Open WebUI Desktop; '
          'синтетические каталоги Ozon и Wildberries; форматы CSV/XLSX.', blank_lines=1)
    field(document, 'Содержание расчетно-пояснительной записки '
          '(включая вопросы стандартизации и контроля качества): ',
          'анализ предметной области; подготовка и разметка данных; обучение модели; '
          'интеграция в интерфейс; экспериментальная оценка и анализ ошибок; '
          'документирование установки и изменений модуля сопоставления.', blank_lines=1)
    field(document, 'Перечень графического материала (схемной документации): ',
          'схемы обработки данных и архитектуры приложения, экранные формы, '
          'таблицы состава выборок и результатов экспериментов.', blank_lines=1)
    field(document, 'Консультанты по проекту (с указанием относящихся к ним разделов):', blank_lines=2)
    form_paragraph(document, 'Дата выдачи задания «____» ________________ 20____ г.', before=12)
    signature(document, 'Руководитель проекта', SUPERVISOR_NAME)


def add_normcontrol_form(document):
    paragraphs = (
        '1. Лист является обязательным приложением к пояснительной записке дипломного (курсового) проекта.',
        '2. Нормоконтролер имеет право возвращать документацию без рассмотрения в случаях:',
        '– нарушения установленной комплектности;',
        '– отсутствия обязательных подписей;',
        '– нечеткого выполнения текстового и графического материала.',
        '3. Устранение ошибок, указанных нормоконтролером, обязательно.',
    )
    for index, value in enumerate(paragraphs):
        p = form_paragraph(document, value, before=6 if index == 0 else 0)
        p.paragraph_format.first_line_indent = Cm(1.25)
    form_paragraph(document, 'П е р е ч е н ь', center=True, before=6)
    form_paragraph(document, 'замечаний и предложений нормоконтролера по дипломному (курсовому) проекту, студента', center=True)
    p = form_paragraph(document, '831-71  Р.Р. Каринцева', center=True)
    p.runs[0].underline = True
    form_paragraph(document, '(группа, инициалы, фамилия)', center=True, size=12, after=5)
    table = document.add_table(rows=2, cols=3)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    widths = (3.0, 3.7, 9.8)
    headers = ('Лист (страница)', 'Условное обозначение (код ошибок)',
               'Содержание замечаний и предложений со ссылкой на нормативный документ, стандарт или типовую документацию')
    borders = OxmlElement('w:tblBorders')
    for edge in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
        border = OxmlElement('w:' + edge)
        for key, value in (('val', 'single'), ('sz', '4'), ('color', '000000')):
            border.set(qn('w:' + key), value)
        borders.append(border)
    table._tbl.tblPr.append(borders)
    for i, width in enumerate(widths):
        table.columns[i].width = Cm(width)
        for row in table.rows:
            cell = row.cells[i]
            cell.width = Cm(width)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
            p = cell.paragraphs[0]
            p.paragraph_format.first_line_indent = Cm(0)
            p.paragraph_format.space_before = p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.15
            for r in p.runs:
                r.font.name = 'Times New Roman'
                r.font.size = Pt(12)
                r.font.color.rgb = RGBColor(0, 0, 0)
    for cell, label in zip(table.rows[0].cells, headers):
        cell.paragraphs[0].text = label
        for r in cell.paragraphs[0].runs:
            r.font.name = 'Times New Roman'
            r.font.size = Pt(12)
            r.font.color.rgb = RGBColor(0, 0, 0)
    for row in table.rows:
        row._tr.get_or_add_trPr().append(OxmlElement('w:cantSplit'))
    table.rows[0]._tr.get_or_add_trPr().append(OxmlElement('w:tblHeader'))
    table.rows[1].height = Cm(5.5)
    table.rows[1].height_rule = WD_ROW_HEIGHT_RULE.AT_LEAST
    form_paragraph(document, 'Дата «____» ________________ 20____ г.', before=12)
    signature(document, 'Нормоконтролер', SUPERVISOR_NAME)
