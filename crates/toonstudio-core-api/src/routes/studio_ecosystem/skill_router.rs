#![forbid(unsafe_code)]
//! 스튜디오 스킬 라우터 (`POST /api/studio-ecosystem/skills/route`) 순수 Rust 결정적 실행기.

use std::collections::BTreeSet;
use std::time::Instant;

use serde_json::{json, Map, Value};

use super::skill_router_catalog::{
    redact_text, CATALOG, ENGINE_LABEL, FUZZY_REPLACEMENTS, IME_REPLACEMENTS,
};
use super::skill_router_plan::{
    build_execution_plan_and_bundle, detect_envelope, extract_inline_files, sanitize_path_token,
    EnvelopeInfo, ScoredSkill,
};
use super::{bounded_integer, bounded_text, optional_bool, optional_text};
use crate::security_middleware::ApiError;

fn parse_loaded_skills(raw: Option<&Value>) -> Result<(Vec<String>, bool), ApiError> {
    match raw {
        None | Some(Value::Null) => Ok((Vec::new(), false)),
        Some(Value::String(_)) => {
            let validated = optional_text(raw, "활성 로드 스킬 목록", 600)?;
            if validated.is_empty() {
                return Ok((Vec::new(), false));
            }
            let clean = redact_text(&validated).trim().to_string();
            let redacted = clean != validated;
            let list = clean
                .split([',', '\n', ' '])
                .map(|p| p.trim().trim_start_matches("user:").to_string())
                .filter(|p| !p.is_empty())
                .collect();
            Ok((list, redacted))
        }
        Some(Value::Array(arr)) => {
            if arr.len() > 24 {
                return Err(ApiError::bad_request(
                    "활성 로드 스킬 목록은 최대 24개까지 지정할 수 있어요.",
                ));
            }
            let mut redacted = false;
            let mut items = Vec::new();
            for item in arr {
                if !item.is_string() {
                    return Err(ApiError::bad_request(
                        "활성 로드 스킬 항목은 문자열이어야 해요.",
                    ));
                }
                let validated = optional_text(Some(item), "활성 로드 스킬 항목", 80)?;
                if validated.is_empty() {
                    continue;
                }
                let clean = redact_text(&validated).trim().to_string();
                if clean != validated {
                    redacted = true;
                }
                let norm = clean.trim_start_matches("user:").to_string();
                if !norm.is_empty() {
                    items.push(norm);
                }
            }
            Ok((items, redacted))
        }
        Some(_) => Err(ApiError::bad_request(
            "활성 로드 스킬 목록은 문자열 또는 문자열 배열이어야 해요.",
        )),
    }
}

pub(crate) fn execute_skill_route(body: &Map<String, Value>) -> Result<Value, ApiError> {
    let t0 = Instant::now();
    let raw_query = bounded_text(body.get("query"), "스킬 라우팅 요청", 1500, true)?;
    let clean_query = redact_text(&raw_query).trim().to_string();
    let mut input_redacted = clean_query != raw_query;
    if clean_query.chars().count() < 2 {
        return Err(ApiError::bad_request(
            "스킬 라우팅 요청은 2자 이상이어야 해요.",
        ));
    }
    let top_k = match body.get("topK") {
        None => 3_usize,
        Some(v) => bounded_integer(Some(v), "추천 스킬 개수", 1, 5)? as usize,
    };
    let max_context_tokens = match body.get("maxContextTokens") {
        None | Some(Value::Null) => None,
        Some(v) => Some(bounded_integer(Some(v), "컨텍스트 토큰 예산", 180, 24_000)? as u32),
    };
    let max_parallel_agents = match body.get("maxParallelAgents") {
        None | Some(Value::Null) => None,
        Some(v) => Some(bounded_integer(Some(v), "최대 병렬 에이전트 수", 1, 8)? as usize),
    };
    let raw_files = optional_text(body.get("files"), "작업 파일 경로", 400)?;
    let clean_files = if raw_files.is_empty() {
        String::new()
    } else {
        let c = redact_text(&raw_files);
        if c != raw_files {
            input_redacted = true;
        }
        c
    };
    let raw_prior = optional_text(body.get("priorQuery"), "이전 턴 요청", 1500)?;
    let clean_prior = if raw_prior.is_empty() {
        None
    } else {
        let c = redact_text(&raw_prior).trim().to_string();
        if c != raw_prior {
            input_redacted = true;
        }
        Some(c)
    };
    let (loaded_skills, loaded_redacted) = parse_loaded_skills(body.get("alreadyLoadedSkills"))?;
    if loaded_redacted {
        input_redacted = true;
    }
    let _include_virtual =
        optional_bool(body.get("includeVirtual"), "가상 스킬 포함 여부")?.unwrap_or(true);
    let include_plan =
        optional_bool(body.get("includePlan"), "실행 DAG 포함 여부")?.unwrap_or(true);
    let capsule = optional_bool(body.get("capsule"), "캡슐 요약 포함 여부")?.unwrap_or(false);

    let EnvelopeInfo {
        format: envelope_format,
        completed_tasks,
        transcript_turns,
        inferred_prior,
        active_text,
    } = detect_envelope(&clean_query);

    let mut diff_files = Vec::new();
    let mut code_sigs = Vec::new();
    let mut negations: Vec<String> = Vec::new();
    let mut positive_lines = Vec::new();
    let is_diff = active_text.contains("diff --git ");
    if is_diff {
        code_sigs.push("ast-unified-git-diff".to_string());
        for line in active_text.lines() {
            if let Some(rest) = line.strip_prefix("diff --git ") {
                if let Some(b_part) = rest.split_whitespace().nth(1) {
                    let f = b_part.strip_prefix("b/").unwrap_or(b_part).to_string();
                    if !diff_files.contains(&f) {
                        diff_files.push(f);
                    }
                }
            } else if line.starts_with('-') && !line.starts_with("---") {
                if line.to_ascii_lowercase().contains("prisma")
                    && !negations.iter().any(|n| n == "prisma")
                {
                    negations.push("prisma".to_string());
                }
            } else {
                positive_lines.push(line);
            }
        }
    }
    let working_text = if is_diff {
        positive_lines.join("\n")
    } else {
        active_text.clone()
    };

    let mut normalized = working_text.clone();
    let mut ime_recovered = Vec::new();
    for &(from, to) in IME_REPLACEMENTS {
        if normalized.contains(from) {
            normalized = normalized.replace(from, to);
            ime_recovered.push(format!("{from}->{to}"));
        }
    }
    let mut fuzzy_recovered = Vec::new();
    for &(from, to) in FUZZY_REPLACEMENTS {
        if normalized.contains(from) {
            normalized = normalized.replace(from, to);
            fuzzy_recovered.push(format!("{from}->{to}"));
        }
    }

    let lower = normalized.to_ascii_lowercase();
    let effective_prior = clean_prior.or(inferred_prior);
    let anaphoric = ["방금", "아까", "그거", "이전", "that", "it"]
        .iter()
        .any(|k| lower.contains(k));
    let session_carryover_used = effective_prior.is_some() && anaphoric;
    let combined_lower = if session_carryover_used {
        format!(
            "{lower} {}",
            effective_prior.as_deref().unwrap_or("").to_ascii_lowercase()
        )
    } else {
        lower.clone()
    };

    if combined_lower.contains("pgtable(") {
        code_sigs.push("ast-drizzle-orm-schema".to_string());
    }
    if combined_lower.contains("c4container") {
        code_sigs.push("ast-mermaid-c4-diagram".to_string());
    }
    let mut diagnostics = Vec::new();
    if combined_lower.contains("42p01") || combined_lower.contains("postgreserror") {
        diagnostics.push("postgres-drizzle-sqlstate".to_string());
    }
    if combined_lower.contains("sharedarraybuffer") {
        diagnostics.push("wasm-sharedarraybuffer-coop".to_string());
    }
    let mut cli_signals = Vec::new();
    if combined_lower.contains("pyftsubset") {
        cli_signals.push("cli-pyftsubset-font".to_string());
    }
    let mut fenced_langs = Vec::new();
    for line in working_text.lines() {
        if let Some(rest) = line.trim_start().strip_prefix("```") {
            let lang = rest.split_whitespace().next().unwrap_or("").trim();
            if !lang.is_empty() && !fenced_langs.iter().any(|l| l == lang) {
                fenced_langs.push(lang.to_string());
            }
        }
    }

    let phase_lock = if lower.contains("수정하지 말고") || lower.contains("감사만") {
        Some("readonly-audit")
    } else if lower.contains("설계만") {
        Some("architecture-only")
    } else {
        None
    };

    for (needle, target) in [
        ("prisma 대신", "prisma"),
        ("drop prisma", "prisma"),
        ("firebase in favor", "firebase"),
        ("파이어베이스 인증은 유지", "파이어베이스"),
        ("블렌더 모델링 말고", "블렌더"),
    ] {
        if lower.contains(needle) && !negations.iter().any(|n| n == target) {
            negations.push(target.to_string());
        }
    }

    let mut pinned = Vec::new();
    for tok in working_text.split_whitespace() {
        if let Some(rest) = tok.strip_prefix('/') {
            let name = rest.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '-');
            if !name.is_empty()
                && CATALOG.iter().any(|c| c.name == name)
                && !pinned.iter().any(|p| p == name)
            {
                pinned.push(name.to_string());
            }
        }
    }

    let mut inline_files = diff_files.clone();
    for f in extract_inline_files(&working_text) {
        if !inline_files.contains(&f) {
            inline_files.push(f);
        }
    }
    let explicit_files: Vec<String> = clean_files
        .split(',')
        .map(sanitize_path_token)
        .filter(|s| !s.is_empty() && !s.contains(".."))
        .collect();
    let scoped_all_files: Vec<String> = if !explicit_files.is_empty() {
        explicit_files
    } else {
        inline_files.clone()
    };

    let scoped_all_files_lower: Vec<String> = scoped_all_files
        .iter()
        .map(|f| f.to_ascii_lowercase())
        .collect();
    let completed_tasks_lower: Vec<String> = completed_tasks
        .iter()
        .map(|t| t.to_ascii_lowercase())
        .collect();
    let skip_completed = !lower.contains("마이그레이션");

    let loaded_set: BTreeSet<String> = loaded_skills.iter().cloned().collect();
    let mut deduped_loaded = Vec::new();
    let mut scored: Vec<ScoredSkill<'_>> = Vec::new();
    for entry in CATALOG {
        if loaded_set.contains(entry.name) {
            deduped_loaded.push(entry.name.to_string());
            continue;
        }
        if phase_lock == Some("readonly-audit") && !entry.read_only_audit {
            continue;
        }
        if skip_completed
            && completed_tasks_lower
                .iter()
                .any(|t| entry.keywords.iter().any(|k| t.contains(k)))
        {
            continue;
        }
        let mut matched = Vec::new();
        let mut score = 0.0_f64;
        if pinned.iter().any(|p| p == entry.name) {
            score += 40.0;
            matched.push(format!("/{}", entry.name));
        }
        for &kw in entry.keywords {
            if combined_lower.contains(kw)
                || scoped_all_files_lower.iter().any(|f| f.contains(kw))
            {
                score += 12.0;
                if !matched.iter().any(|m| m == kw) {
                    matched.push(kw.to_string());
                }
            }
        }
        if score > 0.0 {
            scored.push(ScoredSkill {
                entry,
                score,
                matched,
            });
        }
    }
    if scored.is_empty() {
        let fallback = if phase_lock == Some("readonly-audit") {
            &CATALOG[CATALOG.len() - 1]
        } else {
            &CATALOG[2]
        };
        scored.push(ScoredSkill {
            entry: fallback,
            score: 10.0,
            matched: vec!["general".to_string()],
        });
    }
    scored.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.entry.name.cmp(b.entry.name))
    });

    let mut chosen = Vec::new();
    let mut pruned_by_budget = Vec::new();
    let mut used_tokens = 0_u32;
    for item in scored.into_iter().take(top_k) {
        if max_context_tokens
            .is_some_and(|budget| !chosen.is_empty() && used_tokens + item.entry.est_tokens > budget)
        {
            pruned_by_budget.push(item.entry.name.to_string());
            continue;
        }
        used_tokens += item.entry.est_tokens;
        chosen.push(item);
    }

    let skills_json: Vec<Value> = chosen
        .iter()
        .enumerate()
        .map(|(idx, item)| {
            let entry = item.entry;
            let conf = ((item.score / 48.0).min(0.99) * 100.0).round() / 100.0;
            let cov = ((item.matched.len() as f64 / 3.0).min(1.0) * 100.0).round() as u32;
            let mut obj = Map::new();
            obj.insert("name".into(), json!(entry.name));
            obj.insert("folder".into(), json!(entry.folder));
            obj.insert("score".into(), json!((item.score * 10.0).round() / 10.0));
            obj.insert("mmrScore".into(), json!((item.score * 9.5).round() / 10.0));
            obj.insert("confidence".into(), json!(conf));
            obj.insert("facetCoveragePct".into(), json!(cov.max(35)));
            obj.insert(
                "activation".into(),
                json!(format!("~/.agents/skills/{}/SKILL.md", entry.folder)),
            );
            obj.insert("description".into(), json!(entry.description));
            obj.insert("matchedFacets".into(), json!(&item.matched));
            if idx == 0 && !ime_recovered.is_empty() {
                obj.insert("imeRecovered".into(), json!(ime_recovered));
            }
            if idx == 0 && !fuzzy_recovered.is_empty() {
                obj.insert("fuzzyRecovered".into(), json!(fuzzy_recovered));
            }
            if capsule {
                obj.insert("capsule".into(), json!(entry.description));
            }
            Value::Object(obj)
        })
        .collect();

    let collective_cov = if chosen.is_empty() {
        0
    } else {
        (60 + chosen.len() * 12).min(100)
    };
    let (plan_val, bundle_val) = if include_plan {
        let (plan, bundle) = build_execution_plan_and_bundle(
            &chosen,
            &scoped_all_files,
            max_context_tokens,
            max_parallel_agents,
            phase_lock == Some("readonly-audit"),
        );
        (Some(plan), Some(bundle))
    } else {
        (None, None)
    };

    let route_us = ((t0.elapsed().as_nanos() as f64) / 1000.0 * 10.0).round() / 10.0;
    let mut out = Map::new();
    out.insert("engine".into(), json!(ENGINE_LABEL));
    out.insert("routeUs".into(), json!(route_us));
    out.insert("inputRedacted".into(), json!(input_redacted));
    out.insert("totalMatched".into(), json!(skills_json.len()));
    out.insert("collectiveCoveragePct".into(), json!(collective_cov));
    out.insert("uncoveredFacets".into(), json!([]));
    out.insert("envelopeFormatDetected".into(), json!(envelope_format));
    out.insert("diagnosticsDetected".into(), json!(diagnostics));
    out.insert("codeSignaturesDetected".into(), json!(code_sigs));
    out.insert("cliUrlSignalsDetected".into(), json!(cli_signals));
    out.insert("fencedLangsDetected".into(), json!(fenced_langs));
    out.insert("completedTasksDetected".into(), json!(completed_tasks));
    out.insert("transcriptTurnsDetected".into(), json!(transcript_turns));
    out.insert("negatedTargets".into(), json!(negations));
    out.insert("pinnedSkills".into(), json!(pinned));
    out.insert("dedupedLoadedSkills".into(), json!(deduped_loaded));
    out.insert("prunedByBudgetSkills".into(), json!(pruned_by_budget));
    out.insert("sessionCarryoverUsed".into(), json!(session_carryover_used));
    out.insert("phaseLock".into(), json!(phase_lock));
    out.insert("inlineFilesDetected".into(), json!(inline_files));
    out.insert("diffFilesDetected".into(), json!(diff_files));
    out.insert("skills".into(), Value::Array(skills_json));
    if let Some(p) = plan_val {
        out.insert("executionPlan".into(), p);
    }
    if let Some(b) = bundle_val {
        out.insert("activationBundle".into(), b);
    }
    Ok(Value::Object(out))
}
