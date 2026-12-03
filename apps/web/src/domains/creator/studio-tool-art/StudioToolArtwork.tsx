import {
  AudioLines, Blend, Box, Boxes, BriefcaseBusiness, Brush, Circle, CircleDashed, Clapperboard,
  Contrast, Crop, Droplet, Eraser, Focus, FolderOpen, Frame, Grid2x2, Hand, Image, Images, Lasso, LassoSelect,
  History, House, Layers, Link2, MessageCircle, MousePointer2, PaintBucket, Palette,
  MapPin, PenTool, PersonStanding, Pipette, RectangleHorizontal, RotateCw, Save, Scaling, Search, Shapes,
  Spline, SquareDashed, Type, Upload, UserRound, Users, Waves,
} from "lucide-react";

import { useEffect, useState } from "react";
import instruments from "./atelier-tools.webp";
import commands from "./atelier-commands.webp";
import edits from "./atelier-edit.webp";
import media from "./atelier-media.webp";
import workbench from "./atelier-workbench.webp";
import "./StudioToolArtwork.css";

const READY_ATLASES = new Set<string>();
const FAILED_ATLASES = new Set<string>();
const INFLIGHT_ATLASES = new Set<string>();
const ATLAS_LISTENERS = new Map<string, Set<() => void>>();

function notifyAtlasListeners(atlas: string): void {
  const listeners = ATLAS_LISTENERS.get(atlas);
  if (!listeners) return;
  for (const listener of listeners) listener();
}

function warmStudioArtworkAtlas(atlas: string): void {
  if (
    typeof window === "undefined"
    || typeof window.Image !== "function"
    || READY_ATLASES.has(atlas)
    || FAILED_ATLASES.has(atlas)
    || INFLIGHT_ATLASES.has(atlas)
  ) {
    return;
  }
  INFLIGHT_ATLASES.add(atlas);
  let preloader: HTMLImageElement;
  try {
    preloader = new window.Image();
  } catch {
    INFLIGHT_ATLASES.delete(atlas);
    return;
  }
  preloader.decoding = "sync";
  const markReady = () => {
    INFLIGHT_ATLASES.delete(atlas);
    READY_ATLASES.add(atlas);
    notifyAtlasListeners(atlas);
  };
  const markError = () => {
    INFLIGHT_ATLASES.delete(atlas);
    FAILED_ATLASES.add(atlas);
    notifyAtlasListeners(atlas);
  };
  preloader.onload = () => {
    if (typeof preloader.decode === "function") {
      void preloader.decode().then(markReady, markReady);
    } else {
      markReady();
    }
  };
  preloader.onerror = markError;
  preloader.src = atlas;
  if (preloader.complete && preloader.naturalWidth > 0) {
    markReady();
  }
}

for (const atlasUrl of [instruments, commands, edits, media, workbench]) {
  warmStudioArtworkAtlas(atlasUrl);
}

const tools = {
  pen: [instruments, 0, 0, PenTool], eraser: [instruments, 1, 0, Eraser], brush: [instruments, 2, 0, Brush], color: [instruments, 3, 0, Palette],
  layers: [instruments, 0, 1, Layers], select: [instruments, 1, 1, MousePointer2], fill: [instruments, 2, 1, PaintBucket], frame: [instruments, 3, 1, Frame],
  bubble: [instruments, 0, 2, MessageCircle], bg3d: [instruments, 1, 2, Box], character: [instruments, 2, 2, UserRound], mannequin: [instruments, 3, 2, PersonStanding],
  save: [commands, 0, 0, Save], search: [commands, 1, 0, Search], history: [commands, 2, 0, History], export: [commands, 3, 0, Upload],
  share: [commands, 0, 1, Link2], team: [commands, 1, 1, Users], projects: [commands, 2, 1, FolderOpen], tools: [commands, 3, 1, BriefcaseBusiness],
  animation: [commands, 0, 2, Clapperboard], space: [commands, 1, 2, House], model: [commands, 2, 2, Boxes], sound: [commands, 3, 2, AudioLines],
  transform: [edits, 0, 0, Scaling], hand: [edits, 1, 0, Hand], pixel: [edits, 2, 0, Grid2x2], blend: [edits, 3, 0, Blend],
  wetMix: [edits, 0, 1, Droplet], lightDark: [edits, 1, 1, Contrast], liquify: [edits, 2, 1, Waves], lassoFill: [edits, 3, 1, LassoSelect],
  dropper: [edits, 0, 2, Pipette], selectRect: [edits, 1, 2, SquareDashed], selectCircle: [edits, 2, 2, CircleDashed], lasso: [edits, 3, 2, Lasso],
  crop: [media, 0, 0, Crop], shapes: [media, 1, 0, Shapes], rect: [media, 2, 0, RectangleHorizontal], oval: [media, 3, 0, Circle],
  text: [media, 0, 1, Type], image: [media, 1, 1, Image], pin: [media, 2, 1, MapPin], guides: [media, 3, 1, Spline],
  pose: [media, 0, 2, PersonStanding], references: [media, 1, 2, Images], fit: [media, 2, 2, Focus], rotate: [media, 3, 2, RotateCw],
  drawingDesk: [workbench, 0, 0, PenTool], storyboard: [workbench, 1, 0, Frame], performer: [workbench, 2, 0, UserRound],
  environment: [workbench, 0, 1, House], stageProp: [workbench, 1, 1, Box], manuscript: [workbench, 2, 1, Upload],
} as const;

export type StudioArtworkTool = keyof typeof tools;
export type StudioToolArtworkVariant = "glyph" | "art";

/**
 * 버튼 이름은 호출자가 제공한다.
 * 기본값("art")은 컬러 아틀리에 일러스트 스프라이트를 선명하게 표시하고,
 * 고대비·강제 색상·명시적 `variant="glyph"` 또는 `:root[data-studio-icon-style="glyph"]`에서는
 * 카테고리 OKLCH 색상을 입힌 단일 획선 아이콘으로 자동 전환한다.
 */
export function StudioToolArtwork({
  tool,
  className = "",
  variant = "art",
}: {
  readonly tool: StudioArtworkTool;
  readonly className?: string;
  readonly variant?: StudioToolArtworkVariant;
}) {
  const [atlas, column, row, Fallback] = tools[tool];
  const [, setAtlasTick] = useState(0);
  const ready = READY_ATLASES.has(atlas);
  const failed = FAILED_ATLASES.has(atlas);

  useEffect(() => {
    if (READY_ATLASES.has(atlas) || FAILED_ATLASES.has(atlas)) return;
    let listeners = ATLAS_LISTENERS.get(atlas);
    if (!listeners) {
      listeners = new Set();
      ATLAS_LISTENERS.set(atlas, listeners);
    }
    const listener = () => setAtlasTick((n) => n + 1);
    listeners.add(listener);
    warmStudioArtworkAtlas(atlas);
    return () => {
      listeners.delete(listener);
    };
  }, [atlas]);

  return (
    <span
      className={`studio-tool-art ${className}`.trim()}
      data-studio-tool-art={tool}
      data-studio-tool-art-variant={variant}
      data-art-failed={failed ? "true" : undefined}
      aria-hidden="true"
    >
      <img
        key={atlas}
        ref={(img) => {
          if (img && img.complete && img.naturalWidth > 0) {
            READY_ATLASES.add(atlas);
            img.dataset.ready = "true";
          }
        }}
        src={atlas}
        data-ready={ready ? "true" : undefined}
        alt=""
        draggable={false}
        decoding="sync"
        style={{
          left: `-${column * 100}%`,
          top: `-${row * 100}%`,
          ...(atlas === workbench && { width: "300%", height: "200%" }),
        }}
        onLoad={(event) => {
          READY_ATLASES.add(atlas);
          FAILED_ATLASES.delete(atlas);
          event.currentTarget.dataset.ready = "true";
          setAtlasTick((n) => n + 1);
        }}
        onError={(event) => {
          FAILED_ATLASES.add(atlas);
          delete event.currentTarget.dataset.ready;
          setAtlasTick((n) => n + 1);
        }}
      />
      <Fallback strokeWidth={1.75} aria-hidden="true" focusable="false" />
    </span>
  );
}
