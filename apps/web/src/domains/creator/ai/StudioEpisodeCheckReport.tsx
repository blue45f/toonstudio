import type { ReactElement } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { findDialogueCut, readScriptNotes, replaceCutDialogue } from "./assist/script-cut-lines";

import type { EpisodeCheckCard, EpisodeCheckDetail, EpisodeCheckReport } from "./assist/assist-webtoon-episodic-doctor";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface ReportActions {
  /** 지금 대본. 이미 넣은 메모와 대사를 가리고, 고쳐 쓴 대사가 들어갈 컷을 찾는 데 쓴다. */
  readonly script: string;
  readonly onAppendNote: (note: string) => void;
  readonly onReplaceDialogue: (cutNumber: number, line: string) => void;
}

/** 누른 뒤에도 초점이 남도록 disabled 대신 aria-disabled로 끝난 일을 나타낸다. */
function ScriptButton({ done, label, describedBy, onClick }: {
  readonly done: boolean;
  readonly label: string;
  /** 같은 단추가 여럿일 때 무엇을 넣는 단추인지 이름 앞에 붙이는 말. */
  readonly describedBy?: string;
  readonly onClick: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      aria-disabled={done}
      aria-label={describedBy ? `${describedBy}: ${label}` : undefined}
      onClick={done ? undefined : onClick}
      className={cn(
        "inline-flex min-h-11 items-center self-start rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg-2",
        done ? "cursor-default opacity-70" : "hover:bg-raised hover:text-fg",
        STUDIO_EASE,
        STUDIO_FOCUS_RING,
      )}
    >
      {label}
    </button>
  );
}

function Details({ details }: { readonly details: readonly EpisodeCheckDetail[] }): ReactElement | null {
  const bt = useBilingual("StudioEpisodeCheckReport");
  if (details.length === 0) return null;
  return (
    <dl className="flex flex-wrap gap-x-3 gap-y-0.5 leading-relaxed">
      {details.map(({ label, text }) => (
        <div key={label[0]}>
          <dt className="inline font-semibold text-fg">{bt(...label)}: </dt>
          <dd className="inline text-fg-2">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function Card({ card, script, onAppendNote, onReplaceDialogue }: ReportActions & { readonly card: EpisodeCheckCard }): ReactElement {
  const bt = useBilingual("StudioEpisodeCheckReport");
  const nameCut = (cut: number) => bt("컷 {cut}", "Cut {cut}").replace("{cut}", String(cut));
  const { rewrites, originalLine = "", stageLine } = card;
  // 한 대사를 바꾼 뒤에도 다른 표현으로 다시 바꿀 수 있도록 고쳐 쓴 대사로도 컷을 찾는다.
  const dialogueCut = rewrites ? findDialogueCut(script, [originalLine, ...rewrites.map(({ text }) => text)], card.cutNumber) : null;
  const cut = nameCut(dialogueCut ?? card.cutNumber);
  const place = card.previousCutNumber ? `${nameCut(card.previousCutNumber)} → ${cut}` : cut;
  const note = stageLine ? `[${place}] ${stageLine}` : "";
  const isNoteAdded = readScriptNotes(script).includes(note);

  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-line bg-panel/80 p-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <strong className="text-fg">{card.speaker ? `${place} · ${card.speaker}` : place}</strong>
        {card.tag ? <span className="rounded border border-line bg-raised px-1.5 py-0.5 text-fg-2">{bt(...card.tag)}</span> : null}
      </div>
      {originalLine ? <p className="border-l-2 border-line pl-2 text-fg-2">“{originalLine}”</p> : null}
      <Details details={card.details} />
      {rewrites ? (
        <ul className="flex flex-col gap-1.5">
          {rewrites.map(({ label, text }) => {
            const isUsed = dialogueCut !== null && replaceCutDialogue(script, dialogueCut, text) === script;
            return (
              <li key={label[0]} className="flex flex-col gap-1 rounded-lg bg-raised p-2">
                <p><span className="font-semibold text-fg">{bt(...label)}: </span>“{text}”</p>
                {dialogueCut === null ? null : (
                  <ScriptButton
                    done={isUsed}
                    describedBy={bt(...label)}
                    label={isUsed ? bt("대본에 넣었어요", "In the script") : bt("이 대사로 바꾸기", "Use this line")}
                    onClick={() => onReplaceDialogue(dialogueCut, text)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {rewrites && dialogueCut === null ? (
        <p className="text-fg-2">
          {bt(
            "지금 대본에서 이 대사를 찾지 못했어요. 필요하면 고쳐 쓴 대사를 직접 옮겨 주세요.",
            "This line is not in the current script. Copy a rewrite by hand if you still need it.",
          )}
        </p>
      ) : null}
      {note ? (
        <>
          <p className="text-fg-2"><span className="font-semibold text-fg">{bt("할 일", "To do")}: </span>{stageLine}</p>
          <ScriptButton
            done={isNoteAdded}
            label={isNoteAdded ? bt("대본에 메모로 넣었어요", "Added to the script") : bt("대본에 메모로 넣기", "Add to script as a note")}
            onClick={() => onAppendNote(note)}
          />
        </>
      ) : null}
    </li>
  );
}

/** 연재 점검 한 항목의 AI 결과: 요약, 화 전체에 걸리는 값, 손볼 컷. */
export function StudioEpisodeCheckReport({ report, ...actions }: ReportActions & { readonly report: EpisodeCheckReport }): ReactElement {
  const bt = useBilingual("StudioEpisodeCheckReport");
  return (
    <div className="flex flex-col gap-2">
      {report.summary ? <p className="font-semibold leading-relaxed text-fg">{report.summary}</p> : null}
      <Details details={report.details} />
      {report.cards.length > 0 ? (
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {report.cards.map((card, index) => <Card key={index} card={card} {...actions} />)}
        </ul>
      ) : (
        <p className="text-fg-2">{bt("AI 답에 손볼 컷이 없어요.", "The AI reply picked no cuts.")}</p>
      )}
    </div>
  );
}
