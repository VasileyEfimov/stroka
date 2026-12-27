import de from './de.js';
import en from './en.js';
import es from './es.js';
import fr from './fr.js';
import it from './it.js';
import ja from './ja.js';
import ko from './ko.js';
import pt from './pt.js';
import zh from './zh.js';

const translations = {de, en, es, fr, it, ja, ko, pt, zh};

// Идентификаторы после #help- совпадают с командами открытия вкладок справки.
// Для каждой главы перевод содержит пару [заголовок, текст].
const books = {
 'user-manual.md': {
  id: 'manual',
  chapters: ['user', 'install', 'files', 'settings', 'logs', 'views', 'map', 'markdown', 'search', 'uml', 'panels',
   'diagnostics', 'workspace', 'gitLink', 'appearance', 'about', 'petyaLink', 'clients', 'terminal', 'sheets'],
 },
 'git-manual.md': {
  id: 'gitManual',
  chapters: ['git', 'refs', 'fetch', 'history', 'clone', 'merge', 'abort', 'rollback', 'pull', 'commit', 'push',
   'tree', 'lines', 'blame', 'gitSafe'],
 },
 'agent-manual.md': {
  id: 'agentManual',
  chapters: ['agent', 'first', 'voice', 'login', 'dock', 'chats', 'messages', 'options', 'activity', 'changes',
   'links', 'permissions', 'trouble'],
 },
 'agent-architecture.md': {
  id: 'agentArchitecture',
  chapters: ['arch', 'route', 'process', 'disk', 'buttons', 'children', 'storage'],
 },
 'database/manual.md': {
  id: 'databaseManual',
  chapters: ['db', 'console', 'objects', 'grid', 'limits', 'sql', 'redis', 'scylla', 'mongo'],
  client: true,
 },
 'kafka/manual.md': {id: 'kafkaManual', chapters: ['kafka', 'kafkaAuth', 'read'], client: true},
 'kubernetes/manual.md': {id: 'kubernetesManual', chapters: ['kube', 'api', 'pods'], client: true},
};
const connections = 'clients/connections.md';
const shared = ['common', 'transfer', 'resume', 'share'];
const subheadings = new Set(['grid', 'limits', 'sql', 'redis', 'scylla', 'mongo', 'transfer', 'resume', 'share']);

// Технические примеры одинаковы на всех языках, в том числе имена протоколов и команд.
const examples = {
 uml: '```puml\n@startuml\nA -> B: ping\nB --> A: pong\n@enduml\n```',
 route: '```mermaid\nflowchart LR\n  Stroka -->|Wails| Go <-->|stdio| CLI <--> API\n```',
 process: '- Codex → `codex app-server` → `turn/start`\n- Qwen Code → `qwen --acp` → `session/prompt`\n- OpenCode / DeepSeek → `opencode acp` → `session/prompt`',
 sql: '```sql\nSELECT 42\n```',
 redis: '```\nPING\n```',
 scylla: '```sql\nSELECT release_version FROM system.local\n```',
 mongo: '```json\n{"find":"books","filter":{},"limit":20}\n```',
};

function chapter(dictionary, key) {
 const [title, body] = dictionary[key];
 return [`${subheadings.has(key) ? '###' : '##'} ${title}`, body, examples[key]].filter(Boolean).join('\n\n');
}

function related(dictionary, current) {
 // У трёх клиентов общий конец инструкции без ссылки на открытую вкладку.
 const links = Object.values(books).filter(book => current ? book.id !== current : !book.client)
  .map(({id, chapters}) => `[${dictionary[chapters[0]][0]}](#help-${id})`);
 return `**${dictionary.labels[1]}**\n\n${links.join(' · ')}`;
}

export function localizedManual(language, id, original) {
 const lang = String(language).trim().toLowerCase().split(/[-_]/)[0];
 if (lang === 'ru') return original;
 const dictionary = Object.hasOwn(translations, lang) ? translations[lang] : en;

 // main.js добавляет общий раздел к каждой справке клиента. Оглавление учитывает
 // его заголовки, но сам раздел и нижние ссылки выводятся один раз при склейке.
 if (id === connections) return [...shared.map(key => chapter(dictionary, key)), related(dictionary)].join('\n\n')+'\n';
 if (!Object.hasOwn(books, id)) return original;
 const book = books[id];
 const [intro, ...sections] = book.chapters;
 const [title, body] = dictionary[intro];
 const contents = book.client ? [...sections, ...shared] : sections;
 // Индекс 0 принадлежит заголовку самой вкладки. Остальные номера назначает панель оглавления.
 const links = contents.map((key, index) => `[${dictionary[key][0]}](#manual-section-${index+1})`);
 const parts = ['# '+title, body, '**'+dictionary.labels[0]+'**', links.join(' · '), ...sections.map(key => chapter(dictionary, key))];
 if (!book.client) parts.push(related(dictionary, book.id));
 return parts.join('\n\n')+'\n';
}
