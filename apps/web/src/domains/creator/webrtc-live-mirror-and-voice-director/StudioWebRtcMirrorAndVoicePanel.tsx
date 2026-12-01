/**
 * WebRTC 초저지연 듀얼스크린 독자 미러 · 음성 캔버스 디렉터 · 비생체 어댑티브 크롬 ·
 * 컷별 독자 펄스 오버레이 통합 Calm Atelier 스튜디오 패널.
 */

import {
  Activity,
  CheckCircle2,
  Mic,
  PenTool,
  QrCode,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
} from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import {
  buildReaderPulseAndSafeLayout,
  evaluateNonBiometricAdaptiveChrome,
  parseVoiceStudioCommand,
} from "./voice-director-and-adaptive-layout";
import {
  WEBRTC_DUAL_CHANNEL_TOPOLOGY,
  type CompanionDeviceOrientation,
  type CutFaceRegion,
  type CutReaderPulseSample,
  type EpisodePublicationVisibility,
  type NonBiometricTelemetryInput,
  type ReaderPulseDataSource,
  type VectorBroadcastPoint,
} from "./webrtc-mirror-voice-types";
import {
  decodeWebRtcQrPairingOffer,
  encodeWebRtcQrPairingOffer,
  packVectorStrokeBroadcastChunk,
  planPublicWebRtcCdnRelay,
  resolveCompanionDeviceMode,
  sha256Hex,
} from "./webrtc-p2p-mirror-and-broadcast";

export interface StudioWebRtcMirrorAndVoicePanelProps {
  readonly initialOrientation?: CompanionDeviceOrientation;
  readonly initialPulseSource?: ReaderPulseDataSource;
  readonly initialNowMs?: number;
  readonly className?: string;
  readonly onOrientationChange?: (orientation: CompanionDeviceOrientation) => void;
  readonly onVoiceCommandParsed?: (transcript: string, executionMode: string) => void;
}

type AdaptivePresetId = "balanced" | "precision-inking" | "undo-recovery";

const DEFAULT_NOW_MS = 1_764_576_000_000;
const DEMO_SIGNING_KEY = "toonstudio-local-pairing-session-key-v1";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors motion-reduce:transition-none [word-break:keep-all] ${FOCUS_RING}`;
const BTN_ACTIVE = `${BTN_BASE} border border-accent bg-accent px-3 py-2 text-on-accent hover:bg-accent-2`;
const BTN_OUTLINE = `${BTN_BASE} border border-line bg-card px-3 py-2 text-fg hover:border-line-strong hover:bg-raised`;
const BTN_CHIP = `${BTN_BASE} border border-line bg-canvas px-2.5 py-2 text-[11px] text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg`;

/** 순수 OKLCH 팔레트 (원시 hex/rgb/hsl 0건, 바이올렛 휴 270~320° 미사용). */
const SVG_OKLCH = {
  paper: "oklch(0.97 0.008 85)",
  surface: "oklch(0.93 0.012 82)",
  border: "oklch(0.84 0.014 85)",
  mutedText: "oklch(0.48 0.02 220)",
  faceFill: "oklch(0.76 0.12 52 / 0.28)",
  faceStroke: "oklch(0.56 0.16 42)",
  balloonFill: "oklch(0.68 0.13 156 / 0.22)",
  balloonStroke: "oklch(0.46 0.15 156)",
  accentTeal: "oklch(0.52 0.12 198)",
} as const;

const VOICE_PRESETS: readonly string[] = [
  "지우개 30픽셀",
  "3획 되돌려",
  "말풍선 넣어: 여기서 끝내자",
  "캔버스 15도 회전",
];

const ADAPTIVE_PRESETS: Readonly<Record<AdaptivePresetId, { readonly labelKo: string; readonly input: NonBiometricTelemetryInput }>> = {
  balanced: {
    labelKo: "균형 작업 1.0x",
    input: {
      stylusPressureLoad: 0.3,
      viewportZoom: 1.0,
      sustainedInkingDurationSec: 4,
      undoBurstCountLast60s: 1,
      toolSwitchesLast60s: 3,
      activeTool: "pen",
    },
  },
  "precision-inking": {
    labelKo: "정밀 펜선 2.4x",
    input: {
      stylusPressureLoad: 0.72,
      viewportZoom: 2.4,
      sustainedInkingDurationSec: 24,
      undoBurstCountLast60s: 2,
      toolSwitchesLast60s: 2,
      activeTool: "pen",
    },
  },
  "undo-recovery": {
    labelKo: "실행취소 집중",
    input: {
      stylusPressureLoad: 0.4,
      viewportZoom: 1.3,
      sustainedInkingDurationSec: 6,
      undoBurstCountLast60s: 8,
      toolSwitchesLast60s: 14,
      activeTool: "eraser",
    },
  },
};

const SAMPLE_PULSE_CUTS: readonly CutReaderPulseSample[] = [
  { cutIndex: 1, cutId: "cut-01", avgDwellSec: 3.1, dropOffRatePct: 3.2, replayRatePct: 7.5, reactionCount: 42 },
  { cutIndex: 2, cutId: "cut-02", avgDwellSec: 1.1, dropOffRatePct: 16.4, replayRatePct: 2.1, reactionCount: 11 },
  { cutIndex: 3, cutId: "cut-03", avgDwellSec: 4.8, dropOffRatePct: 4.0, replayRatePct: 24.5, reactionCount: 168 },
  { cutIndex: 4, cutId: "cut-04", avgDwellSec: 2.9, dropOffRatePct: 5.1, replayRatePct: 9.8, reactionCount: 54 },
  { cutIndex: 5, cutId: "cut-05", avgDwellSec: 5.2, dropOffRatePct: 3.6, replayRatePct: 29.2, reactionCount: 214 },
];

const SAMPLE_FACES: readonly CutFaceRegion[] = [
  { id: "hero-face", labelKo: "주인공 얼굴", x: 0.34, y: 0.28, width: 0.32, height: 0.34 },
];

const SAMPLE_VECTOR_POINTS: readonly VectorBroadcastPoint[] = Array.from({ length: 60 }, (_, idx) => ({
  x: 120 + idx * 3.2,
  y: 200 + Math.sin(idx * 0.25) * 18,
  pressure: 0.35 + ((idx % 10) * 0.05),
  timestampMs: idx * 16,
}));

const SAMPLE_CDN_CHUNKS = [
  { chunkId: "ep12-c01", cutIndex: 1, byteLength: 184_320, sha256Hex: sha256Hex("ep12-c01-published") },
  { chunkId: "ep12-c02", cutIndex: 2, byteLength: 212_992, sha256Hex: sha256Hex("ep12-c02-published") },
  { chunkId: "ep12-c03", cutIndex: 3, byteLength: 196_608, sha256Hex: sha256Hex("ep12-c03-published") },
] as const;

function buildQrPairingSnapshot(
  baseNowMs: number,
  epoch: number,
  nextOrientation: CompanionDeviceOrientation,
): {
  readonly offer: ReturnType<typeof encodeWebRtcQrPairingOffer>;
  readonly verified: ReturnType<typeof decodeWebRtcQrPairingOffer>;
} {
  const issuedAtMs = baseNowMs + (epoch - 1) * 15_000;
  const offer = encodeWebRtcQrPairingOffer(
    {
      sessionId: `ts-mirror-${epoch}`,
      hostPeerId: "studio-desktop-host",
      roomCode: `TS-${String(4100 + epoch)}`,
      sdpFingerprint: "sha-256:9F:3A:44:12:8B:0C:E7:55",
      iceCandidatesSummary: ["host:udp:lan", "srflx:udp:direct"],
      issuedAtMs,
      ttlMs: 120_000,
      hostDeviceName: "ToonStudio Mac Studio",
      initialOrientation: nextOrientation,
    },
    DEMO_SIGNING_KEY,
  );
  const verified = decodeWebRtcQrPairingOffer(offer.encodedOffer, DEMO_SIGNING_KEY, issuedAtMs + 1_500);
  return { offer, verified };
}

export function StudioWebRtcMirrorAndVoicePanel({
  initialOrientation = "portrait",
  initialPulseSource = "measured-reader-analytics",
  initialNowMs = DEFAULT_NOW_MS,
  className,
  onOrientationChange,
  onVoiceCommandParsed,
}: StudioWebRtcMirrorAndVoicePanelProps): ReactElement {
  const uid = useId();
  const [orientation, setOrientation] = useState<CompanionDeviceOrientation>(initialOrientation);
  const [pairingEpoch, setPairingEpoch] = useState<number>(1);
  const [qrSession, setQrSession] = useState(() =>
    buildQrPairingSnapshot(initialNowMs, 1, initialOrientation),
  );
  const [voiceInput, setVoiceInput] = useState<string>("지우개 30픽셀");
  const [voiceConfidence, setVoiceConfidence] = useState<number>(0.91);
  const [isPenDown, setIsPenDown] = useState<boolean>(false);
  const [adaptivePreset, setAdaptivePreset] = useState<AdaptivePresetId>("balanced");
  const [pulseSource, setPulseSource] = useState<ReaderPulseDataSource>(initialPulseSource);
  const [cdnVisibility, setCdnVisibility] = useState<EpisodePublicationVisibility>("unpublished");

  const modeState = useMemo(() => resolveCompanionDeviceMode(orientation), [orientation]);

  const broadcastSample = useMemo(
    () =>
      packVectorStrokeBroadcastChunk({
        strokeId: 104,
        brushId: "g-pen-ink",
        colorOklch: "oklch(0.24 0.02 220)",
        widthPx: 3.5,
        layerIndex: 2,
        sampleRateHz: 60,
        points: SAMPLE_VECTOR_POINTS,
      }),
    [],
  );

  const voiceResult = useMemo(
    () =>
      parseVoiceStudioCommand({
        transcript: voiceInput,
        confidence: voiceConfidence,
        isPenDown,
      }),
    [isPenDown, voiceConfidence, voiceInput],
  );

  const adaptiveChrome = useMemo(
    () => evaluateNonBiometricAdaptiveChrome(ADAPTIVE_PRESETS[adaptivePreset].input),
    [adaptivePreset],
  );

  const pulseAndLayout = useMemo(
    () =>
      buildReaderPulseAndSafeLayout({
        dataSource: pulseSource,
        cuts: SAMPLE_PULSE_CUTS,
        balloonRequests: [
          {
            cutId: "cut-03",
            cutIndex: 3,
            dialogueText: "여기서 끝내자",
            preferredWidth: 0.3,
            preferredHeight: 0.16,
            faceRegions: SAMPLE_FACES,
          },
        ],
      }),
    [pulseSource],
  );

  const cdnPlan = useMemo(
    () =>
      planPublicWebRtcCdnRelay({
        episodeId: "ep-12",
        visibility: cdnVisibility,
        rightsCleared: true,
        peerIds: ["reader-peer-seoul-1", "reader-peer-busan-2"],
        chunks: SAMPLE_CDN_CHUNKS,
        originBaseUrl: "https://cdn.toonstudio.cloud/episodes/ep-12",
      }),
    [cdnVisibility],
  );

  const primaryBalloon = pulseAndLayout.balloonSuggestions[0];

  const handleSelectOrientation = (next: CompanionDeviceOrientation): void => {
    setOrientation(next);
    setQrSession(buildQrPairingSnapshot(initialNowMs, pairingEpoch, next));
    onOrientationChange?.(next);
  };

  const handleRegenerateQr = (): void => {
    const nextEpoch = pairingEpoch + 1;
    setPairingEpoch(nextEpoch);
    setQrSession(buildQrPairingSnapshot(initialNowMs, nextEpoch, orientation));
  };

  const handleSelectVoicePreset = (phrase: string): void => {
    setVoiceInput(phrase);
    const parsed = parseVoiceStudioCommand({ transcript: phrase, confidence: voiceConfidence, isPenDown });
    onVoiceCommandParsed?.(phrase, parsed.executionMode);
  };

  const voiceToneClass =
    voiceResult.status === "matched"
      ? "border-good bg-good-soft text-good"
      : voiceResult.status === "deferred-while-pen-down"
        ? "border-warn bg-warning-soft text-warn"
        : "border-bad bg-bad-soft text-bad";

  return (
    <section
      aria-label="WebRTC 독자 미러 및 음성 캔버스 디렉터"
      className={`flex flex-col gap-4 rounded-2xl border border-line bg-panel p-4 text-fg ${className ?? ""}`}
    >
      {/* 헤더 + 비생체 보증 배지 */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Radio className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-bold tracking-tight text-fg [word-break:keep-all]">
              WebRTC 듀얼 미러 · 음성 캔버스 디렉터
            </h2>
          </div>
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            이중 데이터채널로 스마트폰 독자 미러와 240Hz 무선 타블렛을 연결하고, 손을 떼지 않고 캔버스를 제어합니다.
          </p>
        </div>

        <span
          data-testid="non-biometric-badge"
          data-biometric={String(adaptiveChrome.isBiometricOrMedical)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-good bg-good-soft px-2.5 py-1 text-[11px] font-semibold text-good [word-break:keep-all]"
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          비생체 · 카메라/시선 추적 미사용
        </span>
      </header>

      {/* 1. QR 페어링 & 기기 방향 자동 모드 */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-fg">
              <QrCode className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>QR 페어링 · 기기 방향 자동 전환</span>
            </div>
            <button
              type="button"
              onClick={handleRegenerateQr}
              className={BTN_OUTLINE}
              aria-label="QR 페어링 코드 새로 발급"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              새 QR 발급
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2" role="group" aria-label="동반 기기 방향 모드">
            <button
              type="button"
              aria-pressed={orientation === "portrait"}
              onClick={() => handleSelectOrientation("portrait")}
              className={orientation === "portrait" ? BTN_ACTIVE : BTN_OUTLINE}
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              세로 독자 미러
            </button>
            <button
              type="button"
              aria-pressed={orientation === "landscape"}
              onClick={() => handleSelectOrientation("landscape")}
              className={orientation === "landscape" ? BTN_ACTIVE : BTN_OUTLINE}
            >
              <Tablet className="h-3.5 w-3.5" aria-hidden="true" />
              가로 무선 타블렛
            </button>
          </div>

          <div
            data-testid="companion-mode-summary"
            data-mode={modeState.mode}
            className="rounded-lg border border-line bg-canvas p-2.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2 font-semibold text-fg">
              <span>{modeState.labelKo}</span>
              <span className="tabular-nums text-[11px] text-accent">
                {qrSession.verified.ok
                  ? `방 ${qrSession.offer.payload.roomCode} · 남은 ${Math.round(qrSession.verified.remainingTtlMs / 1000)}초`
                  : "페어링 만료"}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-fg-2 [word-break:keep-all]">{modeState.descriptionKo}</p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-fg-3 tabular-nums">
              <span className="rounded border border-line bg-card px-2 py-0.5">
                신뢰 제어: {WEBRTC_DUAL_CHANNEL_TOPOLOGY["reliable-control"].ordered ? "순서 보장" : "비순서"}
              </span>
              <span className="rounded border border-line bg-card px-2 py-0.5">
                실시간 240Hz: 재전송 {String(WEBRTC_DUAL_CHANNEL_TOPOLOGY["unreliable-realtime"].maxRetransmits)}회
              </span>
              <span
                data-testid="vector-broadcast-kbps"
                className="rounded border border-good bg-good-soft px-2 py-0.5 font-semibold text-good"
              >
                벡터 중계 {broadcastSample.estimatedKiloBytesPerSec} KB/s (15 KB/s 이하)
              </span>
            </div>
          </div>
        </div>

        {/* 2. 핸즈프리 음성 캔버스 디렉터 테스터 */}
        <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-fg">
              <Mic className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>음성 캔버스 디렉터 시험</span>
            </div>
            <button
              type="button"
              aria-pressed={isPenDown}
              onClick={() => setIsPenDown((prev) => !prev)}
              className={isPenDown ? BTN_ACTIVE : BTN_OUTLINE}
            >
              <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
              {isPenDown ? "펜 닿음 (획 보호 중)" : "펜 뗌 상태"}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {VOICE_PRESETS.map((phrase) => (
              <button
                key={phrase}
                type="button"
                onClick={() => handleSelectVoicePreset(phrase)}
                className={BTN_CHIP}
              >
                {phrase}
              </button>
            ))}
          </div>

          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}-voice-cmd`} className="text-[11px] font-medium text-fg-2">
                한국어·영어 음성 명령 문구
              </label>
              <input
                id={`${uid}-voice-cmd`}
                type="text"
                value={voiceInput}
                onChange={(event) => {
                  const next = event.target.value;
                  setVoiceInput(next);
                  const parsed = parseVoiceStudioCommand({
                    transcript: next,
                    confidence: voiceConfidence,
                    isPenDown,
                  });
                  onVoiceCommandParsed?.(next, parsed.executionMode);
                }}
                className={`min-h-11 rounded-lg border border-line bg-canvas px-3 text-xs text-fg ${FOCUS_RING}`}
                placeholder="예: 브러시 12px, undo 2, 다음 컷"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={`${uid}-voice-conf`} className="text-[11px] font-medium text-fg-2 tabular-nums">
                신뢰도 {Math.round(voiceConfidence * 100)}%
              </label>
              <input
                id={`${uid}-voice-conf`}
                type="range"
                min={0.5}
                max={1}
                step={0.05}
                value={voiceConfidence}
                onChange={(event) => setVoiceConfidence(Number(event.target.value))}
                className="min-h-11 w-28 accent-accent"
              />
            </div>
          </div>

          <div
            data-testid="voice-command-result"
            data-status={voiceResult.status}
            data-execution-mode={voiceResult.executionMode}
            className={`rounded-lg border p-2.5 text-xs [word-break:keep-all] ${voiceToneClass}`}
          >
            <div className="font-semibold">
              {voiceResult.intent ? `명령: ${voiceResult.intent.kind}` : "실행 보류 또는 미인식"}
            </div>
            <p className="mt-0.5 text-[11px]">{voiceResult.summaryKo}</p>
          </div>
        </div>
      </div>

      {/* 3. 비생체 어댑티브 크롬 + 4. 독자 펄스 & 얼굴 회피 말풍선 SVG */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-fg">
              <Activity className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>비생체 어댑티브 크롬</span>
            </div>
            <span
              data-testid="adaptive-viewport-ratio"
              className="rounded border border-accent bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent tabular-nums"
            >
              캔버스 {Math.round(adaptiveChrome.canvasViewportRatio * 100)}%
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="작업 부하 시뮬레이션 프리셋">
            {(Object.keys(ADAPTIVE_PRESETS) as AdaptivePresetId[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={adaptivePreset === key}
                onClick={() => setAdaptivePreset(key)}
                className={adaptivePreset === key ? BTN_ACTIVE : BTN_OUTLINE}
              >
                {ADAPTIVE_PRESETS[key].labelKo}
              </button>
            ))}
          </div>

          <div className="rounded-lg border border-line bg-canvas p-2.5 text-xs">
            <p className="text-fg [word-break:keep-all]">{adaptiveChrome.rationaleKo}</p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-fg-2 tabular-nums">
              <span className="rounded border border-line bg-card px-2 py-0.5">
                노출 컨트롤 {adaptiveChrome.visibleControlCount}개
              </span>
              <span className="rounded border border-line bg-card px-2 py-0.5">
                {adaptiveChrome.collapseSidePanels ? "보조 서랍 자동 접힘" : "보조 서랍 유지"}
              </span>
              <span className="rounded border border-line bg-card px-2 py-0.5">
                입력 근거: 필압·줌·되돌리기만 사용
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-fg">
              <CheckCircle2 className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>컷별 독자 펄스 &amp; 얼굴 회피 말풍선</span>
            </div>
            <span
              data-testid="reader-pulse-source-badge"
              data-measured={String(pulseAndLayout.isMeasuredData)}
              className={
                pulseAndLayout.isMeasuredData
                  ? "rounded border border-good bg-good-soft px-2 py-0.5 text-[11px] font-semibold text-good"
                  : "rounded border border-warn bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warn"
              }
            >
              {pulseAndLayout.sourceDisclosureBadgeKo}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2" role="group" aria-label="독자 펄스 데이터 출처 선택">
            <button
              type="button"
              aria-pressed={pulseSource === "measured-reader-analytics"}
              onClick={() => setPulseSource("measured-reader-analytics")}
              className={pulseSource === "measured-reader-analytics" ? BTN_ACTIVE : BTN_OUTLINE}
            >
              실측 애널리틱스
            </button>
            <button
              type="button"
              aria-pressed={pulseSource === "wave149-simulation-estimate"}
              onClick={() => setPulseSource("wave149-simulation-estimate")}
              className={pulseSource === "wave149-simulation-estimate" ? BTN_ACTIVE : BTN_OUTLINE}
            >
              시뮬레이션 추정
            </button>
          </div>

          {/* 순수 OKLCH SVG 시각화: 좌측 컷별 독자 펄스 막대 + 우측 얼굴 회피 안전 슬롯 */}
          <svg
            data-testid="reader-pulse-and-safe-balloon-svg"
            viewBox="0 0 320 132"
            role="img"
            aria-label={`컷별 독자 펄스 히트맵과 얼굴 회피 말풍선 배치 미리보기 (${pulseAndLayout.sourceDisclosureBadgeKo})`}
            className="h-auto w-full rounded-lg border border-line bg-canvas text-fg"
          >
            <rect x="0" y="0" width="320" height="132" rx="8" fill={SVG_OKLCH.paper} />
            <text x="12" y="18" fill="currentColor" fontSize="9.5" fontWeight="700">
              컷별 몰입도 (평균 체류 {pulseAndLayout.averageDwellSec}초)
            </text>
            {pulseAndLayout.cuts.map((cut, index) => {
              const barHeight = Math.max(12, Math.round((cut.engagementScore / 100) * 76));
              const x = 14 + index * 32;
              const y = 104 - barHeight;
              return (
                <g key={cut.cutId}>
                  <rect x={x} y="28" width="22" height="76" rx="4" fill={SVG_OKLCH.surface} />
                  <rect x={x} y={y} width="22" height={barHeight} rx="4" fill={cut.heatOklchColor} />
                  <text x={x + 11} y="118" textAnchor="middle" fill={SVG_OKLCH.mutedText} fontSize="8.5">
                    C{cut.cutIndex}
                  </text>
                </g>
              );
            })}

            <line x1="184" y1="14" x2="184" y2="120" stroke={SVG_OKLCH.border} strokeWidth="1" />
            <text x="196" y="18" fill="currentColor" fontSize="9.5" fontWeight="700">
              얼굴 회피 말풍선 슬롯
            </text>
            <rect
              x="196"
              y="26"
              width="112"
              height="88"
              rx="6"
              fill={SVG_OKLCH.surface}
              stroke={SVG_OKLCH.border}
              strokeWidth="1"
            />
            {SAMPLE_FACES.map((face) => (
              <rect
                key={face.id}
                x={196 + face.x * 112}
                y={26 + face.y * 88}
                width={face.width * 112}
                height={face.height * 88}
                rx="4"
                fill={SVG_OKLCH.faceFill}
                stroke={SVG_OKLCH.faceStroke}
                strokeWidth="1.2"
              />
            ))}
            {primaryBalloon ? (
              <rect
                x={196 + primaryBalloon.slot.x * 112}
                y={26 + primaryBalloon.slot.y * 88}
                width={primaryBalloon.slot.width * 112}
                height={primaryBalloon.slot.height * 88}
                rx="5"
                fill={SVG_OKLCH.balloonFill}
                stroke={SVG_OKLCH.balloonStroke}
                strokeWidth="1.4"
              />
            ) : null}
            <text x="196" y="125" fill={SVG_OKLCH.accentTeal} fontSize="8.5" fontWeight="600">
              {primaryBalloon?.slot.hasZeroFaceOverlap ? "얼굴 겹침 0% 안전 배치" : "수동 확인 필요"}
            </text>
          </svg>
        </div>
      </div>

      {/* 보조 상세 서랍: 공개 에피소드 전용 P2P CDN 가드 */}
      <details className="rounded-xl border border-line bg-card p-3">
        <summary className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg">
          <span>공개 회차 전용 WebRTC P2P CDN 릴레이 가드</span>
          <span
            className={
              cdnPlan.allowed
                ? "rounded border border-good bg-good-soft px-2 py-0.5 text-[11px] text-good"
                : "rounded border border-warn bg-warning-soft px-2 py-0.5 text-[11px] text-warn"
            }
          >
            {cdnPlan.allowed ? `피어 오프로드 ${Math.round(cdnPlan.p2pOffloadRatio * 100)}%` : "미공개 원고 차단(Fail-Closed)"}
          </span>
        </summary>
        <div className="mt-3 flex flex-col gap-2 text-xs">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={cdnVisibility === "unpublished"}
              onClick={() => setCdnVisibility("unpublished")}
              className={cdnVisibility === "unpublished" ? BTN_ACTIVE : BTN_OUTLINE}
            >
              미공개 원고
            </button>
            <button
              type="button"
              aria-pressed={cdnVisibility === "published"}
              onClick={() => setCdnVisibility("published")}
              className={cdnVisibility === "published" ? BTN_ACTIVE : BTN_OUTLINE}
            >
              공개 회차
            </button>
          </div>
          <p className="text-[11px] text-fg-2 [word-break:keep-all]">{cdnPlan.summaryKo}</p>
        </div>
      </details>
    </section>
  );
}
