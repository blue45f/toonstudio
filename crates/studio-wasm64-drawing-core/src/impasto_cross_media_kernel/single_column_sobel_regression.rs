use super::apply_impasto_sobel_relief_rgba;

#[test]
fn vertical_height_gradient_matches_a_constant_width_two_column_image() {
    let height = [0.0, 0.5, 1.0];
    let expanded = [0.0, 0.0, 0.5, 0.5, 1.0, 1.0];
    let src = [128, 128, 128, 255].repeat(3);
    let src_wide = [128, 128, 128, 255].repeat(6);
    let mut out = [0; 12];
    let mut wide = [0; 24];
    let params = [90.0, 45.0, 1.0, 0.5, 1.0];
    apply_impasto_sobel_relief_rgba(&src, &height, &height, 1, 3, &params, &mut out).unwrap();
    apply_impasto_sobel_relief_rgba(&src_wide, &expanded, &expanded, 2, 3, &params, &mut wide)
        .unwrap();
    for y in 0..3 {
        assert_eq!(&out[y * 4..y * 4 + 4], &wide[y * 8..y * 8 + 4]);
    }
    assert_ne!(out[0], 128);
}
