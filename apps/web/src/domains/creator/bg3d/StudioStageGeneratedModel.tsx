import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";
import { StudioGeneratedModelContext, type StudioGeneratedModel } from "../ai/studio-generated-3d-product-bridge";
import { StudioExternalModelImport } from "../ai/StudioExternalModelImport";
import type { GeneratedModelRole } from "../ai/StudioAi3dModelPlacement";
import type { StudioBg3dImportPlacement } from "./studio-bg3d-import-placement";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { findStageActorSpace, readStageImportLayout, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";

interface Props {
  readonly ready: boolean;
  readonly host: StudioStageSpawnerHostLike;
}

export function StudioStageGeneratedModel(props: Props) {
  const bridge = useContext(StudioGeneratedModelContext);
  if (!bridge?.incoming) return null;
  const model = bridge.incoming;
  return <ImportModel key={model.file.name} {...props} model={model} finish={() => bridge.finish(model)} />;
}

type ModelToPlace = Pick<StudioGeneratedModel, "file" | "controller" | "origin" | "placement"> & {
  readonly originButton?: HTMLButtonElement | null;
};

/** 이미 열린 장면에서는 원고·도구를 전환하지 않고 같은 검수와 배치 경로를 사용한다. */
export function StudioStageFilePlacement({ host, ready, initialRole, onPlaced }: Props & {
  readonly initialRole: GeneratedModelRole;
  readonly onPlaced: () => void;
}) {
  const [model, setModel] = useState<ModelToPlace | null>(null);
  const controls = useRef<HTMLFieldSetElement>(null);
  const restore = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (model || !ready || !restore.current) return;
    restore.current.focus({ preventScroll: true });
    restore.current = null;
  }, [model, ready]);
  return <>
    <fieldset ref={controls} hidden={model !== null} disabled={!ready || model !== null} className="min-w-0">
      <StudioExternalModelImport initialRole={initialRole} disabled={!ready || model !== null}
        deviceProfile={chooseStageAssetProfile(host)} onInsert={({ file, placement }) => {
          if (!ready || model) return;
          const active = document.activeElement;
          const originButton = active instanceof HTMLButtonElement && controls.current?.contains(active) ? active : null;
          setModel({ origin: "user-file", file, placement, controller: new AbortController(), originButton });
        }} />
    </fieldset>
    {model && <ImportModel host={host} ready={ready} model={model} finish={(added) => {
      model.controller.abort();
      if (!added) restore.current = model.originButton ?? null;
      setModel(null);
      if (added) onPlaced();
    }} />}
  </>;
}

/** 간편 장면과 상세 편집기 모두 같은 모델 검증·기록·배치 작업을 사용한다. */
function ImportModel({ host, ready, model, finish }: Props & {
  readonly model: ModelToPlace;
  readonly finish: (added: boolean) => void;
}) {
  const t = useBilingual("StudioStageGeneratedModel");
  const [phase, setPhase] = useState<"waiting" | "importing" | "placed" | "failed" | "occupied">("waiting");
  const running = useRef<AbortController | null>(null);
  const placed = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => {
    // 장면 반영 후 사용 정보 기록만 남은 상태에서 패널이 교체돼도 수신 요청을 다시 실행하지 않는다.
    if (!placed.current) running.current?.abort();
    else if (running.current) placed.current();
    running.current = null;
  }, []);

  const place = useCallback(async () => {
    if (!ready || model.controller.signal.aborted || running.current || placed.current) return;
    const session = host.beginStageImport?.();
    if (!host.importMarketplaceModelFiles || !session?.isCurrent()) {
      setPhase("failed");
      return;
    }
    const attempt = new AbortController();
    running.current = attempt;
    const stop = () => { if (!placed.current) attempt.abort(); };
    const live = () => running.current === attempt && !model.controller.signal.aborted;
    const scene = host.physicsRuntimeSourceRef?.current;
    const current = () => live() && !attempt.signal.aborted && session.isCurrent()
      && host.physicsRuntimeSourceRef?.current === scene;
    session.signal.addEventListener("abort", stop, { once: true });
    model.controller.signal.addEventListener("abort", stop, { once: true });
    setPhase("importing");
    try {
      const { classification, heightMeters } = model.placement;
      let placement: StudioBg3dImportPlacement;
      const readModels = () => host.getCustomModels?.() ?? host.physicsRuntimeSourceRef?.current?.customModels ?? host.customModels ?? [];
      let hint: { roomId: string; before: Set<string> } | undefined;
      if (classification === "character") {
        const mark = findStageActorSpace(host, heightMeters);
        if (!mark) {
          setPhase("occupied");
          return;
        }
        const { revealRoomId, ...transform } = mark;
        if (revealRoomId) hint = { roomId: revealRoomId, before: new Set(readModels().map(item => item.id)) };
        placement = { source: model.origin, classification, heightMeters, ...transform,
          ...(model.placement.keepRigPose && { relaxedPose: false }) };
      } else {
        const stageLayout = readStageImportLayout(host, classification);
        placement = { source: model.origin, classification: "prop", heightMeters, ...(stageLayout && { stageLayout }) };
      }
      if (model.placement.yawOffsetDegrees) {
        placement = { ...placement, yawOffsetRadians: model.placement.yawOffsetDegrees * (Math.PI / 180) };
      }
      if (model.origin === "studio-generated") {
        const label = classification === "character" ? t("AI 인물", "AI character")
          : classification === "set" ? t("AI 배경", "AI set") : t("AI 소품", "AI prop");
        placement = { ...placement, label };
      }
      // 기기에서 선택한 GLB는 제작 도구나 AI 사용 여부를 단정하지 않는다.
      const added = await host.importMarketplaceModelFiles(
        [model.file], { status: "unknown", commercialUse: false,
          ...(model.origin === "studio-generated" && { aiGenerated: "yes" as const }) },
        attempt.signal, "floor", [placement], undefined, undefined, current, () => {
          if (!live()) return;
          placed.current = () => finish(true);
          setPhase("placed");
        },
      );
      if (!live()) return;
      if (!added && !placed.current) {
        setPhase("failed");
        return;
      }
      if (hint && session.isCurrent()) {
        const { roomId, before } = hint;
        const incoming = readModels().filter(item => !before.has(item.id));
        if (incoming.length === 1) host.setStageCastFrameHint?.({ actorId: incoming[0].id, roomId });
      }
      finish(true);
      toast(t("모델을 장면에 넣었어요.", "Model added to the scene."), { tone: "success" });
    } catch {
      if (live() && placed.current) {
        finish(true);
        toast(t("장면에 모델을 넣었어요. 소재의 사용 정보를 확인해 주세요.", "Model added. Check the usage details in your library."), { tone: "info" });
      } else if (live()) setPhase("failed");
    } finally {
      session.signal.removeEventListener("abort", stop);
      model.controller.signal.removeEventListener("abort", stop);
      if (running.current === attempt) running.current = null;
    }
  }, [finish, host, model, ready, t]);

  useEffect(() => {
    if (phase !== "waiting" || !ready) return;
    let ignore = false;
    queueMicrotask(() => { if (!ignore) void place(); });
    return () => { ignore = true; };
  }, [phase, place, ready]);

  const retry = phase === "failed" || phase === "occupied";
  const message = useId();
  const retryButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!model.originButton || !ready) return;
    const active = document.activeElement;
    if (active !== document.body && active !== model.originButton
      && active !== cancelButton.current && active !== retryButton.current) return;
    const next = retry ? retryButton.current : cancelButton.current;
    next?.focus({ preventScroll: true });
  }, [retry, model, ready]);
  return <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card px-2 py-1.5 text-xs leading-relaxed text-fg [word-break:keep-all]">
    <p id={message} className="flex-1 basis-36" role={retry ? "alert" : "status"}>
      {phase === "placed"
        ? t("모델을 놓았어요. 소재 정보를 저장하고 있어요.", "Model placed. Saving asset details.")
        : phase === "occupied"
        ? t("빈자리를 찾지 못했어요. 모델이 다 보이면 다시 시도하거나 배역을 옮겨 주세요.", "No open spot. Retry once the models appear, or move the cast.")
        : phase === "failed"
        ? t("모델을 넣지 못했어요. 파일 형식과 장면 용량을 확인해 주세요.", "Could not add the model. Check the file format and scene size.")
        : phase === "waiting"
          ? t("모델을 넣을 장면을 준비하고 있어요.", "Preparing the scene for your model.")
          : t("모델을 확인하고 장면에 배치하고 있어요.", "Checking and placing your model.")}
    </p>
    {retry && <button ref={retryButton} type="button" aria-describedby={message} className="min-h-11 min-w-11 rounded-lg bg-accent px-3 font-semibold text-on-accent"
      onClick={() => { void place(); }} disabled={!ready}>{t("다시 시도", "Retry")}</button>}
    {phase !== "placed" && <button ref={cancelButton} aria-describedby={message} type="button" className="min-h-11 min-w-11 rounded-lg border border-line px-3"
      onClick={() => { if (!placed.current) finish(false); }}>
      {t("취소", "Cancel")}
    </button>}
  </div>;
}
