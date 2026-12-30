import { Box, ChevronLeft } from "lucide-react";
import { Suspense, useContext, useLayoutEffect, useRef, useState } from "react";

import { StudioArtworkSelectionContext, type StudioArtworkSelection } from "./studio-artwork-selection";
import type { StudioArtworkProblem } from "./studio-artwork-prop-source";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";

const PropPanel = lazyRetry(
  () => import("../reverse-kit/StudioReverseAssetKitPanel").then((module) => ({ default: module.StudioReverseAssetKitPanel })),
  "StudioReverseAssetKitPanel",
);

interface Preview {
  readonly snapshot: StudioArtworkSelection;
  readonly generation: number;
  readonly current: () => boolean;
  readonly src?: string;
}

const BUTTON = "flex min-h-11 w-full min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-2 text-xs font-semibold text-fg [word-break:keep-all] hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

export function useStudioArtworkPropAction(enabled = true, busy = false) {
  const t = useBilingual("studio.artworkProp");
  const selection = useContext(StudioArtworkSelectionContext);
  const user = useApp((state) => state.userId);
  const generation = useApp((state) => state.authGeneration);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [problem, setProblem] = useState<StudioArtworkProblem | null>(null);
  const active = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const available = enabled && selection !== null && selection.ids.length > 0;
  const locked = selection?.locked || selection?.ownerId !== user;
  const showing = available && !locked && !busy && preview !== null
    && preview.generation === generation && preview.snapshot.ownerId === user
    && preview.snapshot.documentKey === selection.documentKey && preview.snapshot.pageId === selection.pageId
    && preview.snapshot.elements === selection.elements && preview.snapshot.groups === selection.groups
    && preview.snapshot.pixels === selection.pixels && preview.snapshot.hidden === selection.hidden
    && preview.snapshot.ids.length === selection.ids.length
    && preview.snapshot.ids.every((id, index) => id === selection.ids[index]);

  function close(reason: StudioArtworkProblem | null) {
    active.current?.abort();
    active.current = null;
    returnFocus.current = true;
    setPreview(null);
    setProblem(reason);
  }

  useLayoutEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);
  useLayoutEffect(() => {
    if (preview && (!showing || !preview.current())) close("changed");
    else if (!preview && returnFocus.current) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  });
  useLayoutEffect(() => {
    if (showing) back.current?.focus();
  }, [showing]);
  useLayoutEffect(() => setProblem(null), [enabled, generation, user]);

  async function start() {
    if (!available || locked || busy || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    try {
      const valid = selection.captureValidity();
      const current = () => {
        const auth = useApp.getState();
        return !controller.signal.aborted && auth.userId === user && auth.authGeneration === generation && valid();
      };
      const request = { snapshot: selection, generation, current };
      setProblem(null);
      setPreview(request);
      const { renderStudioArtworkProp } = await import("./studio-artwork-prop-source");
      if (active.current !== controller) return;
      if (!current()) return close("changed");
      const result = await renderStudioArtworkProp(selection, controller.signal, current);
      if (active.current !== controller) return;
      if (!current()) close("changed");
      else if (!result.ok) close(result.reason);
      else setPreview({ ...request, src: result.dataUrl });
    } catch {
      if (active.current === controller && !controller.signal.aborted) close("render");
    }
  }

  if (!available) return { open: false, entry: null };
  if (showing) {
    const loading = <p role="status" className="text-xs text-fg-2">{t("선택한 그림을 준비하고 있어요…", "Preparing the selection…")}</p>;
    return { open: true, entry: (
      <section className="grid max-h-[min(70dvh,42rem)] min-w-0 gap-2 overflow-y-auto overscroll-contain px-1 pb-2 [word-break:keep-all]">
        <button ref={back} type="button" onClick={() => close(null)} className={BUTTON + " sticky top-0 z-10"}>
          <ChevronLeft size={16} aria-hidden />
          {preview.src ? t("소품 만들기 닫기", "Close prop maker") : t("준비 취소", "Cancel preparation")}
        </button>
        {preview.src ? (
          <Suspense fallback={loading}>
            <PropPanel propsOnly initialSourceDataUrl={preview.src} />
          </Suspense>
        ) : loading}
      </section>
    ) };
  }

  const reason = locked ? "locked" : problem;
  const messages = {
    locked: t("편집할 수 있는 그림을 선택해 주세요. 잠금과 숨김 상태를 확인해 주세요.", "Select editable artwork. Check for locked or hidden layers."),
    changed: t("원고나 선택이 바뀌어 준비를 중단했어요. 다시 선택해 주세요.", "The artwork or selection changed. Please select it again."),
    rights: t("이 소재는 입체 소품으로 재사용할 권리를 확인할 수 없어요. 직접 그린 그림을 선택해 주세요.", "We can’t verify permission to reuse this asset as a 3D prop. Choose your own artwork."),
    unsupported: t("효과나 마스크가 없는 그림과 선을 선택해 주세요. 픽셀 영역은 그룹 밖의 이미지 한 장에서만 쓸 수 있어요.", "Choose plain artwork or strokes. Pixel selections need a single ungrouped image."),
    empty: t("선택한 부분에 보이는 그림이 없어요.", "There’s no visible artwork in the selection."),
    budget: t("이 그림은 기기에서 처리하기에 너무 커요. 더 작은 이미지로 시도해 주세요.", "This artwork is too large for this device. Try a smaller image."),
    render: t("그림을 읽지 못했어요. 선택을 확인하고 다시 시도해 주세요.", "Couldn’t read the artwork. Check the selection and try again."),
  };
  return { open: false, entry: (
    <div className="grid min-w-0 gap-1 pb-1">
      <button type="button" className={BUTTON} ref={trigger} disabled={locked || busy} onClick={() => void start()}>
        <Box size={15} aria-hidden className="shrink-0" />
        {t("선택한 그림으로 3D 소품 만들기", "Make a 3D prop from selection")}
      </button>
      {reason && <p role="status" className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{messages[reason]}</p>}
    </div>
  ) };
}
