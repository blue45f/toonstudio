/**
 * studio-ai-context-prompt.ts — 맥락 노트·힌트·팔레트 프롬프트 합성 (순수 모듈, fetch 없음).
 *
 * 맥락 노트(studio-ai-context-note.ts)의 캐릭터·팔레트·배경·금지 규칙을
 * 자유 지시 300자와 검증된 참조 배색 블록을 분리해 합성한다. 일반 지시는 기존 상한을 유지한다.
 */

import { fitReferencePalettePrompt, parseReferencePalettePrompt, REFERENCE_PALETTE_PROMPT_MAX } from "./reference-palette/studio-reference-palette";

import type { StudioAiContextNote } from "./studio-ai-context-note";
import { listContextNotePromptSections } from "./studio-ai-context-note";

export const STUDIO_AI_CONTEXT_PROMPT_MAX = 300;

export interface StudioAiContextPromptInput {
  readonly basePrompt: string;
  readonly note?: StudioAiContextNote | null;
  readonly hintFragments?: readonly string[];
  readonly palettePhrase?: string | null;
}

export function noteFragmentsFromContextNote(note?: StudioAiContextNote | null): readonly string[] {
  if (!note) return [];
  const fragments: string[] = [];
  for (const { label, items, separator } of listContextNotePromptSections(note)) {
    fragments.push(`${label}: ${items.join(separator)}`);
    for (const item of items) {
      fragments.push(`${label}: ${item}`);
    }
  }
  return fragments;
}

/** 문장을 합성한다. 기본 프롬프트는 상한 안에서는 항상 지킨다. */
export function composeColorizeContextPrompt(
  input: StudioAiContextPromptInput,
): string {
  const reference = parseReferencePalettePrompt(input.basePrompt);
  if (!reference.ok) return "";
  let prompt = reference.value.basePrompt.trim().slice(0, STUDIO_AI_CONTEXT_PROMPT_MAX);

  /** `forms`는 같은 말의 다른 언어 꼴이다. 화면 언어를 바꾸기 전에 넣은 말이 있으면 또 붙이지 않는다. */
  function appendIfFits(fragment: string, forms: readonly string[] = [fragment]): boolean {
    const text = fragment.trim();
    if (!text || forms.some((form) => prompt.includes(form.trim()))) return true;
    const candidate = prompt ? `${prompt}, ${text}` : text;
    if (candidate.length > STUDIO_AI_CONTEXT_PROMPT_MAX) return false;
    prompt = candidate;
    return true;
  }

  if (input.note) {
    for (const { label, labels, items, separator } of listContextNotePromptSections(input.note)) {
      const append = (rule: string) => appendIfFits(`${label}: ${rule}`, labels.map((form) => `${form}: ${rule}`));
      if (append(items.join(separator))) continue;
      // 긴 그룹은 개별 규칙으로 나눠, 들어가는 항목의 의미와 출처를 보존한다.
      for (const item of items) append(item);
    }
  }
  for (const fragment of input.hintFragments ?? []) appendIfFits(fragment);
  if (input.palettePhrase) appendIfFits(input.palettePhrase);
  return reference.value.block
    ? fitReferencePalettePrompt([prompt, reference.value.block].filter(Boolean).join("\n\n"), REFERENCE_PALETTE_PROMPT_MAX)
    : prompt;
}
