"use no memo";
import { ChevronLeft, ChevronRight, FileUp, Rotate3D } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { StudioBg3dJointPoseOverride } from "./studio-bg3d-scene-document-types";
import { applyStagePose, editableStageCharacter } from "./studio-stage-character-controls";
import { hasDrawingPalmContact } from "./studio-stage-drawing-palm-contact";
import { isStagePoseTarget, readStageHeldProps } from "./studio-stage-grip-occupancy";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { createStageModelResolver } from "./studio-stage-model-identity";
import type { readStageMotion } from "./studio-stage-motion-file";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import { useStagePictureReference } from "./useStagePictureReference";
import type { readStagePicturePoses } from "./studio-stage-picture-pose";

type Host = Parameters<typeof hasDrawingPalmContact>[0] & Parameters<typeof editableStageCharacter>[0]
  & Pick<StudioUnifiedStageHostLike, "open" | "cutWorkId" | "cutDocumentKey" | "frozenCut" | "isTransforming" | "renderingThumbnail"
    | "placementActive" | "immersiveSceneActive">;
type Take = Extract<Awaited<ReturnType<typeof readStageMotion>>, { ok: true }>;
type PicturePose = Awaited<ReturnType<typeof readStagePicturePoses>>[number];
type Preview = Take | PicturePose;
type Props = { readonly h: Host; readonly busy: boolean };
type Result = "applied" | "blocked" | "contact" | "read" | "format";
const button = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-accent disabled:opacity-60";

function subjectKey(h: Host) {
  const actor = editableStageCharacter(h);
  if (!actor || !h.updateCustomModelPose || !h.selectedModelJoints?.length || !isStagePoseTarget(h, actor)
    || h.open === false || h.effectivelyVisibleLayerIds?.has(actor.id) === false) return null;
  return JSON.stringify([h.cutWorkId, h.cutDocumentKey, actor.id, actor.modelId, actor.linkedSourceId, createStageModelResolver(h)(actor).contentHash]);
}

function blocked(h: Host) {
  const id = h.selectedCustomModel?.id;
  return Boolean(h.frozenCut || h.isCapturing || h.captureInFlightRef?.current || h.isTransforming || h.renderingThumbnail
    || h.placementActive || h.immersiveSceneActive || (id && (h.failedCloneIds?.has(id) || h.readyCloneIds?.has(id) === false))
    || h.isRestoringScene || h.isBatchRenderingShots || h.isUploadingModel || h.applyingTemplateId || h.deletingModelId
    || h.physicsInteractionLocked || h.dollyZoom?.isActive());
}

function samplePose(h: Host, take: Preview, index: number, steady: boolean) {
  const held = readStageHeldProps(h, h.selectedCustomModel?.id);
  const pose = "clip" in take ? take.sample(take.clip, index, steady) : new Map(take.rotations);
  // 소품을 잡은 손과 팔은 장면의 쥐기 제어가 맡는다. 소품을 내려놨을 때의 손도 보존한다.
  for (const key of pose.keys()) {
    if ((held.left && /^left(?:Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/u.test(key))
      || (held.right && /^right(?:Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/u.test(key))) pose.delete(key);
  }
  return take.build(h.selectedModelJoints ?? [], pose);
}

function combine(previous: readonly StudioBg3dJointPoseOverride[], changes: readonly StudioBg3dJointPoseOverride[]) {
  const keys = new Set(changes.map(item => item.jointKey));
  return [...previous.filter(item => !keys.has(item.jointKey)), ...changes];
}

export function StudioStageMotionPosePicker({ h, busy }: Props) {
  const subject = subjectKey(h);
  const user = useApp(state => state.userId);
  const generation = useApp(state => state.authGeneration);
  return subject ? <MotionPanel key={JSON.stringify([subject, user, generation])} h={h} busy={busy} subject={subject}
    ownsSession={() => useApp.getState().userId === user && useApp.getState().authGeneration === generation} /> : null;
}

function MotionPanel({ h, busy, subject, ownsSession }: Props & { subject: string; ownsSession: () => boolean }) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const [loading, setLoading] = useState(false);
  const [motion, setTake] = useState<Take>();
  const [fileName, setFileName] = useState("");
  const [index, setIndex] = useState(0);
  const [steady, setSteady] = useState(false);
  const [side, setSide] = useState(false);
  const [status, setStatus] = useState<Result>();
  const [issue, setIssue] = useState<string | null>(null);
  useEffect(() => () => { request.current += 1; }, []);
  const messages = {
    applied: bt("이 순간의 자세를 적용했어요.", "Applied the pose at this moment."),
    blocked: bt("인물 선택과 잠금을 확인한 뒤 다시 시도하세요.", "Check the actor selection and locks, then try again."),
    contact: bt("맞댄 손을 먼저 떼어 주세요.", "Separate the touching hands first."),
    read: bt("동작을 읽지 못했어요. 인체 관절이 있는 VRMA 또는 BVH 파일을 골라 주세요.",
      "Couldn’t read the motion. Select a VRMA or BVH file with humanoid joints."),
    format: bt("32MB 이하의 VRMA 또는 BVH 파일만 열 수 있어요.", "Choose a VRMA or BVH file up to 32 MB."),
  };
  const disabled = busy || blocked(h);
  const validTarget = () => ownsSession() && !busy && !blocked(h) && subjectKey(h) === subject;
  const clearMotion = () => {
    setStatus(undefined);
    setIssue(null);
    setTake(undefined);
    setIndex(0);
    setSteady(false);
    setSide(false);
    setFileName("");
  };
  const picture = useStagePictureReference<PicturePose>({
    mode: "pose", disabled: disabled || loading, validTarget, button, resetPreview: clearMotion,
    usable: candidate => candidate.rotations.size > 0,
    analyze: async (source, image, confirmed, signal) => {
      const { readStagePicturePoses } = await import("./studio-stage-picture-pose");
      signal.throwIfAborted();
      return readStagePicturePoses(source, image, confirmed, signal);
    },
  });
  const take = picture.take ?? motion;
  const load = async (file?: File) => {
    if (!file || loading || picture.working || !validTarget()) return;
    const token = ++request.current;
    clearMotion();
    picture.clear();
    if (!/\.(?:vrma|bvh)$/iu.test(file.name) || !file.size || file.size > 32 * 1024 * 1024) {
      setStatus("format");
      return;
    }
    setLoading(true);
    try {
      const { readStageMotion } = await import("./studio-stage-motion-file");
      if (token !== request.current) return;
      const parsed = await readStageMotion(file);
      if (token !== request.current) return;
      if (!validTarget()) {
        setStatus("blocked");
      } else if (parsed.ok) {
        setFileName(file.name);
        setTake(parsed);
      } else if (parsed.message) setIssue(parsed.message);
      else setStatus("read");
    } catch {
      if (token === request.current) setStatus("read");
    } finally {
      if (token === request.current) setLoading(false);
    }
  };
  const held = readStageHeldProps(h, h.selectedCustomModel?.id);
  const actor = h.selectedCustomModel;
  const turns = take ? samplePose(h, take, index, steady) : [];
  const sketch = turns.length && take ? take.sketch(h.selectedModelJoints ?? [],
    combine(actor?.pose?.enabled ? actor.pose.joints : [], turns), side ? Math.PI * 0.42 : -0.27) : null;
  const times = motion?.clip.times ?? [];
  const last = times.length - 1;
  const move = (value: number) => {
    if (Number.isInteger(value) && value >= 0 && value <= last) {
      setIndex(value);
      setStatus(undefined);
    }
  };
  const apply = () => {
    if (!actor || !take || !validTarget()) { setStatus("blocked"); return; }
    if (picture.take) {
      const live = readStageHeldProps(h, actor.id);
      const latest = h.getSelectedCustomModel ? h.getSelectedCustomModel() : actor;
      if (!sketch || !picture.current() || !latest || latest.name !== actor.name || latest.linkedSourceId !== actor.linkedSourceId
        || !jsonStructuresEqual(latest.pose, actor.pose) || held.left?.id !== live.left?.id || held.right?.id !== live.right?.id) {
        clearMotion();
        picture.clear("changed");
        return;
      }
    }
    if (hasDrawingPalmContact(h) || (actor.pose?.enabled && actor.pose.weight === 1
      && highFiveShoulder(h.selectedModelJoints ?? [], actor.pose.joints))) { setStatus("contact"); return; }
    const changes = samplePose(h, take, index, steady);
    const legs = "clip" in take
      ? [...take.clip.sample(times[index]).keys()].some(name => /Leg$|Foot$|Toes$/u.test(name))
      : take.movesLegs(h.selectedModelJoints ?? [], changes);
    const applied = changes.length && applyStagePose(h, actor.id, current => ({
      joints: combine(current.joints, changes), ...(legs ? { soleLift: 0 } : {}),
    }));
    if (applied && picture.take) picture.dismiss();
    setStatus(applied ? "applied" : "blocked");
  };

  return (
    <details className="min-w-0 rounded-xl border border-line bg-card px-2 text-xs text-fg [word-break:keep-all] open:pb-2"
      data-testid="stage-motion-picker" data-studio-shortcut-boundary="true"
      onToggle={event => {
        if (!event.currentTarget.open && (picture.source || picture.working)) { picture.clear(); clearMotion(); }
      }}>
      <summary className="min-h-11 cursor-pointer py-3 font-semibold focus-visible:outline-accent">
        {bt("그림이나 동작 파일에서 자세 가져오기", "Get a pose from an image or motion file")}
      </summary>
      <div className="space-y-2">
        <p className="leading-relaxed text-fg-2">
          {bt("내 기기에서만 읽어요. 인물 위치는 그대로 두고 선택한 자세만 적용해요.",
            "Read locally. Apply just the pose without moving the actor.")}
        </p>
        <input hidden ref={input} type="file" accept=".vrma,.bvh" aria-label={bt("동작 파일", "Motion file")}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void load(file);
          }} />
        {picture.controls}
        {!picture.source && !picture.working && <button type="button" className={button + " w-full"} disabled={disabled || loading} onClick={() => input.current?.click()}>
          <FileUp size={16} aria-hidden />{bt("VRMA · BVH 열기", "Open VRMA · BVH")}
        </button>}
        {loading && <p role="status">{bt("동작을 읽고 있어요.", "Reading motion…")}</p>}
        {take && <>
          <div className="flex min-w-0 items-center gap-1">
            <span ref={picture.preview} tabIndex={-1} className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere] focus-visible:outline-accent" dir="auto">
              {picture.sourceNumber && <span className="block text-fg-2">
                {bt(`그림 속 ${picture.sourceNumber}번 자세`, `Pose from person #${picture.sourceNumber}`)}
              </span>}
              {picture.take ? bt("적용할 인물 · ", "Apply to · ") + (actor?.name || actor?.id) : fileName}
            </span>
            <button type="button" className={button} onClick={() => {
              if (picture.take) picture.dismiss();
              clearMotion();
            }}>{bt("닫기", "Close")}</button>
          </div>
          {picture.take && <p className="leading-relaxed text-fg-2">
            {bt("표정과 손 모양, 옷차림은 유지해요.", "Expression, hands and outfit stay as they are.")}
            {picture.take.partial && bt(" 잘 보이지 않는 부위는 원래 자세를 유지해요.", " Unclear body parts keep their pose.")}
          </p>}
          {sketch && <div className="relative rounded-lg bg-raised p-2" data-testid="stage-motion-sketch">
            <svg role="img" className="mx-auto h-36 w-full" viewBox={sketch.viewBox}
              aria-label={bt("선택한 순간의 관절 미리보기", "Joint preview at the selected moment")}>
              {sketch.parts.map(({ from, to, depth, part, index: order }) =>
                <line key={part + ":" + order} x1={from.x} y1={from.y} x2={to.x} y2={to.y}
                  stroke="currentColor" strokeWidth={sketch.head * (part === 0 ? 1.12 : part >= 3 ? 0.65 : 0.5)}
                  strokeLinecap="round" opacity={depth >= sketch.focus.z * 2 ? 1 : 0.68}
                  className={part === 1 || part === 2 ? "text-accent" : "text-fg-2"} />)}
              <ellipse cx={sketch.focus.x} cy={sketch.focus.y} rx={sketch.head * 0.84} ry={sketch.head} fill="currentColor" />
            </svg>
            <button type="button" className={button + " absolute bottom-1 right-1"} aria-pressed={side}
              aria-label={bt("옆에서 보기", "View from the side")} onClick={() => setSide(value => !value)}>
              <Rotate3D size={17} aria-hidden />
            </button>
          </div>}
          {motion && last > 0 && <div className="space-y-1">
            {motion.suggestions.length > 0 && <div role="group" aria-label={bt("추천 시점", "Suggested moments")}
              className="flex min-w-0 flex-wrap items-center gap-1">
              <span className="font-semibold">{bt("추천", "Picks")}</span>
              {motion.suggestions.map(point => (
                <button key={point} type="button" className={button + " tabular-nums aria-pressed:border-accent aria-pressed:bg-accent-soft"}
                  aria-label={bt(`추천 ${point + 1}번째 자세, ${times[point].toFixed(2)}초`,
                    `Suggested pose ${point + 1}, ${times[point].toFixed(2)} seconds`)}
                  aria-pressed={index === point} onClick={() => move(point)}>{times[point].toFixed(2)}s</button>
              ))}
            </div>}
            <label htmlFor={id} className="flex flex-wrap justify-between gap-1 font-semibold tabular-nums">
              <span>{bt("동작 시점", "Motion time")}</span>
              <span>{times[index].toFixed(2)} / {times[last].toFixed(2)} s</span>
            </label>
            <div className="flex items-center gap-1">
              <button type="button" aria-label={bt("이전 자세", "Previous pose")} disabled={!index} className={button}
                onClick={() => move(index - 1)}><ChevronLeft size={15} aria-hidden /></button>
              <input id={id} className="h-11 min-w-0 flex-1 accent-accent" type="range" min={0} max={last}
                value={index} step={1} aria-valuetext={bt(`${times[index].toFixed(2)}초, ${index + 1}번째 자세`,
                  `${times[index].toFixed(2)} seconds, pose ${index + 1}`)} onChange={event => move(event.currentTarget.valueAsNumber)} />
              <button type="button" aria-label={bt("다음 자세", "Next pose")} disabled={index === last} className={button}
                onClick={() => move(index + 1)}><ChevronRight size={15} aria-hidden /></button>
            </div>
            {last > 1 && (
              <button type="button" aria-pressed={steady}
                className={button + " w-full aria-pressed:border-accent aria-pressed:bg-accent-soft"}
                onClick={() => { setSteady(value => !value); setStatus(undefined); }}>
                {bt("몸의 잔떨림 줄이기", "Reduce body jitter")}
                <span aria-hidden>{steady ? bt("켬", "On") : bt("끔", "Off")}</span>
              </button>
            )}
          </div>}
          {(held.left || held.right) && <p className="text-fg-2">
            {bt("소품을 쥔 팔과 손은 유지해요.", "The arm and hand holding a prop stay in place.")}
          </p>}
          {turns.length && (!picture.take || sketch) ? <button type="button" className={button + " w-full border-accent bg-accent-soft"}
            disabled={disabled} onClick={apply}>
            {bt("이 자세 적용", "Apply this pose")} · {bt(`관절 ${turns.length}개`, `${turns.length} joints`)}
          </button> : <p role="status">
            {bt("현재 인물에 맞는 관절을 찾지 못했어요. 다른 동작을 골라 주세요.", "No matching joints for this actor. Choose another motion.")}
          </p>}
        </>}
        {issue || status ? <p role={status === "applied" ? "status" : "alert"} className="text-xs leading-relaxed text-fg">
          {issue ?? (status && messages[status])}
        </p> : null}
      </div>
    </details>
  );
}
