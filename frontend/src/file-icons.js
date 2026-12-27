// SVG строится только из констант. Имя файла выбирает значок через Map.
const kinds=new Map(),symbols=new Map();
function add(kind,extensions,svg){
 for(const ext of extensions.split(' '))kinds.set(ext,kind);
 symbols.set(kind,svg);
}
const stroke=(d,color,width=1.8)=>'<path d="'+d+'" stroke="'+color+'" stroke-width="'+width+'" stroke-linecap="round" stroke-linejoin="round" fill="none"/>';
const fill=(d,color)=>'<path d="'+d+'" fill="'+color+'"/>';
const tile=color=>'<rect x="1" y="1" width="18" height="18" rx="4" fill="'+color+'"/>';
const letters=(label,color='#fff')=>'<text x="10" y="13.8" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-weight="bold" font-size="'+(label.length>2?7:10)+'" fill="'+color+'">'+label+'</text>';
const sheet=color=>fill('M4 1h9l4 4v14H4Z',color)+fill('M12 1v5h5Z','#ffffff99');
add('java','java',stroke('M11 1C13 4 5 4 9 8M14 4Q10 6 12 8','#ff7244',1.7)+
 fill('M3 9h12q0 7-6 7T3 9','#45a7e9')+stroke('M14 10c6-2 5 4-1 4M2 17q7 2 14 0','#45a7e9',1.6));
add('go','go','<text x="10" y="15.5" text-anchor="middle" textLength="20" lengthAdjust="spacingAndGlyphs" font-family="DejaVu Sans,sans-serif" font-weight="bold" font-size="15" fill="#00b9d1">GO</text>');
add('xml','xml xsd xsl xslt xaml wsdl plist pom csproj props targets rss atom',stroke('m6 5-5 5 5 5m8-10 5 5-5 5','#fa8b39',2.4)+stroke('M12 3 8 17','#fdbc59'));
add('json','json jsonc json5 jsonl ndjson geojson webmanifest',stroke('M7 2C2 2 8 10 2 10c6 0 0 8 5 8M13 2c5 0-1 8 5 8-6 0 0 8-5 8','#e5ad26',2.3)+stroke('M10 8v.1m0 4v.1','#ed8645',2.2));
add('yaml','yaml yml',stroke('M4 4v11h10M4 8h10','#b18afa')+fill('M1 1h6v5H1Zm10 5h7v4h-7Zm0 7h7v4h-7Z','#cf86e9'));
add('sh','sh bash zsh ksh dash fish bashrc zshrc profile cmd bat ps1 psd1 psm1',tile('#14705f')+stroke('m5 6 4 4-4 4m5 0h5','#a0f4ba',2));
add('sql','sql ddl dml pgsql psql db sqlite sqlite3',fill('M3 5v10a7 3 0 0 0 14 0V5','#337aba')+
 '<ellipse cx="10" cy="5" rx="7" ry="3" fill="#63c6fb"/>'+stroke('M3 8q7 6 14 0M3 12q7 6 14 0','#94e8ff',1.3));
add('python','py pyw pyx pyi ipynb',fill('M5 6V3Q5 1 10 1t5 2v4q0 3-3 3H7q-3 0-3 4H2Q0 14 1 9q0-2 2-2h7V6Z','#428fd0')+
 fill('M15 14v3q0 2-5 2t-5-2v-4q0-2 3-2h5q3 0 3-5h2q2 0 1 5 0 2-2 2h-7v1Z','#f3c341')+stroke('M8 3.6h.1m4 12.8h.1','#fff'));
add('git','git gitignore gitattributes gitmodules gitconfig diff patch',fill('M10 0 20 10 10 20 0 10Z','#e85b37')+stroke('M6 5l8 8m-5-5v7','#fff',1.6)+stroke('M9 8h.1m5 5h.1m-5 2h.1','#fff',3));
add('docker','dockerfile containerfile dockerignore',fill('M1 10h14l3-4 1 3-2 2c-2 9-15 9-16-1M2 7h3v2H2Zm4 0h3v2H6Zm4 0h3v2h-3ZM6 3h3v3H6Zm4 0h3v3h-3Z','#279def')+stroke('M5 13h.1','#fff'));
add('config','env properties cfg conf cnf toml ini config rc desktop service timer mount socket editorconfig nginx nginxconf htaccess lock',stroke('M2 4h16M2 10h16M2 16h16','#83a9bf')+stroke('M6 4h1m6 6h1m-9 6h1','#26c3a6',4.6));
add('drawio','drawio dio',tile('#f08705')+stroke('M10 7v2.5M5.5 13V9.5h9V13','#fff',1.45)+
 fill('M7 3h6v4.5H7ZM3 12h5v4.5H3Zm9 0h5v4.5h-5Z','#fff'));
add('word','doc docx docm dot dotx odt ott rtf pages',sheet('#56a7f5')+fill('M1 6h14v11H1Z','#2452b6')+stroke('M4 9l2 5 2-4 2 4 2-5','#fff',1.45));
add('excel','xls xlsx xlsm xlsb xlt xltx ods ots numbers csv tsv',sheet('#36b883')+stroke('M5 7h11m-11 4h11m-11 4h11m-4-8v10','#aeefd4',1)+fill('M1 6h11v11H1Z','#087846')+stroke('m4 9 5 5m0-5-5 5','#fff',1.65));
add('powerpoint','ppt pptx pptm pps ppsx odp otp key',sheet('#ff9050')+fill('M14 7a4 4 0 1 0 4 4h-4Z','#ffe3bd')+fill('M1 6h11v11H1Z','#ce4922')+stroke('M5 15V9h2a1.7 1.7 0 0 1 0 3.4H5','#fff',1.6));
add('pdf','pdf',sheet('#ea4657')+stroke('M5 15Q12 7 9 5T14 14Q13 10 5 15','#fff',1.35));
add('archive','zip 7z rar tgz tar gz bz2 xz zst jar war ear',tile('#aa6a38')+fill('M8 1h4v11H8Z','#ffe7a2')+stroke('M8 3h1m2 2h1M8 7h1m2 2h1M8 13h4v3H8Z','#ffbc39',1.6));
for(const [kind,suffixes,label,color,ink] of [
 ['js','js cjs mjs jsx','JS','#f5ce36','#302817'],['ts','ts cts mts tsx','TS','#307bc5'],
 ['html','html htm xhtml','5','#f26432'],['css','css scss sass less','#','#6953d1'],
 ['vue','vue','V','#189775'],['svelte','svelte','S','#e65826'],['rust','rs','R','#bc613c'],
 ['cpp','cc cpp cxx c++ hpp hh hxx h++ ipp tpp','C++','#327fc3'],['c','c h','C','#5a87aa'],
 ['csharp','cs csx','C#','#8659bf'],['kotlin','kt kts','Kt','#a04fdb'],['swift','swift','S','#e9714c'],
 ['php','php php8 php7 phtml','php','#706bc2'],['ruby','rb rake gemspec ru','Rb','#d24560'],
 ['lua','lua','L','#4252c2'],['dart','dart','D','#009ead'],['scala','scala sc','Sc','#ce3a42'],
 ['graphql','graphql gql','G','#e452a3'],['proto','proto','pb','#457acc'],['build','gradle mk mak make cmake','M','#568959'],
 ['code','groovy gvy clj cljs cljc edn fs fsx fsi vb m mm pas dpr asm s wat pl pm ex exs erl hrl hs ml mli r jl bsl os awk vim nix tf hcl tex','&lt;&gt;','#6386aa'],
])add(kind,suffixes,tile(color)+letters(label,ink));

export function fileIcon(name){
 const base=name.toLowerCase().split(/[\\/]/).pop();
 const kind=/^go\.(mod|work|sum)$/.test(base)?'go':/^\.env(\.|$)/.test(base)?'config':
  /^(dockerfile|containerfile)(\.|$)/.test(base)?'docker':/^(makefile|cmakelists\.txt|jenkinsfile)$/.test(base)?'build':
  base.includes('.')?kinds.get(base.split('.').pop()):undefined;
 if(kind)return {kind,svg:symbols.get(kind)};
}
