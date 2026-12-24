import { useId, useMemo } from "react";

import {
  patchStudioMultiImages,
  STUDIO_IMAGE_TONE_RANGES,
  studioMultiImageTargets,
  studioMultiImageTone,
  studioPastedFilterPatch,
  type StudioImageToneKey,
} from "./studio-multi-image-tone";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 고른 그림에 같은 색 보정을 함께 건다. 원본 픽셀은 바꾸지 않는다. */
export function StudioMultiImageToneControls({ model }: { model: StudioInspectorAsideModel }) {
  const bt = useBilingual("StudioMultiImageToneControls");
  const rangeId = useId();
  const { commit, commitCoalesced, elements, filterClipboard, finishPatchElCoalescing, groups, marqueeIds } = model;
  const { targets, lockedCount } = useMemo(
    () => studioMultiImageTargets(elements, marqueeIds, groups),
    [elements, groups, marqueeIds],
  );
  const selectionKey = [...marqueeIds].sort().join(",");
  const lockedNote = lockedCount > 0 ? (
    <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
      {bt("잠긴 그림 {count}장은 바뀌지 않아요. 잠금을 풀면 함께 바꿀 수 있어요.", "Locked images stay as they are ({count}). Unlock them to change them together.")
        .replace("{count}", String(lockedCount))}
    </p>
  ) : null;
  if (targets.length === 0) return lockedNote;

  const tones: readonly { readonly key: StudioImageToneKey; readonly label: string; readonly read: (value: number) => string }[] = [
    { key: "brightness", label: bt("밝기", "Brightness"), read: (value) => `${Math.round(value * 100)}` },
    { key: "contrast", label: bt("대비", "Contrast"), read: (value) => `${value}` },
    { key: "saturation", label: bt("채도", "Saturation"), read: (value) => `${Math.round(value * 100)}` },
    { key: "hue", label: bt("색조", "Hue"), read: (value) => `${value}°` },
  ];
  const states = tones.map((tone) => ({ ...tone, ...studioMultiImageTone(targets, tone.key) }));

  function applyTone(key: StudioImageToneKey, value: number): void {
    const next = patchStudioMultiImages(elements, targets, { [key]: value });
    if (!next) return;
    if (commitCoalesced) commitCoalesced(next, `tone:multi:${selectionKey}:${key}`);
    else commit(next);
  }

  function pasteFilters(): void {
    if (!filterClipboard) return;
    const next = patchStudioMultiImages(elements, targets, studioPastedFilterPatch(filterClipboard));
    if (!next) {
      model.announceDrawingShortcut(bt("고른 그림에 이미 같은 필터가 있어요.", "The selected images already have these filters."));
      return;
    }
    if (!commit(next)) return;
    const pasted = bt("그림 {count}장에 필터를 붙였어요.", "Filters pasted. Images changed: {count}.").replace("{count}", String(targets.length));
    const skipped = lockedCount > 0
      ? ` ${bt("잠긴 그림 {count}장은 건너뛰었어요.", "Locked images skipped: {count}.").replace("{count}", String(lockedCount))}`
      : "";
    model.announceDrawingShortcut(`${pasted}${skipped}`);
  }

  return (
    <div className="mb-3 space-y-1.5 rounded-xl border border-line/55 bg-card/55 p-2.5" data-testid="studio-multi-selection-image-tone">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg-2">{bt("공통 그림 보정", "Image adjustments")}</p>
        <span className="text-xs tabular-nums text-fg-3">
          {bt("그림 {count}장", "Images: {count}").replace("{count}", String(targets.length))}
        </span>
      </div>
      {states.map(({ key, label, read, value, mixed }) => (
        <div key={key} className="flex min-h-11 items-center justify-between gap-2">
          <label htmlFor={`${rangeId}-${key}`} className="text-xs font-semibold text-fg-2">{label}</label>
          <span className="flex items-center gap-2">
            <input
              id={`${rangeId}-${key}`}
              type="range"
              {...STUDIO_IMAGE_TONE_RANGES[key]}
              value={value}
              aria-valuetext={mixed ? bt("서로 다른 값", "Different values") : read(value)}
              onChange={(event) => applyTone(key, Number(event.target.value))}
              onPointerUp={finishPatchElCoalescing}
              onKeyUp={finishPatchElCoalescing}
              onBlur={finishPatchElCoalescing}
              className="h-2 w-24 cursor-pointer accent-accent sm:w-28"
            />
            <output htmlFor={`${rangeId}-${key}`} className="w-14 text-right text-xs tabular-nums text-fg-3">
              {mixed ? bt("섞임", "Mixed") : read(value)}
            </output>
          </span>
        </div>
      ))}
      {states.some(({ mixed }) => mixed) ? (
        <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
          {bt("서로 다른 값은 옮기면 고른 그림이 모두 같은 값이 돼요.", "Moving a mixed slider gives every selected image the same value.")}
        </p>
      ) : null}
      <button
        type="button"
        disabled={!filterClipboard}
        onClick={pasteFilters}
        className={buttonClass({ size: "sm", variant: "outline", className: "w-full" })}
      >
        {bt("복사한 필터 붙이기", "Paste copied filters")}
      </button>
      {filterClipboard ? null : (
        <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
          {bt(
            "그림 하나만 골라 «필터 복사»를 누르면, 여기서 고른 그림에 한 번에 붙일 수 있어요.",
            "Select one image and copy its filters first. Then you can paste them onto every selected image here.",
          )}
        </p>
      )}
      {lockedNote}
    </div>
  );
}
