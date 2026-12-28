use serde::{Deserialize, Serialize};

// Два бита на слово в фильтре Блума. Совпадение не доказывает наличие
// вызова, но отсутствие бита позволяет не открывать исходник. Строки
// и комментарии отсекает Tree-sitter уже на этапе разбора кандидата.
#[derive(Default, Serialize, Deserialize)]
pub(super) struct Names([u64; 8]);

fn word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn bits(word: &[u8]) -> [usize; 2] {
    let hash = word.iter().fold(2166136261_u32, |h, &b| {
        (h ^ u32::from(b)).wrapping_mul(16777619)
    });
    [(hash & 511) as usize, (hash >> 23) as usize]
}

impl Names {
    pub(super) fn from_source(text: &str) -> Self {
        let mut names = Self::default();
        for token in text
            .as_bytes()
            .split(|b| !word(*b))
            .filter(|s| !s.is_empty())
        {
            for bit in bits(token) {
                names.0[bit / 64] |= 1 << (bit % 64);
            }
        }
        names
    }

    pub(super) fn may_contain(&self, name: &str) -> bool {
        !name.bytes().all(word)
            || bits(name.as_bytes())
                .into_iter()
                .all(|bit| self.0[bit / 64] & (1 << (bit % 64)) != 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skips_only_unrelated_sources() {
        let filter = Names::from_source("client.load_data2(π); save();");
        for name in ["load_data2", "save", "π", "найти", "$foo", "test!"] {
            assert!(filter.may_contain(name));
        }
        assert!(!filter.may_contain("delete"));
    }
}
