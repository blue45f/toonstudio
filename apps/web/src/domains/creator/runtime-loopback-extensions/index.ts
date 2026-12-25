/**
 * Wave 72 공개 배럴 진입점 (`studio-supergap-runtime-hub`).
 *
 * - `desktop-loopback-bridge-transport`: 127.0.0.1/localhost 허용 목록 강제 루프백 HTTP IPC 클라이언트
 * - `studio-supergap-runtime-hub`: Wave 54~67 및 확장 슬롯(Wave 68~70+) 통합 지연 로드 런타임 허브
 * - `StudioSupergapStatusDrawer`: Calm Atelier 규격 런타임 엔진 상태 드로어 UI
 */

export {
  DEFAULT_DESKTOP_LOOPBACK_PORT,
  DEFAULT_LOOPBACK_TIMEOUT_MS,
  DESKTOP_LOOPBACK_PAIRING_STORAGE_KEY,
  DesktopLoopbackBridgeTransport,
  LOOPBACK_HEALTH_ENDPOINT_PATH,
  LOOPBACK_IPC_ENDPOINT_PATH,
  LOOPBACK_PROBE_ENDPOINT_PATH,
  LoopbackBridgeSecurityError,
  LoopbackBridgeTransportError,
  assertValidLoopbackBaseUrl,
  hasExplicitDesktopLoopbackPairing,
  probeDesktopLoopbackBridge,
  readPairedDesktopLoopbackBridgeConfig,
  type DesktopLoopbackBridgeConfig,
  type DesktopLoopbackHealthResponse,
  type DesktopLoopbackProbeConnected,
  type DesktopLoopbackProbeFallback,
  type DesktopLoopbackProbeResponse,
  type DesktopLoopbackProbeResult,
  type LoopbackSecurityErrorCode,
  type LoopbackTransportErrorCode,
  type StoredDesktopLoopbackPairing,
} from "./desktop-loopback-bridge-transport";

export {
  createStudioSupergapRuntimeHub,
  type BuiltinSupergapSubsystemId,
  type HardwareBridgeStatus,
  type StudioSupergapHubSnapshot,
  type StudioSupergapRuntimeHub,
  type StudioSupergapRuntimeHubOptions,
  type SupergapExtensionExecutionContext,
  type SupergapExtensionExecutionOutput,
  type SupergapExtensionSubsystemDefinition,
  type SupergapRuntimeReport,
  type SupergapSubsystemExecutionResult,
  type SupergapSubsystemMetadata,
  type SupergapSubsystemStatus,
} from "./studio-capability-runtime-hub";

export {
  StudioSupergapStatusDrawer,
  type StudioSupergapStatusDrawerProps,
} from "./StudioCapabilityStatusDrawer";

export {
  createFullStudioSupergapRuntimeHub,
  createFluidMotionDistillExtensions,
  registerFluidMotionDistillExtensions,
} from "./fluid-motion-distill-extensions";

export {
  createInkRelightMultiviewHandoffExtensions,
  registerInkRelightMultiviewHandoffExtensions,
} from "./ink-relight-multiview-handoff-extensions";

export {
  createParametricAudioDeltaMerchExtensions,
  registerParametricAudioDeltaMerchExtensions,
} from "./parametric-audio-delta-merch-extensions";

export {
  createCausalMultiverseCurvilinearExtensions,
  registerCausalMultiverseCurvilinearExtensions,
} from "./causal-multiverse-curvilinear-extensions";

export {
  createFederatedWebxrLipsyncC2paExtensions,
  registerFederatedWebxrLipsyncC2paExtensions,
} from "./federated-webxr-lipsync-c2pa-extensions";

export {
  createSubframeScreentoneRecolorBalloonExtensions,
  registerSubframeScreentoneRecolorBalloonExtensions,
} from "./subframe-screentone-recolor-balloon-extensions";

export {
  createVfxLoomisVerticalPacingExtensions,
  registerVfxLoomisVerticalPacingExtensions,
} from "./vfx-loomis-vertical-pacing-extensions";

export {
  createNormalSumiNprFoleyRibbonExtensions,
  registerNormalSumiNprFoleyRibbonExtensions,
} from "./normal-sumi-npr-foley-ribbon-extensions";

export {
  createVramForeshorteningXpbdBokehExtensions,
  registerVramForeshorteningXpbdBokehExtensions,
} from "./vram-foreshortening-xpbd-bokeh-extensions";

export {
  createWardrobeCrosshatchImpositionVoiceExtensions,
  registerWardrobeCrosshatchImpositionVoiceExtensions,
} from "./wardrobe-crosshatch-imposition-voice-extensions";

export {
  createRedlineBreakoutWatermarkAtmosphereExtensions,
  registerRedlineBreakoutWatermarkAtmosphereExtensions,
} from "./redline-breakout-watermark-atmosphere-extensions";

export {
  createVanishingPigmentGazeSlicingExtensions,
  registerVanishingPigmentGazeSlicingExtensions,
} from "./vanishing-pigment-gaze-slicing-extensions";

export {
  createAstronomyOledTypesetFastcdcExtensions,
  registerAstronomyOledTypesetFastcdcExtensions,
} from "./astronomy-oled-typeset-fastcdc-extensions";

export {
  createHandPoseTailPreflightStylusExtensions,
  registerHandPoseTailPreflightStylusExtensions,
} from "./hand-pose-tail-preflight-stylus-extensions";

export {
  createFacsAlttextBlendmodeWalExtensions,
  registerFacsAlttextBlendmodeWalExtensions,
} from "./facs-alttext-blendmode-wal-extensions";

export {
  createArapTelemetryReflowCelSoundscapeExtensions,
  registerArapTelemetryReflowCelSoundscapeExtensions,
} from "./arap-telemetry-reflow-cel-soundscape-extensions";

export {
  createFoundationalComputeRenderExtensions,
  registerFoundationalComputeRenderExtensions,
} from "./foundational-compute-render-extensions";

export {
  createBrushInkSurfaceExtensions,
  registerBrushInkSurfaceExtensions,
} from "./brush-ink-surface-extensions";

export {
  createSceneRigLightingExtensions,
  registerSceneRigLightingExtensions,
} from "./scene-rig-lighting-extensions";

export {
  createLetteringPacingPreflightExtensions,
  registerLetteringPacingPreflightExtensions,
} from "./lettering-pacing-preflight-extensions";

export {
  createCoreRuntimeClusterExtensions,
  registerCoreRuntimeClusterExtensions,
} from "./core-runtime-cluster-extensions";

export {
  createPathtraceCodecStorageExtensions,
  registerPathtraceCodecStorageExtensions,
} from "./pathtrace-codec-storage-extensions";
