use super::*;

fn default_native_transport(os: HostOs, unified_memory: bool) -> ZeroCopyTransport {
    match os {
        HostOs::MacOs | HostOs::Ios => {
            if unified_memory {
                ZeroCopyTransport::AppleUnifiedMemoryIoSurface
            } else {
                ZeroCopyTransport::BrowserArrayBufferCopy
            }
        }
        HostOs::Windows => ZeroCopyTransport::WindowsDxgiSharedHandle,
        HostOs::Linux => ZeroCopyTransport::LinuxDmaBufFd,
        HostOs::Android => ZeroCopyTransport::AndroidHardwareBuffer,
        HostOs::BrowserSandbox => ZeroCopyTransport::BrowserArrayBufferCopy,
    }
}

fn default_native_graphics_backend(os: HostOs) -> GraphicsBackend {
    match os {
        HostOs::MacOs | HostOs::Ios => GraphicsBackend::Metal3,
        HostOs::Windows => GraphicsBackend::DirectX12,
        HostOs::Linux | HostOs::Android => GraphicsBackend::Vulkan13,
        HostOs::BrowserSandbox => GraphicsBackend::WebGpuWgsl,
    }
}

struct SessionFingerprintInput {
    vendor: GpuVendor,
    os: HostOs,
    backend: GraphicsBackend,
    upscaler: UpscalerKind,
    low_latency: LowLatencyKind,
    npu: NpuBackend,
    transport: ZeroCopyTransport,
    frame_budget_us: u32,
}

fn compute_session_fingerprint(input: &SessionFingerprintInput) -> u32 {
    let canonical = format!(
        "{}|{}|{:?}|{:?}|{:?}|{:?}|{:?}|{}",
        input.vendor.as_str(),
        input.os.as_str(),
        input.backend,
        input.upscaler,
        input.low_latency,
        input.npu,
        input.transport,
        input.frame_budget_us
    );
    crc32_ieee(canonical.as_bytes())
}

/// 호스트 OS·하드웨어 프로브 서술자를 바탕으로 최적 네이티브 업스케일러·저지연·NPU 조합을 결정론적으로 협상한다.
pub fn negotiate_native_bridge_session(
    probe: &HostHardwareProbe,
) -> Result<NativeBridgeSessionPlan, BridgeError> {
    if !(15..=480).contains(&probe.target_fps) {
        return Err(BridgeError::InvalidTargetFps {
            fps: probe.target_fps,
        });
    }

    let frame_budget_us = 1_000_000u32 / probe.target_fps;

    // 브라우저 샌드박스에서는 네이티브 핸들이 격리되므로 즉시 WebGPU WGSL 안전 경로로 폴백한다.
    if probe.os == HostOs::BrowserSandbox || probe.vendor == GpuVendor::WebGpuFallback {
        let reason = if probe.os == HostOs::BrowserSandbox {
            String::from("browser-sandbox-webgpu-fallback")
        } else {
            String::from("vendor-unspecified-webgpu-fallback")
        };
        let upscaler = UpscalerKind::WebGpuWgslBicubicCas;
        let low_latency = LowLatencyKind::WebGpuQueuePacing;
        let npu_backend = NpuBackend::WebGpuComputeShaderFallback;
        let transport = ZeroCopyTransport::BrowserArrayBufferCopy;
        let graphics_backend = GraphicsBackend::WebGpuWgsl;
        let fingerprint = compute_session_fingerprint(&SessionFingerprintInput {
            vendor: GpuVendor::WebGpuFallback,
            os: probe.os,
            backend: graphics_backend,
            upscaler,
            low_latency,
            npu: npu_backend,
            transport,
            frame_budget_us,
        });
        return Ok(NativeBridgeSessionPlan {
            vendor: GpuVendor::WebGpuFallback,
            os: probe.os,
            graphics_backend,
            upscaler,
            low_latency,
            npu_backend,
            transport,
            is_native_accelerated: false,
            zero_copy_enabled: false,
            frame_budget_us,
            recommended_flags: FLAG_FALLBACK_WEBGPU,
            estimated_speedup_x100: upscaler.estimated_speedup_x100(),
            fallback_reason: Some(reason),
            session_fingerprint: fingerprint,
        });
    }

    let (graphics_backend, upscaler, low_latency, npu_backend, transport, fallback_reason) =
        match probe.vendor {
            GpuVendor::Apple => {
                let backend =
                    if probe.supports_metal3 && matches!(probe.os, HostOs::MacOs | HostOs::Ios) {
                        GraphicsBackend::Metal3
                    } else {
                        GraphicsBackend::WebGpuWgsl
                    };
                let up = if backend == GraphicsBackend::Metal3 {
                    if probe.supports_metalfx_temporal {
                        UpscalerKind::MetalFxTemporal
                    } else if probe.supports_metalfx_spatial {
                        UpscalerKind::MetalFxSpatial
                    } else {
                        UpscalerKind::WebGpuWgslBicubicCas
                    }
                } else {
                    UpscalerKind::WebGpuWgslBicubicCas
                };
                let latency = if backend == GraphicsBackend::Metal3 {
                    LowLatencyKind::AppleMetalDirectPresent
                } else {
                    LowLatencyKind::WebGpuQueuePacing
                };
                let npu = if probe.supports_apple_ane {
                    NpuBackend::AppleCoreMlAne
                } else {
                    NpuBackend::WebGpuComputeShaderFallback
                };
                let tr = if backend == GraphicsBackend::Metal3 {
                    default_native_transport(probe.os, probe.unified_memory)
                } else {
                    ZeroCopyTransport::BrowserArrayBufferCopy
                };
                let reason = if backend != GraphicsBackend::Metal3 {
                    Some(String::from("apple-metal3-unavailable-webgpu-fallback"))
                } else {
                    None
                };
                (backend, up, latency, npu, tr, reason)
            }
            GpuVendor::Nvidia => {
                let backend = default_native_graphics_backend(probe.os);
                let up = if probe.supports_dlss4_transformer {
                    if probe.allow_multi_frame_gen {
                        UpscalerKind::Dlss4TransformerMultiFrameGen
                    } else {
                        UpscalerKind::Dlss4TransformerSr
                    }
                } else if probe.supports_dlss35 {
                    UpscalerKind::Dlss35RayReconstruction
                } else {
                    UpscalerKind::WebGpuWgslBicubicCas
                };
                let latency = if probe.supports_reflex2_frame_warp {
                    LowLatencyKind::NvidiaReflex2FrameWarp
                } else {
                    LowLatencyKind::WebGpuQueuePacing
                };
                let npu = if probe.supports_tensor_fp8_int4 && probe.supports_nvidia_ofa {
                    NpuBackend::NvidiaTensorCoreFp8Int4Ofa
                } else if probe.supports_tensor_fp8_int4 {
                    NpuBackend::NvidiaTensorCoreFp8Int4
                } else {
                    NpuBackend::WebGpuComputeShaderFallback
                };
                let tr = default_native_transport(probe.os, probe.unified_memory);
                (backend, up, latency, npu, tr, None)
            }
            GpuVendor::Amd => {
                let backend = default_native_graphics_backend(probe.os);
                let up = match probe.amd_fsr {
                    AmdFsrCapability::Fsr41Int8Full => UpscalerKind::Fsr41Int8Full,
                    AmdFsrCapability::Fsr41Int8Lite => UpscalerKind::Fsr41Int8Lite,
                    AmdFsrCapability::Fsr3 => {
                        if probe.allow_multi_frame_gen {
                            UpscalerKind::Fsr3FrameGen
                        } else {
                            UpscalerKind::Fsr2Temporal
                        }
                    }
                    AmdFsrCapability::Fsr2 => UpscalerKind::Fsr2Temporal,
                    AmdFsrCapability::Fsr1 => UpscalerKind::Fsr1Spatial,
                    AmdFsrCapability::None => UpscalerKind::WebGpuWgslBicubicCas,
                };
                let latency = if probe.supports_anti_lag2 {
                    LowLatencyKind::AmdRadeonAntiLag2
                } else {
                    LowLatencyKind::WebGpuQueuePacing
                };
                let npu = if probe.amd_xdna_generation >= 2 {
                    NpuBackend::AmdRyzenAiXdna2
                } else if probe.amd_xdna_generation == 1 {
                    NpuBackend::AmdRyzenAiXdna1
                } else {
                    NpuBackend::WebGpuComputeShaderFallback
                };
                let tr = default_native_transport(probe.os, probe.unified_memory);
                (backend, up, latency, npu, tr, None)
            }
            GpuVendor::Intel => {
                let backend = default_native_graphics_backend(probe.os);
                let up = match probe.intel_xess {
                    IntelXessCapability::Xess2XmxFrameGen => {
                        if probe.allow_multi_frame_gen {
                            UpscalerKind::Xess2XmxFrameGen
                        } else {
                            UpscalerKind::Xess2XmxSr
                        }
                    }
                    IntelXessCapability::Xess2Dp4a => UpscalerKind::Xess2Dp4a,
                    IntelXessCapability::Xess1 => UpscalerKind::Xess1,
                    IntelXessCapability::None => UpscalerKind::WebGpuWgslBicubicCas,
                };
                let latency = if probe.supports_xell {
                    LowLatencyKind::IntelXeLl
                } else {
                    LowLatencyKind::WebGpuQueuePacing
                };
                let npu = if probe.supports_intel_ai_boost {
                    NpuBackend::IntelAiBoostNpu
                } else {
                    NpuBackend::WebGpuComputeShaderFallback
                };
                let tr = default_native_transport(probe.os, probe.unified_memory);
                (backend, up, latency, npu, tr, None)
            }
            GpuVendor::Arm => {
                let backend = default_native_graphics_backend(probe.os);
                let up = if probe.supports_arm_nss {
                    UpscalerKind::ArmNss
                } else if probe.supports_arm_asr {
                    UpscalerKind::ArmAsr
                } else {
                    UpscalerKind::WebGpuWgslBicubicCas
                };
                let latency = LowLatencyKind::ArmFramePacing;
                let npu = if probe.supports_arm_kleidiai_sme2 {
                    NpuBackend::ArmKleidiAiSme2
                } else if probe.supports_arm_ethos_u {
                    NpuBackend::ArmEthosU
                } else {
                    NpuBackend::WebGpuComputeShaderFallback
                };
                let tr = default_native_transport(probe.os, probe.unified_memory);
                (backend, up, latency, npu, tr, None)
            }
            GpuVendor::Qualcomm => {
                let backend = default_native_graphics_backend(probe.os);
                let up = if probe.supports_snapdragon_gsr2 {
                    UpscalerKind::SnapdragonGsr2
                } else {
                    UpscalerKind::WebGpuWgslBicubicCas
                };
                let latency = LowLatencyKind::QualcommFramePacing;
                let npu = if probe.supports_hexagon_qnn_htp {
                    NpuBackend::QualcommHexagonQnnHtp
                } else {
                    NpuBackend::WebGpuComputeShaderFallback
                };
                let tr = default_native_transport(probe.os, probe.unified_memory);
                (backend, up, latency, npu, tr, None)
            }
            GpuVendor::WebGpuFallback => unreachable!(),
        };

    let is_native_accelerated = graphics_backend != GraphicsBackend::WebGpuWgsl
        && (upscaler != UpscalerKind::WebGpuWgslBicubicCas || npu_backend.is_native_npu());
    let zero_copy_enabled = is_native_accelerated && transport.is_zero_copy();

    let mut flags = 0u32;
    if zero_copy_enabled {
        flags |= FLAG_ZERO_COPY_SHM;
    }
    if low_latency.is_native_hardware_sync() {
        flags |= FLAG_LOW_LATENCY_MARK;
    }
    if npu_backend.is_native_npu() {
        flags |= FLAG_NPU_ASSISTED;
    }
    if upscaler.uses_multi_frame_gen() {
        flags |= FLAG_MULTI_FRAME_GEN;
    }
    if !is_native_accelerated {
        flags |= FLAG_FALLBACK_WEBGPU;
    }

    let fingerprint = compute_session_fingerprint(&SessionFingerprintInput {
        vendor: probe.vendor,
        os: probe.os,
        backend: graphics_backend,
        upscaler,
        low_latency,
        npu: npu_backend,
        transport,
        frame_budget_us,
    });

    Ok(NativeBridgeSessionPlan {
        vendor: probe.vendor,
        os: probe.os,
        graphics_backend,
        upscaler,
        low_latency,
        npu_backend,
        transport,
        is_native_accelerated,
        zero_copy_enabled,
        frame_budget_us,
        recommended_flags: flags,
        estimated_speedup_x100: upscaler.estimated_speedup_x100(),
        fallback_reason,
        session_fingerprint: fingerprint,
    })
}
