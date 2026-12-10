// Editable source for the five-slide RomaAI coursework presentation.
// Invoke the exported callbacks with an @oai/artifact-tool Presentation.
// Layout/notes helpers are supplied by the Presentations skill runtime.
export const REPOSITORY = 'https://github.com/r0dinockiy-frontdevelopier/Mashin_Learning_Karintsev';
const FONT = 'Arial';
const C = { ink: '#12243A', muted: '#506174', blue: '#1C5FD4', pale: '#EEF4FC', line: '#CFDBEA', green: '#147859', amber: '#9B6500' };

function text(slide, name, value, x, y, w, h, size = 20, opts = {}) {
  const shape = slide.shapes.add({ name, geometry: 'textbox', position: { left: x, top: y, width: w, height: h }, fill: 'none', line: { fill: 'none', width: 0 } });
  shape.text = value;
  shape.text.style = { fontFamily: FONT, fontSize: `${size}pt`, color: C.ink, insets: 0, alignment: 'left', verticalAlignment: 'top', autoFit: 'none', ...opts };
  return shape;
}
function rect(slide, name, x, y, w, h, fill = C.pale, line = 'none') {
  return slide.shapes.add({ name, geometry: 'rect', position: { left: x, top: y, width: w, height: h }, fill, line: { fill: line, width: line === 'none' ? 0 : 1 } });
}
function notes(slide, helpers, cues, sources) {
  slide.speakerNotes.text = helpers.makeSpeakerNotesParagraphs({ cues, sources });
}
export async function buildCover({ presentation, input }) {
  const existing = presentation.slides.items;
  if (existing.length > 1 || (existing.length === 1 && existing[0].shapes.items.length)) throw new Error('Expected an empty deck or its initial blank slide');
  const slide = existing.length ? existing[0] : presentation.slides.add({ width: 1280, height: 720 });
  slide.background.fill = '#FFFFFF';
  text(slide, 'Institution', 'Федеральное государственное бюджетное образовательное учреждение высшего образования\n«Казанский национальный исследовательский технологический университет» (ФГБОУ ВО «КНИТУ»)', 28, 22, 1224, 76, 19, { alignment: 'center' });
  text(slide, 'Department', 'Институт управления, автоматизации и информационных технологий\nКафедра «Интеллектуальных систем и управления информационными ресурсами»', 56, 122, 1168, 72, 19, { alignment: 'center' });
  text(slide, 'Title', 'Курсовой проект по дисциплине «Машинное обучение»', 70, 282, 1140, 49, 23, { alignment: 'center' });
  text(slide, 'Project topic', 'на тему: «Разработка модели машинного обучения для\nавтоматического сопоставления идентичных зоотоваров на\nразличных маркетплейсах»', 74, 338, 1132, 134, 23, { alignment: 'center' });
  text(slide, 'Author', 'Выполнил: студент группы 831-71 Каринцев Р.Р.', 570, 538, 670, 42, 20);
  text(slide, 'Supervisor', 'Проверил: зав. кафедры ИСУИР Ахметшин Д.А.', 570, 584, 670, 42, 20);
  notes(slide, input.helpers, ['Работа посвящена поиску одного и того же зоотовара в каталогах разных площадок. В рамках RomaAI разработан отдельный модуль: он получает две таблицы, предлагает соответствия и оставляет неоднозначные случаи пользователю. Далее покажу назначение, архитектуру и результаты учебного эксперимента.'], ['Титульный образец и реквизиты предоставлены автором проекта. Исходный код и пояснительная записка находятся в репозитории проекта.']);
}

export async function buildBody({ presentation, input }) {
  const { helpers, root } = input;
  const fs = await import('node:fs/promises');
  if (presentation.slides.items.length !== 1) throw new Error('Expected only the cover before adding content');
  const master = presentation.masters.add('RomaAI body master');
  const layout = presentation.layouts.add('RomaAI body');
  layout.setParentLayoutId(master.id);
  const titleSlot = helpers.defineLayoutSlot(layout, { name: 'Title', type: 'title', index: 0, position: { left: 60, top: 54, width: 1160, height: 106 }, style: { fontFamily: FONT, fontSize: '29pt', color: C.ink, bold: true, insets: 0, autoFit: 'none', verticalAlignment: 'top' } });
  text(master, 'Brand footer', 'RomaAI  /  Машинное обучение  /  КНИТУ', 60, 677, 1100, 23, 10, { color: C.muted });
  helpers.addSlideNumber(master, { position: { left: 1190, top: 675, width: 30, height: 24 }, style: { fontFamily: FONT, fontSize: '10pt', color: C.muted, alignment: 'right', insets: 0 } });
  const page = (headline) => { const s = presentation.slides.add({ width: 1280, height: 720, layoutId: layout.id }); s.background.fill = '#FFFFFF'; helpers.fillLayoutSlot(s, titleSlot, headline); return s; };

  const purpose = page('Назначение: найти одинаковые зоотовары\nв каталогах разных маркетплейсов');
  text(purpose, 'Problem', 'Одно наименование — разные записи', 60, 185, 720, 42, 22, { bold: true });
  rect(purpose, 'Example background', 60, 242, 720, 153);
  text(purpose, 'Catalog A example', 'Каталог A:  Лапория · наполнитель · 5 л × 3', 84, 267, 670, 40, 20);
  text(purpose, 'Catalog B example', 'Каталог B:  Лапория / наполнитель / 5000 мл / 3 шт.', 84, 328, 670, 40, 20);
  text(purpose, 'Identity constraint', 'Важно сохранить бренд, назначение, вкус,\nмассу или объём и число единиц в упаковке.', 60, 425, 710, 84, 21, { color: C.muted });
  text(purpose, 'Value statement', 'Результат — таблица соответствий\nдля анализа ассортимента и цен.', 60, 548, 720, 78, 22, { bold: true, color: C.blue });
  const steps = [['01', 'Загрузить два каталога', 'CSV или XLSX'], ['02', 'Сопоставить товары', 'Модель + проверка атрибутов'], ['03', 'Проверить и выгрузить', 'Решения пользователя → CSV']];
  steps.forEach(([n, h, b], i) => { const y = 201 + i * 139; text(purpose, `Step ${n}`, n, 846, y, 62, 42, 24, { color: C.blue, bold: true }); text(purpose, `Step ${n} heading`, h, 920, y + 2, 300, 64, 21, { bold: true }); text(purpose, `Step ${n} detail`, b, 920, y + 70, 300, 48, 17, { color: C.muted }); });
  notes(purpose, helpers, ['Различия в порядке слов и единицах измерения мешают обычному сравнению строк. Например, пять литров и пять тысяч миллилитров описывают один объём. Но другая фасовка или вкус уже означают другой товар. Поэтому модуль учитывает как текст, так и структурированные признаки. Цена используется для сравнения предложений, но не определяет идентичность товара.'], ['scripts/pet_matching/core.py: нормализация, признаки и фильтрация конфликтов.', 'src/renderer/src/lib/components/RomaProductsWorkspace.svelte: импорт, проверка и экспорт.', 'Пример на слайде — сокращённая иллюстрация на основе синтетического каталога.']);

  const arch = page('Архитектура: локальный классификатор\nвстроен во вкладку «Зоотовары»');
  const box = (name, title, detail, x, y, w, h, fill = C.pale) => { const b = rect(arch, name, x, y, w, h, fill, C.line); text(arch, `${name} heading`, title, x + 20, y + 20, w - 40, 61, 20, { bold: true }); text(arch, `${name} detail`, detail, x + 20, y + 91, w - 40, h - 104, 17, { color: C.muted }); return b; };
  const ui = box('UI', 'Интерфейс\nSvelte + Electron', 'Импорт двух каталогов\nПроверка соответствий', 60, 210, 310, 184);
  const ipc = box('IPC', 'Electron IPC\nи Python worker', 'Локальный обмен JSON\nОбработка на CPU', 480, 210, 310, 184);
  const ml = box('ML', 'Модель\nи правила', 'TF-IDF + 26 признаков\nЛогистическая регрессия', 900, 210, 320, 184);
  const arrow = (a, b, fromSide, toSide) => arch.shapes.connect(a, b, { kind: 'straight', fromSide, toSide, line: { fill: C.blue, width: 2 }, tail: { type: 'triangle', width: 'med', length: 'med' } });
  arrow(ui, ipc, 'right', 'left'); arrow(ipc, ml, 'right', 'left');
  text(arch, 'IPC flow label', 'запрос', 391, 270, 72, 27, 13, { color: C.blue, alignment: 'center' });
  text(arch, 'Worker flow label', 'признаки', 802, 270, 89, 27, 13, { color: C.blue, alignment: 'center' });
  const session = box('Storage', 'Сессия и экспорт', 'Решения сохраняются локально.\nРезультат доступен в CSV.', 60, 472, 510, 153, '#F6F8FB');
  const result = box('Decision', 'Совпадение / проверка / без пары', 'Поиск кандидатов → оценка модели →\nконтроль конфликтов и уверенности.', 670, 472, 550, 153, '#F6F8FB');
  arrow(ml, result, 'bottom', 'top'); arrow(result, session, 'left', 'right'); arrow(session, ui, 'top', 'bottom');
  notes(arch, helpers, ['Основной интерфейс построен на Svelte и работает в Electron. Он вызывает нативный Python-процесс через IPC: для модуля сопоставления не нужен отдельный HTTP-сервис. TF-IDF ищет кандидатов, логистическая регрессия оценивает пару, а правила отбрасывают известные противоречия и отправляют неуверенные случаи на ручную проверку. Сопоставление направлено из каталога A в B и допускает несколько предложений одного товара. Остальные функции RomaAI, включая Chat/RAG, Voice, Foto и Video, являются отдельными подсистемами. Docker, Ollama и pgvector относятся к чату/RAG и не определяют идентичность зоотоваров.'], ['src/main/pet-matching.ts; scripts/pet_matching/worker.py; scripts/pet_matching/core.py.', 'Модель: символьные TF-IDF n-граммы 3–5 и 26 признаков пары; LogisticRegression. Веса экспортированы в JSON.', 'Базовая платформа: https://github.com/open-webui/desktop; лицензия AGPL-3.0.']);

  const results = page('Учебный эксперимент: 115 автоматических\nсовпадений из 240 товаров');
  results.images.add({ blob: new Uint8Array(await fs.readFile(`${root}/docs/assets/products-workspace.png`)), contentType: 'image/png', alt: 'Текущая вкладка Зоотовары: каталоги 240 и 256 строк, статусы и таблица соответствий', fit: 'contain', position: { left: 60, top: 204, width: 820, height: 461.25 } });
  const metric = (value, label, y, color) => { text(results, `Metric ${value}`, value, 926, y, 270, 66, 35, { bold: true, color }); text(results, `Metric ${value} label`, label, 926, y + 65, 290, 66, 18, { color: C.muted }); };
  metric('115 / 115', 'верных автоматических\nсоответствий', 207, C.green);
  metric('57', 'случаев для\nручной проверки', 359, C.amber);
  metric('59,9%', 'полнота автоматического\nпоиска: 115 из 192 пар', 508, C.blue);
  text(results, 'Experiment qualification', 'Синтетические каталоги Ozon/WB: 240 × 256 карточек. Результат не является оценкой на реальных данных площадок.', 60, 171, 1160, 26, 11, { color: C.muted });
  notes(results, helpers, ['На экране показан фактический результат независимо сгенерированных каталогов: 240 товаров слева и 256 предложений справа. Все 115 автоматических решений верны по учебной разметке; 57 строк требуют проверки, у 68 не подтверждено совпадение. Из 240 товаров 192 имеют пару, поэтому полнота правильных автоматических решений равна 115/192, или 59,9%. При пропущенных атрибутах система чаще требует проверки либо теряет пару. Следующий шаг — оценка на размеченных реальных выгрузках и повышение полноты поиска кандидатов.'], ['scripts/pet_matching/assets/marketplaces/evaluation.json: независимый эксперимент от 09.12.2026; модель не дообучалась на этих каталогах.', 'Парный классификатор: на 1280 парах независимого набора precision=0,583; recall=0,942; F1=0,721. Это другой протокол, чем оценка автоматических итоговых решений.', 'scripts/pet_matching/assets/evaluation.json: F1=0,947 на 324 отложенных парах исходного учебного корпуса; напрямую с независимым набором не сравнивается.', 'Скриншот текущего приложения: docs/assets/products-workspace.png.']);

  const repo = page('Код, учебные данные и материалы\nпроекта доступны в репозитории');
  text(repo, 'Repository contents heading', 'В репозитории', 60, 211, 640, 45, 24, { bold: true });
  const entries = [['Приложение', 'Исходный код RomaAI и инструкции запуска'], ['Модель и данные', 'Обучение, оценка и синтетические каталоги'], ['Курсовая работа', 'Пояснительная записка и эта презентация']];
  entries.forEach(([h, d], i) => { const y = 278 + i * 100; rect(repo, `Repository marker ${i}`, 60, y + 6, 6, 60, C.blue); text(repo, `Repository item ${i}`, h, 88, y, 630, 36, 21, { bold: true }); text(repo, `Repository detail ${i}`, d, 88, y + 39, 630, 43, 18, { color: C.muted }); });
  repo.images.add({ blob: new Uint8Array(await fs.readFile(`${root}/docs/assets/repository-qr.png`)), contentType: 'image/png', alt: `QR-код репозитория ${REPOSITORY}`, fit: 'contain', hyperlink: { uri: REPOSITORY, isExternal: true }, position: { left: 857, top: 201, width: 340, height: 340 } });
  text(repo, 'QR instruction', 'Откройте репозиторий', 820, 557, 410, 42, 21, { alignment: 'center', bold: true });
  const link = text(repo, 'Repository link', 'github.com/r0dinockiy-frontdevelopier/\nMashin_Learning_Karintsev', 60, 610, 1160, 54, 16, { color: C.blue });
  link.text.get('github.com/r0dinockiy-frontdevelopier/\nMashin_Learning_Karintsev').link = { uri: REPOSITORY, isExternal: true };
  notes(repo, helpers, ['Для демонстрации можно открыть вкладку «Зоотовары», загрузить встроенный учебный пример либо два подготовленных каталога, выполнить сопоставление и показать ручное подтверждение и экспорт CSV. Репозиторий позволяет воспроизвести обучение и обе оценки. Данные обозначены как синтетические. Базовый Open WebUI Desktop и его лицензия сохранены; собственный вклад проекта — модуль сопоставления, интеграция, эксперимент и материалы курсовой работы.'], [REPOSITORY, 'QR-код содержит HTTPS-ссылку на этот репозиторий; декодирование проверено автоматически.']);
}
