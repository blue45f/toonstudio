/**
 * ToonStudio 비파괴 SFX 다국어 치환 · 3D-2D 조명/선굵기 조화기 · 도킹 미니 플립북 통합 패널.
 *
 * - Calm Atelier 순수 OKLCH/시맨틱 토큰 전용(원시 색상 · 전역 전환 · 장식 아이콘 · 브라우저 스토리지 0건).
 * - WAI-ARIA Tablist(로빙 tabIndex · 화살표/Home/End · hidden 패널 유지), 강제 색상 포커스 링,
 *   실시간 `prefers-reduced-motion` 구독, 패시브 스크롤 속도/저전력 보호, 무드리프트 재생 타이머를 준수한다.
 */

import { Check, Eye, EyeOff, Film, Languages, Pause, Play, ShieldCheck, Sun } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import { Switch } from "@/shared/components/ui/switch";

import {
  createDemoCleanPlateSfxLayer,
  localizeCleanPlateSfxLayer,
  type CanonicalKoreanSfxToken,
  type Rect2D,
  type SupportedSfxLocale,
} from "./clean-plate-sfx-localizer";
import {
  DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
  FLIPBOOK_LOOP_MODES,
  MAX_FLIPBOOK_CUT_BYTES,
  computeOnionSkinWeights,
  resolveFlipbookPlaybackState,
  type FlipbookLoopMode,
  type FlipbookMotionPresetId,
} from "./mini-flipbook-motion-cut";
import { createFlipbookPresetCut } from "./mini-flipbook-presets";
import {
  PANEL_BTN_ACTIVE,
  PANEL_BTN_IDLE,
  PANEL_BTN_SOLID,
  PANEL_FOCUS_RING,
  SHADOW_TINT_PRESETS,
  type ShadowTintPreset,
} from "./panel-style-tokens";
import { FlipbookStagePreviewSvg } from "./StudioSfxHarmonizerFlipbookPreviews";
import {
  HarmonizerTabPanel,
  SfxLocalizerTabPanel,
} from "./StudioSfxHarmonizerTabSections";
import {
  createDefaultUnharmonizedBg3D,
  createDemoCharacter2DDescriptor,
  harmonize3dBackgroundTo2dCharacter,
  type CelBandCount,
} from "./three-d-to-two-d-harmonizer";
import {
  detectLowPowerDeviceHint,
  usePassiveScrollVelocity,
  useSystemPrefersReducedMotion,
} from "./useFlipbookEnvironmentGuards";

export type SfxHarmonizerFlipbookTabId = "sfx" | "harmonizer" | "flipbook";

const TAB_ORDER: readonly SfxHarmonizerFlipbookTabId[] = Object.freeze([
  "sfx",
  "harmonizer",
  "flipbook",
]);

export interface StudioSfxHarmonizerFlipbookPanelProps {
  readonly initialTab?: SfxHarmonizerFlipbookTabId;
  readonly initialLocale?: SupportedSfxLocale;
  readonly initialReducedMotion?: boolean;
  readonly initialLowPowerDevice?: boolean;
  readonly customSfxTextOverride?: string;
  readonly obstacleRectsOverride?: readonly Rect2D[];
  readonly className?: string;
}

const DEMO_SPEECH_BALLOON_OBSTACLE: Rect2D = Object.freeze({
  x: 156,
  y: 74,
  width: 124,
  height: 54,
});

const FLIPBOOK_PRESET_CHOICES: readonly {
  readonly id: Exclude<FlipbookMotionPresetId, "custom">;
  readonly labelKo: string;
}[] = Object.freeze([
  { id: "hair-breeze", labelKo: "바람 머리카락" },
  { id: "eye-blink", labelKo: "눈 깜빡임" },
  { id: "rain-fall", labelKo: "빗방울" },
  { id: "blade-glint", labelKo: "검신 빛반사" },
]);

const LOOP_MODE_LABELS_KO: Readonly<Record<FlipbookLoopMode, string>> = Object.freeze({
  loop: "반복",
  "ping-pong": "왕복",
  "once-on-stop": "1회 정지",
});

function readMonotonicNowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function StudioSfxHarmonizerFlipbookPanel(
  props: StudioSfxHarmonizerFlipbookPanelProps,
): ReactElement {
  const baseId = useId();
  const sfxSelectId = `${baseId}-sfx-token`;
  const azimuthSliderId = `${baseId}-azimuth`;
  const inkSliderId = `${baseId}-ink-width`;
  const presetSelectId = `${baseId}-flipbook-preset`;
  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([null, null, null]);

  const [activeTab, setActiveTab] = useState<SfxHarmonizerFlipbookTabId>(
    props.initialTab ?? "sfx",
  );
  const [sfxToken, setSfxToken] = useState<CanonicalKoreanSfxToken>("쿵!");
  const [sfxLocale, setSfxLocale] = useState<SupportedSfxLocale>(props.initialLocale ?? "ko");
  const [balloonGuardEnabled, setBalloonGuardEnabled] = useState<boolean>(true);

  const demoChar = useMemo(() => createDemoCharacter2DDescriptor(), []);
  const [charAzimuthDeg, setCharAzimuthDeg] = useState<number>(demoChar.keyLightAzimuthDeg);
  const [charInkWidthPx, setCharInkWidthPx] = useState<number>(demoChar.avgInkLineWidthPx);
  const [celBandCount, setCelBandCount] = useState<CelBandCount>(demoChar.celBandCount);
  const [shadowPresetId, setShadowPresetId] = useState<ShadowTintPreset["id"]>("dusk-cool");

  const [flipbookPreset, setFlipbookPreset] =
    useState<Exclude<FlipbookMotionPresetId, "custom">>("hair-breeze");
  const [loopMode, setLoopMode] = useState<FlipbookLoopMode>("loop");
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [onionSkinEnabled, setOnionSkinEnabled] = useState<boolean>(true);
  const [manualReducedMotionLock, setManualReducedMotionLock] = useState<boolean>(
    props.initialReducedMotion ?? false,
  );
  const [lowPowerOverride] = useState<boolean>(
    props.initialLowPowerDevice ?? detectLowPowerDeviceHint(),
  );
  const [selectedFrameIndex, setSelectedFrameIndex] = useState<number>(0);
  const [playbackElapsedMs, setPlaybackElapsedMs] = useState<number>(0);
  const playStartAnchorRef = useRef<number>(0);

  const systemReducedMotion = useSystemPrefersReducedMotion();
  const effectiveReducedMotion = systemReducedMotion || manualReducedMotionLock;

  useEffect(() => {
    if (effectiveReducedMotion && isPlaying) {
      setIsPlaying(false);
    }
  }, [effectiveReducedMotion, isPlaying]);

  const sfxLayer = useMemo(() => createDemoCleanPlateSfxLayer(sfxToken), [sfxToken]);
  const activeObstacles = useMemo<readonly Rect2D[]>(() => {
    if (props.obstacleRectsOverride) return props.obstacleRectsOverride;
    return balloonGuardEnabled ? [DEMO_SPEECH_BALLOON_OBSTACLE] : [];
  }, [props.obstacleRectsOverride, balloonGuardEnabled]);

  const sfxLocalized = useMemo(
    () =>
      localizeCleanPlateSfxLayer({
        layer: sfxLayer,
        targetLocale: sfxLocale,
        obstacleRects: activeObstacles,
        customLocalizedText: props.customSfxTextOverride,
      }),
    [sfxLayer, sfxLocale, activeObstacles, props.customSfxTextOverride],
  );

  const activeShadowPreset =
    SHADOW_TINT_PRESETS.find((preset) => preset.id === shadowPresetId) ?? SHADOW_TINT_PRESETS[0];
  const bgBefore = useMemo(() => ({ ...createDefaultUnharmonizedBg3D(), keyLightAzimuthDeg: 4 }), []);
  const harmonization = useMemo(
    () =>
      harmonize3dBackgroundTo2dCharacter({
        character2d: {
          keyLightAzimuthDeg: charAzimuthDeg,
          keyLightElevationDeg: 34,
          shadowColorOklch: activeShadowPreset.color,
          avgInkLineWidthPx: charInkWidthPx,
          strokeJitterAmplitudePx: 0.65,
          celBandCount,
        },
        currentBg3d: bgBefore,
      }),
    [charAzimuthDeg, activeShadowPreset, charInkWidthPx, celBandCount, bgBefore],
  );

  const flipbookSpec = useMemo(
    () => ({ ...createFlipbookPresetCut(flipbookPreset), loopMode }),
    [flipbookPreset, loopMode],
  );

  const scrollGuard = usePassiveScrollVelocity(
    activeTab === "flipbook",
    flipbookSpec.scrollStopVelocityThresholdPxPerSec ?? DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
  );

  // 9fps 등 비약수 FPS에서도 누적 반올림 드리프트가 생기지 않도록 performance.now() 기준 경과 시간을 계산한다.
  useEffect(() => {
    if (!isPlaying || effectiveReducedMotion || lowPowerOverride || activeTab !== "flipbook") {
      return undefined;
    }
    const tickIntervalMs = 25;
    const finalFrameStep = flipbookSpec.frames.length - 1;
    const timer = globalThis.setInterval(() => {
      const nextElapsed = Math.max(0, readMonotonicNowMs() - playStartAnchorRef.current);
      setPlaybackElapsedMs(nextElapsed);
      if (flipbookSpec.loopMode === "once-on-stop") {
        const currentStep = Math.floor((nextElapsed / 1000) * flipbookSpec.fps + 1e-9);
        if (currentStep >= finalFrameStep) {
          setSelectedFrameIndex(finalFrameStep);
          setIsPlaying(false);
        }
      }
    }, tickIntervalMs);
    return () => {
      globalThis.clearInterval(timer);
    };
  }, [
    isPlaying,
    effectiveReducedMotion,
    lowPowerOverride,
    activeTab,
    flipbookSpec.fps,
    flipbookSpec.frames.length,
    flipbookSpec.loopMode,
  ]);

  const effectiveElapsedMs = isPlaying
    ? playbackElapsedMs
    : Math.ceil((selectedFrameIndex * 1000) / flipbookSpec.fps);

  const flipbookPlayback = useMemo(
    () =>
      resolveFlipbookPlaybackState({
        spec: flipbookSpec,
        elapsedMs: effectiveElapsedMs,
        scrollStoppedAtMs:
          flipbookSpec.loopMode === "once-on-stop" && scrollGuard.scrollStoppedAtMs > 0
            ? scrollGuard.scrollStoppedAtMs
            : undefined,
        isPlaying: isPlaying && !effectiveReducedMotion,
        scrollVelocityPxPerSec: scrollGuard.scrollVelocityPxPerSec,
        prefersReducedMotion: effectiveReducedMotion,
        lowPowerDevice: lowPowerOverride,
      }),
    [
      flipbookSpec,
      effectiveElapsedMs,
      scrollGuard.scrollStoppedAtMs,
      scrollGuard.scrollVelocityPxPerSec,
      isPlaying,
      effectiveReducedMotion,
      lowPowerOverride,
    ],
  );

  const onionSkins = useMemo(
    () =>
      computeOnionSkinWeights({
        activeFrameIndex: flipbookPlayback.activeFrameIndex,
        frameCount: flipbookSpec.frames.length,
        loopMode: flipbookSpec.loopMode,
        currentStepIndex: flipbookPlayback.currentStepIndex,
        pingPongDirection: flipbookPlayback.pingPongDirection,
        enabled: onionSkinEnabled && !effectiveReducedMotion,
      }),
    [
      flipbookPlayback.activeFrameIndex,
      flipbookPlayback.currentStepIndex,
      flipbookPlayback.pingPongDirection,
      flipbookSpec.frames.length,
      flipbookSpec.loopMode,
      onionSkinEnabled,
      effectiveReducedMotion,
    ],
  );

  const activeFrame =
    flipbookSpec.frames[flipbookPlayback.activeFrameIndex] ?? flipbookSpec.frames[0];

  const handleTogglePlay = (): void => {
    if (effectiveReducedMotion || lowPowerOverride) return;
    if (isPlaying) {
      const frozenFrame = flipbookPlayback.activeFrameIndex;
      setSelectedFrameIndex(frozenFrame);
      setPlaybackElapsedMs(Math.ceil((frozenFrame * 1000) / flipbookSpec.fps));
      setIsPlaying(false);
      return;
    }
    const startFrame =
      flipbookSpec.loopMode === "once-on-stop" &&
      selectedFrameIndex >= flipbookSpec.frames.length - 1
        ? 0
        : selectedFrameIndex;
    const baseElapsed = Math.ceil((startFrame * 1000) / flipbookSpec.fps);
    playStartAnchorRef.current = readMonotonicNowMs() - baseElapsed;
    setSelectedFrameIndex(startFrame);
    setPlaybackElapsedMs(baseElapsed);
    setIsPlaying(true);
  };

  const handleSelectFrame = (frameIndex: number): void => {
    setIsPlaying(false);
    setSelectedFrameIndex(frameIndex);
    setPlaybackElapsedMs(Math.ceil((frameIndex * 1000) / flipbookSpec.fps));
  };

  const handleChangeFlipbookPreset = (
    nextPreset: Exclude<FlipbookMotionPresetId, "custom">,
  ): void => {
    const nextSpec = createFlipbookPresetCut(nextPreset);
    setFlipbookPreset(nextPreset);
    setLoopMode(nextSpec.loopMode);
    setIsPlaying(false);
    setSelectedFrameIndex(0);
    setPlaybackElapsedMs(0);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIdx: number): void => {
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = (currentIdx + 1) % TAB_ORDER.length;
    else if (event.key === "ArrowLeft") nextIdx = (currentIdx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = TAB_ORDER.length - 1;
    if (nextIdx === null) return;
    event.preventDefault();
    setActiveTab(TAB_ORDER[nextIdx]);
    tabButtonRefs.current[nextIdx]?.focus();
  };

  const playDisabled = effectiveReducedMotion || lowPowerOverride;

  return (
    <section
      aria-label="비파괴 효과음·3D-2D 조화기·미니 플립북 작업 패널"
      className={`rounded-2xl border border-line bg-panel p-4 text-fg ${props.className ?? ""}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold tracking-tight text-fg [word-break:keep-all]">
            효과음 치환 · 3D-2D 조명 조화 · 미니 플립북
          </h2>
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            원고를 훼손하지 않고 다국어 효과음, 3D 배경 조화, 경량 모션 컷을 한 곳에서 다듬습니다.
          </p>
        </div>
        <span
          data-testid="clean-plate-status-badge"
          className="inline-flex items-center gap-1.5 rounded-lg bg-raised px-2.5 py-1.5 text-xs font-medium text-good tabular-nums [word-break:keep-all]"
        >
          <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
          원본 그림 손상 0px
        </span>
      </header>

      <div
        role="tablist"
        aria-label="스튜디오 마무리 도구 탭"
        className="grid grid-cols-3 gap-1.5 border-t border-line/60 pt-3"
      >
        {(
          [
            { id: "sfx", label: "비파괴 SFX", icon: Languages },
            { id: "harmonizer", label: "3D↔2D 조화기", icon: Sun },
            { id: "flipbook", label: "미니 플립북", icon: Film },
          ] as const
        ).map((tab, index) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabButtonRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={selected ? PANEL_BTN_ACTIVE : PANEL_BTN_IDLE}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <SfxLocalizerTabPanel
        panelId={`${baseId}-panel-sfx`}
        tabId={`${baseId}-tab-sfx`}
        hidden={activeTab !== "sfx"}
        sfxSelectId={sfxSelectId}
        sfxToken={sfxToken}
        onSfxTokenChange={setSfxToken}
        sfxLocale={sfxLocale}
        onSfxLocaleChange={setSfxLocale}
        balloonGuardEnabled={balloonGuardEnabled}
        onBalloonGuardChange={setBalloonGuardEnabled}
        sfxLayer={sfxLayer}
        sfxLocalized={sfxLocalized}
        previewObstacle={activeObstacles[0] ?? null}
      />

      <HarmonizerTabPanel
        panelId={`${baseId}-panel-harmonizer`}
        tabId={`${baseId}-tab-harmonizer`}
        hidden={activeTab !== "harmonizer"}
        azimuthSliderId={azimuthSliderId}
        inkSliderId={inkSliderId}
        charAzimuthDeg={charAzimuthDeg}
        onCharAzimuthChange={setCharAzimuthDeg}
        charInkWidthPx={charInkWidthPx}
        onCharInkWidthChange={setCharInkWidthPx}
        celBandCount={celBandCount}
        onToggleCelBandCount={() => setCelBandCount(celBandCount === 2 ? 3 : 2)}
        shadowPresetId={shadowPresetId}
        onShadowPresetChange={setShadowPresetId}
        bgBeforeAzimuthDeg={bgBefore.keyLightAzimuthDeg}
        harmonization={harmonization}
      />

      {/* Tab 3: Dockable Mini-Flipbook */}
      <div
        role="tabpanel"
        id={`${baseId}-panel-flipbook`}
        aria-labelledby={`${baseId}-tab-flipbook`}
        tabIndex={0}
        hidden={activeTab !== "flipbook"}
        className="mt-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={presetSelectId} className="sr-only">
              모션 컷 프리셋 선택
            </label>
            <select
              id={presetSelectId}
              value={flipbookPreset}
              onChange={(event) =>
                handleChangeFlipbookPreset(
                  event.target.value as Exclude<FlipbookMotionPresetId, "custom">,
                )
              }
              className={`min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg ${PANEL_FOCUS_RING}`}
            >
              {FLIPBOOK_PRESET_CHOICES.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.labelKo}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={playDisabled}
              onClick={handleTogglePlay}
              className={
                playDisabled
                  ? `${PANEL_BTN_IDLE} cursor-not-allowed opacity-50`
                  : isPlaying
                    ? PANEL_BTN_ACTIVE
                    : PANEL_BTN_SOLID
              }
            >
              {isPlaying && !playDisabled ? (
                <>
                  <Pause className="size-3.5 shrink-0" aria-hidden="true" />
                  일시 정지
                </>
              ) : (
                <>
                  <Play className="size-3.5 shrink-0" aria-hidden="true" />
                  재생
                </>
              )}
            </button>

            {FLIPBOOK_LOOP_MODES.map((mode) => {
              const selected = loopMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setLoopMode(mode)}
                  className={selected ? PANEL_BTN_ACTIVE : PANEL_BTN_IDLE}
                >
                  {selected && <Check className="size-3 shrink-0" aria-hidden="true" />}
                  {LOOP_MODE_LABELS_KO[mode]}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs text-fg-2">
              {onionSkinEnabled ? (
                <Eye className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
              ) : (
                <EyeOff className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="[word-break:keep-all]">어니언 스킨</span>
              <Switch
                aria-label="어니언 스킨 표시 전환"
                checked={onionSkinEnabled}
                onCheckedChange={setOnionSkinEnabled}
              />
            </div>

            <div className="flex items-center gap-1.5 text-xs text-fg-2">
              <span className="[word-break:keep-all]">모션 줄이기 정지</span>
              <Switch
                aria-label="모션 줄이기 대표 정지 프레임 잠금"
                checked={effectiveReducedMotion}
                disabled={systemReducedMotion}
                onCheckedChange={(checked) => {
                  setManualReducedMotionLock(checked);
                  if (checked) setIsPlaying(false);
                }}
              />
            </div>
          </div>
        </div>

        <FlipbookStagePreviewSvg
          spec={flipbookSpec}
          activeFrameIndex={flipbookPlayback.activeFrameIndex}
          activeFrame={activeFrame}
          onionSkins={onionSkins}
        />

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="플립북 프레임 스트립">
          {flipbookSpec.frames.map((frame) => {
            const isCurrent = frame.frameIndex === flipbookPlayback.activeFrameIndex;
            const isHero = frame.frameIndex === flipbookSpec.heroStaticFrameIndex;
            return (
              <button
                key={frame.frameIndex}
                type="button"
                disabled={playDisabled && !isHero}
                aria-pressed={isCurrent}
                onClick={() => handleSelectFrame(frame.frameIndex)}
                className={isCurrent ? PANEL_BTN_SOLID : PANEL_BTN_IDLE}
              >
                <span className="tabular-nums">#{frame.frameIndex + 1}</span>
                {isHero && <span className="text-[11px] opacity-85">대표</span>}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5 text-xs text-fg-2">
          <span data-testid="flipbook-playback-status" className="[word-break:keep-all]">
            {flipbookPlayback.statusLabelKo}
          </span>
          <span className="font-medium text-fg tabular-nums">
            메모리 {(flipbookPlayback.totalBytes / 1024).toFixed(1)} /{" "}
            {Math.round(MAX_FLIPBOOK_CUT_BYTES / 1024)} KiB
          </span>
        </div>
      </div>
    </section>
  );
}
