// Extend the saved coursework deck while preserving its cover and visual theme.
// The caller supplies the Artifact Tool presentation and the bundled notes helper.
import fs from 'node:fs/promises';
import path from 'node:path';
const REPOSITORY = 'https://github.com/r0dinockiy-frontdevelopier/Mashin_Learning_Karintsev';
const C = {ink:'#12243A',muted:'#506174',blue:'#1C5FD4',pale:'#EEF4FC',line:'#CFDBEA',green:'#147859',amber:'#9B6500'};
const noLine = {style:'solid',fill:'none',width:0};
function text(slide,name,value,x,y,w,h,size=20,opts={}) {
 const s=slide.shapes.add({name,geometry:'textbox',position:{left:x,top:y,width:w,height:h},fill:'none',line:noLine});
 s.text=value;s.text.style={typeface:'Arial',fontSize:`${size}pt`,color:C.ink,insets:0,alignment:'left',verticalAlignment:'top',autoFit:'none',...opts};return s;
}
function rect(slide,name,x,y,w,h,fill=C.pale,line='none') {
 return slide.shapes.add({name,geometry:'rect',position:{left:x,top:y,width:w,height:h},fill,line:{style:'solid',fill:line,width:line==='none'?0:1}});
}
function named(slide,name) {const hits=slide.shapes.items.filter(s=>s.name===name);if(hits.length!==1)throw new Error(`Expected one ${name}, found ${hits.length}`);return hits[0];}
function edit(slide,name,value) {named(slide,name).text=value;}
export async function extendDemo({presentation,root,helpers}) {
 if(presentation.slides.items.length!==6)throw new Error('Expected the current six-slide coursework deck');
 const original=[...presentation.slides.items];
 const snapshot=await presentation.inspect({select:'$.slides[*]',include:['id','index','elements.id','elements.name','elements.kind','elements.text']});
 edit(original[1],'Title','Актуальность задачи');
 edit(original[1],'Choice','Модель оценивает пару\nпо тексту и характеристикам');
 named(original[1],'Choice').position={left:720,top:528,width:500,height:110};
 edit(original[2],'Stack','Python: обучение и сопоставление\nscikit-learn, NumPy, openpyxl\n\nTypeScript и Svelte: интерфейс\nElectron IPC: настольная версия\nDocker и HTTP: браузерная версия');
 named(original[2],'Stack').position={left:60,top:267,width:550,height:265};
 edit(original[2],'Model details','pet-match-1.0: логистическая регрессия\n26 признаков пары и TF-IDF\n\n432 карточки, 144 канонических товара\n1 440 обучающих пар\nНезависимые каталоги: 240 × 256 карточек');
 edit(original[2],'Data qualification','Данные синтетические. Разделение по семействам выполнено до обучения. Параметры модели сохранены в JSON.');
 edit(original[3],'Title','Архитектура модуля «Зоотовары»');
 edit(original[3],'UI heading','Интерфейс\nSvelte');
 edit(original[3],'UI detail','Electron или браузер\nИмпорт и ручная проверка');
 edit(original[3],'IPC heading','Обмен данными\nи Python worker');
 edit(original[3],'IPC detail','IPC или HTTP\nВычисления на CPU');
 edit(original[3],'Decision heading','Совпадение, проверка, без пары');
 edit(original[3],'Decision detail','Поиск кандидатов, оценка модели,\nконтроль конфликтов и уверенности');
 original[3].speakerNotes.text=helpers.makeSpeakerNotesParagraphs({cues:['Одна и та же модель работает в двух вариантах интерфейса. В настольном приложении запрос идет через Electron IPC. В Docker браузер обращается к Python HTTP-адаптеру. Оба транспорта вызывают worker.py и core.py. Параметры классификатора и правила проверки общие. Отдельная СУБД модулю не требуется.'],sources:['src/main/pet-matching.ts','web/src/main.ts','scripts/pet_web_server.py','scripts/pet_matching/core.py']});
 const newSlides=[];
 const page=(title)=>{const s=presentation.slides.add({layoutId:original[1].layout.id});s.background.fill='#FFFFFF';s.placeholders.getItem('title').text=title;newSlides.push(s);return s;};
 const notes=(s,cues,sources)=>{s.speakerNotes.text=helpers.makeSpeakerNotesParagraphs({cues,sources});};
 const image=async(s,filename,alt,x,y,w,h)=>s.images.add({blob:new Uint8Array(await fs.readFile(path.join(root,'docs/presentation/assets',filename))),contentType:'image/png',fit:'contain',alt,position:{left:x,top:y,width:w,height:h}});
 const imports=page('Демонстрация: загрузка каталогов');
 await image(imports,'demo-import.png','Два загруженных каталога: Ozon на 240 карточек и Wildberries на 256 карточек',60,181,1160,387);
 text(imports,'Import formats heading','CSV и XLSX',60,594,530,38,22,{bold:true});
 text(imports,'Import formats detail','До 8 МБ и 2000 товаров в одном каталоге',60,639,550,32,17,{color:C.muted});
 text(imports,'Required field heading','Обязательное поле: название',700,594,520,38,22,{bold:true});
 text(imports,'Required field detail','Бренд, фасовка и вкус уточняют соответствие',700,639,520,32,17,{color:C.muted});
 notes(imports,['Показать два файла, которые пользователь выбирает прямо в интерфейсе. Импорт принимает CSV и первый лист XLSX, нормализует заголовки и проверяет записи. Файлы ozon-synthetic.csv и wb-synthetic.csv содержат учебные карточки, а не реальные выгрузки площадок. Скриншот сделан в отдельной сессии браузерной версии без изменения пользовательской рабочей сессии.'],['src/renderer/src/lib/components/RomaProductsWorkspace.svelte','scripts/pet_matching/core.py','scripts/pet_matching/assets/marketplaces/manifest.json']);
 const matches=page('Демонстрация: результат сопоставления');
 text(matches,'Subtitle','Независимый учебный пример: 240 товаров и 256 предложений',60,137,1160,34,17,{color:C.muted});
 await image(matches,'demo-match.png','Сводка решений 115, 57, 68 и первые строки таблицы соответствий',60,212,858,381);
 text(matches,'Match heading','Совпадение',955,208,265,36,22,{bold:true,color:C.green});
 text(matches,'Match detail','Модель предлагает\nподтверждённую пару',955,252,265,76,18,{color:C.muted});
 text(matches,'Review heading','Нужна проверка',955,350,265,36,22,{bold:true,color:C.amber});
 text(matches,'Review detail','Есть неоднозначность\nили неполные данные',955,394,265,76,18,{color:C.muted});
 text(matches,'Unmatched heading','Без совпадения',955,492,265,36,22,{bold:true});
 text(matches,'Unmatched detail','Нет подтверждённой\nпары в каталоге B',955,536,265,76,18,{color:C.muted});
 text(matches,'Synthetic data footnote','Синтетические каталоги Ozon/WB. Качество на реальных выгрузках не измерялось.',60,646,1120,24,11,{color:C.muted});
 notes(matches,['Счетчики 115, 57 и 68 относятся к 240 исходным товарам. Пользователь может отфильтровать каждую группу, найти строку по названию или артикулу и раскрыть причины решения. Высокая оценка пары сама по себе не означает автоматическое принятие: действуют проверки характеристик и неоднозначности.'],['scripts/pet_matching/assets/marketplaces/evaluation.json','scripts/pet_matching/core.py']);
 const review=page('Демонстрация: проверка спорной пары');
 text(review,'Subtitle','Пользователь видит основания решения и альтернативные предложения',60,137,1160,34,17,{color:C.muted});
 await image(review,'demo-review.png','Развернутая спорная пара PawVerde с причинами, двумя кандидатами и кнопками подтверждения и отклонения',60,203,870,453);
 text(review,'Ambiguity heading','Почему нужна\nпроверка',965,203,255,76,22,{bold:true});
 text(review,'Ambiguity detail','Один товар у двух\nпродавцов. Кандидаты\nполучили по 99,8%.',965,301,255,118,18,{color:C.muted});
 text(review,'Decision action heading','Выбор кандидата\nи подтверждение',965,440,255,76,20,{bold:true,color:C.blue});
 text(review,'After review detail','Решение сохраняется\nв сессии и попадает\nв экспорт CSV.',965,542,255,100,18,{color:C.muted});
 notes(review,['На скриншоте два предложения одного товара получили одинаковые оценки 99,8%. Это предложения разных продавцов, поэтому система оставила выбор человеку. Нужно сравнить характеристики, при необходимости выбрать другой вариант и подтвердить пару либо отклонить ее. При съемке проверены подтверждение строки, скачивание CSV и восстановление решения после перезагрузки. Ручное решение не дообучает модель автоматически.'],['src/renderer/src/lib/components/RomaProductsWorkspace.svelte','scripts/pet_matching/assets/marketplaces/ground-truth.json']);
 const docker=page('Запуск для показа через Docker');
 text(docker,'Subtitle','Браузерный интерфейс и модель работают в одном контейнере',60,137,1160,34,17,{color:C.muted});
 const box=(name,title,detail,x,w)=>{const s=rect(docker,name,x,209,w,170);text(docker,name+' heading',title,x+22,233,w-44,40,22,{bold:true});text(docker,name+' detail',detail,x+22,293,w-44,64,18,{color:C.muted});return s;};
 const browser=box('Browser','Браузер','Интерфейс Svelte\nИмпорт и проверка',60,300);
 const http=box('HTTP','Python HTTP API','Статические файлы\nи обработка запросов',490,300);
 const model=box('Model','Модель и сессия','pet-match-1.0 на CPU\nСессия в томе Docker',920,300);
 docker.shapes.connect(browser,http,{kind:'straight',fromSide:'right',toSide:'left',line:{style:'solid',fill:C.blue,width:2},tail:{type:'triangle',width:'med',length:'med'}});
 docker.shapes.connect(http,model,{kind:'straight',fromSide:'right',toSide:'left',line:{style:'solid',fill:C.blue,width:2},tail:{type:'triangle',width:'med',length:'med'}});
 rect(docker,'Command background',60,424,1160,78);
 text(docker,'Launch command','docker compose up -d --build --wait',84,447,1110,40,22,{bold:true,color:C.blue});
 text(docker,'Browser address heading','http://localhost:8095',60,546,530,44,23,{bold:true});
 text(docker,'Browser address detail','Открывается на компьютере для показа',60,602,550,55,18,{color:C.muted});
 text(docker,'Persistence heading','Сессия сохраняется отдельно',700,546,520,44,23,{bold:true});
 text(docker,'Persistence detail','Каталоги и решения переживают\nпересоздание контейнера',700,602,520,59,18,{color:C.muted});
 text(docker,'Build network footnote','Для первой сборки нужен интернет. Готовый образ можно перенести архивом.',60,675,1090,22,10,{color:C.muted});
 notes(docker,['Команда показана для запуска из исходников с первой сборкой. На компьютере нужен Docker с Linux Engine. Модуль не требует отдельной установки Python, Node.js или GPU. Для передачи без сборки есть комплект dist/romaai-docker с архивом образа, переносимым compose.yaml и Запуск.cmd. Сессия находится в /data/session.json в именованном томе. Обычная остановка и пересоздание контейнера ее сохраняют.'],['Dockerfile','compose.yaml','docs/docker.md','scripts/pet_web_server.py']);
 const video=page('Видеодемонстрация работы');
 text(video,'Subtitle','Полный сценарий за 30 секунд',60,137,1160,34,17,{color:C.muted});
 rect(video,'Video frame 16:9',60,202,800,450,'#F1F5FB',C.line);
 video.shapes.add({name:'Video play symbol',geometry:'custom',position:{left:439,top:361,width:54,height:60},fill:C.blue,line:noLine,customPaths:[{width:54,height:60,commands:[{moveTo:{x:0,y:0}},{lineTo:{x:54,y:30}},{lineTo:{x:0,y:60}},{close:{}}]}]});
 text(video,'Video label','Видео 00:30',280,448,360,48,26,{bold:true,color:C.blue,alignment:'center'});
 const timing=[['00–07','Загрузка каталогов'],['07–15','Сопоставление'],['15–24','Проверка пары'],['24–30','Экспорт результата']];
 timing.forEach(([time,label],i)=>{const y=215+i*113;text(video,'Timing '+i,time,932,y,284,39,23,{bold:true,color:C.blue});text(video,'Video step '+i,label,932,y+47,284,48,18,{color:C.muted});});
 notes(video,['Здесь предусмотрена область 16:9 для ролика длительностью 30 секунд. Сам видеофайл пока не предоставлен и не встроен. Перед выступлением выбрать Вставка → Видео → Это устройство, вставить MP4 с H.264, поставить область 21,17 × 11,91 см на позиции 1,59 × 5,34 см и удалить рамку с именем Video frame 16:9, треугольник Video play symbol и надпись Video label. Рекомендуется запуск по щелчку. Сценарий: первые 7 секунд — выбор каталогов, до 15-й — расчет и сводка, до 24-й — раскрытие и подтверждение пары, последние 6 — экспорт CSV.'],['Сценарий демонстрирует реализованные действия RomaProductsWorkspace.svelte']);
 const closing=original[5];
 const oldElements=snapshot.records.find(s=>s.index===5).elements;
 for(const el of oldElements)if(el.name!=='Title')presentation.delete(el.id);
 edit(closing,'Title','Результаты и репозиторий проекта');
 text(closing,'Result count','115',60,205,600,94,58,{bold:true,color:C.green});
 text(closing,'Automatic result label','автоматических совпадений',60,308,660,46,26,{bold:true});
 text(closing,'Automatic result qualification','Все 115 совпадений верны\nна независимом синтетическом примере',60,378,660,85,21,{color:C.muted});
 text(closing,'Review count','57 требуют проверки',60,507,660,42,23,{color:C.amber});
 text(closing,'Unmatched count','68 без подтверждённой пары',60,565,660,42,23,{color:C.muted});
 closing.images.add({blob:new Uint8Array(await fs.readFile(path.join(root,'docs/assets/repository-qr.png'))),contentType:'image/png',fit:'contain',alt:'QR-код репозитория RomaAI',hyperlink:{uri:REPOSITORY,isExternal:true},position:{left:864,top:220,width:286,height:286}});
 const link=text(closing,'GitHub link','Код, модель и запуск в Docker',778,546,438,40,18,{color:C.blue,alignment:'center'});link.text.get('Код, модель и запуск в Docker').link={uri:REPOSITORY,isExternal:true};
 const url=text(closing,'Repository URL',REPOSITORY,60,650,1100,24,11,{color:C.blue});url.text.get(REPOSITORY).link={uri:REPOSITORY,isExternal:true};
 text(closing,'Result limitation','Оценка на реальных выгрузках маркетплейсов не проводилась',60,610,1120,28,12,{color:C.muted});
 notes(closing,['240 товаров в исходном каталоге сопоставлены с 256 предложениями. 192 товара имеют правильную пару. Получены 115 верных автоматических решений, 57 строк ручной проверки и 68 строк без подтвержденной пары. Полнота правильных автоматических решений — 115 / 192 = 59,9%. Это синтетический эксперимент, а не гарантия качества на реальных площадках. QR-код открывает исходники, модель, учебные данные и инструкцию запуска через Docker.'],['scripts/pet_matching/assets/marketplaces/evaluation.json',REPOSITORY]);
 presentation.slides.reorder([...original.slice(0,5),...newSlides,closing].map(s=>s.id));
 return {slides:presentation.slides.items.length,videoSlide:10,videoEmbedded:false};
}
