import { buildStudioComicCoverTextElements } from "./studio-comic-cover-text";
import { STUDIO_COMIC_CONTEXT_LIMITS, hydrateStudioComicCoverText } from "./studio-comic-session-context";
import type { ScenarioPreviewItem } from "../workspace/scenario-layout";

export const STUDIO_COMIC_PROJECT_COVER_MAX_CHARACTERS = 2_000_000;

export function validateStudioComicCoverText(scene: ScenarioPreviewItem): void {
  if (!scene.coverText?.title.trim()) throw new Error("표지 제목을 입력해 주세요.");
  if (scene.coverText.title.length > STUDIO_COMIC_CONTEXT_LIMITS.title || scene.coverText.subtitle.length > STUDIO_COMIC_CONTEXT_LIMITS.subtitle) {
    throw new Error("표지 제목은 240자, 부제는 400자까지 입력할 수 있어요. 내용을 줄인 뒤 다시 시도해 주세요.");
  }
  if (!hydrateStudioComicCoverText(scene.coverText)) throw new Error("표지 제목은 4줄, 부제는 6줄 이내로 입력해 주세요.");
}

export function validateStudioComicProjectCover(dataUrl: string): void {
  if (!/^data:image\/(?:jpeg|png|webp);base64,/u.test(dataUrl)) throw new Error("표지 이미지 형식을 확인해 주세요.");
  if (dataUrl.length > STUDIO_COMIC_PROJECT_COVER_MAX_CHARACTERS) throw new Error("프로젝트 표지 저장 크기를 넘었어요. 원본은 유지했어요. 더 작은 이미지로 다시 시도해 주세요.");
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => image.naturalWidth > 0 && image.naturalHeight > 0 ? resolve(image) : reject(new Error("표지 이미지 크기를 읽지 못했어요."));
    image.onerror = () => reject(new Error("표지 이미지를 읽지 못했어요."));
    image.src = dataUrl;
  });
}

function drawWrappedText(context: CanvasRenderingContext2D, value: string, x: number, y: number, width: number, size: number): number {
  let line = "";
  let top = y;
  const draw = () => { context.strokeText(line, x + width / 2, top); context.fillText(line, x + width / 2, top); top += size * 1.25; };
  for (const character of value) {
    if (character === "\n" || (line && context.measureText(line + character).width > width)) {
      draw(); line = character === "\n" ? "" : character;
    } else line += character;
  }
  if (line) draw();
  return top;
}

/** 대표 이미지용 복사본만 합성한다. 원본 후보와 편집 가능한 제목 데이터는 그대로 둔다. */
export async function renderStudioComicProjectCover(scene: ScenarioPreviewItem): Promise<{ dataUrl: string; width: number; height: number }> {
  validateStudioComicCoverText(scene);
  if (!scene.imageDataUrl || !/^data:image\/(?:jpeg|png|webp);base64,/u.test(scene.imageDataUrl)) throw new Error("생성한 표지 후보를 먼저 선택해 주세요.");
  const image = await loadImage(scene.imageDataUrl);
  const width = 800, height = 1_200;
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("이 브라우저에서 표지 미리보기를 만들지 못했어요.");
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawnWidth = image.naturalWidth * scale, drawnHeight = image.naturalHeight * scale;
  context.fillStyle = "#15131d"; context.fillRect(0, 0, width, height);
  context.drawImage(image, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
  const text = buildStudioComicCoverTextElements({ ...scene, frame: { x: 0, y: 0, width, height } }, () => "cover-preview");
  context.textAlign = "center"; context.textBaseline = "top"; context.lineJoin = "round";
  let previousBottom = 24;
  for (const element of text) {
    context.font = `${element.fontStyle === "bold" ? "bold " : ""}${element.fontSize}px sans-serif`;
    context.fillStyle = element.fill; context.strokeStyle = element.stroke ?? "#15131d"; context.lineWidth = (element.strokeWidth ?? 1) * 2;
    previousBottom = drawWrappedText(context, element.text, element.x, Math.max(element.y, previousBottom + 12), element.width, element.fontSize);
  }
  const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
  validateStudioComicProjectCover(dataUrl);
  return { dataUrl, width, height };
}
