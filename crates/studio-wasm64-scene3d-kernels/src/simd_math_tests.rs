//! `simd_math.rs` 단위 테스트.

use super::hypot3_f64;

#[test]
fn hypot3_matches_v8_kahan_bits_and_edge_cases() {
    assert_eq!(hypot3_f64(0.0, -0.0, 0.0).to_bits(), 0.0_f64.to_bits());
    assert!(hypot3_f64(f64::INFINITY, f64::NAN, 0.0).is_infinite());
    assert!(hypot3_f64(f64::NAN, 1.0, 2.0).is_nan());
    assert_eq!(
        hypot3_f64(1.0, 0.707_106_781_186_547_5, 0.707_106_781_186_547_5).to_bits(),
        core::f64::consts::SQRT_2.to_bits() - 1
    );
    assert_eq!(
        hypot3_f64(
            3.516_792_459_068_073,
            1.325_309_310_649_827,
            2.838_537_743_743_169
        )
        .to_bits(),
        4.709_731_467_048_599_f64.to_bits()
    );
    assert_eq!(
        hypot3_f64(
            2.838_537_743_743_169,
            3.516_792_459_068_073,
            1.325_309_310_649_827
        )
        .to_bits(),
        4.709_731_467_048_598_f64.to_bits()
    );
    assert_eq!(
        hypot3_f64(1e200, 1e200, 1e200).to_bits(),
        1.732_050_807_568_877_3e200_f64.to_bits()
    );
    assert_eq!(
        hypot3_f64(1e-200, 1e-200, 1e-200).to_bits(),
        1.732_050_807_568_877_2e-200_f64.to_bits()
    );
}
