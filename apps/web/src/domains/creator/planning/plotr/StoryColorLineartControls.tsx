import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STORY_COLOR_BUTTON, STORY_COLOR_FIELD } from "./story-color-control-styles";
import { storyColorLineartMethodSchema, type StoryColorLineartMethod } from "./story-color-lineart";

export function StoryColorLineartControls({ disabled, onExtract }: { readonly disabled: boolean; readonly onExtract: (method: StoryColorLineartMethod, threshold: number) => void }) {
  const bt = useBilingual("studio.story.coloring"), id = useId(); const [method, setMethod] = useState<StoryColorLineartMethod>("luminance-threshold"), [threshold, setThreshold] = useState(185);
  return <details className="min-w-0 rounded-lg border border-line p-2"><summary className="min-h-11 cursor-pointer content-center text-xs font-semibold">{bt("별도 로컬 선화 추출", "Separate local line extraction")}</summary>
    <p className="py-2 text-xs leading-5 text-fg-2">{bt("명도 임계값 또는 Sobel 윤곽 연산으로 원본 크기의 투명 PNG를 만들어요. 인물·의복·선화를 의미적으로 구분하는 AI가 아니며, 어두운 면이나 질감도 선으로 남을 수 있어요. 원본을 바꾸지 않고 PNG·원본·처리 manifest를 ZIP으로 받아요.", "Create a transparent PNG at the original size using luminance thresholding or Sobel edges. This is not semantic AI extraction; dark regions and texture may remain as lines. Download the PNG, original and processing manifest together without changing the input.")}</p>
    <label htmlFor={`${id}-method`} className="block text-xs">{bt("로컬 추출 방식", "Local extraction method")}<select id={`${id}-method`} className={STORY_COLOR_FIELD} value={method} disabled={disabled} onChange={event => { const next = storyColorLineartMethodSchema.safeParse(event.target.value); if (next.success) setMethod(next.data); }}><option value="luminance-threshold">{bt("명도 임계값 · 어두운 픽셀", "Luminance threshold · dark pixels")}</option><option value="sobel-edge">{bt("Sobel · 밝기 경계", "Sobel · luminance edges")}</option></select></label>
    <label htmlFor={`${id}-threshold`} className="mt-2 block text-xs">{bt("추출 임계값 (16~245)", "Extraction threshold (16–245)")}<input id={`${id}-threshold`} className={STORY_COLOR_FIELD} type="number" min={16} max={245} value={threshold} disabled={disabled} onChange={event => { const value = event.currentTarget.valueAsNumber; if (Number.isInteger(value) && value >= 16 && value <= 245) setThreshold(value); }} /></label>
    <button type="button" className={STORY_COLOR_BUTTON + " mt-2"} disabled={disabled} onClick={() => onExtract(method, threshold)}>{bt("실제 선화 PNG·원본 ZIP 만들기", "Create line PNG and original ZIP")}</button>
  </details>;
}
