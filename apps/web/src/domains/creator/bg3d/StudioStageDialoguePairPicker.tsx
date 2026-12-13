import { useId } from "react";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StageDialoguePair } from "./useStageDialoguePair";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly dialoguePair: StageDialoguePair;
  readonly busy: boolean;
  readonly arrange?: boolean;
}

/** 세 명부터 원하는 두 명을 고를 수 있다. 인물이 바뀐 자리만 다시 채워도 된다. */
export function StudioStageDialoguePairPicker({ dialoguePair, busy, arrange }: Props) {
  const bt = useBilingual("StudioStageDialoguePairPicker");
  const hint = useId();
  const { cast: { actors, slots, pair, stale }, selection, choose } = dialoguePair;
  if (!actors.length || (actors.length === 1 && !stale)) return null;
  const controls = actors.length > 2 || stale;
  const reason = stale
    ? bt("인물이 바뀌었어요. 빈자리에 대화할 인물을 골라 주세요.", "The cast changed. Select the missing actor.")
    : !arrange ? null
      : pair.some(({ status }) => status === "unavailable")
        ? bt("불러오지 못한 인물의 파일을 확인해 주세요.", "Check the file of the unavailable actor.")
        : pair.some(({ status }) => status === "loading")
          ? bt("인물을 불러오면 정렬할 수 있어요.", "Wait until the actors load to align them.")
          : pair.some(actor => actor.locked)
            ? bt("두 인물의 잠금을 풀어야 정렬할 수 있어요.", "Unlock both actors to align them.")
            : pair.some(actor => actor.previewOnly)
              ? bt("참고용 인물은 원고에 연결한 뒤 정렬해 주세요.", "Link reference actors to the page before aligning them.")
              : null;
  if (!arrange && !controls) return null;
  const names = new Map<string, number>();
  const options = actors.map(actor => {
    const count = (names.get(actor.label) ?? 0) + 1;
    names.set(actor.label, count);
    const source = actor.linked ? bt(" · 원고", " · Linked") : "";
    const status = actor.status === "unavailable" ? bt(" · 불러오기 실패", " · Unavailable")
      : actor.status === "loading" ? bt(" · 준비 중", " · Loading")
        : actor.locked ? bt(" · 잠김", " · Locked") : "";
    return { key: actor.key, label: actor.label + (count > 1 ? " " + count : "") + source + status };
  });
  return (
    <div className="my-1.5 grid min-w-0 gap-1.5 text-xs text-fg-2 [word-break:keep-all]">
      {controls ? (
        <fieldset className="grid min-w-0 grid-cols-2 gap-1.5">
          <legend className="mb-1 font-semibold text-fg">{bt("대화할 인물", "Dialogue pair")}</legend>
          {([0, 1] as const).map(index => {
            const other = slots[1 - index]?.key ?? "";
            const value = slots[index]?.key ?? "";
            return (
              <select key={index} disabled={busy} aria-describedby={reason ? hint : undefined}
                aria-label={index === 0 ? bt("첫 번째 대화 인물", "First dialogue actor") : bt("두 번째 대화 인물", "Second dialogue actor")}
                className={"min-h-11 w-full min-w-0 truncate rounded-lg border border-line bg-card px-2 text-sm font-semibold text-fg " + STUDIO_FOCUS_RING}
                value={value} title={options.find(option => option.key === value)?.label}
                onChange={event => {
                  const key = event.currentTarget.value;
                  if (!busy && key !== other) choose(key === "auto" ? undefined : index === 0 ? [key, other] : [other, key]);
                }}>
                {!value && <option value="" disabled>{bt("인물 선택", "Choose actor")}</option>}
                {options.map(option => (
                  <option key={option.key} value={option.key} disabled={option.key === other}>{option.label}</option>
                ))}
                {selection && <option value="auto">{bt("장면 선택 따르기", "Follow scene selection")}</option>}
              </select>
            );
          })}
        </fieldset>
      ) : (
        <p className="text-center font-medium [overflow-wrap:anywhere]">{options.map(option => option.label).join(" · ")}</p>
      )}
      {reason && <p id={hint} role="status">{reason}</p>}
    </div>
  );
}
