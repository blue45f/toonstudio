/** 대사 파일을 넣기 전에 묻는 칸. FDX는 빠지는 구조까지, 다른 형식은 바뀌는 글만 보여 준다. */
import { ArrowRight } from "lucide-react";
import { useId } from "react";

import { cx } from "@/shared/lib/cx";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { frozenStatus2Text } from "../status-i18n/studio-collaboration-publish-status-i18n";
import { resolveStudioDialogueFdxLossDetail } from "../status-i18n/studio-producer-error-i18n-dialogue";

import { dialogueExcerpt, type DialoguePageLike } from "./studio-dialogue-batch";
import { reviewDialogueImport, type PendingDialogueImport } from "./studio-dialogue-import-review";
import type {
  StudioDialogueFdxLossPreview,
  StudioDialogueImportMatchMode,
} from "./studio-dialogue-interchange";

const SHOWN_REWRITES = 5;
const SHOWN_LOSS_ITEMS = 12;

export function StudioDialogueImportReview({
  pages, pending, mode, busy, onCancel, onConfirm,
}: {
  readonly pages: readonly DialoguePageLike[];
  readonly pending: PendingDialogueImport;
  readonly mode: StudioDialogueImportMatchMode;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  const bt = useBilingual("StudioDialogueImportReview");
  const headingId = useId();
  const { lossPreview, document } = pending.parsed;
  const review = reviewDialogueImport(pages, document, mode);
  const { rewrites, filled, locked, missing } = review;
  const nothingToApply = rewrites.length + filled === 0;

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-2 rounded-xl border border-warn/40 bg-warn/10 p-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={headingId} className="text-xs font-bold text-fg">
            {lossPreview
              ? bt("FDX 손실 미리보기", "What FDX leaves out")
              : bt("말풍선 글이 바뀌어요", "This changes your lettering")}
          </h3>
          <p className="mt-0.5 truncate text-xs text-fg-3" title={pending.fileName}>
            {pending.fileName}
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-warn/45 bg-panel/70 px-2 py-0.5 text-xs font-semibold text-fg-2">
          {bt("적용 전 확인", "Check first")}
        </span>
      </div>

      {lossPreview ? <FdxLoss preview={lossPreview} /> : null}

      {rewrites.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {formatI18nTemplate(
              bt(
                "지금 적힌 글 {count}개가 지워지고 파일의 글이 들어가요. 원래 글은 따로 남지 않아요.",
                "The text from the file replaces {count} of your current texts. The current texts are not kept anywhere else.",
              ),
              { count: rewrites.length },
            )}
          </p>
          <ul className="space-y-1 rounded-lg border border-line/70 bg-panel/55 p-1.5">
            {rewrites.slice(0, SHOWN_REWRITES).map((rewrite, index) => (
              <li
                key={`${rewrite.pageId}:${rewrite.elementId}:${index}`}
                className="flex items-start gap-1.5 px-1 py-0.5 text-xs leading-relaxed"
              >
                <span className="shrink-0 tabular-nums text-fg-3">
                  {formatI18nTemplate(bt("{page}쪽", "p. {page}"), { page: rewrite.pageNumber })}
                </span>
                <span className="min-w-0 break-words text-fg-3">{dialogueExcerpt(rewrite.before)}</span>
                <ArrowRight size={12} className="mt-1 shrink-0 text-fg-3" aria-label={bt("바뀐 뒤", "becomes")} />
                <span className="min-w-0 break-words font-semibold text-fg">{dialogueExcerpt(rewrite.after)}</span>
              </li>
            ))}
            {rewrites.length > SHOWN_REWRITES ? (
              <li className="px-1 text-xs text-fg-3">
                {formatI18nTemplate(bt("그 밖에 {count}개", "and {count} more"), {
                  count: rewrites.length - SHOWN_REWRITES,
                })}
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {nothingToApply ? (
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt(
            "이 연결 방식으로는 바뀌는 글이 없어요. 위의 «가져오기 연결»을 바꿔 보세요.",
            "Nothing changes this way. Choose another way to match lines above.",
          )}
        </p>
      ) : null}
      {filled > 0 ? (
        <p className="text-xs leading-relaxed text-fg-3">
          {formatI18nTemplate(bt("빈 말풍선 {count}개에는 새로 넣어요.", "{count} empty balloons get new text."), { count: filled })}
        </p>
      ) : null}
      {locked > 0 ? (
        <p className="text-xs leading-relaxed text-fg-3">
          {formatI18nTemplate(bt("잠긴 글 {count}개는 바꾸지 않아요.", "{count} locked texts stay as they are."), { count: locked })}
        </p>
      ) : null}
      {missing > 0 ? (
        <p className="text-xs leading-relaxed text-fg-3">
          {formatI18nTemplate(
            bt("들어갈 말풍선을 찾지 못한 대사 {count}개는 넣지 않아요.", "{count} lines have no matching balloon and are skipped."),
            { count: missing },
          )}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
        >
          {bt("취소", "Cancel")}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy || nothingToApply}
          className="min-h-11 rounded-lg bg-accent px-2 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? bt("적용 중", "Applying") : bt("확인하고 적용", "Apply")}
        </button>
      </div>
      <p className="text-xs leading-relaxed">
        {bt(
          "적용하면 문서 기록 하나로 반영되고, 실행 취소 한 번으로 되돌릴 수 있어요.",
          "This goes in as one change, so a single undo brings the old text back.",
        )}
      </p>
    </section>
  );
}

function FdxLoss({ preview }: { readonly preview: StudioDialogueFdxLossPreview }) {
  const bt = useBilingual("StudioDialogueImportReview");
  const leftOut = preview.items.filter((item) => item.disposition !== "mapped");
  const totals: readonly (readonly [string, number])[] = [
    [bt("원본 문단", "Paragraphs"), preview.sourceParagraphs],
    [bt("가져올 대사", "Lines to import"), preview.emittedCues],
    [bt("문맥만 사용", "Context only"), preview.contextOnlyElements],
    [bt("제외", "Left out"), preview.droppedElements],
  ];

  return (
    <>
      <dl className="grid grid-cols-2 gap-1 text-xs sm:grid-cols-4">
        {totals.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-line/70 bg-panel/65 px-2 py-1.5">
            <dt>{label}</dt>
            <dd className="mt-0.5 font-bold tabular-nums text-fg">{value}</dd>
          </div>
        ))}
      </dl>

      {leftOut.length > 0 ? (
        <div className="max-h-36 space-y-1 overflow-y-auto overscroll-contain rounded-lg border border-line/70 bg-panel/55 p-1.5">
          {leftOut.slice(0, SHOWN_LOSS_ITEMS).map((item) => (
            <div
              key={`${item.sourceIndex}:${item.sourceType}`}
              className="rounded-md px-1.5 py-1 text-xs leading-relaxed text-fg-3"
            >
              <div className="flex items-center gap-1.5">
                <span
                  className={cx(
                    "shrink-0 rounded-full border px-1.5 py-0.5 text-xs font-semibold",
                    item.disposition === "dropped"
                      ? "border-bad/35 bg-bad/10 text-bad"
                      : "border-warn/35 bg-warn/10 text-fg-2",
                  )}
                >
                  {item.disposition === "dropped" ? bt("제외", "Left out") : bt("문맥", "Context")}
                </span>
                <strong className="min-w-0 truncate text-fg-2">
                  {item.sourceType} · {item.preview}
                </strong>
              </div>
              <p className="mt-0.5 pl-1">{resolveStudioDialogueFdxLossDetail(item.detail)}</p>
            </div>
          ))}
          {leftOut.length > SHOWN_LOSS_ITEMS ? (
            <p className="px-1.5 py-1 text-xs">
              {formatI18nTemplate(
                bt("나머지 {count}개 항목은 요약 수치에 들어 있어요.", "The other {count} items are counted in the totals."),
                { count: leftOut.length - SHOWN_LOSS_ITEMS },
              )}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="rounded-lg border border-good/35 bg-good/10 px-2 py-1.5 text-xs text-good">
          {frozenStatus2Text("studio.frozenStatus2.dialogue.noExcludedParagraphs", "지원 범위 밖에서 제외되는 문단이 없어요.")}
        </p>
      )}

      {preview.truncated ? (
        <p className="text-xs leading-relaxed text-warn">
          {bt(
            "파일이 너무 커서 상세 목록은 안전 한도에 맞춰 줄였어요. 위 합계에는 전체 분석 결과가 반영돼 있어요.",
            "The file is very large, so the list is shortened. The totals above cover the whole file.",
          )}
        </p>
      ) : null}
    </>
  );
}
