import { ScanLine } from "lucide-react";
import { useContext, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { StudioArtworkSelectionContext } from "../../cuttoon-editor/studio-artwork-selection";
import { captureStudioArtworkValidity } from "../../cuttoon-editor/studio-selected-artwork";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import type { StudioArtworkProblem } from "../../cuttoon-editor/studio-artwork-prop-source";
import type { CharacterShaperReferenceDrawerProps } from "./character-sculpt-ui-contract";

type Scope = Pick<CharacterShaperReferenceDrawerProps, "h" | "binding" | "mode">;
interface Read {
  readonly controller: AbortController;
  readonly current: () => boolean;
}
interface Artwork {
  readonly read: Read;
  readonly preview?: string;
  readonly confirmed?: boolean;
  readonly accepted?: boolean;
}

const action = "flex min-h-11 min-w-11 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-2 py-1.5 font-semibold text-fg hover:bg-raised disabled:opacity-50 " + STUDIO_FOCUS_RING;
const pngPrefix = "data:image/png;base64,";

/** 원고 렌더러가 만든 선택 영역만 사진 도구와 같은 File로 전달한다. 원고 이름은 쓰지 않는다. */
function artworkFile(preview: string, name: string) {
  const decoded = atob(preview.slice(pngPrefix.length));
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
  return new File([bytes], name, { type: "image/png" });
}

/** 원고는 매번 새로 확인한다. 그림이 바뀌어도 별도로 고른 로컬 파일은 같은 작업실에서 계속 쓸 수 있다. */
export function useCharacterReferenceArtwork({ h, binding, mode }: Scope, resetImage: () => void) {
  const bt = useBilingual("CharacterShaperReferenceDrawer");
  const selection = useContext(StudioArtworkSelectionContext);
  const user = useApp(state => state.userId);
  const generation = useApp(state => state.authGeneration);
  const owner = binding.precisionEditor?.owner;
  const closed = h.open === false;
  const session = useMemo(() => ({
    user, generation, owner, closed, character: h.vrm, scene: h.initialScene, model: h.activeModelId, profile: binding.profile.modelId,
  }), [user, generation, owner, closed, h.vrm, h.initialScene, h.activeModelId, binding.profile.modelId]);
  const live = useRef({ session, selection });
  const active = useRef<Read | null>(null);
  const [artwork, setArtwork] = useState<Artwork | null>(null);
  const [problem, setProblem] = useState<StudioArtworkProblem | null>(null);
  const [sessionKey, setSessionKey] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const fileTrigger = useRef<HTMLButtonElement>(null);
  const consent = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const available = !closed && selection && selection.ids.length > 0 && selection.ownerId === user && !selection.locked;

  function sameSession() {
    const state = useApp.getState();
    return !closed && live.current.session === session && state.userId === user && state.authGeneration === generation;
  }

  function clear(reason: StudioArtworkProblem | null = null) {
    if (reason && mode === "reference") returnFocus.current = true;
    active.current?.controller.abort();
    active.current = null;
    setProblem(reason);
    setArtwork(null);
    resetImage();
  }

  function check(read: Read) {
    if (active.current !== read) return false;
    if (read.current()) return true;
    clear("changed");
    return false;
  }

  const clearFromLayout = useEffectEvent(clear);

  useLayoutEffect(() => () => {
    active.current?.controller.abort();
    active.current = null;
  }, []);
  useLayoutEffect(() => {
    const previous = live.current;
    live.current = { session, selection };
    if (previous.session !== session) {
      // 같은 모델을 다른 문서로 연 경우에도 사진 스캐너가 이전 후보와 비동기 판독을 버려야 한다.
      setSessionKey(key => key + 1);
      clearFromLayout(artwork ? "changed" : null);
    } else if (active.current && !active.current.current()) {
      clearFromLayout("changed");
    } else if (artwork && (mode === "webcam" || (mode === "photo" && !artwork.accepted))) {
      clearFromLayout();
    }
    if (returnFocus.current && !artwork) {
      returnFocus.current = false;
      (trigger.current ?? fileTrigger.current)?.focus();
    }
  }, [session, selection, artwork, mode]);
  useLayoutEffect(() => {
    if (mode !== "reference" || !artwork?.read) return;
    if (artwork?.preview) consent.current?.focus();
    else cancel.current?.focus();
  }, [mode, artwork?.preview, artwork?.read, artwork?.accepted]);

  async function open() {
    if (!available || !selection || active.current || !sameSession()) return;
    clear();
    const controller = new AbortController();
    let valid: () => boolean;
    try {
      valid = captureStudioArtworkValidity(selection, () => live.current.selection);
    } catch {
      return clear("changed");
    }
    const read = { controller, current: () => !controller.signal.aborted && sameSession() && valid() };
    active.current = read;
    if (!check(read)) return;
    setArtwork({ read });
    try {
      const { renderStudioArtworkProp } = await import("../../cuttoon-editor/studio-artwork-prop-source");
      if (!check(read)) return;
      const result = await renderStudioArtworkProp(selection, controller.signal, read.current);
      if (!check(read)) return;
      if (!result.ok) return clear(result.reason);
      if (!result.dataUrl.startsWith(pngPrefix) || result.dataUrl.length === pngPrefix.length) return clear("render");
      setArtwork({ read, preview: result.dataUrl });
    } catch {
      if (check(read)) clear("render");
    }
  }

  function accept(readFile: (file: File) => void) {
    if (!artwork?.preview || !artwork.confirmed || artwork.accepted || !check(artwork.read)) return;
    try {
      const file = artworkFile(artwork.preview, bt("원고 선택.png", "Selected artwork.png"));
      setArtwork({ ...artwork, accepted: true });
      readFile(file);
    } catch {
      clear("render");
    }
  }

  const messages = {
    changed: bt("원고 선택이나 편집 대상이 바뀌었어요. 다시 선택해 주세요.", "The selection or character changed. Choose the artwork again."),
    rights: bt("이 그림은 이용 권리가 제한돼요. 직접 그린 레이어를 선택해 주세요.", "Usage rights are restricted. Choose a layer you drew."),
    locked: bt("잠금이 풀린 보이는 그림을 선택해 주세요.", "Select visible, unlocked artwork."),
    empty: bt("선택한 곳에 그림이 없어요. 범위를 다시 골라 주세요.", "The selection is empty. Select an area containing artwork."),
    unsupported: bt("편집할 수 있는 그림 레이어나 이미지 영역을 선택해 주세요.", "Choose an editable drawing layer or image area."),
    budget: bt("그림이 너무 커요. 더 작은 영역을 선택해 주세요.", "This artwork is too large. Select a smaller area."),
    render: bt("그림을 열지 못했어요. 다시 시도하거나 이미지 파일을 골라 주세요.", "Could not open the artwork. Try again or choose an image file."),
  };
  const notice = problem && <p role="alert" className="text-xs font-semibold leading-relaxed text-bad [word-break:keep-all]">{messages[problem]}</p>;
  function controls(readFile: (file: File) => void) {
    if (!artwork && !available && !notice) return null;
    return (
      <div className="mt-2 grid min-w-0 gap-2 text-left text-xs leading-relaxed text-fg [word-break:keep-all] [overflow-wrap:anywhere]">
        {notice}
        {!artwork && available && (
          <button type="button" ref={trigger} className={action} onClick={() => void open()}>
            <ScanLine size={16} aria-hidden className="shrink-0" />
            {problem ? bt("원고 선택 다시 읽기", "Retry selected artwork") : bt("원고에서 선택한 그림 사용", "Use selected artwork")}
          </button>
        )}
        {artwork && <>
          {artwork.preview ? <>
            <img src={artwork.preview} className="mx-auto max-h-40 max-w-full rounded-lg bg-raised object-contain"
              alt={bt("참고할 원고 선택 영역", "Selected artwork for reference")}
              onError={() => { if (check(artwork.read)) clear("render"); }} />
            <label className="flex min-h-11 cursor-pointer items-center gap-2">
              <input type="checkbox" ref={consent} className={"size-4 shrink-0 accent-accent " + STUDIO_FOCUS_RING}
                checked={!!artwork.confirmed} onChange={event => {
                  if (!check(artwork.read)) return;
                  if (artwork.accepted) { returnFocus.current = true; clear(); }
                  else setArtwork({ ...artwork, confirmed: event.currentTarget.checked });
                }} />
              {bt("직접 그렸거나 이용 허락을 받은 그림입니다.", "I drew this or have permission to use it.")}
            </label>
            {!artwork.accepted && <button className={action} type="button" disabled={!artwork.confirmed} onClick={() => accept(readFile)}>
              {bt("이 기기에서 색과 조합 추천", "Suggest colors and presets on this device")}
            </button>}
          </> : <span role="status">{bt("선택한 그림을 준비하고 있어요.", "Preparing the selected artwork…")}</span>}
          <button type="button" ref={cancel} className={action} onClick={() => { returnFocus.current = true; clear(); }}>
            {artwork.preview ? bt("원고 그림 닫기", "Close artwork") : bt("준비 취소", "Cancel preparation")}
          </button>
        </>}
      </div>
    );
  }

  function current() {
    if (!sameSession()) return false;
    return !artwork || check(artwork.read);
  }
  return { clear, controls, current, fileTrigger, notice, sessionKey, sameSession };
}
