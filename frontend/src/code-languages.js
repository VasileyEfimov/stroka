// Подсветка знает больше форматов, чем анализатор. Для переходов и
// черновиков используем те же расширения и группы поиска, что и в Rust.
// Маркер только отсеивает лишние запросы стрелок. Объявления ищет парсер.
const contract=/\b(?:interface|abstract)\b/;
const languages=[
 ['Java','java',/\binterface\b/],['Go','go',/\binterface\b/],
 ['JavaScript (JSX)','js mjs cjs jsx',null,'web'],
 ['TypeScript (TSX)','ts mts cts tsx',contract,'web'],
 ['Python','py pyi pyw'],['Rust','rs',/\btrait\b/],
 ['C','c',null,'c'],['C++','cpp cc cxx h hpp hh hxx',/\bvirtual\b/,'c'],
 ['C#','cs',contract],['Kotlin','kt kts',contract],
 ['PHP','php',/\b(?:interface|abstract)\b/i],['Ruby','rb'],
 ['HTML','html htm',null,'style'],['CSS','css',null,'style'],
 ['SQL','sql'],['Bash','sh bash'],['Lua','lua'],
 ['Swift','swift',/\bprotocol\b/],['Dart','dart',contract],
];
export const analysisLanguages=languages.map(([label])=>label).join(', ');
const extensions=new Map();
for(const [label,suffixes,marker,group=label] of languages){
 const info={marker,group};
 for(const ext of suffixes.split(' '))extensions.set(ext,info);
}
export function analysisLanguage(path){
 const dot=path.lastIndexOf('.');
 return dot<0?undefined:extensions.get(path.slice(dot+1).toLowerCase());
}
