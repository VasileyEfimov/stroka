import {createParser} from '@stroka/editor/parser';

// Для имен вида «*.расширение» указываем грамматику, отображаемое название
// и список расширений. Родственные форматы могут использовать общую грамматику.
const extensions=new Map();
for(const [language,label,suffixes] of [
 ['go','Go','go'],['rust','Rust','rs'],['python','Python','py pyw pyi pyx'],
 ['javascript','JavaScript','js mjs cjs'],['jsx','JSX','jsx'],
 ['typescript','TypeScript','ts mts cts'],['tsx','TSX','tsx'],
 ['java','Java','java'],['kotlin','Kotlin','kt kts'],['scala','Scala','scala sc'],
 ['groovy','Groovy','groovy gvy'],['gradle','Gradle','gradle'],['clojure','Clojure','clj cljc cljs edn'],
 ['c','C','c h'],['cpp','C++','cc cpp cxx c++ hpp hh hxx h++ ipp tpp'],
 ['csharp','C#','cs csx'],['fsharp','F#','fs fsx fsi'],['vbnet','Visual Basic .NET','vb'],
 ['objectivec','Objective-C','m mm'],['swift','Swift','swift'],['dart','Dart','dart'],
 ['delphi','Pascal','pas dpr'],['x86asm','x86 Assembly','asm s'],['wasm','WebAssembly','wat'],
 ['php','PHP','php php8 php7 php5 php4 phps'],['php-template','PHP','phtml'],
 ['ruby','Ruby','rb ru rake gemspec podspec'],['perl','Perl','pl pm t'],['lua','Lua','lua'],
 ['elixir','Elixir','ex exs'],['erlang','Erlang','erl hrl'],['haskell','Haskell','hs'],
 ['ocaml','OCaml','ml mli'],['r','R','r'],['julia','Julia','jl'],['1c','1С','bsl os'],
 ['bash','Bash','sh bash zsh ksh dash'],['powershell','PowerShell','ps1 psm1 psd1'],
 ['dos','Batch','bat cmd'],['awk','AWK','awk'],['vim','Vim Script','vim'],
 ['sql','SQL','sql ddl dml'],['pgsql','PostgreSQL','pgsql psql'],
 ['html','HTML','html htm xhtml'],['xml','XML','xml svg xsd xsl xslt xaml plist rss atom wsdl csproj props targets'],
 ['html','Vue','vue'],['html','Svelte','svelte'],['css','CSS','css'],['less','Less','less'],['scss','SCSS','scss'],
 ['graphql','GraphQL','graphql gql'],['protobuf','Protocol Buffers','proto'],
 ['json','JSON','json stroka geojson webmanifest'],['jsonc','JSON','jsonl ndjson'],['jsonc','JSONC','jsonc'],
 ['javascript','JSON5','json5'],['yaml','YAML','yaml yml'],['toml','TOML','toml'],
 ['ini','INI','ini conf cfg config cnf rc desktop'],['ini','systemd','service socket timer target mount path'],
 ['ini','.env','env'],['properties','Properties','properties'],['nginx','Nginx','nginx nginxconf'],
 ['apache','Apache','htaccess apacheconf'],['dockerfile','Dockerfile','dockerfile containerfile'],
 ['makefile','Makefile','mk mak make'],['cmake','CMake','cmake'],['nix','Nix','nix'],
 ['hcl','HCL','tf tfvars hcl'],['ignore','Ignore','gitignore dockerignore npmignore eslintignore prettierignore'],
 ['diff','Diff','diff patch'],['latex','LaTeX','tex sty cls'],
]){
 const info={language,label};
 for(const suffix of suffixes.split(' '))extensions.set(suffix,info);
}
const names=new Map();
for(const [suffix,files] of [
 ['sh','.bashrc .bash_profile .bash_login .bash_logout .profile .zshrc .zprofile .zshenv .zlogin .kshrc .envrc'],
 ['vim','.vimrc'],['rb','rakefile gemfile podfile vagrantfile'],['groovy','jenkinsfile'],
 ['cmake','cmakelists.txt'],['ini','.gitconfig .gitmodules .editorconfig .npmrc .pypirc .flake8 .coveragerc'],
 ['properties','.yarnrc'],['yml','.yamllint .clang-format .clang-tidy .prettierrc .eslintrc'],
 ['jsonc','.babelrc .stylelintrc .swcrc .jshintrc .hintrc'],
 ['nginx','nginx.conf'],['htaccess','httpd.conf apache2.conf'],['xml','app.config web.config'],
]){
 for(const name of files.split(' '))names.set(name,extensions.get(suffix));
}

const interpreters=new Map([
 ['sh','sh'],['bash','sh'],['dash','sh'],['ksh','sh'],['zsh','sh'],['pwsh','ps1'],
 ['node','js'],['nodejs','js'],['bun','js'],['ts-node','ts'],['deno','ts'],
 ['ruby','rb'],['perl','pl'],['php','php'],['lua','lua'],['awk','awk'],['gawk','awk'],
 ['rscript','r'],['julia','jl'],['groovy','groovy'],['elixir','ex'],
]);
export function detect(path,text){
 const normalized=path.replaceAll('\\','/').toLowerCase();
 const name=normalized.slice(normalized.lastIndexOf('/')+1);
 if(names.has(name))return names.get(name);
 if(name==='go.mod'||name==='go.work')return {language:'gomod',label:name};
 if(/^(?:docker-)?compose(?:\.[\w.-]+)?\.ya?ml$/.test(name))return {language:'yaml',label:'Docker Compose'};
 const dot=name.lastIndexOf('.'),suffix=name.slice(dot+1);
 if(dot>=0&&['yaml','json','jsonc'].includes(extensions.get(suffix)?.language))return extensions.get(suffix);
 if(/^(?:dockerfile|containerfile)(?:\.|$)/.test(name))return extensions.get('dockerfile');
 if(/^(?:gnu|bsd)?makefile(?:\.|$)/.test(name))return extensions.get('mk');
 if(/^\.env(?:\.|$)/.test(name))return extensions.get('env');
 if(name.endsWith('.nginx.conf')||/(?:^|\/)nginx\/(?:.*\.conf|sites-(?:enabled|available)\/[^/]+)$/.test(normalized))return extensions.get('nginx');
 if(/(?:^|\/)\.git\/config$/.test(normalized))return extensions.get('ini');
 if(dot>=0&&extensions.has(suffix))return extensions.get(suffix);

 // Для скриптов без известного расширения достаточно явного интерпретатора.
 // Не запускаем подбор языка по содержимому всего документа на каждом нажатии.
 if(!text.startsWith('#!'))return;
 const [bin,...args]=text.slice(2,258).split(/[\r\n]/,1)[0].trim().split(/\s+/);
 let command=bin.split('/').pop();
 if(command==='env')command=args[args[0]==='-S'?1:0]?.split('/').pop();
 if(!command)return;
 if(/^python(?:\d+(?:\.\d+)?)?$/.test(command))return extensions.get('py');
 return extensions.get(interpreters.get(command.toLowerCase()));
}

export function codeLanguage(path='',text=''){
 return detect(path,text)?.label||'';
}

// Резервный вид без Worker. В штатном режиме токены получает виртуальный
// редактор напрямую. Здесь экранируем только исходник, имена классов
// формируются внутри пакета editor и не зависят от содержимого файла.
const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\r','&#13;');
export function highlightCode(text,path=''){
 const language=detect(path,text)?.language;
 if(!language||text.includes('\0'))return null;
 const large=['yaml','json','jsonc','java'].includes(language);
 if(!large){
  if(text.length>65536)return null;
  const lines=text.split(/\r\n?|\n/,4097);
  if(lines.length>4096||lines.some(line=>line.length>2048)||/\S{513}/.test(text))return null;
 }
 try{
  const source=text.slice(0,1024*1024);
  const spans=createParser()({language,source,from:0,to:source.length});
  if(!large&&spans.length>12000)return null;
  const html=[];
  let at=0;
  for(const [from,to,classes] of spans.slice(0,12000)){
   html.push(escape(text.slice(at,from)),'<span class="',classes,'">',escape(text.slice(from,to)),'</span>');
   at=to;
  }
  return html.join('')+escape(text.slice(at));
 }catch{
  // Ошибка разбора не должна блокировать ввод в резервном режиме.
  return null;
 }
}
