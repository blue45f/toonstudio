import { Check } from "lucide-react";
import { useId, useState } from "react";

import { frozenStatus3Text } from "../../studio-authoring-tools-status-i18n";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import {
  REFERENCE_RECOMMEND_CONFIDENCE_LABELS,
  REFERENCE_RECOMMEND_DIMENSION_LABELS,
} from "./character-sculpt-reference-recommend";

import type { ReferencePresetCombination } from "./character-sculpt-reference-recommend";
import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly result: Extract<ReferencePresetCombination, { ok: true }>;
  readonly binding: CharacterShaperBinding;
  readonly blockedReason: string | null;
  readonly applyOneLabel: string;
  readonly applyAllLabel: string;
  readonly browseLabel: string;
  readonly onClose: () => void;
}

interface Notice {
  readonly entryId: string | null;
  readonly text: string;
  readonly failed: boolean;
}

const button = cn(
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line px-2 text-xs font-semibold text-fg",
  "transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

export function CharacterReferenceCombination({
  result, binding, blockedReason, applyOneLabel, applyAllLabel, browseLabel, onClose,
}: Props) {
  const bt = useBilingual("CharacterReferenceCombination");
  const id = useId();
  const [excluded, setExcluded] = useState<readonly string[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const rows = result.dimensions.map((item) => ({
    ...item,
    availability: binding.evaluate(item.entry),
  }));
  const available = rows.filter((row) => row.availability.status !== "unavailable");
  const selected = available.filter((row) => !excluded.includes(row.entry.id));
  const previewId = binding.previewEntryId;
  const batchReason = blockedReason ?? (previewId
    ? bt("미리보기를 마친 뒤 조합을 적용해 주세요.", "Finish previewing before applying a combination.")
    : !binding.commitEntries
      ? bt("여기서는 프리셋을 하나씩 적용할 수 있어요.", "You can apply one preset at a time here.")
      : null);
  const unavailable = frozenStatus3Text("studio.frozenStatus3.refDrawer.applyUnavailableNow", "지금은 적용할 수 없어요.");
  const partNames = { body: "Body", hair: "Hair", top: "Top", bottom: "Bottom" };
  const confidence = { high: "High", medium: "Medium", low: "Low" };
  const batchName = bt("설정화 추천 조합", "Character sheet combination");

  const applyOne = ({ entry, availability }: typeof rows[number]) => {
    if (blockedReason !== null || availability.status === "unavailable" || (previewId && (previewId !== entry.id || !binding.commitPreview))) return;
    const receipt = previewId && binding.commitPreview ? binding.commitPreview(entry) : binding.commit(entry);
    setNotice({
      entryId: entry.id,
      failed: !receipt.ok,
      text: receipt.ok
        ? frozenStatus3Text("studio.frozenStatus3.refDrawer.presetApplied", { label: bt(entry.label, entry.labelEn ?? entry.label) }, "{label} 프리셋을 적용했어요.")
        : receipt.reason ?? unavailable,
    });
  };

  const applySelected = () => {
    if (batchReason !== null || !binding.commitEntries || !selected.length) return;
    // 체형이 바뀌면 의상 조건도 달라질 수 있다. 최종 적용 수는 문서의 처리 결과로 판단한다.
    const receipt = binding.commitEntries(selected.map(({ entry }) => entry), batchName);
    const skipped = receipt.skipped.map(({ entryId, reason }) => {
      const row = selected.find(({ entry }) => entry.id === entryId);
      const name = row ? bt(REFERENCE_RECOMMEND_DIMENSION_LABELS[row.dimension], partNames[row.dimension]) : "";
      return [name, reason ?? unavailable].filter(Boolean).join(" · ");
    });
    const total = excluded.length ? selected.length : rows.length;
    const summary = receipt.ok
      ? frozenStatus3Text("studio.frozenStatus3.refDrawer.comboApplied", { total, applied: receipt.applied.length }, "추천 조합 {total}개 중 {applied}개를 적용했어요.")
      : receipt.reason ?? unavailable;
    setNotice({ entryId: null, failed: !receipt.ok, text: [summary, ...skipped].join(" ") });
  };

  return (
    <div className="mt-2 min-w-0 space-y-2 text-xs leading-relaxed text-fg-2">
      <p>
        {bt("인물 영역", "Figure coverage")} {Math.round(result.coverage * 100)}% · {bt("전신 설정화일수록 정확해요.", "Full-body images work best.")}
      </p>
      <p id={`${id}-guide`}>
        {batchReason ?? bt("원하는 부위만 골라 적용하세요. 선택한 조합은 한 번에 되돌릴 수 있어요.", "Choose which parts to apply. Undo the combination in one step.")}
        <span className="sr-only">
          {formatI18nTemplate(bt("{total}개 중 {selected}개 선택", "{selected} of {total} selected"), { total: rows.length, selected: selected.length })}
        </span>
      </p>
      {previewId && !blockedReason && binding.cancelPreview && (
        <button type="button" className={button} onClick={() => binding.cancelPreview?.()}>
          {bt("미리보기 취소", "Cancel preview")}
        </button>
      )}
      <ul className="space-y-1.5">
        {rows.map((row) => {
          const { entry, dimension, evidenceColor, availability } = row;
          const part = bt(REFERENCE_RECOMMEND_DIMENSION_LABELS[dimension], partNames[dimension]);
          const labelId = `${id}-${dimension}`;
          const disabled = availability.status === "unavailable";
          const included = !disabled && !excluded.includes(entry.id);
          const canCommit = !previewId || (previewId === entry.id && Boolean(binding.commitPreview));
          const feedback = notice?.entryId === entry.id ? notice : null;
          return (
            <li key={dimension} data-character-combo-dimension={dimension} className="min-w-0 rounded-xl border border-line bg-card p-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  className={cn(button, "grow justify-start", included && "border-accent bg-accent-soft")}
                  aria-pressed={included}
                  aria-label={`${part} ${bt("조합에 포함", "in combination")}`}
                  aria-describedby={`${labelId} ${id}-guide`}
                  disabled={disabled || batchReason !== null}
                  onClick={() => {
                    setExcluded((previous) => included ? [...previous, entry.id] : previous.filter((value) => value !== entry.id));
                    setNotice(null);
                  }}
                >
                  <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center rounded border border-line-strong", included && "border-accent bg-accent text-on-accent")}>
                    {included && <Check size={13} strokeWidth={3} />}
                  </span>
                  {part}
                </button>
                <button
                  type="button"
                  className={cn(button, "grow")}
                  disabled={disabled || blockedReason !== null || !canCommit}
                  aria-describedby={`${labelId} ${id}-guide`}
                  onClick={() => applyOne(row)}
                >
                  {applyOneLabel}
                </button>
              </div>
              <div id={labelId} className="mt-1 flex flex-wrap items-center gap-x-2">
                <strong className="text-fg">{bt(entry.label, entry.labelEn ?? entry.label)}</strong>
                <span>{bt(REFERENCE_RECOMMEND_CONFIDENCE_LABELS[row.confidence], confidence[row.confidence])}</span>
                {evidenceColor && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <span aria-hidden className="size-3 rounded-full border border-line-strong" style={{ backgroundColor: evidenceColor }} />
                    {evidenceColor.toUpperCase()}
                  </span>
                )}
              </div>
              <p>{row.reason}</p>
              {(availability.reason || disabled) && <p className="font-semibold">{availability.reason ?? unavailable}</p>}
              <p role="status" aria-label={`${part} ${bt("적용 결과", "result")}`} className={cn("font-semibold", feedback?.failed ? "text-bad" : "text-fg")}>
                {feedback?.text}
              </p>
            </li>
          );
        })}
      </ul>
      <button
        className={cn(button, "w-full border-accent bg-accent text-on-accent hover:bg-accent-2")}
        type="button"
        disabled={!selected.length || batchReason !== null}
        aria-describedby={`${id}-guide`}
        onClick={applySelected}
      >
        {excluded.length ? bt("선택한 조합 적용", "Apply selected presets") : applyAllLabel}
        <span className="tabular-nums" aria-hidden>{selected.length}/{rows.length}</span>
      </button>
      <p role="status" aria-label={bt("조합 적용 결과", "Combination result")} className={cn("font-semibold", notice?.failed ? "text-bad" : "text-fg")}>
        {notice?.entryId === null ? notice.text : null}
      </p>
      <button type="button" className={cn(button, "w-full")} onClick={onClose}>{browseLabel}</button>
    </div>
  );
}
