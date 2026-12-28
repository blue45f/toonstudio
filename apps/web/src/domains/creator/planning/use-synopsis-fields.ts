import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import { buildStudioStoryAdaptationPlan, incompleteStoryPlan, MAX_STORY_SCRIPT_CHARS, resizeAdaptationPlan } from "./story-adaptation";
import { MAX_STORY_PANELS, previewStoryPanelCount } from "./story-panel-count";

// 입력한 칸만 따로 보관한다. 다른 도구에서 저장한 값은 손대지 않은 칸에 바로 반영한다.
export function useSynopsisFields(plan: EpisodePlanWithSynopsis) {
  const saved = useMemo(() => ({
    title: plan.title, targetCutCount: plan.targetCutCount > 0 ? String(plan.targetCutCount) : "",
    goal: plan.goal ?? "", synopsis: plan.synopsis ?? "",
    emotionFrom: plan.emotionalArc?.from ?? "", emotionTo: plan.emotionalArc?.to ?? "",
    keyEvents: plan.turningPoints.join("\n"), cliffhanger: plan.cliffhanger, openingHook: plan.openingHook,
  }), [plan]);
  type Field = keyof typeof saved;
  const [pending, setPending] = useState<ReadonlyMap<Field, { base: string; value: string }>>(() => new Map());
  useEffect(() => {
    setPending(previous => {
      const next = new Map(previous);
      for (const [key, edit] of previous) if (edit.value === saved[key]) next.delete(key);
      return next.size === previous.size ? previous : next;
    });
  }, [saved]);

  function field(key: Field) {
    const change = (value: string) => setPending(previous => {
      const next = new Map(previous);
      if (value === saved[key]) next.delete(key);
      else next.set(key, { base: previous.get(key)?.base ?? saved[key], value });
      return next;
    });
    return [pending.get(key)?.value ?? saved[key], change] as const;
  }
  const conflicts = [...pending].filter(([key, edit]) => saved[key] !== edit.base && saved[key] !== edit.value);
  function acknowledgeChanges() {
    const next = new Map(pending);
    for (const [key, edit] of conflicts) next.set(key, { ...edit, base: saved[key] });
    setPending(next);
  }
  return { field, saved, conflicts, acknowledgeChanges };
}

/** 분량을 직접 고친 경우에만 원고 높이도 다시 구한다. 다른 기획 정보는 그대로 남긴다. */
export function useEpisodeTarget(synopsis: string, target: string, saved: string) {
  // 기획용 긴 글은 원문 저장을 허용하고 대본으로 옮길 때의 제한만 알린다.
  const deferred = useDeferredValue(synopsis);
  const text = target === saved ? deferred : synopsis;
  const analysis = useMemo(() => text.length > MAX_STORY_SCRIPT_CHARS ? null : buildStudioStoryAdaptationPlan(text), [text]);
  const scriptTooLong = !analysis || incompleteStoryPlan(analysis);
  const targetChange = useMemo(() => {
    if (target === saved) return {};
    if (!target) return { targetCutCount: 0, targetScrollHeightPx: 0 };
    const count = Number(target);
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_STORY_PANELS) return null;
    if (!analysis || scriptTooLong) return null;
    if (!analysis.sourceCharacters) return { targetCutCount: count, targetScrollHeightPx: 0 };
    const preview = previewStoryPanelCount(analysis.beats, count, true);
    if (!preview) return null;
    return { targetCutCount: count, targetScrollHeightPx: resizeAdaptationPlan(analysis, preview).estimatedCanvasHeightPx };
  }, [analysis, scriptTooLong, target, saved]);
  return { targetChange, scriptTooLong };
}
