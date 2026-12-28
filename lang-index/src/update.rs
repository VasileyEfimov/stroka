use crate::{
    Result,
    cache::{self, Snapshot},
    model::{Progress, Status},
    syntax::Analyzer,
    workspace,
};
use cap_std::fs::Dir;
use std::collections::HashMap;
use std::io;
use std::time::{Duration, Instant};

pub(crate) fn run(root: &Dir, mut notify: impl FnMut(Progress) -> Result<()>) -> Result<Status> {
    let mut status = Status::default();
    let files = workspace::files(root, &mut status.skipped)?;
    let dir = cache::cache_dir(root, true)?;
    let mut previous = Snapshot::open(&dir)?;
    let mut old = HashMap::new();
    if let Some(snapshot) = previous.as_mut() {
        match snapshot.directory() {
            Ok(records) => old = records,
            // Незавершённый или испорченный кеш восстанавливаем из файлов.
            Err(_) => previous = None,
        }
    }
    let mut removed = old.len();
    let mut changed = 0;
    for (path, stamp) in &files {
        let Some(item) = old.get(path) else {
            changed += 1;
            continue;
        };
        removed -= 1;
        if item.stamp != *stamp {
            changed += 1;
        } else if item.skipped {
            status.skipped += 1;
        } else {
            status.reused += 1;
            status.symbols += item.count;
        }
    }
    status.files = status.reused;
    let total = changed + removed;
    if total == 0 && previous.is_some() {
        return Ok(status);
    }
    if total > 0 {
        notify(Progress {
            processed: 0,
            total,
        })?;
    }

    cache::replace(&dir, |writer| {
        let mut buf = Vec::new();
        let mut analyzer = Analyzer::default();
        let mut last = Instant::now();
        let mut processed = removed;
        for (path, stamp) in files {
            if let Some(item) = old.get(&path).filter(|item| item.stamp == stamp) {
                previous
                    .as_mut()
                    .expect("таблица из предыдущего снимка")
                    .copy(item, writer)?;
                continue;
            }
            processed += 1;
            let source = workspace::source(root, &path, stamp);
            // Неудачное чтение может быть временным. Бинарные и слишком
            // сложные документы повторно смотрим после изменения метаданных.
            if source
                .as_ref()
                .is_err_and(|e| e.kind() != io::ErrorKind::InvalidData)
            {
                status.skipped += 1;
                continue;
            }
            let parsed = source
                .ok()
                .and_then(|text| analyzer.parse(&path, &text, None).ok());

            if let Some(count) =
                cache::write_record(writer, &mut buf, path, stamp, parsed.map(|p| p.0))?
            {
                status.symbols += count;
                status.parsed += 1;
                status.files += 1;
            } else {
                status.skipped += 1;
            }
            if last.elapsed() >= Duration::from_millis(125) {
                notify(Progress { processed, total })?;
                last = Instant::now();
            }
        }

        drop(previous);
        Ok(())
    })?;
    Ok(status)
}
