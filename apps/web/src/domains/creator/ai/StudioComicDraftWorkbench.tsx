import { Suspense, useEffect, useRef, useState } from "react";
import { STUDIO_COMIC_ART_STYLES } from "@toonstudio/contracts/studio-comic-art-styles";
import { STORY_TOOL_LANGUAGES } from "@toonstudio/contracts/studio-story-tool-input";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import { StudioComicScriptEditor } from "./StudioComicScriptEditor";
import { DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, hydrateStudioComicCreationSettings } from "./studio-comic-creation-settings";
import { planStudioComicDraft, type StudioComicDraftPlan } from "./studio-comic-draft-planning";
import type { NextSceneBranchCandidate, proposeStudioComicNextBranches } from "./studio-comic-next-scene";
import { parseStudioComicScript } from "./studio-comic-script-import";
import { reviewStudioComicPanelDraft, STUDIO_COMIC_DRAFT_PANEL_LIMIT, StudioComicDraftReviewError, type StudioComicDraftApplyMode } from "./studio-comic-draft-review";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";
import type { ComicImageRecovery } from "./use-director-pending-image";
import type { DirectorDraftPatch } from "./studio-director-draft-sync";

type Session = StudioAiComicDirectorSessionDocument;
const INPUT = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const BUTTON = "min-h-11 rounded-lg border border-line bg-card px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const ComicImages = lazyRetry(() => import("../image-tools/StudioComicImageTools"), "StudioComicImageTools");
const StoryToolsPanel = lazyRetry(() => import("../story-tools/StudioStoryToolsPanel").then(module => ({ default: module.StudioStoryToolsPanel })), "StudioStoryToolsPanel");

const TENSION_LABELS: Readonly<Record<NextSceneBranchCandidate["tension"], readonly [string, string]>> = {
  calm: ["잔잔함", "Calm"],
  rising: ["고조", "Rising"],
  twist: ["반전", "Twist"],
  climax: ["절정", "Climax"],
};

export interface StudioComicDraftWorkbenchProps {
  readonly session: Session;
  readonly disabled?: boolean;
  readonly onChange: (patch: DirectorDraftPatch) => void;
  readonly onApply: (issued: Session, plan: StudioComicDraftPlan, mode: StudioComicDraftApplyMode) => boolean;
  readonly onComicUpdate?: (issued: Session, patch: DirectorDraftPatch) => boolean;
  readonly openImages?: boolean;
  readonly imageRecovery?: ComicImageRecovery;
  readonly onApplyStory?: (issued: Session, storyText: string) => boolean;
  readonly prepareWorldContext?: (signal: AbortSignal) => Promise<string>;
  readonly plan?: typeof planStudioComicDraft;
  readonly proposeBranches?: typeof proposeStudioComicNextBranches;
}

/** 실제 compose의 원고·설정과 검토 후보. 완료된 응답을 늦게 바뀐 원고에 덮어쓰지 않는다. */
export function StudioComicDraftWorkbench({ session, disabled, onChange, onApply, onApplyStory, onComicUpdate, openImages, imageRecovery, prepareWorldContext, plan = planStudioComicDraft, proposeBranches }: StudioComicDraftWorkbenchProps) {
  const bt = useBilingual("StudioComicDraftWorkbench");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<{ issued: Session; plan: StudioComicDraftPlan; auth: ReturnType<typeof captureStudioComicAuthScope> } | null>(null);
  const [branchState, setBranchState] = useState<{ issued: Session; branches: readonly NextSceneBranchCandidate[]; auth: ReturnType<typeof captureStudioComicAuthScope> } | null>(null);
  const [nextSceneCount, setNextSceneCount] = useState<number>(2);
  const [applied, setApplied] = useState(false);
  const [images, setImages] = useState(openImages ? "open" : "new");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [sceneCountHint, setSceneCountHint] = useState<number | undefined>(undefined);
  const request = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort(); }; }, []);
  const settings = session.creationSettings ?? DEFAULT_STUDIO_COMIC_CREATION_SETTINGS;
  const remainingPanels = Math.max(0, STUDIO_COMIC_DRAFT_PANEL_LIMIT - session.scenes.length);
  const canContinue = session.scenes.length > 0 && !session.cover;
  const stale = candidate !== null && (candidate.issued !== session || !studioComicAuthScopeIsCurrent(candidate.auth));
  const branchesStale = branchState !== null && (branchState.issued !== session || !studioComicAuthScopeIsCurrent(branchState.auth));
  const appendOnly = candidate?.plan.defaultApplyMode === "append";
  function edit(patch: DirectorDraftPatch) { setApplied(false); onChange(patch); }
  function changeSettings(field: "artStyleId" | "dialogueLanguage", value: string) {
    const next = hydrateStudioComicCreationSettings({ ...settings, [field]: value });
    if (!next) return;
    edit({ creationSettings: next });
  }
  async function runWithAbort(task: (issued: Session, signal: AbortSignal, auth: ReturnType<typeof captureStudioComicAuthScope>) => Promise<void>, cancelKo: string, cancelEn: string, failKo: string, failEn: string) {
    if (disabled || request.current) return;
    const controller = new AbortController(); request.current = controller;
    const auth = captureStudioComicAuthScope();
    const stopWatchingAuth = abortOnStudioComicAuthScopeChange(auth, controller);
    const issued = session;
    setBusy(true); setError(null); setApplied(false);
    try { await task(issued, controller.signal, auth); }
    catch (cause) {
      if (mounted.current && studioComicAuthScopeIsCurrent(auth)) setError(controller.signal.aborted
        ? bt(cancelKo, cancelEn) : cause instanceof Error ? cause.message : bt(failKo, failEn));
    } finally {
      stopWatchingAuth();
      if (request.current === controller) request.current = null;
      if (mounted.current) setBusy(false);
    }
  }
  const prepare = () => runWithAbort(async (issued, signal, auth) => {
    const worldContext = prepareWorldContext && parseStudioComicScript(issued.storyText).kind === "plain" ? await prepareWorldContext(signal) : "";
    if (!mounted.current || signal.aborted || !studioComicAuthScopeIsCurrent(auth)) return;
    const result = await plan(issued, signal, undefined, worldContext, sceneCountHint);
    if (mounted.current && !signal.aborted && studioComicAuthScopeIsCurrent(auth)) { setBranchState(null); setCandidate({ issued, plan: result, auth }); }
  }, "컷 구성을 취소했어요. 기존 원고는 보존했어요.", "Panel planning was cancelled. Your manuscript is preserved.",
  "컷을 구성하지 못했어요. 다시 시도해 주세요.", "Could not prepare the panels. Please try again.");
  const requestBranches = () => runWithAbort(async (issued, signal, auth) => {
    const worldContext = prepareWorldContext ? await prepareWorldContext(signal) : "";
    if (!mounted.current || signal.aborted || !studioComicAuthScopeIsCurrent(auth)) return;
    const runner = proposeBranches ?? (await import("./studio-comic-next-scene")).proposeStudioComicNextBranches;
    const result = await runner(issued, signal, undefined, worldContext);
    if (mounted.current && !signal.aborted && studioComicAuthScopeIsCurrent(auth)) setBranchState({ issued, branches: result.branches, auth });
  }, "전개 제안을 취소했어요. 기존 컷은 보존했어요.", "Branch suggestion was cancelled. Existing panels are preserved.",
  "전개 후보를 제안받지 못했어요. 다시 시도해 주세요.", "Could not propose story branches. Please try again.");
  const prepareNextScene = (branchDirection?: string) => runWithAbort(async (issued, signal, auth) => {
    const worldContext = prepareWorldContext ? await prepareWorldContext(signal) : "";
    if (!mounted.current || signal.aborted || !studioComicAuthScopeIsCurrent(auth)) return;
    const clampedHint = Math.max(1, Math.min(4, remainingPanels, nextSceneCount));
    const result = await plan(issued, signal, undefined, worldContext, clampedHint, undefined, { mode: "next-scene", branchDirection });
    if (mounted.current && !signal.aborted && studioComicAuthScopeIsCurrent(auth)) { setBranchState(null); setCandidate({ issued, plan: result, auth }); }
  }, "다음 장면 구성을 취소했어요. 기존 컷은 보존했어요.", "Next-scene planning was cancelled. Existing panels are preserved.",
  "다음 장면을 구성하지 못했어요. 다시 시도해 주세요.", "Could not prepare the next scene. Please try again.");
  function apply(mode: StudioComicDraftApplyMode) {
    if (!candidate || stale || disabled || busy || !studioComicAuthScopeIsCurrent(candidate.auth)) return;
    try {
      reviewStudioComicPanelDraft(session, candidate.issued, candidate.plan, mode);
      if (onApply(candidate.issued, candidate.plan, mode)) { setCandidate(null); setApplied(true); setError(null); }
      else setError(bt("원고가 바뀌었어요. 현재 원고에서 컷 구성을 다시 확인해 주세요.", "The manuscript has changed. Prepare the panels again from the current draft."));
    } catch (cause) {
      setError(cause instanceof StudioComicDraftReviewError ? bt(cause.message, cause.englishMessage)
        : bt("컷 구성을 반영하지 못했어요. 기존 원고와 컷을 보존했어요.", "The panels could not be applied. Your script and existing panels are preserved."));
    }
  }
  return <section aria-label={bt("이야기와 제작 기준", "Story and production settings")} className="min-w-0 space-y-4 rounded-2xl border border-line bg-panel p-4 [word-break:keep-all] [overflow-wrap:anywhere]">
    <div><h2 className="text-base font-bold">{bt("이야기와 제작 기준", "Story and production settings")}</h2>
      <p className="mt-1 text-sm text-fg-2">{bt("원문과 컷별 대사는 편집 가능한 원고로 보존돼요.", "The manuscript and panel dialogue remain editable.")}</p></div>
    <label className="block text-sm font-semibold">{bt("세션 제목", "Draft title")}
      <input className={INPUT} value={session.title} onChange={event => edit({ title: event.target.value })} /></label>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label className="block min-w-0 text-sm font-semibold">{bt("화풍 · 23종", "Art style · 23 options")}
        <select className={INPUT} value={settings.artStyleId} onChange={event => changeSettings("artStyleId", event.target.value)}>
          {STUDIO_COMIC_ART_STYLES.map(style => <option key={style.id} value={style.id}>{bt(style.nameKo, style.nameEn)}</option>)}
        </select></label>
      <label className="block min-w-0 text-sm font-semibold">{bt("AI 대사 언어 · 17개 + 원문 유지", "AI dialogue language · 17 languages + preserve original")}
        <select className={INPUT} value={settings.dialogueLanguage} onChange={event => changeSettings("dialogueLanguage", event.target.value)}>
          <option value="auto">{bt("원문 언어·말투 유지", "Preserve the original language and voice")}</option>
          {STORY_TOOL_LANGUAGES.map(language => <option key={language.id} value={language.id}>{language.nativeName} · {bt(language.nameKo, language.nameEn)}</option>)}
        </select></label>
    </div>
    {onApplyStory && <div className="space-y-3">
      <button type="button" className={BUTTON} disabled={disabled || busy} aria-expanded={toolsOpen} onClick={() => setToolsOpen(open => !open)}>{bt("집필 도구", "Writing tools")}</button>
      {toolsOpen && <Suspense fallback={<p role="status">{bt("집필 도구 여는 중…", "Opening writing tools…")}</p>}>
        <StoryToolsPanel session={session} disabled={disabled || busy} onApply={onApplyStory} />
      </Suspense>}
    </div>}
    {onComicUpdate && onApplyStory && <div className="grid min-w-0 gap-3">
      <button type="button" className={BUTTON} aria-expanded={images==="open"} onClick={()=>setImages(images==="open"?"closed":"open")}>
        {bt("만화 제작 도구", "Comic creation tools")}
      </button>
      {images!=="new" && <div hidden={images!=="open"} className="min-w-0"><Suspense fallback={<p role="status">{bt("도구 여는 중…","Opening tools…")}</p>}>
        <ComicImages key={session.id} recovery={imageRecovery} session={session} disabled={Boolean(busy||disabled)} onUpdate={onComicUpdate} onStory={onApplyStory}/>
      </Suspense></div>}
    </div>}
    <StudioComicScriptEditor session={session} disabled={disabled || busy} onChange={storyText => edit({ storyText })}
      sceneCountHint={sceneCountHint} onSceneCountHintChange={value => { setSceneCountHint(value); setCandidate(null); setApplied(false); }} />
    <label className="block text-sm font-semibold">{bt("인물·스타일 고정 설명", "Character and style notes")}
      <textarea className={INPUT} rows={4} value={session.characterDescription} onChange={event => edit({ characterDescription: event.target.value })} /></label>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} disabled={disabled || busy || !session.storyText.trim() || Boolean(session.cover)} onClick={() => void prepare()}>
        {busy ? bt("컷 구성 중…", "Preparing panels…") : bt("컷 구성 검토", "Prepare panel draft")}</button>
      {canContinue && <>
        <button type="button" className={BUTTON} disabled={disabled || busy} onClick={() => void requestBranches()}>
          {bt("전개 제안(2~3갈래)", "Suggest branches (2–3)")}</button>
        <label className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-fg-2">
          <span>{bt("추가 컷 수", "Next panels")}</span>
          <select aria-label={bt("다음 장면 컷 수", "Next scene panel count")} className="min-h-11 rounded-lg border border-line bg-card px-2 text-sm text-fg"
            value={Math.min(nextSceneCount, Math.max(1, remainingPanels))} disabled={disabled || busy || remainingPanels === 0}
            onChange={event => setNextSceneCount(Number(event.target.value))}>
            {[1, 2, 3, 4].map(count => <option key={count} value={count} disabled={count > remainingPanels}>{count}{bt("컷", " panels")}</option>)}
          </select>
        </label>
        <button type="button" className={BUTTON} disabled={disabled || busy || remainingPanels === 0} onClick={() => void prepareNextScene()}>
          {bt("다음 장면만 생성(1~4컷)", "Generate next scene (1–4)")}</button>
      </>}
      {busy && <button type="button" className={BUTTON} onClick={() => request.current?.abort()}>{bt("취소", "Cancel")}</button>}
    </div>
    {canContinue && remainingPanels === 0 && <p className="text-xs text-fg-2">{bt("이미 최대 24컷이에요. 기존 컷을 정리한 뒤 다음 장면을 추가해 주세요.", "You already have 24 panels. Remove or replace panels before adding more.")}</p>}
    {branchState && <section aria-label={bt("전개 후보 제안", "Suggested branches")} className="space-y-2 rounded-xl border border-line bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">{bt("직전 3컷 기반 전개 후보", "Next-scene branches from the last 3 panels")}</h3>
        <button type="button" className={BUTTON} onClick={() => setBranchState(null)}>{bt("제안 닫기", "Dismiss suggestions")}</button>
      </div>
      {branchesStale && <p role="status" className="text-xs text-fg-2">{bt("제안을 받은 뒤 원고가 바뀌었어요. 전개 제안을 다시 눌러 주세요.", "The draft changed after these suggestions. Request new suggestions.")}</p>}
      <div className="grid gap-2 sm:grid-cols-3">{branchState.branches.map(branch => <article key={branch.id} className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-panel p-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <strong className="text-sm">{branch.title}</strong>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">{bt(TENSION_LABELS[branch.tension][0], TENSION_LABELS[branch.tension][1])}</span>
          </div>
          <p className="text-xs leading-relaxed text-fg-2">{branch.summary}</p>
        </div>
        <button type="button" className={BUTTON} disabled={disabled || busy || branchesStale || remainingPanels === 0}
          onClick={() => void prepareNextScene(branch.directionPrompt)}>
          {bt("이 전개로 다음 장면 생성", "Draft next scene")}</button>
      </article>)}</div>
    </section>}
    {error && <p role="alert" className="whitespace-pre-wrap rounded-lg border border-line bg-card p-3 text-sm">{error}</p>}
    {applied && <p role="status" className="text-sm">{bt("검토한 컷 구성을 적용했어요. 위쪽 저장 상태를 확인한 뒤 제작을 이어가세요.", "The reviewed panels were applied. Check the save status above before continuing.")}</p>}
    {session.planningProvenance && !candidate && <p className="text-sm text-fg-2">{bt("컷 구성 AI", "Panel planning AI")}: {session.planningProvenance.provider} · {session.planningProvenance.model}</p>}
    {candidate && <section aria-label={bt("컷 구성 후보", "Panel draft preview")} className="space-y-3 rounded-xl border border-line bg-card p-3">
      <h3 className="font-bold">{candidate.plan.scenes.length}{bt("컷 · 검토 후 적용", " panels · review before applying")}</h3>
      <p className="text-sm text-fg-2">{candidate.plan.kind === "authored-script"
        ? bt("원문 가져오기 · AI 호출 없음", "Imported from your script · no AI call")
        : `${bt("AI 구성", "AI planning")}: ${candidate.plan.provenance?.provider} · ${candidate.plan.provenance?.model}`}</p>
      {appendOnly ? <p className="text-sm">{bt("다음 장면 후보예요. 기존 컷과 그림·후보·승인은 그대로 두고 뒤에만 추가해요.", "Next-scene preview. Existing panels, artwork, candidates and approvals remain untouched.")}</p>
        : session.scenes.length > 0 && <p className="text-sm">{bt("기존 컷을 교체하거나, 그림·후보·승인을 그대로 두고 뒤에 추가할 수 있어요. 원문은 유지돼요.", "Replace the existing panels, or append while keeping their artwork, candidates and approvals. The source manuscript is retained.")}</p>}
      <ol className="space-y-2">{candidate.plan.scenes.map((scene, index) => <li key={index} className="rounded-lg border border-line p-3">
        <strong className="text-sm">{scene.sourceScript ? `${scene.sourceScript.page}p · ${scene.sourceScript.panel}` : `${index + 1}`} · {scene.summary}</strong>
        <p className="mt-2 whitespace-pre-wrap text-sm text-fg-2">{scene.imagePrompt}</p>
        <p className="mt-2 whitespace-pre-wrap text-sm">{scene.dialogue}</p>
      </li>)}</ol>
      {stale && <p role="status" className="text-sm">{bt("후보를 만든 뒤 원고나 설정이 바뀌었어요. 현재 내용으로 다시 구성해 주세요.", "The draft or settings changed after this preview. Prepare it again from the current content.")}</p>}
      <div className="flex flex-wrap gap-2">
        {appendOnly ? (
          <button type="button" className={BUTTON} disabled={disabled || busy || stale || session.scenes.length + candidate.plan.scenes.length > STUDIO_COMIC_DRAFT_PANEL_LIMIT}
            onClick={() => apply("append")}>{bt("기존 컷 뒤에 추가", "Append after existing panels")}</button>
        ) : <>
          <button type="button" className={BUTTON} disabled={disabled || busy || stale} onClick={() => apply("replace")}>{session.scenes.length ? bt("기존 컷 교체", "Replace existing panels") : bt("이 컷 구성 적용", "Apply this panel draft")}</button>
          {session.scenes.length > 0 && <button type="button" className={BUTTON} disabled={disabled || busy || stale || session.scenes.length + candidate.plan.scenes.length > STUDIO_COMIC_DRAFT_PANEL_LIMIT}
            onClick={() => apply("append")}>{bt("기존 컷 뒤에 추가", "Append after existing panels")}</button>}
        </>}
        <button type="button" className={BUTTON} onClick={() => { setCandidate(null); setError(null); }}>{bt("후보 취소", "Discard preview")}</button>
      </div>
      {session.scenes.length + candidate.plan.scenes.length > STUDIO_COMIC_DRAFT_PANEL_LIMIT && <p className="text-sm text-fg-2">{bt("기존 컷과 합치면 24컷을 넘어요. 후보를 나누거나 기존 컷 교체를 선택해 주세요. 원문은 그대로예요.", "The combined draft exceeds 24 panels. Split the draft or choose replacement. The source remains intact.")}</p>}
    </section>}
  </section>;
}
