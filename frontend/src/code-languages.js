// Подсветка знает больше форматов, чем анализатор. Для переходов и
// черновиков используем те же расширения и группы поиска, что и в Rust.
// Маркер только отсеивает лишние запросы стрелок. Объявления ищет парсер.
const contract=/\b(?:interface|abstract|extends|implements)\b/;
const typedBase=/\b(?:interface|abstract|override)\b|:/;
const languages=[
 ['Java','java',/\b(?:interface|abstract|extends|implements|Override)\b|->/],
 ['Go','go',/\binterface\b|\bvar\s*(?:\(|_\b)/],
 ['JavaScript (JSX)','js mjs cjs jsx',/\bextends\b/,'web'],
 ['TypeScript (TSX)','ts mts cts tsx',contract,'web'],
 ['Python','py pyi pyw',/\b(?:class|abstractmethod)\b/],['Rust','rs',/\b(?:trait|impl)\b/],
 ['C','c',null,'c'],['C++','cpp cc cxx h hpp hh hxx',/\b(?:virtual|override)\b|[^:]:(?!:)/,'c'],
 ['C#','cs',typedBase],['Kotlin','kt kts',typedBase],
 ['PHP','php',/\b(?:interface|abstract|extends|implements)\b/i],['Ruby','rb',/\bclass\b[^#\r\n]*</],
 ['HTML','html htm',null,'style'],['CSS','css',null,'style'],
 ['SQL','sql'],['Bash','sh bash'],['Lua','lua'],
 ['Swift','swift',/\b(?:protocol|override)\b|:/],['Dart','dart',contract],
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
