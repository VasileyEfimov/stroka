import {setupFileDrop} from './file-drop.js';
import {openPreferences,setupStartupPreview} from './preferences.js';
import {analysisButton,analysisProgress,setupCodeAnalysis} from './code-analysis.js';
import {t,htmlT,tError,locale,language} from './i18n.js';
import {showStartupTour} from './startup-tour.js';
import {interfaceFontMenu,setupInterfaceFont} from './interface-font.js';
import {languageMenu,chooseLanguage} from './language-menu.js';
import {localizedManual} from './help/index.js';
import {ideZoomMenu,setupIdeZoom,ui} from './ide-zoom.js';
import {setupHints} from './hints.js';
import {setupAgents} from './agents.js';
import {setupSheets} from './sheets.js';
import {commandKey} from './command-key.js';
import {diskTabs} from './disk-tabs.js';
import {tabLabels} from './tab-labels.js';
import { setupTabScroll } from './tab-scroll.js';
import { createTabViews } from './tab-views.js';
import {groupPins,pinnedButton,setupPinnedTabs,syncTabGroups,tabDropSlot} from './pinned-tabs.js';
import './pinned-tabs.css';
import {setupDiagnostics} from './diagnostics.js';
import './diagnostics.css';
import {setupCalendar} from './calendar.js';
import { gitMenu, setupGit } from './git.js';
import { setupMindmap, parseMindmap } from './mindmap.js';
import { appearanceMarkup, setupAppearance } from './appearance.js';
import { diagramSettingsMarkup, setupDiagramSettings, diagramDefaults } from './diagram-settings.js';
import {systemLog,loggedAPI,logError} from './system-log.js';
import {setupClientPanels} from './client-panels.js';
import { setupTerminal } from './terminal.js';
import { setupTextEditor } from './text-editor.js';
import indexLicenses from './assets/index-licenses.txt?raw';
import lezerLicense from '@stroka/editor/license?raw';
import { setupGitGutter } from './git-gutter.js';
import { setupLineNumbers } from './line-numbers.js';
import { setupDiagramExport } from './diagram-export.js';
import { decorateDirectory, decorateFile, directoryMenu } from './tree-appearance.js';
import connectionHelpSource from './clients/connections.md?raw';
import databaseManualSource from './database/manual.md?raw';
import kafkaManualSource from './kafka/manual.md?raw';
import kubernetesManualSource from './kubernetes/manual.md?raw';
import gitManualSource from './git-manual.md?raw';
import agentManualSource from './agent-manual.md?raw';
import agentArchitectureSource from './agent-architecture.md?raw';
import userManualSource from './user-manual.md?raw';
import { setupWorkspace, belongs, joinWorkspace } from './workspace.js';
import {writeWorkspaceGit} from './workspace-git.js';
import { workspaceSearchMarkup, setupWorkspaceSearch, occurrences, fillSearchInput } from './workspace-search.js';
import {setupCodeNavigation} from './code-navigation.js';
import './style.css';
import './scrollbars.css';
import './popups.css';
import './code-highlight.css';
import { codeLanguage, highlightCode } from './code-highlight.js';
import { pumlGroups, pumlEdit } from './plantuml.js';
import { setupDiagramPan } from './diagram-pan.js';
import { setupMarkdownDiagrams } from './mermaid-preview.js';
import clientLicenses from './assets/client-licenses.txt?raw';
import openMonoLicense from './assets/openmono-OFL.txt?raw';
import voiceLicenses from './assets/voice-licenses.txt?raw';
import yamlLicense from './assets/go-yaml.txt?raw';
import mermaidLicense from '../node_modules/mermaid/LICENSE?raw';
import xtermLicense from '../node_modules/@xterm/xterm/LICENSE?raw';
import fitLicense from '../node_modules/@xterm/addon-fit/LICENSE?raw';
import mermaidNotices from '../node_modules/mermaid/THIRD_PARTY_NOTICES?raw';
import { renderMarkdown, markdownLink, markdownHeading, wrapMarkdownTable } from './markdown.js';
import { highlightMarkdown } from './markdown-highlight.js';
import { highlightPlantUML } from './plantuml-highlight.js';
import { componentGroups, componentEdit } from './components.js';
import { EditHistory } from './history.js';
import { tableRowEdit, pasteEdit } from './tables.js';
import { pathTree, parentPath } from './navigation.js';
import appIcon from './assets/stroka.png';
import { appDescription, buildVersion } from './build-info.js';

const icons = [
 '<path d="M5 4.5h14M5 9.5h14M5 14.5h14M5 19.5h14"/>',
 '<path d="M3 4.5h7M3 9.5h7M3 14.5h7M3 19.5h7"/><rect x="14" y="3.5" width="7" height="17" rx="1.5"/>',
 '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="15.5" cy="8" r="2"/><path d="m4 15 5-5 11 10"/>',
];
const themes = [['graphite',t('Графит')],['light',t('Светлая')],['ocean',t('Океан')],['amethyst',t('Аметист')],['indigo',t('Индиго')],['cocoa',t('Какао')],['umber',t('Тёмная умбра')],['ivory',t('Слоновая кость')],['daylight',t('Дневная')],['lavender',t('Светлая лаванда')],['paper',t('Бумага')],['mint',t('Светлая мята')],['midnight',t('Полночь')],['forest',t('Тёмный лес')],['gray',t('Серая')],['sand',t('Песочная')],['noontime',t('Белая ночь')],['cource',t('Серебро')],['cource-night',t('Ночь')]];
const themeButtons = themes.map(([id,label])=>`<button data-command="theme:${id}" aria-pressed="false"><i class="theme-sample" data-theme="${id}" aria-hidden="true"></i>${label}</button>`).join('');
const connectionHelp=localizedManual(language,'clients/connections.md',connectionHelpSource);
const databaseManual=localizedManual(language,'database/manual.md',databaseManualSource);
const kafkaManual=localizedManual(language,'kafka/manual.md',kafkaManualSource);
const kubernetesManual=localizedManual(language,'kubernetes/manual.md',kubernetesManualSource);
const gitManual=localizedManual(language,'git-manual.md',gitManualSource);
const agentManual=localizedManual(language,'agent-manual.md',agentManualSource);
const agentArchitecture=localizedManual(language,'agent-architecture.md',agentArchitectureSource);
const userManual=localizedManual(language,'user-manual.md',userManualSource);
const manuals = {
 manual:{title:t('Инструкция пользователя'),text:userManual},
 gitManual:{title:t('Инструкция Git'),text:gitManual},
 databaseManual:{title:t('Базы данных'),text:databaseManual+'\n'+connectionHelp},
 kafkaManual:{title:'Kafka',text:kafkaManual+'\n'+connectionHelp},
 kubernetesManual:{title:'Kubernetes',text:kubernetesManual+'\n'+connectionHelp},
 agentManual:{title:t('Инструкция по агенту'),text:agentManual},
 agentArchitecture:{title:t('Архитектура агентов'),text:agentArchitecture},
};
const menuNames={file:t('Файл'),edit:t('Правка'),view:t('Вид'),git:'Git',settings:t('Настройки'),help:t('Справка')};
const menus = {
 file: [[t('Новый'), 'new', 'Ctrl+N'], [t('Создать файл…'),'createFile',''], [t('Новая майнд-карта'), 'newMindmap', ''], [t('Открыть…'), 'open', 'Ctrl+O'], [t('Открыть как текст…'),'openText',''], [t('Открыть папку…'),'openFolder',''], [t('Сохранить'), 'save', 'Ctrl+S'], [t('Сохранить как…'), 'saveAs', 'Ctrl+Shift+S'], [t('Закрыть вкладку'), 'closeTab', 'Ctrl+W'], [t('Выход'), 'close', '']],
 edit: [[t('Отменить'), 'undo', 'Ctrl+Z'], [t('Повторить'), 'redo', 'Ctrl+Shift+Z'], [t('Вырезать'), 'cut', 'Ctrl+X'], [t('Копировать'), 'copy', 'Ctrl+C'], [t('Вставить'), 'paste', 'Ctrl+V'], [t('Выделить всё'), 'selectAll', 'Ctrl+A'], [t('Найти…'), 'find', 'Ctrl+F'], [t('Заменить…'), 'replace', 'Ctrl+R'], [t('Найти в пространстве…'), 'workspaceFind', 'Ctrl+Shift+F'], [t('Заменить в пространстве…'), 'workspaceReplace', 'Ctrl+Shift+R'],
  [t('Структура файла'),'codeOutline','Ctrl+F12'],[t('Символы пространства'),'codeSymbols','Ctrl+Shift+F12'],
  [t('Перейти к объявлению'),'codeDefinition','F12'],[t('Найти реализации'),'codeImplementation','Ctrl+Alt+B'],
  [t('Назад по коду'),'codeBack','Alt+←'],[t('Вперёд по коду'),'codeForward','Alt+→']],
 view: [[t('Эффекты окна…'),'appearance',''],[t('Параметры диаграммы…'),'diagramSettings',''],[t('Редактирование'), 'edit', ''], [t('Разделённый экран'), 'split', ''], [t('Просмотр'), 'preview', ''], [t('Показать/скрыть миникарту редактора'), 'toggleMinimap', ''], [t('Показать/скрыть миникарту пространства'), 'toggleWorkspaceMinimap', ''], [t('Показать/скрыть навигацию'), 'toggleNavigation', ''], [t('Показать/скрыть календарь'), 'toggleCalendar', ''], [t('Показать/скрыть диагностику'), 'toggleDiagnostics', ''], [t('Показать/скрыть шпаргалки'), 'toggleSheets', '']],
 git: gitMenu,
 settings: [[t('Имя агента…'),'agentName',''],[t('Показать вводный ролик'),'showTour',''],[t('Отключить превью'),'disableStartupPreview',''],[t('Анализ кода'),'codeAnalysis',''],[t('Системные логи'),'systemLog',''],[t('Автосохранение каждые 30 секунд'),'autosave30',''],[t('Автосохранение каждую минуту'),'autosave60',''],[t('Без автосохранения'),'autosaveOff',''],[t('Поддержка экранного диктора в терминале'),'terminalReader','']],
 help: [...Object.entries(manuals).map(([id,{title}])=>[title,id,'']), [t('О программе'), 'about', '']],
};
if(window.go?.desktop?.Commands&&/^Linux/.test(navigator.platform))document.documentElement.classList.add('webkit-gtk');
document.querySelector('#app').innerHTML = `
 <header><nav id="main-menu" aria-label="${htmlT('Главное меню')}">${Object.entries(menus).map(([name, items]) => `<details><summary>${menuNames[name]}</summary><div class="menu">${name==='view'?ideZoomMenu:name==='settings'?`<button data-command="preferences"><span>${htmlT('Все настройки…')}</span><kbd>Ctrl+Alt+S</kbd></button>`+languageMenu()+interfaceFontMenu:''}${items.map(([label,command,key])=>`<button data-command="${command}"><span>${label}</span><kbd>${key}</kbd></button>`).join('')}${name === 'view' ? `<details class="theme-menu"><summary>${htmlT('Цветовая схема')}</summary><div class="theme-options">${themeButtons}</div></details>` : ''}</div></details>`).join('')}</nav>
 <div id="markdown-tools" aria-label="${htmlT('Компоненты Markdown')}">${componentGroups.map(([title,items])=>`<details><summary>${title}</summary><div class="menu">${items.map(([kind,label])=>`<button data-component="${kind}">${label}</button>`).join('')}</div></details>`).join('')}</div>
 <div id="puml-tools" hidden aria-label="${htmlT('Компоненты PlantUML')}">${pumlGroups.map(([title,tools])=>`<details><summary>${title}</summary><div class="menu">${tools.map(([id,label])=>`<button data-puml="${id}">${label}</button>`).join('')}</div></details>`).join('')}</div>
 <div class="appearance-pickers">${diagramSettingsMarkup}${appearanceMarkup}
 <details class="theme-picker" id="theme">
  <summary data-hint="${htmlT('Цветовая схема')}"><i class="theme-sample" aria-hidden="true"></i><span></span></summary>
  <div class="menu">${themeButtons}</div>
 </details>
 <div class="autosave-tools">${analysisButton}<button id="autosave" aria-label="${htmlT('Автосохранение')}" aria-pressed="false">
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
   <path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/>
   <path d="M7.8 3v3.8a1 1 0 0 0 1 1H14a1 1 0 0 0 1-1V3M8.8 17.8 12 11l3.2 6.8M10 15.6h4"/>
  </svg>
 </button></div>
 </div><div class="mode-tools"><div class="modes" role="group" aria-label="${htmlT('Режим документа')}">${['edit','split','preview'].map((mode,i)=>`<button data-mode="${mode}" data-hint="${[htmlT('Редактирование'),htmlT('Разделённый экран'),htmlT('Просмотр')][i]}" aria-label="${[htmlT('Редактирование'),htmlT('Разделённый экран'),htmlT('Просмотр')][i]}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">${icons[i]}</svg></button>`).join('')}</div></div></header>
 <div class="tabs-bar">
  <button class="tab-scroll" id="tabs-left" aria-controls="tabs" aria-label="${htmlT('На две вкладки влево')}" data-hint="${htmlT('На две вкладки влево')}" hidden></button>
  <div id="tabs" role="tablist" aria-label="${htmlT('Открытые документы')}"></div>
  <button class="tab-scroll" id="tabs-right" aria-controls="tabs" aria-label="${htmlT('На две вкладки вправо')}" data-hint="${htmlT('На две вкладки вправо')}" hidden></button>
  <button id="disk-warning" hidden>${htmlT('Изменения на диске')}</button>
  <span id="state"  role="status"></span>
 </div>
 <div class="work-area"><div id="panel-shortcuts" aria-label="${htmlT('Панели')}"><button data-panel="space" data-hint="${htmlT('Пространство')}" aria-label="${htmlT('Пространство')}" aria-controls="space" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6L18 8L12 18Z"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="8" r="3"/><circle cx="12" cy="18" r="3"/></svg></button><button data-panel="navigation" data-hint="${htmlT('Навигация')}" aria-label="${htmlT('Навигация')}" aria-controls="navigation" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5V19H18M6 12H18"/><rect x="3" y="2" width="6" height="5" rx="1"/><rect x="15" y="10" width="6" height="4" rx="1"/><rect x="15" y="17" width="6" height="4" rx="1"/></svg></button><button data-panel="calendar" data-hint="${htmlT('Календарь')}" aria-label="${htmlT('Календарь')}" aria-controls="calendar" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10H21M8 2V7M16 2V7M7 14H9M11 14H13M15 14H17M7 18H9M11 18H13"/></svg></button><button data-panel="diagnostics" data-hint="${htmlT('Диагностика')}" aria-label="${htmlT('Диагностика')}" aria-controls="diagnostics" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="M3 13h4l3-6 4 10 3-6 2 2h3" fill="none"/></svg></button><button id="terminal-shortcut" data-hint="${htmlT('Системный терминал')}" aria-label="${htmlT('Системный терминал')}" aria-controls="terminal-panel" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5L10 11L4 17M12 18H21"/></svg></button></div><div class="work-content"><div class="document-area"><aside id="manual-navigation" aria-label="${htmlT('Навигация по инструкции')}" hidden><div class="panel-title">${htmlT('Инструкция пользователя')}</div><div id="manual-contents"></div></aside><aside id="calendar" aria-label="${htmlT('Календарь')}" hidden></aside><aside id="diagnostics" aria-label="${htmlT('Диагностика')}" hidden></aside><aside id="space" aria-label="${htmlT('Пространство')}" hidden><div class="panel-title">${htmlT('Пространство')}</div></aside><aside id="navigation" aria-label="${htmlT('Навигация файлов')}"><div class="panel-title">${htmlT('Навигация')}</div><div id="navigation-content"><p id="navigation-selection"></p><div class="navigation-actions"><button id="create-directory">${htmlT('+ Каталог')}</button><button id="create-file" data-hint="${htmlT('Создать файл с точным именем, в том числе без расширения')}">${htmlT('+ Файл')}</button><button id="create-markdown">${htmlT('+ Файл md')}</button><button id="create-mindmap" data-hint="${htmlT('Создать майнд-карту в выбранном каталоге')}">${htmlT('+ Майнд-карта')}</button><button id="create-puml">${htmlT('+ Файл puml')}</button></div><div id="file-tree" role="tree" aria-label="${htmlT('Пути открытых файлов')}"></div></div></aside><div id="navigation-splitter" role="separator" tabindex="0" aria-label="${htmlT('Ширина боковой панели')}" aria-orientation="vertical"></div><main data-mode="split"><section id="empty-space"><p>${htmlT('Откройте файл в пространстве')}</p><button data-command="open">${htmlT('Открыть файл…')} <kbd>Ctrl+O</kbd></button><button data-command="new">${htmlT('Новый файл')} <kbd>Ctrl+N</kbd></button></section><section class="editor-pane"><pre id="highlight" aria-hidden="true"><code id="highlight-content"></code></pre><textarea id="editor" aria-label="${htmlT('Исходный Markdown')}" spellcheck="false"></textarea></section><div id="splitter" role="separator" tabindex="0" aria-label="${htmlT('Ширина редактора')}" aria-orientation="vertical" aria-controls="editor preview" aria-valuemin="20" aria-valuemax="80" aria-valuenow="50"></div><article id="preview" aria-label="${htmlT('Просмотр Markdown')}"></article></main><div id="minimap" role="scrollbar" tabindex="0" aria-label="${htmlT('Миникарта документа')}" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div id="minimap-content" aria-hidden="true"></div><div id="minimap-viewport" aria-hidden="true"></div></div></div><section id="terminal-panel" aria-label="${htmlT('Системный терминал')}" hidden><div id="terminal-splitter" role="separator" tabindex="0" aria-label="${htmlT('Высота терминала')}" aria-orientation="horizontal" aria-valuemin="14" aria-valuemax="50"></div><div class="terminal-panes"></div><div class="terminal-message" role="status"></div></section></div></div>
 <footer><span class="document-info">${analysisProgress}<span class="text-zoom-tools"><button id="zoom" data-hint="${htmlT('Сбросить масштаб (Ctrl+0)')}">100%</button> · <button id="preview-zoom" data-hint="${htmlT('Сбросить масштаб просмотра')}">${htmlT('Просмотр: 100%')}</button> · </span><span id="status" role="status"></span><span id="document-format">Markdown</span><span id="document-encoding"> · UTF-8</span></span></footer>
 <dialog id="confirm"><h2>${htmlT('Сохранить изменения?')}</h2><p>${htmlT('В документе есть несохранённые изменения.')}</p><div><button data-answer="cancel">${htmlT('Отмена')}</button><button data-answer="discard">${htmlT('Не сохранять')}</button><button data-answer="save">${htmlT('Сохранить')}</button></div></dialog>
 ${workspaceSearchMarkup}
 <dialog id="search"><h2>${htmlT('Поиск в исходнике')}</h2><label>${htmlT('Найти')} <input id="search-text" type="text"></label><label id="replace-label">${htmlT('Заменить на')} <input id="replace-text" type="text"></label><p id="search-status" role="status"></p><button id="search-next">${htmlT('Найти далее')}</button><button id="replace-one">${htmlT('Заменить')}</button><button id="replace-all">${htmlT('Заменить всё')}</button><button id="search-close">${htmlT('Закрыть')}</button></dialog>
 <dialog id="create-entry"><h2 id="create-title"></h2><p id="create-parent"></p><form id="create-form"><label>${htmlT('Имя')} <input id="entry-name" required maxlength="255" autocomplete="off"></label><p id="create-error" role="status"></p><button type="button" id="create-cancel">${htmlT('Отмена')}</button><button type="submit" id="create-submit">${htmlT('Создать')}</button></form></dialog>
 <dialog id="about" aria-labelledby="about-title" autofocus>
  <button type="button" id="about-close" aria-label="${htmlT('Закрыть')}" data-hint="${htmlT('Закрыть')}">×</button>
  <div class="about-heading">
   <img class="about-icon" src="${appIcon}" alt="${htmlT('Овца в очках')}">
   <div><h2 id="about-title">Stroka</h2><span id="build-version">${htmlT('Версия сборки')} ${buildVersion}</span></div>
  </div>
  <p>${appDescription}</p>
  <div class="about-contact">
   <span>${htmlT('Разработчик: Efimov Vasily')}</span><span>github.com/VasileyEfimov</span>
  </div>
  <h3>${htmlT('Лицензии библиотек')}</h3>
  <details><summary>OpenMono Regular · SIL OFL 1.1</summary><pre id="openmono-license"></pre></details>
  <details><summary>Rust · Tree-sitter</summary><pre id="index-licenses"></pre></details>
  <details><summary>Lezer · MIT</summary><pre id="lezer-license"></pre></details>
  <details><summary>Mermaid · MIT</summary><pre id="mermaid-license"></pre></details>
  <details><summary>${htmlT('xterm.js и addon-fit · MIT')}</summary><pre id="xterm-license"></pre></details>
  <details><summary>${htmlT('Клиенты БД и Kafka')}</summary><pre id="client-licenses"></pre></details>
  <details><summary>${htmlT('Голосовой ввод агента')}</summary><pre id="voice-licenses"></pre></details>
  <details><summary>go-yaml v3 · MIT, Apache 2.0</summary><pre id="yaml-license"></pre></details>
  <small>© 2026. All rights reserved.</small>
 </dialog>`;
const favicon = document.createElement('link');
favicon.rel = 'icon'; favicon.href = appIcon; document.head.append(favicon);
const editor = document.querySelector('#editor');
const preview = document.querySelector('#preview');
const highlight = document.querySelector('#highlight');
const highlightContent = document.querySelector('#highlight-content');
const status = document.querySelector('#status');
const minimap = document.querySelector('#minimap');
const minimapContent = document.querySelector('#minimap-content');
const minimapViewport = document.querySelector('#minimap-viewport');
let path = '', saved = '', busy = false, mode = 'split';
let tabs = [], active = null, nextId = 1, editorComposing = false;
const pane=document.querySelector('.editor-pane');
let codeNavigation;
const gitGutter=setupGitGutter({
 pane,api:()=>api(),tab:()=>active,history:()=>gitPanel.history(),
 context(context,from){
  if(textEditor.active)textEditor.context(context,from);
  else gutter.context({context,from,lines:lineNumbers.context(from)});
 },
 currentLine:index=>textEditor.active?textEditor.line(index):lineNumbers.line(index),
 sourceText,
 revert(index,changes){
  if(textEditor.active)textEditor.revert(index);
  else applyEdit(lineNumbers.revert(index,changes));
 },
 notice:text=>{status.textContent=text;},
 refresh(){
  if(textEditor.active)textEditor.refreshGutter();
  else{lineNumbers.invalidate();syncHighlight();syncMinimap();}
 },
 jump:number=>{
  if(textEditor.active)textEditor.jump(number);
  else{lineNumbers.jump(number);syncHighlight();syncMinimap();}
 },
});
// Оба редактора вызывают этот обработчик только для видимых строк.
const gutter={...gitGutter,row(node,number,kind){
 gitGutter.row(node,number,kind);
 codeNavigation?.mark(node,number);
}};
const lineNumbers=setupLineNumbers(editor,pane,gutter);
const isManual = () => Object.hasOwn(manuals,active?.virtual);
const isEmpty = () => active?.virtual==='empty';
const isPuml = () => active?.format === 'puml';
const isImage = () => active?.format === 'image';
const isText = () => active?.format === 'text';
const isMindmap = () => active?.format === 'mindmap';
const isReadOnly = () => isEmpty() || isManual() || isImage();
const fixedMode = () => isEmpty() ? 'edit' : isImage() ? 'preview' : (isText() || isMindmap()) ? 'edit' : null;
const formatFor = doc => doc.format || (!doc.path || /\.(md|markdown)$/i.test(doc.path) ? 'md' : /\.stroka$/i.test(doc.path) ? 'mindmap' : /\.puml$/i.test(doc.path) ? 'puml' : /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i.test(doc.path) ? 'image' : 'text');
const textEditor=setupTextEditor({
 pane,gutter,readOnly:()=>busy||isReadOnly(),scheduleView,applyEdit,
 changed(dirtyChanged){
  codeNavigation?.sync();
  if(dirtyChanged){
   renderTabs(false);renderNavigation();spaceController?.refreshDirty();gitPanel.sync(path,true);
   updateDocumentState();
  }else updateStatus();
 },
});
function sourceText(){return textEditor.active?active.text:editor.value;}
function selectionStart(){return textEditor.active?textEditor.start:editor.selectionStart;}
function selectionEnd(){return textEditor.active?textEditor.end:editor.selectionEnd;}
function focusSource(){if(textEditor.active)textEditor.focus();else editor.focus({preventScroll:true});}
const diagramPan = setupDiagramPan(preview, {enabled:() => (isPuml() || isImage()) && mode !== 'edit', onScroll:() => syncMinimap()});
const unnamed = tab => manuals[tab?.virtual]?.title ?? (tab?.format==='image' ? t('Изображение') : t('Без названия.{0}',tab?.format==='text'?'txt':tab?.format==='mindmap'?'stroka':tab?.format || 'md'));
const api = loggedAPI();
const updateMarkdownDiagrams=setupMarkdownDiagrams(preview,api,done=>{
 if(done&&!previewReady){previewReady=true;restorePreview();}
 syncMinimap(true);
});
let renderRevision = 0, renderTimer;
let renderRunning = false;
const workspace = document.querySelector('main');
const mindmapHost=document.createElement('section');mindmapHost.id='mindmap';workspace.append(mindmapHost);
const mindmap=setupMindmap(mindmapHost,{
 enabled:()=>!busy&&isMindmap(),message:text=>status.textContent=text,
 undo:redo=>undoRedo(redo),
 changed:(text,group)=>{if(!isMindmap()||busy)return;editor.value=text;active.history.record(text,0,0,group);update();},
});
const splitter = document.querySelector('#splitter');
const themePicker = document.querySelector('#theme');
const themeSummary = themePicker.querySelector('summary');
let splitPercent = 50, dragPointer = null;
// Ошибка доступа к настройкам не должна мешать редактированию документов.
function readPreference(key) {
 try { return window.localStorage.getItem(key); } catch { return null; }
}
function writePreference(key, value) {
 try {
  if(value===null)window.localStorage.removeItem(key);
  else window.localStorage.setItem(key,value);
 } catch { /* Сохраняем выбор в текущем окне. */ }
}
const toggleStartupPreview=setupStartupPreview(readPreference,writePreference);
const ideZoom=setupIdeZoom(readPreference,writePreference);
const appearance=setupAppearance({api,readPreference,writePreference});
const diagramSettings=setupDiagramSettings({readPreference,writePreference,changed:()=>{
 if(!isPuml())return;
 renderRevision++;clearTimeout(renderTimer);diagramPan.cancel();
 captureView();previewReady=false;preview.textContent=t('Построение диаграммы…');renderTimer=setTimeout(renderDiagram,100);
}});
const terminal=setupTerminal({api,onShow:()=>{gitPanel.hidePanel();logs.hide();clients.hide();},directory:()=>currentRoot||parentPath(path)||'',readPreference,writePreference});
let menuThemeWrite=Promise.resolve();
function setTheme(value, persist=false) {
 const [theme,label] = themes.find(([id]) => id === value) || themes.find(([id]) => id === 'ocean');
 document.documentElement.dataset.theme = theme;
 if(active?.format==='md'&&preview.querySelector('.mermaid-preview,.mermaid-error')){
  captureView();update();
 }
 if(api()?.SetLightPopups){
  const light=getComputedStyle(document.documentElement).colorScheme==='light';
  menuThemeWrite=menuThemeWrite.then(()=>api().SetLightPopups(light)).catch(()=>{});
 }
 themeSummary.querySelector('span').textContent=label;
 themeSummary.setAttribute('aria-label',t('Цветовая схема, ')+label);
 document.querySelectorAll('[data-command^="theme:"]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.command === `theme:${theme}`)));
 if(persist)writePreference('stroka.theme',theme);
}
// Новый просмотр всегда начинается со 100%. Настройки конкретного пути имеют приоритет.
const initialZoom=Number(readPreference('stroka.zoom'))||100;
const initialPreviewZoom=100;
const initialSplit=Number.isFinite(Number(readPreference('stroka.split')))&&readPreference('stroka.split')!==null?Math.max(20,Math.min(80,Number(readPreference('stroka.split')))):50;
function tabZoomPreferences(){try{const value=JSON.parse(readPreference('stroka.tab-zoom')||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
function rememberTabZoom(selected=active?[active]:[]){
 const files=selected.filter(tab=>tab.path&&!tab.virtual&&tab.editorZoom!==undefined);if(!files.length)return;
 const value=tabZoomPreferences();
 for(const tab of files)value[tab.path]={editor:tab.editorZoom,preview:tab.previewZoom,split:tab.splitPercent};
 const serialized=JSON.stringify(value);if(serialized!==readPreference('stroka.tab-zoom'))writePreference('stroka.tab-zoom',serialized);
}
// Для серии событий колеса применяем последний масштаб большого
// документа один раз перед кадром. Индикатор и выбор вкладки меняются сразу.
let sourceFrame=0,previewFrame=0;
function applyZoom(){
 workspace.style.setProperty('--editor-font-size',(13.5*zoom/100)+'px');
 syncHighlight();syncMinimap();
}
function applyPreviewZoom(){
 for(const pane of [preview,minimapContent])pane.style.setProperty('--preview-scale',previewZoom*9/1000);
}
let zoom = 100;
function setZoom(value,persist=true) {
 if (!Number.isFinite(value)) return;
 zoom = Math.max(50, Math.min(200, Math.round(value / 10) * 10));
 cancelAnimationFrame(sourceFrame);
 const defer=persist&&active?.text.length>100000;
 if(defer)sourceFrame=requestAnimationFrame(applyZoom);
 else workspace.style.setProperty('--editor-font-size',(13.5*zoom/100)+'px');
 document.querySelector('#zoom').textContent = `${zoom}%`;
 if(active)active.editorZoom=zoom;
 if(persist){rememberTabZoom();if(!defer){syncHighlight();syncMinimap();}}
}
setZoom(initialZoom,false);
document.querySelector('#zoom').onclick = () => setZoom(100);
document.querySelector('.editor-pane').addEventListener('wheel', event => {
 if (!commandKey(event) || document.querySelector('dialog[open]')) return;
 event.preventDefault();
 if (event.deltaY) setZoom(zoom + (event.deltaY < 0 ? 10 : -10));
}, {passive:false});
let previewZoom = 100;
function setPreviewZoom(value,persist=true) {
 if(!Number.isFinite(value)) value = 100;
 previewZoom = Math.max(50, Math.min(200, Math.round(value / 10) * 10));
 cancelAnimationFrame(previewFrame);
 const defer=persist&&active?.text.length>100000;
 if(defer)previewFrame=requestAnimationFrame(()=>{applyPreviewZoom();syncMinimap();});
 else applyPreviewZoom();
 document.querySelector('#preview-zoom').textContent = t('Просмотр: {0}%',previewZoom);
 if(active)active.previewZoom=previewZoom;
 if(persist){rememberTabZoom();if(!defer)syncMinimap();}
}
setPreviewZoom(initialPreviewZoom,false);
document.querySelector('#preview-zoom').onclick = () => setPreviewZoom(100);
preview.addEventListener('wheel', event => {
 if(!commandKey(event) || document.querySelector('dialog[open]')) return;
 event.preventDefault();
 if(event.deltaY) setPreviewZoom(previewZoom + (event.deltaY < 0 ? 10 : -10));
}, {passive:false});
const navigation = document.querySelector('#navigation');
const space = document.querySelector('#space');
let agents;
let spaceController=null, currentRoot='', starting=false;
const codeAnalysis=setupCodeAnalysis({api,readPreference,writePreference,workspace:()=>currentRoot,status});
const otherSpaces=new Map();
let views=createTabViews(currentRoot,readPreference,writePreference);
// Один файл может быть виден в нескольких наборах вкладок. Текст и история
// у него общие, чтобы две независимые копии не перезаписали правки друг друга.
function allTabs(){
 return [...new Set([...tabs,...[...otherSpaces.values()].flatMap(space=>space.tabs)])];
}
function showEmpty(){
 if(currentRoot)activate({virtual:'empty',format:'md',path:'',text:'',saved:'',history:new EditHistory('')});
 else addDocument({path:'',text:''});
}
function restoreDocuments(state){
 if(state?.documents?.length){
  tabs=[];active=null;
  // Подготавливаем весь набор без рендеринга промежуточных вкладок.
  const known=new Map(allTabs().filter(tab=>tab.path).map(tab=>[tab.path,tab]));
  for(const doc of state.documents)addDocument(doc,false,known);
  views.restore(tabs);
  groupPins(tabs,views);
  activate(tabs.find(tab=>tab.path===state.activePath)||tabs[0]);
 }else if(!active)showEmpty();
 if(state?.warnings?.length)status.textContent=t('Не удалось восстановить часть вкладок: ')+state.warnings.map(tError).join('; ');
}
async function switchWorkspace(root){
 if(root===currentRoot)return;
 const bridge=api();
 if(starting&&!bridge.RestoreWorkspaceSession){currentRoot=root;codeAnalysis.restore();clients.switchWorkspace(root);agents?.sync(starting);return;}
 flush();
 if(!starting){
  const stored=await remember();
  otherSpaces.set(currentRoot,{tabs,active,views,createdDirectories,closedDirectories,selectedDirectory,
   storedPaths:stored?sessionPaths(tabs,active):null});
 }
 const cached=otherSpaces.get(root);
 otherSpaces.delete(root);
 currentRoot=root;codeAnalysis.restore();clients.switchWorkspace(root);tabs=cached?.tabs||[];active=null;
 agents?.sync(starting);
 views=cached?.views||createTabViews(root,readPreference,writePreference);
 createdDirectories=cached?.createdDirectories||new Set();
 closedDirectories=cached?.closedDirectories||new Set();
 selectedDirectory=cached?.selectedDirectory||'';
 if(cached){
  if(tabs.length)activate(tabs.includes(cached.active)?cached.active:tabs[0]);
  else showEmpty();
  return;
 }
 try{
  restoreDocuments(await bridge.RestoreWorkspaceSession?.(root,starting));
  // Фиксируем и пустой набор, чтобы при следующем запуске он не унаследовал старую сессию.
  if(bridge.RememberWorkspaceSession)await remember();
 }catch(error){
  if(!active)showEmpty();
  status.textContent=t('Не удалось восстановить вкладки: ')+tError(error);
 }
}
// Смена дерева затрагивает и неактивные вкладки. Меняем только чистые
// документы этого репозитория и сохраняем историю неизменившихся файлов.
async function reloadGitTabs(affected){
 const current=active,closed=[];
 for(const tab of affected){
  if(tab.text!==tab.saved)continue;
  try{
   const doc=await api().GitRead(tab.path,tab.format==='text');
   const raw=doc.text||'',text=raw.replace(/\r\n?/g,'\n');
   if(tab.format==='mindmap')parseMindmap(text);
   if(tab.text!==text||tab.imageURL!==(doc.imageURL||'')){
    Object.assign(tab,{text,saved:text,imageURL:doc.imageURL||'',history:new EditHistory(text)});
   }
   tab.newline=raw.match(/\r\n?|\n/)?.[0]||'\n';
  }catch{
   closed.push(tab.path);tabs=tabs.filter(t=>t!==tab);
   for(const space of otherSpaces.values()){
    space.tabs=space.tabs.filter(t=>t!==tab);
    if(space.active===tab)space.active=space.tabs[0];
   }
  }
 }
 if(affected.includes(current)){
  active=null;
  if(tabs.length)activate(tabs.includes(current)?current:tabs[0]);
  else showEmpty();
 }else{renderTabs();renderNavigation();}
 if(closed.length)await rememberAll();
 return closed.length?t('Закрыты недоступные файлы — ')+closed.join(', '):'';
}
async function executeGit(q,options){
 if(busy||autoWriting||editorComposing)throw Error(t('Дождитесь окончания редактирования или файловой операции.'));
 flush();
 const changesTree=['switch','detach','create','merge','pull','rollback','resolve','abortMerge'].includes(q.action);
 const selected=['commit','rollback','resolve'].includes(q.action);
 const affected=allTabs().filter(t=>belongs(q.root,t.path)&&(!selected||q.paths.some(p=>joinWorkspace(q.root,p)===t.path)));
 const dirty=affected.find(t=>t.text!==t.saved);
 if((changesTree||selected)&&dirty)throw Error(t('Сначала сохраните правки во вкладке ')+dirty.path);
 busy=true;editor.readOnly=true;
 let warning='',result,pullChoice;
 try{
  try{
   result=await api().GitRun(q);
   if(q.action==='abortMerge'||q.action==='rollback'||q.action==='resolve'&&q.remove)await spaceController.reloadTree();
   if(q.action==='pull'&&result)pullChoice=JSON.parse(result);
  }finally{
   // До выбора стратегии получены только объекты Git. При конфликте
   // после Merge или Rebase на диске уже могут быть изменённые файлы.
   if(!pullChoice){
    if(changesTree&&affected.length)warning=await reloadGitTabs(affected);
    if(q.root)void spaceController.refreshGit(q.root);
   }
  }
  if(pullChoice)return {pullChoice};
  if(q.action==='clone'&&options.attach){
   try{await spaceController.attachPath(result);setActivePanel('space');}
   catch(e){return t('Копия создана в ')+result+t('. Ошибка подключения — ')+tError(e);}
  }
  return warning||(q.action==='clone'?t('Копия создана в ')+result:t('Git · Готово'));
 }finally{busy=false;editor.readOnly=isReadOnly();}
}
const calendar = document.querySelector('#calendar');
const calendarView=setupCalendar(calendar,api,()=>active);
let gitNoticeTimer;
const clients=setupClientPanels({api,terminal,beforeShow:()=>{logs.hide();gitPanel.hidePanel();},readPreference,writePreference});
const logs=systemLog({terminal,hideGit:()=>{gitPanel.hidePanel();clients.hide();},readPreference,writePreference});
const gitPanel=setupGit({
 beforeShow:()=>{logs.hide();clients.hide();},
 api,terminal,projects:()=>spaceController?.projects,busy:()=>busy,execute:executeGit,readPreference,writePreference,
 onRevision:calendarView.revision,
 onLineBase:(base,head,inHead)=>{gutter.source(base,head,inHead);lineNumbers.setBase(base);textEditor.setBase(base);syncHighlight();},
 dirty:root=>allTabs().some(t=>belongs(root,t.path)&&t.text!==t.saved),
 notice:text=>{
  clearTimeout(gitNoticeTimer);
  status.textContent=text;status.dataset.hint=text;
  gitNoticeTimer=setTimeout(()=>{
   if(status.dataset.hint===text){status.removeAttribute('data-hint');updateStatus();}
  },5000);
 },
});
const diagnostics=document.querySelector('#diagnostics');
const diagnosticsView=setupDiagnostics(diagnostics,api,window.runtime);
const diagnosticsShortcut=document.querySelector('[data-panel=diagnostics]');
let diagnosticsEnabled=readPreference('stroka.diagnostics-enabled')!=='false';
function setDiagnosticsEnabled(enabled){
 diagnosticsEnabled=enabled;
 if(!enabled&&document.activeElement===diagnosticsShortcut)focusSource();
 diagnosticsShortcut.hidden=!enabled;
 writePreference('stroka.diagnostics-enabled',String(enabled));
 document.querySelector('[data-command=toggleDiagnostics]').setAttribute('aria-pressed',String(enabled));
 setActivePanel(activePanel);
}
const calendarShortcut = document.querySelector('[data-panel=calendar]');
let calendarVisible = readPreference('stroka.calendar-visible') !== 'false';
const navigationShortcut = document.querySelector('[data-panel=navigation]');
let createdDirectories = new Set(), closedDirectories = new Set();
let selectedDirectory = '', createKind = '', createParent = '';
let navigationVisible = readPreference('stroka.navigation-visible') !== 'false';
const savedPanel = readPreference('stroka.active-panel');
let activePanel = ['space','navigation','calendar','diagnostics','none'].includes(savedPanel) ? savedPanel :
 readPreference('stroka.navigation-collapsed') === 'true' ? 'none' : 'navigation';
function setActivePanel(panel) {
 if(isManual()) panel = 'manual';
 if(panel === 'manual' && !isManual()) panel = 'none';
 document.querySelector('#manual-navigation').hidden = panel !== 'manual';
 if(panel==='diagnostics'&&!diagnosticsEnabled)panel='none';
 if((panel === 'navigation' && !navigationVisible) || (panel === 'calendar' && !calendarVisible)) panel = 'none';
 if((navigation.contains(document.activeElement) && panel !== 'navigation') ||
    (space.contains(document.activeElement) && panel !== 'space') ||
    (diagnostics.contains(document.activeElement)&&panel!=='diagnostics')||
    (calendar.contains(document.activeElement) && panel !== 'calendar')) focusSource();
 activePanel = panel;
 navigation.hidden = panel !== 'navigation';
 space.hidden = panel !== 'space';
 calendarView.visible(panel === 'calendar');
 diagnosticsView.set(diagnosticsEnabled,panel==='diagnostics');
 document.querySelector('#navigation-splitter').hidden = panel === 'none';
 document.querySelectorAll('[data-panel]').forEach(button=>{button.disabled=isManual();button.setAttribute('aria-expanded',String(button.dataset.panel===panel));});
 if(panel !== 'manual') writePreference('stroka.active-panel',panel);
 requestAnimationFrame(()=>{syncHighlight();syncMinimap();});
}
function setNavigationVisible(visible) {
 navigationVisible = visible;
 if(!visible && navigationShortcut === document.activeElement) focusSource();
 navigationShortcut.hidden = !visible;
 writePreference('stroka.navigation-visible', String(visible));
 document.querySelector('[data-command=toggleNavigation]').setAttribute('aria-pressed', String(visible));
 setActivePanel(!visible && activePanel === 'navigation' ? 'none' : activePanel);
}
function setCalendarVisible(visible) {
 calendarVisible = visible;
 if(!visible && calendarShortcut === document.activeElement) focusSource();
 calendarShortcut.hidden = !visible;
 writePreference('stroka.calendar-visible',String(visible));
 document.querySelector('[data-command=toggleCalendar]').setAttribute('aria-pressed',String(visible));
 setActivePanel(!visible && activePanel === 'calendar' ? 'none' : activePanel);
}
document.querySelectorAll('[data-panel]').forEach(button=>button.onclick=()=>setActivePanel(activePanel===button.dataset.panel?'none':button.dataset.panel));
function renderNavigation() {
 const tree=document.querySelector('#file-tree'); tree.replaceChildren();
 const append=(nodes,parent)=>{
  const sorted=nodes.sort((a,b)=>Number(!!a.tab)-Number(!!b.tab)||a.name.localeCompare(b.name,locale));
  for(const node of sorted) {
   if(node.tab) {
    const item=document.createElement('button');item.className='tree-file';item.setAttribute('role','treeitem');
    item.textContent=node.name;decorateFile(item,node.name,node.tab.format);item.dataset.hint=node.tab.path;item.dataset.path=node.tab.path;
    item.setAttribute('aria-selected',String(node.tab===active));item.classList.toggle('unsaved',node.tab.text!==node.tab.saved);
    item.onclick=()=>command('activate',node.tab.id);parent.append(item);
   } else {
    const item=document.createElement('details');item.className='tree-directory';item.open=!closedDirectories.has(node.path);
    const label=document.createElement('summary');label.textContent=node.name;label.dataset.hint=node.path;
    decorateDirectory(label,node.path,{root:parent===tree});
    const contextMenu=e=>directoryMenu(e,label,[[t('Создать каталог'),()=>startCreate('directory',node.path)],[t('Создать файл'),()=>startCreate('file',node.path)],[t('Создать Markdown'),()=>startCreate('md',node.path)],[t('Создать PlantUML'),()=>startCreate('puml',node.path)],[t('Создать майнд-карту'),()=>startCreate('mindmap',node.path)]]);
    label.oncontextmenu=contextMenu;
    label.onkeydown=e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')contextMenu(e);};
    label.dataset.directory=node.path;label.classList.toggle('selected',selectedDirectory===node.path);
    label.onclick=()=>{selectedDirectory=node.path;document.querySelector('#navigation-selection').textContent=node.path;
     tree.querySelectorAll('summary').forEach(summary=>summary.classList.toggle('selected',summary===label));};
    item.ontoggle=()=>{if(!item.isConnected)return;if(item.open)closedDirectories.delete(node.path);else closedDirectories.add(node.path);};
    const group=document.createElement('div');group.setAttribute('role','group');
    item.append(label,group);append([...node.children.values()],group);parent.append(item);
   }
  }
 };
 append(pathTree(tabs,[...createdDirectories]),tree);
 for(const tab of tabs.filter(tab=>!tab.path && !tab.virtual)) {
  const item=document.createElement('button');item.className='tree-file';item.setAttribute('role','treeitem');
  item.textContent=`${unnamed(tab)} (${tab.id})`;decorateFile(item,tab.format==='mindmap'?'new.stroka':tab.format==='puml'?'new.puml':tab.format==='text'?'new.txt':'new.md',tab.format);item.setAttribute('aria-selected',String(tab===active));item.classList.toggle('unsaved',tab.text!==tab.saved);
  item.onclick=()=>command('activate',tab.id);tree.append(item);
 }
 document.querySelector('#navigation-selection').textContent=selectedDirectory||parentPath(path);
}
const createDialog=document.querySelector('#create-entry');
async function startCreate(kind,parent) {
 if(busy || document.querySelector('dialog[open]')) return;
 if(!api()?.[kind==='file'?'CreateFile':'CreateMarkdown']) {status.textContent=t('Создание файлов и каталогов доступно в десктопном приложении Wails.');return;}
 createKind=kind;createParent=parent||selectedDirectory||parentPath(path)||spaceController?.root();
 if(!createParent) {
  busy=true;editor.readOnly=true;
  try {createParent=await api().ChooseDirectory();}
  catch(error) {status.textContent=t('Ошибка: {0}',tError(error));return;}
  finally {busy=false;editor.readOnly=isReadOnly();}
  if(!createParent)return;
 }
 document.querySelector('#create-title').textContent=kind==='file'?t('Новый файл'):kind==='directory'?t('Новый каталог'):kind==='mindmap'?t('Новая майнд-карта'):kind==='puml'?t('Новый PlantUML-файл'):t('Новый Markdown-файл');
 document.querySelector('#create-parent').textContent=createParent;
 document.querySelector('#entry-name').placeholder=kind==='file'?t('Например, Dockerfile или main.go'):'';
 document.querySelector('#entry-name').value='';document.querySelector('#create-error').textContent='';
 createDialog.showModal();document.querySelector('#entry-name').focus();
}
document.querySelector('#create-directory').onclick=()=>startCreate('directory');
document.querySelector('#create-file').onclick=()=>startCreate('file');
document.querySelector('#create-markdown').onclick=()=>startCreate('md');
document.querySelector('#create-mindmap').onclick=()=>startCreate('mindmap');
document.querySelector('#create-puml').onclick=()=>startCreate('puml');
document.querySelector('#create-cancel').onclick=()=>createDialog.close();
document.querySelector('#create-form').onsubmit=async event=>{
 event.preventDefault();if(busy)return;
 busy=true;editor.readOnly=true;document.querySelector('#create-submit').disabled=true;
 try {
  const name=document.querySelector('#entry-name').value;
  if(createKind==='directory') {
   const directory=await api().CreateDirectory(createParent,name);
   createdDirectories.add(directory);selectedDirectory=directory;
  }else{
   const method={file:'CreateFile',mindmap:'CreateMindmap',puml:'CreatePlantUML',md:'CreateMarkdown'}[createKind];
   if(createKind==='file')checkDestination(joinWorkspace(createParent,name));
   addDocument(await api()[method](createParent,name));
   setMode(isPuml()?'split':'edit');await remember();
  }
  createDialog.close();renderNavigation();
 } catch(error) {document.querySelector('#create-error').textContent=tError(error);}
 finally {busy=false;editor.readOnly=isReadOnly();document.querySelector('#create-submit').disabled=false;}
};
// Единая операция для команд, замены и буфера: один шаг в журнале вкладки.
function applyEdit(edit) {
 if(!edit || busy || editor.readOnly || editorComposing)return;
 if(textEditor.active){textEditor.edit(edit);return;}
 active.history.selection(editor.selectionStart,editor.selectionEnd);active.history.breakGroup();
 editor.focus();editor.setRangeText(edit.text,edit.start,edit.end,'end');
 editor.setSelectionRange(edit.selectionStart,edit.selectionEnd);
 active.history.record(editor.value,editor.selectionStart,editor.selectionEnd);update();
}
function undoRedo(redo) {
 if(isReadOnly())return;
 if(busy || editorComposing)return;
 if(textEditor.active){textEditor.undo(redo);return;}
 const snapshot=active.history.move(redo?1:-1);
 if(!snapshot)return;
 editor.value=snapshot.text;editor.setSelectionRange(snapshot.start,snapshot.end);if(!isMindmap())editor.focus();update();if(isMindmap())mindmap.focus();
}
function applyComponent(kind) {
 if (busy || active?.format!=='md' || mode === 'preview' || document.querySelector('dialog[open]')) return;
 const edit=kind==='rowAbove'||kind==='rowBelow'?tableRowEdit(editor.value,editor.selectionStart,kind==='rowBelow'):
  componentEdit(editor.value,editor.selectionStart,editor.selectionEnd,kind);
 if(!edit) {status.textContent=t('Установите курсор в строку Markdown-таблицы.');return;}
 applyEdit(edit);
 document.querySelectorAll('#markdown-tools details').forEach(item=>item.open=false);
}
document.querySelectorAll('[data-component]').forEach(button => {
 button.addEventListener('mousedown', event => event.preventDefault());
 button.onclick = () => applyComponent(button.dataset.component);
});
const searchDialog = document.querySelector('#search');
let searchOffset = 0, foundRange = null;
function previewSelection(){
 const selection=window.getSelection();
 if(mode!=='edit'&&selection&&!selection.isCollapsed&&preview.contains(selection.anchorNode)&&preview.contains(selection.focusNode))return selection;
}
function searchSelection(){
 const selection=previewSelection();
 if(selection)return selection.toString();
 if(mode==='preview'||isReadOnly()||isMindmap())return '';
 return sourceText().slice(selectionStart(),selectionEnd());
}
function findNext() {
 const needle = document.querySelector('#search-text').value;
 if (!needle){foundRange=null;return;}
 let index = sourceText().indexOf(needle, searchOffset);
 if(index < 0) index = sourceText().indexOf(needle);
 foundRange = index < 0 ? null : {start:index,end:index+needle.length,text:needle};
 document.querySelector('#search-status').textContent = index < 0 ? t('Совпадений нет') : t('Совпадение: строка {0}',occurrences(sourceText().slice(0,index),'\n')+1);
 if(index >= 0) {
  searchOffset=index+needle.length;selectMatch(index,needle);
 }
}
let markedParts=[];
function clearMatch(){
 textEditor.highlight(null);
 for(const mark of markedParts){
  if(!mark.isConnected)continue;
  const parent=mark.parentNode;
  mark.replaceWith(mark.firstChild);parent.normalize();
 }
 markedParts=[];
}
function selectMatch(index,needle){
 clearMatch();
 const end=index+needle.length;
 if(textEditor.active){textEditor.highlight(index,end);return;}
 editor.setSelectionRange(index,end);
 // Размечаем только попавшие в диапазон части текстовых узлов.
 // Совпадение может пересекать границы токенов подсветки синтаксиса.
 const walker=document.createTreeWalker(highlightContent,NodeFilter.SHOW_TEXT);
 const parts=[];
 for(let pos=0,node;pos<end&&(node=walker.nextNode());){
  const next=pos+node.length;
  if(next>index&&node.length)parts.push([node,Math.max(0,index-pos),Math.min(node.length,end-pos)]);
  pos=next;
 }
 for(const [node,start,stop] of parts){
  const range=document.createRange();range.setStart(node,start);range.setEnd(node,stop);
  const mark=document.createElement('mark');range.surroundContents(mark);markedParts.push(mark);
 }
 syncHighlight();
 // Берём первую визуальную строку совпадения с учётом переносов,
 // масштаба и отступа редактора. На краях оставляем допустимую прокрутку.
 const rect=markedParts[0]?.getClientRects()[0];
 if(rect){
  const center=ui.rectPx(rect.top-highlight.getBoundingClientRect().top+rect.height/2)+highlight.scrollTop;
  editor.scrollTop=Math.max(0,Math.min(editor.scrollHeight-editor.clientHeight,center-editor.clientHeight/2));
 }
 syncHighlight();syncMinimap();
}
editor.addEventListener('pointerdown',clearMatch);
editor.addEventListener('keydown',event=>{if(!event.ctrlKey&&!event.metaKey)clearMatch();});
document.querySelector('#search-next').onclick=findNext;
document.querySelector('#search-text').oninput=()=>{clearMatch();searchOffset=0;foundRange=null;};
document.querySelector('#replace-one').onclick=()=>{
 if(!foundRange || sourceText().slice(foundRange.start,foundRange.end)!==foundRange.text)findNext();
 if(!foundRange)return;
 const replacement=document.querySelector('#replace-text').value;
 // На время нативной операции возвращаем фокус textarea, затем снова открываем диалог.
 searchDialog.close();focusSource();if(!textEditor.active)editor.setSelectionRange(foundRange.start,foundRange.end);
 applyEdit({start:foundRange.start,end:foundRange.end,text:replacement,selectionStart:foundRange.start+replacement.length,selectionEnd:foundRange.start+replacement.length});
 searchOffset=foundRange.start+replacement.length;foundRange=null;update();searchDialog.showModal();findNext();
};
document.querySelector('#replace-all').onclick=()=>{
 const phrase=document.querySelector('#search-text').value;
 const value=document.querySelector('#replace-text').value;
 const count=occurrences(sourceText(),phrase);
 if(!count||phrase===value){document.querySelector('#search-status').textContent=count?t('Текст совпадает'):t('Совпадений нет');return;}
 const start=sourceText().indexOf(phrase);
 applyEdit({start:0,end:sourceText().length,text:sourceText().replaceAll(phrase,()=>value),selectionStart:start,selectionEnd:start+value.length});
 foundRange=null;searchOffset=0;
 document.querySelector('#search-status').textContent=t('Заменено: ')+count;
};
document.querySelector('#search-close').onclick=()=>{searchDialog.close();focusSource();};
function localSearchMode(replace){
 document.querySelector('#replace-label').hidden=document.querySelector('#replace-one').hidden=document.querySelector('#replace-all').hidden=!replace;
}
searchDialog.addEventListener('keydown',event=>{
 if(event.isComposing)return;
 if(commandKey(event)&&!event.altKey&&!event.shiftKey&&['KeyF','KeyR','KeyH'].includes(event.code)){
  event.preventDefault();localSearchMode(event.code!=='KeyF');document.querySelector('#search-text').focus();
 }
 if(event.key==='Enter'&&event.target.matches('input')){event.preventDefault();findNext();}
});
function setSplit(value,persist=true) {
 if (!Number.isFinite(value)) return;
 // Ограничение оставляет обе части доступными даже при движении за границы окна.
 splitPercent = Math.max(20, Math.min(80, value));
 workspace.style.setProperty('--editor-width', `${splitPercent}%`);
 splitter.setAttribute('aria-valuenow', String(Math.round(splitPercent)));
 if(active)active.splitPercent=splitPercent;
 if(persist)rememberTabZoom();
}
function finishDrag() {
 if (dragPointer === null) return;
 const pointer = dragPointer;
 dragPointer = null;
 workspace.classList.remove('resizing');
 if (splitter.hasPointerCapture?.(pointer)) splitter.releasePointerCapture(pointer);
 writePreference('stroka.split', String(splitPercent));
}
// Прежний выбор больше не влияет на редактор; дополнительные шрифты удалены.
try{window.localStorage.removeItem('stroka.editor-font');}catch{}
document.documentElement.removeAttribute('data-editor-font');
setTheme(readPreference('stroka.theme'));
setSplit(initialSplit,false);
splitter.addEventListener('pointerdown', event => {
 if (mode !== 'split' || event.button !== 0 || dragPointer !== null) return;
 event.preventDefault();
 splitter.focus();
 dragPointer = event.pointerId;
 splitter.setPointerCapture(event.pointerId);
 workspace.classList.add('resizing');
});
splitter.addEventListener('pointermove', event => {
 if (event.pointerId !== dragPointer || dragPointer === null) return;
 const bounds = ui.rect(workspace);
 // Центр разделителя совпадает с долей ширины рабочей области.
 if (bounds.width > 0) setSplit((ui.px(event.clientX) - bounds.left) / bounds.width * 100);
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
 splitter.addEventListener(event, finishDrag);
}
window.addEventListener('blur', finishDrag);
splitter.addEventListener('dblclick', () => { setSplit(50); writePreference('stroka.split', '50'); });
splitter.addEventListener('keydown', event => {
 const value = { ArrowLeft: splitPercent - (event.shiftKey ? 10 : 2), ArrowRight: splitPercent + (event.shiftKey ? 10 : 2), Home: 20, End: 80 }[event.key];
 if (value === undefined) return;
 event.preventDefault();
 setSplit(value);
 writePreference('stroka.split', String(splitPercent));
});
function flush() {
 if(active&&textEditor.active){Object.assign(active,{path,saved});return;}
 if (active && !isManual()) { Object.assign(active, { path, saved, text: editor.value }); if(!editorComposing)active.history.selection(editor.selectionStart,editor.selectionEnd); }
}
function paintTabStatus(button){
 const color=spaceController?.gitStatus(button.dataset.tabPath);
 if(color)button.dataset.gitStatus=color;
 else delete button.dataset.gitStatus;
}
function renderTabs(revealActive = true) {
 cancelTabDrag();
 const bar = document.querySelector('#tabs');
 const groups=[];
 const labels=tabLabels(currentRoot,tabs);
 for (const [index,tab] of tabs.entries()) {
  const {name:filename,inSpace,prefix}=labels[index];
  const name=filename||unnamed(tab);
  const pin=pinnedButton(bar.children[index],tab,views.get(tab),prefix+name);
  const group = pin?.parentElement||document.createElement('div');
  groups.push(group);
  if(!pin)group.className = prefix?'tab with-path':'tab';
  group.classList.toggle('active', tab === active);
  const button = pin||document.createElement('button');
  button.setAttribute('role', 'tab');
  button.dataset.tab = tab.id;
  button.setAttribute('aria-selected', String(tab === active));
  button.dataset.hint = tab.path || unnamed(tab);
  button.classList.toggle('unsaved',tab.text!==tab.saved);
  if(tab.path){button.dataset.tabPath=tab.path;paintTabStatus(button);}
  button.onclick = event=>{if(!pin||event.detail<2)command('activate',tab.id);};
  if(pin)continue;
  const label=(tab.text!==tab.saved?'• ':'')+prefix+name;
  button.textContent=label;
  if(!tab.virtual)decorateFile(button,name);
  if(inSpace){const badge=document.querySelector('[data-panel=space] svg').cloneNode(true);badge.classList.add('workspace-badge');badge.setAttribute('aria-label',t('В пространстве'));button.prepend(badge);}
  const close = document.createElement('button');
  close.className = 'tab-close';close.dataset.hint='';
  close.textContent = '×';
  close.setAttribute('aria-label', t('Закрыть {0}',label));
  close.onclick = () => command('closeTab', tab.id);
  group.append(button, close);
 }
 syncTabGroups(bar,groups);
 if(spaceController?.root()===currentRoot)spaceController.trackTabs(tabs);
 syncTabScroll();
 if(revealActive) bar.querySelector('.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}
// Захват указателя на постоянном контейнере позволяет вести вкладку за пределы её кнопки.
const tabBar = document.querySelector('#tabs');
const syncTabScroll=setupTabScroll(tabBar);
const chooseInterfaceFont=setupInterfaceFont(readPreference,writePreference,()=>{
 syncTabScroll();
 tabBar.querySelector('.active')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
});
setupPinnedTabs(tabBar,{
 state:()=>({root:currentRoot,tabs,views,blocked:busy||editorComposing}),
 close:id=>command('closeTab',id),
 changed:tab=>{
  renderTabs(false);
  tabBar.querySelector('[data-tab="'+tab.id+'"]')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
  void remember();
 },
});
const tabDropMarker = document.createElement('div');
tabDropMarker.id = 'tab-drop-marker';
tabDropMarker.setAttribute('aria-hidden','true');
let tabDrag = null, tabScrollFrame = null, suppressTabClick = false;
function cancelTabDrag() {
 const drag=tabDrag;tabDrag=null;
 if(drag?.started)agents?.clearDrop();
 if(tabScrollFrame!==null)cancelAnimationFrame(tabScrollFrame);
 tabScrollFrame=null;
 tabDropMarker.remove();
 tabBar.classList.remove('dragging-tabs');
 tabBar.querySelectorAll('.tab-dragging').forEach(item=>item.classList.remove('tab-dragging'));
 if(drag && tabBar.hasPointerCapture?.(drag.pointer))tabBar.releasePointerCapture(drag.pointer);
}
function positionTabDrop() {
 if(!tabDrag?.started)return;
 const bounds=ui.rect(tabBar);
 const x=ui.px(tabDrag.x),y=ui.px(tabDrag.y);
 tabDrag.valid=x>=bounds.left && x<=bounds.right && y>=bounds.top && y<=bounds.bottom;
 if(!tabDrag.valid){tabDropMarker.remove();return;}
 const items=[...tabBar.querySelectorAll('.tab')];
 const slot=items.findIndex(item=>{const r=ui.rect(item);return x<r.left+r.width/2;});
 tabDrag.slot=tabDropSlot(tabs,views,tabDrag.id,slot<0?items.length:slot);
 const edge=tabDrag.slot<items.length?ui.rect(items[tabDrag.slot]).left:
  ui.rect(items[items.length-1]).right;
 // Маркер ограничен видимой частью прокручиваемой полосы; его координата учитывает scrollLeft.
 tabDropMarker.style.left=(Math.max(bounds.left+2,Math.min(bounds.right-2,edge))-bounds.left+tabBar.scrollLeft)+'px';
 if(!tabDropMarker.isConnected)tabBar.append(tabDropMarker);
}
function scrollTabDrag() {
 tabScrollFrame=null;
 if(!tabDrag?.started)return;
 const bounds=ui.rect(tabBar);
 if(tabDrag.valid) {
  const x=ui.px(tabDrag.x);
  const delta=x<bounds.left+24?-8:x>bounds.right-24?8:0;
  if(delta){tabBar.scrollLeft+=delta;positionTabDrop();}
 }
 tabScrollFrame=requestAnimationFrame(scrollTabDrag);
}
tabBar.addEventListener('pointerdown',event=>{
 if(event.button===0)suppressTabClick=false;
 const button=event.target.closest('[role=tab]');
 if(!button || event.button!==0 || event.isPrimary===false || busy || editorComposing)return;
 tabDrag={pointer:event.pointerId,id:Number(button.dataset.tab),startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,started:false,valid:false,slot:0};
});
window.addEventListener('pointermove',event=>{
 if(!tabDrag || event.pointerId!==tabDrag.pointer)return;
 tabDrag.x=event.clientX;tabDrag.y=event.clientY;
 if(!tabDrag.started) {
  // Порог отделяет обычный клик от перетаскивания; крестик не участвует в жесте.
  if(Math.hypot(tabDrag.x-tabDrag.startX,tabDrag.y-tabDrag.startY)<5)return;
  tabDrag.started=true;suppressTabClick=true;
  tabBar.setPointerCapture?.(event.pointerId);
  tabBar.classList.add('dragging-tabs');
  tabBar.querySelector('[data-tab="'+tabDrag.id+'"]')?.closest('.tab').classList.add('tab-dragging');
  tabScrollFrame=requestAnimationFrame(scrollTabDrag);
 }
 event.preventDefault();positionTabDrop();
 const source=tabs.find(tab=>tab.id===tabDrag.id);
 if(source&&!source.virtual)agents?.tabDrop(event.clientX,event.clientY,source.path);
});
window.addEventListener('pointerup',event=>{
 if(!tabDrag){setTimeout(()=>suppressTabClick=false,0);return;}
 if(event.pointerId!==tabDrag.pointer)return;
 tabDrag.x=event.clientX;tabDrag.y=event.clientY;positionTabDrop();
 const drag=tabDrag;
 cancelTabDrag();
 if(!drag.started)return;
 // После отпускания браузер посылает click: он не должен активировать вкладку под местом вставки.
 suppressTabClick=true;setTimeout(()=>suppressTabClick=false,0);
 if(busy)return;
 const from=tabs.findIndex(tab=>tab.id===drag.id);
 if(!drag.valid){
  if(from>=0&&!tabs[from].virtual)agents?.tabDrop(drag.x,drag.y,tabs[from].path,true);
  return;
 }
 const to=drag.slot-(drag.slot>from?1:0);
 if(from<0 || from===to)return;
 flush();
 const [tab]=tabs.splice(from,1);tabs.splice(to,0,tab);
 renderTabs(false);
 void remember();
});
for(const type of ['pointercancel','lostpointercapture'])tabBar.addEventListener(type,cancelTabDrag);
tabBar.addEventListener('click',event=>{
 if(suppressTabClick){event.preventDefault();event.stopImmediatePropagation();}
},true);
window.addEventListener('blur',cancelTabDrag);
document.addEventListener('keydown',event=>{
 if(event.key==='Escape' && tabDrag){event.preventDefault();cancelTabDrag();}
});
tabBar.addEventListener('dragstart',event=>event.preventDefault());
tabBar.addEventListener('scroll',positionTabDrop);
// Скрытые панели и заглушка асинхронного просмотра сообщают нулевую
// прокрутку. Снимаем координаты только с уже показанного содержимого.
let previewReady=false,viewTimer;
function captureView(){
 if(!active||isEmpty())return;
 const view=views.get(active);
 view.mode=mode;
 if(isMindmap()){mindmap.saveView();return;}
 if(textEditor.active){textEditor.capture(view);return;}
 if(mode!=='preview'){
  view.top=editor.scrollTop;view.left=editor.scrollLeft;
  view.start=editor.selectionStart;view.end=editor.selectionEnd;
 }
 if(mode!=='edit'&&previewReady){
  view.previewTop=preview.scrollTop;view.previewLeft=preview.scrollLeft;
 }
}
function restorePreview(){
 if(!active||mode==='edit'||!previewReady)return;
 const view=views.get(active);
 preview.scrollTop=view.previewTop||0;preview.scrollLeft=view.previewLeft||0;
}
function restoreView(){
 if(!active||isMindmap())return;
 const view=views.get(active);
 if(textEditor.active){textEditor.restore(view);return;}
 if(mode!=='preview'){
  editor.scrollTop=view.top||0;editor.scrollLeft=view.left||0;
  syncHighlight();
 }
 restorePreview();syncMinimap();
}
function persistView(){
 clearTimeout(viewTimer);
 if(!active||starting)return;
 captureView();views.save(tabs);
}
function scheduleView(){
 clearTimeout(viewTimer);
 viewTimer=setTimeout(persistView,250);
}
for(const pane of [editor,preview,mindmapHost])pane.addEventListener('scroll',scheduleView,true);
for(const event of ['blur','pagehide','beforeunload'])window.addEventListener(event,persistView);
let documentPanel = activePanel;
const diskWarning=document.querySelector('#disk-warning');
function showDiskWarning(){
 diskWarning.hidden=!active?.diskWarning;
 diskWarning.dataset.hint=active?.diskWarning||'';
}
function replaceFromDisk(tab,doc){
 if(tab.format==='mindmap')parseMindmap(doc.text);
 const current=tab===active;
 const focused=current&&!!document.activeElement?.closest('.editor-pane');
 if(current)captureView();
 Object.assign(tab,doc,{saved:doc.text,history:new EditHistory(doc.text),diskWarning:''});
 if(!current){renderTabs(false);return;}
 const position=views.get(tab);
 saved=tab.saved;
 if(!textEditor.active){
  editor.value=tab.text;
  editor.setSelectionRange(position.start||0,position.end||0);
 }
 update();restoreView();
 if(focused&&textEditor.active)focusSource();
}
const disk=diskTabs({
 api,lookup:filename=>tabs.find(t=>t.path===filename),
 blocked:()=>busy||!!autoWriting||editorComposing||starting,
 apply:replaceFromDisk,
 warn:(tab,message)=>{tab.diskWarning=message;if(active===tab)showDiskWarning();},
});
function readDisk(filename){disk.request(filename);}
function diskChoice(overwrite){
 const dialog=document.createElement('dialog');
 dialog.className='workspace-dialog';
 const note=document.createElement('p');
 note.textContent=active.diskWarning;
 dialog.append(note);document.body.append(dialog);
 return new Promise(resolve=>{
  const done=choice=>{dialog.close();dialog.remove();resolve(choice);};
  dialog.oncancel=e=>{e.preventDefault();done('cancel');};
  for(const [choice,label] of [['cancel',t('Оставить во вкладке')],['load',t('Отбросить правки и перечитать')],['copy',t('Сохранить как…')],['overwrite',t('Перезаписать файл на диске')]]){
   if(choice==='overwrite'&&!overwrite)continue;
   const b=document.createElement('button');b.textContent=label;b.onclick=()=>done(choice);dialog.append(b);
  }
  dialog.showModal();
 });
}
async function resolveDisk(overwrite){
 const tab=active,choice=await diskChoice(overwrite);
 if(active!==tab)return false;
 if(choice==='load'){
  const doc=await api().GitRead(path,tab.format==='text');
  if(active!==tab)return false;
  const raw=doc.text||'';
  replaceFromDisk(tab,{text:raw.replace(/\r\n?/g,'\n'),newline:raw.match(/\r\n?|\n/)?.[0]||'\n',imageURL:doc.imageURL||''});
  showDiskWarning();
 }else if(choice==='copy')await save(true);
 return choice==='overwrite';
}
diskWarning.onclick=async()=>{
 if(busy)return;
 try{await resolveDisk(false);}catch(error){status.textContent=tError(error);}
};
window.addEventListener('beforeunload',()=>disk.stop());

function activate(tab) {
 codeNavigation?.reset();
 finishDrag();
 const wasManual = isManual() || (!active && activePanel === 'manual');
 if(active && !wasManual) documentPanel = activePanel;
 captureView();flush();textEditor.close();active=tab;
 const view=views.get(tab);
 const stored=tab.path?tabZoomPreferences()[tab.path]:null;
 tab.editorZoom??=Number.isFinite(stored?.editor)?stored.editor:initialZoom;
 tab.previewZoom??=Number.isFinite(stored?.preview)?stored.preview:initialPreviewZoom;
 tab.splitPercent??=Number.isFinite(stored?.split)?stored.split:initialSplit;
 setSplit(tab.splitPercent,false);
 setZoom(tab.editorZoom,false);setPreviewZoom(tab.previewZoom,false);
 path=tab.path;saved=tab.saved;editor.value=isText()&&textEditor.supported?'':tab.text;
 const end=Math.min(view.end||0,tab.text.length);
 editor.setSelectionRange(Math.min(view.start||0,end),end);tab.history.breakGroup();
 // Установить конечную ширину редактора до дорогого измерения переносов.
 setMode(isManual()?'preview':view.mode||tab.mode,true);
 if(isManual())setActivePanel('manual');
 else if(wasManual)setActivePanel(documentPanel);
 update();restoreView();
 spaceController?.projects?.activate(path);
 // Пока загружались вкладки, пользователь уже мог начать писать агенту.
 if(!starting||!document.activeElement?.closest('#agents,.agents-menu'))focusDocument();
 editor.readOnly = busy || isReadOnly();
}
function addDocument(doc,asText=false,restoring=null) {
 if(!restoring)flush();
 const existing = doc.path && (restoring?restoring.get(doc.path):allTabs().find(tab => tab.path === doc.path));
 const format=asText?'text':formatFor(doc),source=doc.text||'';
 // textarea нормализует переводы строк. Сравниваем и редактируем в LF,
 // возвращаем исходный разделитель при записи текстового файла.
 const newline=source.match(/\r\n|\n|\r/)?.[0]||'\n';
 const text=source.replace(/\r\n?/g,'\n');
 if(existing){
  if(!tabs.includes(existing))tabs.push(existing);
  if(asText&&existing.format!=='text'){
   if(existing.format==='image'){
    // При повторной активации не переносим пустое поле просмотра поверх исходника.
    if(active===existing)active=null;
    Object.assign(existing,{imageURL:'',text,saved:text,history:new EditHistory(text),newline});
   }
   existing.format='text';existing.mode='edit';
  }
  if(!restoring)activate(existing);
  return;
 }
 if(format==='mindmap')parseMindmap(text);
 const tab = { id: nextId++, newline, mode: format==='image'?'preview':(format==='text'||format==='mindmap')?'edit':format==='puml'?'split':mode, format, imageURL:doc.imageURL || '', path: doc.path, text, saved: text, history: new EditHistory(text) };
 tabs.push(tab);
 if(restoring)restoring.set(tab.path,tab);else activate(tab);
}
let sessionWrite = Promise.resolve();
function sessionPaths(tabs,active){
 return JSON.stringify([active?.path||'',...tabs.map(tab=>tab.path).filter(Boolean)]);
}
async function rememberAll(){
 for(const [root,space] of otherSpaces){
  // Сохранённые при переключении вкладки могло с тех пор изменить другое окно.
  const paths=sessionPaths(space.tabs,space.active);
  if(!api()?.RememberWorkspaceSession||paths===space.storedPaths)continue;
  if(!await remember(root,space))return false;
  space.storedPaths=paths;
 }
 return remember();
}
async function remember(root=currentRoot,space={tabs,active,views}) {
 if(root===currentRoot)captureView();
 space.views.save(space.tabs);
 rememberTabZoom(space.tabs);
 const bridge=api();
 if(!bridge)return true;
 const paths=space.tabs.map(tab=>tab.path).filter(Boolean),activePath=space.active?.path || '';
 if(!bridge.RememberWorkspaceSession && !bridge.RememberSession && (!activePath || !bridge.Remember))return true;
 // Снимки отправляются по очереди: поздний ответ старой записи не затирает новый порядок.
 const write=sessionWrite.then(()=>bridge.RememberWorkspaceSession?bridge.RememberWorkspaceSession(root,paths,activePath):bridge.RememberSession?bridge.RememberSession(paths,activePath):bridge.Remember(activePath));
 sessionWrite=write.catch(()=>{});
 try {await write;return true;}
 catch(error){status.textContent=t('Не удалось запомнить вкладки: ')+tError(error);return false;}
}
function syncHighlight(){
 if(textEditor.active){textEditor.zoom(zoom);return;}
 if(isEmpty()||isMindmap()||isImage()){lineNumbers.sync(false);return;}
 if(mode==='preview')return;
 // Сначала устанавливаем отступ под номера. Читаем размеры за один
 // проход, чтобы изменение ширины слоя не вызвало повторную вёрстку.
 lineNumbers.sync(!isManual()&&(['md','puml'].includes(active?.format)||!!active?.codeHighlighted||isText()&&lineNumbers.hasBase()));
 const width=editor.clientWidth,height=editor.clientHeight,top=editor.scrollTop,left=editor.scrollLeft;
 highlight.style.width=width+'px';highlight.style.height=height+'px';
 highlight.scrollTop=top;highlight.scrollLeft=left;
}
const paneObserver = new ResizeObserver(() => { syncHighlight(); syncMinimap(); });
paneObserver.observe(editor); paneObserver.observe(preview);
function scrollPane() { return mode === 'preview' ? preview : editor; }
// На миникарте больших файлов одна строка занимает долю пикселя.
// Рисуем её отступ и протяжённость вместо второй копии всех токенов DOM.
function compactMap(text){
 const lines=text.split('\n'),height=Math.min(1000,lines.length);
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 100 '+height);svg.setAttribute('preserveAspectRatio','none');
 svg.setAttribute('width','100%');svg.setAttribute('height','100%');
 const path=document.createElementNS(svg.namespaceURI,'path');
 const strokes=[];
 for(let i=0;i<height;i++){
  const start=Math.floor(i*lines.length/height),end=Math.floor((i+1)*lines.length/height);
  let sample=lines[start];
  for(let n=start+1;n<end;n++)if(lines[n].length>sample.length)sample=lines[n];
  const indent=sample.search(/\S/);
  if(indent>=0)strokes.push('M'+Math.min(indent,96)+' '+(i+.5)+'H'+Math.min(100,sample.length));
 }
 path.setAttribute('d',strokes.join(''));path.setAttribute('stroke','currentColor');
 path.setAttribute('opacity','.42');svg.append(path);minimapContent.replaceChildren(svg);
}
function moveMinimapFrame(){
 if(textEditor.active)return;
 if(minimap.hidden||isMindmap())return;
 const pane=scrollPane(),height=pane.scrollHeight,available=minimap.clientHeight;
 if(!height||!available)return;
 const sy=Math.min(minimap.clientWidth/Math.max(1,pane.clientWidth),available/height);
 minimapViewport.style.top=(pane.scrollTop*sy)+'px';
 minimapViewport.style.height=Math.max(4,Math.min(available,pane.clientHeight*sy))+'px';
 minimap.setAttribute('aria-valuenow',String(Math.round(pane.scrollTop/Math.max(1,height-pane.clientHeight)*100)));
}
function syncMinimap(refresh = false) {
 if(textEditor.active||minimap.hidden)return;
 if(isMindmap()){minimapContent.replaceChildren();return;}
 const pane = scrollPane();
 if (refresh || (minimap.dataset.mode==='preview') !== (mode==='preview')) {
  if(active?.text.length>100000&&!isPuml())compactMap(mode==='preview'?preview.textContent:active.text);
  else minimapContent.innerHTML = mode === 'preview' ? preview.innerHTML : `<pre>${highlightContent.innerHTML}</pre>`;
  minimapContent.querySelectorAll('a').forEach(link => link.removeAttribute('href'));
  minimapContent.querySelectorAll('[tabindex]').forEach(item => item.removeAttribute('tabindex'));
 }
 minimap.dataset.mode=mode;
 const width = pane.clientWidth, height = pane.scrollHeight, available = minimap.clientHeight;
 if (!width || !height || !available) return;
 // Миникарта помещает весь документ в колонку, а рамка показывает долю видимой области.
 const sx = minimap.clientWidth / width;
 const sy = Math.min(sx, available / height);
 minimapContent.style.width = `${width}px`;
 minimapContent.style.height = `${height}px`;
 minimapContent.style.transform = `scale(${sx},${sy})`;
 const editorStyle=getComputedStyle(editor);
 minimapContent.style.setProperty('--mini-font-size', editorStyle.fontSize);
 // Те же отступы сохраняют переносы миникарты при появлении полосы номеров.
 if(mode!=='preview'){
  const source=minimapContent.querySelector('pre');
  if(source)for(const key of ['fontFamily','paddingTop','paddingRight','paddingBottom','paddingLeft'])source.style[key]=editorStyle[key];
 }
 moveMinimapFrame();
}
let workspaceMapVisible=readPreference('stroka.workspace-minimap-visible')!=='false';
function setWorkspaceMapVisible(visible){
 workspaceMapVisible=visible;
 spaceController?.setMinimapVisible(visible);
 document.querySelector('[data-command=toggleWorkspaceMinimap]').setAttribute('aria-pressed',String(visible));
 writePreference('stroka.workspace-minimap-visible',String(visible));
}
function setMinimapVisible(visible) {
 finishMinimap();
 minimap.hidden = !visible;
 textEditor.minimap(visible);
 if(!visible && document.activeElement === minimap) { if(mode === 'preview') document.querySelector('button[data-mode=preview]').focus(); else editor.focus(); }
 writePreference('stroka.minimap-visible', String(visible));
 document.querySelector('[data-command=toggleMinimap]').setAttribute('aria-pressed', String(visible));
 requestAnimationFrame(() => { syncHighlight(); syncMinimap(true); });
}
let miniPointer = null;
function moveMinimap(event) {
 const pane = scrollPane(), bounds = ui.rect(minimap);
 const scale = Math.min(minimap.clientWidth / Math.max(1,pane.clientWidth), bounds.height / Math.max(1,pane.scrollHeight));
 pane.scrollTop = (ui.px(event.clientY) - bounds.top) / scale - pane.clientHeight / 2;
 // В смешанном режиме обе поверхности переходят к одной относительной части документа.
 if (mode === 'split') preview.scrollTop = pane.scrollTop / Math.max(1,pane.scrollHeight-pane.clientHeight) * (preview.scrollHeight-preview.clientHeight);
 syncHighlight(); syncMinimap();
}
minimap.addEventListener('pointerdown', event => {
 if(event.button !== 0 || document.querySelector('dialog[open]')) return;
 event.preventDefault(); minimap.focus(); miniPointer=event.pointerId;
 minimap.setPointerCapture(event.pointerId); moveMinimap(event);
});
minimap.addEventListener('pointermove', event => { if(event.pointerId === miniPointer) moveMinimap(event); });
function finishMinimap() {
 const pointer=miniPointer; miniPointer=null;
 if(pointer!==null && minimap.hasPointerCapture?.(pointer)) minimap.releasePointerCapture(pointer);
}
for(const type of ['pointerup','pointercancel','lostpointercapture']) minimap.addEventListener(type,finishMinimap);
window.addEventListener('blur',finishMinimap);
minimap.addEventListener('keydown', event => {
 const pane=scrollPane();
 const next={ArrowUp:pane.scrollTop-40,ArrowDown:pane.scrollTop+40,PageUp:pane.scrollTop-pane.clientHeight,PageDown:pane.scrollTop+pane.clientHeight,Home:0,End:pane.scrollHeight}[event.key];
 if(next===undefined) return;
 event.preventDefault(); pane.scrollTop=next; syncHighlight(); syncMinimap();
});
preview.addEventListener('scroll',()=>{if(mode==='preview')moveMinimapFrame();});
// Для двух последних больших файлов сохраняем строки проверенной разметки.
// DOM, обработчики и состояние просмотра остаются только у активного файла.
const rendered=new Map();
function sourceMarkup(){
 if(textEditor.active)return {text:active.text,source:null,code:true};
 const text=editor.value,cached=rendered.get(active);
 if(cached&&cached.text===text&&cached.path===path&&cached.format===active.format)return cached;
 rendered.delete(active);
 const code=isText()?highlightCode(text,path):null;
 const source=isText()?code:isMindmap()||isImage()?null:isPuml()?highlightPlantUML(text):highlightMarkdown(text);
 const entry={path,text,source,format:active.format,code:code!==null};
 if(text.length>100000&&text.length<=2000000){
  if(rendered.size>=2)rendered.delete(rendered.keys().next().value);
  rendered.set(active,entry);
 }
 return entry;
}
function update() {
 agents?.sync(starting);
 showDiskWarning();
 // На смене формата сохраняем текст до переключения поверхности ввода.
 if(isText()&&textEditor.supported){
  if(!textEditor.active){
   lineNumbers.sync(false);minimapContent.replaceChildren();
   editor.value='';
  }
  Object.assign(active,{path,saved});
  textEditor.open(active,path,views.get(active),zoom,!minimap.hidden);
 }else if(textEditor.active){
  textEditor.close();editor.value=active.text;active.history.record(active.text,0,0);
 }
 minimap.classList.toggle('has-text-map',textEditor.active);
 diagramSettings.refresh(isPuml(),sourceText());
 document.querySelector('[data-command=diagramSettings]').hidden=!isPuml();
 workspace.classList.toggle('empty',isEmpty());
 diagramPan.cancel();preview.classList.remove('diagram-preview');
 // Убираем разметку старого файла до измерения вкладок и рабочей области.
 markedParts=[];highlightContent.replaceChildren();
 flush();codeNavigation?.sync();renderTabs(false);renderNavigation();spaceController?.refreshDirty();
 status.removeAttribute('data-hint');gitPanel.sync(path,!isReadOnly()&&!isMindmap());
 const markup=sourceMarkup();
 active.codeHighlighted=markup.code;
 renderRevision++; clearTimeout(renderTimer);
 document.querySelector('#markdown-tools').hidden=isReadOnly()||active?.format!=='md';
 document.querySelector('#puml-tools').hidden=!isPuml();
 document.querySelectorAll('#markdown-tools[hidden] > details,#puml-tools[hidden] > details').forEach(menu=>menu.open=false);
 document.querySelectorAll('[data-puml]').forEach(button=>button.disabled=mode==='preview'||isText());
 document.querySelector('#document-format').textContent=isEmpty()?'':isMindmap()?t('Майнд-карта'):isImage()?t('Изображение'):isText()?(codeLanguage(path,sourceText())||t('Текст')):isPuml()?'PlantUML':'Markdown';
 document.querySelector('#document-encoding').hidden=isEmpty()||isImage();
 editor.setAttribute('aria-label',isText()?t('Текстовый файл'):isPuml()?t('Исходный PlantUML'):t('Исходный Markdown'));
 preview.setAttribute('aria-label',isImage()?t('Просмотр изображения'):isPuml()?t('Просмотр PlantUML'):t('Просмотр Markdown'));
 workspace.classList.toggle('has-mindmap',isMindmap());
 document.body.classList.toggle('mindmap-active',isMindmap());
 document.querySelector('footer .text-zoom-tools').hidden=isEmpty();
 if(!isMindmap())mindmap.hide();
 previewReady=!isPuml()&&!isImage()&&!isText()&&!isMindmap();
 if(isMindmap()){mindmapHost.hidden=false;mindmap.load(editor.value,active,views.get(active));preview.replaceChildren();}
 else if(isImage())renderImage();
 else if(isText())preview.replaceChildren();
 else if(isPuml()) { preview.textContent=editor.value.trim()?t('Построение диаграммы…'):t('Пустая диаграмма'); renderTimer=setTimeout(renderDiagram,350); }
 else {
  preview.innerHTML=markup.preview??=renderMarkdown(markup.text);
  // Сохраняем авторские подсказки ссылок только в представлении. Текст
  // документа и кэш разметки не меняем, HTML подсказки не исполняется.
  if(markup.preview.includes('title='))for(const item of preview.querySelectorAll('[title]')){
   item.dataset.hint=item.getAttribute('title');
   item.removeAttribute('title');
  }
 }
 const contents = document.querySelector('#manual-contents'); contents.replaceChildren();
 if(isManual()) {
  document.querySelector('#manual-navigation .panel-title').textContent=unnamed(active);
  // Оглавление строится из готовых безопасных заголовков, поэтому всегда соответствует тексту.
  preview.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((heading,index)=>{
   heading.id = `manual-section-${index}`;
   const button=document.createElement('button');button.textContent=heading.textContent;
   button.style.paddingLeft=`${8+(Number(heading.tagName.slice(1))-1)*10}px`;
   button.onclick=()=>{heading.scrollIntoView?.({block:'start'});syncMinimap();};contents.append(button);
  });
 }
 document.querySelectorAll('[data-command]').forEach(button=>{
  if(gitPanel.isCommand(button.dataset.command)||button.dataset.command.startsWith('code'))return;
  button.disabled=(isEmpty()&&['closeTab','selectAll','copy'].includes(button.dataset.command)) || (isMindmap()&&['find','replace'].includes(button.dataset.command)) || (isReadOnly() && ['save','saveAs','edit','split','undo','redo','cut','paste','replace','find'].includes(button.dataset.command)) || (fixedMode() && ['edit','split','preview'].includes(button.dataset.command));
 });
 document.querySelectorAll('[data-mode]').forEach(button=>button.disabled=!!fixedMode() || (isManual() && button.dataset.mode!=='preview'));
 preview.querySelectorAll('table').forEach(wrapMarkdownTable);
 // У пустого слоя браузер сбрасывает scrollTop. Синхронизируем только
 // после вставки разметки Markdown, PlantUML и резервного текстового вида.
 if(!textEditor.active){
  if(markup.source===null)highlightContent.textContent=markup.text+'\n';
  else highlightContent.innerHTML=markup.source+'\n';
  syncHighlight();
 }
 tabBar.querySelector('.active')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
 // Дожидаемся размеров схем, прежде чем вернуть прокрутку длинного документа.
 if(updateMarkdownDiagrams(active)&&views.get(active).previewTop)previewReady=false;
 syncMinimap(true);
 if(isEmpty()){
  document.querySelector('#state').dataset.hint='';document.querySelector('#state').textContent='';
  document.title='Stroka';updateStatus();return;
 }
 updateDocumentState();
}
function updateDocumentState(){
 const dirty=sourceText()!==saved;
 document.querySelector('#state').dataset.hint = path || unnamed(active);
 document.querySelector('#state').textContent = isReadOnly() ? t('Только чтение') : dirty ? t('Изменён') : t('Сохранён');
 document.title = `${dirty ? '• ' : ''}${path.split(/[\\/]/).pop() || unnamed(active)} — Stroka`;
 updateStatus();
}
function updateStatus(){
 if(textEditor.active){status.textContent=t('Строк: {0} · Символов: {1}',textEditor.lines,active.text.length);return;}
 status.textContent = isEmpty() ? '' : isMindmap() ? t('Майнд-карта · Только редактор') : isImage() ? t('Изображение · Только просмотр') : t('Строк: {0} · Символов: {1}',editor.value.split('\n').length,editor.value.length);
}
function focusDocument(){
 if(document.querySelector('dialog[open]'))return;
 if(isMindmap())mindmap.focus();else if(mode!=='preview'&&!isEmpty())focusSource();
}
function setMode(value,activating=false) {
 if(!activating)captureView();
 finishDrag(); finishMinimap(); diagramPan.cancel();
 mode = fixedMode() || (isManual() ? 'preview' : ['edit','split','preview'].includes(value) ? value : 'split');
 if(active)active.mode=mode;
 document.querySelectorAll('[data-component],[data-puml]').forEach(button=>button.disabled=mode==='preview'||isText());
 splitter.hidden = mode !== 'split';
 document.querySelector('main').dataset.mode = mode;
 document.querySelectorAll('[data-mode]').forEach(button => { if(button.tagName === 'BUTTON') button.setAttribute('aria-pressed', String(button.dataset.mode === mode)); });
 for(const name of ['edit','split','preview'])document.querySelector('[data-command='+name+']').setAttribute('aria-pressed',String(name===mode));
 if(!activating){restoreView();focusDocument();scheduleView();}
 requestAnimationFrame(() => {syncHighlight();syncMinimap();});
}
function confirmChanges() {
 if (sourceText() === saved) return Promise.resolve('discard');
 const dialog = document.querySelector('#confirm');
 dialog.querySelector('p').textContent=path||unnamed(active);
 return new Promise(resolve => {
  const done = answer => { dialog.close(); dialog.onclick = null; dialog.oncancel = null; resolve(answer); };
  dialog.onclick = event => { if(event.target.dataset.answer) done(event.target.dataset.answer); };
  dialog.oncancel = event => { event.preventDefault(); done('cancel'); };
  dialog.showModal();
 });
}
// Таймер работает только при явном включении. Во время записи можно
// продолжать вводить текст. Отмечаем сохранённым ровно отправленный снимок.
const autoButton=document.querySelector('#autosave');
let autoWriting,autoTimer;
let autoSeconds=readPreference('stroka.autosave-seconds')==='60'?60:30;
function setAutosave(enabled,seconds=autoSeconds){
 clearInterval(autoTimer);
 autoSeconds=seconds;
 autoButton.setAttribute('aria-pressed',String(enabled));
 autoButton.dataset.hint=enabled?t('Выключить автосохранение'):t('Включить автосохранение');
 const selected=enabled?'autosave'+seconds:'autosaveOff';
 for(const item of document.querySelectorAll('[data-command^=autosave]'))item.setAttribute('aria-pressed',String(item.dataset.command===selected));
 if(enabled)autoTimer=setInterval(autosaveTabs,seconds*1000);
}
function chooseAutosave(enabled,seconds=autoSeconds){
 setAutosave(enabled,seconds);
 writePreference('stroka.autosave-seconds',String(seconds));
 writePreference('stroka.autosave',String(enabled));
}
setAutosave(readPreference('stroka.autosave')==='true');
autoButton.onclick=()=>chooseAutosave(autoButton.getAttribute('aria-pressed')!=='true');
window.addEventListener('pagehide',()=>clearInterval(autoTimer),{once:true});
function needsAutosave(tab){
 return tab.path&&!tab.virtual&&tab.format!=='image'&&!tab.diskWarning&&tab.text!==tab.saved;
}
function autosaveTabs(){
 // Не занимаем очередь файловых команд, когда сохранять нечего.
 if(autoWriting||!tabs.some(needsAutosave)||!api()?.Autosave)return;
 autoWriting=saveChangedTabs().finally(()=>{autoWriting=null;});
 return autoWriting;
}
async function saveChangedTabs(){
 const blocked=()=>autoButton.getAttribute('aria-pressed')!=='true'||busy||starting||editorComposing||gitPanel.visible()||document.querySelector('dialog[open]');
 const space=tabs;
 for(const tab of [...space]){
  if(space!==tabs||blocked())break;
  // Во время записи предыдущей вкладки пользователь мог отменить правки.
  if(!needsAutosave(tab)||!tabs.includes(tab))continue;
  const {path:filename,format,saved:before,text:snapshot,newline}=tab;
  const diskText=value=>newline&&newline!=='\n'?value.replaceAll('\n',newline):value;
  try{
   await api().Autosave(filename,diskText(snapshot),diskText(before),format);
   if(tab.path!==filename||tab.saved!==before)continue;
   tab.saved=snapshot;
   if(active===tab){saved=snapshot;updateDocumentState();}
   renderTabs(false);renderNavigation();spaceController?.refreshDirty();
   void spaceController?.refreshGit(filename);
  }catch(error){
   if(tab.path!==filename)continue;
   tab.diskWarning=t('Автосохранение приостановлено. ')+tError(error);
   if(active===tab)showDiskWarning();
   status.textContent=filename+' · '+tab.diskWarning;
  }
 }
}
async function save(saveAs = false) {
 if(isReadOnly())return false;
 if(!api()) { status.textContent = t('Открытие и сохранение доступны в десктопном приложении Wails.'); return false; }
 textEditor.breakGroup();
 const snapshot = sourceText();
 const diskText=active.newline&&active.newline!=='\n'?snapshot.replaceAll('\n',active.newline):snapshot;
 if(!saveAs&&path&&spaceController?.projects&&api().GitRead){
  const tab=active;
  try{
   const current=await api().GitRead(path,isText());
   if(tab!==active)return false;
   const text=(current.text||'').replace(/\r\n?/g,'\n');
   tab.diskWarning=text!==saved&&text!==snapshot?t('Файл изменён на диске. Перезапись удалит внешние изменения.'):'';
  }catch(error){tab.diskWarning=t('Не удалось проверить файл. ')+tError(error);}
  showDiskWarning();
  if(tab.diskWarning&&!await resolveDisk(true))return false;
  if(active!==tab||sourceText()!==snapshot)return false;
 }
 const occupied=allTabs().filter(tab => tab !== active).map(tab => tab.path);
 const doc = (isMindmap() || isPuml() || isText()) && api().SaveTyped ? await api().SaveTyped(path,diskText,saveAs,occupied,active.format) : await api().Save(path,diskText,saveAs,occupied);
 if(!doc) return false;
 if(!isText()||doc.path!==path&&!/\.svg$/i.test(doc.path))active.format=formatFor({path:doc.path});
 const renamed=path!==doc.path;
 active.diskWarning='';path = doc.path; saved = snapshot; update(); if(renamed)spaceController.projects?.activate(path); void gitPanel.refresh(); void spaceController.refreshGit(path); setMode(mode); if(renamed)await rememberAll();else await remember(); return true;
}
function applySetting(name){
 document.querySelectorAll('nav details').forEach(item=>item.open=false);
 if(name==='disableStartupPreview')return toggleStartupPreview();
 if(name.startsWith('uiFont:')){
  return chooseInterfaceFont(name);
 }
 if(name.startsWith('language:')){
  return chooseLanguage(name.slice(9),text=>{status.textContent=text;});
 }
 if(name.startsWith('theme:')){
  if(themePicker.open){themePicker.open=false;themeSummary.focus();}
  setTheme(name.slice(6),true);
  return;
 }
 if(name==='codeAnalysis'){
  codeAnalysis.change();
  return;
 }
 if(name==='systemLog'){
  logs.toggle();return;
 }
 if(['autosave30','autosave60','autosaveOff','terminalReader'].includes(name)){
  if(name==='terminalReader')status.textContent=terminal.toggleReader()?t('Экранный диктор терминала включён'):t('Экранный диктор терминала выключен');
  else chooseAutosave(name!=='autosaveOff',name==='autosaveOff'?autoSeconds:Number(name.slice(8)));
  return;
 }
}
async function command(name, tabId) {
 // Нативное меню также получает команды, когда поверх редактора открыт ролик.
 if(name!=='close'&&document.getElementById('startup-splash'))return;
 const tour=document.querySelector('#startup-tour[open]');
 if(tour){
  if(name!=='close')return;
  tour.querySelector('.tour-skip').click();
 }
 const options=document.querySelector('#preferences[open]');
 if(options){
  if(name==='close')options.querySelector('.prefs-cancel').click();
  return;
 }
 if(name==='preferences'){
  document.querySelectorAll('nav details').forEach(item=>item.open=false);
  if(!busy&&!document.querySelector('dialog[open]'))return openPreferences({
   api,applySetting,readPreference,writePreference,restart:()=>command('restart'),workspace:()=>currentRoot,agent:agents.agentName,themes,ideZoom,
   notice:text=>{status.textContent=text;},
  });
  return;
 }
 if(name==='agentName'||name==='showTour'){
  document.querySelectorAll('nav details').forEach(item=>item.open=false);
  if(document.querySelector('dialog[open]'))return;
  if(name==='agentName')agents.editName();
  else showStartupTour({manual:true});
  return;
 }
 if(/^(?:uiFont:|language:|theme:|disableStartupPreview$|codeAnalysis$|systemLog$|autosave(?:30|60|Off)$|terminalReader$)/.test(name))return applySetting(name);
 if(autoWriting)await autoWriting.catch(()=>{});
 if(name==='close'||name==='restart')sheets.close();
 if((gitPanel.visible()&&name!=='restart')||document.querySelector('.mermaid-dialog[open],#workspace-search[open],#command-sheet[open],#code-navigation[open]'))return;
 if(gitPanel.isCommand(name)){
  document.querySelectorAll('nav details').forEach(item=>item.open=false);
  return gitPanel.command(name);
 }
 if(appearance.command(name))return;
 if(name==='diagramSettings'){diagramSettings.open();return;}
 document.querySelectorAll('nav details').forEach(item => item.open = false);
 if (busy) return;
 if(ideZoom(name))return;
 if(codeNavigation?.command(name))return;
 if(name==='workspaceFind'||name==='workspaceReplace'){
  workspaceSearch(name==='workspaceReplace',searchSelection());return;
 }
 if(name==='createFile'){
  if(activePanel==='space'&&spaceController.root())await spaceController.createFile();
  else await startCreate('file');
  return;
 }
 if(name==='openFolder'){
  if(isManual()){status.textContent=t('Перейдите из инструкции во вкладку документа.');return;}
  setActivePanel('space');await spaceController.attach();return;
 }
 if(isMindmap()&&['find','replace'].includes(name))return;
 if(isMindmap()&&['cut','copy','paste','selectAll'].includes(name)){await mindmap.editCommand(name);return;}
 if(Object.hasOwn(manuals,name)) {
  const {text}=manuals[name];
  const existing=tabs.find(tab=>tab.virtual===name);
  if(existing)activate(existing);
  else {const tab={id:nextId++,virtual:name,format:'md',path:'',text,saved:text,history:new EditHistory(text)};tabs.push(tab);activate(tab);}
  return;
 }
 if(isReadOnly() && ['save','saveAs','edit','split','undo','redo','cut','paste','replace','find'].includes(name))return;
 if(isReadOnly() && ['copy','selectAll'].includes(name)) {if(name==='selectAll'){const range=document.createRange();range.selectNodeContents(preview);window.getSelection().removeAllRanges();window.getSelection().addRange(range);}else document.execCommand?.('copy');return;}
 if(name==='toggleSheets'){sheets.toggle();return;}
 if(name==='toggleDiagnostics'){setDiagnosticsEnabled(!diagnosticsEnabled);return;}
 if (name === 'toggleCalendar') { setCalendarVisible(!calendarVisible); return; }
 if (name === 'toggleNavigation') { setNavigationVisible(!navigationVisible); return; }
 if (name === 'toggleWorkspaceMinimap') { setWorkspaceMapVisible(!workspaceMapVisible); return; }
 if (name === 'toggleMinimap') { setMinimapVisible(minimap.hidden); return; }
 if (['edit','split','preview'].includes(name)) { setMode(name); return; }
 if (name === 'find' || name === 'replace') {
  const selection=searchSelection(),input=document.querySelector('#search-text');
  if(mode === 'preview') setMode('edit');
  searchOffset=selectionStart(); foundRange=null;
  localSearchMode(name==='replace');
  document.querySelector('#search-status').textContent='';
  searchDialog.showModal();fillSearchInput(input,selection);
  input.focus();input.select();return;
 }
 if (name === 'about') { aboutDialog.showModal(); return; }
 if (['undo','redo','cut','copy','paste','selectAll'].includes(name)) {
  if(mode === 'preview') setMode('edit');focusSource();
  if(textEditor.active&&name==='selectAll'){textEditor.selectAll();return;}
  if(name==='undo'||name==='redo') undoRedo(name==='redo');
  else if(name==='paste') {
   try {const tab=active,source=sourceText(),start=selectionStart(),end=selectionEnd();
    const text=await navigator.clipboard.readText();
    if(!busy && tab===active && source===sourceText())applyEdit((isPuml()||isText())?{start,end,text,selectionStart:start+text.length,selectionEnd:start+text.length}:pasteEdit(source,start,end,text));}
   catch {status.textContent=t('Для вставки используйте Ctrl+V.');}
  } else document.execCommand?.(name);
  return;
 }
 busy = true; editor.readOnly = true;
 try {
  if (name === 'activate') {
   const tab = tabs.find(tab => tab.id === tabId);
   if (tab) { activate(tab); await remember(); }
  }
  if (name === 'save' || name === 'saveAs') await save(name === 'saveAs');
  if (name === 'new' || name === 'newMindmap') { const format=name==='newMindmap'?'mindmap':isImage()?'md':active?.format || 'md'; addDocument({path:'', text:'',format}); setMode(format==='puml'?'split':'edit'); await remember(); }
  if (name === 'open'||name==='openText') {
   if(!api()) { status.textContent=t('Открытие файлов доступно в десктопном приложении Wails.'); return; }
   const doc = name==='openText'?await api().OpenText(''):await api().Open();
   if(doc) { addDocument(doc,name==='openText'); await remember(); }
  }
  if (name === 'closeTab') {
   const tab = tabId ? tabs.find(tab => tab.id === tabId) : isEmpty()?null:active;
   if (!tab) return;
   flush();
   const previous=active;
   // Фоновую вкладку показываем только для проверки несохранённых правок.
   if(tab.text!==tab.saved){
    if(tab!==active)activate(tab);
    const answer=await confirmChanges();
    if(answer==='cancel'||answer==='save'&&!await save()){
     if(active!==previous)activate(previous);
     await remember();return;
    }
   }
   const index=tabs.indexOf(tab);
   delete views.get(tab).pin;
   tabs.splice(index,1);rendered.delete(tab);
   if(active===tab){
    active=null;
    if(tabs.length)activate(previous!==tab?previous:tabs[Math.min(index,tabs.length-1)]);
    else showEmpty();
   }else{renderTabs(false);renderNavigation();}
   await remember();
  }
  if (name === 'close'||name==='restart') {
   flush();
   const previous = active;
   try{
    for(const tab of allTabs()){
     if(tab.text===tab.saved)continue;
     activate(tab);
     const answer=await confirmChanges();
     if(answer==='cancel'||(answer==='save'&&!await save()))return;
    }
   }finally{activate(previous);}
   if(!await rememberAll())return;
   terminal.save();
   if(name==='restart')await api().Restart(currentRoot);
   else if(api())await api().Quit();
  }
 } catch(error) { logError(t('Редактор'),error);status.textContent = t('Ошибка: {0}',tError(error)); } finally { busy=false; editor.readOnly=isReadOnly(); }
}
let inputGroup='';
editor.addEventListener('beforeinput',event=>{
 if(isReadOnly()){event.preventDefault();return;}
 if(event.inputType==='historyUndo'||event.inputType==='historyRedo') {event.preventDefault();undoRedo(event.inputType==='historyRedo');return;}
 const previous=active.history.entries[active.history.index];
 if(editor.selectionStart!==editor.selectionEnd || previous.start!==editor.selectionStart || previous.end!==editor.selectionEnd)active.history.breakGroup();
 if(!editorComposing)active.history.selection(editor.selectionStart,editor.selectionEnd);
 inputGroup=['insertText','deleteContentBackward','deleteContentForward','insertCompositionText'].includes(event.inputType)?event.inputType:'';
});
editor.addEventListener('input',()=>{
 if(isReadOnly()){editor.value=active.text;return;}
 if(!editorComposing)active.history.record(editor.value,editor.selectionStart,editor.selectionEnd,inputGroup);inputGroup='';update();
});
editor.addEventListener('compositionstart',()=>{active.history.selection(editor.selectionStart,editor.selectionEnd);active.history.breakGroup();editorComposing=true;});
editor.addEventListener('compositionend',()=>{editorComposing=false;active.history.record(editor.value,editor.selectionStart,editor.selectionEnd);active.history.breakGroup();update();});
for(const type of ['pointerdown','blur'])editor.addEventListener(type,()=>active?.history.breakGroup());
editor.addEventListener('keydown',event=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key))active.history.breakGroup();});
editor.addEventListener('paste',event=>{
 if(busy||editor.readOnly||!event.clipboardData)return;
 event.preventDefault();const text=event.clipboardData.getData('text/plain'),start=editor.selectionStart,end=editor.selectionEnd;
 applyEdit((isPuml()||isText())?{start,end,text,selectionStart:start+text.length,selectionEnd:start+text.length}:pasteEdit(editor.value,start,end,text));
});
editor.addEventListener('scroll',()=>{
 if(mode==='preview')return;
 highlight.scrollTop=editor.scrollTop;highlight.scrollLeft=editor.scrollLeft;
 lineNumbers.scroll();moveMinimapFrame();
});
document.querySelectorAll('[data-command]').forEach(button=>button.onclick=()=>command(button.dataset.command));
document.querySelectorAll('button[data-mode]').forEach(button=>button.onclick=()=>setMode(button.dataset.mode));
document.querySelector('#openmono-license').textContent=openMonoLicense;
document.querySelector('#lezer-license').textContent=lezerLicense;
document.querySelector('#index-licenses').textContent=indexLicenses;
document.querySelector('#yaml-license').textContent=yamlLicense;
document.querySelector('#client-licenses').textContent=clientLicenses;
document.querySelector('#voice-licenses').textContent=voiceLicenses;
document.querySelector('#xterm-license').textContent=xtermLicense+'\n'+fitLicense;
document.querySelector('#mermaid-license').textContent=mermaidLicense+'\n'+mermaidNotices;
const aboutDialog=document.querySelector('#about');
document.querySelector('#about-close').onclick=()=>aboutDialog.close();
aboutDialog.onclick=event=>{
 // Щелчки по фону и по внутренним отступам имеют одну цель — сам dialog.
 if(event.target!==aboutDialog)return;
 const {x,y}=ui.point(event);
 const {left,right,top,bottom}=ui.rect(aboutDialog);
 if(x<left||x>=right||y<top||y>=bottom)aboutDialog.close();
};
// Верхние группы делят одно состояние: после первого клика наведение переносит открытое меню.
// Щелчок по веб-меню иначе сбрасывает выделение в просмотре ещё до команды поиска.
document.querySelector('#main-menu').addEventListener('mousedown',event=>{
 if(event.button===0&&previewSelection())event.preventDefault();
});
const topMenus = [...document.querySelectorAll('#main-menu > details,#markdown-tools > details,#puml-tools > details'),themePicker];
const settingsMenus=[...document.querySelectorAll('#appearance,#diagram-settings')];
function positionSettingsMenu(menu){const panel=menu.querySelector('.settings-panel'),bottom=ui.rect(document.querySelector('header')).bottom;panel.style.top=window.innerWidth<=800?(bottom+5)+'px':'30px';panel.style.maxHeight=Math.max(100,ui.height-bottom-28)+'px';}
for(const menu of settingsMenus){
 menu.querySelector('summary').addEventListener('click',event=>{
  if(event.defaultPrevented)return;
  event.preventDefault();const open=!menu.open;
  settingsMenus.forEach(item=>item.open=false);topMenus.forEach(item=>item.open=false);
  menu.open=open;if(open)positionSettingsMenu(menu);
 });
 menu.addEventListener('toggle',()=>{if(menu.open){settingsMenus.filter(item=>item!==menu).forEach(item=>item.open=false);topMenus.forEach(item=>item.open=false);positionSettingsMenu(menu);}});
}
window.addEventListener('resize',()=>settingsMenus.filter(menu=>menu.open).forEach(positionSettingsMenu));
document.addEventListener('pointerdown',event=>settingsMenus.filter(menu=>!menu.contains(event.target)).forEach(menu=>menu.open=false));
document.addEventListener('keydown',event=>{if(event.key==='Escape')settingsMenus.forEach(menu=>menu.open=false);});

// Длинное меню у правого края выравнивается по правой стороне своей группы.
function positionTopMenu(menu){
 const list=menu.querySelector(':scope > .menu');if(!list)return;
 list.style.left='';list.style.right='';if(getComputedStyle(list).position==='fixed')return;
 if(menu===themePicker){
  const rect=ui.rect(list);
  list.style.maxHeight=Math.max(0,ui.height-rect.top-8)+'px';
  if(rect.left<8){list.style.left='0';list.style.right='auto';}
  menu.querySelector('[aria-pressed=true]').scrollIntoView?.({block:'nearest'});
  return;
 }
 if(ui.rect(list).right>ui.width-8){
  list.style.left='auto';list.style.right='0';
  // В узком окне переведённое меню может быть шире расстояния до его кнопки.
  const left=ui.rect(list).left;
  if(left<8)list.style.right=(left-8)+'px';
 }
}
window.addEventListener('resize',()=>topMenus.filter(menu=>menu.open).forEach(positionTopMenu));
for(const menu of topMenus) {
 const summary = menu.querySelector(':scope > summary');
 summary.addEventListener('click', event=>{
  event.preventDefault();
  const open = !menu.open;
  topMenus.forEach(item=>item.open=false);
  menu.open = open;
  if(open)positionTopMenu(menu);
  if(open&&menu===themePicker&&!event.detail)menu.querySelector('[aria-pressed=true]').focus();
 });
 summary.addEventListener('mouseenter', ()=>{
  if(!topMenus.some(item=>item.open)) return;
  topMenus.forEach(item=>item.open=item===menu);
  positionTopMenu(menu);
 });
}
// Перемещение внутри списка не применяет цветовую схему до подтверждения.
themePicker.addEventListener('keydown',event=>{
 if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
 if(event.key==='Escape'&&themePicker.open){themeSummary.focus();return;}
 if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
 event.preventDefault();
 if(!themePicker.open)themeSummary.click();
 const items=[...themePicker.querySelectorAll('button')];
 let index=items.indexOf(event.target);
 if(event.key==='Home')index=0;
 else if(event.key==='End')index=items.length-1;
 else if(index<0)index=items.indexOf(themePicker.querySelector('[aria-pressed=true]'));
 else index=(index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;
 items[index].focus();
});
themePicker.addEventListener('focusout',event=>{
 if(event.relatedTarget&&!themePicker.contains(event.relatedTarget))themePicker.open=false;
});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape') topMenus.forEach(item=>item.open=false);
});
document.addEventListener('click',event=>{
 if(!event.target.closest('nav details'))document.querySelectorAll('nav details').forEach(item=>item.open=false);
 for(const menu of topMenus)if(menu.open&&!menu.contains(event.target))menu.open=false;
});
document.addEventListener('keydown',event=>{
 if(document.querySelector('dialog[open]') || event.isComposing || event.defaultPrevented) return;
 if(event.altKey){
  if(event.ctrlKey&&!event.metaKey&&!event.shiftKey&&event.code==='KeyS'&&!event.getModifierState?.('AltGraph')){
   event.preventDefault();if(!event.repeat)command('preferences');
  }
  return;
 }
 // Shift без Ctrl применяется вне ввода: заглавные буквы и выделение остаются нативными.
 if(event.shiftKey && !event.ctrlKey && !event.metaKey && !event.target.closest?.('textarea,input,select,[contenteditable]')) {
  if(['ArrowLeft','ArrowRight'].includes(event.key)) {
   event.preventDefault();
   const neighbor = tabs[tabs.indexOf(active) + (event.key === 'ArrowLeft' ? -1 : 1)];
   if(neighbor) command('activate', neighbor.id);
   return;
  }
 }
 if(!commandKey(event)) return;
 if(event.target.closest?.('input,select,textarea,[contenteditable]')&&!event.target.closest?.('#editor,.se-document,#mindmap'))return;
 // Физические клавиши сохраняют привычные сочетания и при русской раскладке.
 const key = event.code?.startsWith('Key') ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
 if(key === 't' && event.shiftKey) { event.preventDefault(); if(!event.repeat) command('new'); return; }
 const name = (event.shiftKey?{s:'saveAs',f:'workspaceFind',r:'workspaceReplace'}:{n:'new',o:'open',s:'save',w:'closeTab',f:'find',r:'replace',h:'replace'})[key];
 if(name) { event.preventDefault(); if(!event.repeat) command(name); return; }
 if(event.key === 'Tab') {
  event.preventDefault();
  if(!tabs.length)return;
  const index=tabs.indexOf(active);
  command('activate',tabs[(index+(event.shiftKey?-1:1)+tabs.length)%tabs.length].id); return;
 }
 if(event.target.closest?.('input,select,[contenteditable]')&&!event.target.closest?.('.se-document')) return;
 if(key==='z'||key==='y'&&!event.shiftKey) {event.preventDefault();command(key==='y'||event.shiftKey?'redo':'undo');return;}
 if(mode === 'preview' || isMindmap()) return;
 if(['Equal','Minus','Digit0','NumpadAdd','NumpadSubtract','Numpad0'].includes(event.code) || ['+','=','-','0'].includes(key)) {
  event.preventDefault();
  setZoom(['Digit0','Numpad0'].includes(event.code)||key==='0'?100:zoom+(['Minus','NumpadSubtract'].includes(event.code)||key==='-'?-10:10)); return;
 }
 const component={b:'bold',i:'italic',k:'link'}[key];
 if(component && !event.shiftKey) { event.preventDefault(); applyComponent(component); return; }

});
// Вкладка в памяти, в том числе из другого пространства, может содержать
// несохранённые правки или уже отсутствовать на диске.
async function openLinkedFile(filename){
 const existing=allTabs().find(tab=>tab.path===filename);
 if(existing)addDocument(existing);
 else if(belongs(currentRoot,filename)&&api()?.WorkspaceOpenFile){
  const rel=filename.slice(currentRoot.replace(/[\\/]$/,'').length+1).replaceAll('\\','/');
  addDocument(await api().WorkspaceOpenFile(rel,false));
 }else{
  if(!api()?.OpenPath)throw Error(t('Локальные файлы доступны в настольном приложении Stroka.'));
  addDocument(await api().OpenPath(filename));
 }
 await remember();
}
async function followMarkdownLink(event){
 const link=event.target.closest('a');
 if(!link)return;
 // WebView не должен уходить со страницы редактора даже при ошибке
 // чтения или при щелчке по ссылке из другого типа предпросмотра.
 event.preventDefault();
 const href=link.getAttribute('href');
 if(busy||!href||active?.format!=='md'||event.button>1)return;
 if(isManual()&&href.startsWith('#help-')){
  const id=href.slice(6);
  if(Object.hasOwn(manuals,id)){await command(id);return;}
 }
 busy=true;editor.readOnly=true;
 try{
  const target=markdownLink(href,path,currentRoot);
  if(target.url){
   if(window.runtime?.BrowserOpenURL)window.runtime.BrowserOpenURL(target.url);
   else window.open(target.url,'_blank','noopener,noreferrer');
   return;
  }
  if(target.path&&target.path!==path)await openLinkedFile(target.path);
  if(target.fragment&&active.format==='md'){
   if(mode==='edit')setMode('split');
   const heading=markdownHeading(preview,target.fragment);
   if(!heading)throw Error(t('Заголовок не найден — ')+target.fragment);
   heading.scrollIntoView?.({block:'start'});syncMinimap();scheduleView();
  }
 }catch(error){logError(t('Навигация'),error);status.textContent=t('Не удалось перейти по ссылке. ')+tError(error);}
 finally{busy=false;editor.readOnly=isReadOnly();}
}
preview.addEventListener('click',followMarkdownLink);
preview.addEventListener('auxclick',followMarkdownLink);
// Одни и те же кнопки задают состояние видимого меню WebView и системного
// меню. При смене вкладки и быстром переключении передаём последний снимок.
function bindMenu(){
 const nav=document.querySelector('#main-menu');
 const items=new Map([...nav.querySelectorAll('[data-command]')].map(button=>[button.dataset.command,button]));
 let last='',pending=Promise.resolve();
 function sync(force=false){
  const checks=[...items].filter(([,button])=>button.getAttribute('aria-pressed')==='true').map(([name])=>name);
  const key=checks.join(',');
  if(!force&&last===key)return;
  last=key;
  pending=pending.then(()=>{if(last===key)return api().SetMenuChecks(checks);}).catch(()=>{if(last===key)last='';});
 }
 if(!api()?.SetMenuChecks){window.runtime?.EventsOn('command',command);return;}
 new MutationObserver(()=>sync()).observe(nav,{subtree:true,attributes:true,attributeFilter:['aria-pressed']});
 window.runtime?.EventsOn('command',async(name,tabId)=>{
  const item=items.get(name),before=item?.getAttribute('aria-pressed');
  try{return await command(name,tabId);}
  finally{
   // Нативный флажок меняется до вызова команды. Возвращаем его, если
   // действие было недоступно или повторно выбран тот же интервал.
   if(before!=null&&before===item.getAttribute('aria-pressed'))sync(true);
  }
 });
 sync();
}
// Подтверждение относится к дополненному имени файла. Единственный положительный
// ответ даёт явное нажатие «Заменить» именно в этом окне.
window.runtime?.EventsOn('confirm-overwrite',(id,title,filename)=>{
 const dialog=document.createElement('dialog'),heading=document.createElement('h2'),description=document.createElement('p');
 heading.textContent=title;description.textContent=t('Файл уже существует — ')+filename;
 const cancel=document.createElement('button'),replace=document.createElement('button');
 cancel.textContent=t('Отмена');replace.textContent=t('Заменить');replace.className='danger';
 const done=confirmed=>{
  clearTimeout(timer);dialog.close();dialog.remove();window.runtime.EventsEmit(id,confirmed);
 };
 const timer=setTimeout(()=>done(false),300000);
 cancel.onclick=()=>done(false);replace.onclick=()=>done(true);
 dialog.oncancel=event=>{event.preventDefault();done(false);};
 dialog.append(heading,description,cancel,replace);document.body.append(dialog);dialog.showModal();cancel.focus();
});
setupHints();
agents=setupAgents({api,clients,draggedFiles:()=>spaceController?.draggedFiles(),readPreference,writePreference,workspace:()=>currentRoot,directory:()=>currentRoot||(active?parentPath(path):''),file:()=>!active||active.virtual?'':path,focusDocument,
 async openFile(filename){
  if(busy)return;
  if(filename===path){focusDocument();return;}
  busy=true;editor.readOnly=true;
  try{await openLinkedFile(filename);}
  finally{busy=false;editor.readOnly=isReadOnly();}
 }
});
const sheets=setupSheets({api,terminal,readPreference,writePreference,notice:text=>{status.textContent=text;}});
window.addEventListener('beforeunload',event=>{ if(!api() && allTabs().some(tab => tab.text !== tab.saved)) { event.preventDefault(); event.returnValue=''; } });
editor.value = `# ${t('Добро пожаловать в')} Stroka

` + appDescription + `

## ${t('Начните писать')}

- ${t('Откройте файл через меню «Файл»')}
- ${t('Выберите один из трёх режимов справа вверху')}
- ${t('Сохраните документ с помощью')} Ctrl+S

> ${t('Слева — исходный текст, справа — результат')}.

\`\`\`go
fmt.Println("${t('Привет')}, Stroka!")
\`\`\`
`;
addDocument({path:'', text:editor.value}); setMode('split');
setNavigationVisible(navigationVisible);
setCalendarVisible(calendarVisible);
setDiagnosticsEnabled(diagnosticsEnabled);
setMinimapVisible(readPreference('stroka.minimap-visible') !== 'false');
function checkDestination(destination,ignored=[],open=allTabs()){
 if(open.some(t=>!ignored.includes(t)&&(t.path===destination||belongs(destination,t.path))))throw Error(t('Путь назначения уже открыт в другой вкладке.'));
}
// До успеха операции оставляем вкладки и исходники без изменений.
// При удалении вкладка теряет путь, следующая запись потребует нового места.
function prepareFileChange(filename,destination){
 const finish=prepareFileChanges([{filename,destination}]);
 return ()=>finish(1);
}
// Снимок вкладок берём до обращения к диску. При частичном сбое пути
// меняются только у выполненной части запроса, сеанс пишем один раз.
function prepareFileChanges(changes){
 flush();
 const open=allTabs();
 const updates=[];
 changes.forEach(({filename,destination},index)=>{
  const affected=open.filter(t=>t.path===filename||belongs(filename,t.path));
  if(destination)checkDestination(destination,affected,open);
  for(const tab of affected)updates.push({tab,index,next:destination&&destination+tab.path.slice(filename.length)});
 });
 let completed=0;
 return async done=>{
  const previousFormat=active.format;
  let changed=false,detached=false;
  for(const {tab,index,next} of updates){
   if(index<completed||index>=done)continue;
   changed=true;
   if(!next){tab.path='';tab.saved=!tab.text&&tab.saved!==''?null:'';detached=true;continue;}
   const oldFormat=formatFor({path:tab.path});
   tab.path=next;
   const newFormat=formatFor({path:tab.path});
   // Переименование исходника меняет его подсветку. Смену специализированного
   // представления карты или изображения выполняем только при открытии файла.
   if(newFormat!==oldFormat&&['text','md','puml'].includes(tab.format)&&['text','md','puml'].includes(newFormat)){
    tab.format=newFormat;
    if(newFormat==='text')tab.mode='edit';
   }
  }
  completed=done;
  if(!changed)return;
  if(detached){
   groupPins(tabs,views);
   for(const space of otherSpaces.values())groupPins(space.tabs,space.views);
  }
  path=active.path;saved=active.saved;update();
  if(previousFormat!==active.format)setMode(active.mode);
  await rememberAll();
 };
}
async function openWorkspaceFile(filename,rel,asText,treeRoot){
 const bridge=api();
 let doc;
 if(treeRoot&&bridge.WorkspaceTreeFile)doc=await bridge.WorkspaceTreeFile(treeRoot,rel,false);
 else if(bridge.WorkspaceOpenFile)doc=await bridge.WorkspaceOpenFile(rel,asText);
 else doc=asText?await bridge.OpenText(filename):await bridge.OpenPath(filename);
 if(doc){addDocument(doc,asText);await remember();}
 return !!doc;
}
codeNavigation=setupCodeNavigation({
 api,pane,root:()=>currentRoot,active:()=>active,tabs:allTabs,views:()=>views,
 editActions:()=>menus.edit.filter(([,id])=>['undo','redo','cut','copy','paste','selectAll'].includes(id))
  .map(([label,id])=>[label,()=>command(id)]),
 blocked:()=>busy||starting||editorComposing||gitPanel.visible(),
 notify:text=>{status.textContent=text;},
 position(){
  if(!textEditor.active)return {start:editor.selectionStart,end:editor.selectionEnd,top:editor.scrollTop,left:editor.scrollLeft};
  const position={};textEditor.capture(position);return position;
 },
 show(doc,symbol,position){
  const switched=doc!==active;
  if(switched)addDocument(doc);
  if(symbol){
   selectMatch(symbol.start,symbol.name);
   focusSource();
  }else{
   clearMatch();
   if(textEditor.active)textEditor.restoreSelection(position);
   else{
    focusSource();editor.setSelectionRange(position.start,position.end);
    editor.scrollTop=position.top;editor.scrollLeft=position.left;
    syncHighlight();syncMinimap();
   }
  }
  scheduleView();
  if(switched)void remember();
 },
});
const workspaceSearch=setupWorkspaceSearch({
 api,root:()=>spaceController.root(),tabs:allTabs,
 async open(rel,phrase){
  if(busy)return;
  busy=true;
  try{
   const filename=joinWorkspace(spaceController.root(),rel);
   const source=/\.(svg|png|jpe?g|gif|webp|bmp|ico)$/i.test(rel);
   if(!await openWorkspaceFile(filename,rel,source))return false;
   if(isMindmap()||isReadOnly())return true;
   const index=sourceText().indexOf(phrase);
   if(index<0){status.textContent=t('Совпадение больше не найдено.');return true;}
   if(mode==='preview')setMode('edit');
   selectMatch(index,phrase);
   scheduleView();return true;
  }catch(error){status.textContent=t('Не удалось открыть файл: ')+tError(error);}
  finally{busy=false;editor.readOnly=isReadOnly();}
 },
 updated(){
  // Изменённые вкладки уже содержат новую запись истории. До update()
  // синхронизируем активную, иначе flush() вернёт в неё старый текст.
  if(!textEditor.active&&!isReadOnly()&&!isMindmap()&&editor.value!==active.text){
   const {start,end}=active.history.entries[active.history.index];
   editor.value=active.text;editor.setSelectionRange(start,end);
  }
  update();void spaceController.refreshGit();void gitPanel.refresh();
 }
});
// Файловые команды пространства используют общую блокировку и историю вкладок.
spaceController=setupWorkspace({panel:space,api,switchWorkspace,
 rollbackFile:gitPanel.rollbackFile,branch:gitPanel.accept,notify:gitPanel.notify,read:readDisk,
 async workspaceGit(root,action,targets){
  // Проверяем все открытые правила до записи в первый репозиторий.
  const rules=new Map();
  if(action==='ignore')for(const {root} of targets)rules.set(joinWorkspace(root,'.gitignore'),root);
  const affected=rules.size?allTabs().filter(tab=>rules.has(tab.path)):[];
  if(affected.some(tab=>tab.text!==tab.saved))throw Error(t('Сначала сохраните правки в .gitignore.'));
  const result=await writeWorkspaceGit(api(),root,action,targets);
  const updated=affected.filter(tab=>result.changed.has(rules.get(tab.path)));
  if(updated.length)await reloadGitTabs(updated);
  if(!spaceController.projects)await gitPanel.refresh();
  return result;
 },
 gitChanged:()=>tabBar.querySelectorAll('[role=tab]').forEach(paintTabStatus),
 hasLooseTabs:()=>!!otherSpaces.get('')?.tabs.some(tab=>tab.path||tab.text||tab.virtual),
 dirtyPaths:()=>allTabs().filter(tab=>tab.path&&!tab.virtual&&tab.text!==tab.saved).map(tab=>tab.path),
 run:async task=>{if(autoWriting)await autoWriting.catch(()=>{});if(busy)return;busy=true;editor.readOnly=true;try{await task();}catch(error){logError(t('Пространство'),error);status.textContent=t('Ошибка пространства: ')+tError(error);}finally{busy=false;editor.readOnly=isReadOnly();}},
 message:text=>{status.textContent=text;},changed:()=>renderTabs(false),
 open:openWorkspaceFile,
 checkDestination,moved:prepareFileChange,deleted:prepareFileChange,prepareFileChanges,
 transfer:async({state,parent,move,choose,apply})=>{
  if(isManual()||isEmpty())throw Error(t('Сначала откройте файл.'));
  if(belongs(state.root,path))throw Error(t('Файл уже находится в пространстве.'));
  if((!path||sourceText()!==saved)&&!await save())return;
  const source=path;let name=source.split(/[\\/]/).pop();
  for(;;){const destination=joinWorkspace(state.root,[parent,name].filter(Boolean).join('/'));
   if(allTabs().some(tab=>tab!==active&&tab.path.replaceAll('\\','/')===destination.replaceAll('\\','/'))){name=await choose(t('Файл открыт в другой вкладке. Другое имя или отмена'),name);if(!name)return;continue;}
   try{apply(await api().WorkspaceImport(source,parent,name,move));void spaceController.refreshGit(source,destination);if(move){path=destination;update();await rememberAll();}break;}
   catch(error){if(!String(error).includes('CONFLICT:'))throw error;name=await choose(t('Имя занято. Другое имя или отмена'),name);if(!name)return;}
  }
 }
});
setupFileDrop(spaceController,agents);
setWorkspaceMapVisible(workspaceMapVisible);
bindMenu();
window.addEventListener('beforeunload',()=>spaceController.stop());
// Восстановление завершается до файловых команд: поздний ответ не заменит текст пользователя.
async function restoreStartup(){
 const bridge=api();
 busy=true;editor.readOnly=true;starting=true;
 try{
  if(!bridge.RestoreWorkspaceSession){
   if(bridge.RestoreSession)restoreDocuments(await bridge.RestoreSession());
   else if(bridge.Restore){const doc=await bridge.Restore();if(doc)restoreDocuments({documents:[doc]});}
  }
  try{await spaceController.restore();}
  catch(error){status.textContent=t('Не удалось открыть последнее пространство: ')+tError(error);}
  if(!currentRoot&&bridge.RestoreWorkspaceSession)restoreDocuments(await bridge.RestoreWorkspaceSession('',true));
 }catch(error){status.textContent=t('Не удалось восстановить вкладки: ')+tError(error);}
 finally{
  starting=false;spaceController.start();busy=false;editor.readOnly=isReadOnly();
  terminal.restore();
 }
}
const splash=document.getElementById('startup-splash');
const startTour=()=>showStartupTour({readPreference,writePreference});
if(splash){
 splash.addEventListener('finished',startTour,{once:true});
 splash.dispatchEvent(new CustomEvent('ready',{detail:t('Включить звук')}));
}else startTour();
if(api()?.RestoreWorkspaceSession||api()?.RestoreSession||api()?.Restore||api()?.WorkspaceLast)void restoreStartup();
else terminal.restore();

function renderImage() {
 const tab=active,revision=renderRevision;
 if(!/^data:image\/(?:png|jpeg|gif|webp|bmp|x-icon|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(tab.imageURL)) {preview.textContent=t('Не удалось прочитать изображение.');return;}
 const image=document.createElement('img');image.className='plantuml-diagram image-document';image.alt=path.split(/[\\/]/).pop()||t('Изображение');image.draggable=false;
 image.onload=()=>{if(active!==tab || revision!==renderRevision)return;previewReady=true;restorePreview();status.textContent=t('{0} × {1} px · Только просмотр',image.naturalWidth,image.naturalHeight);syncMinimap(true);};
 image.onerror=()=>{if(active!==tab || revision!==renderRevision)return;logError(t('Просмотр'),t('Не удалось декодировать изображение'));preview.textContent=t('Не удалось декодировать изображение.');status.textContent=t('Ошибка: не удалось декодировать изображение.');syncMinimap(true);};
 image.src=tab.imageURL;preview.replaceChildren(image);preview.classList.add('diagram-preview');
}

// Последовательный рендеринг объединяет изменения при быстром вводе.
// Устаревший ответ не меняет другую вкладку; после него берём свежий исходник.
async function renderDiagram() {
 if(renderRunning || !isPuml() || !editor.value.trim()) return;
 const revision=renderRevision, text=editor.value, options=diagramSettings.get();
 renderRunning=true;
 try {
  const bridge=api();let result;
  if(bridge?.RenderPlantUMLWithOptions)result=await bridge.RenderPlantUMLWithOptions(text,options);
  else if(bridge?.RenderPlantUML){
   if(JSON.stringify(options)!==JSON.stringify(diagramDefaults))throw new Error(t('Обновите десктопное приложение для параметров рендеринга.'));
   result=await bridge.RenderPlantUML(text);
  }else throw new Error(t('Предпросмотр PlantUML доступен в десктопном приложении.'));
  if(revision!==renderRevision || !isPuml()) return;
  if(!/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(result)) throw new Error(t('Некорректный ответ PlantUML'));
  const image=document.createElement('img');image.src=result;image.alt=t('Диаграмма PlantUML');
  image.className='plantuml-diagram';image.draggable=false;
  image.onload=()=>{
   if(revision!==renderRevision||!isPuml())return;
   previewReady=true;restorePreview();syncMinimap(true);
  };
  preview.replaceChildren(image);preview.classList.add('diagram-preview');syncMinimap(true);
 } catch(error) { if(revision===renderRevision){logError(t('Просмотр'),error);preview.textContent=tError(error);} }
 finally {renderRunning=false;if(revision!==renderRevision && isPuml())renderTimer=setTimeout(renderDiagram,350);}
}
document.querySelectorAll('[data-puml]').forEach(button=>{
 button.onmousedown=event=>event.preventDefault();
 button.onclick=()=>{
  if(!isPuml() || mode==='preview')return;
  const edit=pumlEdit(editor.value,editor.selectionStart,editor.selectionEnd,button.dataset.puml);
  if(edit)applyEdit(edit);
  button.closest('details').open=false;
 };
});

setupDiagramExport({pane:preview,enabled:()=>isPuml()&&mode!=='edit',api,
 context:()=>({path,root:spaceController?.root()||''}),message:text=>{status.textContent=text;},
 saved:async()=>{await spaceController?.refresh();},
});

// При запуске WebView может быть уже развёрнутого окна. Ограничения
// текущей раскладки не должны менять выбранную пользователем ширину.
const navigationSplitter=document.querySelector('#navigation-splitter');
const navigationWidthKey='stroka.navigation-width';
let preferredNavigationWidth=Number(readPreference(navigationWidthKey));
let navigationWidth=0, navigationDrag=null;
function renderNavigationWidth(value=preferredNavigationWidth) {
 const max=Math.floor(ui.width/3),min=Math.min(window.innerWidth<=800?170:220,max);
 navigationWidth=Math.max(min,Math.min(max,Number.isFinite(value)&&value>0?value:min));
 document.querySelector('.work-area').style.setProperty('--navigation-width',navigationWidth+'px');
 navigationSplitter.setAttribute('aria-valuemin',String(Math.round(min)));
 navigationSplitter.setAttribute('aria-valuemax',String(Math.round(max)));
 navigationSplitter.setAttribute('aria-valuenow',String(Math.round(navigationWidth)));
}
function changeNavigationWidth(value) {
 const previous=navigationWidth;
 renderNavigationWidth(value);
 if(navigationWidth===previous)return;
 preferredNavigationWidth=navigationWidth;
 if(navigationDrag)navigationDrag.changed=true;
 else writePreference(navigationWidthKey,String(preferredNavigationWidth));
}
function finishNavigationResize(event) {
 if(!navigationDrag || (event.type!=='blur'&&event.pointerId!==navigationDrag.id))return;
 const {id,changed}=navigationDrag;
 navigationDrag=null;
 if(navigationSplitter.hasPointerCapture?.(id))navigationSplitter.releasePointerCapture(id);
 if(changed)writePreference(navigationWidthKey,String(preferredNavigationWidth));
}
navigationSplitter.onpointerdown=event=>{
 if(event.button!==0||navigationDrag)return;
 event.preventDefault();navigationSplitter.focus();
 navigationSplitter.setPointerCapture(event.pointerId);
 navigationDrag={id:event.pointerId,changed:false};
};
navigationSplitter.onpointermove=event=>{
 if(navigationDrag&&event.pointerId===navigationDrag.id)changeNavigationWidth(ui.px(event.clientX)-ui.rect(document.querySelector('#panel-shortcuts')).right);
};
for(const type of ['pointerup','pointercancel','lostpointercapture'])navigationSplitter.addEventListener(type,finishNavigationResize);
window.addEventListener('blur',finishNavigationResize);
window.addEventListener('resize',()=>renderNavigationWidth());
navigationSplitter.onkeydown=event=>{
 const value={ArrowLeft:navigationWidth-10,ArrowRight:navigationWidth+10,Home:0,End:ui.width}[event.key];
 if(value===undefined)return;event.preventDefault();changeNavigationWidth(value);
};
renderNavigationWidth();
