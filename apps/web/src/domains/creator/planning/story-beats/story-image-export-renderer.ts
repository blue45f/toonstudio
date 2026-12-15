import { storyImageOriginLabel } from "./story-image-origin";
import { resolveStoryImagePlacement, storyPanelViewportHeight } from "./story-image-crop";
import type { PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { isStoryRasterDataUrl } from "./story-image-model";
import {
  assertStoryExportActive,
  assertStoryRasterSize,
  resolveStoryExportWidth,
  STORY_EXPORT_LIMITS,
  storyCutRenderBytes,
  type StoryRasterLayer,
  type StoryRenderedCut,
} from "./story-export-raster";

const FONT = '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
interface TextBlock {
  readonly lines: readonly string[];
  readonly top: number;
  readonly height: number;
  readonly speech: boolean;
}

export interface StoryCutRenderOptions {
  readonly widthPx?: number;
  readonly signal?: AbortSignal;
  readonly includeLayers?: boolean;
  readonly reservedBytes?: number;
}

export type StoryCutRenderer = (
  document: PlotrDocumentState,
  cut: PlotrCutCard,
  options: StoryCutRenderOptions,
) => Promise<StoryRenderedCut>;

function canvasSurface(width: number, height: number) {
  assertStoryRasterSize(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) { canvas.width = 0; canvas.height = 0; throw new Error("브라우저가 2D 캔버스를 만들지 못했어요."); }
  return { canvas, context };
}

/** 어절을 우선 유지하고 한 줄보다 긴 어절만 글자 단위로 나눈다. */
export function wrapStoryText(context: { measureText(text: string): { readonly width: number } }, text: string, maxWidth: number): readonly string[] {
  const lines: string[] = [];
  for (const paragraph of text.replaceAll("\r\n", "\n").split("\n")) {
    let line = "";
    for (const token of paragraph.split(/(\s+)/u)) {
      if (!token) continue;
      if (context.measureText(line + token).width <= maxWidth) {
        line += token;
        continue;
      }
      if (line.trim()) lines.push(line.trimEnd());
      line = "";
      const next = token.trimStart();
      for (const character of next) {
        if (line && context.measureText(line + character).width > maxWidth) {
          lines.push(line);
          line = "";
        }
        line += character;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

function validateImage(image: StoryCutImage): void {
  if (image.dataUrl.length > STORY_EXPORT_LIMITS.maxSourceBytes * 4 / 3 + 64 || !isStoryRasterDataUrl(image.dataUrl)) {
    throw new TypeError("생성 이미지가 유효한 PNG·JPEG·WebP 원본이 아니에요. 원본을 확인해 주세요.");
  }
  assertStoryRasterSize(image.width, image.height);
}

async function loadStoryImage(source: StoryCutImage, signal?: AbortSignal): Promise<HTMLImageElement> {
  validateImage(source);
  assertStoryExportActive(signal);
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
      image.onload = null;
      image.onerror = null;
      if (error) {
        image.src = "";
        reject(error);
      } else resolve(image);
    };
    const onAbort = () => finish(new DOMException("이미지 읽기를 취소했어요.", "AbortError"));
    const timeout = setTimeout(() => finish(new Error("원본 이미지를 15초 안에 읽지 못했어요.")), 15_000);
    signal?.addEventListener("abort", onAbort, { once: true });
    image.onload = () => {
      if (image.naturalWidth !== source.width || image.naturalHeight !== source.height) {
        finish(new Error("원본 이미지의 실제 크기와 저장된 크기가 다릅니다. 원본을 다시 확인해 주세요."));
      } else finish();
    };
    image.onerror = () => finish(new Error("원본 이미지 바이트를 해독하지 못했어요."));
    image.src = source.dataUrl;
    if (signal?.aborted) onAbort();
  });
}

function paintCompositionPreview(
  context: CanvasRenderingContext2D,
  document: PlotrDocumentState,
  cut: PlotrCutCard,
  top: number,
  width: number,
  height: number,
): void {
  const dark = cut.lightingMood === "neon-night" || cut.lightingMood === "rain";
  const sunset = cut.lightingMood === "sunset";
  const gradient = context.createLinearGradient(0, top, 0, top + height);
  gradient.addColorStop(0, dark ? "#20243e" : sunset ? "#e9a69d" : "#a8cee0");
  gradient.addColorStop(1, dark ? "#69657b" : sunset ? "#f2d9aa" : "#e8ece4");
  context.fillStyle = gradient;
  context.fillRect(0, top, width, height);
  context.fillStyle = dark ? "#323343" : "#8d9d95";
  context.fillRect(0, top + height * 0.72, width, height * 0.28);
  const characters = document.assets.filter((asset) => asset.category === "character" && cut.referencedAssetIds.includes(asset.id)).slice(0, 3);
  const count = Math.max(1, characters.length);
  const close = cut.framingPreset === "closeup";
  for (let index = 0; index < count; index += 1) {
    const x = width * (index + 1) / (count + 1);
    const radius = width * (close ? 0.13 : 0.055);
    const y = top + height * (close ? 0.4 : 0.47);
    context.fillStyle = dark ? "#aeb4cf" : "#364960";
    context.beginPath();
    context.ellipse(x, y, radius, radius * 1.15, 0, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.ellipse(x, y + radius * 3.1, radius * 1.8, radius * 2.2, 0, 0, Math.PI * 2);
    context.fill();
  }
}

function paintEffects(context: CanvasRenderingContext2D, cut: PlotrCutCard, top: number, width: number, height: number): void {
  context.save();
  context.beginPath();
  context.rect(0, top, width, height);
  context.clip();
  context.strokeStyle = "rgba(20,24,34,0.45)";
  context.lineWidth = Math.max(1, width / 320);
  if (cut.effectLine === "focus" || cut.effectLine === "flash") {
    const cx = width * 0.5;
    const cy = top + height * 0.48;
    for (let index = 0; index < 36; index += 1) {
      const angle = index * Math.PI / 18;
      context.beginPath();
      context.moveTo(cx + Math.cos(angle) * width * 0.28, cy + Math.sin(angle) * height * 0.28);
      context.lineTo(cx + Math.cos(angle) * width, cy + Math.sin(angle) * height);
      context.stroke();
    }
    if (cut.effectLine === "flash") {
      context.fillStyle = "rgba(255,247,190,0.25)";
      context.fillRect(0, top, width, height);
    }
  } else if (cut.effectLine === "speed" || cut.effectLine === "fall") {
    for (let index = 0; index < 24; index += 1) {
      const t = (index + 0.5) / 24;
      context.beginPath();
      if (cut.effectLine === "speed") {
        context.moveTo(0, top + height * t);
        context.lineTo(width * (0.2 + index % 4 * 0.04), top + height * t - height * 0.06);
        context.moveTo(width * 0.78, top + height * t);
        context.lineTo(width, top + height * t - height * 0.06);
      } else {
        context.moveTo(width * t, top);
        context.lineTo(width * t + width * 0.02, top + height * 0.32);
      }
      context.stroke();
    }
  }
  context.restore();
  if (cut.panelBorderEnabled) {
    const border = Math.max(1, Math.min(16, cut.panelBorderWidthPx));
    context.strokeStyle = "#171b25";
    context.lineWidth = border;
    context.strokeRect(border / 2, top + border / 2, width - border, height - border);
  }
}

export const renderStoryCut: StoryCutRenderer = async (document, cut, options) => {
  const width = resolveStoryExportWidth(options.widthPx);
  const { signal } = options;
  assertStoryExportActive(signal);
  if (typeof globalThis.document === "undefined") throw new Error("이미지 합성은 브라우저에서 실행해 주세요.");
  const textLength = cut.sceneTitle.length + cut.actionSummary.length + cut.sfxText.length + cut.dialogues.reduce((sum, dialogue) => sum + dialogue.text.length + dialogue.speaker.length, 0);
  if (textLength > 20_000) throw new RangeError("한 컷의 식자 내용은 2만 자까지 지원해요. 컷을 나누어 주세요.");
  if (cut.generatedImage) storyCutRenderBytes(1, 1, false, cut.generatedImage.width * cut.generatedImage.height, options.reservedBytes);
  const original = cut.generatedImage ? await loadStoryImage(cut.generatedImage, signal) : undefined;
  const owned: ReturnType<typeof canvasSurface>[] = [];
  const surface = (w: number, h: number) => { const value = canvasSurface(w, h); owned.push(value); return value; };
  try {
    assertStoryExportActive(signal);
    const fontSize = Math.max(14, Math.round(width / 32));
    const lineHeight = Math.ceil(fontSize * 1.55);
    const padding = Math.ceil(width / 32);
    const measure = surface(1, 1);
    measure.context.font = `600 ${fontSize}px ${FONT}`;
    const title = `${cut.sceneTitle || "컷"}${original && cut.generatedImage ? ` · ${storyImageOriginLabel(cut.generatedImage)}` : " · 구도 미리보기"}`;
    const titleLines = wrapStoryText(measure.context, title, width - padding * 2);
    const imageTop = titleLines.length * lineHeight + padding * 2;
    const imageHeight = storyPanelViewportHeight(width, original?.naturalWidth ?? 16, original?.naturalHeight ?? 9, cut.panelHeightWeight);
    let height = imageTop + imageHeight;
    const blocks: TextBlock[] = [];
    measure.context.font = `500 ${fontSize}px ${FONT}`;
    const appendText = (text: string, speech: boolean) => {
      const lines = wrapStoryText(measure.context, text, width - padding * 4);
      const blockHeight = lines.length * lineHeight + padding * 2;
      blocks.push({ lines, top: height + padding, height: blockHeight, speech });
      height += blockHeight + padding;
    };
    if (!original && cut.actionSummary.trim()) appendText(cut.actionSummary, false);
    if (cut.bubblesApplied) {
      for (const dialogue of cut.dialogues) {
        if (!dialogue.text.trim()) continue;
        appendText(`${dialogue.speaker ? `${dialogue.speaker}: ` : ""}${dialogue.text}`, dialogue.kind === "speech");
      }
    }
    // 효과음도 길이를 자르지 않고 별도 효과 레이어의 행으로 보존한다.
    const sfxLines = cut.sfxText.trim() ? wrapStoryText(measure.context, cut.sfxText, width - padding * 4) : [];
    const sfxTop = height + padding;
    if (sfxLines.length) height += sfxLines.length * lineHeight + padding * 2;
    height += padding;
    measure.canvas.width = 0;
    measure.canvas.height = 0;
    assertStoryRasterSize(width, height);
    storyCutRenderBytes(width, height, options.includeLayers, original ? original.naturalWidth * original.naturalHeight : 0, options.reservedBytes);
    const composite = surface(width, height);
    const image = options.includeLayers ? surface(width, height) : composite;
    const effects = options.includeLayers ? surface(width, height) : composite;
    const lettering = options.includeLayers ? surface(width, height) : composite;
    image.context.fillStyle = "#ffffff";
    image.context.fillRect(0, 0, width, height);
    if (original) {
      const placement = resolveStoryImagePlacement(original.naturalWidth, original.naturalHeight, width, imageHeight, cut.imageCrop);
      image.context.save(); image.context.beginPath(); image.context.rect(0, imageTop, width, imageHeight); image.context.clip();
      image.context.drawImage(original, placement.x, imageTop + placement.y, placement.width, placement.height);
      image.context.restore();
    }
    else paintCompositionPreview(image.context, document, cut, imageTop, width, imageHeight);
    paintEffects(effects.context, cut, imageTop, width, imageHeight);
    lettering.context.fillStyle = "#171b25";
    lettering.context.font = `600 ${fontSize}px ${FONT}`;
    lettering.context.textBaseline = "top";
    for (const [index, line] of titleLines.entries()) lettering.context.fillText(line, padding, padding + index * lineHeight);
    lettering.context.font = `500 ${fontSize}px ${FONT}`;
    for (const block of blocks) {
      lettering.context.fillStyle = block.speech ? "#ffffff" : "#eef0f4";
      lettering.context.strokeStyle = "#545c6d";
      lettering.context.lineWidth = Math.max(1, width / 640);
      lettering.context.beginPath();
      lettering.context.roundRect(padding, block.top, width - padding * 2, block.height, block.speech ? padding : 2);
      lettering.context.fill();
      lettering.context.stroke();
      lettering.context.fillStyle = "#171b25";
      for (const [index, line] of block.lines.entries()) lettering.context.fillText(line, padding * 2, block.top + padding + index * lineHeight);
    }
    effects.context.fillStyle = "#171b25";
    effects.context.font = `700 ${fontSize}px ${FONT}`;
    effects.context.textBaseline = "top";
    for (const [index, line] of sfxLines.entries()) effects.context.fillText(line, padding * 2, sfxTop + index * lineHeight);
    if (options.includeLayers) for (const item of [image, effects, lettering]) composite.context.drawImage(item.canvas, 0, 0);
    assertStoryExportActive(signal);
    const layers: StoryRasterLayer[] = [];
    if (options.includeLayers) {
      for (const layer of [
        { surface: image, role: "image" as const, name: original && cut.generatedImage ? `${storyImageOriginLabel(cut.generatedImage)} · 배치본` : "구도 미리보기 · 생성 이미지 없음" },
        { surface: effects, role: "effects" as const, name: "효과선 · 효과음 · 테두리" },
        { surface: lettering, role: "lettering" as const, name: "대사 · 말풍선 · 제목 (래스터 식자)" },
      ]) {
        layers.push({ width, height, data: layer.surface.context.getImageData(0, 0, width, height).data, name: layer.name, role: layer.role });
      }
    }
    return { width, height, data: composite.context.getImageData(0, 0, width, height).data, cutId: cut.id, preview: !original, layers };
  } finally {
    for (const item of owned) { item.canvas.width = 0; item.canvas.height = 0; }
    if (original) original.src = "";
  }
};
