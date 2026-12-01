/**
 * ToonStudio 비파괴 SFX 다국어 치환 · 3D-2D 조명/선굵기 조화기 · 도킹 미니 플립북 통합 패널.
 *
 * - Calm Atelier 순수 OKLCH/시맨틱 토큰 전용(원시 색상 · 전역 전환 · 장식 아이콘 · 브라우저 스토리지 0건).
 * - 모든 인터랙티브 제어는 min-h-11(>= 44px), [word-break:keep-all], tabular-nums, motion-reduce를 준수한다.
 */

import {
  CheckCircle2,
  Eye,
  EyeOff,
  Film,
  Languages,
  Layers,
  Pause,
  Play,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactElement } from "react";

import { Switch } from "@/shared/components/ui/switch";

import {
  CANONICAL_KOREAN_SFX_TOKENS,
  SFX_LOCALE_METADATA,
  SUPPORTED_SFX_LOCALES,
  createDemoCleanPlateSfxLayer,
  localizeCleanPlateSfxLayer,
  type CanonicalKoreanSfxToken,
  type Rect2D,
  type SupportedSfxLocale,
} from "./clean-plate-sfx-localizer";
import {
  FLIPBOOK_LOOP_MODES,
  MAX_FLIPBOOK_CUT_BYTES,
  computeOnionSkinWeights,
  createFlipbookPresetCut,
  resolveFlipbookPlaybackState,
  type FlipbookLoopMode,
  type FlipbookMotionPresetId,
} from "./mini-flipbook-motion-cut";
import {
  FlipbookStagePreviewSvg,
  HarmonizerCompassSvg,
  SfxTrajectoryPreviewSvg,
} from "./StudioSfxHarmonizerFlipbookPreviews";
import {
  createDefaultUnharmonizedBg3D,
  createDemoCharacter2DDescriptor,
  formatOklchTripletCss,
  harmonize3dBackgroundTo2dCharacter,
  type CelBandCount,
  type OklchTriplet,
} from "./three-d-to-two-d-harmonizer";

export type SfxHarmonizerFlipbookTabId = "sfx" | "harmonizer" | "flipbook";

export interface StudioSfxHarmonizerFlipbookPanelProps {
  readonly initialTab?: SfxHarmonizerFlipbookTabId;
  readonly initialLocale?: SupportedSfxLocale;
  readonly initialReducedMotion?: boolean;
  readonly className?: string;
}

interface ShadowTintPreset {
  readonly id: "dusk-cool" | "warm-ink" | "moss-shade";
  readonly labelKo: string;
  readonly color: OklchTriplet;
}

const SHADOW_TINT_PRESETS: readonly ShadowTintPreset[] = Object.freeze([
  { id: "dusk-cool", labelKo: "저녁 청회", color: { l: 0.44, c: 0.075, h: 245 } },
  { id: "warm-ink", labelKo: "따뜻한 먹", color: { l: 0.38, c: 0.042, h: 58 } },
  { id: "moss-shade", labelKo: "이끼 그늘", color: { l: 0.42, c: 0.068, h: 158 } },
]);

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

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const BTN_IDLE = `${BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_ACTIVE = `${BTN_BASE} border-accent bg-accent-soft text-accent`;
const BTN_SOLID = `${BTN_BASE} border-accent bg-accent text-on-accent hover:opacity-95`;

export function StudioSfxHarmonizerFlipbookPanel(
  props: StudioSfxHarmonizerFlipbookPanelProps,
): ReactElement {
  const baseId = useId();
  const sfxSelectId = `${baseId}-sfx-token`;
  const azimuthSliderId = `${baseId}-azimuth`;
  const inkSliderId = `${baseId}-ink-width`;
  const presetSelectId = `${baseId}-flipbook-preset`;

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
  const [reducedMotionLock, setReducedMotionLock] = useState<boolean>(
    props.initialReducedMotion ?? false,
  );
  const [selectedFrameIndex, setSelectedFrameIndex] = useState<number>(0);
  const [elapsedMs, setElapsedMs] = useState<number>(0);

  const sfxLayer = useMemo(() => createDemoCleanPlateSfxLayer(sfxToken), [sfxToken]);
  const sfxLocalized = useMemo(
    () =>
      localizeCleanPlateSfxLayer({
        layer: sfxLayer,
        targetLocale: sfxLocale,
        obstacleRects: balloonGuardEnabled ? [DEMO_SPEECH_BALLOON_OBSTACLE] : [],
      }),
    [sfxLayer, sfxLocale, balloonGuardEnabled],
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

  useEffect(() => {
    if (!isPlaying || reducedMotionLock || activeTab !== "flipbook") return undefined;
    const stepMs = Math.ceil(1000 / flipbookSpec.fps);
    const timer = globalThis.setInterval(() => {
      setElapsedMs((prev) => prev + stepMs);
    }, stepMs);
    return () => {
      globalThis.clearInterval(timer);
    };
  }, [isPlaying, reducedMotionLock, activeTab, flipbookSpec.fps]);

  const effectiveElapsedMs = isPlaying
    ? elapsedMs
    : Math.ceil((selectedFrameIndex * 1000) / flipbookSpec.fps);

  const flipbookPlayback = useMemo(
    () =>
      resolveFlipbookPlaybackState({
        spec: flipbookSpec,
        elapsedMs: effectiveElapsedMs,
        isPlaying,
        scrollVelocityPxPerSec: 0,
        prefersReducedMotion: reducedMotionLock,
        lowPowerDevice: false,
      }),
    [flipbookSpec, effectiveElapsedMs, isPlaying, reducedMotionLock],
  );

  const onionSkins = useMemo(
    () =>
      computeOnionSkinWeights({
        activeFrameIndex: flipbookPlayback.activeFrameIndex,
        frameCount: flipbookSpec.frames.length,
        loopMode: flipbookSpec.loopMode,
        enabled: onionSkinEnabled && !reducedMotionLock,
      }),
    [
      flipbookPlayback.activeFrameIndex,
      flipbookSpec.frames.length,
      flipbookSpec.loopMode,
      onionSkinEnabled,
      reducedMotionLock,
    ],
  );

  const activeFrame =
    flipbookSpec.frames[flipbookPlayback.activeFrameIndex] ?? flipbookSpec.frames[0];

  const handleSelectFrame = (frameIndex: number): void => {
    setIsPlaying(false);
    setSelectedFrameIndex(frameIndex);
    setElapsedMs(Math.ceil((frameIndex * 1000) / flipbookSpec.fps));
  };

  const handleChangeFlipbookPreset = (
    nextPreset: Exclude<FlipbookMotionPresetId, "custom">,
  ): void => {
    setFlipbookPreset(nextPreset);
    setSelectedFrameIndex(0);
    setElapsedMs(0);
  };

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
        <button
          type="button"
          role="tab"
          id={`${baseId}-tab-sfx`}
          aria-selected={activeTab === "sfx"}
          aria-controls={`${baseId}-panel-sfx`}
          onClick={() => setActiveTab("sfx")}
          className={activeTab === "sfx" ? BTN_ACTIVE : BTN_IDLE}
        >
          <Languages className="size-4 shrink-0" aria-hidden="true" />
          <span>비파괴 SFX</span>
        </button>
        <button
          type="button"
          role="tab"
          id={`${baseId}-tab-harmonizer`}
          aria-selected={activeTab === "harmonizer"}
          aria-controls={`${baseId}-panel-harmonizer`}
          onClick={() => setActiveTab("harmonizer")}
          className={activeTab === "harmonizer" ? BTN_ACTIVE : BTN_IDLE}
        >
          <Sun className="size-4 shrink-0" aria-hidden="true" />
          <span>3D↔2D 조화기</span>
        </button>
        <button
          type="button"
          role="tab"
          id={`${baseId}-tab-flipbook`}
          aria-selected={activeTab === "flipbook"}
          aria-controls={`${baseId}-panel-flipbook`}
          onClick={() => setActiveTab("flipbook")}
          className={activeTab === "flipbook" ? BTN_ACTIVE : BTN_IDLE}
        >
          <Film className="size-4 shrink-0" aria-hidden="true" />
          <span>미니 플립북</span>
        </button>
      </div>

      {activeTab === "sfx" && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-sfx`}
          aria-labelledby={`${baseId}-tab-sfx`}
          className="mt-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label htmlFor={sfxSelectId} className="text-xs font-medium text-fg-2 [word-break:keep-all]">
                기준 효과음
              </label>
              <select
                id={sfxSelectId}
                value={sfxToken}
                onChange={(event) => setSfxToken(event.target.value as CanonicalKoreanSfxToken)}
                className={`min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg ${FOCUS_RING}`}
              >
                {CANONICAL_KOREAN_SFX_TOKENS.map((token) => (
                  <option key={token} value={token}>
                    {token}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-fg-2 [word-break:keep-all]">말풍선 자동 회피</span>
              <Switch
                aria-label="말풍선 장애물 자동 회피 켜기"
                checked={balloonGuardEnabled}
                onCheckedChange={setBalloonGuardEnabled}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="효과음 언어 선택">
            {SUPPORTED_SFX_LOCALES.map((loc) => {
              const meta = SFX_LOCALE_METADATA[loc];
              const isSelected = sfxLocale === loc;
              return (
                <button
                  key={loc}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSfxLocale(loc)}
                  className={isSelected ? BTN_SOLID : BTN_IDLE}
                >
                  {meta.nativeLabel}
                </button>
              );
            })}
          </div>

          <SfxTrajectoryPreviewSvg
            layer={sfxLayer}
            localized={sfxLocalized}
            localeKey={sfxLocale}
            balloonObstacle={balloonGuardEnabled ? DEMO_SPEECH_BALLOON_OBSTACLE : null}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5 text-xs text-fg-2">
            <span data-testid="sfx-result-summary" className="[word-break:keep-all]">
              <strong className="text-fg">{sfxLocalized.localizedText}</strong> · 방향{" "}
              {sfxLocalized.orientation === "vertical" ? "세로쓰기" : "가로쓰기"} · 호장{" "}
              <span className="tabular-nums">{sfxLocalized.totalArcLengthPx}px</span>
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-good tabular-nums">
              <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
              충돌 {sfxLocalized.obstacleOverlapsRemaining}건 · 원본 그림 손상{" "}
              {sfxLocalized.artworkPixelsMutated}px
            </span>
          </div>
        </div>
      )}

      {activeTab === "harmonizer" && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-harmonizer`}
          aria-labelledby={`${baseId}-tab-harmonizer`}
          className="mt-4 space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-3 rounded-xl bg-card p-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor={azimuthSliderId} className="font-medium text-fg [word-break:keep-all]">
                    2D 캐릭터 주광 방위각
                  </label>
                  <span data-testid="harmonizer-azimuth-readout" className="font-semibold text-accent tabular-nums">
                    {charAzimuthDeg}°
                  </span>
                </div>
                <input
                  id={azimuthSliderId}
                  type="range"
                  min={0}
                  max={359}
                  step={1}
                  value={charAzimuthDeg}
                  onChange={(event) => setCharAzimuthDeg(Number(event.target.value))}
                  className="min-h-11 w-full accent-accent"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor={inkSliderId} className="font-medium text-fg [word-break:keep-all]">
                    2D 평균 펜선 굵기
                  </label>
                  <span className="font-semibold text-fg tabular-nums">
                    {charInkWidthPx.toFixed(1)}px
                  </span>
                </div>
                <input
                  id={inkSliderId}
                  type="range"
                  min={0.8}
                  max={5.0}
                  step={0.1}
                  value={charInkWidthPx}
                  onChange={(event) => setCharInkWidthPx(Number(event.target.value))}
                  className="min-h-11 w-full accent-accent"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {SHADOW_TINT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={shadowPresetId === preset.id}
                    onClick={() => setShadowPresetId(preset.id)}
                    className={shadowPresetId === preset.id ? BTN_ACTIVE : BTN_IDLE}
                  >
                    <span
                      aria-hidden="true"
                      className="size-3 rounded-full border border-line-strong"
                      style={{ backgroundColor: formatOklchTripletCss(preset.color) }}
                    />
                    {preset.labelKo}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setCelBandCount(celBandCount === 2 ? 3 : 2)}
                  className={BTN_IDLE}
                >
                  <Layers className="size-3.5 shrink-0" aria-hidden="true" />
                  {celBandCount}단 셀 음영
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-2 rounded-xl bg-card p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">이질감 점수 변화</span>
                <span data-testid="harmonizer-score-drop" className="text-sm font-bold text-good tabular-nums">
                  {harmonization.harmonizationMismatchScoreBefore} →{" "}
                  {harmonization.harmonizationMismatchScoreAfter}
                </span>
              </div>

              <HarmonizerCompassSvg
                charAzimuthDeg={charAzimuthDeg}
                bgBeforeAzimuthDeg={bgBefore.keyLightAzimuthDeg}
                harmonization={harmonization}
              />

              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line/60 pt-2 text-xs tabular-nums">
                <div>
                  <dt className="text-fg-3">근/원경 외곽선</dt>
                  <dd className="font-semibold text-fg">
                    {harmonization.uniforms.outlineWidthNearPx.toFixed(2)} /{" "}
                    {harmonization.uniforms.outlineWidthFarPx.toFixed(2)}px
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-3">림라이트 · 흔들림</dt>
                  <dd className="font-semibold text-fg">
                    {harmonization.uniforms.rimLightStrength.toFixed(2)} ·{" "}
                    {harmonization.uniforms.handJitterAmplitudePx.toFixed(2)}px
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      )}

      {activeTab === "flipbook" && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-flipbook`}
          aria-labelledby={`${baseId}-tab-flipbook`}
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
                className={`min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg ${FOCUS_RING}`}
              >
                {FLIPBOOK_PRESET_CHOICES.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.labelKo}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={reducedMotionLock}
                onClick={() => setIsPlaying((prev) => !prev)}
                className={
                  reducedMotionLock
                    ? `${BTN_IDLE} cursor-not-allowed opacity-50`
                    : isPlaying
                      ? BTN_ACTIVE
                      : BTN_SOLID
                }
              >
                {isPlaying && !reducedMotionLock ? (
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

              {FLIPBOOK_LOOP_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={loopMode === mode}
                  onClick={() => setLoopMode(mode)}
                  className={loopMode === mode ? BTN_ACTIVE : BTN_IDLE}
                >
                  {LOOP_MODE_LABELS_KO[mode]}
                </button>
              ))}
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
                  checked={reducedMotionLock}
                  onCheckedChange={(checked) => {
                    setReducedMotionLock(checked);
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
                  disabled={reducedMotionLock && !isHero}
                  aria-pressed={isCurrent}
                  onClick={() => handleSelectFrame(frame.frameIndex)}
                  className={isCurrent ? BTN_SOLID : BTN_IDLE}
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
      )}
    </section>
  );
}
