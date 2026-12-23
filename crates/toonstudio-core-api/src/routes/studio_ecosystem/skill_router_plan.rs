#![forbid(unsafe_code)]
//! 스튜디오 스킬 라우터 봉투 감지·경로 추출·LPT CPM 실행 DAG 합성기.

use std::cmp::Reverse;
use std::collections::BTreeSet;

use serde_json::{json, Value};

use super::skill_router_catalog::SkillCatalogEntry;

pub(crate) struct EnvelopeInfo {
    pub format: Option<&'static str>,
    pub completed_tasks: Vec<String>,
    pub transcript_turns: usize,
    pub inferred_prior: Option<String>,
    pub active_text: String,
}

impl EnvelopeInfo {
    fn simple(format: Option<&'static str>, query: &str) -> Self {
        Self {
            format,
            completed_tasks: Vec::new(),
            transcript_turns: 0,
            inferred_prior: None,
            active_text: query.to_string(),
        }
    }
}

pub(crate) struct ScoredSkill<'a> {
    pub entry: &'a SkillCatalogEntry,
    pub score: f64,
    pub matched: Vec<String>,
}

pub(crate) fn detect_envelope(query: &str) -> EnvelopeInfo {
    let trimmed = query.trim();
    if trimmed.contains("section_start:") && trimmed.contains("section_end:") {
        return EnvelopeInfo::simple(Some("gitlab-ci-log"), query);
    }
    if trimmed.contains("lighthouseVersion") && trimmed.contains("\"audits\"") {
        return EnvelopeInfo::simple(Some("lighthouse-webvitals-json"), query);
    }
    if trimmed.contains("\"numTotalTests\"") && trimmed.contains("\"testResults\"") {
        return EnvelopeInfo::simple(Some("vitest-jest-json"), query);
    }
    if trimmed.contains("\"suites\"") && trimmed.contains("\"specs\"") {
        return EnvelopeInfo::simple(Some("playwright-report-json"), query);
    }
    if trimmed.contains("\"compiler-message\"") || trimmed.contains("\"compiler-artifact\"") {
        return EnvelopeInfo::simple(Some("cargo-rustc-json"), query);
    }
    if trimmed.contains("\"filePath\"") && trimmed.contains("\"errorCount\"") {
        return EnvelopeInfo::simple(Some("eslint-biome-json"), query);
    }
    if trimmed.contains("\"generalDiagnostics\"") && trimmed.contains("\"filesAnalyzed\"") {
        return EnvelopeInfo::simple(Some("ruff-mypy-pyright-log"), query);
    }
    if trimmed.contains("\"Action\":\"run\"") && trimmed.contains("\"Package\":") {
        return EnvelopeInfo::simple(Some("go-test-golangci-log"), query);
    }
    if trimmed.contains("\"bug_type\"") && trimmed.contains("\"exception\"") {
        return EnvelopeInfo::simple(Some("apple-crash-ips-log"), query);
    }
    if trimmed.contains("\"dependencies\"") && trimmed.contains("\"vulns\"") {
        return EnvelopeInfo::simple(Some("dependency-vuln-audit-json"), query);
    }
    if trimmed.contains("\"event_id\"") && trimmed.contains("\"stacktrace\"") {
        return EnvelopeInfo::simple(Some("sentry-crashlytics-event-json"), query);
    }
    if trimmed.contains("test session starts") && trimmed.contains("FAILED ") {
        return EnvelopeInfo::simple(Some("pytest-console-log"), query);
    }
    if trimmed.contains("> Task :") && trimmed.contains("FAILURE:") {
        return EnvelopeInfo::simple(Some("gradle-maven-build-log"), query);
    }
    if trimmed.contains("** BUILD FAILED **") || trimmed.contains("Test Case '-[") {
        return EnvelopeInfo::simple(Some("xcodebuild-swift-diag-log"), query);
    }
    if trimmed.contains("error TS") {
        return EnvelopeInfo::simple(Some("tsc-compiler-log"), query);
    }
    if trimmed.contains("ERROR: failed to solve")
        || (trimmed.contains("#4 ") && trimmed.contains("RUN "))
    {
        return EnvelopeInfo::simple(Some("docker-buildkit-compose-log"), query);
    }
    if trimmed.contains("CrashLoopBackOff")
        || (trimmed.contains("Events:") && trimmed.contains("kubelet"))
    {
        return EnvelopeInfo::simple(Some("kubernetes-kubectl-events-log"), query);
    }
    if trimmed.contains("│ Error:") && trimmed.contains(".tf line ") {
        return EnvelopeInfo::simple(Some("terraform-iac-plan-log"), query);
    }
    let lines: Vec<&str> = query.lines().collect();
    let checklist_lines = lines
        .iter()
        .filter(|l| {
            let t = l.trim_start();
            t.starts_with("- [x]") || t.starts_with("- [X]") || t.starts_with("- [ ]")
        })
        .count();
    if checklist_lines >= 2 {
        let mut completed = Vec::new();
        let mut active = Vec::new();
        for l in &lines {
            let t = l.trim_start();
            if let Some(done) = t.strip_prefix("- [x]").or_else(|| t.strip_prefix("- [X]")) {
                completed.push(done.trim().to_string());
            } else if let Some(todo) = t.strip_prefix("- [ ]") {
                active.push(todo.trim().to_string());
            } else {
                active.push((*l).to_string());
            }
        }
        return EnvelopeInfo {
            format: Some("markdown-checklist"),
            completed_tasks: completed,
            transcript_turns: 0,
            inferred_prior: None,
            active_text: active.join("\n"),
        };
    }
    let user_turns: Vec<&str> = lines
        .iter()
        .filter_map(|l| l.trim_start().strip_prefix("User:").map(str::trim))
        .collect();
    if user_turns.len() >= 2 {
        let last = user_turns[user_turns.len() - 1].to_string();
        let prior = user_turns[..user_turns.len() - 1].join("\n");
        return EnvelopeInfo {
            format: Some("chat-transcript"),
            completed_tasks: Vec::new(),
            transcript_turns: user_turns.len(),
            inferred_prior: Some(prior),
            active_text: last,
        };
    }
    EnvelopeInfo::simple(None, query)
}

pub(crate) fn sanitize_path_token(raw: &str) -> String {
    let trimmed = raw.trim_matches(|c: char| {
        matches!(c, '"' | '\'' | ',' | ';' | '(' | ')' | '[' | ']' | ':' | '`')
    });
    let stripped = trimmed
        .strip_prefix("app:///")
        .or_else(|| trimmed.strip_prefix("/workspace/"))
        .unwrap_or(trimmed);
    if let Some(after) = stripped.strip_prefix("/Users/") {
        let parts: Vec<&str> = after.split('/').collect();
        if parts.len() >= 3 {
            return parts[2..].join("/");
        }
    }
    stripped.to_string()
}

pub(crate) fn extract_inline_files(text: &str) -> Vec<String> {
    const EXTS: &[&str] = &[
        ".ts", ".tsx", ".rs", ".wgsl", ".py", ".go", ".swift", ".kt", ".tf", ".sql", ".js",
    ];
    let mut found = Vec::new();
    let mut seen = BTreeSet::new();
    for raw_tok in
        text.split(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ',' | '(' | ')'))
    {
        let head = raw_tok.split(':').next().unwrap_or(raw_tok);
        let cleaned = sanitize_path_token(head);
        if cleaned.contains('/')
            && !cleaned.contains("..")
            && !cleaned.starts_with("http")
            && EXTS.iter().any(|ext| cleaned.ends_with(ext))
            && seen.insert(cleaned.clone())
        {
            found.push(cleaned);
        }
    }
    found
}

struct ScheduledPacket<'a> {
    lane_id: String,
    stage: usize,
    slot: usize,
    is_parallel: bool,
    iso: &'static str,
    risk: &'static str,
    merge_gate: &'static str,
    readonly: bool,
    entry: &'a SkillCatalogEntry,
    activation: String,
    start_off: u32,
    end_off: u32,
    matched: Vec<String>,
    files: Vec<String>,
    depends_on: Vec<String>,
}

pub(crate) fn build_execution_plan_and_bundle(
    chosen: &[ScoredSkill<'_>],
    scoped_files: &[String],
    max_context_tokens: Option<u32>,
    max_parallel_agents: Option<usize>,
    force_readonly: bool,
) -> (Value, Value) {
    let mut ordered: Vec<&ScoredSkill<'_>> = chosen.iter().collect();
    ordered.sort_by_key(|item| (item.entry.phase_order, item.entry.name));

    let mut phases: Vec<u32> = Vec::new();
    for item in &ordered {
        if !phases.contains(&item.entry.phase_order) {
            phases.push(item.entry.phase_order);
        }
    }

    let mut steps = Vec::new();
    let mut packets: Vec<ScheduledPacket<'_>> = Vec::new();
    let mut seq_sec = 0_u32;
    let mut total_tokens = 0_u32;
    let mut wall_sec = 0_u32;
    let mut max_raw_width = 0_usize;
    let mut max_used_width = 0_usize;
    let mut max_slot_tokens = 0_u32;
    let mut ready_lanes = Vec::new();
    let mut local_paths = Vec::new();
    let mut prev_steps: Vec<usize> = Vec::new();
    let mut prev_lanes: Vec<String> = Vec::new();

    for (idx, &phase) in phases.iter().enumerate() {
        let stage = idx + 1;
        let mut group: Vec<&ScoredSkill<'_>> = ordered
            .iter()
            .copied()
            .filter(|item| item.entry.phase_order == phase)
            .collect();
        group.sort_by_key(|item| Reverse(item.entry.est_sec));
        let raw_w = group.len();
        max_raw_width = max_raw_width.max(raw_w);
        let slots = max_parallel_agents.map_or(raw_w, |cap| cap.min(raw_w)).max(1);
        max_used_width = max_used_width.max(slots);
        let mut slot_end = vec![wall_sec; slots];
        let mut slot_tok = vec![0_u32; slots];
        let mut cur_steps = Vec::new();
        let mut cur_lanes = Vec::new();
        let mut stage_end = wall_sec;

        for (i, item) in group.iter().enumerate() {
            let entry = item.entry;
            let score = item.score;
            let matched = &item.matched;
            let step_no = steps.len() + 1;
            let lane_id = format!("W{stage}-L{}", i + 1);
            let slot_idx = slot_end
                .iter()
                .enumerate()
                .min_by_key(|(_, &t)| t)
                .map(|(si, _)| si)
                .unwrap_or(0);
            let start_off = slot_end[slot_idx];
            let end_off = start_off + entry.est_sec;
            slot_end[slot_idx] = end_off;
            slot_tok[slot_idx] += entry.est_tokens;
            stage_end = stage_end.max(end_off);
            seq_sec += entry.est_sec;
            total_tokens += entry.est_tokens;
            let activation = format!("~/.agents/skills/{}/SKILL.md", entry.folder);
            local_paths.push(activation.clone());
            let readonly = force_readonly || entry.read_only_audit;
            let is_parallel = raw_w > 1 && slots > 1;
            let pkt_files: Vec<String> = if scoped_files.len() >= group.len() {
                vec![scoped_files[i].clone()]
            } else {
                scoped_files.to_vec()
            };
            let (iso, risk, merge_gate) = if readonly {
                ("readonly-shared", "none", "no-merge-needed")
            } else if !is_parallel {
                ("sequential-main", "low", "direct-fast-forward")
            } else if scoped_files.len() >= group.len() {
                ("disjoint-files", "low", "direct-fast-forward")
            } else {
                ("cow-worktree", "high", "three-way-ast-merge")
            };
            let conf = ((score / 48.0).min(0.99) * 100.0).round() / 100.0;
            steps.push(json!({
                "step": step_no,
                "wave": stage,
                "laneId": lane_id,
                "executionMode": if is_parallel { "parallel" } else { "sequential" },
                "dependsOnSteps": prev_steps,
                "phaseOrder": entry.phase_order,
                "phaseId": entry.phase_id,
                "phaseKo": entry.phase_ko,
                "gateCheckKo": entry.gate_ko,
                "skill": entry.name,
                "folder": entry.folder,
                "confidence": conf,
                "activation": activation,
                "targetFacets": matched,
            }));
            if stage == 1 {
                ready_lanes.push(lane_id.clone());
            }
            packets.push(ScheduledPacket {
                lane_id: lane_id.clone(),
                stage,
                slot: slot_idx + 1,
                is_parallel,
                iso,
                risk,
                merge_gate,
                readonly,
                entry,
                activation,
                start_off,
                end_off,
                matched: matched.clone(),
                files: pkt_files,
                depends_on: prev_lanes.clone(),
            });
            cur_steps.push(step_no);
            cur_lanes.push(lane_id);
        }
        max_slot_tokens = max_slot_tokens.max(slot_tok.into_iter().max().unwrap_or(0));
        wall_sec = stage_end;
        prev_steps = cur_steps;
        prev_lanes = cur_lanes;
    }

    let mut total_slack = 0_u32;
    let mut critical_lanes = Vec::new();
    let mut bottleneck_lane: Option<String> = None;
    let mut bottleneck_dur = 0_u32;
    let work_packets: Vec<Value> = packets
        .iter()
        .map(|p| {
            let slack = wall_sec.saturating_sub(p.end_off);
            total_slack += slack;
            let on_crit = slack == 0;
            if on_crit {
                critical_lanes.push(p.lane_id.clone());
            }
            if p.entry.est_sec >= bottleneck_dur {
                bottleneck_dur = p.entry.est_sec;
                bottleneck_lane = Some(p.lane_id.clone());
            }
            json!({
                "laneId": p.lane_id,
                "wave": p.stage,
                "assignedWorkerSlot": p.slot,
                "executionMode": if p.is_parallel { "parallel" } else { "sequential" },
                "isolationMode": p.iso,
                "conflictRisk": p.risk,
                "mergeGate": p.merge_gate,
                "rollbackStrategy": if p.readonly { "none" } else { "git-worktree-drop" },
                "escalationPolicy": if p.readonly { "report-blocker-only" } else { "targeted-repair-and-reverify" },
                "recommendedRole": p.entry.role,
                "verifyCommand": p.entry.verify_cmd,
                "producesArtifacts": [format!("{}-report", p.entry.name)],
                "consumesArtifacts": [],
                "dependsOnLanes": p.depends_on,
                "phaseId": p.entry.phase_id,
                "readOnlyAudit": p.readonly,
                "skill": p.entry.name,
                "activation": p.activation,
                "estimatedContextTokens": p.entry.est_tokens,
                "estimatedDurationSec": p.entry.est_sec,
                "startOffsetSec": p.start_off,
                "endOffsetSec": p.end_off,
                "slackSec": slack,
                "onCriticalPath": on_crit,
                "scopedFacets": p.matched,
                "scopedFiles": p.files,
                "gateCheckKo": p.entry.gate_ko,
            })
        })
        .collect();

    let stage_count = phases.len();
    let max_conc = max_used_width.max(1) as u32;
    let realized_save = seq_sec.saturating_sub(wall_sec);
    let idle_slot_sec = (max_conc * wall_sec).saturating_sub(seq_sec);
    let uncapped_wall = phases
        .iter()
        .map(|&ph| {
            ordered
                .iter()
                .filter(|item| item.entry.phase_order == ph)
                .map(|item| item.entry.est_sec)
                .max()
                .unwrap_or(0)
        })
        .sum::<u32>()
        .max(1);
    let ceiling_gap = wall_sec.saturating_sub(uncapped_wall);
    let realized_speedup = ((seq_sec as f64 / wall_sec.max(1) as f64) * 100.0).round() / 100.0;
    let dag_max_speedup = ((seq_sec as f64 / uncapped_wall as f64) * 100.0).round() / 100.0;
    let util_pct = ((seq_sec as f64 / (max_conc * wall_sec).max(1) as f64) * 100.0).round() as u32;
    let budget_util = max_context_tokens
        .map(|b| ((total_tokens as f64 / b.max(1) as f64) * 100.0).round() as u32);
    let bundle = json!({
        "parallelWaves": stage_count,
        "handoffBarrierCount": stage_count.saturating_sub(1),
        "maxConcurrency": max_conc,
        "recommendedParallelAgents": max_raw_width,
        "marginalAgentGainSec": ceiling_gap,
        "ceilingGapSec": ceiling_gap,
        "dagSaturationPct": if ceiling_gap == 0 { 100 } else { ((uncapped_wall as f64 / wall_sec.max(1) as f64) * 100.0).round() as u32 },
        "concurrencyCapApplied": max_parallel_agents,
        "workerUtilizationPct": util_pct,
        "workerLoadSkewPct": 100_u32.saturating_sub(util_pct),
        "serialFractionPct": ((uncapped_wall as f64 / seq_sec.max(1) as f64) * 100.0).round() as u32,
        "criticalPathWorkSharePct": ((uncapped_wall as f64 / seq_sec.max(1) as f64) * 100.0).round() as u32,
        "bottleneckLaneId": bottleneck_lane,
        "bottleneckSharePct": ((bottleneck_dur as f64 / wall_sec.max(1) as f64) * 100.0).round().min(100.0) as u32,
        "bottleneckReliefSec": ceiling_gap,
        "criticalPathSteps": stage_count,
        "parallelSpeedup": realized_speedup,
        "realizedSpeedup": realized_speedup,
        "dagMaxSpeedup": dag_max_speedup,
        "totalEstimatedContextTokens": total_tokens,
        "criticalPathTokens": total_tokens,
        "maxSlotTokens": max_slot_tokens,
        "contextBudgetTokens": max_context_tokens,
        "budgetUtilizationPct": budget_util,
        "estimatedSequentialSec": seq_sec,
        "estimatedWallClockSec": wall_sec,
        "realizedSaveSec": realized_save,
        "idleWorkerSlotSec": idle_slot_sec,
        "totalSlackSec": total_slack,
        "criticalPathLanes": critical_lanes,
        "readyLanes": ready_lanes,
        "geminiSkills": [],
        "localPaths": local_paths,
        "batchDirective": format!("Execute {stage_count} stage(s), max concurrency {max_conc}"),
        "workPackets": work_packets,
    });
    (Value::Array(steps), bundle)
}
