import { useEffect, useRef, useState } from "react";
import { STUDIO_COMIC_ART_STYLES } from "@toonstudio/contracts/studio-comic-art-styles";
import { STORY_TOOL_LANGUAGES } from "@toonstudio/contracts/studio-story-tool-input";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import { DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, hydrateStudioComicCreationSettings } from "./studio-comic-creation-settings";
import { planStudioComicDraft, type StudioComicDraftPlan } from "./studio-comic-draft-planning";
import { parseStudioComicScript } from "./studio-comic-script-import";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";
import type { DirectorDraftPatch } from "./studio-director-draft-sync";

type Session = StudioAiComicDirectorSessionDocument;
const INPUT = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const BUTTON = "min-h-11 rounded-lg border border-line bg-card px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export interface StudioComicDraftWorkbenchProps {
  readonly session: Session;
  readonly disabled?: boolean;
  readonly onChange: (patch: DirectorDraftPatch) => void;
  readonly onApply: (issued: Session, plan: StudioComicDraftPlan) => boolean;
  readonly prepareWorldContext?: (signal: AbortSignal) => Promise<string>;
  readonly plan?: typeof planStudioComicDraft;
}

/** 실제 compose의 원고·설정과 검토 후보. 완료된 응답을 늦게 바뀐 원고에 덮어쓰지 않는다. */
export function StudioComicDraftWorkbench({ session, disabled, onChange, onApply, prepareWorldContext, plan = planStudioComicDraft }: StudioComicDraftWorkbenchProps) {
  const bt = useBilingual("StudioComicDraftWorkbench");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<{ issued: Session; plan: StudioComicDraftPlan } | null>(null);
  const [applied, setApplied] = useState(false);
  const request = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort(); }; }, []);
  const settings = session.creationSettings ?? DEFAULT_STUDIO_COMIC_CREATION_SETTINGS;
  const stale = candidate !== null && candidate.issued !== session;
  function edit(patch: DirectorDraftPatch) { setApplied(false); onChange(patch); }
  function changeSettings(field: "artStyleId" | "dialogueLanguage", value: string) {
    const next = hydrateStudioComicCreationSettings({ ...settings, [field]: value });
    if (!next) return;
    edit({ creationSettings: next,
      ...(field === "artStyleId" ? { scenes: session.scenes.map(scene => ({ ...scene, comicArtStyleId: next.artStyleId,
        imageDataUrl: undefined, imageProvenance: undefined, imageError: undefined, selectedImageCandidateId: undefined,
        approvedImageCandidateId: undefined, approvalRevision: undefined })) } : {}),
    });
  }
  async function prepare() {
    if (disabled || request.current) return;
    const controller = new AbortController(); request.current = controller;
    const auth = captureStudioComicAuthScope();
    const issued = session;
    setBusy(true); setError(null); setApplied(false);
    try {
      const worldContext = prepareWorldContext && parseStudioComicScript(issued.storyText).kind === "plain" ? await prepareWorldContext(controller.signal) : "";
      if (!mounted.current || controller.signal.aborted || !studioComicAuthScopeIsCurrent(auth)) return;
      const result = await plan(issued, controller.signal, undefined, worldContext);
      if (mounted.current && !controller.signal.aborted && studioComicAuthScopeIsCurrent(auth)) setCandidate({ issued, plan: result });
    } catch (cause) {
      if (mounted.current && studioComicAuthScopeIsCurrent(auth)) setError(controller.signal.aborted
        ? bt("컷 구성을 취소했어요. 기존 원고는 보존했어요.", "Panel planning was cancelled. Your manuscript is preserved.")
        : cause instanceof Error ? cause.message : bt("컷을 구성하지 못했어요. 다시 시도해 주세요.", "Could not prepare the panels. Please try again."));
    } finally {
      if (request.current === controller) request.current = null;
      if (mounted.current) setBusy(false);
    }
  }
  function apply() {
    if (!candidate || stale || disabled || busy) return;
    if (onApply(candidate.issued, candidate.plan)) { setCandidate(null); setApplied(true); setError(null); }
    else setError(bt("원고가 바뀌었어요. 현재 원고에서 컷 구성을 다시 확인해 주세요.", "The manuscript has changed. Prepare the panels again from the current draft."));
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
      <label className="block min-w-0 text-sm font-semibold">{bt("AI 대사 언어 · 17개", "AI dialogue language · 17 options")}
        <select className={INPUT} value={settings.dialogueLanguage} onChange={event => changeSettings("dialogueLanguage", event.target.value)}>
          {STORY_TOOL_LANGUAGES.map(language => <option key={language.id} value={language.id}>{language.nativeName} · {bt(language.nameKo, language.nameEn)}</option>)}
        </select></label>
    </div>
    <label className="block text-sm font-semibold">{bt("이야기 또는 회차 대본", "Story or episode script")}
      <textarea className={INPUT} rows={10} value={session.storyText} onChange={event => edit({ storyText: event.target.value })} aria-describedby="comic-draft-source-help" /></label>
    <p id="comic-draft-source-help" className="text-sm text-fg-2">{bt("Page 1 / Panel 1 또는 페이지 1 / 컷 1 형식은 최대 24컷까지 그대로 가져와요. 직접 쓴 대사는 언어 설정으로 번역하지 않아요. 일반 이야기는 AI가 컷 구성 후보를 만들어요.", "Page 1 / Panel 1 scripts import up to 24 panels as written. Authored dialogue is not translated by the language setting. For prose, AI prepares a panel draft.")}</p>
    <label className="block text-sm font-semibold">{bt("인물·스타일 고정 설명", "Character and style notes")}
      <textarea className={INPUT} rows={4} value={session.characterDescription} onChange={event => edit({ characterDescription: event.target.value })} /></label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled || busy || !session.storyText.trim() || Boolean(session.cover)} onClick={() => void prepare()}>
        {busy ? bt("컷 구성 중…", "Preparing panels…") : bt("컷 구성 검토", "Prepare panel draft")}</button>
      {busy && <button type="button" className={BUTTON} onClick={() => request.current?.abort()}>{bt("취소", "Cancel")}</button>}
    </div>
    {error && <p role="alert" className="whitespace-pre-wrap rounded-lg border border-line bg-card p-3 text-sm">{error}</p>}
    {applied && <p role="status" className="text-sm">{bt("검토한 컷 구성을 적용했어요. 위쪽 저장 상태를 확인한 뒤 제작을 이어가세요.", "The reviewed panels were applied. Check the save status above before continuing.")}</p>}
    {session.planningProvenance && !candidate && <p className="text-sm text-fg-2">{bt("컷 구성 AI", "Panel planning AI")}: {session.planningProvenance.provider} · {session.planningProvenance.model}</p>}
    {candidate && <section aria-label={bt("컷 구성 후보", "Panel draft preview")} className="space-y-3 rounded-xl border border-line bg-card p-3">
      <h3 className="font-bold">{candidate.plan.scenes.length}{bt("컷 · 검토 후 적용", " panels · review before applying")}</h3>
      <p className="text-sm text-fg-2">{candidate.plan.kind === "authored-script"
        ? bt("원문 가져오기 · AI 호출 없음", "Imported from your script · no AI call")
        : `${bt("AI 구성", "AI planning")}: ${candidate.plan.provenance?.provider} · ${candidate.plan.provenance?.model}`}</p>
      {session.scenes.length > 0 && <p className="text-sm">{bt("적용하면 현재 세션의 컷 구성이 이 후보로 교체돼요. 원문은 유지돼요.", "Applying replaces this session’s current panels with this draft. The source manuscript is retained.")}</p>}
      <ol className="space-y-2">{candidate.plan.scenes.map((scene, index) => <li key={index} className="rounded-lg border border-line p-3">
        <strong className="text-sm">{scene.sourceScript ? `${scene.sourceScript.page}p · ${scene.sourceScript.panel}` : `${index + 1}`} · {scene.summary}</strong>
        <p className="mt-2 whitespace-pre-wrap text-sm text-fg-2">{scene.imagePrompt}</p>
        <p className="mt-2 whitespace-pre-wrap text-sm">{scene.dialogue}</p>
      </li>)}</ol>
      {stale && <p role="status" className="text-sm">{bt("후보를 만든 뒤 원고나 설정이 바뀌었어요. 현재 내용으로 다시 구성해 주세요.", "The draft or settings changed after this preview. Prepare it again from the current content.")}</p>}
      <button type="button" className={BUTTON} disabled={disabled || busy || stale} onClick={apply}>{bt("이 컷 구성 적용", "Apply this panel draft")}</button>
    </section>}
  </section>;
}
