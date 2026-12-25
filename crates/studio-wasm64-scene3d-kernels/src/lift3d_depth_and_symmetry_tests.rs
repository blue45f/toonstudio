//! `lift3d_depth_and_symmetry.rs` 단위 테스트.

use super::*;

fn naive_chamfer_ref(cells: &[u8], w: usize, h: usize) -> Vec<i32> {
    let far = ((w + h) as i32) * 4;
    let mut d: Vec<i32> = cells
        .iter()
        .map(|&c| if c == 1 { far } else { 0 })
        .collect();
    let at = |buf: &[i32], x: isize, y: isize| -> i32 {
        if x < 0 || y < 0 || x >= w as isize || y >= h as isize {
            0
        } else {
            buf[(y as usize) * w + (x as usize)]
        }
    };
    for y in 0..h as isize {
        for x in 0..w as isize {
            let i = (y as usize) * w + (x as usize);
            if d[i] == 0 {
                continue;
            }
            d[i] = d[i]
                .min(at(&d, x - 1, y - 1) + 4)
                .min(at(&d, x, y - 1) + 3)
                .min(at(&d, x + 1, y - 1) + 4)
                .min(at(&d, x - 1, y) + 3);
        }
    }
    for y in (0..h as isize).rev() {
        for x in (0..w as isize).rev() {
            let i = (y as usize) * w + (x as usize);
            if d[i] == 0 {
                continue;
            }
            d[i] = d[i]
                .min(at(&d, x + 1, y + 1) + 4)
                .min(at(&d, x, y + 1) + 3)
                .min(at(&d, x - 1, y + 1) + 4)
                .min(at(&d, x + 1, y) + 3);
        }
    }
    d
}

#[test]
fn chamfer_matches_naive_across_boundary_shapes() {
    for &(w, h) in &[
        (1, 1),
        (1, 5),
        (5, 1),
        (2, 2),
        (2, 3),
        (3, 2),
        (9, 9),
        (21, 17),
    ] {
        let ones = vec![1u8; w * h];
        let (got, max_d) = compute_chamfer_distance_i32(&ones, w, h).unwrap();
        let want = naive_chamfer_ref(&ones, w, h);
        assert_eq!(got, want, "all-ones {w}x{h}");
        assert_eq!(max_d, want.iter().copied().max().unwrap_or(0));

        let mut sparse = vec![0u8; w * h];
        let mut seed = (w * 31 + h * 17 + 7) as u64;
        for cell in &mut sparse {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
            *cell = u8::from(!(seed >> 33).is_multiple_of(3));
        }
        let (got_s, max_s) = compute_chamfer_distance_i32(&sparse, w, h).unwrap();
        let want_s = naive_chamfer_ref(&sparse, w, h);
        assert_eq!(got_s, want_s, "sparse {w}x{h}");
        assert_eq!(max_s, want_s.iter().copied().max().unwrap_or(0));
    }
}

#[test]
fn depth_profiles_relief_and_smoothing_preserve_contract() {
    let (w, h) = (25, 25);
    let mut cells = vec![0u8; w * h];
    for y in 2..23 {
        for x in 2..23 {
            cells[y * w + x] = 1;
        }
    }
    let mut out = vec![0.0; w * h];
    for profile in [
        Lift3dDepthProfile::Round,
        Lift3dDepthProfile::Soft,
        Lift3dDepthProfile::Slab,
    ] {
        let cfg = Lift3dDepthConfig {
            profile,
            relief_gamma: 1.0,
            invert_relief: false,
            edge_taper: 0.0,
            smoothing: 2,
            pin_rim: true,
        };
        let max_d = build_lift3d_depth_field_f64(&cells, None, w, h, &cfg, &mut out).unwrap();
        assert!((max_d - 11.0).abs() < 1e-12);
        assert_eq!(out[2 * w + 2], 0.0);
        assert!(out[12 * w + 12] > 0.96);
    }
    let lum: Vec<f64> = (0..w * h)
        .map(|i| (i / w) as f64 / (h - 1) as f64)
        .collect();
    let relief = Lift3dDepthConfig {
        profile: Lift3dDepthProfile::Relief,
        relief_gamma: 1.0,
        invert_relief: false,
        edge_taper: 0.35,
        smoothing: 1,
        pin_rim: false,
    };
    build_lift3d_depth_field_f64(&cells, Some(&lum), w, h, &relief, &mut out).unwrap();
    assert!(out[20 * w + 12] > out[4 * w + 12]);
}

#[test]
fn symmetry_handles_out_of_grid_union_and_blending() {
    let (w, h) = (8, 4);
    let row = [0u8, 1, 0, 1, 1, 1, 1, 1];
    let mut cells = vec![0u8; w * h];
    for y in 0..h {
        cells[y * w..(y + 1) * w].copy_from_slice(&row);
    }
    let sym = find_lift3d_symmetry_axis_f64(&cells, w, h, 0.82).unwrap();
    assert!(sym.found && sym.score < 0.83 && !sym.confident);

    let sym_cells = vec![1u8; 7];
    let mut heights = vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0];
    let applied =
        apply_lift3d_symmetry_heights_f64(&sym_cells, 7, 1, None, &mut heights, 3.0, 1.0).unwrap();
    assert!(applied && heights[0] == 0.5 && heights[6] == 0.5 && heights[3] == 1.0);
}

#[test]
fn card_depth_gaps_handles_empty_single_adjacent_and_multi_card_jumps() {
    assert_eq!(
        count_lift3d_card_depth_gaps(&[], 0, 3, 2).unwrap(),
        [0, 0, 0]
    );
    assert_eq!(
        count_lift3d_card_depth_gaps(&[1, 1, 1, 1], 1, 2, 2).unwrap(),
        [0, 0, 0]
    );
    assert_eq!(
        count_lift3d_card_depth_gaps(&[1, 0, 0, 1], 2, 2, 1).unwrap(),
        [1, 0, 0]
    );
    let mut cards = vec![0u8; 5 * 6];
    for (card, face) in [(0usize, 0usize), (3, 1), (4, 2), (1, 3), (0, 5)] {
        cards[card * 6 + face] = 1;
    }
    assert_eq!(
        count_lift3d_card_depth_gaps(&cards, 5, 3, 2).unwrap(),
        [4, 2, 4]
    );
    assert_eq!(
        count_lift3d_card_depth_gaps(&[], 0, 0, 2),
        Err(Scene3dKernelError::InvalidDimensions)
    );
    assert_eq!(
        count_lift3d_card_depth_gaps(&[], 0, 65_536, 32_768),
        Err(Scene3dKernelError::InvalidDimensions)
    );
    assert_eq!(
        count_lift3d_card_depth_gaps(&[], 0, 1, (i32::MAX as usize) + 1),
        Err(Scene3dKernelError::InvalidDimensions)
    );
    assert_eq!(
        count_lift3d_card_depth_gaps(&[1, 0], 2, 2, 1),
        Err(Scene3dKernelError::BufferLengthMismatch)
    );
}

#[test]
fn normalize_positions_preserves_signed_zero_bits_across_mixed_parity_lanes() {
    let pos_first = [
        0.0, 1.0, -0.0, -0.0, 0.0, 0.0, 0.0, -0.0, -0.0, -0.0, 1.0, 0.0,
    ];
    let (mut out, mut bnd) = ([0.0; 12], [0.0; 6]);
    assert_eq!(
        normalize_lift3d_positions_f64(&pos_first, 2.0, &mut out, &mut bnd).unwrap(),
        4
    );
    assert_eq!(out[4].to_bits(), 0.0_f64.to_bits());
    assert_eq!(out[7].to_bits(), (-0.0_f64).to_bits());
    assert_eq!(bnd[1].to_bits(), 0.0_f64.to_bits());
    assert_eq!(bnd[4].to_bits(), 2.0_f64.to_bits());

    let neg_first = [
        -0.0, 1.0, 0.0, 0.0, -0.0, -0.0, -0.0, 0.0, 0.0, 0.0, 1.0, -0.0,
    ];
    assert_eq!(
        normalize_lift3d_positions_f64(&neg_first, 2.0, &mut out, &mut bnd).unwrap(),
        4
    );
    assert_eq!(out[4].to_bits(), 0.0_f64.to_bits());
    assert_eq!(out[7].to_bits(), 0.0_f64.to_bits());
}

#[test]
fn normalize_positions_matches_js_and_rejects_invalid_without_mutation() {
    let (mut out, mut bnd) = ([-9.0; 6], [-9.0; 6]);
    assert_eq!(
        normalize_lift3d_positions_f64(&[10.0, 4.0, 0.0, 14.0, 8.0, 2.0], 2.0, &mut out, &mut bnd)
            .unwrap(),
        2
    );
    assert_eq!(
        (out, bnd),
        (
            [-1.0, 0.0, -0.5, 1.0, 2.0, 0.5],
            [-1.0, 0.0, -0.5, 1.0, 2.0, 0.5]
        )
    );
    let flat = [3.0, 5.0, -2.0, 7.0, 5.0 + 5e-10, 2.0];
    assert_eq!(
        normalize_lift3d_positions_f64(&flat, 4.0, &mut out, &mut bnd).unwrap(),
        2
    );
    assert_eq!((out[0], out[3], bnd[4]), (-2.0, 2.0, flat[4] - flat[1]));
    let mut one = [0.0; 3];
    assert_eq!(
        normalize_lift3d_positions_f64(&[10.0, 4.0, 2.0], 2.0, &mut one, &mut bnd).unwrap(),
        1
    );
    assert_eq!((one, bnd), ([0.0; 3], [0.0; 6]));

    let sentinel = [42.0; 6];
    let (mut g_out, mut g_bnd) = (sentinel, sentinel);
    for (bad, h) in [
        ([1.0, f64::NAN, 0.0, 2.0, 3.0, 0.0], 2.0),
        ([1.0, 0.0, f64::INFINITY, 2.0, 3.0, 0.0], 2.0),
        ([1.0, 0.0, 0.0, 2.0, 3.0, 0.0], 0.0),
        ([1.0, 0.0, 0.0, 2.0, 3.0, 0.0], f64::NAN),
        ([-1e308, 0.0, 0.0, 1e308, 1.0, 0.0], 100.0),
    ] {
        assert_eq!(
            normalize_lift3d_positions_f64(&bad, h, &mut g_out, &mut g_bnd),
            Err(Scene3dKernelError::InvalidParameter)
        );
        assert_eq!((g_out, g_bnd), (sentinel, sentinel));
    }
    assert_eq!(
        normalize_lift3d_positions_f64(&[], 2.0, &mut [], &mut g_bnd),
        Err(Scene3dKernelError::InvalidDimensions)
    );
}
