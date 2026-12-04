import {
  ChevronRight,
  Clapperboard,
  Copy,
  FileText,
  LogIn,
  RotateCcw,
  WandSparkles,
} from "lucide-react";

import type { UserAiTextKeyOrder } from "@/shared/ai/user-ai-store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import type { AiDirectorSuggestion } from "./ai-creative-director";
import type { LocalSmartCoachBrief } from "./ai-creative-director-local-coach";
import { parseDirectorAnswer, type DirectorInline } from "./director-answer-format";

function InlineText({ parts }: { readonly parts: readonly DirectorInline[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.strong ? (
          <strong key={index} className="font-bold text-fg">
            {part.text}
          </strong>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** 답변의 제목·목록·굵게만 화면 요소로 바꾼다. HTML은 해석하지 않는다. */
export function DirectorAnswerBody({ content }: { readonly content: string }) {
  const blocks = parseDirectorAnswer(content);
  return (
    <div className="mt-3 max-h-[28rem] space-y-2.5 overflow-y-auto overscroll-contain break-words rounded-xl bg-panel/70 p-4 text-sm leading-7 text-fg-2">
      {blocks.map((block, index) => {
        if (block.kind === "heading") {
          return (
            <h4 key={index} className="pt-1 text-sm font-extrabold text-fg first:pt-0">
              <InlineText parts={block.inline} />
            </h4>
          );
        }
        if (block.kind === "list") {
          const ListTag = block.ordered ? "ol" : "ul";
          return (
            <ListTag
              key={index}
              className={cn(
                "space-y-1 pl-5",
                block.ordered ? "list-decimal" : "list-disc marker:text-accent",
              )}
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <InlineText parts={item} />
                </li>
              ))}
            </ListTag>
          );
        }
        return (
          <p key={index}>
            <InlineText parts={block.inline} />
          </p>
        );
      })}
    </div>
  );
}

export function DirectorStatusBadge({
  availability,
  keyOrder,
  model,
}: {
  readonly availability: string;
  readonly keyOrder: UserAiTextKeyOrder;
  readonly model: string;
}) {
  const bt = useBilingual("AiCreativeDirectorPanel.status");
  const label =
    availability === "server"
      ? keyOrder === "fixed"
        ? bt("고정: 내 키", "Fixed: your key")
        : keyOrder === "first"
          ? bt("내 키 먼저 사용", "Your key first")
          : bt("ToonStudio AI 연결됨", "ToonStudio AI connected")
      : availability === "personal"
        ? bt("내 키로 요청", "Using your key")
        : availability === "login"
          ? bt("로그인하면 사용 가능", "Sign in to use")
          : availability === "checking"
            ? bt("연결 확인 중", "Checking connection")
            : bt("AI 연결 필요", "AI not connected");
  const ready = availability === "server" || availability === "personal";
  return (
    <span
      title={model || undefined}
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-bold",
        ready
          ? "border-good/45 bg-good/12 text-fg"
          : availability === "checking"
            ? "border-line bg-raised text-fg-2"
            : "border-warn/45 bg-warn/12 text-fg",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-2 rounded-full",
          ready ? "bg-good" : availability === "checking" ? "bg-fg-3" : "bg-warn",
        )}
      />
      {label}
    </span>
  );
}

export function DirectorUnavailableNotice({
  state,
  suggestion,
  localCoachBusy,
  onRunLocalCoach,
  onRetry,
}: {
  readonly state: "login" | "unavailable";
  readonly suggestion: AiDirectorSuggestion;
  readonly localCoachBusy: boolean;
  readonly onRunLocalCoach: () => void;
  readonly onRetry: () => void;
}) {
  const bt = useBilingual("AiCreativeDirectorPanel.unavailable");
  return (
    <div role="status" className="mt-4 rounded-2xl border border-warn/40 bg-warn/10 p-4 text-sm leading-6">
      <p className="font-extrabold text-fg">
        {state === "login"
          ? bt("로그인하면 자동 무료 AI로 바로 요청할 수 있어요.", "Sign in to ask with the free AI pool.")
          : bt(
              "지금은 AI 연결이 준비되지 않아 요청을 보낼 수 없어요.",
              "AI isn't connected, so requests can't be sent right now.",
            )}
      </p>
      <p className="mt-1 text-xs leading-5 text-fg-2">
        {state === "login"
          ? bt(
              "로그인하지 않으려면 AI 설정에서 개인 무료 API 키를 연결하거나, ₩0 로컬 스마트 코치로 즉시 초안을 잡아 보세요.",
              "Prefer not to sign in? Connect a personal free API key in AI settings, or run the free local smart coach right away.",
            )
          : bt(
              "자동 무료 AI 서버에 연결하지 못했고 연결된 개인 무료 키도 없어요. 클라우드 답변을 위장하지 않고 로컬 스마트 코치나 전용 도구로 바로 이어갈 수 있어요.",
              "We couldn't reach the free AI server and no personal free key is connected. Run the local smart coach or open the dedicated studio tool.",
            )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {state === "login" ? (
          <Link
            href="/auth/login"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-extrabold text-on-accent"
          >
            <LogIn size={14} aria-hidden="true" />
            {bt("로그인", "Sign in")}
          </Link>
        ) : null}
        <button
          type="button"
          disabled={localCoachBusy}
          data-testid="luna-local-smart-coach-btn"
          onClick={onRunLocalCoach}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent bg-accent-soft px-3 text-xs font-bold text-accent hover:bg-raised disabled:opacity-50"
        >
          <WandSparkles size={14} aria-hidden="true" />
          {localCoachBusy
            ? bt("로컬 코치 분석 중…", "Analyzing locally…")
            : bt("₩0 로컬 스마트 코치 실행", "Run Free Local Coach")}
        </button>
        <Link
          href="/settings/ai"
          className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg-2 hover:text-fg"
        >
          {bt("내 무료 키 연결", "Connect a free key")}
        </Link>
        <Link
          href={suggestion.tool.href}
          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-accent/40 bg-card px-3 text-xs font-bold text-accent hover:bg-accent-soft"
        >
          {bt(suggestion.tool.label.ko, suggestion.tool.label.en)}
          <ChevronRight size={14} aria-hidden="true" />
        </Link>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
        >
          <RotateCcw size={14} aria-hidden="true" />
          {bt("연결 다시 확인", "Check again")}
        </button>
      </div>
    </div>
  );
}

export function DirectorLocalCoachResultCard({
  brief,
  onCopy,
  onHandoffStoryLab,
  onHandoffContiStudio,
}: {
  readonly brief: LocalSmartCoachBrief;
  readonly onCopy: (markdown: string) => void;
  readonly onHandoffStoryLab: (markdown: string) => void;
  readonly onHandoffContiStudio: (markdown: string) => void;
}) {
  const bt = useBilingual("AiCreativeDirectorPanel");
  return (
    <article
      data-testid="luna-local-coach-result"
      aria-label={bt("로컬 스마트 코치 초안", "Local smart coach draft")}
      className="mt-4 rounded-2xl border border-line bg-card p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-block rounded-full border border-accent/35 bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">
            {bt("로컬 스마트 코치 · ₩0 오프라인 즉시 분석", "Local Smart Coach · Free Offline Brief")}
          </span>
          <h3 className="mt-1.5 text-sm font-bold text-fg">{brief.headline}</h3>
        </div>
      </header>
      <ul className="mt-2.5 space-y-1.5 rounded-xl bg-panel/70 p-3 text-xs leading-5 text-fg-2">
        {brief.bullets.map((line, idx) => (
          <li key={idx}>• {line}</li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onCopy(brief.markdown)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-bold text-fg-2 hover:text-fg"
        >
          <Copy size={14} aria-hidden="true" />
          {bt("브리프 복사", "Copy brief")}
        </button>
        <button
          type="button"
          data-testid="luna-local-handoff-storylab-btn"
          onClick={() => onHandoffStoryLab(brief.markdown)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg hover:border-accent/50"
        >
          <FileText size={14} aria-hidden="true" />
          {bt("스토리 연구실에 채우기", "Send to Story Lab")}
        </button>
        <button
          type="button"
          data-testid="luna-local-handoff-conti-studio-btn"
          onClick={() => onHandoffContiStudio(brief.markdown)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-bold text-on-accent hover:opacity-90"
        >
          <Clapperboard size={14} aria-hidden="true" />
          {bt("6컷 콘티 프로젝트로 열기", "Open as 6-Panel Conti")}
        </button>
      </div>
    </article>
  );
}
