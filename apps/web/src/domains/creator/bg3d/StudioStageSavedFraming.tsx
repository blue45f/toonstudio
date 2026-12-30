"use no memo";
// 편집기는 같은 호스트에서 컷 목록과 카메라를 교체한다.
import { BookmarkPlus, Camera, Check, ChevronLeft, ChevronRight, Star } from "lucide-react";
import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { matchStudioBg3dCaptureAspectPreset } from "./studio-bg3d-capture-frame-geometry";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS as MAX_SHOTS, type StudioBg3dShot } from "./studio-bg3d-scene-document";
import type { StageActorFraming } from "./StudioStageDialogueShots";
import { StudioStageFramingTrace } from "./StudioStageFramingTrace";
import { StudioStageFramingExport, type StageFramingExportHost } from "./StudioStageFramingExport";
import { canRememberStageActor, createFramingCastCheck, resolveStageCast } from "./studio-stage-dialogue-pair";
import { stageActingKeys } from "./studio-stage-framing-acting";
import type { StageDialoguePair } from "./useStageDialoguePair";
import { framingScope, hasSavedFraming, useStageFramingNavigation, type StageFramingSelection } from "./useStageFramingNavigation";
import { stageFramingPreviewKey } from "./useStudioStageFramingPreviews";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Props = {
  readonly h: StageFramingExportHost & Pick<StudioBg3dSceneAssistantHost, "captureCurrentFraming" | "updateCameraLens"
    | "saveActingFraming" | "recallActingFraming"
    | "immersiveSceneActive" | "framingPreviews" | "shotThumbnails" | "ltExportAspectRatio" | "physicsRuntimeSourceRef" | "viewportApiRef"> & {
      readonly open?: boolean;
      readonly operation?: "insert" | "update";
      readonly sharedStageSessionScopeKey?: string;
      readonly cutWorkId?: string | null;
      readonly cutDocumentKey?: string | null;
    };
  readonly selection: StageFramingSelection;
  readonly busy: boolean;
  readonly dialoguePair?: StageDialoguePair;
  readonly onApplied: (framing?: StageActorFraming) => void;
};

/** 아직 열어 보지 않은 대화 컷은 저장한 화면 방향에 맞춰 두 사람과 화자를 구분한다. */
function DialogueDiagram({ dialogue }: { readonly dialogue: NonNullable<StudioBg3dShot["dialogue"]> }) {
  const together = dialogue.subject === "both";
  const left = (dialogue.subject === "first") === dialogue.firstOnLeft;
  return (
    <svg viewBox="0 0 80 44" className="h-full w-full max-w-24 text-accent" fill="currentColor" aria-hidden="true"
      data-framing={together ? "both" : left ? "left" : "right"}>
      <path d="M3 14V4h12m50 0h12v10M3 30v10h8m58 0h8V30" fill="none" stroke="currentColor" strokeWidth="2" opacity=".6" />
      <g transform={together || left ? undefined : "translate(80 0) scale(-1 1)"}>
        <g transform={together ? "translate(3 10) scale(.75)" : undefined}>
          <path d="M11 41q0-7 9-10l5-2 1-4a12 12 0 0 1-5-10C21 0 43 1 43 14l3 5-3 1q0 7-6 7v3l5 2q8 3 8 9Z" />
          <path d="M20 18Q16 5 28 3q12-3 17 7l-6-1-5 6-1-4-7 10Z" />
        </g>
        {together
          ? <path d="M44 41q0-6 9-9v-3q-5-1-5-7l-2-2 3-3c2-9 16-6 16 3l2 11-5-1v2q8 2 8 9Z" />
          : <path opacity=".35" d="M53 41q1-4 7-8l1-2c-11-13 7-27 14-15v11l-5 6 4 8Z" />}
      </g>
    </svg>
  );
}

function savedImage(h: Props["h"], shot: StudioBg3dShot) {
  const previewKey = stageFramingPreviewKey(shot, h.ltExportAspectRatio);
  const manual = h.shotThumbnails?.images.find(image => image.shotId === shot.id);
  if (manual && !manual.stale) return { previewKey, image: manual, cache: h.shotThumbnails };
  return { previewKey, image: h.framingPreviews?.images.find(image => image.shotId === previewKey), cache: h.framingPreviews };
}

/** 실행 취소로 모델을 다시 만드는 동안에는 새 프레임을 요구하지 않고, 인물 상태가 바뀔 때만 이어 간다. */
function useDialoguePreviewWait(h: Props["h"], dialoguePair: Props["dialoguePair"], last: string | undefined, blocked: boolean) {
  const waiting = useRef<{
    id: string;
    previewKey: string;
    dialogue: string;
    scene: NonNullable<Props["h"]["physicsRuntimeSourceRef"]>["current"];
    timer: number;
    events: AbortController;
  } | null>(null);
  const cancel = useCallback(() => {
    const pending = waiting.current;
    if (!pending) return;
    waiting.current = null;
    window.clearTimeout(pending.timer);
    pending.events.abort();
  }, []);
  useLayoutEffect(() => cancel, [cancel]);
  useLayoutEffect(() => {
    const pending = waiting.current;
    if (!pending) return;
    const shot = h.savedShots?.find(item => item.id === pending.id);
    if (blocked || document.hidden || h.isCapturing || h.isTransforming || h.isRestoringScene || h.isBatchRenderingShots || h.error
      || !h.framingPreviews || last !== pending.id || h.physicsRuntimeSourceRef?.current !== pending.scene
      || !dialoguePair || !shot?.dialogue || !shot.camera || JSON.stringify(shot.dialogue) !== pending.dialogue) return cancel();
    const { actorKeys } = shot.dialogue;
    const { image, previewKey } = savedImage(h, shot);
    if (image || previewKey !== pending.previewKey || dialoguePair.selection?.some((key, i) => key !== actorKeys[i])) return cancel();
    const { pair } = resolveStageCast(h, actorKeys);
    if (pair.length !== 2 || pair.some(actor => actor.layerHidden || actor.status === "unavailable")) return cancel();
    if (pair.some(actor => actor.status !== "ready")) return;
    cancel();
    const view = h.viewportApiRef?.current?.readFramingState?.()?.view;
    if (h.viewportApiRef && (!view || !sameStudioBg3dNavigationView(view, { ...view, ...shot.camera }))) return;
    h.framingPreviews.request(pending.id);
  });
  const wait = (shot: StudioBg3dShot, previewKey: string) => {
    if (document.hidden || !shot.dialogue) return;
    const events = new window.AbortController();
    const options = { capture: true, passive: true, signal: events.signal };
    for (const event of ["pointerdown", "wheel", "keydown", "click", "change"]) window.addEventListener(event, cancel, options);
    document.addEventListener("visibilitychange", cancel, options);
    waiting.current = {
      id: shot.id, previewKey, dialogue: JSON.stringify(shot.dialogue), scene: h.physicsRuntimeSourceRef?.current,
      timer: window.setTimeout(cancel, 8_000), events,
    };
  };
  return { wait, cancel };
}

function framingDetails(shot: StudioBg3dShot, angle: string) {
  const ratio = shot.output?.exportAspectRatio;
  if (!ratio) return angle;
  const preset = matchStudioBg3dCaptureAspectPreset(ratio);
  const label = /^\d+-\d+$/u.test(preset) ? preset.replace("-", ":") : ratio.toFixed(2) + ":1";
  return [label, angle].filter(Boolean).join(" · ");
}

/** 왼쪽은 위에서 본 촬영 방향, 오른쪽은 피사체에 대한 카메라의 높이다. */
function CameraDiagram({ camera }: { readonly camera: StudioBg3dShot["camera"] }) {
  if (!camera?.position || !camera.target) return <Camera size={20} aria-hidden />;
  const [x, y, z] = camera.position, [tx, ty, tz] = camera.target;
  const azimuth = Math.atan2(tx - x, z - tz) * 180 / Math.PI;
  const elevation = Math.atan2(y - ty, Math.hypot(tx - x, tz - z));
  const cx = 71 - 23 * Math.cos(elevation), cy = 20 - 15 * Math.sin(elevation);
  return (
    <svg viewBox="0 0 80 40" aria-hidden="true" className="h-full w-full max-w-24 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="20" cy="20" r="16" opacity=".5" />
      <path d="M20 4v4M4 20h4M32 20h4M20 32v4M43 20h34" opacity=".6" />
      <path transform={`rotate(${azimuth} 20 20)`} d="M20 9l6 17-6-3-6 3z" fill="currentColor" />
      <path d={`M${cx} ${cy}L71 20`} />
      <circle cx={cx} cy={cy} r="3.5" fill="currentColor" />
      <circle cx="71" cy="20" r="2" />
    </svg>
  );
}

const control = cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg hover:bg-raised [word-break:keep-all]", STUDIO_FOCUS_RING);

function linkedCastReady(h: Props["h"]) {
  const linked = h.sharedCharacters ?? [];
  if (!linked.length) return !h.targetHasLinkedCharacters || h.sharedStageMutationKind === "unlink";
  // 화면에서 보는 원고 인물이 빠진 사진은 같은 구도의 참고 자료로 남기지 않는다.
  const captured = new Set(h.sharedCharacterCaptureElementIds);
  return h.includeSharedCharactersInCapture && !h.sharedStageUpdateBlockedReason
    && linked.length === captured.size && linked.every(actor => captured.has(actor.elementId));
}

type Retake = { shot: StudioBg3dShot; label: string; url: string };

/** 중단 신호는 패널 수명에 묶고 실제 잠금 해제는 GPU 제출이 끝난 뒤 촬영자가 맡는다. */
function FramingPhotos({ h, missing, retake, blocked, beforeStart }: {
  h: Props["h"]; missing: readonly StudioBg3dShot[]; retake?: Retake; blocked: () => boolean; beforeStart: () => void;
}) {
  const bt = useBilingual("StudioStageSavedFraming");
  const latest = useRef(h);
  latest.current = h;
  const active = useRef<AbortController | null>(null);
  const hint = useId();
  const [progress, setProgress] = useState<{ total: number; completed: number; stopping: boolean; target?: Retake } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useLayoutEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);
  const stop = () => {
    active.current?.abort();
    setProgress(value => value && { ...value, stopping: true });
  };
  const linked = linkedCastReady(h);
  const canPhotograph = createFramingCastCheck(h, true);
  const ready = linked ? missing.filter(canPhotograph) : [];
  const canRetake = retake && linked && canPhotograph(retake.shot);
  const makePhotos = h.framingPreviews?.makePhotos;
  if (!progress && (!makePhotos || (!missing.length && !retake))) return null;
  const start = async (target?: Retake) => {
    const shots = target ? [target.shot] : ready;
    if (active.current || !makePhotos || !shots.length || (target && !canRetake) || blocked() || document.hidden) return;
    const scope = framingScope(h);
    beforeStart();
    const controller = new window.AbortController();
    active.current = controller;
    const total = shots.length;
    setProgress({ total, completed: 0, stopping: false, target });
    setNotice(null);
    const onVisibility = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", onVisibility, { signal: controller.signal });
    let completed = 0;
    try {
      await makePhotos({
        controller, ids: shots.map(shot => shot.id), replaceUrl: target?.url,
        isReady(shot) {
          const host = latest.current;
          // 같은 호스트에서 다음 원고가 먼저 열리면 패널이 교체되기 전에도 이전 촬영을 거절한다.
          if (active.current !== controller || controller.signal.aborted || host.open === false || framingScope(host) !== scope) return false;
          const live = host.savedShots?.find(item => item.id === shot.id);
          if (!live || !linkedCastReady(host) || !createFramingCastCheck(host, true)(live)) return false;
          const current = savedImage(host, live);
          return current.previewKey === stageFramingPreviewKey(shot, host.ltExportAspectRatio)
            && (target ? target.shot.id === live.id && current.cache === host.framingPreviews && current.image?.url === target.url : !current.image);
        },
        onProgress(count) {
          if (active.current !== controller || controller.signal.aborted) return;
          completed = count;
          setProgress({ total, completed, stopping: false, target });
        },
      });
    } catch {
      // 모델·렌더러 오류 원문은 노출하지 않고, 덜 만든 사진만 다시 시도할 수 있게 한다.
      if (active.current === controller && !controller.signal.aborted) {
        setNotice(target ? bt("다시 찍지 못해 이전 사진을 유지했어요. 장면을 확인하고 다시 시도해 주세요.", "Could not retake the photo. The previous photo was kept.")
          : bt("사진을 만들지 못했어요. 장면을 확인한 뒤 다시 시도해 주세요.", "Check the scene and retry the missing photos."));
      }
    } finally {
      document.removeEventListener("visibilitychange", onVisibility);
      if (active.current === controller) {
        active.current = null;
        setProgress(null);
        if (target && completed === total) setNotice(bt("현재 장면으로 사진을 바꿨어요.", "Photo updated from the current scene."));
        else if (controller.signal.aborted) setNotice(bt("사진 만들기를 중단했어요.", "Photo capture stopped."));
        else if (completed < total) setNotice(previous => previous ?? bt("장면과 카메라가 준비되면 다시 시도해 주세요.", "Retry when the scene and camera are ready."));
      }
    }
  };
  const button = (target?: Retake) => (
    <button type="button" className={control} disabled={!progress && (blocked() || (target ? !canRetake : !ready.length))}
      aria-disabled={progress?.stopping || undefined} aria-describedby={hint}
      data-testid={target ? "stage-framing-retake" : "stage-framing-photos"}
      onKeyDown={event => {
        if (progress && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); stop(); }
      }}
      onClick={event => {
        if (event.detail > 1 || progress?.stopping) return;
        if (progress) stop(); else void start(target);
      }}>
      <Camera size={16} className="shrink-0" aria-hidden />
      {progress ? progress.stopping ? bt("중단하는 중…", "Stopping…") : bt("사진 만들기 중단", "Stop taking photos")
        : target ? <><span className="min-w-0 truncate">{target.label}</span>{" "}
          <span className="shrink-0">{bt("사진 다시 찍기", "Retake photo")}</span></>
        : bt("구도 사진 만들기", "Make framing photos")}
    </button>
  );
  const retakeButton = progress ? progress.target : retake;
  const checkCast = createFramingCastCheck(h);
  const needsActing = (retake?.shot.acting && !canRetake && checkCast(retake.shot))
    || missing.some(shot => shot.acting && !canPhotograph(shot) && checkCast(shot));
  const hintText = !linked ? bt("원고 인물을 배경에 연결하고 준비가 끝나면 사진을 만들 수 있어요.", "Link the page characters and wait for them to load before taking photos.")
    : needsActing ? bt("사진은 현재 장면에서 찍어요. 표정이나 시선이 다른 구도는 먼저 불러온 뒤 찍어 주세요.",
      "Photos use the current scene. Recall a framing with different expressions or gaze before taking its photo.")
    : !canRetake && (retake || !ready.length) ? bt("대화 컷의 두 인물이 모두 보이도록 연결과 레이어를 확인해 주세요.",
      "Check the links and layers so both characters are visible in the dialogue shots.")
    : retake && canRetake ? bt("다시 찍으면 이 구도의 사진만 현재 장면으로 바뀌어요.", "Retaking updates only this framing photo from the current scene.")
    : bt("현재 장면에서 사진이 없는 구도만 찍어요.", "Only missing photos are taken, using the current scene.");
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1" data-bg3d-output-preview-interactive={progress && h.framingPreviews?.isCaptureOwner?.() || undefined}>
      {(progress ? !progress.target : missing.length > 0) && button()}
      {retakeButton && button(retakeButton)}
      <p id={hint} role="status" className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {progress ? bt("구도 사진 ", "Framing photos ") + progress.completed + " / " + progress.total
          : notice ?? hintText}
      </p>
    </div>
  );
}

/** 원고를 바꾸면 사진 촬영, 표시 편집, 포커스 등 패널의 임시 상태를 비운다. */
export function StudioStageSavedFraming(props: Props) {
  const { h } = props;
  if (h.open === false || !h.captureCurrentFraming || !h.updateCameraLens) return null;
  return <SavedFramingPanel key={props.selection.scope} {...props} />;
}

/** 컷 목록에서 카메라와 삽입 비율을 함께 불러오고 진행 중인 작화와 조명을 유지한다. */
function SavedFramingPanel({ h, selection, dialoguePair, busy, onApplied }: Props) {
  const bt = useBilingual("StudioStageSavedFraming");
  const title = useId();
  const hint = useId();
  const listId = useId();
  const markHint = useId();
  const keysHint = useId();
  const actingHint = useId();
  const [actingKeys, setActingKeys] = useState<StageDialoguePair["keys"]>();
  const [error, setError] = useState<string | null>(null);
  const shots = h.savedShots ?? [];
  const locked = busy || Boolean(h.immersiveSceneActive);
  const pairKeys = dialoguePair?.keys;
  const actors = dialoguePair?.cast.slots;
  const canAct = pairKeys && actors?.length === 2 && actors.every(actor => canRememberStageActor(h, actor));
  const pairChanged = actingKeys?.some((key, index) => pairKeys?.[index] !== key);
  const canExport = Boolean(h.exportMarkedFramingAsZip);
  const nav = useStageFramingNavigation(shots, selection, locked, canExport);
  const preview = useDialoguePreviewWait(h, dialoguePair, nav.last, locked || nav.editing);
  const numbers = new Map(nav.orderedIds.map((id, index) => [id, String(index + 1).padStart(3, "0")]));
  const count = nav.selected.size;
  const names = shots.map((shot, index) => shot.name || bt("컷 " + (index + 1), "Shot " + (index + 1)));
  const occurrences = new Map<string, number>();
  for (const name of names) occurrences.set(name, (occurrences.get(name) ?? 0) + 1);
  const labels = names.map((name, index) => occurrences.get(name) === 1 ? name : "#" + (index + 1) + " · " + name);
  const cards = shots.map((shot, index) => ({ shot, label: labels[index], ...savedImage(h, shot) }));
  const lastCard = cards.find(card => card.shot.id === nav.last);
  // 정밀 편집의 수동 촬영분은 도우미에서 덮어쓰지 않는다.
  const retake = lastCard?.image && !lastCard.image.stale && lastCard.cache === h.framingPreviews
    ? { shot: lastCard.shot, label: lastCard.label, url: lastCard.image.url } : undefined;
  const ratio = h.ltExportAspectRatio;
  const full = shots.length >= MAX_SHOTS;
  const blocked = () => locked || h.immersiveSceneActive || h.open === false || framingScope(h) !== selection.scope;
  const save = () => {
    preview.cancel();
    if (blocked() || nav.editing || (h.savedShots?.length ?? 0) >= MAX_SHOTS) return;
    setError(null);
    if (actingKeys) {
      if (!canAct || pairChanged || !h.saveActingFraming?.(actingKeys)) {
        setError(bt("표정과 시선을 저장하지 못했어요. 두 배역의 원본과 자세, 표시·잠금 상태를 확인해 주세요.",
          "Couldn’t save the performance. Check both original characters, their poses, visibility and locks."));
      }
      return;
    }
    h.captureCurrentFraming?.();
  };
  const recall = (id?: string) => {
    preview.cancel();
    if (!id || blocked() || !h.updateCameraLens) return;
    const shot = h.savedShots?.find(item => item.id === id);
    const camera = shot?.camera;
    if (!shot || !camera || !hasSavedFraming(shot)) {
      setError(bt("이 컷에 저장된 구도가 없어요.", "No camera is saved for this shot."));
      return;
    }
    if (nav.editing) {
      nav.toggle(id);
      setError(null);
      return;
    }
    if (shot.acting) {
      if (!h.recallActingFraming?.(id)) {
        setError(bt("저장한 두 배역의 원본과 표시·잠금 상태를 확인해 주세요. 현재 구도와 자세를 유지했어요.",
          "Check the two original characters, their visibility and locks. The current framing and poses were kept."));
        return;
      }
      dialoguePair?.choose(stageActingKeys(shot.acting));
    } else if (h.updateCameraLens(live => ({ ...live, ...camera }), shot.output?.exportAspectRatio) === false) {
      setError(bt("카메라 작업이 끝나면 다시 시도해 주세요.", "Try again once the camera is ready."));
      return;
    }
    setError(null);
    nav.applied(id);
    if (shot.dialogue) {
      const { actorKeys, subject } = shot.dialogue;
      const pair = dialoguePair && resolveStageCast(h, actorKeys).pair;
      // 사라진 배역도 빈자리로 남겨 다음 시선·배치 명령이 다른 인물을 자동으로 고르지 않게 한다.
      dialoguePair?.choose(actorKeys);
      if (pair && (pair.length !== 2 || pair.some(actor => !actorKeys.includes(actor.key)))) {
        setError(bt("저장한 두 인물을 찾을 수 없어 구도만 불러왔어요.", "The original pair is unavailable. Only the framing was restored."));
        onApplied();
        return;
      }
      if (pair?.some(actor => actor.layerHidden)) {
        setError(bt("숨긴 인물이 있어 구도만 불러왔어요. 인물의 레이어를 확인해 주세요.",
          "Only the framing was restored. Check the layers for hidden characters."));
        onApplied();
        return;
      }
      // 교체된 배역이나 로딩 중인 프레임을 저장된 대화 컷의 미리보기로 남기지 않는다.
      const { image, previewKey } = savedImage(h, shot);
      if (!image && h.framingPreviews) {
        if (!pair || pair.every(actor => actor.status === "ready")) h.framingPreviews.request(id);
        else if (pair.every(actor => actor.status !== "unavailable")) preview.wait(shot, previewKey);
      }
      if (pair) {
        const speakerKey = actorKeys[subject === "first" ? 0 : 1];
        const viewport = h.viewportApiRef?.current;
        const view = { ...(viewport?.readView?.() ?? viewport?.readFramingState?.()?.view), ...camera };
        const { position, target, fovDegrees } = view;
        if (!position || !target || fovDegrees === undefined) return onApplied();
        const aspect = shot.output?.exportAspectRatio;
        onApplied({
          choice: subject === "both" ? "dialogue" : speakerKey === pair[0].key ? "speakerA" : "speakerB",
          actorKeys: pair.map(actor => actor.key),
          view: { ...view, position, target, fovDegrees },
          aspectRatio: aspect === undefined ? ratio ?? null : aspect,
        });
        return;
      }
    } else if (!savedImage(h, shot).image) {
      h.framingPreviews?.request(id);
    }
    onApplied();
  };

  const stopEditing = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Escape" || !nav.editing) return;
    event.preventDefault();
    event.stopPropagation();
    nav.cancel();
  };

  return (
    <section data-testid="stage-saved-framing" aria-labelledby={title} className="grid min-w-0 grid-cols-1 gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h4 id={title} className="text-sm font-semibold text-fg">
          {bt("저장한 구도", "Saved framing")} <span className="text-xs tabular-nums text-fg-2" aria-live="polite">{shots.length}</span>
        </h4>
        <button ref={nav.saveButton} type="button" onClick={save}
          disabled={locked || full || nav.editing || Boolean(actingKeys && (!canAct || pairChanged))} className={control}>
          <BookmarkPlus size={16} aria-hidden />
          {bt("현재 구도 저장", "Save framing")}
        </button>
      </div>
      {!nav.editing && h.saveActingFraming && h.recallActingFraming && (actingKeys || actors?.length === 2) && (
        <div className="min-w-0 text-xs [word-break:keep-all]">
          <label className="flex min-h-11 items-center gap-2 font-semibold text-fg">
            <input type="checkbox" className="size-4 shrink-0 accent-accent" data-testid="stage-framing-acting"
              checked={Boolean(actingKeys)} disabled={locked || (!actingKeys && (!canAct || full))} aria-describedby={actingHint}
              onChange={event => { setError(null); setActingKeys(event.currentTarget.checked ? pairKeys : undefined); }} />
            {bt("표정·시선 함께 저장", "Save expressions and gaze")}
          </label>
          <p id={actingHint} className="leading-relaxed text-fg-2 [overflow-wrap:anywhere]">
            {pairChanged ? bt("두 배역이 바뀌었어요. 체크를 해제하고 다시 선택해 주세요.", "The pair changed. Clear the checkbox and select it again.")
              : !canAct ? bt("장면의 웹툰 배역 두 명을 표시하고 잠금을 풀면 쓸 수 있어요.",
                "Show and unlock two built-in webtoon characters to use this option.")
              : bt("손과 몸의 자세는 그대로 두고 두 사람의 표정과 고개 방향을 기억해요.", "Remember both faces and head turns. Keep hand and body poses unchanged.")}
          </p>
        </div>
      )}
      {shots.length > 0 && (
        <>
          <p id={hint} className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {nav.editing && canExport ? bt("저장할 구도를 표시하세요. 목록 순으로 번호가 붙어요.", "Mark shots to save. Files follow the list order.")
              : nav.editing ? bt("차례로 넘겨 볼 구도를 골라 주세요.", "Select the shots to step through.")
              : count > 0 && nav.canStep ? bt("화살표로 표시한 구도만 넘겨 봐요.", "The arrows step through marked shots only.")
              : shots.some(shot => shot.acting) ? bt("‘표정·시선’ 표시가 있는 구도는 두 배역의 연기도 불러와요.", "Framings marked “Expressions” also restore both performances.")
              : bt("인물과 조명은 유지하고 카메라와 삽입 비율을 불러와요.", "Restore the camera and crop. Keep the current cast and lighting.")}
          </p>
          {nav.canMark && (
            <div role="group" aria-label={bt("저장한 구도 탐색", "Browse saved framing")} aria-describedby={hint}
              className={cn("grid min-w-0 gap-1.5", nav.editing ? "grid-cols-2" : nav.canStep ? "grid-cols-[auto_minmax(0,1fr)_auto]" : "grid-cols-1")}>
              {nav.editing ? (
                <button type="button" key="clear" data-testid="stage-framing-clear" onClick={nav.clear} onKeyDown={stopEditing}
                  disabled={locked || !count} className={control}>
                  {bt("전체 해제", "Clear all")}
                </button>
              ) : nav.canStep ? (
                <button type="button" key="previous" data-testid="stage-framing-previous" aria-controls={listId}
                  aria-label={bt("이전 구도", "Previous framing")} onClick={() => recall(nav.previous)}
                  disabled={locked} className={control}>
                  <ChevronLeft size={18} aria-hidden />
                </button>
              ) : null}
              <button ref={nav.editButton} type="button" data-testid="stage-framing-mark" onKeyDown={stopEditing} aria-controls={listId}
                className={cn(control, nav.editing && "border-accent bg-raised")} disabled={locked}
                onClick={() => { if (!blocked()) { setError(null); nav.edit(); } }}>
                <Star size={15} fill={count ? "currentColor" : "none"} aria-hidden />
                {nav.editing ? bt("표시 완료", "Done") : count ? bt("표시 편집", "Edit marks")
                  : canExport ? bt("구도 표시 · PNG", "Mark for PNG") : bt("넘길 구도 표시", "Mark shots")}
                {(nav.editing || count > 0) && <span className="tabular-nums" aria-live="polite">{count}</span>}
              </button>
              {!nav.editing && nav.canStep && (
                <button type="button" data-testid="stage-framing-next" aria-controls={listId}
                  aria-label={bt("다음 구도", "Next framing")} onClick={() => recall(nav.next)}
                  disabled={locked} className={control}>
                  <ChevronRight size={18} aria-hidden />
                </button>
              )}
            </div>
          )}
          <span className="sr-only" aria-live="polite">
            {nav.last && bt("마지막으로 불러온 구도 ", "Last recalled framing ") + labels[shots.findIndex(shot => shot.id === nav.last)]}
          </span>
          <span id={markHint} hidden>{bt("표시한 구도", "Marked framing")}</span>
          <span id={keysHint} hidden>
            {bt("방향키로 구도를 찾고 Enter나 Space 키로 선택하세요.", "Use the arrow keys to browse and Enter or Space to select.")}
          </span>
          <div id={listId} ref={nav.list} data-testid="stage-framing-list" role="group" aria-labelledby={title}
            aria-describedby={hint + " " + keysHint}
            className="grid max-h-[12.25rem] min-w-0 grid-cols-3 gap-1.5 overflow-y-auto overscroll-contain p-1">
            {cards.map(({ shot, image, cache, label }, index) => {
              const { id, camera } = shot;
              const angle = camera?.projection === "orthographic" ? bt("평행", "Ortho")
                : typeof camera?.fovDegrees === "number" ? Math.round(camera.fovDegrees) + "°" : "";
              const available = hasSavedFraming(shot);
              const marked = nav.canMark && nav.selected.has(id);
              const number = canExport && marked ? numbers.get(id) : undefined;
              const active = nav.last === id;
              return (
                <button key={id} type="button" title={label} aria-label={nav.editing
                  ? bt(label + " 구도 표시", "Mark framing for " + label)
                  : shot.acting ? bt(label + " 구도와 표정·시선 불러오기", "Recall framing, expressions and gaze for " + label)
                  : bt(label + " 구도 불러오기", "Recall framing for " + label)}
                  tabIndex={id === nav.tabStop ? 0 : -1} onFocus={event => nav.focusCard(event.currentTarget, id)}
                  onBlur={nav.blurCard} onKeyDown={event => {
                    stopEditing(event);
                    if (!event.defaultPrevented) nav.moveFocus(event, index);
                  }}
                  aria-current={active && !nav.editing || undefined} aria-pressed={nav.editing ? marked : undefined}
                  aria-describedby={number ? markHint + "-" + index : marked && !nav.editing ? markHint : undefined}
                  data-marked={marked || undefined}
                  data-framing-number={number}
                  disabled={locked || !available} onClick={() => recall(id)}
                  className={cn("grid min-h-14 min-w-11 grid-cols-1 content-center justify-items-center gap-0.5 rounded-lg border bg-card p-1 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-60",
                    (nav.editing ? marked : active) ? "border-accent ring-1 ring-inset ring-accent" : "border-line", STUDIO_FOCUS_RING)}>
                  <span className="relative grid h-11 w-full min-w-0 place-items-center overflow-hidden rounded bg-raised text-fg-2">
                    {number && <>
                      <span aria-hidden className="absolute left-0 top-0 z-10 rounded border border-line bg-panel px-1 text-[11px] font-bold tabular-nums text-fg">
                        {number}
                      </span>
                      <span hidden id={markHint + "-" + index}>{bt("표시한 구도 · ZIP 폴더 " + number, "Marked shot · ZIP folder " + number)}</span>
                    </>}
                    {image ? <img key={image.url} src={image.url} alt="" className="h-11 w-full min-w-0 object-contain"
                      onError={() => cache?.remove(image.shotId, image.url)} />
                      : shot.dialogue ? <DialogueDiagram dialogue={shot.dialogue} />
                      : <CameraDiagram camera={camera} />}
                  </span>
                  <span className="flex max-w-full items-center gap-0.5">
                    {!number && available && (nav.editing || marked) && <Star size={13} className="shrink-0" fill={marked ? "currentColor" : "none"} aria-hidden />}
                    <span className="truncate">{label}</span>
                  </span>
                  <span className="flex min-h-4 max-w-full items-center gap-0.5 font-normal tabular-nums text-fg-2">
                    {active && !nav.editing && <Check size={13} className="shrink-0 text-fg" aria-hidden />}
                    <span className="truncate">{!available ? bt("없음", "None") : shot.acting ? bt("표정·시선", "Expressions") : framingDetails(shot, angle)}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {!nav.editing && canExport && cards.some(card => card.image) && (
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {shots.some(shot => shot.acting)
                ? bt("사진은 찍은 순간의 모습이에요. PNG에는 구도에 저장한 표정과 시선을 적용해요.", "Photos show the moment taken. PNGs use saved expressions and gaze.")
                : bt("사진은 촬영 당시 모습이에요. PNG는 현재 장면으로 저장해요.", "Photos show the scene when taken. PNGs use the current scene.")}
            </p>
          )}
          {!nav.editing && <FramingPhotos key={nav.last} h={h} retake={retake} blocked={blocked} beforeStart={() => { preview.cancel(); setError(null); }}
            missing={cards.filter(card => !card.image && hasSavedFraming(card.shot)).map(card => card.shot)} />}
          {canExport && count > 0 && !nav.editing && (
            <StudioStageFramingExport key={JSON.stringify(nav.orderedIds)} h={h} blocked={blocked} ids={nav.orderedIds} />
          )}
          {!locked && <StudioStageFramingTrace cards={cards} ratio={ratio} canShow={({ id, previewKey, image }) => {
            if (blocked() || h.isCapturing || h.isRestoringScene || h.isBatchRenderingShots || h.ltExportAspectRatio !== ratio) return false;
            const live = h.savedShots?.find(item => item.id === id);
            if (!live || image.stale) return false;
            const latest = savedImage(h, live);
            return latest.previewKey === previewKey && latest.image === image;
          }} />}
        </>
      )}
      {(error || full) && <p role="status" className="text-xs text-fg-2 [word-break:keep-all]">
        {error ?? bt("저장 공간이 찼어요. 정밀 편집에서 컷을 정리해 주세요.", "Manage saved shots in Precision to make room.")}
      </p>}
    </section>
  );
}
