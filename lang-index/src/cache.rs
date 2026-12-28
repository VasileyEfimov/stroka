mod names;

use crate::{
    Result, atomic,
    model::{FileSymbols, Language, MAX_SYMBOLS, safe_path},
    workspace::{Stamp, excluded, open_regular, source},
};
use cap_fs_ext::{DirExt, MetadataExt};
use cap_std::fs::{Dir, File, OpenOptions};
use names::Names;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, BufWriter, Read, Seek, SeekFrom, Write};

// Версия 3 добавляет лямбды Java и абстрактные объявления Python.
// Обновление формата не должно заставлять разбирать все остальные языки.
fn version(language: Language) -> u8 {
    if matches!(language, Language::Java | Language::Python) {
        3
    } else {
        2
    }
}
const MAX_ROW: u64 = 32 * 1024 * 1024;

// Имя берём только из реестра языков. Старый общий снимок и чужие файлы
// в каталоге не участвуют ни в чтении, ни в очистке.
fn filename(language: Language) -> String {
    format!("symbols-{}.jsonl", language.key())
}

fn child(dir: &Dir, name: &str, create: bool) -> io::Result<Dir> {
    match dir.open_dir_nofollow(name) {
        Ok(sub) => return Ok(sub),
        Err(e) if create && e.kind() == io::ErrorKind::NotFound => (),
        Err(e) => return Err(e),
    }
    let created = match dir.create_dir(name) {
        Ok(()) => true,
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => false,
        Err(e) => return Err(e),
    };
    // Каждый переход делаем от открытого дескриптора. В частности, ссылка
    // .stroka/index не должна перенаправить запись даже внутрь пространства.
    let sub = dir.open_dir_nofollow(name)?;
    if created && name == "index" {
        sub.open_with(
            ".gitignore",
            OpenOptions::new().write(true).create_new(true),
        )?
        .write_all(b"*\n")?;
    }
    Ok(sub)
}

pub(crate) fn cache_dir(root: &Dir, create: bool) -> io::Result<Dir> {
    child(&child(root, ".stroka", create)?, "index", create)
}

// На каждый файл пишутся две строки JSON. Первая содержит только метаданные
// и длину второй (включая перевод строки). При повторном запуске пропускаем
// объявления по длине. В оперативной памяти остаются пути и короткие записи.
#[derive(Serialize, Deserialize)]
struct Header {
    version: u8,
    path: String,
    stamp: Stamp,
    count: usize,
    bytes: usize,
    skipped: bool,
    // У старых записей нет фильтра. Их по-прежнему можно проверить
    // по исходнику, не принуждая к полной переиндексации пространства.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    names: Option<Names>,
}

pub(crate) struct Snapshot {
    language: Language,
    reader: BufReader<File>,
    position: u64,
    length: u64,
    buffer: Vec<u8>,
}

impl Snapshot {
    pub(crate) fn open(dir: &Dir, language: Language) -> io::Result<Option<Self>> {
        let file = match open_regular(dir, &filename(language)) {
            Ok(file) => file,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        let length = file.metadata()?.len();
        Ok(Some(Self {
            language,
            reader: BufReader::new(file),
            position: 0,
            length,
            buffer: Vec::new(),
        }))
    }

    fn header(&mut self) -> Result<Option<Header>> {
        self.buffer.clear();
        let size = (&mut self.reader)
            .take(32 * 1024)
            .read_until(b'\n', &mut self.buffer)?;
        if size == 0 && self.position == self.length {
            return Ok(None);
        }
        let header: Header =
            serde_json::from_slice(&self.buffer).map_err(|_| "повреждён заголовок индекса")?;
        self.position += size as u64;
        if header.version != version(self.language)
            || self.buffer.last() != Some(&b'\n')
            || header.count > MAX_SYMBOLS
            || header.bytes == 0
            || header.bytes as u64 > MAX_ROW
            || self.position + header.bytes as u64 > self.length
            || Language::from_path(&header.path) != Some(self.language)
            || !safe_path(&header.path)
            || header
                .path
                .rsplit_once('/')
                .is_some_and(|(path, _)| path.split('/').any(excluded))
        {
            return Err("некорректная запись индекса".into());
        }
        Ok(Some(header))
    }

    fn skip(&mut self, len: usize) -> io::Result<()> {
        self.reader.seek_relative(len as i64)?;
        self.position += len as u64;
        Ok(())
    }

    fn read(&mut self, len: usize) -> io::Result<&[u8]> {
        self.buffer.resize(len, 0);
        self.reader.read_exact(&mut self.buffer)?;
        self.position += len as u64;
        Ok(&self.buffer)
    }

    pub(crate) fn directory(&mut self) -> Result<HashMap<String, Previous>> {
        let mut old = HashMap::new();
        let mut pos = 0;
        while let Some(header) = self.header()? {
            self.skip(header.bytes)?;
            let previous = Previous {
                pos,
                len: (self.position - pos) as usize,
                stamp: header.stamp,
                count: header.count,
                skipped: header.skipped,
            };
            if old.insert(header.path, previous).is_some() {
                return Err("повтор пути в индексе".into());
            }
            pos = self.position;
        }
        Ok(old)
    }

    pub(crate) fn copy(&mut self, item: &Previous, out: &mut impl Write) -> io::Result<()> {
        if self.position != item.pos {
            self.reader.seek(SeekFrom::Start(item.pos))?;
            self.position = item.pos;
        }
        out.write_all(self.read(item.len)?)
    }

    // Удаляем снимок после исчезновения последнего исходника языка. Если
    // за время сверки другой процесс уже опубликовал новый, оставляем его.
    pub(crate) fn remove(self, dir: &Dir) -> io::Result<()> {
        let name = filename(self.language);
        let current = match open_regular(dir, &name) {
            Ok(file) => file.metadata()?,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(e),
        };
        let original = self.reader.get_ref().metadata()?;
        if (original.dev(), original.ino()) == (current.dev(), current.ino()) {
            drop(self);
            dir.remove_file(name)?;
        }
        Ok(())
    }
}

pub(crate) struct Previous {
    pos: u64,
    len: usize,
    pub(crate) stamp: Stamp,
    pub(crate) count: usize,
    pub(crate) skipped: bool,
}

pub(crate) fn visit(
    root: &Dir,
    language: Option<Language>,
    include: impl Fn(&str) -> bool,
    accept_row: impl Fn(&str) -> bool,
    mut visitor: impl FnMut(String, FileSymbols) -> bool,
) -> Result<()> {
    snapshots(root, language, |snapshot| {
        while let Some(header) = snapshot.header()? {
            if header.count == 0 || !include(&header.path) {
                snapshot.skip(header.bytes)?;
                continue;
            }
            let row = std::str::from_utf8(snapshot.read(header.bytes)?)?;
            if !accept_row(row) {
                continue;
            }
            let symbols: FileSymbols =
                serde_json::from_str(row).map_err(|_| "повреждён индекс, обновите его")?;
            if symbols.entries.len() != header.count {
                return Err("повреждён список символов".into());
            }
            if !visitor(header.path, symbols) {
                return Ok(false);
            }
        }
        Ok(true)
    })
}

// Файл из одних вызовов может не содержать объявлений. Перечень путей
// берём из снимка даже при count == 0. Сверяем метаданные и не открываем
// подменённые ссылки тем же способом, что при построении индекса.
pub(crate) fn sources(
    root: &Dir,
    language: Language,
    name: &str,
    include: impl Fn(&str) -> bool,
    mut visitor: impl FnMut(&str, &str) -> Result<bool>,
) -> Result<()> {
    snapshots(root, Some(language), |snapshot| {
        while let Some(header) = snapshot.header()? {
            snapshot.skip(header.bytes)?;
            if !header.skipped
                && include(&header.path)
                && header.names.is_none_or(|names| names.may_contain(name))
                && let Ok(text) = source(root, &header.path, header.stamp)
                && text.contains(name)
                && !visitor(&header.path, &text)?
            {
                return Ok(false);
            }
        }
        Ok(true)
    })
}

fn snapshots(
    root: &Dir,
    language: Option<Language>,
    mut visit: impl FnMut(&mut Snapshot) -> Result<bool>,
) -> Result<()> {
    let dir = match cache_dir(root, false) {
        Ok(d) => d,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e.into()),
    };
    for &candidate in Language::ALL {
        if language.is_some_and(|source| !source.related(candidate)) {
            continue;
        }
        let Some(mut snapshot) = Snapshot::open(&dir, candidate)? else {
            continue;
        };
        if !visit(&mut snapshot)? {
            break;
        }
    }
    Ok(())
}

pub(crate) fn replace(
    dir: &Dir,
    language: Language,
    f: impl FnOnce(&mut BufWriter<File>) -> Result<()>,
) -> Result<()> {
    atomic::replace(dir, &filename(language), f)
}

pub(crate) fn write_record(
    writer: &mut impl Write,
    buf: &mut Vec<u8>,
    path: String,
    stamp: Stamp,
    parsed: Option<(FileSymbols, String)>,
) -> Result<Option<usize>> {
    buf.clear();
    let mut count = 0;
    let mut names = None;
    if let Some((symbols, text)) = parsed {
        count = symbols.entries.len();
        serde_json::to_writer(&mut *buf, &symbols)?;
        if buf.len() as u64 >= MAX_ROW {
            buf.clear();
        } else {
            names = Some(Names::from_source(&text));
        }
    }
    let skipped = buf.is_empty();
    if skipped {
        count = 0;
        buf.extend_from_slice(b"null");
    }
    buf.push(b'\n');
    serde_json::to_writer(
        &mut *writer,
        &Header {
            version: version(Language::from_path(&path).ok_or("неизвестный язык снимка")?),
            path,
            stamp,
            count,
            bytes: buf.len(),
            skipped,
            names,
        },
    )?;
    writer.write_all(b"\n")?;
    writer.write_all(buf)?;
    Ok((!skipped).then_some(count))
}
