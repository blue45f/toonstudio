use super::*;
/// 다중 핀 MLS/ARAP 강체(Rigid) 2D 메쉬 워프 커널 (Schaefer et al., SIGGRAPH 2006).
///
/// - 0개 핀: 항등 변환
/// - 1개 핀: 순수 평행이동
/// - 2개 이상 핀: 각 정점마다 역거리 가중치 `w_i = weight / d_i^(2*alpha)`로 최적 2D 강체 회전 `R(theta)`을
///   닫힌 해(closed-form)로 계산해 국소 비틀림과 반전을 방지한다.
pub fn warp_mesh_rigid_mls(
    vertices: &[[f32; 2]],
    pins: &[WarpPin],
    alpha: f32,
) -> Result<Vec<[f32; 2]>, DrawingCoreError> {
    if !alpha.is_finite() || alpha <= 0.0 {
        return Err(DrawingCoreError::InvalidParameter { name: "alpha" });
    }
    for v in vertices {
        if !v[0].is_finite() || !v[1].is_finite() {
            return Err(DrawingCoreError::InvalidParameter { name: "vertex" });
        }
    }
    for p in pins {
        if !p.rest[0].is_finite()
            || !p.rest[1].is_finite()
            || !p.target[0].is_finite()
            || !p.target[1].is_finite()
            || !p.weight.is_finite()
            || p.weight <= 0.0
        {
            return Err(DrawingCoreError::InvalidParameter { name: "pin" });
        }
    }

    if pins.is_empty() {
        return Ok(vertices.to_vec());
    }
    if pins.len() == 1 {
        let dx = pins[0].target[0] - pins[0].rest[0];
        let dy = pins[0].target[1] - pins[0].rest[1];
        return Ok(vertices.iter().map(|v| [v[0] + dx, v[1] + dy]).collect());
    }

    let mut weights = vec![0.0_f64; pins.len()];
    let mut deformed = Vec::with_capacity(vertices.len());
    let alpha_f64 = f64::from(alpha);

    for &v in vertices {
        let vx = f64::from(v[0]);
        let vy = f64::from(v[1]);

        let mut exact_pin_target: Option<[f32; 2]> = None;
        let mut w_sum = 0.0_f64;
        let mut p_star_x = 0.0_f64;
        let mut p_star_y = 0.0_f64;
        let mut q_star_x = 0.0_f64;
        let mut q_star_y = 0.0_f64;

        for (i, pin) in pins.iter().enumerate() {
            let dx = vx - f64::from(pin.rest[0]);
            let dy = vy - f64::from(pin.rest[1]);
            let dist_sq = dx * dx + dy * dy;
            if dist_sq < 1e-12 {
                exact_pin_target = Some(pin.target);
                break;
            }
            let wi = f64::from(pin.weight) / dist_sq.powf(alpha_f64);
            weights[i] = wi;
            w_sum += wi;
            p_star_x += wi * f64::from(pin.rest[0]);
            p_star_y += wi * f64::from(pin.rest[1]);
            q_star_x += wi * f64::from(pin.target[0]);
            q_star_y += wi * f64::from(pin.target[1]);
        }

        if let Some(target) = exact_pin_target {
            deformed.push(target);
            continue;
        }

        if w_sum <= 1e-18 {
            deformed.push(v);
            continue;
        }

        p_star_x /= w_sum;
        p_star_y /= w_sum;
        q_star_x /= w_sum;
        q_star_y /= w_sum;

        // 2D 최적 강체 회전 R(theta) = [[cos, -sin], [sin, cos]] 닫힌 해 계산
        let mut cos_num = 0.0_f64;
        let mut sin_num = 0.0_f64;
        for (i, pin) in pins.iter().enumerate() {
            let wi = weights[i];
            let ph_x = f64::from(pin.rest[0]) - p_star_x;
            let ph_y = f64::from(pin.rest[1]) - p_star_y;
            let qh_x = f64::from(pin.target[0]) - q_star_x;
            let qh_y = f64::from(pin.target[1]) - q_star_y;
            cos_num += wi * (ph_x * qh_x + ph_y * qh_y);
            sin_num += wi * (ph_x * qh_y - ph_y * qh_x);
        }

        let norm = cos_num.hypot(sin_num);
        let (cos_t, sin_t) = if norm > 1e-12 {
            (cos_num / norm, sin_num / norm)
        } else {
            (1.0, 0.0)
        };

        let vh_x = vx - p_star_x;
        let vh_y = vy - p_star_y;
        let out_x = cos_t * vh_x - sin_t * vh_y + q_star_x;
        let out_y = sin_t * vh_x + cos_t * vh_y + q_star_y;
        deformed.push([out_x as f32, out_y as f32]);
    }

    Ok(deformed)
}
