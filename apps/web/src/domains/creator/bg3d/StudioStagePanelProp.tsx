"use no memo";
import { Suspense, useContext, useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";
import { StudioArtworkSelectionContext } from "../cuttoon-editor/studio-artwork-selection";
import { captureStudioArtworkValidity } from "../cuttoon-editor/studio-selected-artwork";
import type { StudioArtworkProblem } from "../cuttoon-editor/studio-artwork-prop-source";
import type { StudioReverseAssetKitPanelProps } from "../reverse-kit/StudioReverseAssetKitPanel";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { readStageImportLayout } from "./studio-stage-actor-spawner";

const PanelPropKit = lazyRetry(
  () => import("../reverse-kit/StudioReverseAssetKitPanel").then(m => ({ default: m.StudioReverseAssetKitPanel })),
  "StudioReverseAssetKitPanel",
);

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly ready: boolean;
  readonly onPlaced: () => void;
}

type Input = { kind: "file" } | {
  kind: "artwork";
  controller: AbortController;
  current: () => boolean;
  preview?: string;
};

const button = "min-h-11 min-w-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

/** 같은 배역과 파일을 쓰는 다른 원고로 분석 중인 그림이나 배치 요청이 넘어가지 않게 한다. */
export function StudioStagePanelProp(props: Props) {
  const { h } = props;
  const user = useApp(state => state.userId);
  const generation = useApp(state => state.authGeneration);
  const scope = JSON.stringify([
    user, generation, h.open, h.sharedStageSessionScopeKey, h.operation, h.cutWorkId, h.cutDocumentKey, h.cutTeamDocument,
    h.recoveryScope?.authUserId, h.recoveryScope?.workId, h.cutCopy?.source.bundleId, h.cutCopy?.frameId,
  ]);
  return <PanelPropSession key={scope} {...props} />;
}

function PanelPropSession({ h, ready, onPlaced }: Props) {
  const bt = useBilingual("StudioStagePanelProp");
  const selection = useContext(StudioArtworkSelectionContext);
  const { userId, authGeneration } = useApp.getState();
  const [input, setInput] = useState<Input>({ kind: "file" });
  const [issue, setIssue] = useState<StudioArtworkProblem>();
  const live = useRef({ h, ready, selection, input, mounted: true });
  const pending = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focus = useRef(false);
  const available = selection && selection.ids.length > 0 && !selection.locked && selection.ownerId === userId;

  function currentSession() {
    const auth = useApp.getState();
    return live.current.mounted && live.current.h.open && !live.current.h.frozenCut
      && auth.userId === userId && auth.authGeneration === authGeneration;
  }

  function changeInput(next: Input, problem?: StudioArtworkProblem) {
    const previous = live.current.input;
    live.current.input = next;
    if (previous.kind === "artwork" && (next.kind === "file" || previous.controller !== next.controller)) {
      previous.controller.abort();
    }
    pending.current?.abort();
    pending.current = null;
    focus.current = true;
    setIssue(problem);
    setInput(next);
  }

  useLayoutEffect(() => () => {
    live.current.mounted = false;
    const current = live.current.input;
    if (current.kind === "artwork") current.controller.abort();
    pending.current?.abort();
    pending.current = null;
  }, []);
  useLayoutEffect(() => {
    live.current = { h, ready, selection, input, mounted: true };
    if (input.kind === "artwork" && !input.current()) {
      changeInput({ kind: "file" }, "changed");
    } else if (focus.current) {
      focus.current = false;
      trigger.current?.focus();
    }
  });

  async function openSelection() {
    if (!selection || !available || !live.current.ready || !currentSession() || pending.current || live.current.input !== input) return;
    const controller = new AbortController();
    try {
      const valid = captureStudioArtworkValidity(selection, () => live.current.selection);
      const current = () => !controller.signal.aborted && currentSession() && valid();
      const reading = { kind: "artwork", controller, current } as const;
      if (!current()) return changeInput({ kind: "file" }, "changed");
      changeInput(reading);
      const { renderStudioArtworkProp } = await import("../cuttoon-editor/studio-artwork-prop-source");
      if (controller.signal.aborted) return;
      if (!current()) return changeInput({ kind: "file" }, "changed");
      const result = await renderStudioArtworkProp(selection, controller.signal, current);
      if (controller.signal.aborted) return;
      if (!current()) return changeInput({ kind: "file" }, "changed");
      if (!result.ok) return changeInput({ kind: "file" }, result.reason);
      if (!result.dataUrl.startsWith("data:image/png;base64,")) return changeInput({ kind: "file" }, "render");
      changeInput({ ...reading, preview: result.dataUrl });
    } catch {
      if (!controller.signal.aborted) changeInput({ kind: "file" }, "render");
    }
  }

  const place: NonNullable<StudioReverseAssetKitPanelProps["onPlaceProp"]> = async (file, declaration, signal, heightMeters) => {
    if (live.current.input !== input || !currentSession() || !ready || !live.current.ready
      || signal.aborted || pending.current || !h.importMarketplaceModelFiles || !h.open
      || h.isUploadingModel || h.isBatchRenderingShots || h.isRestoringScene || h.frozenCut || h.isCapturing
      || h.captureInFlightRef?.current || h.placementActive || h.placementSession?.phase === "preview"
      || !Number.isFinite(heightMeters) || heightMeters <= 0 || heightMeters > 3.001) return false;
    if (input.kind === "artwork" && (!input.preview || !input.current())) {
      changeInput({ kind: "file" }, "changed");
      return false;
    }
    const session = h.beginStageImport?.();
    if (!session?.isCurrent() || session.signal.aborted) return false;
    const scene = h.physicsRuntimeSourceRef?.current;
    const attempt = new AbortController();
    pending.current = attempt;
    // 반입 자체가 ready를 내린다. 시작 후에는 세션과 원고 선택, 커밋 직전의 장면만 검사한다.
    const active = () => pending.current === attempt && !signal.aborted && !attempt.signal.aborted
      && !session.signal.aborted && session.isCurrent() && live.current.input === input && currentSession()
      && (input.kind === "file" || input.current());
    const current = () => active() && h.physicsRuntimeSourceRef?.current === scene;
    const stop = () => attempt.abort();
    signal.addEventListener("abort", stop, { once: true });
    session.signal.addEventListener("abort", stop, { once: true });
    let committed = false;
    try {
      const stageLayout = readStageImportLayout(h, "prop");
      const label = file.name.replace(/\.glb$/iu, "").trim().slice(0, 64);
      // 장면에 놓는 높이는 미리보기와 같은 메시에서 측정한다. 위치는 기존 소품 배치기가 정한다.
      const imported = await h.importMarketplaceModelFiles(
        [file], { status: declaration.status, commercialUse: declaration.status !== "unknown" && declaration.commercialUse },
        attempt.signal, "floor",
        [{ source: "studio-generated", classification: "prop", heightMeters, ...(stageLayout && { stageLayout }), ...(label && { label }) }],
        undefined, undefined, current, () => { committed = true; },
      );
      committed ||= imported && active();
    } catch {
      // 장면에 넣은 뒤 표기 저장이 실패해도 같은 소품을 다시 넣지 않는다.
      if (!committed) return false;
    } finally {
      signal.removeEventListener("abort", stop);
      session.signal.removeEventListener("abort", stop);
      if (committed && active()) onPlaced();
      if (pending.current === attempt) pending.current = null;
    }
    return committed;
  };

  const messages = {
    changed: bt("원고나 선택이 바뀌었어요. 사용할 그림을 다시 골라 주세요.", "The artwork or selection changed. Choose the source again."),
    rights: bt("이 그림은 이용 권리가 제한돼요. 직접 그린 레이어를 선택해 주세요.", "Usage rights are restricted. Choose a layer you drew."),
    locked: bt("잠금이 풀린 보이는 레이어를 선택해 주세요.", "Select a visible, unlocked layer."),
    empty: bt("선택한 곳에 그림이 없어요.", "The selected area is empty."),
    unsupported: bt("편집 가능한 그림 레이어나 이미지 영역을 골라 주세요.", "Choose an editable drawing layer or image area."),
    budget: bt("그림이 너무 커요. 더 작은 영역을 선택해 주세요.", "This artwork is too large. Choose a smaller area."),
    render: bt("선택한 그림을 열지 못했어요. 다시 시도하거나 파일을 골라 주세요.", "Could not open the selection. Try again or choose a file."),
  };
  return <>
    {(available || issue || input.kind === "artwork") && (
      <div className="grid min-w-0 gap-1.5 text-xs leading-relaxed text-fg [word-break:keep-all]">
        {issue && <p role="alert">{messages[issue]}</p>}
        {input.kind === "file" ? available && (
          <button type="button" ref={trigger} className={button} disabled={!ready || !h.open || h.frozenCut}
            onClick={() => void openSelection()}>
            {issue ? bt("원고 선택 다시 읽기", "Retry selected artwork") : bt("원고에서 선택한 그림 사용", "Use selected artwork")}
          </button>
        ) : <>
          <p role="status">{input.preview
            ? bt("원고 선택을 열었어요. 이용 권리를 확인한 뒤 바로 입체화하거나 그림에서 소품을 누르세요.",
              "Selection ready. Confirm permission, then make a 3D prop or select an object in the image.")
            : bt("선택한 그림을 준비하고 있어요.", "Preparing the selected artwork…")}</p>
          <button type="button" ref={trigger} className={button} disabled={!!input.preview && !ready}
            onClick={() => changeInput({ kind: "file" })}>
            {input.preview ? bt("다른 파일로 바꾸기", "Switch to a file") : bt("준비 취소", "Cancel preparation")}
          </button>
        </>}
      </div>
    )}
    {(input.kind === "file" || input.preview) && <Suspense fallback={<p role="status" className="py-3 text-sm text-fg-2">
      {bt("원고 소품 도구를 여는 중…", "Opening prop tools…")}
    </p>}>
      <PanelPropKit key={input.kind} propsOnly onPlaceProp={place} selectionOnly={input.kind === "artwork"}
        initialSourceDataUrl={input.kind === "artwork" ? input.preview : undefined} />
    </Suspense>}
  </>;
}
