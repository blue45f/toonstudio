/**
 * 대사를 말투별로 나눠 보여 주는 목록.
 *
 * 점수를 매기지 않는다. 말풍선에는 누가 말했는지가 적혀 있지 않아 "일관성 몇 점"은 뜻이 없고,
 * 작가에게 쓸모 있는 건 어느 대사가 존댓말이고 어느 말풍선에 두 말투가 섞였는지다.
 */
import { ChevronRight } from "lucide-react";
import { useId, useMemo, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { DialogueBatchItem } from "./studio-dialogue-batch";
import { analyzeDialogueRegister, type DialogueRegisterGroup, type DialogueRegisterLine } from "./studio-dialogue-register";

const GROUPS: readonly DialogueRegisterGroup[] = ["polite", "casual", "old", "unknown"];

const ROW =
  "flex min-h-11 w-full flex-col items-start justify-center gap-0.5 rounded-lg px-2 py-1.5 text-left text-xs text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

export function StudioDialogueRegisterSection({ items, onSelectElement, showPage = true }: {
  readonly items: readonly DialogueBatchItem[];
  readonly onSelectElement: (pageId: string, elementId: string) => void;
  /** 대사가 원고 페이지에 놓인 것이 아니면(번역 목록 등) 끈다. */
  readonly showPage?: boolean;
}): ReactElement {
  const bt = useBilingual("StudioDialogueRegisterSection");
  const mixedId = useId();
  const report = useMemo(() => analyzeDialogueRegister(items), [items]);

  const labels: Readonly<Record<DialogueRegisterGroup, string>> = {
    polite: bt("존댓말", "Polite speech"),
    casual: bt("반말 (‘-다’로 끝나는 말 포함)", "Casual speech (including plain “da” endings)"),
    old: bt("예스러운 말투", "Old-fashioned speech"),
    unknown: bt("말끝만으로 알 수 없는 말", "Can't tell from the ending"),
  };
  const shortLabels = { polite: labels.polite, casual: bt("반말", "Casual speech"), old: labels.old };

  const page = (line: DialogueRegisterLine) =>
    showPage ? (
      <span className="tabular-nums text-fg-3">{bt("{page}페이지", "Page {page}").replace("{page}", String(line.pageIndex + 1))}</span>
    ) : null;

  if (report.lines.length === 0) {
    return (
      <p className="text-xs leading-relaxed text-fg-3">
        {bt(
          "아직 대사가 없어요. 말풍선에 글을 넣으면 말투별로 나눠 보여 드려요.",
          "No dialogue yet. Add text to a bubble and its lines are sorted by speech style here.",
        )}
      </p>
    );
  }

  return (
    <div className="space-y-2 text-xs [overflow-wrap:anywhere] [word-break:keep-all]">
      <p className="leading-relaxed text-fg-3">
        {bt(
          "말끝을 보고 나눴어요. 누가 말했는지는 알 수 없으니, 인물마다 말투가 다르면 여러 묶음이 나오는 게 당연해요. 대사를 누르면 그 말풍선으로 가요.",
          "Sorted by how each line ends. Bubbles don't record who is speaking, so several groups are normal when characters talk differently. Select a line to go to its bubble.",
        )}
      </p>

      {report.mixed.length > 0 ? (
        <section aria-labelledby={mixedId} className="space-y-1 rounded-lg border border-line bg-card p-2">
          <h4 id={mixedId} className="font-semibold text-warn">
            {bt("한 말풍선에 존댓말과 반말이 함께 있는 대사 {count}개", "Bubbles that mix polite and casual speech: {count}")
              .replace("{count}", String(report.mixed.length))}
          </h4>
          <p className="leading-relaxed text-fg-3">{bt("일부러 섞은 대사라면 그대로 두세요.", "If the mix is on purpose, leave it as it is.")}</p>
          <ul>
            {report.mixed.map((line) => (
              <li key={`${line.pageId}:${line.id}`}>
                <button type="button" className={ROW} onClick={() => onSelectElement(line.pageId, line.id)}>
                  {page(line)}
                  {line.sentences.map((sentence, index) =>
                    sentence.group === "unknown" ? null : (
                      <span key={index}>
                        <span className="mr-1.5 text-fg-3">{shortLabels[sentence.group]}</span>
                        <span lang="ko" className="text-fg">{sentence.text}</span>
                      </span>
                    ),
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="leading-relaxed text-fg-2">
          {bt("한 말풍선 안에서 존댓말과 반말이 섞인 대사는 없어요.", "No bubble mixes polite and casual speech.")}
        </p>
      )}

      {GROUPS.filter((group) => report.counts[group] > 0).map((group) => (
        <details key={group} className="group rounded-lg border border-line bg-card">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 font-semibold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <ChevronRight size={14} className="shrink-0 text-fg-3 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
            <span className="min-w-0 flex-1">{labels[group]}</span>
            <span className="shrink-0 tabular-nums text-fg-3">{report.counts[group]}</span>
          </summary>
          {group === "unknown" ? (
            <p className="px-2 pb-1 leading-relaxed text-fg-3">
              {bt("이름만 부르는 말, 소리, 한글이 아닌 대사가 여기 모여요.", "Names called out, sounds and lines that aren't in Korean are collected here.")}
            </p>
          ) : null}
          <ul className="px-1 pb-1">
            {report.lines.filter((line) => line.group === group).map((line) => (
              <li key={`${line.pageId}:${line.id}`}>
                <button type="button" className={ROW} onClick={() => onSelectElement(line.pageId, line.id)}>
                  {page(line)}
                  <span lang="ko" className="text-fg">{line.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}
