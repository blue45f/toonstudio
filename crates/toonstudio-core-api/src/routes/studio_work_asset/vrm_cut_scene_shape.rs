#![forbid(unsafe_code)]
//! `studio-work-asset` VRM 컷 장면 구조, 액터 v6, `surfacePaint` v1/v2 및 JSON 공백 검증기.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::pg_rw::creator::bg3d_bundle_contract::exact_keys;
use crate::pg_rw::creator::is_sha256_prefixed;

const HUMANOID_BONES: [&str; 25] = [
    "hips",
    "spine",
    "chest",
    "upperChest",
    "neck",
    "head",
    "leftEye",
    "rightEye",
    "jaw",
    "leftShoulder",
    "leftUpperArm",
    "leftLowerArm",
    "leftHand",
    "rightShoulder",
    "rightUpperArm",
    "rightLowerArm",
    "rightHand",
    "leftUpperLeg",
    "leftLowerLeg",
    "leftFoot",
    "leftToes",
    "rightUpperLeg",
    "rightLowerLeg",
    "rightFoot",
    "rightToes",
];

const FINGER_BONES: [&str; 30] = [
    "leftThumbMetacarpal",
    "leftThumbProximal",
    "leftThumbDistal",
    "leftIndexProximal",
    "leftIndexIntermediate",
    "leftIndexDistal",
    "leftMiddleProximal",
    "leftMiddleIntermediate",
    "leftMiddleDistal",
    "leftRingProximal",
    "leftRingIntermediate",
    "leftRingDistal",
    "leftLittleProximal",
    "leftLittleIntermediate",
    "leftLittleDistal",
    "rightThumbMetacarpal",
    "rightThumbProximal",
    "rightThumbDistal",
    "rightIndexProximal",
    "rightIndexIntermediate",
    "rightIndexDistal",
    "rightMiddleProximal",
    "rightMiddleIntermediate",
    "rightMiddleDistal",
    "rightRingProximal",
    "rightRingIntermediate",
    "rightRingDistal",
    "rightLittleProximal",
    "rightLittleIntermediate",
    "rightLittleDistal",
];

pub(super) const TEXTURE_CHANNELS: [(&str, &str, &str, bool); 5] = [
    ("baseColor", "srgb", "rgba", false),
    ("roughness", "linear", "grayscale", true),
    ("metalness", "linear", "grayscale", true),
    ("emissive", "srgb", "rgb", false),
    ("opacity", "linear", "grayscale", true),
];

pub(super) fn is_safe_actor_id(raw: &str) -> bool {
    let b = raw.as_bytes();
    (1..=128).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b.iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'~' | b'-'))
}

fn is_safe_simple_id(raw: &str, max: usize) -> bool {
    let b = raw.as_bytes();
    (1..=max).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b.iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'))
        && !matches!(
            raw.to_ascii_lowercase().as_str(),
            "__proto__" | "prototype" | "constructor"
        )
}

pub(super) fn check_scene_bounds(root: &Value) -> Result<(), &'static str> {
    let mut stack = vec![(root, 0usize)];
    let mut count = 0usize;
    while let Some((val, depth)) = stack.pop() {
        count += 1;
        if count > 200_000 || depth > 48 {
            return Err("컷 장면 구조가 저장 한도를 초과해요.");
        }
        match val {
            Value::Number(n) if !n.as_f64().is_some_and(f64::is_finite) => {
                return Err("장면에 유효하지 않은 수치가 있어요.");
            }
            Value::String(s) => {
                let lower = s.to_ascii_lowercase();
                if lower.starts_with("blob:")
                    || lower.starts_with("data:")
                    || lower.starts_with("file:")
                {
                    return Err("기기에만 있는 파일 주소를 팀 컷에 저장할 수 없어요.");
                }
            }
            Value::Array(arr) => {
                for item in arr {
                    stack.push((item, depth + 1));
                }
            }
            Value::Object(map) => {
                for (k, v) in map {
                    if matches!(k.as_str(), "__proto__" | "prototype" | "constructor") {
                        return Err("지원하지 않는 장면 속성이에요.");
                    }
                    stack.push((v, depth + 1));
                }
            }
            _ => {}
        }
    }
    Ok(())
}

pub(super) fn require_primitive_background(val: &Value) -> Result<(), &'static str> {
    let obj = val.as_object().ok_or(
        "팀 VRM 컷에는 기본 도형 배경을 사용할 수 있어요. 가져온 배경 모델은 개인 원고에 보관해 주세요.",
    )?;
    let kind_ok = obj.get("kind").and_then(Value::as_str) == Some("toonstudio.bg3d-scene");
    let ver_ok = matches!(obj.get("version").and_then(Value::as_u64), Some(3 | 4));
    let nodes_ok = obj.get("nodes").and_then(Value::as_array).is_some_and(|arr| {
        arr.len() <= 512
            && arr
                .iter()
                .all(|n| n.get("kind").and_then(Value::as_str) == Some("primitive"))
    });
    let att_ok = obj
        .get("attachments")
        .and_then(Value::as_array)
        .is_some_and(Vec::is_empty);
    let cam_ok = obj.get("camera").is_some_and(Value::is_object);
    let out_ok = obj.get("output").is_some_and(Value::is_object);
    if !kind_ok || !ver_ok || !nodes_ok || !att_ok || !cam_ok || !out_ok {
        return Err(
            "팀 VRM 컷에는 기본 도형 배경을 사용할 수 있어요. 가져온 배경 모델은 개인 원고에 보관해 주세요.",
        );
    }
    Ok(())
}

fn num_in(v: &Value, low: f64, high: f64) -> bool {
    v.as_f64()
        .is_some_and(|n| n.is_finite() && n >= low && n <= high)
}

fn vec3_in(v: &Value, limit: f64) -> bool {
    v.as_array()
        .is_some_and(|arr| arr.len() == 3 && arr.iter().all(|n| num_in(n, -limit, limit)))
}

fn is_lower_hex_color(v: &Value) -> bool {
    v.as_str().is_some_and(|s| {
        let b = s.as_bytes();
        b.first() == Some(&b'#')
            && matches!(b.len() - 1, 3 | 4 | 6 | 8)
            && b[1..]
                .iter()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(c))
    })
}

pub(super) fn is_valid_actor_scene(val: &Value) -> bool {
    let Some(obj) = val.as_object() else {
        return false;
    };
    let req = [
        "kind",
        "version",
        "model",
        "pose",
        "expressions",
        "camera",
        "appearance",
        "rig",
        "props",
        "sceneProps",
        "lighting",
        "lightingTone",
        "physics",
        "env",
        "render",
        "surfacePaint",
    ];
    let opt = ["characterDocumentId", "presetSelection", "characterDrawing"];
    if !req.iter().all(|k| obj.contains_key(*k))
        || !obj
            .keys()
            .all(|k| req.contains(&k.as_str()) || opt.contains(&k.as_str()))
    {
        return false;
    }
    if obj.get("kind").and_then(Value::as_str) != Some("studio-vrm-scene")
        || obj.get("version").and_then(Value::as_u64) != Some(6)
    {
        return false;
    }
    let Some(pose) = obj.get("pose").and_then(Value::as_object) else {
        return false;
    };
    if !exact_keys(
        pose,
        &[
            "bones",
            "yOffset",
            "bodyRotationY",
            "fingerOverrides",
            "translations",
            "ikConstraints",
        ],
    ) || !pose.get("yOffset").is_some_and(|v| num_in(v, -10.0, 10.0))
        || !pose.get("bodyRotationY").is_some_and(|v| {
            num_in(v, -std::f64::consts::PI, std::f64::consts::PI)
                && v.as_f64() != Some(std::f64::consts::PI)
        })
        || !pose
            .get("bones")
            .and_then(Value::as_object)
            .is_some_and(|b| {
                b.len() <= 64
                    && b.iter().all(|(k, v)| {
                        HUMANOID_BONES.contains(&k.as_str())
                            && v.as_object().is_some_and(|o| {
                                exact_keys(o, &["rotation"])
                                    && o.get("rotation")
                                        .is_some_and(|r| vec3_in(r, std::f64::consts::PI))
                            })
                    })
            })
        || !pose
            .get("fingerOverrides")
            .and_then(Value::as_object)
            .is_some_and(|f| {
                f.len() <= 32
                    && f.iter().all(|(k, v)| {
                        FINGER_BONES.contains(&k.as_str()) && vec3_in(v, std::f64::consts::PI)
                    })
            })
    {
        return false;
    }
    let Some(trans) = pose.get("translations").and_then(Value::as_object) else {
        return false;
    };
    if !exact_keys(trans, &["version", "root", "hips", "spine"])
        || trans.get("version").and_then(Value::as_u64) != Some(1)
        || !trans
            .get("root")
            .is_some_and(|v| vec3_in(v, 10.0) && v.get(1).and_then(Value::as_f64) == Some(0.0))
        || !trans.get("hips").is_some_and(|v| vec3_in(v, 2.0))
        || !trans.get("spine").is_some_and(|v| vec3_in(v, 0.75))
        || !pose
            .get("ikConstraints")
            .and_then(Value::as_array)
            .is_some_and(|a| a.len() <= 4)
    {
        return false;
    }
    let Some(cam) = obj.get("camera").and_then(Value::as_object) else {
        return false;
    };
    if !exact_keys(
        cam,
        &[
            "projection",
            "position",
            "up",
            "target",
            "fovDegrees",
            "near",
            "far",
        ],
    ) || cam.get("projection").and_then(Value::as_str) != Some("perspective")
        || !cam.get("position").is_some_and(|v| vec3_in(v, 10_000.0))
        || !cam.get("up").is_some_and(|v| vec3_in(v, 10_000.0))
        || !cam.get("target").is_some_and(|v| vec3_in(v, 10_000.0))
        || !cam.get("fovDegrees").is_some_and(|v| num_in(v, 5.0, 150.0))
        || !cam.get("near").is_some_and(|v| num_in(v, 0.001, 10.0))
        || !cam.get("far").is_some_and(|v| num_in(v, 0.01, 100_000.0))
    {
        return false;
    }
    let (Some(near), Some(far)) = (
        cam.get("near").and_then(Value::as_f64),
        cam.get("far").and_then(Value::as_f64),
    ) else {
        return false;
    };
    if far <= near {
        return false;
    }
    let Some(rig) = obj.get("rig").and_then(Value::as_object) else {
        return false;
    };
    if !exact_keys(
        rig,
        &[
            "version",
            "jointProfile",
            "fullBodyIk",
            "footPlant",
            "floorHeight",
        ],
    ) || rig.get("version").and_then(Value::as_u64) != Some(1)
        || !rig.get("fullBodyIk").is_some_and(Value::is_boolean)
        || !rig.get("footPlant").is_some_and(Value::is_boolean)
        || !rig.get("floorHeight").is_some_and(|v| num_in(v, -10.0, 10.0))
    {
        return false;
    }
    let Some(jp) = rig.get("jointProfile").and_then(Value::as_object) else {
        return false;
    };
    if !exact_keys(jp, &["version", "purpose", "id"])
        || jp.get("version").and_then(Value::as_u64) != Some(1)
        || jp.get("purpose").and_then(Value::as_str) != Some("stylized-drawing-reference-only")
        || !jp.get("id").and_then(Value::as_str).is_some_and(|s| {
            matches!(
                s,
                "neutral" | "child" | "teen" | "adult" | "senior" | "flexible" | "limited"
            )
        })
    {
        return false;
    }
    let Some(render) = obj.get("render").and_then(Value::as_object) else {
        return false;
    };
    let rw = render.get("width").and_then(Value::as_u64).unwrap_or(0);
    let rh = render.get("height").and_then(Value::as_u64).unwrap_or(0);
    if !exact_keys(
        render,
        &["width", "height", "transparentBackground", "backgroundColor"],
    ) || !(64..=8192).contains(&rw)
        || !(64..=8192).contains(&rh)
        || rw.saturating_mul(rh) > 33_554_432
        || !render
            .get("transparentBackground")
            .is_some_and(Value::is_boolean)
        || !render
            .get("backgroundColor")
            .is_some_and(is_lower_hex_color)
    {
        return false;
    }
    let Some(light) = obj.get("lighting").and_then(Value::as_object) else {
        return false;
    };
    let Some(phys) = obj.get("physics").and_then(Value::as_object) else {
        return false;
    };
    if !exact_keys(light, &["intensity", "colorTemp", "directionDeg"])
        || !obj
            .get("lightingTone")
            .and_then(Value::as_str)
            .is_some_and(|s| matches!(s, "morning" | "sunset" | "night" | "studio"))
        || !obj
            .get("env")
            .and_then(Value::as_str)
            .is_some_and(|s| matches!(s, "none" | "floor" | "wall" | "room" | "outdoor"))
        || !exact_keys(
            phys,
            &[
                "version",
                "stiffnessScale",
                "gravityScale",
                "windDirectionDeg",
                "windStrength",
            ],
        )
        || phys.get("version").and_then(Value::as_u64) != Some(1)
    {
        return false;
    }
    obj.get("surfacePaint")
        .and_then(Value::as_object)
        .is_some_and(is_valid_surface_paint)
}

fn is_valid_surface_paint(sp: &serde_json::Map<String, Value>) -> bool {
    let ver = sp.get("version").and_then(Value::as_u64);
    let Some(textures) = sp.get("textures").and_then(Value::as_array) else {
        return false;
    };
    if !exact_keys(sp, &["version", "textures"])
        || !matches!(ver, Some(1 | 2))
        || textures.len() > 128
    {
        return false;
    }
    let mut last_id = String::new();
    let mut pixels = 0u64;
    let mut by_hash: BTreeMap<String, (u64, u64, u64)> = BTreeMap::new();
    for layer in textures {
        let Some(o) = layer.as_object() else {
            return false;
        };
        let keys_ok = if ver == Some(2) {
            exact_keys(
                o,
                &[
                    "bindingKey",
                    "materialLocator",
                    "textureSlot",
                    "mime",
                    "hash",
                    "byteSize",
                    "width",
                    "height",
                    "colorSpace",
                    "channelPacking",
                ],
            )
        } else {
            exact_keys(
                o,
                &[
                    "bindingKey",
                    "materialLocator",
                    "textureSlot",
                    "mime",
                    "hash",
                    "byteSize",
                    "width",
                    "height",
                ],
            )
        };
        if !keys_ok || o.get("mime").and_then(Value::as_str) != Some("image/png") {
            return false;
        }
        let slot = o.get("textureSlot").and_then(Value::as_str).unwrap_or("");
        let Some((_, cs, cp, _)) = TEXTURE_CHANNELS.iter().find(|(name, _, _, _)| *name == slot)
        else {
            return false;
        };
        if ver == Some(1) && slot != "baseColor" {
            return false;
        }
        if ver == Some(2)
            && (o.get("colorSpace").and_then(Value::as_str) != Some(*cs)
                || o.get("channelPacking").and_then(Value::as_str) != Some(*cp))
        {
            return false;
        }
        if !o
            .get("bindingKey")
            .and_then(Value::as_str)
            .is_some_and(|s| is_safe_simple_id(s, 128))
        {
            return false;
        }
        if !o
            .get("materialLocator")
            .and_then(Value::as_str)
            .is_some_and(|s| {
                s.len() <= 256 && (s.starts_with("gltf-material:") || s.starts_with("scene-path:"))
            })
        {
            return false;
        }
        let Some(hash) = o
            .get("hash")
            .and_then(Value::as_str)
            .filter(|s| is_sha256_prefixed(s))
        else {
            return false;
        };
        let w = o.get("width").and_then(Value::as_u64).unwrap_or(0);
        let h = o.get("height").and_then(Value::as_u64).unwrap_or(0);
        let bs = o.get("byteSize").and_then(Value::as_u64).unwrap_or(0);
        if !(1..=4096).contains(&w) || !(1..=4096).contains(&h) || !(1..=8_388_608).contains(&bs) {
            return false;
        }
        let loc = o
            .get("materialLocator")
            .and_then(Value::as_str)
            .unwrap_or("");
        let identity = format!("{loc}\0{slot}");
        if identity <= last_id {
            return false;
        }
        last_id = identity;
        if let Some(&prev) = by_hash.get(hash) {
            if prev != (bs, w, h) {
                return false;
            }
        } else {
            pixels = pixels.saturating_add(w * h);
            by_hash.insert(hash.to_string(), (bs, w, h));
        }
    }
    pixels <= 2 * 4096 * 4096
}

pub(super) fn check_scene3d_camera_basics(
    scene3d: &Value,
    cam: &Value,
) -> Result<(), &'static str> {
    let s = scene3d
        .as_object()
        .ok_or("고정한 장면 좌표계, 개체 또는 카메라를 다시 열 수 없어요.")?;
    let coord_ok = s
        .get("coordinateSystem")
        .and_then(Value::as_object)
        .is_none_or(|c| {
            c.get("upAxis")
                .and_then(Value::as_str)
                .is_none_or(|u| u == "Y")
                && c.get("handedness")
                    .and_then(Value::as_str)
                    .is_none_or(|h| h == "right")
        });
    let c = cam
        .as_object()
        .ok_or("고정한 장면 좌표계, 개체 또는 카메라를 다시 열 수 없어요.")?;
    let near_ok = c
        .get("near")
        .and_then(Value::as_f64)
        .is_some_and(|n| n.is_finite() && n > 0.0);
    let far_ok = c
        .get("far")
        .and_then(Value::as_f64)
        .is_some_and(|f| f.is_finite() && f > c.get("near").and_then(Value::as_f64).unwrap_or(0.0));
    if !coord_ok || !near_ok || !far_ok {
        return Err("고정한 장면 좌표계, 개체 또는 카메라를 다시 열 수 없어요.");
    }
    Ok(())
}

pub(super) fn has_pretty_whitespace_outside_strings(raw: &str) -> bool {
    let mut in_str = false;
    let mut escaped = false;
    for b in raw.bytes() {
        if in_str {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_str = false;
            }
        } else if b == b'"' {
            in_str = true;
        } else if matches!(b, b'\n' | b'\r' | b'\t') {
            return true;
        }
    }
    false
}
