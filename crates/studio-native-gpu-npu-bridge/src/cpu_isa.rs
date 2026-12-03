//! 호스트 CPU 명령어 집합(ISA) 런타임 기능 탐지 모듈.
//!
//! 브라우저 샌드박스에서는 접근할 수 없는 데스크톱 네이티브 컴패니언 전용 런타임 프로브로,
//! `x86_64`의 `AVX-512F`/`AVX-512BW`/`AVX2`/`FMA`/`SSE4.2`와
//! `aarch64`의 `NEON`/`DotProd`/`FP16`/`I8MM` 지원 여부를 실제 CPUID/OS 레지스터로 조회한다.

#![forbid(unsafe_code)]

use std::env;
use std::thread;

/// 실제 런타임에서 탐지된 호스트 CPU SIMD·벡터 명령어 프로파일.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CpuIsaProfile {
    pub arch: &'static str,
    pub best_simd_tier: &'static str,
    pub vector_width_bits: u16,
    pub logical_cores: usize,
    pub has_avx512f: bool,
    pub has_avx512bw: bool,
    pub has_avx2: bool,
    pub has_fma: bool,
    pub has_sse42: bool,
    pub has_neon: bool,
    pub has_dotprod: bool,
    pub has_fp16: bool,
    pub has_i8mm: bool,
}

impl CpuIsaProfile {
    /// 외부 JSON 크레이트 없이 결정론적 JSON 객체 문자열로 직렬화한다.
    #[must_use]
    pub fn to_json(&self) -> String {
        format!(
            concat!(
                "{{\"arch\":\"{}\",\"best_simd_tier\":\"{}\",\"vector_width_bits\":{},",
                "\"logical_cores\":{},\"features\":{{\"avx512f\":{},\"avx512bw\":{},",
                "\"avx2\":{},\"fma\":{},\"sse4_2\":{},\"neon\":{},\"dotprod\":{},",
                "\"fp16\":{},\"i8mm\":{}}}}}"
            ),
            self.arch,
            self.best_simd_tier,
            self.vector_width_bits,
            self.logical_cores,
            self.has_avx512f,
            self.has_avx512bw,
            self.has_avx2,
            self.has_fma,
            self.has_sse42,
            self.has_neon,
            self.has_dotprod,
            self.has_fp16,
            self.has_i8mm,
        )
    }
}

/// 현재 실행 중인 호스트 CPU의 실제 SIMD ISA 기능을 런타임 탐지한다.
#[must_use]
pub fn detect_host_cpu_isa() -> CpuIsaProfile {
    let logical_cores = thread::available_parallelism()
        .map(std::num::NonZeroUsize::get)
        .unwrap_or(1);

    #[cfg(target_arch = "x86_64")]
    {
        let has_avx512f = std::is_x86_feature_detected!("avx512f");
        let has_avx512bw = std::is_x86_feature_detected!("avx512bw");
        let has_avx2 = std::is_x86_feature_detected!("avx2");
        let has_fma = std::is_x86_feature_detected!("fma");
        let has_sse42 = std::is_x86_feature_detected!("sse4.2");

        let (best_simd_tier, vector_width_bits) = if has_avx512f && has_avx512bw {
            ("avx512bw", 512)
        } else if has_avx512f {
            ("avx512f", 512)
        } else if has_avx2 {
            ("avx2", 256)
        } else if has_sse42 {
            ("sse4.2", 128)
        } else {
            ("sse2", 128)
        };

        CpuIsaProfile {
            arch: env::consts::ARCH,
            best_simd_tier,
            vector_width_bits,
            logical_cores,
            has_avx512f,
            has_avx512bw,
            has_avx2,
            has_fma,
            has_sse42,
            has_neon: false,
            has_dotprod: false,
            has_fp16: false,
            has_i8mm: false,
        }
    }

    #[cfg(target_arch = "aarch64")]
    {
        let has_neon = std::arch::is_aarch64_feature_detected!("neon");
        let has_dotprod = std::arch::is_aarch64_feature_detected!("dotprod");
        let has_fp16 = std::arch::is_aarch64_feature_detected!("fp16");
        let has_i8mm = std::arch::is_aarch64_feature_detected!("i8mm");

        let (best_simd_tier, vector_width_bits) = if has_neon && has_i8mm {
            ("neon-i8mm", 128)
        } else if has_neon && has_dotprod {
            ("neon-dotprod", 128)
        } else if has_neon {
            ("neon", 128)
        } else {
            ("scalar", 64)
        };

        CpuIsaProfile {
            arch: env::consts::ARCH,
            best_simd_tier,
            vector_width_bits,
            logical_cores,
            has_avx512f: false,
            has_avx512bw: false,
            has_avx2: false,
            has_fma: false,
            has_sse42: false,
            has_neon,
            has_dotprod,
            has_fp16,
            has_i8mm,
        }
    }

    #[cfg(not(any(target_arch = "x86_64", target_arch = "aarch64")))]
    {
        CpuIsaProfile {
            arch: env::consts::ARCH,
            best_simd_tier: "scalar",
            vector_width_bits: 64,
            logical_cores,
            has_avx512f: false,
            has_avx512bw: false,
            has_avx2: false,
            has_fma: false,
            has_sse42: false,
            has_neon: false,
            has_dotprod: false,
            has_fp16: false,
            has_i8mm: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_cpu_isa_probe_matches_compile_arch_and_serializes_clean_json() {
        let profile = detect_host_cpu_isa();
        assert_eq!(profile.arch, env::consts::ARCH);
        assert!(profile.logical_cores >= 1);
        assert!(profile.vector_width_bits >= 64);

        #[cfg(target_arch = "aarch64")]
        {
            assert!(profile.has_neon);
            assert!(!profile.has_avx2);
            assert!(!profile.has_avx512f);
            assert_eq!(profile.vector_width_bits, 128);
        }

        #[cfg(target_arch = "x86_64")]
        {
            assert!(!profile.has_neon);
            assert!(profile.vector_width_bits >= 128);
        }

        let json = profile.to_json();
        assert!(json.starts_with('{') && json.ends_with('}'));
        assert!(json.contains("\"best_simd_tier\":\""));
        assert!(json.contains("\"vector_width_bits\":"));
    }
}
