#![forbid(unsafe_code)]
//! ComfyUI 5종 워크플로 템플릿 빌더·오브젝트 정보 검사·업로드 파일명 정규화.

use serde_json::{json, Map, Value};

use super::types::{
    is_safe_comfy_asset_name, ScenarioContiCutNode, ScenarioNodeGraphDocument, ScenarioSceneNode,
};

const DEFAULT_SDXL_CKPT: &str = "toonstudio_webtoon_xl_base.safetensors";
const DEFAULT_CONTROLNET_LINEART: &str = "control_lora_rank128_v11p_sd15_lineart_fp16.safetensors";
const DEFAULT_GUIDE_IMAGE: &str = "conti_sketch_guide.png";
const DEFAULT_FACE_IMAGE: &str = "character_turnaround_front.png";
const DEFAULT_WAN_UNET: &str = "wan2.2_ti2v_5B_fp16.safetensors";
const DEFAULT_WAN_CLIP: &str = "umt5_xxl_fp8_e4m3fn_scaled.safetensors";
const DEFAULT_WAN_VAE: &str = "wan2.2_vae.safetensors";

pub(super) struct ComfyTemplateOptions<'a> {
    pub template_id: Option<&'a str>,
    pub control_net_name: Option<&'a str>,
    pub guide_image_name: Option<&'a str>,
    pub face_reference_image_name: Option<&'a str>,
    pub wan_unet_name: Option<&'a str>,
}

pub(super) struct BuiltComfyWorkflow {
    pub template_id: &'static str,
    pub stage: &'static str,
    pub workflow: Map<String, Value>,
}

struct TemplateSpec {
    id: &'static str,
    stage: &'static str,
    required_nodes: &'static [&'static str],
}

const TEMPLATES: &[TemplateSpec] = &[
    TemplateSpec {
        id: "sdxl-base",
        stage: "conti-t2i",
        required_nodes: &[
            "CheckpointLoaderSimple", "CLIPTextEncode", "EmptyLatentImage",
            "KSampler", "VAEDecode", "SaveImage",
        ],
    },
    TemplateSpec {
        id: "controlnet-lineart",
        stage: "conti-t2i",
        required_nodes: &[
            "CheckpointLoaderSimple", "LoadImage", "LineArtPreprocessor", "ControlNetLoader",
            "ControlNetApplyAdvanced", "CLIPTextEncode", "EmptyLatentImage",
            "KSampler", "VAEDecode", "SaveImage",
        ],
    },
    TemplateSpec {
        id: "ipadapter-faceid",
        stage: "conti-t2i",
        required_nodes: &[
            "CheckpointLoaderSimple", "IPAdapterUnifiedLoaderFaceID", "LoadImage",
            "IPAdapterFaceID", "CLIPTextEncode", "EmptyLatentImage",
            "KSampler", "VAEDecode", "SaveImage",
        ],
    },
    TemplateSpec {
        id: "controlnet-ipadapter-hybrid",
        stage: "conti-t2i",
        required_nodes: &[
            "CheckpointLoaderSimple", "IPAdapterUnifiedLoaderFaceID", "IPAdapterFaceID",
            "LoadImage", "LineArtPreprocessor", "ControlNetLoader", "ControlNetApplyAdvanced",
            "CLIPTextEncode", "EmptyLatentImage", "KSampler", "VAEDecode", "SaveImage",
        ],
    },
    TemplateSpec {
        id: "wanvideo-i2v",
        stage: "director-i2v",
        required_nodes: &[
            "UNETLoader", "CLIPLoader", "VAELoader", "LoadImage", "CLIPTextEncode",
            "Wan22ImageToVideoLatent", "ModelSamplingSD3", "KSampler", "VAEDecode", "SaveWEBM",
        ],
    },
];

fn safe_asset(cand: Option<&str>, fallback: &'static str) -> Result<String, &'static str> {
    match cand.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(fallback.to_string()),
        Some(v) if is_safe_comfy_asset_name(v) => Ok(v.to_string()),
        Some(_) => Err("invalid-asset-name"),
    }
}

pub(super) fn build_comfy_template_workflow(
    graph: &ScenarioNodeGraphDocument,
    cut_id: Option<&str>,
    opts: &ComfyTemplateOptions<'_>,
) -> Result<BuiltComfyWorkflow, &'static str> {
    let tid = opts.template_id.unwrap_or("sdxl-base");
    let spec = TEMPLATES.iter().find(|t| t.id == tid).ok_or("unknown-template")?;
    let all_cuts: Vec<(&ScenarioSceneNode, &ScenarioContiCutNode)> = graph
        .scenes
        .iter()
        .flat_map(|sc| sc.cuts.iter().map(move |ct| (sc, ct)))
        .collect();
    let selected: Vec<(&ScenarioSceneNode, &ScenarioContiCutNode)> = match cut_id {
        Some(id) => all_cuts.into_iter().filter(|(_, ct)| ct.id == id).collect(),
        None => all_cuts,
    };
    if cut_id.is_some() && selected.len() != 1 {
        return Err("missing-cut");
    }
    if selected.is_empty() {
        return Err("no-cuts");
    }
    if spec.stage == "conti-t2i"
        && selected.iter().any(|(_, ct)| ct.comfy_workflow_target != "comfyui-sdxl-controlnet")
    {
        return Err("managed-t2i-disallowed");
    }

    if spec.id == "wanvideo-i2v" {
        let (sc, ct) = selected[0];
        let shot = sc.shots.iter().find(|s| s.cut_id == ct.id).or_else(|| sc.shots.first()).ok_or("missing-shot")?;
        let active = shot.retakes.get(shot.active_retake_index).or_else(|| shot.retakes.first()).ok_or("missing-take")?;
        let frames = if active.duration_sec <= 2.5 { 49 } else if active.duration_sec <= 4.2 { 81 } else { 121 };
        let unet = safe_asset(opts.wan_unet_name, DEFAULT_WAN_UNET)?;
        let guide = safe_asset(opts.guide_image_name, DEFAULT_GUIDE_IMAGE)?;
        let wf = json!({
            "1": { "class_type": "UNETLoader", "inputs": { "unet_name": unet, "weight_dtype": "default" } },
            "2": { "class_type": "CLIPLoader", "inputs": { "clip_name": DEFAULT_WAN_CLIP, "type": "wan", "device": "default" } },
            "3": { "class_type": "VAELoader", "inputs": { "vae_name": DEFAULT_WAN_VAE } },
            "4": { "class_type": "LoadImage", "inputs": { "image": guide } },
            "5": { "class_type": "CLIPTextEncode", "inputs": { "clip": ["2", 0], "text": format!("{}. 캐릭터 얼굴·의상·선화 일관성 유지, 자연스러운 모션 웹툰 카메라 연출.", active.video_prompt) } },
            "6": { "class_type": "CLIPTextEncode", "inputs": { "clip": ["2", 0], "text": "캐릭터 얼굴 변형, 깜빡임, 워터마크, 자막 깨짐, 흐릿한 윤곽선" } },
            "7": { "class_type": "Wan22ImageToVideoLatent", "inputs": { "vae": ["3", 0], "start_image": ["4", 0], "width": 832, "height": 480, "length": frames, "batch_size": 1 } },
            "8": { "class_type": "ModelSamplingSD3", "inputs": { "model": ["1", 0], "shift": 8 } },
            "9": { "class_type": "KSampler", "inputs": { "model": ["8", 0], "positive": ["5", 0], "negative": ["6", 0], "latent_image": ["7", 0], "seed": active.seed, "steps": 20, "cfg": 5.0, "sampler_name": "uni_pc", "scheduler": "simple", "denoise": 1.0 } },
            "10": { "class_type": "VAEDecode", "inputs": { "samples": ["9", 0], "vae": ["3", 0] } },
            "11": { "class_type": "SaveWEBM", "inputs": { "images": ["10", 0], "filename_prefix": format!("{}_{}_r{}", graph.project_id, shot.id, active.version_index), "codec": "vp9", "fps": 24, "crf": 20 } },
        });
        return Ok(BuiltComfyWorkflow {
            template_id: spec.id,
            stage: spec.stage,
            workflow: wf.as_object().cloned().unwrap_or_default(),
        });
    }

    let cn_name = safe_asset(opts.control_net_name, DEFAULT_CONTROLNET_LINEART)?;
    let guide = safe_asset(opts.guide_image_name, DEFAULT_GUIDE_IMAGE)?;
    let face = safe_asset(opts.face_reference_image_name, DEFAULT_FACE_IMAGE)?;
    let uses_cn = matches!(spec.id, "controlnet-lineart" | "controlnet-ipadapter-hybrid");
    let uses_ip = matches!(spec.id, "ipadapter-faceid" | "controlnet-ipadapter-hybrid");

    let mut nodes = Map::new();
    nodes.insert("1".into(), json!({ "class_type": "CheckpointLoaderSimple", "inputs": { "ckpt_name": DEFAULT_SDXL_CKPT } }));
    let mut active_model = json!(["1", 0]);
    if uses_ip {
        nodes.insert("2".into(), json!({ "class_type": "IPAdapterUnifiedLoaderFaceID", "inputs": { "model": ["1", 0], "preset": "FACEID PLUS V2", "lora_strength": 0.65, "provider": "CUDA" } }));
        nodes.insert("3".into(), json!({ "class_type": "LoadImage", "inputs": { "image": face } }));
        nodes.insert("4".into(), json!({ "class_type": "IPAdapterFaceID", "inputs": { "model": ["2", 0], "ipadapter": ["2", 1], "image": ["3", 0], "weight": 0.85, "weight_faceidv2": 1.0, "weight_type": "linear", "combine_embeds": "concat", "start_at": 0.0, "end_at": 1.0, "embeds_scaling": "V only" } }));
        active_model = json!(["4", 0]);
    }
    if uses_cn {
        nodes.insert("5".into(), json!({ "class_type": "ControlNetLoader", "inputs": { "control_net_name": cn_name } }));
        nodes.insert("6".into(), json!({ "class_type": "LoadImage", "inputs": { "image": guide } }));
        nodes.insert("7".into(), json!({ "class_type": "LineArtPreprocessor", "inputs": { "image": ["6", 0], "coarse": "disable", "resolution": 1024 } }));
    }
    for (idx, (sc, ct)) in selected.iter().enumerate() {
        let base_id = idx * 10 + 10;
        let primary_char = graph.characters.iter().find(|c| sc.character_ids.contains(&c.id)).or_else(|| graph.characters.first());
        let seed = primary_char.map_or(424_242, |c| c.consistency_seed);
        let pos_id = base_id.to_string();
        let neg_id = (base_id + 1).to_string();
        let lat_id = (base_id + 2).to_string();
        nodes.insert(pos_id.clone(), json!({ "class_type": "CLIPTextEncode", "inputs": { "text": ct.t2i_prompt, "clip": ["1", 1] } }));
        nodes.insert(neg_id.clone(), json!({ "class_type": "CLIPTextEncode", "inputs": { "text": "흐릿한 선화, 캐릭터 얼굴 변형, 일관성 깨짐, 워터마크", "clip": ["1", 1] } }));
        nodes.insert(lat_id.clone(), json!({ "class_type": "EmptyLatentImage", "inputs": { "width": 1024, "height": 1024, "batch_size": 1 } }));
        let (pos_ref, neg_ref) = if uses_cn {
            let cn_id = (base_id + 6).to_string();
            nodes.insert(cn_id.clone(), json!({
                "class_type": "ControlNetApplyAdvanced",
                "inputs": { "positive": [pos_id, 0], "negative": [neg_id, 0], "control_net": ["5", 0], "image": ["7", 0], "vae": ["1", 2], "strength": 0.85, "start_percent": 0.0, "end_percent": 0.88 }
            }));
            (json!([cn_id, 0]), json!([cn_id, 1]))
        } else {
            (json!([pos_id, 0]), json!([neg_id, 0]))
        };
        let ks_id = (base_id + 3).to_string();
        let dec_id = (base_id + 4).to_string();
        let sav_id = (base_id + 5).to_string();
        nodes.insert(ks_id.clone(), json!({
            "class_type": "KSampler",
            "inputs": { "seed": seed, "steps": 28, "cfg": 7.0, "sampler_name": "euler_ancestral", "scheduler": "normal", "denoise": 1.0, "model": active_model, "positive": pos_ref, "negative": neg_ref, "latent_image": [lat_id, 0] }
        }));
        nodes.insert(dec_id.clone(), json!({ "class_type": "VAEDecode", "inputs": { "samples": [ks_id, 0], "vae": ["1", 2] } }));
        nodes.insert(sav_id, json!({ "class_type": "SaveImage", "inputs": { "filename_prefix": format!("{}_{}", graph.project_id, ct.id), "images": [dec_id, 0] } }));
    }
    Ok(BuiltComfyWorkflow { template_id: spec.id, stage: spec.stage, workflow: nodes })
}

pub(super) fn export_comfyui_conti_workflow_json(
    graph: &ScenarioNodeGraphDocument,
    cut_id: Option<&str>,
    opts: &ComfyTemplateOptions<'_>,
) -> Result<String, &'static str> {
    let built = build_comfy_template_workflow(graph, cut_id, opts)?;
    serde_json::to_string_pretty(&json!({
        "projectId": graph.project_id,
        "templateId": built.template_id,
        "stage": built.stage,
        "workflow": built.workflow,
    }))
    .map_err(|_| "serialize-failed")
}

pub(super) struct ComfyObjectInfoSummary {
    pub control_nets: Vec<String>,
    pub wan_unets: Vec<String>,
    pub templates: Map<String, Value>,
}

fn dropdown_options(info: &Map<String, Value>, node_class: &str, field: &str, max: usize) -> Vec<String> {
    info.get(node_class)
        .and_then(|n| n.get("input"))
        .and_then(|i| i.get("required"))
        .and_then(|r| r.get(field))
        .and_then(Value::as_array)
        .and_then(|a| a.first())
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(Value::as_str)
                .filter(|s| !s.is_empty() && s.len() <= 200)
                .take(max)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

pub(super) fn inspect_comfy_object_info(value: &Value) -> ComfyObjectInfoSummary {
    let empty = Map::new();
    let info = value.as_object().unwrap_or(&empty);
    let control_nets = dropdown_options(info, "ControlNetLoader", "control_net_name", 30);
    let wan_unets = dropdown_options(info, "UNETLoader", "unet_name", 30);
    let mut templates = Map::new();
    for spec in TEMPLATES {
        let missing: Vec<&str> = spec
            .required_nodes
            .iter()
            .copied()
            .filter(|&cls| !info.get(cls).is_some_and(Value::is_object))
            .collect();
        templates.insert(
            spec.id.to_string(),
            json!({
                "templateId": spec.id,
                "ready": missing.is_empty(),
                "missingNodes": missing,
            }),
        );
    }
    ComfyObjectInfoSummary { control_nets, wan_unets, templates }
}

pub(super) fn normalize_comfy_upload_file_name(raw_name: &str, mime: &str, unique_tag: &str) -> Result<String, &'static str> {
    let leaf = raw_name.rsplit(['/', '\\']).next().unwrap_or(raw_name);
    let without_ext = match leaf.rfind('.') {
        Some(idx) => {
            let ext = &leaf[idx + 1..];
            if (1..=8).contains(&ext.len()) && ext.bytes().all(|b| b.is_ascii_alphanumeric()) {
                &leaf[..idx]
            } else {
                leaf
            }
        }
        None => leaf,
    };
    let mut collapsed = String::new();
    let mut prev_under = false;
    for ch in without_ext.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' {
            collapsed.push(ch);
            prev_under = false;
        } else if !prev_under {
            collapsed.push('_');
            prev_under = true;
        }
    }
    let trimmed = collapsed.trim_matches(['_', '-']);
    let stem: String = trimmed.chars().take(72).collect();
    let stem = if !stem.is_empty() && stem.as_bytes()[0].is_ascii_alphanumeric() {
        stem
    } else {
        "studio_input".to_string()
    };
    let tag: String = unique_tag.chars().filter(char::is_ascii_alphanumeric).take(16).collect();
    let ext = match mime {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        _ => "webp",
    };
    let candidate = if tag.is_empty() {
        format!("{stem}.{ext}")
    } else {
        format!("{stem}_{tag}.{ext}")
    };
    if is_safe_comfy_asset_name(&candidate) {
        Ok(candidate)
    } else {
        Err("invalid-upload-name")
    }
}

pub(super) fn parse_comfy_upload_response_payload(payload: &Value) -> Result<String, &'static str> {
    let obj = payload.as_object().ok_or("invalid-response")?;
    if obj.get("subfolder").and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty()) {
        return Err("ComfyUI 하위 폴더(subfolder) 경로 응답은 보안상 허용되지 않아요.");
    }
    let name = obj
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or("ComfyUI 업로드 응답에서 저장된 파일명(name)을 확인하지 못했어요.")?;
    if !is_safe_comfy_asset_name(name) {
        return Err("ComfyUI 서버가 안전하지 않은 입력 파일명을 반환했어요.");
    }
    Ok(name.to_string())
}
