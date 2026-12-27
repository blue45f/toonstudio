/**
 * 웹소설 검수 보조 패널 (lazyRetry 전용).
 *
 * `proofread-polish`(교정·윤문) 또는 `continuity-check`(설정·연속성 검수) 단계가
 * 켜진 프로젝트의 검수 화면에만 지연 로드한다. 기존 온디바이스 규칙 기반 문장 교정기
 * (`StudioWritingPolishPanel`, ₩0)와 스토리월드 개연성 점검(`/studio/storyworld?view=plausibility`)을
 * 재사용해 편집자가 원고 문장과 설정 모순을 한곳에서 확인할 수 있게 한다.
 */
import { BookOpenText, ExternalLink, FileCheck2, ShieldCheck } from "lucide-react";
import { Suspense, useId, useState } from "react";
import { Link } from "react-router-dom";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const LazyStudioWritingPolishPanel = lazyRetry(
  () => import("../writing-polish/StudioWritingPolishPanel").then((module) => ({ default: module.StudioWritingPolishPanel })),
  "StudioWritingPolishPanel",
);

export type NovelReviewAssistStep = "proofread-polish" | "continuity-check";

export interface ProductionNovelReviewAssistPanelProps {
  readonly episodeId?: string;
  readonly activeSteps: readonly NovelReviewAssistStep[];
  readonly initialText?: string;
}

export function ProductionNovelReviewAssistPanel({
  episodeId,
  activeSteps,
  initialText = "",
}: ProductionNovelReviewAssistPanelProps) {
  const bt = useBilingual("ProductionNovelReviewAssistPanel");
  const textareaId = useId();
  const [text, setText] = useState(initialText);
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const [expanded, setExpanded] = useState(false);

  const hasPolish = activeSteps.includes("proofread-polish");
  const hasContinuity = activeSteps.includes("continuity-check");

  const copyText = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  };

  return (
    <section
      aria-label={bt("웹소설 검수 보조 도구", "Web novel review tools")}
      data-novel-review-assist="true"
      className="rounded-2xl border border-line bg-panel p-4 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-accent">
            <FileCheck2 className="size-4 shrink-0" aria-hidden="true" />
            <p className="text-xs font-bold tracking-wide">
              {bt("웹소설 검수 보조 · 온디바이스 ₩0", "Web novel review assist · On-device ₩0")}
            </p>
          </div>
          <h3 className="mt-1 text-sm font-bold text-fg">
            {hasPolish && hasContinuity
              ? bt("교정·윤문과 설정·연속성 점검을 함께 열어요", "Open proofreading and continuity checks together")
              : hasPolish
                ? bt("교정·윤문 규칙 점검을 바로 실행해요", "Run rule-based proofreading checks")
                : bt("설정·연속성 점검으로 이동해요", "Jump to continuity checks")}
          </h3>
          <p className="mt-1 text-xs leading-5 text-fg-2">
            {bt(
              "붙여 넣은 원고는 이 기기 안에서만 검사하고 서버로 보내지 않아요. 고친 문장은 복사해서 원고 편집기에 반영해 주세요.",
              "Pasted drafts are checked only on this device and never sent to the server. Copy edited text back to your manuscript editor.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {hasPolish ? (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((current) => !current)}
              className={buttonClass({ variant: expanded ? "solid" : "outline", size: "sm", className: "min-h-11 gap-1.5" })}
            >
              <BookOpenText className="size-4" aria-hidden="true" />
              {expanded
                ? bt("윤문 점검 닫기", "Hide polish check")
                : bt("교정·윤문 열기", "Open polish check")}
            </button>
          ) : null}
          {hasContinuity ? (
            <Link
              to="/studio/storyworld?view=plausibility"
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
            >
              <ShieldCheck className="size-4" aria-hidden="true" />
              {bt("개연성·설정 점검 열기", "Open plausibility check")}
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </div>

      {hasPolish && expanded ? (
        <div className="mt-4 space-y-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={textareaId} className="text-xs font-semibold text-fg-2">
              {episodeId
                ? bt("검수할 회차 본문 (로컬 작업용)", "Episode draft to check (local)")
                : bt("검수할 원고 본문 (로컬 작업용)", "Draft text to check (local)")}
            </label>
            <button
              type="button"
              disabled={!text}
              onClick={() => void copyText()}
              className={cn(buttonClass({ variant: "outline", size: "sm" }), "min-h-11")}
            >
              {copied === "copied"
                ? bt("복사 완료", "Copied")
                : copied === "failed"
                  ? bt("복사 실패 · 직접 선택해 주세요", "Copy failed · Select manually")
                  : bt("고친 본문 복사", "Copy edited draft")}
            </button>
          </div>
          <textarea
            id={textareaId}
            value={text}
            onChange={(event) => {
              setCopied("idle");
              setText(event.target.value);
            }}
            rows={6}
            placeholder={bt(
              "검수할 웹소설 지문과 대사를 붙여 넣으면 겹친 말, 이중 피동, 긴 문장을 온디바이스 규칙으로 찾아요.",
              "Paste web novel prose here to check repeated phrasing, double passives, and long sentences on-device.",
            )}
            className="min-h-32 w-full resize-y rounded-xl border border-line bg-card px-3 py-2 text-sm leading-6 text-fg outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
          />
          <Suspense
            fallback={(
              <p role="status" className="text-xs text-fg-2">
                {bt("교정·윤문 도구를 불러오는 중이에요.", "Loading proofreading tools…")}
              </p>
            )}
          >
            <LazyStudioWritingPolishPanel
              text={text}
              onApplyText={(nextText) => {
                setCopied("idle");
                setText(nextText);
              }}
            />
          </Suspense>
        </div>
      ) : null}
    </section>
  );
}
