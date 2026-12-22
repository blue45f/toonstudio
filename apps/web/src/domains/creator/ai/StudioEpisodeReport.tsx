import type { ReactElement } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { CUT_CAMERA_ANGLE_LABELS, CUT_SHOT_SCALE_LABELS } from "../assistant/webtoon-cut-vocabulary";

import { AssistCopyStatus } from "./assist/AssistCopyStatus";
import { findSceneCut, hasCutDirection, type CutDirection } from "./assist/script-cut-directions";
import { findDialogueCut, readScriptCuts, readScriptNotes, replaceCutDialogue } from "./assist/script-cut-lines";
import { useCopyFeedback } from "./assist/use-copy-feedback";

import type { EpisodeCard, EpisodeColor, EpisodeCopy, EpisodeDetail, EpisodeReport } from "./assist/episode-ai-task";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface ReportActions {
  /** 지금 대본. 이미 넣은 글을 가리고, 고쳐 쓴 대사나 연출이 들어갈 컷을 찾는 데 쓴다. */
  readonly script: string;
  readonly onAppendNote: (note: string) => void;
  readonly onAppendCut: (cut: string) => void;
  readonly onReplaceDialogue: (cutNumber: number, line: string) => void;
  readonly onDirectCut: (cutNumber: number, direction: CutDirection) => void;
}

/** 누른 뒤에도 초점이 남도록 disabled 대신 aria-disabled로 끝난 일을 나타낸다. */
function CardButton({ done = false, label, describedBy, onClick }: {
  readonly done?: boolean;
  readonly label: string;
  /** 같은 단추가 여럿일 때 무엇에 쓰는 단추인지 이름 앞에 붙이는 말. */
  readonly describedBy?: string;
  readonly onClick: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      aria-disabled={done || undefined}
      aria-label={describedBy ? `${describedBy}: ${label}` : undefined}
      onClick={done ? undefined : onClick}
      className={cn(
        "inline-flex min-h-11 items-center self-start rounded-lg border border-line bg-panel px-[12px] text-xs font-semibold text-fg-2",
        done ? "cursor-default opacity-70" : "hover:bg-raised hover:text-fg",
        STUDIO_EASE,
        STUDIO_FOCUS_RING,
      )}
    >
      {label}
    </button>
  );
}

function Details({ details }: { readonly details: readonly EpisodeDetail[] }): ReactElement | null {
  const bt = useBilingual("StudioEpisodeReport");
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

/** 그대로 복사해 쓸 글과 복사 단추. */
function CopyText({ text, title }: { readonly text: string; readonly title: string }): ReactElement {
  const bt = useBilingual("StudioEpisodeReport");
  const { canCopy, copy, copied, failed } = useCopyFeedback<"text">();
  return (
    <>
      <p className="whitespace-pre-line rounded-lg bg-raised px-[8px] py-2 leading-relaxed text-fg">{text}</p>
      {canCopy ? (
        <CardButton describedBy={title} label={copied ? bt("복사했어요", "Copied") : bt("복사하기", "Copy")} onClick={() => copy("text", text)} />
      ) : null}
      <AssistCopyStatus copied={copied !== null} failed={failed} />
    </>
  );
}

/** 누르면 색 코드를 복사하는 색 견본. */
function Swatches({ colors, title }: { readonly colors: readonly EpisodeColor[]; readonly title: string }): ReactElement {
  const bt = useBilingual("StudioEpisodeReport");
  const { canCopy, copy, copied, failed } = useCopyFeedback<string>();
  return (
    <div className="flex flex-wrap gap-1.5">
      {colors.map(({ label, hex }) => {
        const color = `${bt(...label)} ${hex}`;
        const content = (
          <>
            <span aria-hidden className="size-5 shrink-0 rounded border border-line" style={{ backgroundColor: hex }} />
            {copied === label[0] ? bt("복사했어요", "Copied") : <><span>{bt(...label)}</span><span>{hex}</span></>}
          </>
        );
        // 글자를 크게 키운 좁은 화면에서는 견본, 이름, 색 코드를 줄을 나눠 놓는다. 한 줄에 두면 코드가 한 글자씩 끊긴다.
        const look = "inline-flex min-h-11 flex-wrap items-center gap-x-1.5 rounded-lg border border-line bg-panel px-2 py-1 text-left text-fg-2";
        return canCopy ? (
          <button
            key={label[0]}
            type="button"
            aria-label={`${title}: ${color} ${bt("복사하기", "Copy")}`}
            onClick={() => copy(label[0], hex)}
            className={cn(look, "hover:bg-raised hover:text-fg", STUDIO_EASE, STUDIO_FOCUS_RING)}
          >
            {content}
          </button>
        ) : <span key={label[0]} className={look}>{content}</span>;
      })}
      <AssistCopyStatus copied={copied !== null} failed={failed} />
    </div>
  );
}

function Card({ card, script, onAppendNote, onAppendCut, onReplaceDialogue, onDirectCut }: ReportActions & { readonly card: EpisodeCard }): ReactElement {
  const bt = useBilingual("StudioEpisodeReport");
  const nameCut = (cut: number) => bt("컷 {cut}", "Cut {cut}").replace("{cut}", String(cut));
  const { cutNumber = 0, previousCutNumber, name, tag, text, newCut, colors = [], direction, sceneId = "", rewrites, originalLine = "", stageLine } = card;
  // 한 대사를 바꾼 뒤에도 다른 표현으로 다시 바꿀 수 있도록 고쳐 쓴 대사로도 컷을 찾는다.
  const dialogueCut = rewrites ? findDialogueCut(script, [originalLine, ...rewrites.map((rewrite) => rewrite.text)], cutNumber) : null;
  const directedCut = direction ? findSceneCut(script, sceneId, cutNumber) : null;
  const isDirected = direction && directedCut !== null ? hasCutDirection(script, directedCut, direction) : false;
  const directionText = direction?.kind === "shot"
    ? [CUT_SHOT_SCALE_LABELS[direction.shotScale], CUT_CAMERA_ANGLE_LABELS[direction.cameraAngle]].map(({ ko, en }) => bt(ko, en)).join(" · ")
    : direction?.text ?? "";
  const cut = cutNumber ? nameCut(dialogueCut ?? directedCut ?? cutNumber) : "";
  const place = previousCutNumber ? `${nameCut(previousCutNumber)} → ${cut}` : cut;
  const heading = [place, name].filter(Boolean).join(" · ");
  const tagText = tag ? bt(...tag) : directionText;
  const note = stageLine ? `[${place}] ${stageLine}` : "";
  const isNoteAdded = readScriptNotes(script).includes(note);
  const isCutAdded = newCut ? readScriptCuts(script).includes(newCut) : false;

  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-line bg-panel/80 px-[8px] py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <strong className="text-fg">{heading || tagText}</strong>
        {heading && tagText ? <span className="rounded border border-line bg-raised px-1.5 py-0.5 text-fg-2">{tagText}</span> : null}
      </div>
      {originalLine ? <p className="border-l-2 border-line pl-2 text-fg-2">“{originalLine}”</p> : null}
      {text ? <CopyText text={text} title={heading || tagText} /> : null}
      {newCut ? <p className="rounded-lg bg-raised px-[8px] py-2 leading-relaxed text-fg">{newCut}</p> : null}
      {colors.length > 0 ? <Swatches colors={colors} title={heading} /> : null}
      <Details details={card.details} />
      {direction && directedCut !== null ? (
        <CardButton
          done={isDirected}
          describedBy={`${heading} · ${directionText}`}
          label={isDirected ? bt("이 컷에 넣었어요", "In this cut") : bt("이 컷에 넣기", "Use in this cut")}
          onClick={() => onDirectCut(directedCut, direction)}
        />
      ) : null}
      {direction && directedCut === null ? (
        <p className="text-fg-2">
          {bt(
            "지금 대본에서 이 컷을 찾지 못했어요. 필요하면 대본에 직접 적어 주세요.",
            "This cut is not in the current script. Type it in by hand if you still need it.",
          )}
        </p>
      ) : null}
      {newCut ? (
        <CardButton
          done={isCutAdded}
          describedBy={[heading, tagText].filter(Boolean).join(" · ")}
          label={isCutAdded ? bt("대본에 넣었어요", "In the script") : bt("대본 끝에 넣기", "Add to the end of the script")}
          onClick={() => onAppendCut(newCut)}
        />
      ) : null}
      {rewrites ? (
        <ul className="flex flex-col gap-1.5">
          {rewrites.map((rewrite) => {
            const isUsed = dialogueCut !== null && replaceCutDialogue(script, dialogueCut, rewrite.text) === script;
            return (
              <li key={rewrite.label[0]} className="flex flex-col gap-1 rounded-lg bg-raised px-[8px] py-2">
                <p><span className="font-semibold text-fg">{bt(...rewrite.label)}: </span>“{rewrite.text}”</p>
                {dialogueCut === null ? null : (
                  <CardButton
                    done={isUsed}
                    describedBy={bt(...rewrite.label)}
                    label={isUsed ? bt("대본에 넣었어요", "In the script") : bt("이 대사로 바꾸기", "Use this line")}
                    onClick={() => onReplaceDialogue(dialogueCut, rewrite.text)}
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
          <CardButton
            done={isNoteAdded}
            label={isNoteAdded ? bt("대본에 메모로 넣었어요", "Added to the script") : bt("대본에 메모로 넣기", "Add to script as a note")}
            onClick={() => onAppendNote(note)}
          />
        </>
      ) : null}
    </li>
  );
}

/** 대본을 읽은 AI의 답: 요약, 화 전체에 걸리는 값, 컷이나 글마다 하나씩 둔 카드. */
export function StudioEpisodeReport({ report, noCards, ...actions }: ReportActions & {
  readonly report: EpisodeReport;
  readonly noCards: EpisodeCopy;
}): ReactElement {
  const bt = useBilingual("StudioEpisodeReport");
  return (
    <div className="flex flex-col gap-2">
      {report.summary ? <p className="font-semibold leading-relaxed text-fg">{report.summary}</p> : null}
      <Details details={report.details} />
      {report.cards.length > 0 ? (
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {report.cards.map((card, index) => <Card key={index} card={card} {...actions} />)}
        </ul>
      ) : (
        <p className="text-fg-2">{bt(...noCards)}</p>
      )}
    </div>
  );
}
