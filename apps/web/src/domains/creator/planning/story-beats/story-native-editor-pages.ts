import { storyNativeImagePlacement } from "./story-native-image-placement";
import { isStoryAiGeneratedImage } from "./story-image-origin";
import type { El } from "../../studio-element-model";
import type { PageState } from "../../project/page-state";
import { PAGE_NOTE_MAX, STUDIO_PROJECT_MAX_PAGES } from "../../page/studio-page-constants";
import { studioNewPageWidth, studioPageCanvasWidth } from "../../canvas/studio-page-canvas-size";
import type { StoryNativeHandoff } from "./story-native-editor-handoff";
import type { StoryCutImage } from "./story-beat-types";
import { storyNativeCutEffects, storyNativeCutSoundEffect } from "./story-native-editor-effects";

function imageElement(source: StoryCutImage, id: string, hidden: boolean, width: number): El {
  const scale = Math.min(width / source.width, 90_000 / source.height);
  return { id, type: "image", src: source.dataUrl, x: 0, y: 0, width: source.width * scale, height: source.height * scale, rotation: 0, hidden, noClip: true,
    name: hidden ? "병합 전 원본" : "생성 원본", ...(isStoryAiGeneratedImage(source) ? { aiProvenance: { action: "generated" as const, provider: source.provider, model: source.model, createdAt: source.createdAtIso } } : {}) };
}

/** 현재 원고를 보존하고 새 페이지만 추가한다. 너비를 주지 않으면 앞 페이지를 따른다. 반복 적용은 문서에 남은 페이지 ID로 막는다. */
export function appendStoryNativePages(current: readonly PageState[], handoff: StoryNativeHandoff, canvasWidth = studioPageCanvasWidth(current.at(-1))): PageState[] | null {
  const prefix = `story-${handoff.token}-`;
  if (!handoff.document.cuts.length || current.some((page) => page.id.startsWith(prefix)) || current.length + handoff.document.cuts.length > STUDIO_PROJECT_MAX_PAGES) return null;
  const width = studioPageCanvasWidth({ canvasW: canvasWidth });
  const additions: PageState[] = handoff.document.cuts.map((cut, index) => {
    const id = `${prefix}${index + 1}`;
    const elements: El[] = [];
    const placement = storyNativeImagePlacement(cut, id, width);
    elements.push(...placement.elements);
    for (const [sourceIndex, source] of (cut.sourceImages ?? []).entries()) elements.push(imageElement(source, `${id}-original-${sourceIndex}`, true, width));
    const imageHeight = cut.generatedImage || cut.panelHeightWeight !== undefined ? placement.imageHeight : 540;
    elements.push(...storyNativeCutEffects(cut, id, width, imageHeight));
    let cursor = 28;
    for (const [dialogueIndex, line] of cut.dialogues.entries()) {
      const size = 24;
      const estimatedLines = Math.max(1, Math.ceil(line.text.length / Math.max(1, (width - 96) / size)));
      const height = Math.max(64, estimatedLines * size * 1.4 + 32);
      elements.push({ id: `${id}-dialogue-${dialogueIndex}`, type: "bubble", variant: line.kind === "narration" ? "box" : "speech", text: line.text,
        x: 24, y: cursor, width: width - 48, height, fill: "#ffffff", textFill: "#111111", rotation: 0, fontSize: size,
        name: line.speaker || "내레이션", tail: line.kind === "narration" ? "none" : cut.cameraSide === "right" ? "right" : "left", hidden: !cut.bubblesApplied, noClip: true });
      cursor += height + 20;
    }
    const soundEffect = storyNativeCutSoundEffect(cut, id, width, Math.max(imageHeight, cursor) + 24);
    if (soundEffect) { elements.push(soundEffect.element); cursor = soundEffect.bottom; }
    // 메모는 읽는 글이다. 그림 바이트를 넣으면 손그림 콘티 한 장만으로 글자 수 한도를 넘어 인계가 통째로 막힌다.
    const metadata = JSON.stringify({ title: handoff.document.title, cut: { ...cut, contiSketchDataUrl: undefined, generatedImage: cut.generatedImage ? { ...cut.generatedImage, dataUrl: undefined } : undefined,
      sourceImages: cut.sourceImages?.map(({ dataUrl: _dataUrl, ...source }) => source) } }, null, 2);
    if (metadata.length > 100_000 || cursor > 98_000) throw new Error("컷 메모 또는 대사가 원고 페이지 한도를 넘어요. 컷을 나눈 뒤 인계해 주세요.");
    elements.push({ id: `${id}-notes`, type: "text", text: metadata, x: 24, y: 24, width: width - 48, fontSize: 16, fill: "#111111", rotation: 0, hidden: true, name: "제작 메모 원문" });
    return { id, name: cut.sceneTitle, note: `${cut.actionSummary}\n${cut.compositionBrief}`.slice(0, PAGE_NOTE_MAX),
      bg: "#ffffff", bgGrad: null, ...studioNewPageWidth(width), canvasH: Math.max(540, Math.ceil(imageHeight), Math.ceil(cursor)), elements };
  });
  return [...current, ...additions];
}
