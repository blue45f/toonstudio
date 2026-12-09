import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import type { PlotrDocumentState } from "../planning/plotr/plotr-types";
import { GENERATED_VIDEO_BATCH_LIMIT, generatedVideoRequestFingerprint, readGeneratedVideoSourceImage,
  type GeneratedVideoProviderInput } from "./generated-video-provider";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.videoBatch", ko, en);
export interface GeneratedVideoStorySource {
  readonly cutId: string; readonly label: string; readonly image: string; readonly prompt: string;
  readonly selectionKey: string; readonly unavailable: string;
}
export interface GeneratedVideoBatchItem {
  readonly input: GeneratedVideoProviderInput; readonly sourceCutId: string; readonly sourceLabel: string;
}
/** 실제 원고의 생성 원본만 선택한다. 구도 미리보기나 예시 그림은 원본으로 바꾸지 않는다. */
export function generatedVideoStorySources(document: PlotrDocumentState): readonly GeneratedVideoStorySource[] {
  return document.cuts.flatMap((cut, index) => {
    if (!cut.generatedImage) return [];
    const image = cut.generatedImage.dataUrl;
    const label = `${index + 1}. ${cut.sceneTitle || t("이름 없는 컷", "Untitled cut")}`.slice(0, 240);
    const prompt = [cut.actionSummary, cut.compositionBrief, cut.cameraMoveCue].filter(Boolean).join("\n").trim();
    let unavailable = "";
    try { readGeneratedVideoSourceImage(image); } catch (cause) { unavailable = cause instanceof Error ? cause.message : t("원본을 읽지 못했어요.", "The original could not be read."); }
    const selectionKey = sha256HexPortable(new TextEncoder().encode(JSON.stringify([document.projectId, cut.id, image, prompt])));
    return [{ cutId: cut.id, label, image, prompt, selectionKey, unavailable }];
  });
}
export function generatedVideoBatchItems(
  sources: readonly GeneratedVideoStorySource[],
  settings: Omit<GeneratedVideoProviderInput, "image" | "prompt"> & { readonly prompt: string },
): readonly GeneratedVideoBatchItem[] {
  if (!sources.length || sources.length > GENERATED_VIDEO_BATCH_LIMIT || new Set(sources.map((source) => source.cutId)).size !== sources.length) throw new RangeError(t("일괄 생성할 컷을 1~8개 선택해 주세요.", "Select 1–8 cuts for batch generation."));
  const entries = sources.map((source): GeneratedVideoBatchItem => {
    if (source.unavailable) throw new Error(source.unavailable);
    const prompt = [source.prompt, settings.prompt.trim()].filter(Boolean).join("\n\n");
    if (prompt.length > 2000) throw new RangeError(t(`${source.label}: 영상 설명이2000자를 넘어요. 원고의 컷 연출문이나 공통 지시를 줄여 주세요.`,
      `${source.label}: the video instruction exceeds 2,000 characters. Shorten the cut direction or shared instruction.`));
    return { sourceCutId: source.cutId, sourceLabel: source.label, input: { ...settings, image: source.image, prompt } };
  });
  const fingerprints = entries.map((entry) => generatedVideoRequestFingerprint(entry.input));
  if (new Set(fingerprints).size !== fingerprints.length) throw new Error(t("원본과 설명이 똑같은 컷이 중복 선택됐어요. 하나만 선택하면 불필요한 중복 생성을 피할 수 있어요.", "Some selected cuts have identical originals and instructions. Select one to avoid duplicate generation."));
  return entries;
}
