import { Box, Film, Layers, Moon, MoveHorizontal, Pause, PenTool, Play, Sun, Sunrise } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { useTactileRipple } from "@/shared/hooks/use-tactile-ripple";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import {
  projectSceneWireframe,
  SCENE_PRESETS,
  SCENE_VIEWBOX_HEIGHT,
  SCENE_VIEWBOX_WIDTH,
  type ScenePresetId,
} from "./home-identity-proof/home-identity-proof-data";
import { ATELIER_EDITORIAL_IMAGES } from "./reference-home-content";
import "./home-atelier-stage.css";
import "./home-interactive-canvas.css";

export type AtelierStageMode = "artwork" | "framing" | "worlds" | "reel";
type AtelierStageLighting = "daylight" | "sunset" | "night";

const ATELIER_REEL_CLIPS = [
  {
    id: "dawn",
    src: "/brand/brand-clips/brand-1-dawn-studio.mp4",
    poster: ATELIER_EDITORIAL_IMAGES.heroSunlitAtelier,
    ko: "새벽 아틀리에",
    en: "Dawn atelier",
  },
  {
    id: "ink",
    src: "/brand/brand-clips/brand-2-pen-particles.mp4",
    poster: ATELIER_EDITORIAL_IMAGES.pipelineThreeStage,
    ko: "펜선과 잉크 결",
    en: "Ink & nib motion",
  },
] as const;

const STAGE_LIGHTING_CUES = [
  { id: "daylight" as const, icon: Sun, ko: "햇살", en: "Daylight" },
  { id: "sunset" as const, icon: Sunrise, ko: "노을", en: "Sunset" },
  { id: "night" as const, icon: Moon, ko: "밤빛", en: "Night" },
] as const;

export interface HomeAtelierKeyVisualStageProps {
  readonly running: boolean;
  readonly motionAllowed: boolean;
  readonly paused: boolean;
  readonly onToggleMotion: () => void;
}

const STAGE_MODES = [
  { id: "artwork" as const, icon: PenTool, ko: "원고 작화", en: "Artwork", badgeKo: "선화 ↔ 풀컬러", badgeEn: "Ink ↔ Color" },
  { id: "framing" as const, icon: Box, ko: "3D 구도", en: "3D framing", badgeKo: "3D → 선화 투영", badgeEn: "3D → Lineart" },
  { id: "worlds" as const, icon: Layers, ko: "작품·협업", en: "Worlds & team", badgeKo: "연재·실시간 협업", badgeEn: "Worlds & live co-op" },
  { id: "reel" as const, icon: Film, ko: "모션 릴", en: "Motion reel", badgeKo: "라이브 영상 프리뷰", badgeEn: "Live studio reel" },
] as const;

/**
 * 홈 히어로 우측 4계층 Living Webtoon Atelier 키비주얼 무대.
 * - 원고 작화(선화↔채색 Split-Wipe), 3D 구도(SVG 투시 오버레이), 작품·협업(시차 깊이 카드), 모션 릴 지원.
 * - figure 내부 semantic role="img" 1개 계약을 유지하면서 하단 플로팅 도크에 툴 메달리온과 조명 큐를 제공한다.
 */
export function HomeAtelierKeyVisualStage({
  running,
  motionAllowed,
  paused,
  onToggleMotion,
}: HomeAtelierKeyVisualStageProps) {
  const bi = useBilingualLocalizer("domains.marketing.ReferenceCreatorDashboard");
  const [mode, setMode] = useState<AtelierStageMode>("artwork");
  const [lightingCue, setLightingCue] = useState<AtelierStageLighting>("daylight");
  const [wipePct, setWipePct] = useState<number>(46);
  const [sceneId, setSceneId] = useState<ScenePresetId>("classroom");
  const [reelClipId, setReelClipId] = useState<(typeof ATELIER_REEL_CLIPS)[number]["id"]>("dawn");
  const [reelReady, setReelReady] = useState(false);
  const reelVideoRef = useRef<HTMLVideoElement | null>(null);
  const activeReel = ATELIER_REEL_CLIPS.find((clip) => clip.id === reelClipId) ?? ATELIER_REEL_CLIPS[0];

  useEffect(() => {
    const video = reelVideoRef.current;
    if (!video || mode !== "reel") {
      setReelReady(false);
      return;
    }
    setReelReady(video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
    if (typeof video.load === "function") video.load();
    if (running) {
      const playPromise = video.play?.();
      if (playPromise && typeof playPromise.catch === "function") {
        void playPromise.catch(() => undefined);
      }
    } else {
      video.pause?.();
    }
  }, [mode, reelClipId, running]);

  const tilt = usePointerTilt<HTMLDivElement>({ maxTilt: 4.2, disabled: !running });
  const { triggerRipple } = useTactileRipple();

  const activeModeSpec = STAGE_MODES.find((item) => item.id === mode) ?? STAGE_MODES[0];
  const activeScene = SCENE_PRESETS.find((preset) => preset.id === sceneId) ?? SCENE_PRESETS[0];
  const projectedWireframe = useMemo(
    () => projectSceneWireframe(activeScene.id, activeScene.defaultYaw, activeScene.defaultPitch),
    [activeScene.id, activeScene.defaultYaw, activeScene.defaultPitch],
  );

  const selectMode = (nextMode: AtelierStageMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
  };

  return (
    <div className="atelier-stage-shell" data-stage-lighting={lightingCue}>
      <figure
        className="rd-clarity-art atelier-stage-figure"
        data-atelier-stage-mode={mode}
        aria-label={bi(
          "선화에서 완성작으로 이어지는 브랜드 예시 원고",
          "Brand artwork: from line art to a finished scene",
        )}
      >
        <div className="atelier-stage-bar">
          <span className="atelier-stage-index">
            <span className="atelier-stage-index-dot" aria-hidden="true" />
            <span>01 · LIVING ATELIER</span>
            <span className="atelier-stage-mode-badge">{bi(activeModeSpec.badgeKo, activeModeSpec.badgeEn)}</span>
          </span>
          {motionAllowed && (
            <button
              type="button"
              className="atelier-stage-motion-btn fx-press fx-ripple min-h-11"
              aria-pressed={paused}
              onPointerDown={triggerRipple}
              onClick={onToggleMotion}
            >
              {!paused ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              {!paused ? bi("움직임 멈추기", "Pause motion") : bi("움직임 재생", "Play motion")}
            </button>
          )}
        </div>

        <div
          ref={tilt.ref}
          {...tilt.handlers}
          className="atelier-stage-canvas atelier-tilt-surface"
          style={{ "--wipe-pct": `${wipePct}%` } as CSSProperties}
        >
          <div className="atelier-stage-grid" aria-hidden="true" />

          <div className="atelier-stage-visual">
            {mode === "artwork" && (
              <>
                <img
                  src={ATELIER_EDITORIAL_IMAGES.heroSunlitAtelier}
                  alt={bi(
                    "선화에 색을 더하며 완성하는 웹툰 원고 예시",
                    "Example webtoon manuscript progressing from line art to color",
                  )}
                  width={1280}
                  height={715}
                  sizes="(max-width: 767px) 92vw, 50vw"
                  decoding="async"
                  fetchPriority="high"
                  className="atelier-stage-img atelier-stage-img--hero"
                />
                <div className="atelier-stage-wipe-layer" aria-hidden="true">
                  <img
                    src={ATELIER_EDITORIAL_IMAGES.heroSunlitAtelier}
                    alt=""
                    width={1280}
                    height={715}
                    decoding="async"
                    className="atelier-stage-img atelier-stage-img--hero atelier-stage-wipe-img"
                  />
                  <span className="atelier-stage-wipe-screen" />
                </div>
                <div className="atelier-stage-wipe-divider" aria-hidden="true">
                  <span className="atelier-stage-wipe-knob">
                    <MoveHorizontal size={14} aria-hidden="true" />
                  </span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={88}
                  step={1}
                  value={wipePct}
                  aria-label={bi("선화와 채색 비교 커튼 위치", "Line art to full color wipe position")}
                  className="atelier-stage-wipe-range"
                  onChange={(event) => setWipePct(Number(event.target.value))}
                />
                <div className="atelier-stage-wipe-tags" aria-hidden="true">
                  <span className="atelier-stage-pill">{bi("선화 러프", "Ink lineart")}</span>
                  <span className="atelier-stage-pill">{bi("완성 채색", "Finished color")}</span>
                </div>
              </>
            )}

            {mode === "framing" && (
              <>
                <img
                  src={ATELIER_EDITORIAL_IMAGES.pipelineThreeStage}
                  alt={bi(
                    "3D 구도에서 G펜 선화와 채색으로 이어지는 웹툰 제작 예시",
                    "Webtoon production stages from 3D wireframe to ink and color",
                  )}
                  width={960}
                  height={536}
                  sizes="(max-width: 767px) 92vw, 50vw"
                  decoding="async"
                  className="atelier-stage-img atelier-stage-img--pipeline"
                />
                <div className="atelier-stage-wireframe-layer" aria-hidden="true">
                  <svg
                    className="atelier-stage-wireframe-svg"
                    viewBox={`0 0 ${SCENE_VIEWBOX_WIDTH} ${SCENE_VIEWBOX_HEIGHT}`}
                  >
                    <line
                      className="atelier-stage-wf-horizon"
                      x1={0}
                      y1={projectedWireframe.horizonY}
                      x2={SCENE_VIEWBOX_WIDTH}
                      y2={projectedWireframe.horizonY}
                    />
                    <circle
                      className="atelier-stage-wf-vp"
                      cx={projectedWireframe.vanishingX}
                      cy={projectedWireframe.horizonY}
                      r={3.4}
                    />
                    {projectedWireframe.segments.map((line) => (
                      <line
                        key={line.id}
                        x1={line.x1}
                        y1={line.y1}
                        x2={line.x2}
                        y2={line.y2}
                        className={line.kind === "structure" ? "atelier-stage-wf-main" : "atelier-stage-wf-sub"}
                      />
                    ))}
                  </svg>
                </div>
                <div
                  className="atelier-stage-scene-pills"
                  role="group"
                  aria-label={bi("3D 투시 구도 선택", "Select 3D perspective preset")}
                >
                  {SCENE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="atelier-stage-scene-pill fx-press min-h-11"
                      aria-pressed={sceneId === preset.id}
                      onClick={() => setSceneId(preset.id)}
                    >
                      {bi(preset.label.ko, preset.label.en)}
                    </button>
                  ))}
                </div>
              </>
            )}

            {mode === "worlds" && (
              <>
                <img
                  src={ATELIER_EDITORIAL_IMAGES.storyWorldGallery}
                  alt={bi(
                    "세 가지 장르의 한국 웹툰 작품 세계관 예시",
                    "Three Korean webtoon story worlds showcase",
                  )}
                  width={960}
                  height={536}
                  sizes="(max-width: 767px) 92vw, 50vw"
                  decoding="async"
                  className="atelier-stage-img atelier-stage-img--worlds"
                />
                <div className="atelier-stage-collab-float" aria-hidden="true">
                  <img
                    src={ATELIER_EDITORIAL_IMAGES.studioLiveCollabDesk}
                    alt=""
                    width={960}
                    height={536}
                    decoding="async"
                  />
                  <span>{bi("실시간 레이어 · PD 피드백", "Live layers & editor review")}</span>
                </div>
              </>
            )}

            {mode === "reel" && (
              <>
                <img
                  src={activeReel.poster}
                  alt=""
                  aria-hidden="true"
                  width={960}
                  height={536}
                  decoding="async"
                  className="atelier-stage-img atelier-stage-img--reel-poster"
                />
                <video
                  ref={reelVideoRef}
                  src={activeReel.src}
                  poster={activeReel.poster}
                  data-reel-clip={activeReel.id}
                  data-ready={reelReady ? "true" : "false"}
                  muted
                  loop
                  playsInline
                  preload="auto"
                  autoPlay={running}
                  onCanPlay={() => setReelReady(true)}
                  aria-label={bi(
                    `툰스튜디오 아틀리에 모션 프리뷰 영상 — ${activeReel.ko}`,
                    `ToonStudio atelier motion preview clip — ${activeReel.en}`,
                  )}
                  className="atelier-stage-img atelier-stage-img--reel"
                />
                <div className="atelier-stage-reel-status" aria-hidden="true">
                  <span className="atelier-stage-pill">{bi(activeReel.ko, activeReel.en)}</span>
                </div>
                <div
                  className="atelier-stage-scene-pills"
                  role="group"
                  aria-label={bi("아틀리에 모션 클립 선택", "Select atelier motion clip")}
                >
                  {ATELIER_REEL_CLIPS.map((clip) => (
                    <button
                      key={clip.id}
                      type="button"
                      className="atelier-stage-scene-pill fx-press min-h-11"
                      aria-pressed={reelClipId === clip.id}
                      onClick={() => {
                        setReelClipId(clip.id);
                        if (paused && motionAllowed) onToggleMotion();
                      }}
                    >
                      {bi(clip.ko, clip.en)}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <span className="atelier-stage-rim-sheen" aria-hidden="true" />
          <span className="atelier-tilt-sheen" aria-hidden="true" />
        </div>

        <div
          className="atelier-stage-modes"
          role="group"
          aria-label={bi("작업실 미리보기 전환", "Switch studio preview lens")}
        >
          {STAGE_MODES.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className="atelier-stage-mode-btn fx-press fx-ripple min-h-11"
                aria-pressed={mode === item.id}
                onPointerDown={triggerRipple}
                onClick={() => selectMode(item.id)}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{bi(item.ko, item.en)}</span>
              </button>
            );
          })}
        </div>

        <figcaption className="atelier-stage-caption sr-only">
          {bi("ToonStudio 브랜드 아트", "ToonStudio brand artwork")}
        </figcaption>
      </figure>

      <div className="atelier-stage-controls-dock">
        <div
          className="atelier-lighting-pills"
          role="group"
          aria-label={bi("무대 조명 분위기 선택", "Select stage lighting mood")}
        >
          {STAGE_LIGHTING_CUES.map((cue) => {
            const CueIcon = cue.icon;
            return (
              <button
                key={cue.id}
                type="button"
                className="atelier-lighting-pill fx-press min-h-11"
                aria-pressed={lightingCue === cue.id}
                onPointerDown={triggerRipple}
                onClick={() => setLightingCue(cue.id)}
              >
                <CueIcon size={13} aria-hidden="true" />
                <span>{bi(cue.ko, cue.en)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
