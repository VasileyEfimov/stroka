use crate::{
    Result,
    cache::{self, Previous, Snapshot},
    model::{Language, Progress, Status},
    syntax::Analyzer,
    workspace::{self, Files},
};
use cap_std::fs::Dir;
use std::collections::HashMap;
use std::io;
use std::time::{Duration, Instant};

// У неизменившихся языков сразу освобождаем пути и закрываем снимки.
// Для остальных держим только метаданные до публикации соответствующего файла.
struct Change {
    language: Language,
    files: Files,
    previous: Option<(Snapshot, HashMap<String, Previous>)>,
    changed: usize,
    removed: usize,
}

fn plan(
    dir: &Dir,
    language: Language,
    files: Files,
    status: &mut Status,
) -> Result<Option<Change>> {
    let mut changed = files.len();
    let mut removed = 0;
    let mut previous = None;
    if let Some(mut snapshot) = Snapshot::open(dir, language)?
        && let Ok(records) = snapshot.directory()
    {
        removed = records.len();
        for (path, stamp) in &files {
            let Some(item) = records.get(path) else {
                continue;
            };
            removed -= 1;
            if item.stamp == *stamp {
                changed -= 1;
                if item.skipped {
                    status.skipped += 1;
                } else {
                    status.reused += 1;
                    status.symbols += item.count;
                }
            }
        }
        previous = Some((snapshot, records));
    }
    // При испорченном заголовке заново разбираем только этот язык. Если
    // исходников нет, не удаляем файл, который не удалось опознать как наш.
    if changed + removed == 0 {
        return Ok(None);
    }
    Ok(Some(Change {
        language,
        files,
        previous,
        changed,
        removed,
    }))
}

impl Change {
    fn apply(
        mut self,
        root: &Dir,
        dir: &Dir,
        status: &mut Status,
        mut advance: impl FnMut(usize) -> Result<()>,
    ) -> Result<()> {
        if self.files.is_empty() {
            if let Some((snapshot, _)) = self.previous {
                snapshot.remove(dir)?;
            }
            return advance(self.removed);
        }
        cache::replace(dir, self.language, |writer| {
            let mut buf = Vec::new();
            let mut analyzer = Analyzer::default();
            for (path, stamp) in self.files {
                if let Some((snapshot, records)) = &mut self.previous
                    && let Some(item) = records.get(&path).filter(|item| item.stamp == stamp)
                {
                    snapshot.copy(item, writer)?;
                    continue;
                }
                // Временную ошибку чтения проверим снова при следующем обходе.
                // Бинарные и сложные документы ждут изменения метаданных.
                let parsed = match workspace::source(root, &path, stamp) {
                    Ok(text) => analyzer.parse(&path, &text, None).ok().map(|p| (p.0, text)),
                    Err(e) if e.kind() == io::ErrorKind::InvalidData => None,
                    Err(_) => {
                        status.skipped += 1;
                        advance(1)?;
                        continue;
                    }
                };
                if let Some(count) = cache::write_record(writer, &mut buf, path, stamp, parsed)? {
                    status.symbols += count;
                    status.parsed += 1;
                } else {
                    status.skipped += 1;
                }
                advance(1)?;
            }
            drop(self.previous);
            Ok(())
        })?;
        advance(self.removed)
    }
}

pub(crate) fn run(root: &Dir, mut notify: impl FnMut(Progress) -> Result<()>) -> Result<Status> {
    let mut status = Status::default();
    let mut files = workspace::files(root, &mut status.skipped)?;
    let dir = match cache::cache_dir(root, !files.is_empty()) {
        Ok(dir) => dir,
        Err(e) if files.is_empty() && e.kind() == io::ErrorKind::NotFound => return Ok(status),
        Err(e) => return Err(e.into()),
    };
    let mut changes = Vec::new();
    let mut total = 0;
    // Сверяем также языки, у которых могли удалить последний исходник.
    for &language in Language::ALL {
        let group = files.remove(&language).unwrap_or_default();
        if let Some(change) = plan(&dir, language, group, &mut status)? {
            total += change.changed + change.removed;
            changes.push(change);
        }
    }
    if total > 0 {
        let mut processed = 0;
        notify(Progress { processed, total })?;
        let mut last = Instant::now();
        for change in changes {
            change.apply(root, &dir, &mut status, |count| {
                processed += count;
                if count > 0 && last.elapsed() >= Duration::from_millis(125) {
                    notify(Progress { processed, total })?;
                    last = Instant::now();
                }
                Ok(())
            })?;
        }
    }
    status.files = status.reused + status.parsed;
    Ok(status)
}
