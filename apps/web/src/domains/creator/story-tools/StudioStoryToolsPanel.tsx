import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { reviewStudioComicStoryText, StudioComicDraftReviewError, type StudioComicDraftApplyMode } from "../ai/studio-comic-draft-review";
import type { StudioAiComicDirectorSessionDocument } from "../ai/studio-ai-comic-director-session";
import { StudioStoryToolsWorkspace, type InitialStoryTool } from "./StudioStoryToolsPage";
import { createStoryToolRuntime } from "./story-tool-runtime";
import type { StoryToolResult } from "./story-tool-history";
import type { StoryToolRunner } from "./story-tool-runner";

type Session = StudioAiComicDirectorSessionDocument;
interface DraftTarget extends InitialStoryTool {
  readonly session: Session;
  readonly disabled?: boolean;
  readonly onApply: (issued: Session, storyText: string) => boolean;
}
interface ReviewedResult { readonly issued: Session; readonly result: StoryToolResult }
const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-4 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export function StudioStoryToolsPanel(props: DraftTarget) {
  const userId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const sessionToken = useApp(state => state.sessionToken);
  const runtime = useMemo(() => {
    const authScope = { userId, authGeneration, sessionToken };
    return { authScope, runner: createStoryToolRuntime(authScope) };
  }, [userId, authGeneration, sessionToken]);
  return <StudioStoryToolsDraftPanel key={`${userId ?? "guest"}:${authGeneration}`} {...props} {...runtime} signedIn={userId !== null} />;
}

/** 기존 실행·기록·저장 재시도 경로를 쓰고, 결과를 만든 시점의 현재 대본만 별도로 기억한다. */
export function StudioStoryToolsDraftPanel({ session, disabled, onApply, runner, signedIn, authScope, initialPresetId, initialValues }: DraftTarget & {
  readonly runner: StoryToolRunner; readonly signedIn: boolean; readonly authScope?: ReturnType<typeof captureStudioComicAuthScope>;
}) {
  const bt = useBilingual("StudioStoryToolsPanel");
  const latest = useRef({ session, disabled });
  useLayoutEffect(() => { latest.current = { session, disabled }; }, [session, disabled]);
  const mounted = useRef(false);
  const reviewOperation = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [initialAuth] = useState(captureStudioComicAuthScope);
  const auth = authScope ?? initialAuth;
  const [source, setSource] = useState<ReviewedResult | null>(null);
  const [pending, setPending] = useState<(ReviewedResult & { readonly text: string }) | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const state = useSyncExternalStore(runner.subscribe, runner.getSnapshot, runner.getSnapshot);
  const guardedRunner = useMemo<StoryToolRunner>(() => ({ ...runner,
    async run(presetId, input) {
      const snapshot = runner.getSnapshot();
      if (latest.current.disabled || !studioComicAuthScopeIsCurrent(auth) || snapshot.phase === "generating" || snapshot.composeSaving) return;
      const operation = ++reviewOperation.current;
      const issued = latest.current.session;
      const before = snapshot.result;
      await runner.run(presetId, input);
      const result = runner.getSnapshot().result;
      if (mounted.current && operation === reviewOperation.current && studioComicAuthScopeIsCurrent(auth) && result && result !== before) {
        setSource({ issued, result }); setPending(null); setMessage(""); setError("");
      }
    },
    selectHistory(id) {
      const snapshot = runner.getSnapshot();
      if (latest.current.disabled || !studioComicAuthScopeIsCurrent(auth) || snapshot.phase === "generating" || snapshot.composeSaving) return;
      runner.selectHistory(id);
      const restored = runner.getSnapshot();
      const result = restored.result;
      if (restored === snapshot || result?.id !== id || restored.draftText !== result.content) return;
      reviewOperation.current += 1; setSource({ issued: latest.current.session, result }); setPending(null); setMessage(""); setError("");
    },
  }), [auth, runner]);
  const busy = state.phase === "generating" || state.composeSaving;
  const sourceCurrent = source !== null && source.issued === session && source.result === state.result && studioComicAuthScopeIsCurrent(auth);
  const stale = pending !== null && (!sourceCurrent || pending.result !== state.result || pending.text !== state.draftText);

  function apply(mode: StudioComicDraftApplyMode) {
    if (!pending || disabled || busy || stale || !studioComicAuthScopeIsCurrent(auth)) return;
    try {
      const text = reviewStudioComicStoryText(session, pending.issued, pending.text, mode);
      if (!onApply(pending.issued, text)) throw new StudioComicDraftReviewError(
        "대본이 바뀌었어요. 현재 내용에서 다시 검토해 주세요. 입력은 보존했어요.",
        "The draft changed. Review the current content again. Your input is preserved.",
      );
      setSource(null); setPending(null); setError("");
      setMessage(bt("검토한 내용을 대본에 반영했어요. 위쪽 저장 상태를 확인해 주세요.", "The reviewed text was applied to the script. Check the save status above."));
    } catch (cause) {
      setError(cause instanceof StudioComicDraftReviewError ? bt(cause.message, cause.englishMessage)
        : bt("대본에 반영하지 못했어요. 원문은 보존했어요.", "The script could not be updated. The original text is preserved."));
    }
  }

  return <div className="min-w-0 space-y-3 [word-break:keep-all] [overflow-wrap:anywhere]">
    <StudioStoryToolsWorkspace runner={guardedRunner} signedIn={signedIn} embedded disabled={disabled}
      initialPresetId={initialPresetId} initialValues={initialValues} currentDraftAction={{
      disabled: Boolean(disabled) || !sourceCurrent,
      onPreview: () => {
        if (disabled || busy || !sourceCurrent || !source || !studioComicAuthScopeIsCurrent(auth)) return;
        setPending({ ...source, text: state.draftText }); setMessage(""); setError("");
      },
    }} />
    {source && !sourceCurrent && <p role="status" className="text-sm text-fg-2">{bt(
      "생성하는 동안 대본이나 컷이 바뀌었어요. 기록에서 결과를 다시 선택하고 현재 대본에 맞는지 검토해 주세요. AI를 다시 실행할 필요는 없어요.",
      "The script or panels changed during generation. Select the result from history and review it against the current draft. No new AI request is required.",
    )}</p>}
    {pending && <section aria-label={bt("대본 반영 미리보기", "Script change preview")} className="min-w-0 space-y-3 rounded-xl border border-line bg-card p-4">
      <h3 className="text-base font-bold">{bt("현재 대본에 어떻게 넣을까요?", "How should this be added to your script?")}</h3>
      <p className="text-sm text-fg-2">{bt("교체하면 대본 글만 바뀌고 기존 컷과 그림은 유지돼요. 뒤에 추가하면 기존 글의 공백과 줄바꿈도 그대로 보존해요.", "Replacement changes only the script text and keeps existing panels and artwork. Appending also preserves whitespace and line breaks in the current script.")}</p>
      <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-line p-3 font-sans text-sm [overflow-wrap:anywhere]">{pending.text}</pre>
      {stale && <p role="status" className="text-sm">{bt("미리보기 뒤 대본·컷·결과가 바뀌었어요. 적용 전에 다시 검토해 주세요.", "The script, panels or result changed after preview. Review again before applying.")}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={disabled || busy || stale} onClick={() => apply("replace")}>{bt("대본 교체", "Replace script")}</button>
        <button type="button" className={BUTTON} disabled={disabled || busy || stale} onClick={() => apply("append")}>{bt("뒤에 추가", "Append")}</button>
        <button type="button" className={BUTTON} onClick={() => { setPending(null); setError(""); }}>{bt("취소", "Cancel")}</button>
      </div>
    </section>}
    {error && <p role="alert" className="text-sm text-fg">{error}</p>}
    {message && <p role="status" className="text-sm text-fg">{message}</p>}
  </div>;
}
