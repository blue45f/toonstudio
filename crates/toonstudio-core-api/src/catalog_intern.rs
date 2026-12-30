//! 카탈로그 스냅샷 빌드 시점 `Arc<str>` 문자열 인터닝 (`serde/rc` 기능 미사용, `Cargo.toml` 무변경).

use serde::{de, Deserialize, Deserializer, Serialize, Serializer};
use std::borrow::Borrow;
use std::collections::HashSet;
use std::fmt;
use std::hash::{Hash, Hasher};
use std::ops::Deref;
use std::sync::{Arc, OnceLock};

use crate::catalog_store::CatalogTitle;

/// `Arc<str>` 기반 불변 문자열 래퍼 — JSON 직렬화·비교·해시 계약이 `String`과 동일하다.
#[derive(Clone, Eq)]
pub struct InternedStr(Arc<str>);

impl InternedStr {
    pub fn new(value: &str) -> Self {
        Self(Arc::<str>::from(value))
    }

    pub fn empty() -> Self {
        static EMPTY: OnceLock<Arc<str>> = OnceLock::new();
        Self(Arc::clone(EMPTY.get_or_init(|| Arc::<str>::from(""))))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub fn ptr_eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
}

impl Default for InternedStr {
    fn default() -> Self {
        Self::empty()
    }
}

impl Deref for InternedStr {
    type Target = str;

    fn deref(&self) -> &str {
        &self.0
    }
}

impl AsRef<str> for InternedStr {
    fn as_ref(&self) -> &str {
        &self.0
    }
}

impl Borrow<str> for InternedStr {
    fn borrow(&self) -> &str {
        &self.0
    }
}

impl PartialEq for InternedStr {
    fn eq(&self, other: &Self) -> bool {
        self.ptr_eq(other) || self.0 == other.0
    }
}

impl PartialEq<str> for InternedStr {
    fn eq(&self, other: &str) -> bool {
        self.as_str() == other
    }
}

impl PartialEq<&str> for InternedStr {
    fn eq(&self, other: &&str) -> bool {
        self.as_str() == *other
    }
}

impl PartialEq<String> for InternedStr {
    fn eq(&self, other: &String) -> bool {
        self.as_str() == other.as_str()
    }
}

impl PartialEq<InternedStr> for str {
    fn eq(&self, other: &InternedStr) -> bool {
        self == other.as_str()
    }
}

impl PartialEq<InternedStr> for &str {
    fn eq(&self, other: &InternedStr) -> bool {
        *self == other.as_str()
    }
}

impl PartialEq<InternedStr> for String {
    fn eq(&self, other: &InternedStr) -> bool {
        self.as_str() == other.as_str()
    }
}

impl Hash for InternedStr {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.as_str().hash(state);
    }
}

impl Ord for InternedStr {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.as_str().cmp(other.as_str())
    }
}

impl PartialOrd for InternedStr {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

impl fmt::Debug for InternedStr {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Debug::fmt(self.as_str(), f)
    }
}

impl fmt::Display for InternedStr {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Display::fmt(self.as_str(), f)
    }
}

impl From<&str> for InternedStr {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}

impl From<String> for InternedStr {
    fn from(value: String) -> Self {
        Self(Arc::<str>::from(value))
    }
}

impl From<&String> for InternedStr {
    fn from(value: &String) -> Self {
        Self::new(value.as_str())
    }
}

impl Serialize for InternedStr {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

struct InternedStrVisitor;

impl de::Visitor<'_> for InternedStrVisitor {
    type Value = InternedStr;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("a string")
    }

    fn visit_str<E: de::Error>(self, value: &str) -> Result<Self::Value, E> {
        Ok(InternedStr::new(value))
    }

    fn visit_string<E: de::Error>(self, value: String) -> Result<Self::Value, E> {
        Ok(InternedStr::from(value))
    }
}

impl<'de> Deserialize<'de> for InternedStr {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_str(InternedStrVisitor)
    }
}

/// 스냅샷 생성 중에만 생존하는 임시 인터닝 풀 — `build_snapshot` 종료 시 즉시 드롭된다.
#[derive(Default)]
pub(crate) struct StringInterner {
    pool: HashSet<InternedStr>,
}

impl StringInterner {
    pub(crate) fn with_capacity(capacity: usize) -> Self {
        Self {
            pool: HashSet::with_capacity(capacity),
        }
    }

    pub(crate) fn intern_mut(&mut self, value: &mut InternedStr) {
        if value.is_empty() {
            *value = InternedStr::empty();
            return;
        }
        if let Some(existing) = self.pool.get(value.as_str()) {
            *value = existing.clone();
        } else {
            self.pool.insert(value.clone());
        }
    }

    pub(crate) fn intern_title(&mut self, t: &mut CatalogTitle) {
        if t.slug == t.id {
            t.slug = t.id.clone();
        }
        self.intern_mut(&mut t.work_type);
        self.intern_mut(&mut t.author);
        if let Some(artist) = t.artist.as_mut() {
            self.intern_mut(artist);
        }
        for genre in &mut t.genres {
            self.intern_mut(genre);
        }
        for tag in &mut t.tags {
            self.intern_mut(tag);
        }
        self.intern_mut(&mut t.status);
        self.intern_mut(&mut t.age_rating);
        for day in &mut t.update_days {
            self.intern_mut(day);
        }
        for av in &mut t.availability {
            self.intern_mut(&mut av.platform_id);
            self.intern_mut(&mut av.pricing);
        }
        if let Some(orig) = t.adapted_from.as_mut() {
            self.intern_mut(orig);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog_store::CatalogStore;
    use serde_json::json;

    #[test]
    fn interning_shares_arc_pointers_and_preserves_exact_json_bytes() {
        let raw_pair = json!([
            {
                "id": "same-1",
                "slug": "same-1",
                "type": "webtoon",
                "title": "첫 작품",
                "author": "작가공유",
                "artist": "작가공유",
                "genres": ["로맨스", "판타지"],
                "tags": ["회귀", "사이다"],
                "synopsis": "소개1",
                "status": "ongoing",
                "ageRating": "all",
                "releaseYear": 2025,
                "updateDays": ["월", "수"],
                "availability": [{ "platformId": "naver", "pricing": "wait-free", "isOriginal": true }]
            },
            {
                "id": "same-2",
                "slug": "alt-slug-2",
                "type": "webtoon",
                "title": "둘째 작품",
                "author": "작가공유",
                "genres": ["로맨스"],
                "tags": ["회귀"],
                "synopsis": "소개2",
                "status": "ongoing",
                "ageRating": "all",
                "releaseYear": 2024,
                "updateDays": ["월"],
                "availability": [{ "platformId": "naver", "pricing": "wait-free" }],
                "adaptedFrom": "same-1"
            }
        ]);
        let parsed: Vec<CatalogTitle> = serde_json::from_value(raw_pair).unwrap();
        let before_bytes: Vec<Vec<u8>> = parsed
            .iter()
            .map(|t| serde_json::to_vec(t).unwrap())
            .collect();
        let store = CatalogStore::new();
        store.seed_for_test(parsed);
        store.snapshot_read(None, |snap| {
            let t0 = &snap.titles[0];
            let t1 = &snap.titles[1];
            assert!(t0.id.ptr_eq(&t0.slug));
            assert!(!t1.id.ptr_eq(&t1.slug));
            assert!(t0.work_type.ptr_eq(&t1.work_type));
            assert!(t0.author.ptr_eq(&t1.author));
            assert!(t0.artist.as_ref().unwrap().ptr_eq(&t0.author));
            assert!(t0.genres[0].ptr_eq(&t1.genres[0]));
            assert!(t0.tags[0].ptr_eq(&t1.tags[0]));
            assert!(t0.status.ptr_eq(&t1.status));
            assert!(t0.age_rating.ptr_eq(&t1.age_rating));
            assert!(t0.update_days[0].ptr_eq(&t1.update_days[0]));
            assert!(t0.availability[0].platform_id.ptr_eq(&t1.availability[0].platform_id));
            assert!(t0.availability[0].pricing.ptr_eq(&t1.availability[0].pricing));

            let (id_key, _) = snap.by_id.get_key_value("same-1").unwrap();
            assert!(id_key.ptr_eq(&t0.id));
            let (author_key, _) = snap.by_author.get_key_value("작가공유").unwrap();
            assert!(author_key.ptr_eq(&t0.author));
            let (genre_key, _) = snap.by_genre.get_key_value("로맨스").unwrap();
            assert!(genre_key.ptr_eq(&t0.genres[0]));
            let (tag_key, _) = snap.by_tag.get_key_value("회귀").unwrap();
            assert!(tag_key.ptr_eq(&t0.tags[0]));
            let (plat_key, _) = snap.by_platform.get_key_value("naver").unwrap();
            assert!(plat_key.ptr_eq(&t0.availability[0].platform_id));
            let (wt_key, _) = snap.by_work_type.get_key_value("webtoon").unwrap();
            assert!(wt_key.ptr_eq(&t0.work_type));
            let (st_key, _) = snap.by_status.get_key_value("ongoing").unwrap();
            assert!(st_key.ptr_eq(&t0.status));
            let (age_key, _) = snap.by_age.get_key_value("all").unwrap();
            assert!(age_key.ptr_eq(&t0.age_rating));

            assert_eq!(serde_json::to_vec(t0).unwrap(), before_bytes[0]);
            assert_eq!(serde_json::to_vec(t1).unwrap(), before_bytes[1]);
            assert_eq!(snap.by_genre["로맨스"].as_ref(), &[0, 1]);
            assert_eq!(snap.adaptations_by_original["same-1"].as_ref(), &[1]);
        });
    }

    #[test]
    #[ignore = "real 60,234-title catalog profiling report"]
    fn profile_real_catalog_interning() {
        use std::collections::HashSet;
        let store = CatalogStore::new();
        store.snapshot_read(None, |snap| {
            let mut genre_ptrs = HashSet::new();
            let mut tag_ptrs = HashSet::new();
            let mut author_ptrs = HashSet::new();
            let mut plat_ptrs = HashSet::new();
            let mut pricing_ptrs = HashSet::new();
            let (mut genre_refs, mut tag_refs, mut author_refs, mut plat_refs) = (0usize, 0, 0, 0);
            let mut id_eq_slug_shared = 0usize;
            for t in &snap.titles {
                if t.id.ptr_eq(&t.slug) {
                    id_eq_slug_shared += 1;
                }
                if !t.author.is_empty() {
                    author_refs += 1;
                    author_ptrs.insert(Arc::as_ptr(&t.author.0));
                }
                for g in &t.genres {
                    genre_refs += 1;
                    genre_ptrs.insert(Arc::as_ptr(&g.0));
                }
                for tag in &t.tags {
                    tag_refs += 1;
                    tag_ptrs.insert(Arc::as_ptr(&tag.0));
                }
                for av in &t.availability {
                    plat_refs += 1;
                    plat_ptrs.insert(Arc::as_ptr(&av.platform_id.0));
                    pricing_ptrs.insert(Arc::as_ptr(&av.pricing.0));
                }
            }
            println!(
                "titles={} sizeof(CatalogTitle)={} sizeof(InternedStr)={} id==slug_shared={}",
                snap.titles.len(),
                std::mem::size_of::<CatalogTitle>(),
                std::mem::size_of::<InternedStr>(),
                id_eq_slug_shared
            );
            println!(
                "genres={}/{} tags={}/{} authors={}/{} platforms={}/{} pricings_unique={}",
                genre_ptrs.len(), genre_refs,
                tag_ptrs.len(), tag_refs,
                author_ptrs.len(), author_refs,
                plat_ptrs.len(), plat_refs,
                pricing_ptrs.len()
            );
            println!(
                "index_keys: by_id={} by_author={} by_genre={} by_tag={} by_platform={} by_work_type={} by_status={} by_age={}",
                snap.by_id.len(), snap.by_author.len(), snap.by_genre.len(),
                snap.by_tag.len(), snap.by_platform.len(), snap.by_work_type.len(),
                snap.by_status.len(), snap.by_age.len()
            );
        });
    }
}
