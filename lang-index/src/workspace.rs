use crate::{
    Result,
    model::{Language, MAX_FILE, normalize, safe_path},
};
use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt};
use cap_std::fs::{Dir, File, Metadata, OpenOptions};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{self, Read};
use std::path::{Component, Path};
use std::time::UNIX_EPOCH;

pub(crate) fn open(path: &Path) -> Result<Dir> {
    if !path.is_absolute() || path.components().any(|c| c == Component::ParentDir) {
        return Err("нужен действительный корень пространства без ссылок".into());
    }
    // Корень диска или сетевого ресурса открываем один раз. Все дальнейшие
    // переходы привязаны к дескриптору и не следуют за подменёнными ссылками.
    let mut parts = path.components();
    let mut base = std::path::PathBuf::new();
    for part in parts.by_ref() {
        base.push(part);
        if part == Component::RootDir {
            break;
        }
    }
    let mut dir = Dir::open_ambient_dir(base, cap_std::ambient_authority())?;
    for part in parts {
        if let Component::Normal(name) = part {
            dir = dir.open_dir_nofollow(name)?;
        }
    }
    Ok(dir)
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Stamp {
    size: u64,
    modified: u64,
    #[cfg(unix)]
    change: (u64, i64, i64),
}

impl Stamp {
    fn new(info: &Metadata) -> io::Result<Self> {
        #[cfg(unix)]
        use cap_fs_ext::OsMetadataExt;
        Ok(Self {
            size: info.len(),
            modified: info
                .modified()?
                .into_std()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos() as u64,
            #[cfg(unix)]
            change: (info.ino(), info.ctime(), info.ctime_nsec()),
        })
    }
}

pub(crate) fn excluded(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    name == "Корзина"
        || lower.starts_with("cmake-build-")
        || matches!(
            lower.as_str(),
            ".git"
                | ".stroka"
                | ".codex"
                | "node_modules"
                | "target"
                | "vendor"
                | "build"
                | "dist"
                | "out"
                | ".gradle"
                | ".idea"
                | ".vscode"
                | ".venv"
                | "venv"
                | "__pycache__"
                | ".tox"
                | ".nox"
                | ".pytest_cache"
                | ".mypy_cache"
                | ".ruff_cache"
                | ".cache"
                | ".next"
                | ".nuxt"
                | ".dart_tool"
                | ".build"
                | ".swiftpm"
                | "cmakefiles"
        )
}

pub(crate) type Files = BTreeMap<String, Stamp>;

fn collect(
    dir: &Dir,
    prefix: &str,
    depth: u32,
    files: &mut BTreeMap<Language, Files>,
    skipped: &mut usize,
) -> io::Result<()> {
    for entry in dir.entries()? {
        let Ok(entry) = entry else {
            *skipped += 1;
            continue;
        };
        let Ok(name) = entry.file_name().into_string() else {
            *skipped += 1;
            continue;
        };
        let Ok(kind) = entry.file_type() else {
            *skipped += 1;
            continue;
        };
        if kind.is_dir() && excluded(&name) {
            continue;
        }
        let rel = format!("{prefix}{name}");
        if !safe_path(&rel) {
            *skipped += 1;
            continue;
        }
        if kind.is_dir() {
            if depth >= 128
                || dir
                    .open_dir_nofollow(&name)
                    .and_then(|next| collect(&next, &format!("{rel}/"), depth + 1, files, skipped))
                    .is_err()
            {
                *skipped += 1;
            }
        } else if kind.is_file()
            && let Some(language) = Language::from_path(&rel)
        {
            let stamp = entry.metadata().and_then(|info| Stamp::new(&info));
            match stamp {
                Ok(stamp) if stamp.size <= MAX_FILE as u64 => {
                    files.entry(language).or_default().insert(rel, stamp);
                }
                _ => *skipped += 1,
            }
        }
    }
    Ok(())
}

pub(crate) fn open_regular(dir: &Dir, name: &str) -> io::Result<File> {
    if !dir.symlink_metadata(name)?.is_file() {
        return Err(io::Error::other("ожидался обычный файл"));
    }
    let mut options = OpenOptions::new();
    options.read(true).follow(FollowSymlinks::No);
    #[cfg(target_os = "linux")]
    {
        use cap_fs_ext::OpenOptionsExt;
        options.custom_flags(libc::O_NONBLOCK);
    }
    let file = dir.open_with(name, &options)?;
    if !file.metadata()?.is_file() {
        return Err(io::Error::other("ожидался обычный файл"));
    }
    Ok(file)
}

// При обходе запоминаем только относительный путь и метаданные. Если файл
// заменён между обходом и чтением, не привязываем результат к старому времени.
pub(crate) fn source(root: &Dir, path: &str, stamp: Stamp) -> io::Result<String> {
    let mut dir = root.try_clone()?;
    let mut parts = path.split('/');
    let name = parts
        .next_back()
        .ok_or_else(|| io::Error::other("пустой путь"))?;
    for part in parts {
        dir = dir.open_dir_nofollow(part)?;
    }
    let file = open_regular(&dir, name)?;
    let mut text = String::new();
    (&file)
        .take((MAX_FILE + 1) as u64)
        .read_to_string(&mut text)?;
    if text.contains('\0') {
        return Err(io::ErrorKind::InvalidData.into());
    }
    if text.len() as u64 != stamp.size || Stamp::new(&file.metadata()?)? != stamp {
        return Err(io::Error::other(
            "содержимое файла недоступно или изменилось",
        ));
    }
    Ok(normalize(text))
}

pub(crate) fn files(root: &Dir, skipped: &mut usize) -> io::Result<BTreeMap<Language, Files>> {
    let mut files = BTreeMap::new();
    collect(root, "", 0, &mut files, skipped)?;
    Ok(files)
}
