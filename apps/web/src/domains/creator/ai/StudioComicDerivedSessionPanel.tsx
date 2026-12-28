import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createStudioComicCoverSession, createStudioNextEpisodeSession } from "./studio-comic-derived-session";
import { summarizeSessionForNextEpisode } from "./studio-comic-next-scene";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";

type Session = StudioAiComicDirectorSessionDocument;
const INPUT = "mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const BUTTON = "min-h-11 rounded-lg border border-line bg-card px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export interface StudioComicDerivedSessionPanelProps {
  readonly session: Session;
  readonly disabled?: boolean;
  readonly initialMode?: "cover";
  readonly onCreate: (derive: (source: Session, id: string) => Session) => Promise<void>;
}

/** 현재 원고를 덮지 않는 두 가지 시작점. 원고·참조 저장이 끝난 뒤에만 새 세션으로 이동한다. */
export function StudioComicDerivedSessionPanel({ session, disabled, initialMode, onCreate }: StudioComicDerivedSessionPanelProps) {
  const bt = useBilingual("StudioComicDerivedSessionPanel");
  const [mode, setMode] = useState<"next" | "cover" | null>(initialMode ?? null);
  const [title, setTitle] = useState("");
  const [recap, setRecap] = useState("");
  const [endingState, setEndingState] = useState("");
  const [opening, setOpening] = useState("");
  const [storyText, setStoryText] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [brief, setBrief] = useState("");
  const [selectedIds, setSelectedIds] = useState<readonly string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const allowed = session.visualBible.entries.filter(entry => entry.rightsStatus === "allowed" && entry.canSendToExternalProvider);
  const selected = selectedIds ?? allowed.map(entry => entry.id);

  function open(next: "next" | "cover") {
    setMode(next); setError(null);
    setTitle(next === "cover" ? session.title : "");
  }

  async function create() {
    if (disabled || inFlight.current || !mode) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await onCreate((source, id) => mode === "next"
        ? createStudioNextEpisodeSession(source, { title, recap, endingState, opening, storyText }, id)
        : createStudioComicCoverSession(source, { title, subtitle, brief, bibleEntryIds: selected }, id));
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : bt("새 초안을 저장하지 못했어요. 다시 시도해 주세요.", "Could not save the new draft. Please try again."));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function autofillFromEnding() {
    const summary = summarizeSessionForNextEpisode(session);
    if (!title.trim()) setTitle(summary.title);
    setRecap(summary.recap);
    setEndingState(summary.endingState);
    setOpening(summary.opening);
  }

  return <section aria-label={bt("다음 회차와 표지", "Next episode and cover")} className="my-4 space-y-3 rounded-xl border border-line bg-panel p-4 [word-break:keep-all]">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled || busy} aria-expanded={mode === "next"} onClick={() => open("next")}>
        {bt("다음 회차 시작", "Start next episode")}
      </button>
      <button type="button" className={BUTTON} disabled={disabled || busy} aria-expanded={mode === "cover"} onClick={() => open("cover")}>
        {bt("표지 만들기", "Create cover")}
      </button>
    </div>
    {session.previousEpisodeContext && <details className="rounded-lg border border-line p-3">
      <summary className="min-h-11 cursor-pointer text-sm font-semibold">{bt("이어받은 이전 회차 문맥", "Previous episode context")}</summary>
      <p className="break-words text-sm font-semibold">{session.previousEpisodeContext.sourceTitle}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{session.previousEpisodeContext.recap}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{session.previousEpisodeContext.endingState}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{session.previousEpisodeContext.opening}</p>
    </details>}
    {mode && <form className="space-y-3" onSubmit={event => { event.preventDefault(); void create(); }}>
      <p className="text-sm text-fg-2">{bt("현재 원고를 저장한 뒤 별도 초안에서 시작해요. 이미지 생성은 새 초안의 검토 화면에서 요청해요.", "Save this manuscript, then start a separate draft. Request images from the new draft's review screen.")}</p>
      <fieldset disabled={disabled || busy} className="space-y-3">
        <label className="block text-sm font-semibold">{mode === "next" ? bt("새 회차 제목", "New episode title") : bt("표지 제목", "Cover title")}
          <input className={INPUT} value={title} onChange={event => setTitle(event.target.value)} required />
        </label>
        {mode === "next" ? <>
          {session.scenes.length > 0 && <button type="button" className={BUTTON} onClick={autofillFromEnding}>
            {bt("마지막 컷으로 요약 자동 채우기", "Auto-fill from last panel")}
          </button>}
          <label className="block text-sm font-semibold">{bt("이전 회차 요약", "Previous episode recap")}
            <textarea className={INPUT} rows={3} value={recap} onChange={event => setRecap(event.target.value)} required />
          </label>
          <label className="block text-sm font-semibold">{bt("마지막 장면의 상태", "State at the ending")}
            <textarea className={INPUT} rows={2} value={endingState} onChange={event => setEndingState(event.target.value)} />
          </label>
          <label className="block text-sm font-semibold">{bt("다음 오프닝 제안", "Next opening suggestion")}
            <textarea className={INPUT} rows={2} value={opening} onChange={event => setOpening(event.target.value)} />
          </label>
          <label className="block text-sm font-semibold">{bt("새 회차 원고", "New episode manuscript")}
            <textarea className={INPUT} rows={4} value={storyText} onChange={event => setStoryText(event.target.value)} />
          </label>
          <p className="text-xs text-fg-2">{bt("요약과 마지막 상태는 참고 문맥으로 저장해요. 실제로 그릴 내용은 새 회차 원고에 적어 주세요.", "The recap and ending are saved as reference context. Put the scenes to draw in the new manuscript.")}</p>
        </> : <>
          <label className="block text-sm font-semibold">{bt("표지 부제", "Cover subtitle")}
            <input className={INPUT} value={subtitle} onChange={event => setSubtitle(event.target.value)} />
          </label>
          <label className="block text-sm font-semibold">{bt("표지 장면과 구도", "Cover scene and composition")}
            <textarea className={INPUT} rows={4} value={brief} onChange={event => setBrief(event.target.value)} required />
          </label>
          <fieldset className="rounded-lg border border-line p-3">
            <legend className="px-1 text-sm font-semibold">{bt("이어받을 인물·장소·화풍 기준", "Characters, locations and style to inherit")}</legend>
            {allowed.length ? allowed.map(entry => <label key={entry.id} className="flex min-h-11 items-center gap-2 break-words text-sm">
              <input type="checkbox" checked={selected.includes(entry.id)} onChange={event => setSelectedIds(event.target.checked ? [...selected, entry.id] : selected.filter(id => id !== entry.id))} />
              {entry.name}
            </label>) : <p className="text-sm text-fg-2">{bt("외부 전송이 허용된 기준이 없어요. 생성 화면에서 소유한 참조 이미지를 고를 수 있어요.", "No approved reference rules yet. You can choose your reference images in the generation screen.")}</p>}
          </fieldset>
          <p className="text-xs text-fg-2">{bt("제목과 부제는 편집 가능한 글자예요. 무료 이미지 원본은 1024×1024이며 표지 틀에 맞춰 배치해요.", "Titles remain editable text. Free image output is 1024×1024 and is fitted into the cover frame.")}</p>
        </>}
      </fieldset>
      {error && <p role="alert" className="break-words text-sm text-bad">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={disabled || busy} className={BUTTON}>{busy ? bt("초안 저장 중…", "Saving draft…") : bt("새 초안 저장하고 열기", "Save and open new draft")}</button>
        <button type="button" disabled={busy} className={BUTTON} onClick={() => setMode(null)}>{bt("닫기", "Close")}</button>
      </div>
    </form>}
  </section>;
}
