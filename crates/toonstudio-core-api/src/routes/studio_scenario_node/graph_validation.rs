#![forbid(unsafe_code)]
//! 시나리오 그래프 문서 엄격 파서 및 노드·엣지 참조 무결성 검증기.

use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

use super::types::{
    check_allowed, invalid_input, is_scenario_id, req_enum, req_id, req_str, req_u64,
    CreatorIpOwnershipCertificate, ScenarioBeatNode, ScenarioCharacterNode, ScenarioContiCutNode,
    ScenarioDialogueTurn, ScenarioDirectorShotNode, ScenarioGraphEdge, ScenarioLocationNode,
    ScenarioNodeGraphDocument, ScenarioSceneNode, ShotRetakeVersion, CAMERAS, CAMERA_MOTIONS,
    COMFY_TARGETS, GENRES, MOODS, SCENARIO_GRAPH_MAX_BYTES, SCENARIO_MAX_NODES,
    SCENARIO_MAX_RETAKES, SCENARIO_MAX_SCENES, TIMES_OF_DAY,
};
use crate::security_middleware::ApiError;

pub(super) fn parse_graph_document(val: &Value) -> Result<ScenarioNodeGraphDocument, ApiError> {
    let obj = val.as_object().ok_or_else(|| invalid_input("시나리오 그래프 객체를 확인해 주세요."))?;
    check_allowed(
        obj,
        &[
            "sourceText", "projectId", "title", "genre", "synopsis", "worldSetting",
            "characters", "locations", "scenes", "edges", "ipCertificate",
        ],
    )?;
    let serialized_len = serde_json::to_vec(val).map(|b| b.len()).unwrap_or(usize::MAX);
    if serialized_len > SCENARIO_GRAPH_MAX_BYTES {
        return Err(invalid_input("시나리오 그래프는 UTF-8 512KiB 이하로 저장해 주세요."));
    }
    let source_text = req_str(obj, "sourceText", 0, 250_000)?.to_string();
    let project_id = req_id(obj, "projectId")?.to_string();
    let title = req_str(obj, "title", 1, 120)?.to_string();
    let genre = req_enum(obj, "genre", GENRES)?.to_string();
    let synopsis = req_str(obj, "synopsis", 0, 20_000)?.to_string();
    let world_setting = req_str(obj, "worldSetting", 0, 20_000)?.to_string();

    let chars_raw = obj.get("characters").and_then(Value::as_array)
        .filter(|a| (1..=200).contains(&a.len()))
        .ok_or_else(|| invalid_input("등장인물 목록을 확인해 주세요."))?;
    let mut characters = Vec::with_capacity(chars_raw.len());
    for item in chars_raw {
        let co = item.as_object().ok_or_else(|| invalid_input("등장인물 항목이 올바르지 않아요."))?;
        check_allowed(co, &["id", "name", "visualAnchorPrompt", "personalityNote", "consistencySeed"])?;
        characters.push(ScenarioCharacterNode {
            id: req_id(co, "id")?.to_string(),
            name: req_str(co, "name", 1, 120)?.to_string(),
            visual_anchor_prompt: req_str(co, "visualAnchorPrompt", 0, 4_000)?.to_string(),
            personality_note: req_str(co, "personalityNote", 0, 2_000)?.to_string(),
            consistency_seed: req_u64(co, "consistencySeed", 0, u64::from(u32::MAX))? as u32,
        });
    }

    let locs_raw = obj.get("locations").and_then(Value::as_array)
        .filter(|a| (1..=SCENARIO_MAX_SCENES).contains(&a.len()))
        .ok_or_else(|| invalid_input("장소 목록을 확인해 주세요."))?;
    let mut locations = Vec::with_capacity(locs_raw.len());
    for item in locs_raw {
        let lo = item.as_object().ok_or_else(|| invalid_input("장소 항목이 올바르지 않아요."))?;
        check_allowed(lo, &["id", "name", "architecturePrompt"])?;
        locations.push(ScenarioLocationNode {
            id: req_id(lo, "id")?.to_string(),
            name: req_str(lo, "name", 1, 500)?.to_string(),
            architecture_prompt: req_str(lo, "architecturePrompt", 0, 4_000)?.to_string(),
        });
    }

    let scenes_raw = obj.get("scenes").and_then(Value::as_array)
        .filter(|a| (1..=SCENARIO_MAX_SCENES).contains(&a.len()))
        .ok_or_else(|| invalid_input("씬 목록을 확인해 주세요."))?;
    let mut scenes = Vec::with_capacity(scenes_raw.len());
    for item in scenes_raw {
        scenes.push(parse_scene(item)?);
    }

    let edges_raw = obj.get("edges").and_then(Value::as_array)
        .filter(|a| a.len() <= 10_000)
        .ok_or_else(|| invalid_input("엣지 목록을 확인해 주세요."))?;
    let mut edges = Vec::with_capacity(edges_raw.len());
    for item in edges_raw {
        let eo = item.as_object().ok_or_else(|| invalid_input("엣지 항목이 올바르지 않아요."))?;
        check_allowed(eo, &["fromId", "toId", "relation"])?;
        edges.push(ScenarioGraphEdge {
            from_id: req_id(eo, "fromId")?.to_string(),
            to_id: req_id(eo, "toId")?.to_string(),
            relation: req_enum(
                eo,
                "relation",
                &["located-in", "features-character", "expands-to-beat", "renders-cut", "directs-shot"],
            )?
            .to_string(),
        });
    }

    let ip_obj = obj.get("ipCertificate").and_then(Value::as_object)
        .ok_or_else(|| invalid_input("IP 소유권 증서 필드를 확인해 주세요."))?;
    check_allowed(ip_obj, &["ipOwnerRole", "scenarioDerived", "imageOwnership", "videoOwnership", "statementKo"])?;
    if ip_obj.get("ipOwnerRole").and_then(Value::as_str) != Some("unknown")
        || ip_obj.get("scenarioDerived").and_then(Value::as_bool) != Some(true)
        || ip_obj.get("imageOwnership").and_then(Value::as_str) != Some("unknown")
        || ip_obj.get("videoOwnership").and_then(Value::as_str) != Some("unknown")
    {
        return Err(invalid_input("IP 소유권 증서 값이 올바르지 않아요."));
    }
    let ip_certificate = CreatorIpOwnershipCertificate {
        ip_owner_role: "unknown".into(),
        scenario_derived: true,
        image_ownership: "unknown".into(),
        video_ownership: "unknown".into(),
        statement_ko: req_str(ip_obj, "statementKo", 1, 1_000)?.to_string(),
    };

    let doc = ScenarioNodeGraphDocument {
        source_text,
        project_id,
        title,
        genre,
        synopsis,
        world_setting,
        characters,
        locations,
        scenes,
        edges,
        ip_certificate,
    };
    validate_graph_referential_integrity(&doc)?;
    Ok(doc)
}

fn parse_scene(val: &Value) -> Result<ScenarioSceneNode, ApiError> {
    let so = val.as_object().ok_or_else(|| invalid_input("씬 항목이 올바르지 않아요."))?;
    check_allowed(
        so,
        &[
            "id", "sceneNumber", "title", "locationId", "locationName", "timeOfDay", "mood",
            "characterIds", "actionLines", "dialogues", "beats", "cuts", "shots",
        ],
    )?;
    let character_ids = so.get("characterIds").and_then(Value::as_array)
        .filter(|a| a.len() <= 200)
        .ok_or_else(|| invalid_input("씬 등장인물 목록이 올바르지 않아요."))?
        .iter()
        .map(|v| v.as_str().filter(|s| is_scenario_id(s)).map(str::to_string).ok_or_else(|| invalid_input("등장인물 ID를 확인해 주세요.")))
        .collect::<Result<Vec<_>, _>>()?;
    let action_lines = so.get("actionLines").and_then(Value::as_array)
        .filter(|a| a.len() <= 300)
        .ok_or_else(|| invalid_input("행동 지문 목록이 올바르지 않아요."))?
        .iter()
        .map(|v| v.as_str().filter(|s| s.chars().count() <= 8_000).map(str::to_string).ok_or_else(|| invalid_input("행동 지문을 확인해 주세요.")))
        .collect::<Result<Vec<_>, _>>()?;
    let dialogues_raw = so.get("dialogues").and_then(Value::as_array)
        .filter(|a| a.len() <= 300)
        .ok_or_else(|| invalid_input("대사 목록이 올바르지 않아요."))?;
    let mut dialogues = Vec::with_capacity(dialogues_raw.len());
    for d in dialogues_raw {
        let do_obj = d.as_object().ok_or_else(|| invalid_input("대사 항목이 올바르지 않아요."))?;
        check_allowed(do_obj, &["speaker", "line"])?;
        dialogues.push(ScenarioDialogueTurn {
            speaker: req_str(do_obj, "speaker", 1, 120)?.to_string(),
            line: req_str(do_obj, "line", 1, 8_000)?.to_string(),
        });
    }
    let beats_raw = so.get("beats").and_then(Value::as_array)
        .filter(|a| (1..=32).contains(&a.len()))
        .ok_or_else(|| invalid_input("비트 목록을 확인해 주세요."))?;
    let mut beats = Vec::with_capacity(beats_raw.len());
    for b in beats_raw {
        let bo = b.as_object().ok_or_else(|| invalid_input("비트 항목이 올바르지 않아요."))?;
        check_allowed(bo, &["id", "sceneId", "order", "summary", "generatedProse", "toneProfileId"])?;
        beats.push(ScenarioBeatNode {
            id: req_id(bo, "id")?.to_string(),
            scene_id: req_id(bo, "sceneId")?.to_string(),
            order: req_u64(bo, "order", 1, 10_000)? as u32,
            summary: req_str(bo, "summary", 0, 32_000)?.to_string(),
            generated_prose: req_str(bo, "generatedProse", 0, 64_000)?.to_string(),
            tone_profile_id: req_id(bo, "toneProfileId")?.to_string(),
        });
    }
    let cuts_raw = so.get("cuts").and_then(Value::as_array)
        .filter(|a| (1..=32).contains(&a.len()))
        .ok_or_else(|| invalid_input("콘티 컷 목록을 확인해 주세요."))?;
    let mut cuts = Vec::with_capacity(cuts_raw.len());
    for c in cuts_raw {
        let co = c.as_object().ok_or_else(|| invalid_input("컷 항목이 올바르지 않아요."))?;
        check_allowed(co, &["id", "sceneId", "order", "cameraRule", "directingRuleKo", "t2iPrompt", "comfyWorkflowTarget", "consistencyScore", "refinementLoopsRun"])?;
        let score = co.get("consistencyScore").and_then(Value::as_f64)
            .filter(|v| v.is_finite() && *v >= 0.0 && *v <= 1.0)
            .ok_or_else(|| invalid_input("일관성 점수가 올바르지 않아요."))?;
        cuts.push(ScenarioContiCutNode {
            id: req_id(co, "id")?.to_string(),
            scene_id: req_id(co, "sceneId")?.to_string(),
            order: req_u64(co, "order", 1, 10_000)? as u32,
            camera_rule: req_enum(co, "cameraRule", CAMERAS)?.to_string(),
            directing_rule_ko: req_str(co, "directingRuleKo", 0, 2_000)?.to_string(),
            t2i_prompt: req_str(co, "t2iPrompt", 0, 64_000)?.to_string(),
            comfy_workflow_target: req_enum(co, "comfyWorkflowTarget", COMFY_TARGETS)?.to_string(),
            consistency_score: score,
            refinement_loops_run: req_u64(co, "refinementLoopsRun", 0, 3)? as u32,
        });
    }
    let shots_raw = so.get("shots").and_then(Value::as_array)
        .filter(|a| (1..=32).contains(&a.len()))
        .ok_or_else(|| invalid_input("디렉터 샷 목록을 확인해 주세요."))?;
    let mut shots = Vec::with_capacity(shots_raw.len());
    for sh in shots_raw {
        let sho = sh.as_object().ok_or_else(|| invalid_input("샷 항목이 올바르지 않아요."))?;
        check_allowed(sho, &["id", "sceneId", "cutId", "order", "generationMode", "activeRetakeIndex", "retakes"])?;
        let retakes_raw = sho.get("retakes").and_then(Value::as_array)
            .filter(|a| (1..=SCENARIO_MAX_RETAKES).contains(&a.len()))
            .ok_or_else(|| invalid_input("리테이크 목록을 확인해 주세요."))?;
        let mut retakes = Vec::with_capacity(retakes_raw.len());
        for r in retakes_raw {
            let ro = r.as_object().ok_or_else(|| invalid_input("리테이크 항목이 올바르지 않아요."))?;
            check_allowed(ro, &["versionIndex", "seed", "videoPrompt", "cameraMotion", "durationSec", "adopted"])?;
            let dur = ro.get("durationSec").and_then(Value::as_f64)
                .filter(|v| v.is_finite() && *v >= 0.1 && *v <= 60.0)
                .ok_or_else(|| invalid_input("리테이크 길이를 확인해 주세요."))?;
            let adopted = ro.get("adopted").and_then(Value::as_bool)
                .ok_or_else(|| invalid_input("채택 여부를 확인해 주세요."))?;
            retakes.push(ShotRetakeVersion {
                version_index: req_u64(ro, "versionIndex", 0, (SCENARIO_MAX_RETAKES - 1) as u64)? as usize,
                seed: req_u64(ro, "seed", 0, u64::from(u32::MAX))? as u32,
                video_prompt: req_str(ro, "videoPrompt", 0, 64_000)?.to_string(),
                camera_motion: req_enum(ro, "cameraMotion", CAMERA_MOTIONS)?.to_string(),
                duration_sec: dur,
                adopted,
            });
        }
        shots.push(ScenarioDirectorShotNode {
            id: req_id(sho, "id")?.to_string(),
            scene_id: req_id(sho, "sceneId")?.to_string(),
            cut_id: req_id(sho, "cutId")?.to_string(),
            order: req_u64(sho, "order", 1, 10_000)? as u32,
            generation_mode: req_enum(sho, "generationMode", &["T2V", "I2V"])?.to_string(),
            active_retake_index: req_u64(sho, "activeRetakeIndex", 0, (SCENARIO_MAX_RETAKES - 1) as u64)? as usize,
            retakes,
        });
    }
    Ok(ScenarioSceneNode {
        id: req_id(so, "id")?.to_string(),
        scene_number: req_u64(so, "sceneNumber", 1, 10_000)? as u32,
        title: req_str(so, "title", 0, 500)?.to_string(),
        location_id: req_id(so, "locationId")?.to_string(),
        location_name: req_str(so, "locationName", 1, 500)?.to_string(),
        time_of_day: req_enum(so, "timeOfDay", TIMES_OF_DAY)?.to_string(),
        mood: req_enum(so, "mood", MOODS)?.to_string(),
        character_ids,
        action_lines,
        dialogues,
        beats,
        cuts,
        shots,
    })
}

pub(super) fn validate_graph_referential_integrity(graph: &ScenarioNodeGraphDocument) -> Result<(), ApiError> {
    let serialized_len = serde_json::to_vec(graph).map(|b| b.len()).unwrap_or(usize::MAX);
    if serialized_len > SCENARIO_GRAPH_MAX_BYTES {
        return Err(invalid_input("시나리오 그래프는 UTF-8 512KiB 이하로 저장해 주세요."));
    }
    let mut ids = BTreeSet::new();
    let mut register = |id: &str| -> Result<(), ApiError> {
        if !ids.insert(id.to_string()) {
            return Err(invalid_input("그래프 노드 ID가 중복됐어요."));
        }
        Ok(())
    };
    let char_ids: BTreeSet<&str> = graph.characters.iter().map(|c| c.id.as_str()).collect();
    let loc_names: BTreeMap<&str, &str> = graph.locations.iter().map(|l| (l.id.as_str(), l.name.as_str())).collect();
    for c in &graph.characters { register(&c.id)?; }
    for l in &graph.locations { register(&l.id)?; }

    let mut scene_nums = BTreeSet::new();
    let mut required_edges = BTreeSet::new();
    for sc in &graph.scenes {
        register(&sc.id)?;
        if !scene_nums.insert(sc.scene_number) {
            return Err(invalid_input("씬 번호가 중복됐어요."));
        }
        if loc_names.get(sc.location_id.as_str()).copied() != Some(sc.location_name.as_str()) {
            return Err(invalid_input("씬의 장소 참조가 일치하지 않아요."));
        }
        required_edges.insert(format!("{}|{}|located-in", sc.location_id, sc.id));
        let mut sc_chars = BTreeSet::new();
        for cid in &sc.character_ids {
            if !sc_chars.insert(cid.as_str()) || !char_ids.contains(cid.as_str()) {
                return Err(invalid_input("씬의 등장인물 참조가 올바르지 않아요."));
            }
            required_edges.insert(format!("{cid}|{}|features-character", sc.id));
        }
        let mut beat_orders = BTreeSet::new();
        for b in &sc.beats {
            register(&b.id)?;
            if b.scene_id != sc.id || !beat_orders.insert(b.order) {
                return Err(invalid_input("하위 노드의 씬·순서 참조가 올바르지 않아요."));
            }
            required_edges.insert(format!("{}|{}|expands-to-beat", sc.id, b.id));
        }
        let mut cut_orders = BTreeSet::new();
        let mut cut_ids = BTreeSet::new();
        for c in &sc.cuts {
            register(&c.id)?;
            if c.scene_id != sc.id || !cut_orders.insert(c.order) {
                return Err(invalid_input("하위 노드의 씬·순서 참조가 올바르지 않아요."));
            }
            cut_ids.insert(c.id.as_str());
            required_edges.insert(format!("{}|{}|renders-cut", sc.id, c.id));
        }
        let mut shot_orders = BTreeSet::new();
        for sh in &sc.shots {
            register(&sh.id)?;
            if sh.scene_id != sc.id || !cut_ids.contains(sh.cut_id.as_str()) || !shot_orders.insert(sh.order) {
                return Err(invalid_input("샷의 씬·컷·순서 참조가 올바르지 않아요."));
            }
            required_edges.insert(format!("{}|{}|directs-shot", sh.cut_id, sh.id));
            if sh.active_retake_index >= sh.retakes.len()
                || sh.retakes.iter().enumerate().any(|(i, t)| t.version_index != i || t.adopted != (i == sh.active_retake_index))
            {
                return Err(invalid_input("리테이크 선택과 버전 순서가 일치하지 않아요."));
            }
        }
    }
    if ids.len() > SCENARIO_MAX_NODES {
        return Err(invalid_input("시나리오 노드는 5,000개 이하로 나누어 저장해 주세요."));
    }
    let mut actual_edges = BTreeSet::new();
    for e in &graph.edges {
        if !actual_edges.insert(format!("{}|{}|{}", e.from_id, e.to_id, e.relation)) {
            return Err(invalid_input("그래프 연결이 실제 노드 참조와 일치하지 않아요."));
        }
    }
    if actual_edges != required_edges {
        return Err(invalid_input("그래프 연결이 실제 노드 참조와 일치하지 않아요."));
    }
    Ok(())
}
