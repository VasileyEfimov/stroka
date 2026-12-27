// Словари и правила языков, для которых в редакторе нет дерева Lezer.
// Более длинные разделители идут первыми. Каждый образец обязан поглотить
// хотя бы один символ. Парсер не исполняет выражения и директивы файлов.
export const profiles = new Map()
function add(name, rules, keyword, options = {}) {
  const {insensitive, word, ...extra} = options
  profiles.set(name, {rules, insensitive, word, words: {keyword, ...extra}})
}

const hash = [/#.*/, 'comment'], slash = [/\/\/.*/, 'comment'], dash = [/--.*/, 'comment']
const block = [/\/\*/, 'comment', '*/'], paren = [/\(\*/, 'comment', '*)']
const double = [/"(?:\\.|[^"\\])*"?/, 'string'], single = [/'(?:\\.|[^'\\])*'?/, 'string']
const triple = [/"""/, 'string', '"""'], backtick = [/`[^`]*`?/, 'string']
const quotes = [double, single], cStyle = [slash, block, ...quotes]
const annotation = [/@[\w.]+/, 'meta'], variable = [/\$(?:\{[^}]*\}?|[\w:]+|[?#@*!-])/, 'variableName2']
const interpolated = [double[0], 'interpolated']
const types = [/\p{Lu}[\p{L}\d_]*/u, 'typeName']
const key = [/[\p{L}_][\p{L}\d_]*(?=\s*=)/u, 'propertyName']
const hyphen = /[\p{L}_][\p{L}\p{M}\d_-]*/u
const bool = 'true false', literals = bool + ' null'
const control = 'if else for while do return break continue switch case default try catch finally throw'
const object = `class interface extends implements abstract new this super public private protected static final
    import package`
const jvm = control + ' ' + object + ' def in as instanceof assert throws enum synchronized void native transient volatile'
const jvmRules = [triple, annotation, ...cStyle, types]

add('kotlin', jvmRules,
  control + ` class interface object this super init constructor fun val var when is in as typealias by
    package import public internal private protected open abstract data enum sealed override
    operator inline reified suspend companion lateinit const out get set where actual expect`,
  {atom: literals})
add('scala', jvmRules,
  jvm + ` case match object implicit lazy trait type def val var with yield given then end using override
    sealed forSome export`, {atom: literals})
add('groovy', [[/'''/, 'string', "'''"], ...jvmRules], jvm + ' trait var boolean byte char short int long float double',
  {atom: literals})
add('gradle', [[/'''/, 'string', "'''"], ...jvmRules],
  jvm + ` task plugins plugin id version apply buildscript repositories dependencies implementation api
    testImplementation classpath group android allprojects subprojects sourceSets configurations
    project include`, {atom: literals})
add('dart', [[/'''/, 'string', "'''"], ...jvmRules],
  control + ' ' + object + ` void dynamic late const var mixin async await factory required enum as is on show library part
    extension get set yield in with typedef external`, {atom: literals})
add('swift', jvmRules,
  control + ` class import let var func struct protocol extension in as is guard defer where enum
    associatedtype typealias throws rethrows async await init deinit public private fileprivate
    internal open final override static mutating weak lazy self super`, {atom: bool + ' nil'})
add('csharp', [[/^\s*#.*/, 'meta'], triple, [/@"(?:[^"]|"")*"?/, 'string'], ...cStyle, types],
  control + ' ' + object + ` namespace using struct record partial internal sealed override virtual delegate event get set
    init value out in ref params by as is var const readonly void foreach yield async await lock
    nameof typeof sizeof base enum operator implicit explicit checked unchecked unsafe fixed where
    from select`, {atom: literals, typeName: `bool byte char decimal double float int long object sbyte short string uint ulong ushort dynamic`})
add('objectivec', [[/^\s*#.*/, 'meta'], [/@\w+/, 'keyword'], ...cStyle, types],
  control + ` typedef struct enum union extern static const void int char float double long unsigned signed
    short id self super`, {atom: 'nil YES NO NULL true false'})
add('vbnet', [[/'.*/, 'comment'], [/\brem\b.*/, 'comment'], double],
  `dim as new imports namespace class structure module sub function end if then else elseif for
    each in next do loop while select case return public private protected shared try catch finally
    throw byval byref property get set const implements interface inherits using async await and or
    not is`, {insensitive: true, atom: 'true false nothing', typeName: 'integer string boolean double object long byte decimal date'})
add('delphi', [slash, paren, [/\{\$/, 'meta', '}'], [/\{/, 'comment', '}'], single],
  `program unit interface implementation uses begin end var const type procedure function
    constructor destructor record class object private public published protected property inherited
    array of set file with if then else for to downto do while repeat until case try except finally
    raise and or xor not mod div in is as out`, {insensitive: true, atom: 'true false nil', typeName: 'integer boolean string char real double byte pointer'})
add('1c', [slash, [/^\s*[&#].*/, 'meta'], [/"(?:[^"]|"")*"?|\|.*/, 'string']],
  `если тогда иначе иначеесли конецесли пока для каждого из по цикл конеццикла прервать продолжить
    процедура конецпроцедуры функция конецфункции перем экспорт возврат новый попытка исключение
    конецпопытки вызватьисключение и или не знач выполнить перейти добавитьобработчик
    удалитьобработчик асинх ждать if then else elsif endif while for each in to do enddo break
    continue procedure endprocedure function endfunction var export return new try except endtry
    raise and or not val`, {insensitive: true, atom: 'истина ложь неопределено null true false undefined'})

const ml = `let in and rec type match with fun function if then else open module mutable of for to downto do
    done while begin end try exception new as when class private val inherit struct`
add('fsharp', [slash, paren, triple, ...quotes, types], ml + ' namespace yield return member abstract override use static interface inline async',
  {atom: literals})
add('ocaml', [paren, double, [/'(?:\\.|[^'])'/, 'string'], types], ml + ' assert external functor include method object sig virtual lazy raise',
  {atom: bool})
add('haskell', [dash, [/\{-/, 'comment', '-}'], ...quotes, types],
  `as case class data default deriving do else foreign hiding if import in infix infixl infixr
    instance let module newtype of qualified then type where forall family pattern`,
  {atom: 'True False Nothing Just'})
add('clojure', [[/;.*/, 'comment'], double, [/:[\w.\/?!-]+/, 'atom']], 'def defn defn- defmacro defonce defrecord defprotocol fn let loop recur if if-not when cond do for doseq ns require import in-ns try catch finally throw new set! quote var',
  {word: /[\p{L}_][\p{L}\d_?!-]*/u, atom: 'true false nil'})
add('elixir', [hash, triple, ...quotes, [/:\w+/, 'atom'], annotation, types],
  `def defp defmodule defprotocol defimpl defstruct defmacro do end else if unless cond case when
    with for in fn try rescue catch after raise receive use alias require import quote unquote and
    or not`, {atom: 'true false nil'})
add('erlang', [[/%.*/, 'comment'], [/-(?:module|export|import|define|include|record|spec|type)\b/, 'meta'], ...quotes, [/[A-Z_]\w*/, 'variableName2']],
  `after begin case try cond catch andalso orelse end fun if let of receive when bnot not div rem
    band and or xor`, {atom: bool})
add('ruby', [[/^=begin\b/, 'comment', '=end'], hash, ...quotes, backtick, [/@{1,2}\w+/, 'variableName2'], [/:\w+/, 'atom'], types],
  `def end class module if unless elsif else then case when while until for in do begin rescue
    ensure return yield next break redo retry self super alias and or not require include private
    public protected attr_reader attr_accessor`, {atom: 'true false nil'})
add('perl', [hash, ...quotes, backtick, [/[$@%]\w+/, 'variableName2']],
  `my our local sub use no package require return if else elsif unless for foreach while until do
    given when next last redo print say chomp split join map grep push pop die eval undef`)
add('lua', [[/--\[\[/, 'comment', ']]'], dash, [/\[\[/, 'string', ']]'], ...quotes],
  `local function end if then elseif else while do repeat until for in return break goto and or not`,
  {atom: 'true false nil'})
add('r', [hash, ...quotes, backtick, [/<<?-|->>?|%[^%]+%/, 'operator']], 'if else for in while repeat function next break return library require',
  {atom: 'TRUE FALSE T F NULL NA NaN Inf'})
add('julia', [[/#=/, 'comment', '=#'], hash, triple, ...quotes, backtick, annotation, types],
  `abstract baremodule begin break catch const continue do else elseif end export finally for
    function global if import in let local macro module mutable primitive quote return struct try
    type using where while`, {atom: 'true false nothing missing'})

add('x86asm', [[/[;#].*/, 'comment'], ...quotes, [/^[.\w]+(?=:)/, 'labelName'], [/%?(?:[re]?[abcd]x|[re]?(?:ip|bp|sp|di|si)|[abcd][hl]|r\d+[bwd]?|[xyz]mm\d+)\b/, 'variableName2'], [/\.\w+/, 'meta']],
  `mov movzx movsx movq movl push pop pushq popq lea leaq add addq sub subq mul imul div idiv inc
    dec cmp test xor or and not neg shl shr jmp je jne jz jnz jl jg jge jle call ret int syscall nop
    section global extern db dw dd dq bits`, {insensitive: true})
add('wasm', [[/;;.*/, 'comment'], [/\(;/, 'comment', ';)'], double, variable, [/(?:i32|i64|f32|f64|local|global|memory|table)\.\w+/, 'keyword']],
  `module func import export memory table global local param result type start elem data call
    call_indirect block loop if then else end br br_if return drop select unreachable`,
  {typeName: 'i32 i64 f32 f64 v128 funcref'})

// Командные языки, запросы и схемы.
add('bash', [hash, variable, interpolated, single, backtick, key],
  `if then else elif fi for in do done while until case esac select function time coproc break
    continue return exit export local readonly declare source set unset trap eval exec shift`,
  {variableName2: 'echo printf test read cd pwd alias type command wait true false'})
add('powershell', [[/<#/, 'comment', '#>'], hash, variable, interpolated, single, [/\b[a-z]+-[a-z][\w-]*/, 'variableName2'], [/-(?:eq|ne|gt|ge|lt|le|and|or|not|match|like|contains)\b/, 'operator']],
  `function filter param begin process end if else elseif switch while do for foreach in return
    break continue try catch finally throw trap class enum using workflow`,
  {insensitive: true})
add('dos', [[/^\s*(?:@?rem\b|::).*/, 'comment'], [/:[\w-]+/, 'labelName'], [/%[^%]+%|%\d|!\w+!/, 'variableName2'], double],
  `echo off on set setlocal endlocal call if else exist defined for in do goto exit pause shift not
    errorlevel copy del move mkdir dir cd start`, {insensitive: true})
add('awk', [hash, double, [/\/(?:\\.|[^/\\])+\/?/, 'string2'], [/\$\w+/, 'variableName2']],
  `BEGIN END function if else for in while do break continue next nextfile exit return delete print
    printf getline`, {variableName2: 'FS NF NR OFS ORS RS FILENAME FNR sub gsub match split substr length'})
add('vim', [[/^\s*".*/, 'comment'], single, double, [/[gbtwlsav]:\w+/, 'variableName2']],
  `let set setlocal call if elseif else endif for in endfor while endwhile func function endfunc
    endfunction return try catch finally endtry command autocmd augroup map nmap imap nnoremap
    source syntax highlight echo`, {insensitive: true})

const sql = `select distinct all from where and or not in like is between case when then else end exists as
    on join left right full outer inner cross natural using union intersect except group by order
    having limit offset asc desc with recursive over partition window rows range insert into values
    update set delete returning create replace alter drop truncate rename table view index schema
    database constraint primary key foreign references unique check default cascade if begin commit
    rollback transaction grant revoke to explain analyze procedure function trigger declare cursor
    for each row execute call cast count sum avg min max coalesce current_timestamp`
const sqlOptions = {insensitive: true, atom: literals, typeName: `integer int bigint smallint decimal numeric float real double char varchar text date time
    timestamp boolean serial json bytes blob`}
const sqlRules = [dash, block, [/'(?:''|[^'])*'?/, 'string'], [/"(?:""|[^"])*"?/, 'propertyName'], [/[:@$]\w+/, 'variableName2']]
add('sql', [hash, backtick, ...sqlRules], sql, sqlOptions)
add('pgsql', [[/\$\$/, 'string', '$$'], ...sqlRules],
  sql + ` ilike language plpgsql perform do conflict nothing lateral materialized extension vacuum
    returns raise loop elsif exception owner tablespace unlogged`, {...sqlOptions, typeName: sqlOptions.typeName + ' jsonb uuid bytea bigserial timestamptz'})
add('graphql', [hash, triple, double, variable, annotation, types],
  `query mutation subscription type interface union enum input scalar schema directive extend
    fragment on implements repeatable`, {atom: literals})
add('protobuf', cStyle,
  `syntax package import option message enum extend extensions reserved service rpc returns stream
    oneof map required optional repeated public weak to max`, {atom: bool, typeName: `double float int32 int64 uint32 uint64 sint32 sint64 fixed32 fixed64 sfixed32 sfixed64 bool
    string bytes`})
add('less', [[/@[\w-]+/, 'variableName2'], [/#(?:[a-fA-F0-9]{3,8})\b/, 'atom'], [/[.#][\w-]+/, 'className'], [/[a-zA-Z_][\w-]*(?=\s*:)/, 'propertyName'], ...cStyle], 'when not and or important',
  {word: hyphen})

// Файлы конфигурации и сборки.
const configKey = [/^\s*[\p{L}\d_.-]+(?=\s*[:=])/u, 'propertyName']
const section = [/^\s*\[[^\]]+\]\]?/, 'heading']
const ini = [section, configKey, key, hash, [/;.*/, 'comment'], ...quotes, variable]
add('ini', ini, 'export', {insensitive: true, atom: literals+' on off yes no'})
add('toml', [section, configKey, hash, triple, [/'''/, 'string', "'''"], ...quotes], '',
  {atom: bool})
add('properties', [[/^\s*[#!].*/, 'comment'], [/^(?:\\.|[^\s:=\\])+/, 'propertyName'], variable, ...quotes], '',
  {atom: bool})
add('jsonc', [[/"(?:\\.|[^"\\])*"(?=\s*:)/, 'propertyName'], slash, block, double,
  [/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, 'number'], [/\b(?:true|false)\b/, 'bool'],
  [/\bnull\b/, 'atom'], [/[{}\[\],:]/, 'punctuation'],
  // В незавершённом JSON посторонний текст не содержит операторов.
  [/[\p{L}\d_]+|./u, null]], '')
add('nginx', [hash, variable, ...quotes, [/(?:server|location|http|events|upstream|stream|map|if|types|limit_except|geo|mail)\b/, 'heading'], [/[a-zA-Z_][\w-]*/, 'propertyName']], '')
add('apache', [hash, [/<\/?[\w-]+/, 'heading'], [/^\s*[\w-]+/, 'propertyName'], [/%\{[^}]+\}/, 'variableName2'], ...quotes], '',
  {insensitive: true, atom: 'on off all denied granted'})
add('dockerfile', [hash, variable, ...quotes, key, [/--[\w-]+/, 'propertyName']],
  `from as run cmd label maintainer expose env add copy entrypoint volume user workdir arg onbuild
    stopsignal healthcheck shell`, {insensitive: true})
add('makefile', [hash, [/\$\([^)$]+\)|\$[@<^?*%]/, 'variableName2'], variable, [/^[\w./%$-]+(?=\s*:(?!=))/, 'heading'], [/\w+(?=\s*[:+?]?=)/, 'propertyName'], ...quotes], 'include ifeq ifneq ifdef ifndef else endif define endef export override private unexport')
add('cmake', [[/#\[\[/, 'comment', ']]'], hash, variable, double, [/\w+(?=\s*\()/, 'keyword']],
  `project set option include find_package add_executable add_library add_subdirectory
    target_link_libraries if else endif foreach endforeach function endfunction`,
  {insensitive: true, atom: 'on off yes no true false'})
add('gomod', [slash, double, backtick, [/v?\d+(?:\.\d+)+(?:-[\w.-]+)?/, 'number']], 'module go toolchain require replace exclude retract use tool godebug')
add('hcl', [hash, configKey, key, ...cStyle], 'terraform provider resource module variable output data locals backend dynamic for in if',
  {atom: literals})
add('nix', [hash, block, [/''/, 'string', "''"], double, variable, configKey, key], 'let in with inherit rec if then else assert import builtins or',
  {atom: literals})
add('ignore', [[/^#.*/, 'comment'], [/^!|[?*]+/, 'operator'], [/\\.|[^\\?!*]+/, 'string']], '')
add('diff', [[/^(?:diff |index |--- |\+\+\+ |@@|new file |deleted file ).*/, 'meta'], [/^\+.*/, 'inserted'], [/^-.*/, 'deleted'], [/.+/, null]], '')
add('latex', [[/\\(?:begin|end)\{[^}]+\}/, 'heading'], [/\\(?:[a-zA-Z@]+\*?|.)/, 'keyword'], [/%.*$/, 'comment'], [/\$\$/, 'string', '$$'], [/\$/, 'string', '$']], '')
