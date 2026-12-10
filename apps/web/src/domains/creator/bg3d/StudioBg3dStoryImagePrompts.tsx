import { useEffect, useRef, useState } from "react";

import { copyStudioText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  abortOnStudioComicAuthScopeChange,
  captureStudioComicAuthScope,
  studioComicAuthScopeIsCurrent,
} from "../ai/studio-comic-auth-scope";
import {
  buildStoryImagePrompts, STORY_PROMPT_NOTE_LIMIT, STORY_PROMPT_STYLE_LIMIT,
  type StoryImagePrompt,
} from "../scene-3d/story-scene-prompts";
import type { StorySceneCue } from "../scene-3d/story-scene-cues";

interface Props {
  readonly cuts: readonly StorySceneCue[];
  readonly index: number;
  readonly disabled: boolean;
  readonly signedIn: boolean;
  readonly busy: boolean;
  readonly onBusyChange: (busy: boolean) => void;
}
interface Result extends StoryImagePrompt { readonly dataUrl: string }
type Notice = "stopped" | "failed" | "quota" | "login" | "complete";

const field = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-field p-2 text-fg focus-visible:outline-2 focus-visible:outline-accent";
const button = "min-h-11 min-w-0 rounded-lg border border-line px-2 font-semibold text-fg enabled:hover:bg-raised disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-accent";

function CopyPrompt({ text, disabled }: { readonly text: string; readonly disabled: boolean }) {
  const bt = useBilingual("StudioBg3dStoryImagePrompts");
  const [state, setState] = useState<"ready" | "busy" | "copied" | "failed">("ready");
  return <>
    <button type="button" disabled={disabled || state === "busy"} className={button} onClick={async () => {
      setState("busy");
      setState(await copyStudioText(text) ? "copied" : "failed");
    }}>
      {state === "copied" ? bt("복사했어요", "Copied") : bt("프롬프트 복사", "Copy prompts")}
    </button>
    {state === "failed" && <p role="alert">{bt("복사하지 못했어요. 위 내용을 선택해 직접 복사해 주세요.", "Select the text above and copy it manually.")}</p>}
  </>;
}

/** 프롬프트·결과는 이 화면에만 보관하고, 사용자가 요청한 컷만 무료 이미지 경로로 보낸다. */
export function StudioBg3dStoryImagePrompts({ cuts, index, disabled, signedIn, busy, onBusyChange }: Props) {
  const bt = useBilingual("StudioBg3dStoryImagePrompts");
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [style, setStyle] = useState("");
  const [notes, setNotes] = useState("");
  const [cutNotes, setCutNotes] = useState<Record<number, string>>({});
  const [results, setResults] = useState<Record<number, Result>>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [progress, setProgress] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  useEffect(() => { if (disabled) active.current?.abort(); }, [disabled]);

  const locked = disabled || busy;
  const toggle = (
    <button type="button" className={button + " w-full"} aria-expanded={open} disabled={locked}
      data-testid="bg3d-story-image-prompts" onClick={() => setOpen(!open)}>
      {bt("컷 이미지와 프롬프트", "Cut images and prompts")} · {bt(`${cuts.length}컷`, `${cuts.length} cuts`)}
    </button>
  );
  if (!open) return toggle;
  const prompts = buildStoryImagePrompts(cuts, {
    commonStyle: style, commonNotes: notes, cutNotes, selectedIndex: all ? null : index,
  });
  const text = prompts.map(({ cut, prompt }) => all ? `[Cut ${cut}]\n${prompt}` : prompt).join("\n\n");
  const missing = prompts.filter(({ cut, prompt }) => results[cut]?.prompt !== prompt);
  const queue = missing.length ? missing : prompts;
  const messages = {
    stopped: bt("생성을 멈췄어요. 완성된 컷은 내려받을 수 있어요.", "Stopped. Completed cuts are available to download."),
    failed: bt("이미지를 만들지 못했어요. 설명과 연결 상태를 확인하고 다시 시도해 주세요.", "Could not create the image. Check your prompt and connection, then retry."),
    quota: bt("무료 이미지 한도에 도달했어요. 나중에 남은 컷을 다시 요청해 주세요.", "Free image limit reached. Try the remaining cuts later."),
    login: bt("로그인 후 무료 이미지를 만들 수 있어요.", "Sign in to generate free images."),
    complete: bt("요청한 이미지를 만들었어요. 이 화면을 떠나기 전에 내려받아 주세요.", "Images ready. Download them before leaving this screen."),
  };

  async function generate() {
    if (active.current || locked || !signedIn || !queue.length) return;
    const auth = captureStudioComicAuthScope();
    if (!auth.userId) { setNotice("login"); return; }
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    const unsubscribe = abortOnStudioComicAuthScopeChange(auth, controller);
    const current = () => !signal.aborted && active.current === controller && studioComicAuthScopeIsCurrent(auth);
    onBusyChange(true);
    setProgress(`0 / ${queue.length}`);
    setNotice(null);
    try {
      const [server, raster] = await Promise.all([
        import("../studio-server-ai-client"),
        import("../planning/plotr/story-image-raster"),
      ]);
      if (!current()) return;
      if (queue.some(({ prompt }) => prompt.length > server.STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH)) {
        setNotice("failed");
        return;
      }
      for (const [position, item] of queue.entries()) {
        if (!current()) return;
        const result = await server.generateStudioServerFreeImage({ prompt: item.prompt }, signal);
        if (!current()) return;
        if (!result.ok) {
          setNotice(result.code === "free_exhausted" ? "quota" : result.code === "login_required" ? "login" : "failed");
          return;
        }
        const { dataUrl, userRemaining } = result.data;
        await raster.decodeStoryImage(dataUrl, signal);
        if (!current()) return;
        setResults((previous) => ({ ...previous, [item.cut]: { ...item, dataUrl } }));
        setProgress(`${position + 1} / ${queue.length}`);
        if (userRemaining === 0 && position + 1 < queue.length) { setNotice("quota"); return; }
      }
      setNotice("complete");
    } catch {
      if (current()) setNotice("failed");
    } finally {
      unsubscribe();
      if (active.current === controller) {
        active.current = null;
        onBusyChange(false);
        if (signal.aborted) setNotice("stopped");
      }
    }
  }

  const images = Object.values(results);
  const requestLabel = missing.length === 0
    ? bt(`${queue.length}장 다시 생성`, `Regenerate ${queue.length}`)
    : bt(`무료 이미지 ${queue.length}장 생성`, `Generate ${queue.length} free ${queue.length === 1 ? "image" : "images"}`);
  return <div className="min-w-0 space-y-2">
    {toggle}
    <div className="grid grid-cols-2 gap-1.5">
      <button type="button" className={button + " aria-pressed:bg-accent-soft"} disabled={locked}
        aria-pressed={!all} onClick={() => { setAll(false); setNotice(null); }}>{bt("현재 컷", "Current cut")}</button>
      <button type="button" className={button + " aria-pressed:bg-accent-soft"} disabled={locked}
        aria-pressed={all} onClick={() => { setAll(true); setNotice(null); }}>{bt(`전체 ${cuts.length}컷`, `All ${cuts.length} cuts`)}</button>
    </div>
    <label className="block">{bt("공통 그림체", "Shared style")}
      <input className={field} disabled={locked} maxLength={STORY_PROMPT_STYLE_LIMIT} value={style}
        placeholder={bt("선명한 웹툰 선화와 셀 채색", "Clean webtoon linework with cel shading")}
        onChange={(event) => { setStyle(event.target.value); setNotice(null); }} />
    </label>
    <label className="block">{bt("공통 추가 지시", "Shared instructions")}
      <input className={field} disabled={locked} maxLength={STORY_PROMPT_NOTE_LIMIT} value={notes}
        onChange={(event) => { setNotes(event.target.value); setNotice(null); }} />
    </label>
    <label className="block">{bt(`${index + 1}컷 추가 지시`, `Cut ${index + 1} instructions`)}
      <input className={field} disabled={locked} maxLength={STORY_PROMPT_NOTE_LIMIT} value={cutNotes[index] ?? ""}
        onChange={(event) => { setCutNotes({ ...cutNotes, [index]: event.target.value }); setNotice(null); }} />
    </label>
    <label className="block">{bt("프롬프트 미리보기", "Prompt preview")}
      <textarea className={field} rows={5} readOnly value={text} />
    </label>
    <div className="grid gap-1">
      <CopyPrompt key={text} text={text} disabled={locked || !text} />
      <p>{bt("생성을 누르면 위 설명을 무료 이미지 AI에 컷별로 보내요. 일일 한도 안에서 순서대로 만들어요.", "Generate sends each prompt to the free image AI in order, up to the daily limit.")}</p>
      {busy ? (
        <button type="button" className={button} onClick={() => active.current?.abort()}>
          {bt("생성 중단", "Stop generation")} · {progress}
        </button>
      ) : (
        <button type="button" className={button} data-testid="bg3d-story-generate-images"
          disabled={disabled || !signedIn || !queue.length} onClick={() => { void generate(); }}>{requestLabel}</button>
      )}
      {!signedIn && <p>{messages.login}</p>}
      {notice && <p role={notice === "failed" || notice === "quota" || notice === "login" ? "alert" : "status"}>{messages[notice]}</p>}
    </div>
    {images.length > 0 && <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto">
      {images.map(({ cut, dataUrl }) => {
        const extension = dataUrl.startsWith("data:image/png") ? "png" : dataUrl.startsWith("data:image/webp") ? "webp" : "jpg";
        return <a key={cut} href={dataUrl} download={`story-cut-${cut}.${extension}`}
          className="min-h-11 min-w-0 rounded-lg border border-line p-1 text-center font-semibold underline">
          <img alt="" src={dataUrl} loading="lazy" className="mb-1 aspect-square w-full object-contain" />
          {bt(`${cut}컷 내려받기`, `Download cut ${cut}`)}
        </a>;
      })}
    </div>}
  </div>;
}
