import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dInitialLocation } from "./studio-bg3d-location-offer";

export interface StudioBg3dLocationChange {
  readonly key: string;
  readonly name: string;
  readonly actorCount: number;
  readonly keepLinkedActor?: boolean;
  readonly cameraLocked: boolean;
  readonly accepts: (modelId: string) => boolean;
  readonly replace: (modelId: string, signal: AbortSignal) => Promise<boolean>;
}

/** 원고 인물에 맞춘 첫 배치와 선택한 장소 교체는 요청을 한 번에 하나만 받는다. */
export function useStudioBg3dLocationChange(
  offer: StudioBg3dLocationChange | undefined,
  busy: boolean,
  onChanged?: (first: boolean) => void,
  initial?: StudioBg3dInitialLocation,
) {
  const bt = useBilingual("StudioBg3dLocationChange");
  const [selected, setSelected] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [loading, setLoading] = useState<{ name: string; first: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const active = selected !== null;
  const current = active && offer?.key === selected ? offer : undefined;
  const starter = !active && !offer ? initial : undefined;
  const action = current ?? (manual ? undefined : starter);

  useEffect(() => () => { request.current?.abort(); }, []);

  function cancel() {
    request.current?.abort();
    request.current = null;
    setLoading(null);
    setFailed(false);
    setSelected(null);
  }

  async function select(id: string, name: string) {
    if (busy || request.current || !action?.accepts(id)) return;
    const controller = new AbortController();
    request.current = controller;
    const first = "place" in action;
    setLoading({ name, first });
    setFailed(false);
    try {
      const changed = first ? await action.place(id, controller.signal) : await action.replace(id, controller.signal);
      if (controller.signal.aborted) return;
      if (changed) {
        setSelected(null);
        onChanged?.(first);
      } else setFailed(true);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (request.current === controller && !controller.signal.aborted) {
        request.current = null;
        setLoading(null);
      }
    }
  }

  const movement = current?.keepLinkedActor
    ? bt("원고 인물과 카메라는 그대로 두고 새 장소를 발밑에 맞춰요.", "Keep the page character and camera in place and fit the set to their feet.")
    : current?.actorCount === 2
    ? bt("두 인물을 새 장소의 대화 위치로 옮겨요.", "Both actors will move to conversation marks in the new location.")
    : current?.actorCount === 1 ? bt("인물을 새 장소의 촬영 위치로 옮겨요.", "The actor will move to the new location’s mark.") : "";
  const camera = current?.keepLinkedActor ? "" : current?.cameraLocked
    ? bt("잠긴 카메라는 그대로 둬요.", "The locked camera will stay in place.")
    : bt("카메라는 추천 구도로 바뀌어요.", "The camera will use the suggested framing.");
  const fitting = !!starter && !manual;
  const firstFailure = <p role="alert" className="text-xs leading-5 text-warn [word-break:keep-all]">{bt(
    "배치하지 못했어요. 인물을 그대로 두었어요. 다시 누르거나 다른 장소를 골라 주세요.",
    "Couldn’t place the location. The character is unchanged. Try again or choose another location.",
  )}</p>;
  const controls = starter || loading?.first ? (
    <div className="mb-2 space-y-2 text-xs leading-relaxed text-fg [word-break:keep-all]">
      <div role="group" aria-label={bt("장소 배치 방식", "Location placement")}
        className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-card p-1">
        {[false, true].map(direct => <button type="button" key={String(direct)}
          className="min-h-11 rounded-lg border border-transparent px-2 font-bold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent aria-pressed:border-accent aria-pressed:bg-accent-soft"
          aria-pressed={manual === direct} disabled={!loading && busy}
          onClick={() => { if (manual !== direct) { cancel(); setManual(direct); } }}>
          {direct ? bt("직접 놓기", "Place manually") : bt("인물에 맞춤", "Fit to character")}
        </button>)}
      </div>
      {loading ? <div className="flex items-center justify-between gap-2">
        <span role="status">{bt(`${loading.name} 맞추는 중…`, `Fitting ${loading.name}…`)}</span>
        <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-2"
          onClick={cancel}>{bt("취소", "Cancel")}</button>
      </div> : failed ? firstFailure : <p>{manual
        ? bt("장소를 고른 뒤 화면을 눌러 위치를 정해요.", "Choose a location, then tap the scene to place it.")
        : bt("장소를 고르면 인물의 양발에 바닥을 맞춰요.", "Select a location to fit the ground to both feet.")}</p>}
    </div>
  ) : offer || active ? (
    <div className="my-2 space-y-1 text-xs leading-relaxed text-fg [word-break:keep-all]">
      <button type="button" aria-pressed={active} disabled={!active && busy}
        className="min-h-11 w-full rounded-lg border border-line bg-card px-2 py-2 font-bold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 aria-pressed:border-accent aria-pressed:bg-accent-soft"
        onClick={() => active ? cancel() : offer && setSelected(offer.key)}>
        {active ? bt("장소 바꾸기 취소", "Cancel location change") : bt("선택한 장소 바꾸기", "Change selected location")}
      </button>
      {active && <p role="status">
        {!current ? bt("선택이 바뀌었어요. 취소한 뒤 다시 선택해 주세요.", "Selection changed. Cancel and select the location again.")
          : loading ? bt(`${loading.name} 불러오는 중…`, `Loading ${loading.name}…`)
            : [bt(`${current.name} 대신 쓸 장소를 골라 주세요.`, `Pick a replacement for ${current.name}.`), movement, camera].filter(Boolean).join(" ")}
      </p>}
      {failed && <p role="alert">{current?.keepLinkedActor
        ? bt("원래 장면을 유지했어요. 인물의 연결과 발 위치를 확인하거나 다른 장소를 골라 주세요.", "The scene is unchanged. Check the character link and footing, or choose another location.")
        : bt("장소를 바꾸지 못했어요. 다시 시도하거나 취소한 뒤 일반 추가를 이용하세요.", "Could not change the location. Retry or cancel to add normally.")}</p>}
    </div>
    // 받는 사이에 맞출 인물이 사라져도 누른 결과는 알린다.
  ) : failed && firstFailure;
  return {
    active, controls, select, cancel, fitting, pending: !!loading,
    fits: (id: string) => starter?.accepts(id) === true,
    disabled: (id: string) => !!loading || ((active || fitting) && (busy || !action?.accepts(id))),
  };
}
