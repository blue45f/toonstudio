use super::*;

#[test]
fn masked_gaussian_blur_has_zero_bleed_across_selection_boundary() {
    let w = 12u32;
    let h = 12u32;
    let mut rgba = vec![0u8; (w * h * 4) as usize];
    let mut mask = vec![0u8; (w * h) as usize];

    for y in 0..h as usize {
        for x in 0..w as usize {
            let idx = (y * w as usize + x) * 4;
            if x < 6 {
                // 선택 내부: 빨강/노랑 패턴
                rgba[idx] = 240;
                rgba[idx + 1] = if (x + y) % 2 == 0 { 220 } else { 20 };
                rgba[idx + 2] = 10;
                rgba[idx + 3] = 255;
                mask[y * w as usize + x] = 255;
            } else {
                // 선택 외부: 순수 파랑 (절대 번지면 안 됨)
                rgba[idx] = 0;
                rgba[idx + 1] = 0;
                rgba[idx + 2] = 250;
                rgba[idx + 3] = 255;
                mask[y * w as usize + x] = 0;
            }
        }
    }

    let blurred = gaussian_blur_rgba_masked(&rgba, w, h, 2.0, Some(&mask)).expect("masked blur ok");
    for y in 0..h as usize {
        for x in 0..w as usize {
            let idx = (y * w as usize + x) * 4;
            if x >= 6 {
                // 외부 픽셀은 1비트도 변하지 않아야 한다 (외부 번짐 0%)
                assert_eq!(&blurred[idx..idx + 4], &[0, 0, 250, 255]);
            } else {
                // 내부 픽셀로 외부 파랑(250)이 유입되지 않아야 한다
                assert_eq!(blurred[idx + 2], 10);
            }
        }
    }
}

#[test]
fn unsharp_mask_enhances_edges_and_respects_threshold() {
    let w = 9u32;
    let h = 9u32;
    let mut rgba = vec![0u8; (w * h * 4) as usize];
    for y in 0..h as usize {
        for x in 0..w as usize {
            let idx = (y * w as usize + x) * 4;
            let v = if x < 4 { 80 } else { 180 };
            rgba[idx] = v;
            rgba[idx + 1] = v;
            rgba[idx + 2] = v;
            rgba[idx + 3] = 255;
        }
    }

    let sharpened = unsharp_mask_rgba(&rgba, w, h, 1.2, 1.5, 2).expect("unsharp ok");
    // 경계 왼쪽(x=3)은 더 어두워지고 오른쪽(x=4)은 더 밝아져 엣지 대비가 증가해야 한다.
    let left_edge = sharpened[(4 * 9 + 3) * 4];
    let right_edge = sharpened[(4 * 9 + 4) * 4];
    assert!(left_edge < 80, "왼쪽 엣지({left_edge}) < 80");
    assert!(right_edge > 180, "오른쪽 엣지({right_edge}) > 180");

    // 높은 임계값에서는 미세 변화 억제 확인
    let high_thresh = unsharp_mask_rgba(&rgba, w, h, 1.2, 1.5, 200).expect("high thresh ok");
    assert_eq!(high_thresh, rgba);
}

#[test]
fn mls_rigid_warp_recovers_exact_rigid_rotation_and_pin_interpolation() {
    let angle = std::f32::consts::FRAC_PI_4; // 45도 회전
    let cos_a = angle.cos();
    let sin_a = angle.sin();
    let tx = 15.0_f32;
    let ty = -8.5_f32;
    let transform = |p: [f32; 2]| -> [f32; 2] {
        [
            p[0] * cos_a - p[1] * sin_a + tx,
            p[0] * sin_a + p[1] * cos_a + ty,
        ]
    };

    let pin_rests = [[0.0, 0.0], [100.0, 0.0], [0.0, 100.0], [100.0, 100.0]];
    let pins: Vec<WarpPin> = pin_rests
        .iter()
        .map(|&r| WarpPin::new(r, transform(r)))
        .collect();

    let vertices = vec![[0.0, 0.0], [50.0, 50.0], [25.0, 75.0], [100.0, 100.0]];
    let warped = warp_mesh_rigid_mls(&vertices, &pins, 1.0).expect("mls rigid ok");

    for (v, out) in vertices.iter().zip(warped.iter()) {
        let expected = transform(*v);
        let err = (out[0] - expected[0]).hypot(out[1] - expected[1]);
        assert!(
            err < 1e-4,
            "강체 변환 복원 오차 과다: err={err}, out={out:?}, expected={expected:?}"
        );
    }

    // 0핀 항등 · 1핀 평행이동 · 비정상 alpha 오류 확인
    assert_eq!(
        warp_mesh_rigid_mls(&vertices, &[], 1.0).expect("0 pin"),
        vertices
    );
    let one_pin = vec![WarpPin::new([10.0, 10.0], [20.0, 25.0])];
    let translated = warp_mesh_rigid_mls(&[[1.0, 2.0]], &one_pin, 1.0).expect("1 pin");
    assert_eq!(translated, vec![[11.0, 17.0]]);
    assert!(warp_mesh_rigid_mls(&vertices, &pins, 0.0).is_err());
}
