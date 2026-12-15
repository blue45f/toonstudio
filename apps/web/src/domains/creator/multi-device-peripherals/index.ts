/**
 * 보조 기기 연결 허브(`/devices`), 5종 주변기기 버스 어댑터,
 * VRM ARKit 표정 스냅 · 한국어 바이젬 립싱크 · 페이스락 비율 앵커 배럴.
 */

import { BROWSER_PROBE_PRESETS, probeBrowserHardwareCapabilities } from "./browser-hardware-capability-probe";
import {
  PERIPHERAL_KEYMAP_PRESETS,
  createAdaptiveTriggerDescriptor,
  createEinkBandwidthTokenBucket,
  createFootPedalClutchState,
  createSmartwatchDeadlineHapticTick,
  encodeEinkStrokeDeltaPacket,
  handleFootPedalPress,
  mapWebMidiCcToStudioParameter,
  processGamepadAnalogStick,
  releaseAllFootPedalClutches,
} from "./peripheral-bus-adapters";
import {
  ARKIT_52_BLENDSHAPE_KEYS,
  ARKIT_SAMPLE_EMOTION_PRESETS,
  createFaceLockBlueprint,
  evaluateFaceLockProportionDrift,
  snapArkitBlendshapesToEmotion,
  synthesizeKoreanDialogueVisemes,
} from "./vrm-lipsync-and-face-lock";

export {
  BROWSER_PROBE_PRESETS,
  probeBrowserHardwareCapabilities,
  type BrowserCapabilityItem,
  type BrowserHardwareCapabilityReport,
  type BrowserHardwareProbeEnv,
  type CapabilityAvailabilityStatus,
  type DeviceBrowserCompatibility,
  type HardwareCapabilityId,
  type PeripheralDeviceCardId,
} from "./browser-hardware-capability-probe";

export {
  ALLOWED_STUDIO_HOSTS,
  DEFAULT_FOOT_PEDAL_KEYMAP,
  DEFAULT_TRUSTED_STUDIO_ORIGIN,
  EINK_MAX_BYTES_PER_SECOND,
  PERIPHERAL_ACTION_META_MAP,
  PERIPHERAL_KEYMAP_PRESETS,
  PERIPHERAL_STUDIO_ACTIONS,
  QR_PAIRED_SESSION_LIFETIME_MS,
  QR_PAIRING_TTL_SECONDS,
  QR_REMOTE_CHANNEL_NAME,
  assignPeripheralActionBinding,
  buildEinkRedlineViewUrl,
  clampFinite,
  completeQrPhonePairingHandshake,
  createAdaptiveTriggerDescriptor,
  createEinkBandwidthTokenBucket,
  createFootPedalClutchState,
  createQrPhonePairingSession,
  createSmartwatchDeadlineHapticTick,
  dispatchPeripheralActionToBus,
  encodeEinkStrokeDeltaPacket,
  handleFootPedalPress,
  handleFootPedalRelease,
  isQrPhonePairedSessionActive,
  isQrPhoneSessionExpired,
  isValidPeripheralControlSlot,
  isValidPeripheralStudioAction,
  mapPeripheralActionToHardwareCommand,
  mapQrPhoneRemoteEvent,
  mapSmartwatchCrownTicks,
  mapWebMidiCcToStudioParameter,
  processGamepadAnalogStick,
  releaseAllFootPedalClutches,
  resolveFootPedalSwitchByKey,
  roundFinite,
  sanitizeTrustedStudioOrigin,
  updateFootPedalKeymap,
  type AdaptiveTriggerDescriptor,
  type AdaptiveTriggerMode,
  type BindingAssignmentResult,
  type EinkBandwidthConsumeResult,
  type EinkBandwidthTokenBucket,
  type EinkRedlineStroke,
  type EinkStrokeDeltaPacket,
  type EinkStrokePoint,
  type FootPedalClutchState,
  type FootPedalKeymap,
  type FootPedalKeymapUpdateResult,
  type FootPedalPressedEntry,
  type FootPedalSwitchId,
  type FootPedalTransitionResult,
  type GamepadStickOutput,
  type GamepadStickSample,
  type MidiDialTargetParameter,
  type PeripheralActionMap,
  type PeripheralBusDispatchOutcome,
  type PeripheralCommandMapOptions,
  type PeripheralControlSlotId,
  type PeripheralPresetDefinition,
  type PeripheralPresetId,
  type PeripheralStudioActionId,
  type PeripheralStudioActionMeta,
  type QrLightAnglePayload,
  type QrOklchSwatchPayload,
  type QrPhoneCommandResult,
  type QrPhonePairingSession,
  type QrPhoneRemoteEvent,
  type QrQuickActionPayload,
  type SmartwatchCrownResult,
  type SmartwatchDeadlineHapticTick,
  type WebMidiDialResult,
} from "./peripheral-bus-adapters";

export {
  ARKIT_52_BLENDSHAPE_KEYS,
  ARKIT_SAMPLE_EMOTION_PRESETS,
  COMIC_EMOTION_LABELS_KO,
  FACE_LOCK_SAFE_THRESHOLD_PERCENT,
  FACE_LOCK_WARNING_THRESHOLD_PERCENT,
  createFaceLockBlueprint,
  dampGazeTargetVector,
  evaluateFaceLockProportionDrift,
  sampleKoreanVisemeAtTime,
  snapArkitBlendshapesToEmotion,
  synthesizeKoreanDialogueVisemes,
  type ArkitBlendshapeInput,
  type ArkitBlendshapeKey,
  type ComicEmotionArchetypeId,
  type FaceLockBlueprint,
  type FaceLockDriftReport,
  type FaceLockDriftSeverity,
  type FaceLockMetricDrift,
  type FaceLockMetricKey,
  type FaceProportionRatios,
  type GazeTargetVector,
  type KoreanDialogueLipSyncTimeline,
  type KoreanVisemeFrame,
  type KoreanVisemeShape,
} from "./vrm-lipsync-and-face-lock";

export {
  MULTI_DEVICE_GUIDE_CARDS,
  QR_PALETTE_OKLCH_SWATCHES,
  type DeviceGuideSlotDescriptor,
  type MultiDeviceGuideCardSpec,
} from "./multi-device-guide-catalog";

export { HomeGpuLocalAiOffloadCard } from "./HomeGpuLocalAiOffloadCard";
export { MultiDeviceTestPadCard, type MultiDeviceTestPadCardProps } from "./MultiDeviceTestPadCard";
export { StudioMultiDeviceGuidePage, type StudioMultiDeviceGuidePageProps } from "./StudioMultiDeviceGuidePage";
export { VrmFaceLockPreviewDisclosure } from "./VrmFaceLockPreviewDisclosure";

export interface MultiDeviceGuideSelfCheckItem {
  readonly id: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface MultiDeviceGuideSelfCheckReport {
  readonly ok: boolean;
  readonly checks: readonly MultiDeviceGuideSelfCheckItem[];
}

/** 보조 기기 프로브·주변기기 어댑터·VRM 립싱크/페이스락 핵심 불변 조건을 일괄 자가 점검한다. */
export function runMultiDeviceGuideSelfCheck(): MultiDeviceGuideSelfCheckReport {
  const safariProbe = probeBrowserHardwareCapabilities(BROWSER_PROBE_PRESETS["safari-ipados"]);
  const baseBindings = PERIPHERAL_KEYMAP_PRESETS["webtoon-inking"].bindings;
  const pressed = handleFootPedalPress(createFootPedalClutchState("pen"), "pedal-left", baseBindings);
  const blurred = releaseAllFootPedalClutches(pressed.state, "blur");
  const deadzoneStick = processGamepadAnalogStick({ axisX: 0.05, axisY: 0.05 });
  const midiMapped = mapWebMidiCcToStudioParameter({ rawCcValue: 200, target: "brush-opacity", previousValue: 50 });
  const trigger = createAdaptiveTriggerDescriptor("brush-resistance", Number.NaN, 2);
  const watchHaptic = createSmartwatchDeadlineHapticTick(15);
  const bucket = createEinkBandwidthTokenBucket({ initialNowMs: 0 });
  const eink = encodeEinkStrokeDeltaPacket(
    [{ id: "r1", points: [{ x: 10, y: 10 }, { x: 40, y: 20 }, { x: 80, y: 35 }] }],
    1,
    { tokenBucket: bucket, nowMs: 0 },
  );
  const snap = snapArkitBlendshapesToEmotion(ARKIT_SAMPLE_EMOTION_PRESETS.surprise);
  const visemes = synthesizeKoreanDialogueVisemes("바보");
  const blueprint = createFaceLockBlueprint({
    characterId: "self-check",
    characterName: "검증 캐릭터",
    ratios: { eyeLineRatio: 0.48, noseBridgeRatio: 0.24, jawWidthRatio: 0.62, earHeightRatio: 0.22 },
  });
  const driftWarn = evaluateFaceLockProportionDrift(
    blueprint,
    { eyeLineRatio: 0.48, noseBridgeRatio: 0.24, jawWidthRatio: 0.7, earHeightRatio: 0.22 },
    10,
  );

  const checks: readonly MultiDeviceGuideSelfCheckItem[] = Object.freeze([
    Object.freeze({
      id: "passive-probe-safari",
      passed: safariProbe.triggeredPermissionPrompt === false && safariProbe.isIpadOs && safariProbe.universalDevicesCount === 3,
      detail: `iPadOS=${safariProbe.isIpadOs}, universal=${safariProbe.universalDevicesCount}`,
    }),
    Object.freeze({
      id: "foot-pedal-blur-anti-stuck",
      passed: pressed.state.activeTool === "eraser" && blurred.state.activeTool === "pen" && blurred.state.pressedSwitches.length === 0,
      detail: `pressed=${pressed.state.activeTool}, blurred=${blurred.state.activeTool}`,
    }),
    Object.freeze({
      id: "gamepad-midi-trigger-bounds",
      passed: deadzoneStick.inDeadzone && midiMapped.ccValue === 127 && Number.isFinite(trigger.tension) && trigger.tension >= 0 && trigger.tension <= 1,
      detail: `deadzone=${deadzoneStick.inDeadzone}, midiCc=${midiMapped.ccValue}, triggerTension=${trigger.tension}`,
    }),
    Object.freeze({
      id: "smartwatch-non-biometric-and-eink-guard",
      passed: watchHaptic !== null && watchHaptic.experimental && watchHaptic.isBiometricOrMedical === false && eink.withinBandwidthGuard,
      detail: `watchNonBio=${watchHaptic !== null && !watchHaptic.isBiometricOrMedical}, einkKBps=${eink.kilobytesPerSecond}`,
    }),
    Object.freeze({
      id: "vrm-lipsync-and-face-lock",
      passed: ARKIT_52_BLENDSHAPE_KEYS.length === 52 && snap.emotionId === "surprise" && visemes.frames.some((f) => f.viseme === "closed") && driftWarn.status === "drift-warning",
      detail: `emotion=${snap.emotionId}, frames=${visemes.frames.length}, drift=${driftWarn.status}`,
    }),
  ]);

  return Object.freeze({
    ok: checks.every((item) => item.passed),
    checks,
  });
}
