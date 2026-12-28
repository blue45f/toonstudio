/**
 * 역자산(serial-bg / serial-fg / serial-prop) → 2.5D 패럴랙스 미리보기 브리지 (lazyRetry 전용).
 *
 * movingtoon-parallax-engine.ts의 evaluateParallaxFrame과 5종 카메라 프리셋,
 * 9:16·16:9 세이프존 프로파일을 재사용해 순수 TS/CSS GPU 합성으로 미리보기를 제공한다.
 */

import { Eye, EyeOff, Pause, Play, X } from "lucide-react";
import type { JSX } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/shared/lib/utils";
import type { SerialReverseAssetRole } from "../assets/serial-reverse-asset-store";
import {
  ASPECT_SAFE_ZONE_PROFILES,
  CAMERA_PRESET_CATALOG,
  MOVINGTOON_CAMERA_PRESETS,
  PARALLAX_DEPTH_PLANE_PROFILES,
  evaluateParallaxFrame,
  type MovingtoonCameraPresetId,
  type MovingtoonCutScene,
  type ParallaxDepthPlaneId,
  type ReelsAspectTarget,
} from "../movingtoon-reels-studio/movingtoon-parallax-engine";
import {
  mapSerialAssetsToParallaxLayers,
  type MotionBookSerialAssetInput,
} from "./page-to-motion-adapter";

export type ParallaxSlotKey = "bg" | "character" | "prop";

export interface MotionBookParallaxBridgeProps {
  readonly scene?: MovingtoonCutScene;
  readonly serialAssets: readonly MotionBookSerialAssetInput[];
  readonly initialAspect?: Extract<ReelsAspectTarget, "reels-9x16" | "youtube-16x9">;
  readonly initialPreset?: MovingtoonCameraPresetId;
  readonly initialSlots?: Partial<Record<ParallaxSlotKey, string | null>>;
  readonly onClose?: () => void;
}

const SLOT_CONFIGS: readonly {
  readonly key: ParallaxSlotKey;
  readonly label: string;
  readonly role: SerialReverseAssetRole;
  readonly planeId: ParallaxDepthPlaneId;
  readonly hint: string;
}[] = [
  { key: "bg", label: "배경", role: "serial-bg", planeId: "bg-sky", hint: "원경 z=-2.0" },
  { key: "character", label: "인물", role: "serial-fg", planeId: "character", hint: "주역 z=0.0" },
  { key: "prop", label: "전경·소품", role: "serial-prop", planeId: "foreground-fx", hint: "전경 z=0.72" },
];

const FALLBACK_SCENE: MovingtoonCutScene = {
  sceneId: "motion-book-parallax-preview",
  episodeCode: "MB",
  titleKo: "역자산 2.5D 미리보기",
  titleEn: "Reverse Asset 2.5D Preview",
  durationSec: 4,
  focalLengthPx: 920,
  depthSeparationPx: 145,
  layers: [
    { planeId: "bg-sky", titleKo: "배경 슬롯", titleEn: "Background", normalizedBounds: { x: -0.05, y: -0.04, width: 1.1, height: 1.08 } },
    { planeId: "mid-env", titleKo: "중경 공간", titleEn: "Mid Env", normalizedBounds: { x: -0.04, y: 0.2, width: 1.08, height: 0.72 } },
    { planeId: "character", titleKo: "인물 슬롯", titleEn: "Character", normalizedBounds: { x: 0.16, y: 0.18, width: 0.68, height: 0.66 } },
    { planeId: "foreground-fx", titleKo: "전경·소품 슬롯", titleEn: "Foreground FX", normalizedBounds: { x: 0.04, y: 0.08, width: 0.92, height: 0.84 }, baseOpacity: 0.92 },
  ],
};

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function firstAssetId(
  assets: readonly MotionBookSerialAssetInput[],
  role: SerialReverseAssetRole,
): string {
  return assets.find((asset) => asset.role === role)?.assetId ?? "";
}

export function MotionBookParallaxBridge({
  scene,
  serialAssets,
  initialAspect = "reels-9x16",
  initialPreset = "ken-burns-drift",
  initialSlots,
  onClose,
}: MotionBookParallaxBridgeProps): JSX.Element {
  const [slots, setSlots] = useState<Record<ParallaxSlotKey, string>>(() => ({
    bg: initialSlots?.bg ?? firstAssetId(serialAssets, "serial-bg"),
    character: initialSlots?.character ?? firstAssetId(serialAssets, "serial-fg"),
    prop: initialSlots?.prop ?? firstAssetId(serialAssets, "serial-prop"),
  }));
  const userEditedSlotsRef = useRef<Set<ParallaxSlotKey>>(new Set());
  const [aspectTarget, setAspectTarget] = useState<Extract<ReelsAspectTarget, "reels-9x16" | "youtube-16x9">>(initialAspect);
  const [presetId, setPresetId] = useState<MovingtoonCameraPresetId>(initialPreset);
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [frameIndex, setFrameIndex] = useState(0);
  const [reducedMotion, setReducedMotion] = useState<boolean>(readReducedMotion);

  useEffect(() => {
    setSlots((prev) => {
      const nextBg =
        prev.bg || userEditedSlotsRef.current.has("bg") || initialSlots?.bg !== undefined
          ? prev.bg
          : firstAssetId(serialAssets, "serial-bg");
      const nextCharacter =
        prev.character || userEditedSlotsRef.current.has("character") || initialSlots?.character !== undefined
          ? prev.character
          : firstAssetId(serialAssets, "serial-fg");
      const nextProp =
        prev.prop || userEditedSlotsRef.current.has("prop") || initialSlots?.prop !== undefined
          ? prev.prop
          : firstAssetId(serialAssets, "serial-prop");
      if (nextBg === prev.bg && nextCharacter === prev.character && nextProp === prev.prop) return prev;
      return { bg: nextBg, character: nextCharacter, prop: nextProp };
    });
  }, [serialAssets, initialSlots?.bg, initialSlots?.character, initialSlots?.prop]);

  const selectedAssets = useMemo(() => {
    const byId = new Map(serialAssets.map((asset) => [asset.assetId, asset]));
    return [slots.bg, slots.character, slots.prop]
      .map((id) => (id ? byId.get(id) : undefined))
      .filter((entry): entry is MotionBookSerialAssetInput => entry !== undefined);
  }, [serialAssets, slots]);

  const mappedAssets = useMemo(
    () => mapSerialAssetsToParallaxLayers(selectedAssets),
    [selectedAssets],
  );

  const activeScene = useMemo<MovingtoonCutScene>(() => {
    const base = scene ?? FALLBACK_SCENE;
    const mergedLayers = base.layers.filter(
      (layer) => !mappedAssets.layers.some((override) => override.planeId === layer.planeId),
    );
    return {
      ...base,
      layers: [...mergedLayers, ...mappedAssets.layers],
    };
  }, [scene, mappedAssets.layers]);

  const fps = 30 as const;
  const totalFrames = Math.max(1, Math.round(Math.max(0.5, activeScene.durationSec) * fps));

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    setFrameIndex((prev) => Math.min(prev, totalFrames - 1));
  }, [totalFrames]);

  useEffect(() => {
    if (!playing || reducedMotion) return;
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      if (now - lastTs >= 1000 / fps) {
        lastTs = now;
        setFrameIndex((prev) => (prev + 1) % totalFrames);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, reducedMotion, totalFrames]);

  const evaluated = useMemo(
    () =>
      evaluateParallaxFrame(activeScene, {
        presetId,
        frameIndex,
        fps,
        aspectTarget,
        reducedMotion,
      }),
    [activeScene, presetId, frameIndex, aspectTarget, reducedMotion],
  );

  const profile = ASPECT_SAFE_ZONE_PROFILES[aspectTarget];
  const isVertical = aspectTarget === "reels-9x16";

  return (
    <section
      aria-label="역자산 2.5D 패럴랙스 미리보기"
      data-testid="motion-book-parallax-bridge"
      className="flex w-full flex-col gap-4 bg-canvas p-4 text-fg"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold [word-break:keep-all]">역자산 2.5D 패럴랙스</h2>
          <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
            단층 PNG 분리 이동이라 가려진 뒷면이 비어 보일 수 있어요. 자동 배경 복원은 로컬 가장자리 보조 수준이며 시네마 3D 복원이 아니에요.
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="패럴랙스 미리보기 닫기"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X size={16} aria-hidden="true" />
          </button>
        ) : null}
      </header>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,250px)_minmax(0,1fr)_minmax(0,240px)]">
        {/* 좌측 층 슬롯 3칸 */}
        <aside aria-label="깊이 층 슬롯" className="min-w-0 divide-y divide-line border border-line rounded-xl bg-panel">
          {SLOT_CONFIGS.map((slot) => {
            const options = serialAssets.filter((asset) => asset.role === slot.role);
            const selected = options.find((item) => item.assetId === slots[slot.key]);
            return (
              <div key={slot.key} className="space-y-1.5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={`mb-slot-${slot.key}`} className="text-xs font-semibold text-fg">
                    {slot.label}
                  </label>
                  <span className="text-[11px] tabular-nums text-fg-3">{slot.hint}</span>
                </div>
                <select
                  id={`mb-slot-${slot.key}`}
                  value={slots[slot.key]}
                  onChange={(event) => {
                    userEditedSlotsRef.current.add(slot.key);
                    setSlots((prev) => ({ ...prev, [slot.key]: event.target.value }));
                  }}
                  className="min-h-11 w-full rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <option value="">선택 안 함</option>
                  {options.map((item) => (
                    <option key={item.assetId} value={item.assetId}>
                      {item.name}
                      {item.episode ? ` (${item.episode})` : ""}
                    </option>
                  ))}
                </select>
                {selected && selected.palette.length > 0 ? (
                  <div className="flex items-center gap-1 pt-0.5" aria-label={`${selected.name} 대표 팔레트`}>
                    {selected.palette.slice(0, 5).map((hex) => (
                      <span
                        key={hex}
                        className="inline-block h-3.5 w-3.5 rounded-full border border-line"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                ) : options.length === 0 ? (
                  <p className="text-[11px] text-fg-3 [word-break:keep-all]">
                    저장된 {slot.label} 역자산이 없어요.
                  </p>
                ) : null}
              </div>
            );
          })}
        </aside>

        {/* 중앙 라이브 9:16 · 16:9 프레임 */}
        <div className="flex min-w-0 flex-col items-center gap-3">
          <div className="flex w-full flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              aria-pressed={aspectTarget === "reels-9x16"}
              onClick={() => setAspectTarget("reels-9x16")}
              className={cn(
                "min-h-11 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                aspectTarget === "reels-9x16"
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line bg-panel text-fg-2 hover:border-accent/60",
              )}
            >
              9:16 릴스
            </button>
            <button
              type="button"
              aria-pressed={aspectTarget === "youtube-16x9"}
              onClick={() => setAspectTarget("youtube-16x9")}
              className={cn(
                "min-h-11 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                aspectTarget === "youtube-16x9"
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line bg-panel text-fg-2 hover:border-accent/60",
              )}
            >
              16:9 유튜브
            </button>
            <button
              type="button"
              aria-pressed={showSafeZone}
              onClick={() => setShowSafeZone((prev) => !prev)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg [word-break:keep-all] hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {showSafeZone ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
              <span>세이프존 표시</span>
            </button>
          </div>

          <div
            data-testid="parallax-live-stage"
            data-aspect={aspectTarget}
            data-preset={presetId}
            className={cn(
              "relative w-full overflow-hidden rounded-xl border border-line bg-raised",
              isVertical ? "max-w-[260px] aspect-[9/16]" : "max-w-[520px] aspect-[16/9]",
            )}
          >
            {evaluated.planes.map((plane) => {
              const asset = mappedAssets.resolvedByPlane[plane.planeId];
              const assetImageSrc = asset?.imageDataUrl ?? asset?.imageUrl;
              const depthProfile = PARALLAX_DEPTH_PLANE_PROFILES[plane.planeId];
              const tint =
                asset?.palette[0] ??
                (plane.planeId === "bg-sky"
                  ? "var(--color-raised)"
                  : plane.planeId === "mid-env"
                  ? "var(--color-panel)"
                  : plane.planeId === "character"
                  ? "var(--color-accent-soft)"
                  : "transparent");
              return (
                <div
                  key={plane.planeId}
                  data-plane={plane.planeId}
                  data-z-depth={plane.zDepth}
                  className="pointer-events-none absolute inset-0 flex items-center justify-center will-change-transform"
                  style={{
                    zIndex: plane.zIndex,
                    transform: plane.cssTransform,
                    opacity: plane.opacity,
                    filter: plane.blurPx > 0 ? `blur(${plane.blurPx}px)` : undefined,
                  }}
                >
                  {assetImageSrc && asset ? (
                    <img
                      src={assetImageSrc}
                      alt={asset.name}
                      className="h-full w-full object-contain"
                      draggable={false}
                    />
                  ) : plane.planeId !== "speech-balloon" ? (
                    <div
                      className="flex h-[82%] w-[82%] items-end justify-start rounded-lg border border-line/70 p-2 text-[11px] font-medium text-fg-2"
                      style={{ backgroundColor: tint }}
                    >
                      <span className="truncate bg-canvas/85 px-1.5 py-0.5 rounded">
                        {asset?.name ?? plane.titleKo} ({depthProfile.zDepth})
                      </span>
                    </div>
                  ) : null}
                </div>
              );
            })}

            {showSafeZone ? (
              <div aria-hidden="true" data-testid="parallax-safezone-overlay" className="pointer-events-none absolute inset-0 z-20">
                <div
                  className="absolute border border-dashed border-accent"
                  style={{
                    left: `${(profile.coreSafeRect.x / profile.widthPx) * 100}%`,
                    top: `${(profile.coreSafeRect.y / profile.heightPx) * 100}%`,
                    width: `${(profile.coreSafeRect.width / profile.widthPx) * 100}%`,
                    height: `${(profile.coreSafeRect.height / profile.heightPx) * 100}%`,
                  }}
                />
                {profile.hazards.map((hazard) => (
                  <div
                    key={hazard.id}
                    className={cn(
                      "absolute border",
                      hazard.severity === "critical"
                        ? "border-bad/80 bg-bad/15"
                        : "border-warn/80 bg-warn/15",
                    )}
                    style={{
                      left: `${(hazard.rect.x / profile.widthPx) * 100}%`,
                      top: `${(hazard.rect.y / profile.heightPx) * 100}%`,
                      width: `${(hazard.rect.width / profile.widthPx) * 100}%`,
                      height: `${(hazard.rect.height / profile.heightPx) * 100}%`,
                    }}
                  />
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex w-full max-w-[520px] items-center gap-2">
            <button
              type="button"
              onClick={() => setPlaying((prev) => !prev)}
              disabled={reducedMotion}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
              <span>{playing ? "일시 정지" : "재생"}</span>
            </button>
            <input
              type="range"
              aria-label="프레임 탐색"
              min={0}
              max={Math.max(0, totalFrames - 1)}
              value={frameIndex}
              onChange={(event) => setFrameIndex(Number(event.target.value))}
              className="min-h-11 flex-1 accent-[var(--color-accent)]"
            />
            <span className="min-w-16 text-right text-xs tabular-nums text-fg-2">
              {frameIndex + 1} / {totalFrames}
            </span>
          </div>

          <p className="text-center text-xs text-fg-2 [word-break:keep-all]" role="status">
            {evaluated.safeZone.summaryKo}
          </p>
        </div>

        {/* 우측 카메라 프리셋 칩 5종 */}
        <aside aria-label="카메라 프리셋" className="min-w-0 space-y-2">
          <h3 className="text-xs font-bold text-fg">카메라 프리셋</h3>
          <div className="flex flex-col gap-2">
            {MOVINGTOON_CAMERA_PRESETS.map((id) => {
              const spec = CAMERA_PRESET_CATALOG[id];
              const active = presetId === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPresetId(id)}
                  className={cn(
                    "min-h-11 w-full rounded-xl border px-3 py-2 text-left transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    active
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-line bg-panel text-fg hover:border-accent/60",
                  )}
                >
                  <span className="block text-xs font-semibold [word-break:keep-all]">{spec.labelKo}</span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-fg-2 [word-break:keep-all]">
                    {spec.summaryKo}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      </div>
    </section>
  );
}

export default MotionBookParallaxBridge;
