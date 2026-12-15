/**
 * 보조 기기 안내 · 라이브 브라우저 점검 · 단축키 매핑 허브 (`/devices`).
 *
 * - Calm Atelier 순수 OKLCH 시맨틱 토큰과 명시적 전환 속성만 사용한다(순수 메모리 상태).
 * - 상단 패시브 브라우저 프로브 배너("지금 이 브라우저에서 되는 것") + 정직한 Safari/iPadOS 안내.
 * - 쉬운 순 -> 고급 순 5종 기기 카드 + 가상 풋 페달·MIDI 다이얼 샌드박스 + 실제 하드웨어 커맨드 버스 연동.
 */

import { Download, Link2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { useInRouterContext } from "react-router-dom";

import { PageMotionExplainerBanner } from "@/shared/components/PageMotionExplainerBanner";
import { Container } from "@/shared/components/section";
import { copyText } from "@/shared/lib/copy-text";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  dispatchStudioHardwareCommand,
  getStudioHardwareBusSnapshot,
  subscribeStudioHardwareBusState,
} from "../hardware-command-bus";
import {
  probeBrowserHardwareCapabilities,
  type BrowserHardwareProbeEnv,
  type PeripheralDeviceCardId,
} from "./browser-hardware-capability-probe";
import { DeviceWorkflowTopologyBanner } from "./DeviceWorkflowTopologyBanner";
import { HomeGpuLocalAiOffloadCard } from "./HomeGpuLocalAiOffloadCard";
import {
  MULTI_DEVICE_GUIDE_CARDS,
  QR_PALETTE_OKLCH_SWATCHES,
  matchesDeviceFocusGroup,
  type DeviceFocusGroup,
} from "./multi-device-guide-catalog";
import {
  buildMultiDeviceGuideCsv,
  downloadMultiDeviceCsv,
  readMultiDeviceUrlState,
  syncMultiDeviceUrlState,
} from "./multi-device-guide-csv";
import { MultiDeviceTestPadCard } from "./MultiDeviceTestPadCard";
import {
  DEFAULT_FOOT_PEDAL_KEYMAP,
  PERIPHERAL_KEYMAP_PRESETS,
  assignPeripheralActionBinding,
  buildEinkRedlineViewUrl,
  completeQrPhonePairingHandshake,
  createAdaptiveTriggerDescriptor,
  createEinkBandwidthTokenBucket,
  createFootPedalClutchState,
  createQrPhonePairingSession,
  createSmartwatchDeadlineHapticTick,
  encodeEinkStrokeDeltaPacket,
  handleFootPedalPress,
  handleFootPedalRelease,
  mapQrPhoneRemoteEvent,
  mapSmartwatchCrownTicks,
  mapWebMidiCcToStudioParameter,
  processGamepadAnalogStick,
  releaseAllFootPedalClutches,
  resolveFootPedalSwitchByKey,
  type EinkRedlineStroke,
  type FootPedalClutchState,
  type FootPedalSwitchId,
  type GamepadStickOutput,
  type PeripheralActionMap,
  type PeripheralControlSlotId,
  type PeripheralPresetId,
  type PeripheralStudioActionId,
  type QrPhonePairingSession,
  type SmartwatchDeadlineHapticTick,
} from "./peripheral-bus-adapters";
import { VrmFaceLockPreviewDisclosure } from "./VrmFaceLockPreviewDisclosure";

export interface StudioMultiDeviceGuidePageProps {
  readonly probeEnvOverride?: BrowserHardwareProbeEnv;
}

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioMultiDeviceGuidePage", ko, en);

const INITIAL_SESSION_ANCHOR_MS = 1_760_000_000_000;
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const PRESET_BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const PRESET_BTN_ACTIVE = `${PRESET_BTN_BASE} border-accent bg-accent text-on-accent`;
const PRESET_BTN_IDLE = `${PRESET_BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;

const SAMPLE_EINK_STROKES: readonly EinkRedlineStroke[] = Object.freeze([
  Object.freeze({
    id: "r1",
    points: Object.freeze([
      Object.freeze({ x: 120, y: 180 }),
      Object.freeze({ x: 148, y: 196 }),
      Object.freeze({ x: 192, y: 214 }),
      Object.freeze({ x: 240, y: 206 }),
      Object.freeze({ x: 288, y: 222 }),
    ]),
  }),
]);

function nowPerfMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : 0;
}

function resolveRuntimeOrigin(): string {
  return typeof window !== "undefined" && window.location?.origin ? window.location.origin : "https://www.toonstudio.cloud";
}

export function StudioMultiDeviceGuidePage({ probeEnvOverride }: StudioMultiDeviceGuidePageProps): ReactElement {
  useBilingualI18nRevision();
  const uid = useId();
  const inRouter = useInRouterContext();
  const initialUrl = readMultiDeviceUrlState(typeof window !== "undefined" ? window.location.search : "");
  const [connectedGamepadCount, setConnectedGamepadCount] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [compactMobile, setCompactMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 639px)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(max-width: 639px)");
    const sync = () => setCompactMobile(mql.matches);
    sync();
    mql.addEventListener("change", sync);
    return () => mql.removeEventListener("change", sync);
  }, []);
  const report = useMemo(() => probeBrowserHardwareCapabilities(probeEnvOverride), [probeEnvOverride]);
  const busSnapshot = useSyncExternalStore(
    subscribeStudioHardwareBusState,
    getStudioHardwareBusSnapshot,
    getStudioHardwareBusSnapshot,
  );

  const [activePresetId, setActivePresetId] = useState<PeripheralPresetId>(initialUrl.preset);
  const [bindings, setBindings] = useState<PeripheralActionMap>(
    () => PERIPHERAL_KEYMAP_PRESETS[initialUrl.preset].bindings,
  );
  const [litControlIds, setLitControlIds] = useState<readonly string[]>([]);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [cardFeedback, setCardFeedback] = useState<Readonly<Record<PeripheralDeviceCardId, string>>>(() => ({
    "qr-phone-palette": "색 스와치나 3D 조명 버튼을 눌러 리모컨 반응을 시험해 보세요.",
    "foot-pedal-clutch": "가상 페달을 누르거나 물리 페달(F13~F15)을 밟아 클러치를 확인하세요.",
    "gamepad-webmidi-dial": "가상 MIDI 다이얼을 움직여 브러시 불투명도 보간을 시험해 보세요.",
    "smartwatch-ble-bridge": "크라운 버튼으로 브러시 굵기 조절과 마감 타이머 진동을 확인하세요.",
    "eink-redline-board": "교정 레드라인 압축 시험으로 15 KB/s 이하 대역폭 가드를 확인하세요.",
  }));

  const [qrSession, setQrSession] = useState<QrPhonePairingSession>(() => {
    const initial = createQrPhonePairingSession(resolveRuntimeOrigin(), INITIAL_SESSION_ANCHOR_MS, { allowDevLocalhost: true });
    return completeQrPhonePairingHandshake(initial, INITIAL_SESSION_ANCHOR_MS + 1000) ?? initial;
  });
  const qrSeqRef = useRef(0);
  const [selectedSwatchCssOklch, setSelectedSwatchCssOklch] = useState<string>(QR_PALETTE_OKLCH_SWATCHES[0]!.cssOklch);
  const [lightAzimuthDeg, setLightAzimuthDeg] = useState(30);
  const [lightRigSummaryKo, setLightRigSummaryKo] = useState("3D 조명 각도 30° / 고도 35° (세기 85%)");

  const [footPedalState, setFootPedalState] = useState<FootPedalClutchState>(() => createFootPedalClutchState("pen"));
  const footPedalStateRef = useRef(footPedalState);
  footPedalStateRef.current = footPedalState;
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;

  const [midiCcValue, setMidiCcValue] = useState(96);
  const [midiBrushOpacity, setMidiBrushOpacity] = useState(77);
  const [midiMappedSummaryKo, setMidiMappedSummaryKo] = useState("MIDI 노브 불투명도 77%");
  const [gamepadStickOutput, setGamepadStickOutput] = useState<GamepadStickOutput>(() => processGamepadAnalogStick({ axisX: 0, axisY: 0 }));
  const triggerDescriptor = useMemo(() => createAdaptiveTriggerDescriptor("brush-resistance", 0.58, 0.22), []);

  const [watchDeadlineHaptic, setWatchDeadlineHaptic] = useState<SmartwatchDeadlineHapticTick | null>(() =>
    createSmartwatchDeadlineHapticTick(15, "주간 원고 마감"),
  );
  const [deviceFocusGroup, setDeviceFocusGroup] = useState<DeviceFocusGroup>(initialUrl.focus);
  const einkBucketRef = useRef(createEinkBandwidthTokenBucket({ initialNowMs: 0 }));
  const [einkPacket, setEinkPacket] = useState(() => encodeEinkStrokeDeltaPacket(SAMPLE_EINK_STROKES, 1));
  const einkUrl = useMemo(
    () => buildEinkRedlineViewUrl({ origin: resolveRuntimeOrigin(), episodeId: "ep-14", pageNumber: 3, allowDevLocalhost: true }),
    [],
  );

  const selectDeviceFocusGroup = (nextFocus: DeviceFocusGroup): void => {
    setDeviceFocusGroup(nextFocus);
    setCopiedLink(false);
    syncMultiDeviceUrlState({ preset: activePresetId, focus: nextFocus });
  };

  const recordFeedback = (cardId: PeripheralDeviceCardId, messageKo: string, startedAtMs: number, litId?: string): void => {
    const elapsed = Math.max(0.1, Math.round((nowPerfMs() - startedAtMs) * 10) / 10);
    setLastLatencyMs(elapsed);
    setCardFeedback((prev) => ({ ...prev, [cardId]: messageKo }));
    if (litId) setLitControlIds([litId]);
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent): void => {
      const switchId = resolveFootPedalSwitchByKey(event.key, DEFAULT_FOOT_PEDAL_KEYMAP);
      if (!switchId) return;
      const startedAt = nowPerfMs();
      const transition = handleFootPedalPress(footPedalStateRef.current, switchId, bindingsRef.current, { repeat: event.repeat });
      if (!transition.handled) return;
      setFootPedalState(transition.state);
      for (const cmd of transition.emittedCommands) dispatchStudioHardwareCommand(cmd);
      setLastLatencyMs(Math.max(0.1, Math.round((nowPerfMs() - startedAt) * 10) / 10));
      setCardFeedback((prev) => ({ ...prev, "foot-pedal-clutch": transition.summaryKo }));
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      const switchId = resolveFootPedalSwitchByKey(event.key, DEFAULT_FOOT_PEDAL_KEYMAP);
      if (!switchId) return;
      const startedAt = nowPerfMs();
      const transition = handleFootPedalRelease(footPedalStateRef.current, switchId, bindingsRef.current);
      if (!transition.handled) return;
      setFootPedalState(transition.state);
      for (const cmd of transition.emittedCommands) dispatchStudioHardwareCommand(cmd);
      setLastLatencyMs(Math.max(0.1, Math.round((nowPerfMs() - startedAt) * 10) / 10));
      setCardFeedback((prev) => ({ ...prev, "foot-pedal-clutch": transition.summaryKo }));
    };
    const onForceRelease = (reason: "blur" | "visibilitychange"): void => {
      const transition = releaseAllFootPedalClutches(footPedalStateRef.current, reason);
      if (!transition.handled) return;
      setFootPedalState(transition.state);
      for (const cmd of transition.emittedCommands) dispatchStudioHardwareCommand(cmd);
      setCardFeedback((prev) => ({ ...prev, "foot-pedal-clutch": transition.summaryKo }));
    };
    const handleBlur = (): void => onForceRelease("blur");
    const handleVisibility = (): void => {
      if (typeof document !== "undefined" && document.hidden) onForceRelease("visibilitychange");
    };
    const updateGamepads = (): void => {
      if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return;
      setConnectedGamepadCount(Array.from(navigator.getGamepads() ?? []).filter(Boolean).length);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", handleBlur);
    updateGamepads();
    window.addEventListener("gamepadconnected", updateGamepads);
    window.addEventListener("gamepaddisconnected", updateGamepads);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("gamepadconnected", updateGamepads);
      window.removeEventListener("gamepaddisconnected", updateGamepads);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    let channel: BroadcastChannel;
    try { channel = new BroadcastChannel(qrSession.channelName); } catch { return; }
    const onMessage = (event: MessageEvent<unknown>): void => {
      const payload = event.data as Record<string, unknown> | null;
      if (!payload || payload.sessionId !== qrSession.sessionId) return;
      if (payload.kind === "palette-swatch" && typeof payload.labelKo === "string" && typeof payload.cssOklch === "string") {
        setSelectedSwatchCssOklch(payload.cssOklch);
        dispatchStudioHardwareCommand({ kind: "activate-tool", tool: "pen", source: "qr-mobile-remote" });
        setCardFeedback((prev) => ({ ...prev, "qr-phone-palette": `스마트폰 리모컨 수신 · ${String(payload.labelKo)} 선택` }));
      } else if (payload.kind === "light-angle" && typeof payload.azimuthDeg === "number") {
        setLightAzimuthDeg(payload.azimuthDeg);
        setLightRigSummaryKo(`스마트폰 리모컨 조명 각도 ${payload.azimuthDeg}°`);
        setCardFeedback((prev) => ({ ...prev, "qr-phone-palette": `스마트폰 리모컨 수신 · 조명 ${payload.azimuthDeg}°` }));
      }
    };
    channel.addEventListener("message", onMessage);
    return () => { channel.removeEventListener("message", onMessage); channel.close(); };
  }, [qrSession.channelName, qrSession.sessionId]);

  const handleApplyPreset = (presetId: PeripheralPresetId): void => {
    const startedAt = nowPerfMs();
    const preset = PERIPHERAL_KEYMAP_PRESETS[presetId];
    setActivePresetId(presetId);
    setBindings(preset.bindings);
    setCopiedLink(false);
    syncMultiDeviceUrlState({ preset: presetId, focus: deviceFocusGroup });
    recordFeedback("foot-pedal-clutch", `${preset.labelKo} 프리셋 적용 완료`, startedAt);
  };

  const handleCopyKeymapLink = async (): Promise<void> => {
    const url = syncMultiDeviceUrlState({ preset: activePresetId, focus: deviceFocusGroup });
    const ok = await copyText(url || resolveRuntimeOrigin());
    setCopiedLink(ok);
  };

  const handleExportKeymapCsv = (): void => {
    const csv = buildMultiDeviceGuideCsv(report, activePresetId, bindings);
    downloadMultiDeviceCsv("toonstudio-companion-devices-keymap.csv", csv);
  };

  const handleChangeBinding = (slotId: PeripheralControlSlotId, action: PeripheralStudioActionId): void => {
    const startedAt = nowPerfMs();
    const result = assignPeripheralActionBinding(bindings, slotId, action);
    setBindings(result.nextBindings);
    recordFeedback("foot-pedal-clutch", result.summaryKo, startedAt, slotId);
  };

  const handleRefreshQr = (): void => {
    const startedAt = nowPerfMs();
    const now = Date.now();
    const fresh = createQrPhonePairingSession(resolveRuntimeOrigin(), now, { allowDevLocalhost: true });
    const paired = completeQrPhonePairingHandshake(fresh, now) ?? fresh;
    qrSeqRef.current = 0;
    setQrSession(paired);
    recordFeedback("qr-phone-palette", "새 보안 QR 연결 코드 발급 완료", startedAt);
  };

  const handleTriggerQrSwatch = (swatch: (typeof QR_PALETTE_OKLCH_SWATCHES)[number]): void => {
    const startedAt = nowPerfMs();
    const prevSeq = qrSeqRef.current;
    const nextSeq = prevSeq + 1;
    const eventTimeMs = qrSession.pairedAtMs !== null ? qrSession.pairedAtMs + nextSeq * 100 : qrSession.createdAtMs + 1000;
    setSelectedSwatchCssOklch(swatch.cssOklch);
    const result = mapQrPhoneRemoteEvent(
      { kind: "palette-swatch", sessionId: qrSession.sessionId, seq: nextSeq, labelKo: swatch.labelKo, l: swatch.l, c: swatch.c, h: swatch.h },
      qrSession,
      eventTimeMs,
      prevSeq,
    );
    qrSeqRef.current = result.nextSeq;
    if (result.busCommand) dispatchStudioHardwareCommand(result.busCommand);
    recordFeedback("qr-phone-palette", result.summaryKo, startedAt, swatch.id);
  };

  const handleNudgeQrLight = (deltaAzimuthDeg: number): void => {
    const startedAt = nowPerfMs();
    const prevSeq = qrSeqRef.current;
    const nextSeq = prevSeq + 1;
    const eventTimeMs = qrSession.pairedAtMs !== null ? qrSession.pairedAtMs + nextSeq * 100 : qrSession.createdAtMs + 1000;
    const nextAzimuth = ((lightAzimuthDeg + deltaAzimuthDeg + 180) % 360 + 360) % 360 - 180;
    setLightAzimuthDeg(nextAzimuth);
    const result = mapQrPhoneRemoteEvent(
      { kind: "light-angle", sessionId: qrSession.sessionId, seq: nextSeq, azimuthDeg: nextAzimuth, elevationDeg: 35, intensity: 0.85 },
      qrSession,
      eventTimeMs,
      prevSeq,
    );
    qrSeqRef.current = result.nextSeq;
    setLightRigSummaryKo(result.summaryKo);
    if (result.busCommand) dispatchStudioHardwareCommand(result.busCommand);
    recordFeedback("qr-phone-palette", result.summaryKo, startedAt, "qr-light");
  };

  const handleVirtualPedalDown = (switchId: FootPedalSwitchId): void => {
    const startedAt = nowPerfMs();
    const transition = handleFootPedalPress(footPedalState, switchId, bindings);
    setFootPedalState(transition.state);
    for (const cmd of transition.emittedCommands) dispatchStudioHardwareCommand(cmd);
    recordFeedback("foot-pedal-clutch", transition.summaryKo, startedAt, switchId);
  };

  const handleVirtualPedalUp = (switchId: FootPedalSwitchId): void => {
    const startedAt = nowPerfMs();
    const transition = handleFootPedalRelease(footPedalState, switchId, bindings);
    setFootPedalState(transition.state);
    for (const cmd of transition.emittedCommands) dispatchStudioHardwareCommand(cmd);
    setLitControlIds([]);
    recordFeedback("foot-pedal-clutch", transition.summaryKo, startedAt);
  };

  const handleForceReleaseClutches = (): void => {
    const startedAt = nowPerfMs();
    const transition = releaseAllFootPedalClutches(footPedalState, "blur");
    setFootPedalState(transition.state);
    for (const cmd of transition.emittedCommands) dispatchStudioHardwareCommand(cmd);
    setLitControlIds([]);
    recordFeedback("foot-pedal-clutch", transition.summaryKo, startedAt);
  };

  const handleVirtualMidiDialChange = (rawCcValue: number): void => {
    const startedAt = nowPerfMs();
    setMidiCcValue(rawCcValue);
    const result = mapWebMidiCcToStudioParameter({ rawCcValue, target: "brush-opacity", previousValue: midiBrushOpacity });
    setMidiBrushOpacity(result.mappedValue);
    setMidiMappedSummaryKo(result.summaryKo);
    if (result.busCommand) dispatchStudioHardwareCommand(result.busCommand);
    recordFeedback("gamepad-webmidi-dial", result.summaryKo, startedAt, "midi-dial");
  };

  const handleVirtualStickTilt = (axisX: number, axisY: number): void => {
    const startedAt = nowPerfMs();
    const output = processGamepadAnalogStick({ axisX, axisY });
    setGamepadStickOutput(output);
    if (output.busCommand) dispatchStudioHardwareCommand(output.busCommand);
    const litKey = output.inDeadzone ? "stick-center" : axisX < 0 ? "stick-left" : "stick-right";
    recordFeedback(
      "gamepad-webmidi-dial",
      output.inDeadzone ? "데드존 내부 입력 — 흔들림 차단됨" : `게임패드 캔버스 회전 ${output.rotateDeg}°`,
      startedAt,
      litKey,
    );
  };

  const handleVirtualWatchCrownTick = (deltaTicks: number): void => {
    const startedAt = nowPerfMs();
    const result = mapSmartwatchCrownTicks(deltaTicks, 2);
    if (result.busCommand) dispatchStudioHardwareCommand(result.busCommand);
    recordFeedback("smartwatch-ble-bridge", result.summaryKo, startedAt, deltaTicks > 0 ? "watch-crown-up" : "watch-crown-down");
  };

  const handleVirtualWatchDeadlinePulse = (): void => {
    const startedAt = nowPerfMs();
    const nextTick = createSmartwatchDeadlineHapticTick(10, "마감 직전 검수");
    setWatchDeadlineHaptic(nextTick);
    recordFeedback("smartwatch-ble-bridge", nextTick?.labelKo ?? "유효하지 않은 타이머 설정", startedAt, "watch-haptic");
  };

  const handleRunEinkRedlineSample = (): void => {
    const startedAt = nowPerfMs();
    const packet = encodeEinkStrokeDeltaPacket(SAMPLE_EINK_STROKES, 1, { tokenBucket: einkBucketRef.current, nowMs: startedAt });
    setEinkPacket(packet);
    recordFeedback(
      "eink-redline-board",
      `압축 완료 ${packet.byteLength} B (${packet.kilobytesPerSecond.toFixed(2)} KB/s · 15 KB/s 이하)`,
      startedAt,
      "eink-redline",
    );
  };

  return (
    <div data-route-ready="true" className="min-h-screen bg-canvas py-3 text-fg sm:py-5">
      <Container className="space-y-3 sm:space-y-4">
        <section aria-labelledby={`${uid}-hero-title`} className="rounded-2xl border border-line bg-card p-3.5 shadow-sm sm:p-5">
          <div className="space-y-1.5">
            <h1 id={`${uid}-hero-title`} className="text-xl font-bold tracking-tight text-fg sm:text-3xl [text-wrap:balance] [word-break:keep-all]">
              {bi("보조 기기 연결", "Companion devices")}
            </h1>
            <p className="text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
              {bi(
                "지금 쓰는 브라우저에서 권한 요청 없이 쓸 수 있는 기기를 확인하고, 가상 페달·다이얼로 단축키를 먼저 맞춰 보세요.",
                "See which devices work in this browser without permission prompts, and set up shortcuts with a virtual pedal and dial first.",
              )}
            </p>
          </div>

          <div data-devices-capability-card="true" className="mt-3 rounded-xl border border-line bg-panel p-3 sm:p-3.5">
            <div className="flex flex-col items-stretch gap-2.5 text-xs text-fg-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-0.5 sm:flex-1">
                <p className="font-bold text-fg tabular-nums [word-break:keep-all]">{report.headlineSummaryKo}</p>
                <p className="tabular-nums text-fg-3 [word-break:keep-all]">
                  {report.browserLabelKo} · {connectedGamepadCount > 0 ? `게임패드 ${connectedGamepadCount}개 연결됨` : "권한 요청 없음"} · 최근 입력: {busSnapshot.lastEntry ? busSnapshot.lastEntry.summaryKo : "대기"}
                </p>
              </div>
              {inRouter ? (
                <Link href="/watch" className={`${PRESET_BTN_IDLE} w-full justify-center text-center sm:w-auto`} data-devices-watch-link="true">
                  {bi("스마트워치 연결", "Connect a smartwatch")}
                </Link>
              ) : (
                <a href="/watch" className={`${PRESET_BTN_IDLE} w-full justify-center text-center sm:w-auto`} data-devices-watch-link="true">
                  {bi("스마트워치 연결", "Connect a smartwatch")}
                </a>
              )}
            </div>

            <details open={false} data-devices-capability-disclosure="true" className="mt-2 border-t border-line pt-1.5">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                <h2 className="text-sm font-bold text-fg">지금 이 브라우저에서 되는 것</h2>
                <span className="text-xs font-medium text-fg-3 [word-break:keep-all]">세부 호환성 펼치기</span>
              </summary>

              <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {report.capabilityList.map((cap) => (
                  <div key={cap.id} data-capability-id={cap.id} className="rounded-lg border border-line bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-fg [word-break:keep-all]">{cap.labelKo}</span>
                      <span className={`shrink-0 rounded-md border px-2 py-0.5 text-xs font-semibold ${cap.status === "ready" ? "border-good bg-good-soft text-good" : cap.status === "tap-to-grant-permission" ? "border-accent bg-accent-soft text-accent" : "border-line bg-warning-soft text-warn"}`}>
                        {cap.badgeTextKo}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">{cap.plainDescriptionKo}</p>
                  </div>
                ))}
              </div>
            </details>
          </div>

          {report.safariLimitationNoticeKo ? (
            <div role="status" data-safari-notice="" className="mt-2.5 rounded-lg border border-line bg-warning-soft px-3.5 py-2 text-xs font-medium leading-relaxed text-warn [word-break:keep-all]">
              {report.safariLimitationNoticeKo}
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="추천 단축키 프리셋">
              {(["webtoon-inking", "coloring-background", "one-hand-accessibility"] as const).map((presetId) => {
                const preset = PERIPHERAL_KEYMAP_PRESETS[presetId];
                return (
                  <button
                    key={presetId}
                    type="button"
                    aria-pressed={activePresetId === presetId}
                    className={activePresetId === presetId ? PRESET_BTN_ACTIVE : PRESET_BTN_IDLE}
                    onClick={() => handleApplyPreset(presetId)}
                  >
                    {preset.labelKo}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={PRESET_BTN_IDLE} onClick={() => void handleCopyKeymapLink()}>
                <Link2 size={14} aria-hidden="true" />
                {copiedLink ? bi("단축키 링크 복사됨", "Copied link") : bi("단축키 링크 복사", "Copy keymap link")}
              </button>
              <button type="button" className={PRESET_BTN_IDLE} onClick={handleExportKeymapCsv}>
                <Download size={14} aria-hidden="true" />
                {bi("단축키·호환성 CSV", "Export keymap CSV")}
              </button>
            </div>
          </div>
        </section>

        <details className="rounded-2xl border border-line bg-card px-5 py-3 shadow-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg [word-break:keep-all]">
            <span>{bi("연결 방법 영상 · 내 PC로 AI 돌리기", "How-to video · Run AI on your own PC")}</span>
            <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-fg-3">펼쳐 보기</span>
          </summary>
          <div className="mt-4 space-y-4">
            <PageMotionExplainerBanner
              id="devices-motion-guide"
              locale="ko"
              domain="collab"
              heading="보조 기기 지원 확인부터 가상 단축키 시험까지 바로 해 보세요"
              summary="권한 팝업 없이 현재 브라우저 호환성을 점검하고, 장비가 없어도 QR 폰 팔레트·풋 페달·MIDI 다이얼 반응을 즉시 시험할 수 있습니다."
              steps={[
                { id: "probe", label: "브라우저 자동 점검", detail: "Safari·Chrome·iPadOS 환경에서 바로 쓸 수 있는 기기 5종을 권한 요청 없이 표시합니다.", previewTimeSec: 0 },
                { id: "sandbox", label: "가상 페달·다이얼", detail: "가상 풋 페달과 MIDI 노브로 펜·지우개 전환과 불투명도 조절 감각을 맞춥니다.", previewTimeSec: 1.4 },
                { id: "companion", label: "폰·워치·로컬 GPU", detail: "QR 폰 리모컨, 워치 크라운, 내 집 PC 유휴 GPU까지 한 작업실 흐름으로 잇습니다.", previewTimeSec: 2.8 },
              ]}
              cta={{ label: "캔버스에서 단축키 바로 쓰기", href: "/studio/canvas" }}
              videoSrc="/brand/page-guides/multi-device-watch.mp4"
              posterSrc="/brand/atelier-editorial/guide-multi-device.webp"
              posterAlt="보조 기기 페어링과 가상 단축키 시험 흐름을 보여 주는 4초 안내 영상"
            />
            <HomeGpuLocalAiOffloadCard />
          </div>
        </details>

        <DeviceWorkflowTopologyBanner focusGroup={deviceFocusGroup} onSelectGroup={selectDeviceFocusGroup} />

        <section id="devices-guide-cards" aria-label="보조 기기 5종 연결 안내" hidden={deviceFocusGroup === "vrm"} className="grid scroll-mt-20 gap-4 xl:grid-cols-2">
          {MULTI_DEVICE_GUIDE_CARDS.map((spec) => (
            <div key={spec.id} hidden={!matchesDeviceFocusGroup(spec.id, deviceFocusGroup)}>
              <MultiDeviceTestPadCard
                spec={spec} compactMobile={compactMobile} compatibility={report.deviceCompatibility[spec.id]}
                bindings={bindings} activePresetId={activePresetId} litControlIds={litControlIds}
                lastLatencyMs={lastLatencyMs} lastFeedbackKo={cardFeedback[spec.id]} qrSession={qrSession}
                selectedSwatchCssOklch={selectedSwatchCssOklch} lightRigSummaryKo={lightRigSummaryKo}
                footPedalState={footPedalState} midiCcValue={midiCcValue} midiMappedSummaryKo={midiMappedSummaryKo}
                gamepadStickOutput={gamepadStickOutput} triggerDescriptor={triggerDescriptor}
                watchDeadlineHaptic={watchDeadlineHaptic} einkUrl={einkUrl} einkPacket={einkPacket}
                onApplyPreset={handleApplyPreset} onChangeBinding={handleChangeBinding} onRefreshQr={handleRefreshQr}
                onTriggerQrSwatch={handleTriggerQrSwatch} onNudgeQrLight={handleNudgeQrLight}
                onVirtualPedalDown={handleVirtualPedalDown} onVirtualPedalUp={handleVirtualPedalUp}
                onForceReleaseClutches={handleForceReleaseClutches} onVirtualMidiDialChange={handleVirtualMidiDialChange}
                onVirtualStickTilt={handleVirtualStickTilt} onVirtualWatchCrownTick={handleVirtualWatchCrownTick}
                onVirtualWatchDeadlinePulse={handleVirtualWatchDeadlinePulse} onRunEinkRedlineSample={handleRunEinkRedlineSample}
              />
            </div>
          ))}
        </section>

        <div id="devices-vrm-focus" className="scroll-mt-20 space-y-3">
          {deviceFocusGroup === "vrm" ? (
            <div role="status" data-devices-vrm-focus-banner="true" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent bg-panel px-4 py-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-bold text-fg [word-break:keep-all]">카메라 · 립싱크 집중 보기</p>
                <p className="text-xs text-fg-2 [word-break:keep-all]">표정 스냅 · 대사 입모양 · 작화 비율 미리보기만 펼쳐 보여 주고 있어요.</p>
              </div>
              <button type="button" className={PRESET_BTN_IDLE} onClick={() => selectDeviceFocusGroup("all")}>
                전체 5종 기기 다시 보기
              </button>
            </div>
          ) : null}
          <VrmFaceLockPreviewDisclosure forceOpen={deviceFocusGroup === "vrm"} />
        </div>
      </Container>
    </div>
  );
}
