"use no memo";
// 같은 호스트에서 현재 구도와 삽입 비율이 바뀐다.
import { Scan, ScanFace } from "lucide-react";
import { useEffect, useId, useState, type RefObject } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { StudioStagePortraitReview } from "./StudioStagePortraitReview";
import type { StageActorFraming } from "./StudioStageDialogueShots";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { fitStageCast, readPortraitReview, resolveStageCameraShot } from "./studio-bg3d-camera-composition";
import { reviewStageCastFaces, type StageCastFaceReview } from "./studio-bg3d-cast-visibility";
import { resolveStageCast, type StageDialogueSelection } from "./studio-stage-dialogue-pair";
import {
  matchStudioBg3dCaptureAspectPreset,
  normalizeStudioBg3dCaptureAspectRatio,
  STUDIO_BG3D_CAPTURE_ASPECT_CUSTOM_PRESET_ID,
  STUDIO_BG3D_CAPTURE_ASPECT_CUT_PRESET_ID,
  STUDIO_BG3D_CAPTURE_ASPECT_PRESETS,
} from "./studio-bg3d-capture-frame-geometry";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const SIMPLE_CAPTURE_ASPECT_PRESETS = STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.filter(
  (preset) => preset.ratio === null || ["16-9", "4-3", "1-1", "4-5", "9-16"].includes(preset.id),
);

function CropIcon({ ratio }: { readonly ratio: number | null }) {
  if (!ratio || !Number.isFinite(ratio) || ratio < 0) return <Scan size={20} aria-hidden />;
  const width = Math.min(28, 20 * ratio);
  const height = width / ratio;
  return (
    <svg aria-hidden width="30" height="22" viewBox="0 0 30 22" fill="currentColor">
      <rect x={15 - width / 2} y={11 - height / 2} width={width} height={height} rx="2"
        fillOpacity=".12" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

interface Props {
  readonly destinationCut?: StudioBg3dSceneAssistantHost["targetCut"];
  readonly h: StudioBg3dSceneAssistantHost;
  readonly selection: StageDialogueSelection | undefined;
  readonly compact: boolean;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly readFraming: () => StageActorFraming | undefined;
  readonly selectRef: RefObject<HTMLSelectElement | null>;
  readonly onChange: (ratio: number | null) => void;
  readonly onApplied: (framing?: StageActorFraming) => void;
}

function visibleCast(h: StudioBg3dSceneAssistantHost) {
  return resolveStageCast(h).actors.filter(actor => !actor.layerHidden);
}

/** 삽입 비율을 바꿔도 수동으로 조절한 구도는 건드리지 않는다. 요청할 때만 현재 자세를 다시 측정한다. */
export function StudioBg3dAssistantCrop({
  h, selection, destinationCut, compact, busy, disabled, readFraming, selectRef, onChange, onApplied,
}: Props) {
  const bt = useBilingual("StudioBg3dAssistantFinishStep");
  const aspectRatio = h.ltExportAspectRatio ?? null;
  const [notice, setNotice] = useState<{ framing?: StageActorFraming; text: string; review?: StageCastFaceReview } | null>(null);
  const aspectId = useId();
  const aspectHintId = `${aspectId}-hint`;
  const target = destinationCut ?? (h.cutCopy ? undefined : h.targetCut);
  const finalRatio = target ? target.width / target.height : null;
  const cutRatio = target ? normalizeStudioBg3dCaptureAspectRatio(target.width / target.height) : null;
  const isCutRatio = cutRatio !== null && aspectRatio === cutRatio;
  const aspectPresetId = isCutRatio ? STUDIO_BG3D_CAPTURE_ASPECT_CUT_PRESET_ID : matchStudioBg3dCaptureAspectPreset(aspectRatio);
  const retainedAspectRatio = aspectRatio !== null && !isCutRatio
    && !SIMPLE_CAPTURE_ASPECT_PRESETS.some((preset) => preset.id === aspectPresetId)
    ? (aspectPresetId === STUDIO_BG3D_CAPTURE_ASPECT_CUSTOM_PRESET_ID
      ? `${aspectRatio.toFixed(2)}:1`
      : aspectPresetId.replace("-", ":"))
    : null;

  const framing = readFraming();
  const pending = framing && framing.aspectRatio !== aspectRatio ? framing : null;
  const readSubjects = (last: StageActorFraming) => {
    const subjects = resolveStageCast(h, selection);
    if (subjects.pair.length !== last.actorKeys.length) return null;
    return subjects.pair.every((actor, i) => actor.key === last.actorKeys[i]) ? subjects : null;
  };
  const subjects = pending ? readSubjects(pending) : null;
  const ready = subjects?.pair.every(actor => actor.status === "ready");
  const describe = (choice: StageActorFraming["choice"], { pair }: NonNullable<typeof subjects>) => {
    if (choice === "dialogue") return pair.map(actor => actor.label).join(" · ");
    const name = pair[choice === "speakerB" || choice === "handsB" ? 1 : 0]?.label;
    const focus = choice === "speakerA" || choice === "speakerB" ? bt("가슴 위", "Chest up")
      : choice === "headshot" ? bt("얼굴", "Face")
      : choice === "waistUp" ? bt("상반신", "Waist up")
      : choice === "figure" ? bt("전신", "Full body")
      : bt("얼굴과 손", "Face and hands");
    return name ? `${name} · ${focus}` : focus;
  };
  const changed = bt("인물이 바뀌었어요. 구도에서 다시 골라 주세요.", "The cast changed. Choose a shot in Framing.");
  const unavailable = bt("인물이 보이면 구도를 다시 맞출 수 있어요.", "Wait until the actors are visible to refit.");
  const cast = visibleCast(h);
  const checkingDisabled = disabled || busy || Boolean(h.isTransforming) || cast.some(actor => actor.status !== "ready");
  const report = notice?.review;
  // 뷰포트 드래그는 도우미를 다시 렌더링하지 않을 수 있다. 결과가 떠 있는 동안만 시점을 비교한다.
  useEffect(() => {
    if (!report) return;
    const interval = window.setInterval(() => {
      if (!report.current(h, visibleCast(h), finalRatio)) {
        setNotice(previous => previous?.review === report ? null : previous);
      }
    }, 350);
    return () => window.clearInterval(interval);
  }, [report, h, finalRatio]);
  const reportCurrent = report && !checkingDisabled && report.current(h, cast, finalRatio);
  const reportId = `${aspectId}-review`;
  const reviewFaces = (next: StageActorFraming | undefined, actors: typeof cast, fit?: NonNullable<ReturnType<typeof fitStageCast>>) => {
    const review = reviewStageCastFaces(h, actors, finalRatio, fit);
    if (!review) {
      setNotice({ framing: next, text: bt("얼굴을 확인하지 못했어요. 미리보기에서 확인해 주세요.", "Couldn’t check faces. Please check the preview.") });
      return;
    }
    setNotice({ framing: next, review, text: review.issues.length ? ""
      : fit ? bt("지금 보이는 인물을 전신으로 담았어요.", "Framed the full cast in view.")
        : bt("컷 안에서 얼굴을 가리는 물체를 찾지 못했어요.", "No face obstructions detected in this panel.") });
  };
  const currentCast = () => {
    const actors = visibleCast(h);
    if (!actors.length || actors.length !== cast.length || actors.some((actor, i) => actor.key !== cast[i].key || actor.status !== "ready")) {
      setNotice({ framing, text: changed });
      return null;
    }
    return actors;
  };
  const checkFaces = () => {
    if (checkingDisabled || h.isTransforming) return;
    const actors = currentCast();
    if (actors) reviewFaces(readFraming(), actors);
  };
  const fitActors = () => {
    if (disabled || busy || h.isTransforming || !h.updateCameraLens) return;
    const actors = currentCast();
    if (!actors) return;
    const current = readFraming();
    const anchor = current?.actorKeys.length === 1 && current.actorKeys[0] === actors[0]?.key && current.aspectRatio === aspectRatio
      ? current.anchor : undefined;
    const fit = fitStageCast(h, actors, anchor);
    if (!fit || h.updateCameraLens(current => ({ ...current, ...fit.frame.view })) === false) {
      setNotice({ framing, text: unavailable });
      return;
    }
    const next: StageActorFraming | undefined = actors.length === 1 ? {
      choice: "figure", actorKeys: [actors[0].key], aspectRatio,
      anchor, view: fit.frame.view,
      review: readPortraitReview({ camera: fit.frame.view, portraitVisibility: fit.portraitVisibility, usedFullBodyFallback: false }, h.readLocationAlignment),
    } : undefined;
    onApplied(next);
    if (next?.review) setNotice(null);
    else reviewFaces(next, actors, fit);
  };
  const refit = () => {
    if (!pending || disabled || busy || h.isTransforming || !h.updateCameraLens || readFraming() !== pending) return;
    const live = readSubjects(pending);
    if (!live || live.pair.some(actor => actor.status !== "ready")) {
      setNotice({ framing: pending, text: live ? unavailable : changed });
      return;
    }
    const shot = resolveStageCameraShot(h, live, pending.choice, pending.anchor);
    if (!shot) {
      setNotice({ framing: pending, text: bt("인물이 보이도록 배치를 확인하고 다시 시도해 주세요.", "Check that the actors are visible and try again.") });
      return;
    }
    if (h.updateCameraLens(current => ({ ...current, ...shot.camera })) === false) {
      setNotice({ framing: pending, text: bt("카메라 작업이 끝나면 다시 시도해 주세요.", "Try again once the camera is ready.") });
      return;
    }
    const next = {
      ...pending, aspectRatio, view: shot.camera, review: readPortraitReview(shot, h.readLocationAlignment),
    };
    onApplied(next);
    setNotice({ framing: next, text: shot.usedFullBodyFallback
      ? bt("양손의 위치를 확인할 수 없어 전신으로 담았어요.", "Couldn’t locate both hands. Showing the whole actor.")
      : bt("지금 비율에 맞춰 다시 담았어요.", "Shot refitted to this ratio.") });
    selectRef.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <div className="min-w-0 flex-wrap justify-between [word-break:keep-all]">
        <label htmlFor={aspectId} className="inline-flex min-h-11 items-center gap-2 font-semibold text-fg">
          <CropIcon ratio={aspectRatio} />
          {bt("삽입 비율", "Insert aspect ratio")}
        </label>
        <select
          ref={selectRef}
          id={aspectId}
          aria-describedby={aspectHintId}
          className="min-h-11 max-w-full min-w-0 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
          value={aspectPresetId}
          disabled={disabled || !h.updateLtExportAspectRatio}
          onChange={(event) => {
            if (disabled || !h.updateLtExportAspectRatio) return;
            const ratio = event.target.value === STUDIO_BG3D_CAPTURE_ASPECT_CUT_PRESET_ID
              ? cutRatio : SIMPLE_CAPTURE_ASPECT_PRESETS.find((option) => option.id === event.target.value)?.ratio;
            if (ratio === undefined) return;
            setNotice(null);
            onChange(ratio);
          }}
        >
          {retainedAspectRatio ? (
            <option value={aspectPresetId}>{retainedAspectRatio}</option>
          ) : null}
          {cutRatio !== null ? <option value={STUDIO_BG3D_CAPTURE_ASPECT_CUT_PRESET_ID}>{bt("고른 컷", "Selected cut")}</option> : null}
          {SIMPLE_CAPTURE_ASPECT_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.ratio === null ? bt("화면 맞춤", "Fit to view") : preset.id.replace("-", ":")}
            </option>
          ))}
        </select>
      </div>
      <p id={aspectHintId} className={compact ? "sr-only" : "text-xs leading-relaxed text-fg-2 [word-break:keep-all]"} aria-live="polite">
        {isCutRatio ? bt("점선 테두리 안쪽이 고른 컷을 채워요.", "The area inside the dashed frame fills the selected cut.")
          : cutRatio !== null ? bt("고른 컷을 채워요. 비율이 달라 넘치는 곳은 컷이 잘라요.", "Fills the selected cut. The cut trims whatever doesn't fit.")
          : aspectRatio === null
          ? bt("3D 화면 전체를 사용해 화면 크기에 따라 삽입 비율이 달라져요.", "Uses the full 3D view, so the insert ratio follows the view size.")
          : bt("3D 화면의 점선 테두리 안쪽을 삽입해요.", "Inserts the area inside the dashed frame in the 3D view.")}
      </p>
      {cast.length > 0 && (
        <div className="mt-1 flex min-w-0 flex-wrap gap-1 text-xs font-semibold text-fg [word-break:keep-all]">
          {aspectRatio !== null && !pending && h.updateCameraLens && (
            <button type="button" onClick={fitActors} disabled={checkingDisabled} aria-describedby={reportId}
              className={cn("flex min-h-11 min-w-11 flex-1 basis-28 items-center justify-center gap-1 rounded-lg border border-line bg-card px-1 hover:bg-raised disabled:opacity-60", STUDIO_FOCUS_RING)}>
              <Scan size={16} aria-hidden className="shrink-0" />
              {bt("인물 전신 맞추기", "Fit full cast")}
            </button>
          )}
          <button type="button" onClick={checkFaces} disabled={checkingDisabled} aria-describedby={reportId}
            title={bt("카메라를 움직이지 않고 현재 컷을 확인해요.", "Check the panel without moving the camera.")}
            className={cn("flex min-h-11 min-w-11 flex-1 basis-28 items-center justify-center gap-1 rounded-lg border border-line bg-card px-1 hover:bg-raised disabled:opacity-60", STUDIO_FOCUS_RING)}>
            <ScanFace size={16} aria-hidden className="shrink-0" />
            {bt("얼굴 가림·잘림 확인", "Check faces")}
          </button>
        </div>
      )}
      {pending && subjects && (
        <>
          <p id={`${aspectId}-subject`} className="mt-1 text-xs font-semibold text-fg [overflow-wrap:anywhere] [word-break:keep-all]">
            {describe(pending.choice, subjects)}
          </p>
          <button type="button" onClick={refit} aria-describedby={`${aspectId}-subject`}
            disabled={disabled || busy || h.isTransforming || !ready || !h.updateCameraLens}
            className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-line bg-panel px-2 py-2 text-xs font-semibold text-fg [word-break:keep-all] hover:bg-raised disabled:opacity-60", STUDIO_FOCUS_RING)}>
            <Scan size={16} aria-hidden />
            {bt("이 비율에 다시 맞추기", "Refit to this ratio")}
          </button>
        </>
      )}
      {!pending && framing?.review && readSubjects(framing) && (
        <StudioStagePortraitReview h={h} review={framing.review} disabled={disabled || busy || Boolean(h.isTransforming)}
          onMoved={() => {
            const next = { ...framing, review: undefined };
            onApplied(next);
            setNotice({ framing: next, text: bt("인물과 구도를 유지하고 장소만 옮겼어요.", "Moved only the set, keeping the actor and camera in place.") });
          }} />
      )}
      <div id={reportId} aria-live="polite" className="text-xs leading-relaxed text-fg-2 empty:hidden [word-break:keep-all] [overflow-wrap:anywhere]">
        {pending && !subjects ? changed : pending && !ready ? unavailable
          : notice && notice.framing === framing && (!report || reportCurrent) ? notice.text : null}
        {reportCurrent && report.issues.map(({ index, issue }) => {
          const actor = cast[index];
          const name = cast.some(other => other !== actor && other.label === actor.label) ? `${actor.label} (${index + 1})` : actor.label;
          return <p key={actor.key} className="mt-1 text-fg">
            <strong>{name}</strong>{" · "}
            {issue === "blocked" ? bt("얼굴이 가려져요. 배치에서 인물이나 앞 물체를 옮겨 보세요.", "Face obstructed. Move the actor or object in Arrange.")
              : issue === "trimmed" ? bt("고른 컷에 넣으면 얼굴이 잘릴 수 있어요. 삽입 비율을 고른 컷에 맞춰 보세요.", "This panel may crop the face. Try the selected panel ratio.")
              : issue === "cropped" ? bt("얼굴이 컷 밖으로 나가요. 화면을 조금 축소해 보세요.", "Face outside the panel. Try zooming out.")
              : bt("얼굴을 판별하기 어려워요. 미리보기에서 확인해 주세요.", "Couldn’t verify this face. Check the preview.")}
          </p>;
        })}
      </div>
    </>
  );
}
