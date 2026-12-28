//! 이미지 모델링 요청을 예산 원장에 올리기 전에 촬영 방향과 공급자 제약을 확정한다.

use super::three_d_input::ValidatedBinaryInput;
use serde_json::{Map, Value};

pub(super) fn validate_model_views(
    mode: &str,
    images: &[ValidatedBinaryInput],
    options: &Map<String, Value>,
) -> Result<(), &'static str> {
    let studio = options.get("surface").and_then(Value::as_str) == Some("studio");
    match mode {
        "image-to-3d" if images.len() == 1 => {}
        "multiview-to-3d" if studio && (2..=4).contains(&images.len()) => {
            let mut views = images.iter().map(|img| img.label.as_deref());
            if views.next() != Some(Some("front"))
                || views.next() != Some(Some("back"))
                || !matches!(
                    views.collect::<Vec<_>>().as_slice(),
                    [] | [Some("left") | Some("right")] | [Some("left"), Some("right")]
                )
            {
                return Err("정면과 뒷면을 먼저 지정하고 왼쪽과 오른쪽 이미지는 방향별로 한 장씩 추가해 주세요.");
            }
        }
        "multiview-to-3d" => {
            return Err("VARCO 3D Studio에서는 방향을 지정한 사진 2~4장을 사용할 수 있어요.")
        }
        _ => return Err("VARCO 3D는 한 장 또는 여러 방향의 사진으로 모델을 만들 수 있어요."),
    }
    if images.iter().any(|img| {
        !matches!(
            img.mime_type.as_str(),
            "image/png" | "image/jpeg" | "image/webp"
        ) || img.bytes.is_empty()
            || img.bytes.len() > 10_000_000
    }) {
        return Err("PNG·JPEG·WebP 이미지를 한 장에 10MB 이내로 준비해 주세요.");
    }
    let max_faces = if !studio {
        300_000
    } else if options.get("meshMode").and_then(Value::as_str) == Some("Quad") {
        100_000
    } else {
        2_000_000
    };
    if options
        .get("targetFaceCount")
        .is_some_and(|v| !v.as_u64().is_some_and(|n| (1_000..=max_faces).contains(&n)))
    {
        return Err("선택한 모델 형식에 맞는 면 수를 지정해 주세요.");
    }
    if studio
        && options
            .get("textureResolution")
            .is_some_and(|v| !matches!(v.as_u64(), Some(1024 | 2048 | 4096)))
    {
        return Err("텍스처는 1024, 2048, 4096 중 하나를 선택해 주세요.");
    }
    Ok(())
}
