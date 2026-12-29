import { extractCanvasCutCrowdContext } from "../auto-bg-crowd/canvas-cut-crowd-context";
import type { El } from "../studio-element-model";
import { generateLocalCutLayeredColoring } from "./cut-layered-coloring-engine";
import { extractLocalCutLineart } from "./cut-lineart-extractor";
import { planCutProductionKonvaCommit } from "./cut-production-psd-and-canvas-plan";
import {
  clamp01,
  createCutRgbaBuffer,
  CUT_PSD_FOLDERS,
  type CutCharacterPalette,
  type CutLightingMood,
  type CutPosePreset,
  type CutProductionLayer,
} from "./cut-production-types";
import { generateLocalCutSketchDraft } from "./cut-sketch-draft-engine";

export type CutForegroundFxStyle =
  | "none"
  | "action-speedlines"
  | "romance-bokeh-petals"
  | "tension-vignette-ink"
  | "calm-sunbeam";

export const CUT_FOREGROUND_FX_STYLES: readonly CutForegroundFxStyle[] = Object.freeze([
  "none",
  "action-speedlines",
  "romance-bokeh-petals",
  "tension-vignette-ink",
  "calm-sunbeam",
]);

export const CUT_FOREGROUND_FX_LABELS: Readonly<Record<CutForegroundFxStyle, string>> = Object.freeze({
  none: "전경 효과 없음",
  "action-speedlines": "집중선·스피드선",
  "romance-bokeh-petals": "빛망울·꽃잎",
  "tension-vignette-ink": "긴장 먹선 비네트",
  "calm-sunbeam": "햇살 사선광",
});

export interface InferredCutMood {
  readonly mood: CutLightingMood;
  readonly fxStyle: CutForegroundFxStyle;
  readonly matchedCueKo: string;
}

const ACTION_PATTERN = /(달려|피해|막아|멈춰|공격|쾅|퍽|빠악|번쩍|충격|도약|!\s*!|죽어|가자)/u;
const ROMANCE_PATTERN = /(좋아|설레|두근|사랑|보고\s*싶|웃|따뜻|꽃|약속|고마워|심장)/u;
const TENSION_PATTERN = /(비밀|거짓|위험|무서|어둠|밤|그림자|죽음|배신|조용|설마|누구|…|\.{3})/u;
const SUNSET_PATTERN = /(노을|저녁|해질녘|석양|황혼|작별|헤어)/u;

function elementInsideFrame(
  el: Extract<El, { type: "bubble" | "text" }>,
  frame: Extract<El, { type: "frame" }>,
): boolean {
  const cx = el.x + (el.width ?? (el.type === "text" ? 120 : 0)) * 0.5;
  const cy = el.y + (el.type === "text" ? (el.fontSize ?? 24) * 0.6 : el.height * 0.5);
  return cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height;
}

/** 활성 컷 내부 말풍선·대사 키워드를 분석해 조명 무드와 전경 연출 스타일을 추론한다. */
export function inferCutMoodFromDialogue(
  elements: readonly El[],
  frameId: string | null,
): InferredCutMood {
  const frame = frameId
    ? elements.find((el): el is Extract<El, { type: "frame" }> => el.type === "frame" && el.id === frameId)
    : undefined;
  const textBits: string[] = [];
  let hasShoutBubble = false;
  for (const el of elements) {
    if (el.hidden) continue;
    if (el.type !== "bubble" && el.type !== "text") continue;
    if (frame && !elementInsideFrame(el, frame)) continue;
    if (el.type === "bubble" && (el.variant === "shout" || el.variant === "explosive" || el.variant === "angry")) {
      hasShoutBubble = true;
    }
    textBits.push(el.text);
  }
  const combined = textBits.join(" ").trim();
  if (hasShoutBubble || ACTION_PATTERN.test(combined)) {
    return { mood: "dramatic-rim", fxStyle: "action-speedlines", matchedCueKo: "액션·강조 대사 감지" };
  }
  if (ROMANCE_PATTERN.test(combined)) {
    return { mood: "soft-romance", fxStyle: "romance-bokeh-petals", matchedCueKo: "감정·설렘 대사 감지" };
  }
  if (TENSION_PATTERN.test(combined)) {
    return { mood: "cool-night", fxStyle: "tension-vignette-ink", matchedCueKo: "긴장·야간 대사 감지" };
  }
  if (SUNSET_PATTERN.test(combined)) {
    return { mood: "warm-sunset", fxStyle: "calm-sunbeam", matchedCueKo: "노을·회상 대사 감지" };
  }
  return { mood: "neutral-day", fxStyle: "none", matchedCueKo: "기본 주간 연출 유지" };
}

function seededRandom(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function blendPx(
  buf: ReturnType<typeof createCutRgbaBuffer>,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return;
  const srcA = clamp01(a);
  if (srcA <= 0) return;
  const i = (y * buf.width + x) * 4;
  const dstA = buf.data[i + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf.data[i] = Math.round((r * srcA + buf.data[i]! * dstA * (1 - srcA)) / outA);
  buf.data[i + 1] = Math.round((g * srcA + buf.data[i + 1]! * dstA * (1 - srcA)) / outA);
  buf.data[i + 2] = Math.round((b * srcA + buf.data[i + 2]! * dstA * (1 - srcA)) / outA);
  buf.data[i + 3] = Math.round(outA * 255);
}

/** 5폴더 PSD `01 전경 연출` 폴더에 들어갈 결정적 로컬 RGBA 연출 레이어를 만든다. */
export function generateLocalForegroundFxLayer(
  width: number,
  height: number,
  style: CutForegroundFxStyle,
  seed = 42,
): CutProductionLayer {
  const buf = createCutRgbaBuffer(width, height);
  const rng = seededRandom(seed);
  const cx = width * 0.5;
  const cy = height * 0.48;
  const maxR = Math.hypot(cx, cy);

  if (style === "action-speedlines") {
    const rays = Math.max(24, Math.min(72, Math.round((width + height) / 14)));
    for (let k = 0; k < rays; k += 1) {
      const angle = (k / rays) * Math.PI * 2 + (rng() - 0.5) * 0.08;
      const innerR = maxR * (0.34 + rng() * 0.24);
      const thick = 0.8 + rng() * 1.4;
      const steps = Math.ceil(maxR - innerR);
      for (let s = 0; s <= steps; s += 1) {
        const dist = innerR + s;
        const px = Math.round(cx + Math.cos(angle) * dist);
        const py = Math.round(cy + Math.sin(angle) * dist);
        const t = s / Math.max(1, steps);
        const alpha = clamp01(t * 0.72);
        blendPx(buf, px, py, 30, 28, 36, alpha);
        if (thick > 1.3 && t > 0.5) {
          blendPx(buf, px + 1, py, 30, 28, 36, alpha * 0.65);
        }
      }
    }
  } else if (style === "romance-bokeh-petals") {
    const count = Math.max(8, Math.min(28, Math.round((width * height) / 1400)));
    for (let k = 0; k < count; k += 1) {
      const ox = Math.round(rng() * width);
      const oy = Math.round(rng() * height);
      const radius = Math.max(3, Math.round(Math.min(width, height) * (0.02 + rng() * 0.055)));
      const warmPetal = k % 3 === 0;
      const r = warmPetal ? 255 : 255;
      const g = warmPetal ? 196 : 240;
      const b = warmPetal ? 214 : 228;
      const rSq = radius * radius;
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const dSq = dx * dx + dy * dy;
          if (dSq > rSq) continue;
          const falloff = 1 - Math.sqrt(dSq) / radius;
          blendPx(buf, ox + dx, oy + dy, r, g, b, falloff * (warmPetal ? 0.55 : 0.36));
        }
      }
    }
  } else if (style === "tension-vignette-ink") {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const nd = Math.hypot((x - cx) / Math.max(1, cx), (y - cy) / Math.max(1, cy));
        if (nd < 0.72) continue;
        const alpha = clamp01((nd - 0.72) / 0.72) * 0.68;
        blendPx(buf, x, y, 22, 24, 38, alpha);
      }
    }
  } else if (style === "calm-sunbeam") {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const diag = (x / Math.max(1, width)) * 0.7 + (y / Math.max(1, height)) * 0.3;
        const band = Math.sin(diag * Math.PI * 5 + 0.4);
        if (band <= 0.45) continue;
        const fade = clamp01(1 - y / Math.max(1, height));
        blendPx(buf, x, y, 255, 242, 206, (band - 0.45) * 0.42 * fade);
      }
    }
  }

  return {
    id: `cut-fx-${style}`,
    name: CUT_FOREGROUND_FX_LABELS[style],
    role: "foreground-fx",
    folder: CUT_PSD_FOLDERS.foregroundFx,
    rgba: buf,
    blendMode: style === "action-speedlines" || style === "tension-vignette-ink" ? "multiply" : "screen",
    opacity: style === "none" ? 0 : 0.85,
    clipBelow: false,
    visible: style !== "none",
    source: { isServerAi: false },
  };
}

export interface EpisodeBatchCutOptions {
  readonly canvasW: number;
  readonly canvasH: number;
  readonly pose: CutPosePreset;
  readonly mood: CutLightingMood;
  readonly palette?: Partial<CutCharacterPalette>;
  readonly lineWidth?: number;
  readonly autoMoodFromDialogue?: boolean;
  readonly includeForegroundFx?: boolean;
  readonly renderScale?: number;
}

export interface EpisodeBatchCutSummary {
  readonly frameId: string;
  readonly mood: CutLightingMood;
  readonly fxStyle: CutForegroundFxStyle;
  readonly insertedLayerCount: number;
}

export interface EpisodeBatchCutPlan {
  readonly elements: El[];
  readonly totalFrames: number;
  readonly totalInsertedLayers: number;
  readonly aiProvenanceCount: number;
  readonly perCut: readonly EpisodeBatchCutSummary[];
}

/** 로컬 블루라인 크로키를 `extractLocalCutLineart` 입력용 다크 잉크 실루엣으로 전환한다. */
export function convertBlueSketchToInkSource(
  sketch: ReturnType<typeof createCutRgbaBuffer>,
): ReturnType<typeof createCutRgbaBuffer> {
  const out = createCutRgbaBuffer(sketch.width, sketch.height);
  for (let i = 0; i < sketch.data.length; i += 4) {
    const a = sketch.data[i + 3] ?? 0;
    if (a <= 12) continue;
    out.data[i] = 30;
    out.data[i + 1] = 28;
    out.data[i + 2] = 36;
    out.data[i + 3] = a;
  }
  return out;
}

/** 현재 페이지의 모든 보이는 `FrameEl`에 5단계 로컬 작화를 원자적으로 배치한다. */
export function buildEpisodeBatchCutPlan(
  elements: readonly El[],
  options: EpisodeBatchCutOptions,
): EpisodeBatchCutPlan {
  const frames = elements.filter(
    (el): el is Extract<El, { type: "frame" }> => el.type === "frame" && !el.hidden,
  );
  let nextElements: El[] = [...elements];
  let totalInsertedLayers = 0;
  let aiProvenanceCount = 0;
  const perCut: EpisodeBatchCutSummary[] = [];
  const scale = clamp01(options.renderScale ?? 0.25) || 0.25;

  frames.forEach((frame, index) => {
    const context = extractCanvasCutCrowdContext({
      canvasW: options.canvasW,
      canvasH: options.canvasH,
      elements: nextElements,
      selectedId: frame.id,
    });
    const inferred = options.autoMoodFromDialogue !== false
      ? inferCutMoodFromDialogue(elements, frame.id)
      : { mood: options.mood, fxStyle: "none" as CutForegroundFxStyle, matchedCueKo: "수동 무드" };
    const workW = Math.max(48, Math.min(240, Math.round(context.width * scale)));
    const workH = Math.max(48, Math.min(240, Math.round(context.height * scale)));
    const sketch = generateLocalCutSketchDraft({
      width: workW,
      height: workH,
      pose: options.pose,
      paletteHint: options.palette,
      seed: 100 + index * 17,
    });
    const lineart = extractLocalCutLineart(convertBlueSketchToInkSource(sketch.layer.rgba), {
      lineWidth: options.lineWidth ?? 1.5,
      detail: 0.6,
    });
    const coloring = generateLocalCutLayeredColoring(lineart.layer.rgba, {
      palette: options.palette,
      mood: inferred.mood,
    });
    const layers: CutProductionLayer[] = [
      sketch.layer,
      coloring.baseColorLayer,
      coloring.celShadowLayer,
      coloring.highlightLayer,
      lineart.layer,
    ];
    if (options.includeForegroundFx !== false && inferred.fxStyle !== "none") {
      layers.push(generateLocalForegroundFxLayer(workW, workH, inferred.fxStyle, 200 + index * 13));
    }
    const committed = planCutProductionKonvaCommit({
      existingElements: nextElements,
      layers,
      canvasWidth: context.width,
      canvasHeight: context.height,
      x: context.originX,
      y: context.originY,
      idPrefix: `batch-${frame.id}`,
      frameClipId: frame.id,
      insertAfterFrameId: frame.id,
    });
    nextElements = committed.elements;
    totalInsertedLayers += committed.insertedElementIds.length;
    aiProvenanceCount += committed.aiProvenanceCount;
    perCut.push({
      frameId: frame.id,
      mood: inferred.mood,
      fxStyle: inferred.fxStyle,
      insertedLayerCount: committed.insertedElementIds.length,
    });
  });

  return {
    elements: nextElements,
    totalFrames: frames.length,
    totalInsertedLayers,
    aiProvenanceCount,
    perCut,
  };
}
