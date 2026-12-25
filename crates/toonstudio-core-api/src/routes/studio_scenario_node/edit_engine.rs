#![forbid(unsafe_code)]
//! 시나리오 씬 채팅 편집·작가 비트 일괄 생성·콘티 컷 일괄 생성·디렉터 샷 리테이크·수율 계산 엔진.

use serde_json::{json, Value};

use super::graph_validation::validate_graph_referential_integrity;
use super::parser_engine::{
    contains_any_ci, evaluate_prompt_consistency_with_feedback, mood_label_ko, round_decimals,
    synthesize_beat_novel_prose, time_label_ko,
};
use super::types::{
    ScenarioNodeGraphDocument, ShotRetakeVersion, ToneStyleProfile, SCENARIO_MAX_RETAKES,
};

fn extract_target_scene_number(instruction: &str) -> Option<u32> {
    let chars: Vec<char> = instruction.chars().collect();
    let mut i = 0usize;
    while i < chars.len() {
        if chars[i].is_ascii_digit() {
            let start = i;
            while i < chars.len() && chars[i].is_ascii_digit() { i += 1; }
            let num_str: String = chars[start..i].iter().collect();
            let mut cursor = i;
            while cursor < chars.len() && chars[cursor].is_whitespace() { cursor += 1; }
            if cursor < chars.len() && chars[cursor] == '번' {
                cursor += 1;
                while cursor < chars.len() && chars[cursor].is_whitespace() { cursor += 1; }
            }
            if cursor < chars.len() && chars[cursor] == '씬' {
                return num_str.parse::<u32>().ok();
            }
            continue;
        }
        if (chars[i] == 's' || chars[i] == 'S') && i + 5 <= chars.len() {
            let word: String = chars[i..i + 5].iter().collect();
            if word.eq_ignore_ascii_case("scene") {
                let mut cursor = i + 5;
                while cursor < chars.len() && chars[cursor].is_whitespace() { cursor += 1; }
                let dstart = cursor;
                while cursor < chars.len() && chars[cursor].is_ascii_digit() { cursor += 1; }
                if cursor > dstart {
                    let num_str: String = chars[dstart..cursor].iter().collect();
                    return num_str.parse::<u32>().ok();
                }
            }
        }
        i += 1;
    }
    None
}

pub(super) struct ChatEditResult {
    pub graph: ScenarioNodeGraphDocument,
    pub mutated_scene_number: u32,
    pub untouched_scene_numbers: Vec<u32>,
    pub preserved_dialogue: bool,
}

pub(super) fn apply_scoped_scene_chat_edit(
    graph: &ScenarioNodeGraphDocument,
    chat_instruction: &str,
    explicit_scene_number: Option<u32>,
    tone_profile: Option<&ToneStyleProfile>,
) -> Result<ChatEditResult, &'static str> {
    let target_num = explicit_scene_number
        .or_else(|| extract_target_scene_number(chat_instruction))
        .or_else(|| graph.scenes.first().map(|s| s.scene_number))
        .ok_or("missing-scene")?;
    if !graph.scenes.iter().any(|s| s.scene_number == target_num) {
        return Err("missing-scene");
    }
    let next_time = if contains_any_ci(chat_instruction, &["밤", "야간", "심야", "night"]) {
        Some("night")
    } else if contains_any_ci(chat_instruction, &["노을", "석양", "황혼", "sunset"]) {
        Some("sunset")
    } else if contains_any_ci(chat_instruction, &["새벽", "여명", "dawn"]) {
        Some("dawn")
    } else if contains_any_ci(chat_instruction, &["낮", "한낮", "아침", "day"]) {
        Some("day")
    } else if contains_any_ci(chat_instruction, &["실내", "방 안", "indoor"]) {
        Some("indoor")
    } else {
        None
    };
    let next_mood = if contains_any_ci(chat_instruction, &["어둡", "불안", "서늘", "공포", "dark", "uneasy"]) {
        Some("uneasy-dark")
    } else if contains_any_ci(chat_instruction, &["액션", "전투", "격렬", "박진감"]) {
        Some("tense-battle")
    } else if contains_any_ci(chat_instruction, &["따뜻", "로맨틱", "설레", "부드럽"]) {
        Some("warm-romantic")
    } else if contains_any_ci(chat_instruction, &["슬프", "애틋", "우울"]) {
        Some("melancholic")
    } else if contains_any_ci(chat_instruction, &["미스터리", "신비", "기묘"]) {
        Some("mysterious")
    } else if contains_any_ci(chat_instruction, &["차분", "평온", "일상"]) {
        Some("calm")
    } else {
        None
    };
    let next_cam = if contains_any_ci(chat_instruction, &["클로즈업", "얼굴", "표정 강조", "표정강조"]) {
        Some("extreme-closeup")
    } else if contains_any_ci(chat_instruction, &["와이드", "풍경", "전경"]) {
        Some("wide-landscape-establishing")
    } else if contains_any_ci(chat_instruction, &["로우앵글", "로우 앵글"]) {
        Some("low-angle-dynamic")
    } else if contains_any_ci(chat_instruction, &["투샷", "투 샷", "대화 구도", "대화구도"]) {
        Some("two-shot-dialogue")
    } else {
        None
    };

    let mut next = graph.clone();
    let mut untouched = Vec::new();
    for idx in 0..next.scenes.len() {
        if next.scenes[idx].scene_number != target_num {
            untouched.push(next.scenes[idx].scene_number);
            continue;
        }
        let prev_prompts: Vec<String> = graph.scenes[..idx]
            .iter()
            .map(|s| s.cuts.first().map(|c| c.t2i_prompt.clone()).unwrap_or_default())
            .collect();
        let sc = &mut next.scenes[idx];
        if let Some(t) = next_time { sc.time_of_day = t.to_string(); }
        if let Some(m) = next_mood { sc.mood = m.to_string(); }
        let anchors: Vec<String> = graph
            .characters
            .iter()
            .filter(|c| sc.character_ids.contains(&c.id))
            .map(|c| format!("{}[seed:{}]", c.name, c.consistency_seed))
            .collect();
        let action_joined = sc.action_lines.join(" ");
        for cut in &mut sc.cuts {
            if let Some(cam) = next_cam { cut.camera_rule = cam.to_string(); }
            cut.directing_rule_ko = format!("{} · 채팅 지시 반영({})", cut.directing_rule_ko, chat_instruction.trim());
            let (opt_p, score, loops) = evaluate_prompt_consistency_with_feedback(
                &format!("{action_joined} ({})", cut.directing_rule_ko),
                &anchors,
                &sc.location_name,
                &sc.mood,
                &sc.time_of_day,
                &cut.camera_rule,
                &prev_prompts,
            );
            cut.t2i_prompt = opt_p;
            cut.consistency_score = score;
            cut.refinement_loops_run = loops;
        }
        for sh in &mut sc.shots {
            if sh.retakes.len() >= SCENARIO_MAX_RETAKES { return Err("retake-limit"); }
            let active = sh.retakes.get(sh.active_retake_index).cloned().ok_or("missing-retake")?;
            let ver = sh.retakes.len();
            let cut_prompt = sc.cuts.iter().find(|c| c.id == sh.cut_id).map(|c| c.t2i_prompt.as_str()).unwrap_or(&action_joined);
            for r in &mut sh.retakes { r.adopted = false; }
            sh.retakes.push(ShotRetakeVersion {
                version_index: ver,
                seed: active.seed.wrapping_add((ver as u32).wrapping_mul(7919)),
                video_prompt: format!(
                    "[{} 디렉터 계획] {}, {}, {} | {}",
                    sh.generation_mode, sc.location_name, time_label_ko(&sc.time_of_day), mood_label_ko(&sc.mood), cut_prompt
                ),
                camera_motion: active.camera_motion,
                duration_sec: active.duration_sec,
                adopted: true,
            });
            sh.active_retake_index = ver;
        }
        if let Some(tone) = tone_profile {
            for b in &mut sc.beats {
                if b.tone_profile_id != tone.id {
                    b.tone_profile_id = tone.id.clone();
                    b.generated_prose = synthesize_beat_novel_prose(
                        &sc.location_name, &sc.time_of_day, &sc.mood, &b.summary, &sc.dialogues, tone,
                    );
                }
            }
        }
    }
    validate_graph_referential_integrity(&next).map_err(|_| "graph-invalid")?;
    Ok(ChatEditResult {
        graph: next,
        mutated_scene_number: target_num,
        untouched_scene_numbers: untouched,
        preserved_dialogue: true,
    })
}

pub(super) fn batch_generate_writer_beats(
    graph: &ScenarioNodeGraphDocument,
    tone: &ToneStyleProfile,
) -> ScenarioNodeGraphDocument {
    let mut next = graph.clone();
    for sc in &mut next.scenes {
        for b in &mut sc.beats {
            b.tone_profile_id = tone.id.clone();
            b.generated_prose = synthesize_beat_novel_prose(
                &sc.location_name, &sc.time_of_day, &sc.mood, &b.summary, &sc.dialogues, tone,
            );
        }
    }
    next
}

pub(super) fn batch_generate_conti_cuts(
    graph: &ScenarioNodeGraphDocument,
    camera_rule: Option<&str>,
    directing_rule_ko: Option<&str>,
    comfy_workflow_target: Option<&str>,
) -> ScenarioNodeGraphDocument {
    let mut next = graph.clone();
    let mut prev_prompts = Vec::new();
    for sc in &mut next.scenes {
        let anchors: Vec<String> = graph
            .characters
            .iter()
            .filter(|c| sc.character_ids.contains(&c.id))
            .map(|c| format!("{}[seed:{}]", c.name, c.consistency_seed))
            .collect();
        let action_joined = sc.action_lines.join(" ");
        for cut in &mut sc.cuts {
            if let Some(cam) = camera_rule { cut.camera_rule = cam.to_string(); }
            if let Some(dir) = directing_rule_ko.map(str::trim).filter(|s| !s.is_empty()) {
                cut.directing_rule_ko = dir.to_string();
            }
            if let Some(tgt) = comfy_workflow_target { cut.comfy_workflow_target = tgt.to_string(); }
            let (opt_p, score, loops) = evaluate_prompt_consistency_with_feedback(
                &format!("{action_joined} ({})", cut.directing_rule_ko),
                &anchors, &sc.location_name, &sc.mood, &sc.time_of_day, &cut.camera_rule, &prev_prompts,
            );
            prev_prompts.push(opt_p.clone());
            cut.t2i_prompt = opt_p;
            cut.consistency_score = score;
            cut.refinement_loops_run = loops;
        }
    }
    next
}

pub(super) fn append_shot_retake(
    graph: &ScenarioNodeGraphDocument,
    shot_id: &str,
    variation_note_ko: Option<&str>,
) -> Result<ScenarioNodeGraphDocument, &'static str> {
    let mut next = graph.clone();
    let mut found = false;
    for sc in &mut next.scenes {
        for sh in &mut sc.shots {
            if sh.id != shot_id { continue; }
            found = true;
            if sh.retakes.len() >= SCENARIO_MAX_RETAKES { return Err("retake-limit"); }
            let next_idx = sh.retakes.len();
            let base = sh.retakes.get(sh.active_retake_index).or_else(|| sh.retakes.first()).cloned().ok_or("missing-retake")?;
            let suffix = match variation_note_ko.map(str::trim).filter(|s| !s.is_empty()) {
                Some(note) => format!(" · 리테이크 연출({note})"),
                None => format!(" · 리테이크 테이크 #{}", next_idx + 1),
            };
            for r in &mut sh.retakes { r.adopted = false; }
            sh.retakes.push(ShotRetakeVersion {
                version_index: next_idx,
                seed: base.seed.wrapping_add((next_idx as u32).wrapping_mul(7919)),
                video_prompt: format!("{}{}", base.video_prompt, suffix),
                camera_motion: base.camera_motion,
                duration_sec: base.duration_sec,
                adopted: true,
            });
            sh.active_retake_index = next_idx;
        }
    }
    if !found { return Err("missing-shot"); }
    Ok(next)
}

pub(super) fn select_shot_retake(
    graph: &ScenarioNodeGraphDocument,
    shot_id: &str,
    version_index: usize,
) -> Result<ScenarioNodeGraphDocument, &'static str> {
    let mut next = graph.clone();
    let mut found = false;
    for sc in &mut next.scenes {
        for sh in &mut sc.shots {
            if sh.id != shot_id { continue; }
            found = true;
            if version_index >= sh.retakes.len() { return Err("bad-retake-index"); }
            sh.active_retake_index = version_index;
            for (idx, r) in sh.retakes.iter_mut().enumerate() { r.adopted = idx == version_index; }
        }
    }
    if !found { return Err("missing-shot"); }
    Ok(next)
}

pub(super) fn compute_yield_metrics(graph: &ScenarioNodeGraphDocument) -> Value {
    let (mut total, mut adopted) = (0usize, 0usize);
    for sc in &graph.scenes {
        for sh in &sc.shots {
            total += sh.retakes.len();
            adopted += sh.retakes.iter().filter(|r| r.adopted).count();
        }
    }
    let ratio = if total > 0 { adopted as f64 / total as f64 } else { 0.0 };
    json!({
        "totalPlannedTakes": total,
        "adoptedPlans": adopted,
        "yieldRatio": round_decimals(ratio, 4),
        "yieldPercent": round_decimals(ratio * 100.0, 1),
    })
}
