import { BookOpen, Compass, Palette, Sparkles, UserRound } from "lucide-react";
import { Suspense, useMemo, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { StudioWorldPlacesPanel } from "./StudioWorldPlacesPanel";
import {
  readStudioComicCreationPreferences, STUDIO_COMIC_ART_STYLES,
  STUDIO_COMIC_DIALOGUE_LANGUAGES, updateStudioComicCreationPreferences,
} from "./studio-comic-creation-context";
import { parseStudioStructuredComicScript, STRUCTURED_COMIC_TEMPLATES } from "./studio-structured-comic-script";

import type { StudioAiVisualBibleDocument } from "./studio-ai-comic-director-session";
import type { StudioComicGenerationContext } from "./studio-comic-creation-context";

const StoryTools = lazyRetry(() => import("../story-tools/StudioStoryToolsPanel").then(module => ({ default: module.StudioStoryToolsPanel })), "StudioStoryToolsPanel");
const STORY_LIMIT = 12_000;
const CONTROL = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

export interface StudioComicBriefEditorProps {
  readonly storyText: string;
  readonly onStoryTextChange: (value: string) => void;
  readonly sceneCountHint: number | undefined;
  readonly onSceneCountHintChange: (value: number | undefined) => void;
  readonly bible: StudioAiVisualBibleDocument;
  readonly onBibleChange: (next: StudioAiVisualBibleDocument, expectedRevision: number) => void | Promise<void>;
  readonly onGenerate: (context?: StudioComicGenerationContext) => void;
  readonly textConfigured: boolean;
  readonly disabled: boolean;
  readonly characterNames?: readonly string[];
}

export function StudioComicBriefEditor({ storyText, onStoryTextChange, sceneCountHint, onSceneCountHintChange, bible, onBibleChange, onGenerate, textConfigured, disabled, characterNames = [] }: StudioComicBriefEditorProps) {
  const bt = useBilingual("StudioComicBriefEditor");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saveRef = useRef(false);
  const structured = useMemo(() => parseStudioStructuredComicScript(storyText), [storyText]);
  const preferences = readStudioComicCreationPreferences(bible);
  const blocked = disabled || saving;

  async function changePreferences(patch: Partial<typeof preferences>) {
    if (blocked || saveRef.current) return;
    saveRef.current = true;
    setSaving(true);
    setError(null);
    try { await onBibleChange(updateStudioComicCreationPreferences(bible, { ...preferences, ...patch }), bible.revision); }
    catch { setError(bt("제작 기준을 저장하지 못했어요. 다시 시도해 주세요.", "Could not save these settings. Please try again.")); }
    finally { saveRef.current = false; setSaving(false); }
  }

  function setReviewedText(text: string) {
    if (text.length > STORY_LIMIT) {
      setError(bt("한 번에 12,000자까지 구성할 수 있어요. 생성 결과를 나누어 대본 칸에 넣어 주세요. 원래 대본은 유지했어요.", "Use up to 12,000 characters per plan. Split the generated result into smaller scripts. Your current script is preserved."));
      return;
    }
    onStoryTextChange(text);
    setPendingText(null);
    setError(null);
    inputRef.current?.focus();
  }

  function useToolResult(text: string) {
    if (text.length > STORY_LIMIT) { setReviewedText(text); return; }
    if (storyText.trim()) setPendingText(text);
    else setReviewedText(text);
  }

  function mentionCharacter(name: string) {
    const start = inputRef.current?.selectionStart ?? storyText.length;
    const end = inputRef.current?.selectionEnd ?? start;
    const before = storyText.slice(0, start);
    const mention = `${before && !/\s$/u.test(before) ? " " : ""}@${name} `;
    const next = `${before}${mention}${storyText.slice(end)}`;
    setReviewedText(next);
    requestAnimationFrame(() => inputRef.current?.setSelectionRange(start + mention.length, start + mention.length));
  }

  return <div className="min-w-0 space-y-4 [word-break:keep-all]">
    <section className="min-w-0 space-y-3 border-b border-line pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-bold"><BookOpen size={18} aria-hidden />{bt("이야기를 컷으로", "Turn a story into panels")}</h3>
        <button type="button" className={CONTROL} aria-expanded={toolsOpen} onClick={() => setToolsOpen(!toolsOpen)} disabled={blocked}><Sparkles size={16} className="mr-2 inline" aria-hidden />{bt("집필 도구 65종", "65 writing tools")}</button>
      </div>
      {toolsOpen && <Suspense fallback={<p role="status">{bt("집필 도구 여는 중…", "Opening writing tools…")}</p>}><StoryTools onUseResult={useToolResult} /></Suspense>}
      {pendingText !== null && <div role="status" className="space-y-2 rounded-xl border border-accent/40 bg-accent/10 p-3">
        <p className="text-sm">{bt("기존 대본이 있어요. 검토한 결과를 어떻게 넣을까요?", "You already have a script. How would you like to use this result?")}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={CONTROL} disabled={blocked} onClick={() => setReviewedText(pendingText)}>{bt("대본 교체", "Replace script")}</button>
          <button type="button" className={CONTROL} disabled={blocked} onClick={() => setReviewedText(`${storyText}\n\n${pendingText}`)}>{bt("뒤에 추가", "Append")}</button>
          <button type="button" className={CONTROL} onClick={() => setPendingText(null)}>{bt("취소", "Cancel")}</button>
        </div>
      </div>}
      <label htmlFor="comic-director-story" className="block text-sm font-semibold">{bt("이야기 또는 회차 대본", "Story or episode script")}</label>
      <textarea ref={inputRef} id="comic-director-story" value={storyText} onChange={event => onStoryTextChange(event.target.value)} maxLength={STORY_LIMIT} disabled={blocked} rows={8} className={`${CONTROL} w-full resize-y leading-relaxed`} aria-describedby="comic-script-mode" />
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2">
        <span>{storyText.length.toLocaleString()} / {STORY_LIMIT.toLocaleString()}</span>
        {!storyText.trim() && STRUCTURED_COMIC_TEMPLATES.map(template => <button type="button" key={template.id} className={CONTROL} disabled={blocked} onClick={() => setReviewedText(template.text)}>{bt(template.ko, template.en)}</button>)}
      </div>
      {characterNames.length > 0 && <div role="group" aria-label={bt("캐릭터 이름 넣기", "Mention a character")} className="flex flex-wrap gap-2">
        {Array.from(new Set(characterNames)).slice(0, 16).map(name => <button key={name} type="button" className={CONTROL} disabled={blocked} onClick={() => mentionCharacter(name)}><UserRound size={14} className="mr-1 inline" aria-hidden />@{name}</button>)}
      </div>}
      <p id="comic-script-mode" className="text-sm text-fg-2" role="status">
        {structured.kind === "script"
          ? bt(`원고 ${structured.pageCount}페이지 · ${structured.plan.scenes.length}컷. AI 재작성 없이 컷 순서와 원문 대사를 가져와요.`, `${structured.pageCount} pages · ${structured.plan.scenes.length} panels. Import the exact order and dialogue without an AI rewrite.`)
          : structured.kind === "invalid" ? structured.error : bt("산문은 AI가 컷을 구성해요. Page / Panel 또는 페이지 / 컷 번호를 붙인 원고는 그대로 가져와요.", "AI plans prose into panels. Numbered Page / Panel scripts are imported as written.")}
      </p>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0 text-sm font-semibold"><Palette size={15} className="mr-1 inline" aria-hidden />{bt("화풍", "Art style")}
          <select value={preferences.styleId ?? ""} onChange={event => void changePreferences({ styleId: event.target.value || null })} disabled={blocked} className={`${CONTROL} mt-1 w-full`}>
            <option value="">{bt("기존 화풍·참조 유지", "Keep the current style and references")}</option>
            {STUDIO_COMIC_ART_STYLES.map(style => <option key={style.id} value={style.id}>{bt(style.ko, style.en)}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-sm font-semibold">{bt("새 대사의 언어", "Language for new dialogue")}
          <select value={preferences.dialogueLanguage} onChange={event => void changePreferences({ dialogueLanguage: event.target.value })} disabled={blocked || structured.kind === "script"} className={`${CONTROL} mt-1 w-full`}>
            {STUDIO_COMIC_DIALOGUE_LANGUAGES.map(language => <option key={language.id} value={language.id}>{language.label}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="text-sm font-semibold">{bt("컷 수", "Panel count")}<select value={sceneCountHint ?? ""} onChange={event => onSceneCountHintChange(event.target.value ? Number(event.target.value) : undefined)} disabled={blocked || structured.kind === "script"} className={`${CONTROL} ml-2`}><option value="">{bt("자동", "Auto")}</option>{Array.from({ length: 9 }, (_, i) => i + 2).map(count => <option key={count} value={count}>{count}</option>)}</select></label>
        <button type="button" onClick={() => onGenerate({ visualBible: bible, preserveStructuredScript: true })} disabled={blocked || !storyText.trim() || structured.kind === "invalid" || (!textConfigured && structured.kind !== "script")} className={`${CONTROL} border-accent bg-accent font-bold text-on-accent`}><Compass size={16} className="mr-2 inline" aria-hidden />{structured.kind === "script" ? bt("원고 그대로 가져오기", "Import original script") : bt("컷 구성 만들기", "Plan panels")}</button>
      </div>
      {error && <p role="alert" className="rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm text-fg">{error}</p>}
    </section>
    <StudioWorldPlacesPanel bible={bible} onChange={onBibleChange} disabled={blocked} />
  </div>;
}
