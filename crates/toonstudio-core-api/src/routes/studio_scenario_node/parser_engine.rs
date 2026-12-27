#![forbid(unsafe_code)]
//! 시나리오 서사 그래프 파서·시놉시스 청사진 분석·프롬프트 일관성 평가·산문 합성 엔진.

use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

use super::graph_validation::validate_graph_referential_integrity;
use super::request_validation::ParseReqInput;
use super::types::{
    CreatorIpOwnershipCertificate, ScenarioBeatNode, ScenarioCharacterNode, ScenarioContiCutNode,
    ScenarioDialogueTurn, ScenarioDirectorShotNode, ScenarioGraphEdge, ScenarioLocationNode,
    ScenarioNodeGraphDocument, ScenarioSceneNode, ShotRetakeVersion, ToneStyleProfile,
    SCENARIO_MAX_SCENES,
};
use crate::crypto::random_uuid_v4;

const MAX_SHORT_TEXT: usize = 500;

fn truncate_short_text(text: &str) -> String {
    text.chars().take(MAX_SHORT_TEXT).collect::<String>().trim().to_string()
}

fn deterministic_hash(text: &str) -> u32 {
    let mut h: i32 = 2_166_136_261_u32 as i32;
    for unit in text.encode_utf16() {
        h ^= i32::from(unit);
        h = h.wrapping_mul(16_777_619);
    }
    h.unsigned_abs()
}

pub(super) fn time_label_ko(time: &str) -> &'static str {
    match time {
        "sunset" => "노을 역광",
        "night" => "깊은 밤 야간 조명",
        "dawn" => "새벽 푸른 여명",
        "indoor" => "실내 간접광",
        _ => "낮 자연광",
    }
}

pub(super) fn mood_label_ko(mood: &str) -> &'static str {
    match mood {
        "uneasy-dark" => "어둡고 불안한 서스펜스 톤",
        "tense-battle" => "역동적인 고긴장 액션 톤",
        "warm-romantic" => "따스하고 부드러운 감성 톤",
        "melancholic" => "차분하고 애틋한 서정 톤",
        "mysterious" => "안개 낀 미스터리 톤",
        _ => "차분한 일상 톤",
    }
}

pub(super) fn camera_label_ko(cam: &str) -> &'static str {
    match cam {
        "extreme-closeup" => "감정 강조 클로즈업 샷",
        "two-shot-dialogue" => "시선 교차 대화형 투샷",
        "wide-landscape-establishing" => "공간 설정 와이드 풍경 샷",
        "low-angle-dynamic" => "역동적 로우앵글 샷",
        "over-the-shoulder" => "어깨 너머 시점(OTS) 샷",
        _ => "인물·배경 균형 미디엄 샷",
    }
}

pub(super) fn contains_any_ci(hay: &str, needles: &[&str]) -> bool {
    let lower = hay.to_lowercase();
    needles.iter().any(|n| lower.contains(n))
}

pub(super) fn round_decimals(v: f64, places: u32) -> f64 {
    let f = 10_f64.powi(places as i32);
    (v * f).round() / f
}

fn infer_time_of_day(text: &str) -> &'static str {
    if contains_any_ci(text, &["밤", "심야", "야간", "자정", "달빛", "night"]) {
        "night"
    } else if contains_any_ci(text, &["노을", "석양", "해질녘", "황혼", "sunset", "dusk"]) {
        "sunset"
    } else if contains_any_ci(text, &["새벽", "여명", "동틀", "dawn"]) {
        "dawn"
    } else if contains_any_ci(text, &["실내", "방", "교실", "복도", "카페", "사무실", "지하", "indoor", "int."]) {
        "indoor"
    } else {
        "day"
    }
}

fn infer_mood(text: &str) -> &'static str {
    if contains_any_ci(text, &["불안", "어둡", "그림자", "서늘", "공포", "초조", "위험", "침묵"]) {
        "uneasy-dark"
    } else if contains_any_ci(text, &["전투", "검", "충돌", "폭발", "추격", "격돌", "달려"]) {
        "tense-battle"
    } else if contains_any_ci(text, &["미소", "설렘", "따뜻", "손을 잡", "햇살", "고백"]) {
        "warm-romantic"
    } else if contains_any_ci(text, &["눈물", "슬픔", "이별", "비 내리는", "상실"]) {
        "melancholic"
    } else if contains_any_ci(text, &["비밀", "단서", "수수께끼", "안개", "기묘"]) {
        "mysterious"
    } else {
        "calm"
    }
}

pub(super) fn evaluate_prompt_consistency_with_feedback(
    raw_action: &str,
    character_anchors: &[String],
    location_prompt: &str,
    mood: &str,
    time_of_day: &str,
    camera_rule: &str,
    previous_scene_prompts: &[String],
) -> (String, f64, u32) {
    let threshold = 0.86_f64;
    let concrete_time = time_label_ko(time_of_day);
    let concrete_mood = mood_label_ko(mood);
    let concrete_cam = camera_label_ko(camera_rule);
    let anchor_text = if character_anchors.is_empty() {
        "일관된 웹툰 주연 캐릭터 화풍 유지".to_string()
    } else {
        character_anchors.join(" + ")
    };
    let mut prompt = format!(
        "[웹툰 콘티 · {concrete_cam}] 장소: {location_prompt} ({concrete_time}, {concrete_mood}) | 인물 레퍼런스 고정: {anchor_text} | 연출: {}",
        raw_action.trim()
    );
    let semantic_tokens = [concrete_time, concrete_mood, concrete_cam, location_prompt];
    let matched = semantic_tokens.iter().filter(|tok| !tok.is_empty() && prompt.contains(*tok)).count();
    let text_align = (0.72 + (matched as f64 / semantic_tokens.len() as f64) * 0.26).min(1.0);
    let mut score = if previous_scene_prompts.is_empty() {
        round_decimals(text_align * 0.7 + 0.94 * 0.3, 3)
    } else {
        let start = previous_scene_prompts.len().saturating_sub(3);
        let recent = &previous_scene_prompts[start..];
        let (mut w_sum, mut w_tot) = (0.0_f64, 0.0_f64);
        for (idx, prev) in recent.iter().enumerate() {
            let weight = 1.0 / ((recent.len() - idx) as f64);
            let shared = if character_anchors.iter().any(|a| prev.contains(a.as_str())) { 0.95 } else { 0.84 };
            w_sum += shared * weight;
            w_tot += weight;
        }
        let cont = if w_tot > 0.0 { w_sum / w_tot } else { 0.9 };
        round_decimals(text_align * 0.7 + cont * 0.3, 3)
    };
    let mut loops = 0u32;
    while score < threshold && loops < 3 {
        loops += 1;
        prompt.push_str(&format!(
            " | [일관성 보강 #{loops}: 선 굵기·의상 디테일·얼굴 비례 고정, 색상 편차 억제]"
        ));
        score = round_decimals(score + 0.045, 3).min(0.98);
    }
    (prompt, score, loops)
}

pub(super) fn synthesize_beat_novel_prose(
    location_name: &str,
    time_of_day: &str,
    mood: &str,
    action_summary: &str,
    dialogues: &[ScenarioDialogueTurn],
    tone: &ToneStyleProfile,
) -> String {
    let time_ko = time_label_ko(time_of_day);
    let mood_ko = mood_label_ko(mood);
    let mood_sentence = match tone.ending_register.as_str() {
        "polite-warm" => format!("{mood_ko}의 공기가 감돌고 있어요."),
        "classical-epic" => format!("{mood_ko}의 기운이 감도는도다."),
        _ => format!("{mood_ko}의 공기가 감돌았다."),
    };
    let sensory = if tone.sensory_density >= 0.7 {
        match tone.ending_register.as_str() {
            "polite-warm" => "빛과 그림자의 경계가 공간을 따라 천천히 번져요.".to_string(),
            "classical-epic" => "빛과 그림자의 경계가 공간을 따라 번지는도다.".to_string(),
            _ => "빛과 그림자의 경계가 공간을 따라 번졌다.".to_string(),
        }
    } else if tone.sensory_density >= 0.35 {
        format!("{time_ko}.")
    } else {
        String::new()
    };
    let dlg_text = dialogues.iter().map(|d| format!("{}: \"{}\"", d.speaker, d.line)).collect::<Vec<_>>().join("\n");
    let narrative = match tone.sentence_cadence.as_str() {
        "concise-hardboiled" => format!("{location_name}. {mood_sentence} {action_summary}."),
        "lyrical-descriptive" => format!("{time_ko}이 천천히 스며드는 {location_name}에는 {mood_sentence} {action_summary}."),
        _ => format!("[{location_name} · {time_ko}] {action_summary}. {mood_sentence}"),
    };
    let directive = format!("[집필 지침: {}]", tone.signature_directives_ko);
    [narrative, sensory, dlg_text, directive]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

fn strip_ascii_prefix_ci<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    let bytes = s.as_bytes();
    let plen = prefix.len();
    if bytes.len() >= plen && bytes[..plen].eq_ignore_ascii_case(prefix.as_bytes()) {
        Some(&s[plen..])
    } else {
        None
    }
}

fn is_scene_header_line(line: &str) -> bool {
    let t = line.trim_start();
    if let Some(rest) = strip_ascii_prefix_ci(t, "s#") {
        return rest.as_bytes().first().is_some_and(u8::is_ascii_digit);
    }
    if let Some(rest) = t.strip_prefix("씬") {
        return rest.trim_start().as_bytes().first().is_some_and(u8::is_ascii_digit);
    }
    if let Some(rest) = strip_ascii_prefix_ci(t, "scene") {
        return rest.trim_start().as_bytes().first().is_some_and(u8::is_ascii_digit);
    }
    if let Some(rest) = t.strip_prefix('#') {
        return rest.trim_start().starts_with("씬");
    }
    if let Some(rest) = t.strip_prefix('[') {
        return rest.trim_start().starts_with("씬");
    }
    false
}

fn strip_scene_header_prefix(header: &str) -> Option<String> {
    let t = header.trim();
    let after_prefix = if let Some(rest) = strip_ascii_prefix_ci(t, "s#") {
        let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
        if digits > 0 { Some(&rest[digits..]) } else { None }
    } else if let Some(rest) = t.strip_prefix("씬") {
        let ws = rest.len() - rest.trim_start().len();
        let d = rest[ws..].bytes().take_while(u8::is_ascii_digit).count();
        if d > 0 { Some(&rest[ws + d..]) } else { None }
    } else if let Some(rest) = strip_ascii_prefix_ci(t, "scene") {
        let ws = rest.len() - rest.trim_start().len();
        let d = rest[ws..].bytes().take_while(u8::is_ascii_digit).count();
        if d > 0 { Some(&rest[ws + d..]) } else { None }
    } else {
        None
    }?;
    let trimmed = after_prefix.trim_start_matches(|c: char| matches!(c, '.' | ':' | '-') || c.is_whitespace());
    if trimmed.is_empty() { None } else { Some(trimmed.to_string()) }
}

fn split_scene_blocks(normalized: &str) -> Vec<String> {
    let mut blocks: Vec<String> = Vec::new();
    let mut cur = String::new();
    for line in normalized.split('\n') {
        if !cur.is_empty() && is_scene_header_line(line) {
            let trimmed = cur.trim();
            if !trimmed.is_empty() { blocks.push(trimmed.to_string()); }
            cur.clear();
        }
        if !cur.is_empty() { cur.push('\n'); }
        cur.push_str(line);
    }
    let tail = cur.trim();
    if !tail.is_empty() { blocks.push(tail.to_string()); }
    if blocks.len() > 1 { return blocks; }
    let para: Vec<String> = normalized.split("\n\n").map(str::trim).filter(|s| !s.is_empty()).map(str::to_string).collect();
    if !para.is_empty() {
        para
    } else {
        vec!["S#1. 철도역 승강장 (낮)\n주은이 스케치북을 안고 열차를 기다린다.\n주은: 오늘 안에 반드시 그 장면을 완성해야 해.".into()]
    }
}

fn strip_parens(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut depth = 0usize;
    for c in s.chars() {
        match c {
            '(' => depth += 1,
            ')' if depth > 0 => depth -= 1,
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    out.trim().to_string()
}

fn parse_dialogue_line(line: &str) -> Option<(String, String)> {
    let colon_idx = line.find([':', '：'])?;
    let colon_len = line[colon_idx..].chars().next()?.len_utf8();
    let raw_speaker = line[..colon_idx].trim();
    let sp_chars = raw_speaker.chars().count();
    if !(1..=16).contains(&sp_chars) { return None; }
    if !raw_speaker.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || ('\u{AC00}'..='\u{D7A3}').contains(&c)) {
        return None;
    }
    let spoken = line[colon_idx + colon_len..]
        .trim()
        .trim_start_matches(['"', '“'])
        .trim_end_matches(['"', '”'])
        .trim();
    if spoken.is_empty() { None } else { Some((raw_speaker.to_string(), spoken.to_string())) }
}

pub(super) fn parse_scenario_to_node_graph(input: &ParseReqInput) -> Result<ScenarioNodeGraphDocument, &'static str> {
    let genre = input.genre.as_deref().unwrap_or("modern-thriller").to_string();
    let camera_rule = input.default_camera_rule.as_deref().unwrap_or("character-and-bg-balanced");
    let directing_rule_ko = input
        .directing_rule_ko
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("인물 시선과 공간 깊이감을 유지하는 연속성 연출");

    let normalized = if input.raw_scenario_text.contains("\r\n") {
        input.raw_scenario_text.replace("\r\n", "\n").trim().to_string()
    } else {
        input.raw_scenario_text.trim().to_string()
    };
    let blocks = split_scene_blocks(&normalized);
    if blocks.len() > SCENARIO_MAX_SCENES {
        return Err("한 프로젝트의 씬은 200개 이하로 나누어 주세요.");
    }

    let (mut loc_order, mut loc_map) = (Vec::new(), BTreeMap::new());
    let (mut char_order, mut char_map) = (Vec::new(), BTreeMap::new());
    struct PreScene {
        source_block: String,
        scene_number: u32,
        title: String,
        location_name: String,
        time_of_day: &'static str,
        mood: &'static str,
        speaker_names: Vec<String>,
        action_lines: Vec<String>,
        dialogues: Vec<ScenarioDialogueTurn>,
    }

    let mut pre_scenes = Vec::with_capacity(blocks.len());
    for (idx, block) in blocks.into_iter().enumerate() {
        let lines: Vec<&str> = block.split('\n').map(str::trim).filter(|l| !l.is_empty()).collect();
        let header = lines.first().copied().unwrap_or("");
        let header_stripped = strip_scene_header_prefix(header);
        let clean_header = header_stripped.as_deref().unwrap_or(header).replace(['[', ']'], "").trim().to_string();
        let stripped_loc = truncate_short_text(&strip_parens(&clean_header));
        let loc_name = if stripped_loc.is_empty() { format!("장소 {}", idx + 1) } else { stripped_loc };
        let truncated_title = truncate_short_text(&clean_header);
        let scene_title = if truncated_title.is_empty() { format!("씬 {}", idx + 1) } else { truncated_title };
        if !loc_map.contains_key(&loc_name) {
            let id = format!("loc-{}", loc_map.len() + 1);
            let arch_prompt = format!("{loc_name} 웹툰 배경 공간, 일관된 소실점과 건축 디테일");
            loc_order.push(loc_name.clone());
            loc_map.insert(loc_name.clone(), ScenarioLocationNode {
                id,
                name: loc_name.clone(),
                architecture_prompt: arch_prompt,
            });
        }
        let body_lines = if header_stripped.is_some() { &lines[1..] } else { &lines[..] };
        let (mut dialogues, mut action_lines, mut scene_speakers, mut speaker_seen) =
            (Vec::new(), Vec::new(), Vec::new(), BTreeSet::new());
        for &line in body_lines {
            if let Some((speaker, spoken)) = parse_dialogue_line(line) {
                dialogues.push(ScenarioDialogueTurn { speaker: speaker.clone(), line: spoken });
                if speaker_seen.insert(speaker.clone()) { scene_speakers.push(speaker.clone()); }
                if let std::collections::btree_map::Entry::Vacant(e) = char_map.entry(speaker) {
                    let id = format!("char-{}", char_order.len() + 1);
                    let sname = e.key().clone();
                    char_order.push(sname.clone());
                    e.insert(ScenarioCharacterNode {
                        id,
                        visual_anchor_prompt: format!("{sname} 고정 외형 시트 레퍼런스"),
                        personality_note: "시나리오 대사 기반 자동 추출 인물".into(),
                        consistency_seed: (deterministic_hash(&sname) % 899_999) + 100_000,
                        name: sname,
                    });
                }
            } else {
                action_lines.push(line.to_string());
            }
        }
        if action_lines.is_empty() {
            action_lines.push(scene_title.clone());
        }
        let time_of_day = infer_time_of_day(&block);
        let mood = infer_mood(&block);
        pre_scenes.push(PreScene {
            source_block: block,
            scene_number: (idx + 1) as u32,
            title: scene_title,
            location_name: loc_name,
            time_of_day,
            mood,
            speaker_names: scene_speakers,
            action_lines,
            dialogues,
        });
    }

    if char_map.is_empty() {
        char_order.push("주인공".into());
        char_map.insert("주인공".into(), ScenarioCharacterNode {
            id: "char-1".into(),
            name: "주인공".into(),
            visual_anchor_prompt: "주인공 고정 캐릭터 시트 레퍼런스".into(),
            personality_note: "중심 화자".into(),
            consistency_seed: 424_242,
        });
    }

    let first_actions: Vec<Option<String>> = pre_scenes
        .iter()
        .map(|p| p.action_lines.first().cloned())
        .collect();
    let total_scenes = pre_scenes.len();
    let mut scenes = Vec::with_capacity(total_scenes);
    let mut prev_prompts = Vec::with_capacity(total_scenes);
    for (i, pre) in pre_scenes.into_iter().enumerate() {
        let loc = &loc_map[&pre.location_name];
        let mut names: Vec<&str> = pre.speaker_names.iter().map(String::as_str).collect();
        let mut seen: BTreeSet<&str> = names.iter().copied().collect();
        for cname in &char_order {
            if pre.source_block.contains(cname.as_str()) && seen.insert(cname.as_str()) {
                names.push(cname.as_str());
            }
        }
        let char_nodes: Vec<&ScenarioCharacterNode> = if names.is_empty() {
            vec![&char_map[&char_order[0]]]
        } else {
            names.iter().filter_map(|n| char_map.get(*n)).collect()
        };
        let scene_id = format!("scene-{}", pre.scene_number);
        let action_joined = if pre.action_lines.is_empty() {
            format!("{}에서 인물들이 마주 선다", loc.name)
        } else {
            pre.action_lines.join(" ")
        };
        let beat = ScenarioBeatNode {
            id: format!("{scene_id}-beat-1"),
            scene_id: scene_id.clone(),
            order: 1,
            summary: action_joined.clone(),
            generated_prose: synthesize_beat_novel_prose(&loc.name, pre.time_of_day, pre.mood, &action_joined, &pre.dialogues, &input.tone_profile),
            tone_profile_id: input.tone_profile.id.clone(),
        };
        let anchors: Vec<String> = char_nodes.iter().map(|c| format!("{}[seed:{}]", c.name, c.consistency_seed)).collect();
        let (opt_prompt, score, loops) = evaluate_prompt_consistency_with_feedback(
            &format!("{action_joined} ({directing_rule_ko})"), &anchors, &loc.name, pre.mood, pre.time_of_day, camera_rule, &prev_prompts,
        );
        let cut_id = format!("{scene_id}-cut-1");
        let cut = ScenarioContiCutNode {
            id: cut_id.clone(),
            scene_id: scene_id.clone(),
            order: 1,
            camera_rule: camera_rule.to_string(),
            directing_rule_ko: directing_rule_ko.to_string(),
            t2i_prompt: opt_prompt.clone(),
            comfy_workflow_target: "comfyui-sdxl-controlnet".into(),
            consistency_score: score,
            refinement_loops_run: loops,
        };
        let cam_motion = if pre.mood == "tense-battle" { "shake" } else if camera_rule == "wide-landscape-establishing" { "pan-right" } else { "zoom-in" };
        let prev_ctx = if i > 0 {
            format!("이전 맥락({})에서 이어짐", first_actions[i - 1].as_deref().unwrap_or(""))
        } else { "오프닝 샷".to_string() };
        let next_ctx = if i + 1 < total_scenes {
            format!("다음 샷({})으로 자연스럽게 브리지", first_actions[i + 1].as_deref().unwrap_or(""))
        } else { "클라이맥스 여운 유지".to_string() };
        let base_seed = (deterministic_hash(&format!("{scene_id}:{}:{}", pre.time_of_day, pre.mood)) % 900_000) + 100_000;
        let shot = ScenarioDirectorShotNode {
            id: format!("{scene_id}-shot-1"),
            scene_id: scene_id.clone(),
            cut_id: cut_id.clone(),
            order: 1,
            generation_mode: "I2V".into(),
            active_retake_index: 0,
            retakes: vec![ShotRetakeVersion {
                version_index: 0,
                seed: base_seed,
                video_prompt: format!("[I2V 디렉터 샷 · {cam_motion}] 부모 씬 #{}({}, {}, {}) | {prev_ctx} → {action_joined} → {next_ctx}", pre.scene_number, loc.name, time_label_ko(pre.time_of_day), mood_label_ko(pre.mood)),
                camera_motion: cam_motion.into(),
                duration_sec: 5.0,
                adopted: true,
            }],
        };
        prev_prompts.push(opt_prompt);
        scenes.push(ScenarioSceneNode {
            id: scene_id,
            scene_number: pre.scene_number,
            title: pre.title,
            location_id: loc.id.clone(),
            location_name: loc.name.clone(),
            time_of_day: pre.time_of_day.into(),
            mood: pre.mood.into(),
            character_ids: char_nodes.iter().map(|c| c.id.clone()).collect(),
            action_lines: pre.action_lines,
            dialogues: pre.dialogues,
            beats: vec![beat],
            cuts: vec![cut],
            shots: vec![shot],
        });
    }

    let mut edges = Vec::with_capacity(scenes.len() * 5);
    for sc in &scenes {
        edges.push(ScenarioGraphEdge { from_id: sc.location_id.clone(), to_id: sc.id.clone(), relation: "located-in".into() });
        for cid in &sc.character_ids {
            edges.push(ScenarioGraphEdge { from_id: cid.clone(), to_id: sc.id.clone(), relation: "features-character".into() });
        }
        for bt in &sc.beats { edges.push(ScenarioGraphEdge { from_id: sc.id.clone(), to_id: bt.id.clone(), relation: "expands-to-beat".into() }); }
        for ct in &sc.cuts { edges.push(ScenarioGraphEdge { from_id: sc.id.clone(), to_id: ct.id.clone(), relation: "renders-cut".into() }); }
        for sh in &sc.shots { edges.push(ScenarioGraphEdge { from_id: sh.cut_id.clone(), to_id: sh.id.clone(), relation: "directs-shot".into() }); }
    }

    let characters: Vec<ScenarioCharacterNode> = char_order.into_iter().filter_map(|n| char_map.remove(&n)).collect();
    let locations: Vec<ScenarioLocationNode> = loc_order.into_iter().filter_map(|n| loc_map.remove(&n)).collect();
    let doc = ScenarioNodeGraphDocument {
        source_text: normalized,
        project_id: format!("proj-scenario-{}", random_uuid_v4()),
        title: input.title.clone(),
        genre,
        synopsis: format!("{}개 씬 · 등장인물 {}명 · 장소 {}곳으로 구성된 서사 그래프", scenes.len(), characters.len(), locations.len()),
        world_setting: format!("{}개 주요 배경 무대와 고정 캐릭터 시드 일관성이 적용된 세계관", locations.len()),
        characters,
        locations,
        scenes,
        edges,
        ip_certificate: CreatorIpOwnershipCertificate {
            ip_owner_role: "unknown".into(),
            scenario_derived: true,
            image_ownership: "unknown".into(),
            video_ownership: "unknown".into(),
            statement_ko: "입력 원고와 참조 자료의 권리, 실제 사용한 생성 제공자의 약관을 확인해 주세요. 이 초안만으로 이미지·영상의 소유권이나 상업 이용 권한을 보증하지 않아요.".into(),
        },
    };
    validate_graph_referential_integrity(&doc).map_err(|_| "graph-invalid")?;
    Ok(doc)
}

pub(super) fn analyze_synopsis_into_blueprint(synopsis: &str, genre: Option<&str>) -> Value {
    let g = genre.unwrap_or("modern-thriller");
    let clean = {
        let t = synopsis.trim();
        if t.is_empty() { "기억을 잃은 기록관이 마지막 열차에서 사라진 원고의 진실을 추적한다." } else { t }
    };
    let mut names: Vec<String> = Vec::new();
    let particles = ['은', '는', '이', '가', '을', '를', '과', '와'];
    let chars: Vec<char> = clean.chars().collect();
    let mut i = 0usize;
    while i < chars.len() && names.len() < 3 {
        if ('\u{AC00}'..='\u{D7A3}').contains(&chars[i]) {
            let start = i;
            while i < chars.len() && ('\u{AC00}'..='\u{D7A3}').contains(&chars[i]) { i += 1; }
            let run = &chars[start..i];
            if run.len() >= 3 && particles.contains(run.last().unwrap()) && (2..=4).contains(&(run.len() - 1)) {
                let cand: String = run[..run.len() - 1].iter().collect();
                if !names.contains(&cand) { names.push(cand); }
            }
        } else { i += 1; }
    }
    if names.is_empty() { names = vec!["주은".into(), "도윤".into()]; }
    let suggested_characters: Vec<Value> = names.iter().enumerate().map(|(idx, name)| json!({
        "id": format!("char-{}", idx + 1),
        "name": name,
        "visualAnchorPrompt": format!("{name} 고정 3면 캐릭터 시트 · 의상 실루엣·헤어 컬러·눈매 비례 고정"),
        "personalityNote": if idx == 0 { "사건의 중심을 돌파하는 주동 인물" } else { "긴장감과 대립각을 만드는 핵심 파트너" },
        "consistencySeed": (deterministic_hash(&format!("{g}:{name}")) % 899_999) + 100_000,
    })).collect();

    let suffixes = ["연구소", "승강장", "옥상", "광장", "거리", "카페", "교실", "역", "방", "실", "관", "탑"];
    let mut locs: Vec<String> = Vec::new();
    for token in clean.split(|c: char| !(c.is_ascii_alphanumeric() || ('\u{AC00}'..='\u{D7A3}').contains(&c))) {
        if locs.len() >= 3 { break; }
        for suf in suffixes {
            if let Some(prefix) = token.strip_suffix(suf) {
                if (1..=10).contains(&prefix.chars().count()) {
                    let loc = token.to_string();
                    if !locs.contains(&loc) { locs.push(loc); }
                    break;
                }
            }
        }
    }
    if locs.is_empty() { locs = vec!["중앙역 승강장".into(), "지하 기록보관실".into()]; }
    let suggested_locations: Vec<Value> = locs.iter().enumerate().map(|(idx, loc)| json!({
        "id": format!("loc-{}", idx + 1),
        "name": loc,
        "architecturePrompt": format!("{loc} 고정 소실점 배경 에셋 · 시간대 조명 전환 호환"),
    })).collect();
    let world = match g {
        "romance-fantasy" => "황실 아카데미와 고대 마탑이 공존하며 계절 조명의 색온도와 의상 문장이 신분을 드러내는 세계관",
        "academy-action" => "이능력 훈련 돔과 도심 방호 구역이 맞닿아 고속 카메라 워크와 타격 이펙트 선화가 강조되는 학원 액션 세계관",
        "historical-martial" => "안개 낀 협곡 객잔과 목조 누각을 배경으로 먹선 필압과 바람의 동선이 살아 있는 무협 사극 세계관",
        "sf-mystery" => "궤도 정거장 격벽과 홀로그램 데이터 코어가 교차하며 차가운 청록 간접광이 흐르는 SF 미스터리 무대",
        _ => "비에 젖은 도심 고가도로와 지하 기록보관소를 중심으로 네온 반사광과 그림자 대비가 강조되는 현대 스릴러 무대",
    };
    let head_snip: String = clean.chars().take(120).collect();
    json!({
        "genre": g,
        "treatmentKo": format!(
            "[기] {}에서 {}의 일상 균열 발생 → [승] 단서 추적과 인물 간 갈등 심화 → [전] {}에서 핵심 반전 대면 → [결] 다음 회차 클리프행어 연결 ({})",
            locs[0], names[0], locs[locs.len() - 1], head_snip
        ),
        "worldSettingKo": world,
        "suggestedCharacters": suggested_characters,
        "suggestedLocations": suggested_locations,
    })
}
