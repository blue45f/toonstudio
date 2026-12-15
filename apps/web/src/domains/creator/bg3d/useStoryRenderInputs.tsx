import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { referencesForCut, StoryRenderCapture, type RenderInput, type StoryReferences } from "./story-render-input";

const control = "min-h-11 min-w-0 rounded-lg border border-line bg-card px-2 text-sm font-medium text-fg disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-accent";
type Slot = "character" | "style" | "shot";

async function readReference(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || !file.size || file.size > 12 * 1024 * 1024) throw new Error("참조 이미지 형식 또는 크기 오류");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (image.naturalWidth * image.naturalHeight > 16_777_216) throw new Error("참조 이미지 해상도 초과");
    const canvas = document.createElement("canvas");
    const ratio = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("참조 이미지 캔버스 오류");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally { URL.revokeObjectURL(url); }
}

/** 장면은 해당 컷에만, 등장인물·화풍 참고 자료는 같은 작업의 모든 컷에 적용한다. */
export function useStoryRenderInputs(cut: number, disabled: boolean, standalone = false) {
  const bt = useBilingual("StudioStoryRenderInputs");
  const signedIn = useApp(s => Boolean(s.userId?.trim()) && s.userId?.trim() !== "guest");
  const capture = useContext(StoryRenderCapture);
  const [inputs, setInputs] = useState<StoryReferences>({ shots: {} });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const serial = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const capturing = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => { capturing.current?.abort(); }, [cut]);
  const shot = inputs.shots[cut];
  const locked = disabled || loading;
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  useEffect(() => { if (disabled) pending.current?.abort(); }, [disabled]);

  function change(slot: Slot, next?: RenderInput) {
    setInputs(previous => {
      if (slot !== "shot") return { ...previous, [slot]: next };
      const shots = { ...previous.shots };
      if (next) shots[cut] = next;
      else delete shots[cut];
      return { ...previous, shots };
    });
    setMessage(""); setError("");
  }
  async function perform(op: Slot | "save", file?: File) {
    if (disabled || pending.current) return;
    const auth = captureStudioComicAuthScope();
    const controller = new AbortController();
    const { signal } = controller;
    const unsubscribe = abortOnStudioComicAuthScopeChange(auth, controller);
    const current = () => !signal.aborted && studioComicAuthScopeIsCurrent(auth);
    pending.current = controller;
    if (op === "shot") capturing.current = controller;
    setLoading(true); setMessage(""); setError("");
    try {
      if (op === "save") {
        if (!auth.userId || !shot) return;
        const { saveStoryGalleryImage } = await import("../scene-3d/story-image-gallery");
        if (!current()) return;
        await saveStoryGalleryImage({ source: "capture", cut, dataUrl: shot.preview, style: "", prompt: bt("3D 장면 캡처", "3D scene capture") }, signal);
        if (current()) setMessage(bt(`${cut}컷을 보관함에 저장했어요.`, `Saved shot ${cut} to the gallery.`));
        return;
      }
      const preview = file ? await readReference(file) : await capture?.(signal);
      if (!current()) return;
      if (!preview) throw new Error("참조 이미지를 가져오지 못했어요.");
      if (op === "shot" && Object.entries(inputs.shots).reduce((n, [id, saved]) =>
        Number(id) === cut ? n : n + saved.preview.length + saved.image.base64.length, preview.length + 512 * 1024) > 64 * 1024 * 1024) {
        setError(bt("기존 장면을 내려받거나 보관한 뒤 일부를 해제해 주세요.", "Save and remove some shots to free memory."));
        return;
      }
      const { prepareStudioFreeImageReference } = await import("../ai/studio-ai-free-image-reference");
      const image = await prepareStudioFreeImageReference(preview, 512);
      if (!image) throw new Error("참조 이미지 변환 오류");
      if (current()) change(op, { preview, image, revision: ++serial.current });
    } catch {
      if (current()) setError(op === "save" ? bt("보관하지 못했어요. 장면을 내려받거나 다시 시도해 주세요.", "Could not save. Download the shot or retry.")
        : file ? bt("12MB 이하, 1,677만 화소 이하인 PNG·JPEG·WebP 이미지를 선택하세요.", "Choose a PNG, JPEG or WebP under 12 MB and 16 MP.")
          : bt("3D 화면 준비가 끝나면 다시 캡처해 주세요.", "Wait for the 3D view to finish loading and capture again."));
    } finally {
      unsubscribe();
      if (capturing.current === controller) capturing.current = null;
      if (pending.current === controller) { pending.current = null; setLoading(false); }
    }
  }
  const forCut = (n: number) => referencesForCut(inputs, n).map(({ entry }) => entry.image);
  const keyForCut = (n: number) => referencesForCut(inputs, n).map(({ entry, slot }) => `${slot}-${entry.revision}`).join(",");
  function withGuidance(n: number, prompt: string) {
    const roles = referencesForCut(inputs, n).map(({ instruction }, i) => `Image ${i}: ${instruction}`);
    return [...roles, prompt].join("\n");
  }
  async function checkQueue(cuts: readonly number[], signal: AbortSignal) {
    const count = Math.max(0, ...cuts.map(n => forCut(n).length));
    if (!count) return;
    setError("");
    const { getStudioServerAiStatusQuiet } = await import("../workspace/server-ai-client");
    const status = await getStudioServerAiStatusQuiet(signal);
    signal.throwIfAborted();
    const limit = status.images?.references;
    if (!limit?.configured || count > Math.min(4, limit.maxReferences) || limit.maxEdge < 512) {
      const reason = bt("현재 모델로는 선택한 참조를 모두 전송할 수 없어요. 참조 수와 모델 설정을 확인하세요.",
        "This model cannot accept all the selected images. Check the reference count and model settings.");
      setError(reason);
      throw new Error(reason);
    }
  }
  function fileInput(slot: "character" | "style", label: string) {
    return <label className="grid min-w-0 gap-1 text-sm">{label}
      <input type="file" disabled={locked} accept="image/png,image/jpeg,image/webp"
        className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-field p-1 text-fg file:min-h-11"
        onChange={event => {
          const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
          if (file) void perform(slot, file);
        }} />
    </label>;
  }
  function thumbnail(slot: Slot, label: string, value?: RenderInput) {
    if (!value) return null;
    return <div className="flex min-w-0 flex-wrap items-center gap-2">
      <img alt={label} src={value.preview} className="h-16 w-24 max-w-full rounded-md bg-card object-contain" />
      <button type="button" className={control} disabled={locked} onClick={() => change(slot)}>
        {label} {bt("해제", "Remove")}
      </button>
    </div>;
  }
  const count = Object.keys(inputs.shots).length;
  const shotLabel = bt(`${cut}컷 장면`, `Shot ${cut}`);
  const controls = <details className="min-w-0 rounded-lg border border-line p-2 text-sm text-fg" data-testid="story-render-references">
    <summary className="min-h-11 cursor-pointer py-3 font-semibold">{standalone ? bt("현재 장면 저장", "Save scene") : bt("3D 장면과 참조 이미지", "3D shot and references")} ({count})</summary>
    <div className="grid min-w-0 gap-2">
      <button type="button" disabled={locked || !capture} className={control} data-testid="story-capture-view"
        onClick={() => { void perform("shot"); }}>{bt(`현재 화면을 ${cut}컷에 담기`, `Capture current view for shot ${cut}`)}</button>
      {thumbnail("shot", shotLabel, shot)}
      {shot && <div className="flex flex-wrap gap-2">
        <a href={shot.preview} download={`scene-${cut}.png`} className={control + " grid place-items-center underline"}>{bt("장면 PNG", "Save PNG")}</a>
        {signedIn && <button type="button" className={control} disabled={locked} onClick={() => { void perform("save"); }}>{bt("장면 보관", "Save shot")}</button>}
      </div>}
      {!standalone && <>
      {fileInput("character", bt("공통 캐릭터", "Character for all shots"))}
      {thumbnail("character", bt("캐릭터", "Character"), inputs.character)}
      {fileInput("style", bt("공통 화풍", "Style for all shots"))}
      {thumbnail("style", bt("화풍", "Style"), inputs.style)}
      <p>{bt("장면을 편집했다면 다시 담아 주세요. 생성할 때 각 컷의 캡처와 공통 참조를 이미지 AI로 보냅니다.",
        "Capture again after editing. Generation sends the saved view for each shot and the shared references to the image model.")}</p>
      </>}
      {loading && <p role="status">{bt("이미지를 준비하고 있어요.", "Preparing image…")}</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </details>;
  return { controls, loading, forCut, keyForCut, withGuidance, checkQueue };
}
