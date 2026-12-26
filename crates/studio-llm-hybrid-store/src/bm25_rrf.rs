//! 한국어(음절·바이그램)·영문 겸용 BM25 역색인 및 RRF(Reciprocal Rank Fusion) 하이브리드 융합 검색 커널.
//!
//! - PostgreSQL `pg_textsearch` / ParadeDB `pg_search`와 동일한 표준 Okapi BM25(`k1 = 1.2`, `b = 0.75`)
//!   점수 모델과 스케일 무관 RRF(`sum(1 / (k + rank))`, 기본 `k = 60`) 융합을 수행한다.
//! - 외부 형태소 분석기 의존성 없이도 한국어 조사 결합 고유명사(캐릭터명·세계관 용어·컷 번호)를
//!   놓치지 않도록 어절 토큰과 한글 문자 바이그램을 함께 색인한다.

use crate::vector_hnsw::VectorHit;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[inline]
fn is_hangul_syllable(ch: char) -> bool {
    ('\u{AC00}'..='\u{D7A3}').contains(&ch)
}

/// 한국어 어절 + 한글 바이그램 + 영숫자 소문자 정규화 토크나이저.
pub fn tokenize_ko_en(text: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();

    let flush_word = |word: &mut String, out: &mut Vec<String>| {
        if word.is_empty() {
            return;
        }
        let chars: Vec<char> = word.chars().collect();
        out.push(word.clone());
        // 한글 2음절 이상 어절은 조사 결합("강민우가", "강민우의")에도 어간이 매칭되도록 바이그램을 추가한다.
        let hangul_only: Vec<char> = chars
            .into_iter()
            .filter(|&c| is_hangul_syllable(c))
            .collect();
        if hangul_only.len() >= 2 {
            for win in hangul_only.windows(2) {
                let mut bg = String::with_capacity(6);
                bg.push(win[0]);
                bg.push(win[1]);
                if bg != *word {
                    out.push(bg);
                }
            }
        }
        word.clear();
    };

    for ch in text.chars() {
        if ch.is_alphanumeric() || is_hangul_syllable(ch) || ch == '_' || ch == '-' {
            for lower in ch.to_lowercase() {
                current.push(lower);
            }
        } else {
            flush_word(&mut current, &mut tokens);
        }
    }
    flush_word(&mut current, &mut tokens);
    tokens
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Bm25Config {
    pub k1: f32,
    pub b: f32,
}

impl Default for Bm25Config {
    fn default() -> Self {
        Self { k1: 1.2, b: 0.75 }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Bm25Hit {
    pub doc_id: u64,
    pub bm25_score: f32,
}

#[derive(Debug, Clone)]
pub struct Bm25LexicalIndex {
    config: Bm25Config,
    doc_lengths: HashMap<u64, u32>,
    total_tokens: u64,
    /// `term -> Vec<(doc_id, term_freq)>`
    postings: HashMap<String, Vec<(u64, u32)>>,
}

impl Bm25LexicalIndex {
    pub fn new(config: Bm25Config) -> Self {
        Self {
            config,
            doc_lengths: HashMap::new(),
            total_tokens: 0,
            postings: HashMap::new(),
        }
    }

    pub fn doc_count(&self) -> usize {
        self.doc_lengths.len()
    }

    /// 문서 색인 추가.
    pub fn insert(&mut self, doc_id: u64, text: &str) {
        let tokens = tokenize_ko_en(text);
        let len = tokens.len() as u32;
        if let Some(prev) = self.doc_lengths.insert(doc_id, len) {
            self.total_tokens = self.total_tokens.saturating_sub(u64::from(prev));
        }
        self.total_tokens += u64::from(len);

        let mut tf_map: HashMap<String, u32> = HashMap::new();
        for tok in tokens {
            *tf_map.entry(tok).or_insert(0) += 1;
        }
        for (term, tf) in tf_map {
            let list = self.postings.entry(term).or_default();
            if let Some(existing) = list.iter_mut().find(|(id, _)| *id == doc_id) {
                existing.1 = tf;
            } else {
                list.push((doc_id, tf));
            }
        }
    }

    /// BM25 Top-K 키워드 검색.
    pub fn search(&self, query: &str, top_k: usize) -> Vec<Bm25Hit> {
        if top_k == 0 || self.doc_lengths.is_empty() {
            return Vec::new();
        }
        let n_docs = self.doc_lengths.len() as f32;
        let avg_dl = (self.total_tokens as f32 / n_docs).max(1.0);
        let query_terms = tokenize_ko_en(query);

        let mut scores: HashMap<u64, f32> = HashMap::new();
        for term in query_terms {
            let Some(postings) = self.postings.get(&term) else {
                continue;
            };
            let df = postings.len() as f32;
            let idf = ((n_docs - df + 0.5) / (df + 0.5) + 1.0).ln();
            for &(doc_id, tf_u32) in postings {
                let tf = tf_u32 as f32;
                let dl = *self.doc_lengths.get(&doc_id).unwrap_or(&1) as f32;
                let denom =
                    tf + self.config.k1 * (1.0 - self.config.b + self.config.b * (dl / avg_dl));
                let term_score = idf * ((tf * (self.config.k1 + 1.0)) / denom.max(1e-6));
                *scores.entry(doc_id).or_insert(0.0) += term_score;
            }
        }

        let mut hits: Vec<Bm25Hit> = scores
            .into_iter()
            .map(|(doc_id, bm25_score)| Bm25Hit { doc_id, bm25_score })
            .collect();
        let cmp_hit = |a: &Bm25Hit, b: &Bm25Hit| {
            b.bm25_score
                .total_cmp(&a.bm25_score)
                .then_with(|| a.doc_id.cmp(&b.doc_id))
        };
        if top_k < hits.len() {
            hits.select_nth_unstable_by(top_k - 1, cmp_hit);
            hits.truncate(top_k);
        }
        hits.sort_by(cmp_hit);
        hits
    }
}

/// RRF(Reciprocal Rank Fusion) 하이브리드 융합 결과.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HybridRrfHit {
    pub doc_id: u64,
    pub rrf_score: f32,
    pub vector_rank: Option<usize>,
    pub bm25_rank: Option<usize>,
    pub cosine_similarity: Option<f32>,
    pub bm25_score: Option<f32>,
}

/// 벡터 검색 순위와 BM25 키워드 검색 순위를 스케일 보정 없이 RRF(`weight / (k + rank)`)로 결합한다.
pub fn reciprocal_rank_fusion(
    vector_hits: &[VectorHit],
    bm25_hits: &[Bm25Hit],
    rrf_k: f32,
    vector_weight: f32,
    bm25_weight: f32,
    top_k: usize,
) -> Vec<HybridRrfHit> {
    let k = rrf_k.max(1.0);
    let mut table: HashMap<u64, HybridRrfHit> = HashMap::new();

    for (idx, vhit) in vector_hits.iter().enumerate() {
        let rank = idx + 1;
        let contrib = vector_weight / (k + rank as f32);
        let entry = table.entry(vhit.doc_id).or_insert(HybridRrfHit {
            doc_id: vhit.doc_id,
            rrf_score: 0.0,
            vector_rank: None,
            bm25_rank: None,
            cosine_similarity: None,
            bm25_score: None,
        });
        entry.rrf_score += contrib;
        entry.vector_rank = Some(rank);
        entry.cosine_similarity = Some(vhit.cosine_similarity);
    }

    for (idx, lhit) in bm25_hits.iter().enumerate() {
        let rank = idx + 1;
        let contrib = bm25_weight / (k + rank as f32);
        let entry = table.entry(lhit.doc_id).or_insert(HybridRrfHit {
            doc_id: lhit.doc_id,
            rrf_score: 0.0,
            vector_rank: None,
            bm25_rank: None,
            cosine_similarity: None,
            bm25_score: None,
        });
        entry.rrf_score += contrib;
        entry.bm25_rank = Some(rank);
        entry.bm25_score = Some(lhit.bm25_score);
    }

    let mut merged: Vec<HybridRrfHit> = table.into_values().collect();
    if top_k == 0 {
        return Vec::new();
    }
    let cmp_hit = |a: &HybridRrfHit, b: &HybridRrfHit| {
        b.rrf_score
            .total_cmp(&a.rrf_score)
            .then_with(|| a.doc_id.cmp(&b.doc_id))
    };
    if top_k < merged.len() {
        merged.select_nth_unstable_by(top_k - 1, cmp_hit);
        merged.truncate(top_k);
    }
    merged.sort_by(cmp_hit);
    merged
}
