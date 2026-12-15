import { useEffect, useRef, useState } from "react";

import { useApp } from "@/shared/lib/store";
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
import { MAX_STORY_IMAGE_BYTES } from "../planning/story-beats/story-image-model";
import { hasStoryGalleryAccount, readStoryGalleryImage, saveStoryGalleryImage } from "../scene-3d/story-image-gallery";
import { StudioBg3dStoryGallery } from "./StudioBg3dStoryGallery";
import { useStoryRenderInputs } from "./useStoryRenderInputs";
import type { StorySceneCue } from "../scene-3d/story-scene-cues";

interface Props {
  readonly cuts: readonly StorySceneCue[];
  readonly index: number;
  readonly disabled: boolean;
  readonly signedIn: boolean;
  readonly busy: boolean;
  readonly onBusyChange: (busy: boolean) => void;
}
interface Result extends StoryImagePrompt {
  readonly dataUrl: string;
  readonly referenceKey: string;
  readonly style: string;
  readonly galleryId: string | null;
  readonly sentPrompt: string;
}
type Notice = "stopped" | "failed" | "quota" | "login" | "complete" | "capacity" | "unavailable";

// 저장 완료 원본은 최대 6장, base64 24 MiB까지만 유지한다.
// 보관 실패 원본은 별도 40 MiB 안에서 다음 한 장의 최대 크기를 미리 확보한다.
const previewLimit = 24 * 1024 * 1024;
const pendingLimit = 40 * 1024 * 1024;
const maxImageChars = Math.ceil(MAX_STORY_IMAGE_BYTES / 3) * 4 + 32;

function remember(previous: Record<number, Result>, latest: Result): Record<number, Result> {
  const next = { ...previous, [latest.cut]: latest };
  const stored = Object.values(next).filter(image => image.galleryId && image.dataUrl);
  let size = stored.reduce((sum, image) => sum + image.dataUrl.length, 0);
  let count = stored.length;
  for (const image of stored) {
    if (count <= 6 && size <= previewLimit) break;
    if (image === latest) continue;
    next[image.cut] = { ...image, dataUrl: "" };
    size -= image.dataUrl.length;
    count -= 1;
  }
  return next;
}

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

/** 생성 결과는 기기에 보관한다. 보관 실패 시 현재 화면의 원본을 유지해 재시도·다운로드를 지원한다. */
export function StudioBg3dStoryImagePrompts({ cuts, index, disabled, signedIn: allowed, busy, onBusyChange }: Props) {
  const bt = useBilingual("StudioBg3dStoryImagePrompts");
  const account = useApp((state) => state.userId);
  const signedIn = allowed && hasStoryGalleryAccount(account);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [style, setStyle] = useState("");
  const [notes, setNotes] = useState("");
  const [cutNotes, setCutNotes] = useState<Record<number, string>>({});
  const [results, setResults] = useState<Record<number, Result>>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [progress, setProgress] = useState("");
  const renders = useStoryRenderInputs(index + 1, disabled || busy);
  const [retrying, setRetrying] = useState(false);
  const [opening, setOpening] = useState<number | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  useEffect(() => { if (disabled) active.current?.abort(); }, [disabled]);

  const locked = disabled || busy || retrying || opening !== null;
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
  const text = prompts.map(({ cut, prompt }) => ({ cut, prompt: renders.withGuidance(cut, prompt) })).map(({ cut, prompt }) => all ? `[Cut ${cut}]\n${prompt}` : prompt).join("\n\n");
  const missing = prompts.filter(({ cut, prompt }) => results[cut]?.prompt !== prompt || results[cut]?.referenceKey !== renders.keyForCut(cut));
  const queue = missing.length ? missing : prompts;
  const images = Object.values(results);
  const pending = images.filter((item) => !item.galleryId);
  const pendingSize = pending.reduce((size, item) => size + item.dataUrl.length, 0);
  const atCapacity = pendingSize + maxImageChars > pendingLimit;
  const replacesPending = queue.some(({ cut }) => pending.some((item) => item.cut === cut));
  const messages = {
    capacity: bt("저장되지 않은 원본을 보호하려고 생성을 멈췄어요. 기기에 다시 저장한 후 계속해 주세요.", "Generation paused to protect unsaved originals. Retry saving before continuing."),
    unavailable: bt("원본을 열 수 없어요. 보관함과 휴지통을 확인해 주세요.", "Could not open the original. Check your gallery and trash."),
    stopped: bt("생성을 멈췄어요. 완성된 컷은 내려받을 수 있어요.", "Stopped. Completed cuts are available to download."),
    failed: bt("이미지를 만들지 못했어요. 설명과 연결 상태를 확인하고 다시 시도해 주세요.", "Could not create the image. Check your prompt and connection, then retry."),
    quota: bt("무료 이미지 한도에 도달했어요. 나중에 남은 컷을 다시 요청해 주세요.", "Free image limit reached. Try the remaining cuts later."),
    login: bt("로그인 후 무료 이미지를 만들 수 있어요.", "Sign in to generate free images."),
    complete: bt("요청한 이미지를 만들었어요. 다른 기기에서 쓰려면 내려받아 주세요.", "Images ready. Download them for use on another device."),
  };

  async function keep(image: Result, signal?: AbortSignal): Promise<Result> {
    try {
      const entry = await saveStoryGalleryImage({ cut: image.cut, prompt: image.sentPrompt, style: image.style, dataUrl: image.dataUrl }, signal);
      return { ...image, galleryId: entry.id };
    } catch {
      // 생성과 기기 저장은 별개다. 화면의 원본을 유지해 저장만 재시도한다.
      return image;
    }
  }

  async function reopen(image: Result) {
    if (!image.galleryId || locked || !signedIn) return;
    const auth = captureStudioComicAuthScope();
    if (auth.userId !== account) return;
    setOpening(image.cut);
    setNotice(null);
    try {
      const entry = await readStoryGalleryImage(image.galleryId);
      if (!studioComicAuthScopeIsCurrent(auth)) return;
      if (!entry) { setNotice("unavailable"); return; }
      setResults(previous => previous[image.cut] === image ? remember(previous, { ...image, dataUrl: entry.dataUrl }) : previous);
    } catch {
      if (studioComicAuthScopeIsCurrent(auth)) setNotice("unavailable");
    } finally { setOpening(null); }
  }

  function releasePreviews() {
    setResults(previous => {
      const next = { ...previous };
      for (const item of Object.values(next)) {
        if (item.galleryId && item.dataUrl) next[item.cut] = { ...item, dataUrl: "" };
      }
      return next;
    });
  }

  async function retrySave() {
    if (locked || !signedIn) return;
    const auth = captureStudioComicAuthScope();
    if (auth.userId !== account) return;
    setRetrying(true);
    try {
      for (const image of pending) {
        if (!studioComicAuthScopeIsCurrent(auth)) break;
        const kept = await keep(image);
        if (!studioComicAuthScopeIsCurrent(auth)) break;
        if (kept.galleryId) setResults((previous) => previous[image.cut] === image ? remember(previous, kept) : previous);
      }
      setNotice(value => value === "capacity" ? null : value);
    } finally { setRetrying(false); }
  }

  async function generate() {
    if (active.current || locked || renders.loading || !signedIn || !queue.length || replacesPending || atCapacity) return;
    const auth = captureStudioComicAuthScope();
    if (!hasStoryGalleryAccount(auth.userId) || account !== auth.userId) { setNotice("login"); return; }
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
        import("../workspace/server-ai-client"),
        import("../planning/story-beats/story-image-raster"),
      ]);
      if (!current()) return;
      await renders.checkQueue(queue.map((item) => item.cut), signal);
      if (!current()) return;
      if (queue.some(({ cut, prompt }) => renders.withGuidance(cut, prompt).length > server.STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH)) {
        setNotice("failed");
        return;
      }
      let retained = pendingSize;
      for (const [position, item] of queue.entries()) {
        if (retained + maxImageChars > pendingLimit) { setNotice("capacity"); return; }
        if (!current()) return;
        const references = renders.forCut(item.cut);
        const sentPrompt = renders.withGuidance(item.cut, item.prompt);
        const result = await server.generateStudioServerFreeImage({
          prompt: sentPrompt, ...(references.length ? { references } : {}),
        }, signal);
        if (!current()) return;
        if (!result.ok) {
          setNotice(result.code === "free_exhausted" ? "quota" : result.code === "login_required" ? "login" : "failed");
          return;
        }
        const { dataUrl, userRemaining } = result.data;
        await raster.decodeStoryImage(dataUrl, signal);
        if (!current()) return;
        const image: Result = { ...item, dataUrl, style, galleryId: null, sentPrompt, referenceKey: renders.keyForCut(item.cut) };
        const kept = await keep(image, signal);
        if (active.current === controller && studioComicAuthScopeIsCurrent(auth)) {
          if (!kept.galleryId) retained += kept.dataUrl.length;
          setResults((previous) => remember(previous, kept));
        }
        if (!current()) return;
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

  const requestLabel = missing.length === 0
    ? bt(`${queue.length}장 다시 생성`, `Regenerate ${queue.length}`)
    : bt(`무료 이미지 ${queue.length}장 생성`, `Generate ${queue.length} free ${queue.length === 1 ? "image" : "images"}`);
  return <div className="min-w-0 space-y-2">
    {toggle}
    <StudioBg3dStoryGallery disabled={locked} onStyle={(value) => { setStyle(value); setNotice(null); }} />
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
    {renders.controls}
    <label className="block">{bt("프롬프트 미리보기", "Prompt preview")}
      <textarea className={field} rows={5} readOnly value={text} />
    </label>
    <div className="grid gap-1">
      <CopyPrompt key={text} text={text} disabled={locked || !text} />
      <p>{bt("생성을 누르면 컷별 설명과 선택한 참조 이미지를 무료 이미지 AI에 보내고 결과와 설명을 이 기기의 보관함에 저장해요.", "Generate sends prompts and selected reference images to the free image AI and saves results with their prompts on this device.")}</p>
      {busy ? (
        <button type="button" className={button} onClick={() => active.current?.abort()}>
          {bt("생성 중단", "Stop generation")} · {progress}
        </button>
      ) : (
        <button type="button" className={button} data-testid="bg3d-story-generate-images"
          disabled={locked || renders.loading || !signedIn || !queue.length || replacesPending || atCapacity} onClick={() => { void generate(); }}>{requestLabel}</button>
      )}
      {!signedIn && <p>{messages.login}</p>}
      {notice && <p role={notice === "failed" || notice === "quota" || notice === "login" || notice === "unavailable" ? "alert" : "status"}>{messages[notice]}</p>}
    </div>
    {pending.length > 0 && <div className="space-y-1 text-fg" aria-live="polite">
      <p>{bt("기기 보관 실패 · " + pending.map(({ cut }) => cut).join(", ") + "컷. 화면을 닫기 전에 원본을 내려받고 저장 공간을 확인해 주세요.",
        "Not saved on this device · cuts " + pending.map(({ cut }) => cut).join(", ") + ". Download before leaving and check storage.")}</p>
      {atCapacity && notice !== "capacity" && <p>{messages.capacity}</p>}
      <button type="button" className={button} disabled={locked} onClick={() => { void retrySave(); }}>
        {retrying ? bt("저장 중…", "Saving…") : bt("생성 없이 다시 저장", "Retry saving without regenerating")}
      </button>
    </div>}
    {images.length > 0 && !pending.length && <p>{bt("이 기기의 컷 보관함에 저장했어요.", "Saved to this device’s cut gallery.")}</p>}
    {images.some((item) => item.galleryId && item.dataUrl) && <button type="button" className={button}
      disabled={locked} onClick={releasePreviews}>
      {bt("저장한 미리보기 닫기", "Close saved previews")}
    </button>}
    {images.length > 0 && <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto">
      {images.map((image) => {
        const { cut, dataUrl } = image;
        if (!dataUrl) return <button type="button" key={cut} className={button} disabled={locked}
          onClick={() => { void reopen(image); }}>
          {opening === cut ? bt("원본 여는 중…", "Opening…") : bt(`${cut}컷 원본 다시 열기`, `Reopen cut ${cut}`)}
        </button>;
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
