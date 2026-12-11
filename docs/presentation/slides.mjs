// Editable source for the six-slide RomaAI coursework presentation.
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


  const relevance = page('Актуальность: похожее название\nне гарантирует одинаковый товар');
  text(relevance, 'Problem heading', 'Почему нужна модель', 60, 195, 570, 44, 24, {bold:true});
  text(relevance, 'Problem detail', 'Разные продавцы меняют порядок слов\nи обозначения единиц измерения.\n\nРазные вкусы и фасовки могут иметь\nпочти одинаковые названия.', 60, 260, 570, 188, 21);
  rect(relevance, 'Example', 60, 478, 550, 122);
  text(relevance, 'Example text', '2 кг = 2000 г\n6 × 85 г ≠ 1 × 510 г', 82, 502, 500, 90, 23, {bold:true,color:C.blue});
  text(relevance, 'Existing heading', 'Что уже существует', 720, 195, 500, 44, 24, {bold:true});
  text(relevance, 'Existing text', 'GTIN — точное сравнение штрихкодов\n\nRapidFuzz — сходство строк\n\nMagellan — сопоставление записей', 720, 260, 500, 230, 21);
  text(relevance, 'Choice', 'Наш выбор: обучаемая оценка пары\nи контроль характеристик зоотовара.', 720, 528, 500, 88, 21, {bold:true,color:C.blue});
  notes(relevance,helpers,['На сравнение приходится тратить время, потому что одинаковые товары записываются по-разному. При этом похожесть строк может скрывать другую упаковку. Проект объединяет текстовые признаки с характеристиками товара и оставляет спорные случаи человеку. RapidFuzz и Magellan приведены как существующие подходы; количественного сравнения с ними не проводилось.'],['https://rapidfuzz.github.io/RapidFuzz/','https://github.com/anhaidgroup/py_entitymatching','scripts/pet_matching/core.py']);

  const tools = page('Технологии и инструментарий');
  text(tools,'Stack heading','Реализация',60,195,530,48,25,{bold:true});
  text(tools,'Stack','Python — обучение и сопоставление\nscikit-learn, NumPy, openpyxl\n\nTypeScript + Svelte — интерфейс\nElectron IPC — локальный Python worker',60,267,550,240,21);
  text(tools,'Model heading','Модель и массивы данных',700,195,520,48,25,{bold:true});
  text(tools,'Model details','pet-match-1.0: логистическая регрессия\n26 признаков пары + TF-IDF\n\n432 карточки → 144 канонических товара\n1 440 обучающих пар\nНезависимые каталоги: 240 × 256 карточек',700,267,520,280,21);
  text(tools,'Data qualification','Данные синтетические. Разделение по семействам выполнено до обучения; параметры модели сохранены в JSON.',60,590,1160,60,17,{color:C.muted});
  notes(tools,helpers,['Подготовлены размеченные положительные и отрицательные пары. TF-IDF обучается на тренировочной части, после чего классификатор получает 26 признаков пары. Validation выбирает порог, тест остается отдельным. Для проверки переноса используются новые синтетические каталоги. Для работы модуля достаточно CPU.'],['scripts/pet_matching/train.py:124–155','scripts/pet_matching/assets/evaluation.json','scripts/pet_matching/assets/marketplaces/evaluation.json','https://scikit-learn.org/stable/modules/linear_model.html#logistic-regression']);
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
  notes(arch, helpers, ['Основной интерфейс построен на Svelte и работает в Electron. Он вызывает нативный Python-процесс через IPC: для модуля сопоставления не нужен отдельный HTTP-сервис. TF-IDF ищет кандидатов, логистическая регрессия оценивает пару, а правила отбрасывают известные противоречия и отправляют неуверенные случаи на ручную проверку. Сопоставление направлено из каталога A в B и допускает несколько предложений одного товара.'], ['src/main/pet-matching.ts; scripts/pet_matching/worker.py; scripts/pet_matching/core.py.', 'Модель: символьные TF-IDF n-граммы 3–5 и 26 признаков пары; LogisticRegression. Веса экспортированы в JSON.', 'Базовая платформа: https://github.com/open-webui/desktop; лицензия AGPL-3.0.']);


  const functional = page('Функциональные возможности');
  const items = [['01','Импорт двух каталогов','CSV / XLSX, нормализация названий и фасовок'],['02','Автоматическое сопоставление','Ранжирование кандидатов, оценка и причины'],['03','Проверка спорных соответствий','Альтернативы, подтверждение и отклонение'],['04','Работа с результатом','Поиск, фильтры, сохранение сессии, экспорт CSV']];
  items.forEach(([n,h,d],i)=>{const y=192+i*112; text(functional,`Feature ${n}`,n,60,y,80,54,30,{bold:true,color:C.blue}); text(functional,`Feature ${n} heading`,h,166,y,1050,43,23,{bold:true}); text(functional,`Feature ${n} detail`,d,166,y+49,1050,42,19,{color:C.muted});});
  notes(functional,helpers,['Пользователь не работает с Python вручную: он загружает две таблицы и запускает расчет. В неоднозначной строке можно увидеть основания, выбрать альтернативу и подтвердить решение. Результат сохраняется при повторном открытии и выгружается в CSV. Ручные решения не меняют обученные веса автоматически.'],['src/renderer/src/lib/components/RomaProductsWorkspace.svelte','src/shared/pet-matching.ts']);

  const demo = page('Демонстрация: сопоставление каталогов\nи проверка результата');
  demo.images.add({blob:new Uint8Array(await fs.readFile(`${root}/docs/assets/products-workspace.png`)),contentType:'image/png',fit:'contain',alt:'Рабочая вкладка Зоотовары с двумя каталогами и результатами',position:{left:60,top:203,width:820,height:461.25}});
  text(demo,'Results heading','Учебный эксперимент',924,200,295,58,21,{bold:true});
  text(demo,'Demo metrics','115 / 115 верных\nавтоматических решений\n\n59,9% полнота: 115 / 192',924,276,296,145,18,{color:C.green});
  demo.images.add({blob:new Uint8Array(await fs.readFile(`${root}/docs/assets/repository-qr.png`)),contentType:'image/png',fit:'contain',alt:'QR репозитория проекта',hyperlink:{uri:REPOSITORY,isExternal:true},position:{left:963,top:431,width:205,height:205}});
  const link=text(demo,'GitHub link','Код и материалы на GitHub',907,637,318,30,14,{color:C.blue,alignment:'center'}); link.text.get('Код и материалы на GitHub').link={uri:REPOSITORY,isExternal:true};
  text(demo,'Synthetic disclosure','Синтетические данные Ozon/WB. Качество на реальных выгрузках не измерялось.',60,170,1160,27,11,{color:C.muted});
  notes(demo,helpers,['Показать за 30 секунд: два загруженных каталога, расчет, раскрытие строки с проверкой и экспорт. Полный эксперимент: 240 товаров A и 256 предложений B, 192 товара имеют пару. Получены 115 верных автоматических решений, 57 строк проверки и 68 без подтвержденной пары. Полнота автоматических верных решений равна 115/192. На отдельном наборе из 1280 пар F1 классификатора равен 0,721; это другой протокол, чем точность окончательных автоматических решений. Модуль хранит каталоги и решения в session.json, параметры в model.json, выгрузку в CSV. Отдельная СУБД для зоотоваров не используется, поэтому схема векторной базы из лабораторной RAG в презентацию курсовой не включена.'],['scripts/pet_matching/assets/marketplaces/evaluation.json','src/shared/pet-matching.ts',REPOSITORY]);
}
