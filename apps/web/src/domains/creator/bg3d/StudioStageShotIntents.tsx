"use no memo";
import { ChevronDown, Clapperboard } from "lucide-react";
import { useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { StageShotIcon, type StageActorFraming } from "./StudioStageDialogueShots";
import { StudioStagePoseTile } from "./StudioStagePoseTile";
import { applyStageActorFraming, stageActorsReversed, stageFramingAspectRatio } from "./studio-bg3d-camera-composition";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { stagePoseSheetForHash } from "./studio-stage-model-identity";
import { readStageObjectChoices } from "./studio-stage-object-choices";
import {
  applyStageShotIntentPose, currentStageShotIntent, readStageShotIntent, STAGE_SHOT_INTENTS,
  type StageShotIntentId, type StageShotIntentPlan,
} from "./studio-stage-shot-intents";
import { suggestStageShotIntent } from "./studio-stage-shot-note";
import { STAGE_POSE_TILES } from "./useStageActingPoses";
import type { StageDialoguePair } from "./useStageDialoguePair";

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly busy: boolean;
  readonly dialoguePair: StageDialoguePair;
  readonly readFraming?: () => StageActorFraming | undefined;
  readonly onApplied: (framing: StageActorFraming) => void;
  readonly onReveal?: () => void;
  readonly recommended?: StageShotIntentId;
  readonly onIntentChange?: (id: StageShotIntentId) => void;
}
const button = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-50 aria-pressed:border-accent aria-pressed:bg-accent-soft " + STUDIO_FOCUS_RING;

function ShotNote({ choose, selected }: {
  readonly choose: (id: StageShotIntentId) => void;
  readonly selected: StageShotIntentId;
}) {
  const bt = useBilingual("StudioStageShotIntents");
  const hint = useId();
  const [draft, setDraft] = useState("");
  const match = suggestStageShotIntent(draft);
  const item = STAGE_SHOT_INTENTS.find(entry => entry.id === match);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1">
      <input className="min-h-11 min-w-0 rounded-lg border border-line bg-card px-2 text-base text-fg placeholder:text-fg-2"
        type="text" autoComplete="off" spellCheck={false} maxLength={160} value={draft}
        aria-label={bt("대사나 지문 한 줄", "One line of dialogue or scene direction")}
        aria-describedby={hint} placeholder={bt("예) 편지를 내민다", "E.g. She shows a note")}
        onChange={event => setDraft(event.currentTarget.value)}
        onKeyDown={event => {
          if (event.key !== "Enter") return;
          event.stopPropagation();
          if (!event.nativeEvent.isComposing) event.preventDefault();
        }} />
      <p id={hint} className="leading-relaxed text-fg-2" role="status">
        {!draft.trim() ? bt("한 줄로 상황을 추천받거나 아래에서 고르세요. 입력은 저장하지 않아요.",
          "Type a line for a suggestion or choose below. Your text isn’t saved.")
          : item ? bt(`‘${item.labelKo}’ 상황을 추천해요.`, `Suggested scene · ${item.labelEn}`)
          : bt("어울리는 상황을 아래에서 직접 골라 주세요.", "Choose the scene that fits best below.")}
      </p>
      {item && (
        <button className={button} type="button" aria-pressed={selected === item.id}
          onClick={() => { if (item.id !== selected) choose(item.id); }}>
          {bt(`추천 선택 · ${item.labelKo}`, `Select suggestion · ${item.labelEn}`)}
        </button>
      )}
    </div>
  );
}

export function StudioStageShotIntents(props: Props) {
  const { h, dialoguePair, recommended, onIntentChange } = props;
  const bt = useBilingual("StudioStageShotIntents");
  const panel = useId();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<StageShotIntentId>();
  const choose = (id: StageShotIntentId) => { setChosen(id); onIntentChange?.(id); };
  const selected = chosen ?? recommended ?? "conversation";
  if (!h.updateCameraLens || dialoguePair.cast.stale || !dialoguePair.cast.pair.length) return null;
  const plan = open ? readStageShotIntent(h, dialoguePair.selection, selected) : null;
  return (
    <section className="grid min-w-0 grid-cols-1 gap-1.5 [word-break:keep-all] [overflow-wrap:anywhere]" data-testid="stage-shot-intents" data-studio-shortcut-boundary="true">
      <button type="button" className={button} aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>
        <Clapperboard size={16} aria-hidden />{bt("상황별 동작과 구도", "Acting and framing by scene")}
        <ChevronDown size={16} aria-hidden className={open ? "rotate-180" : ""} />
      </button>
      <div hidden={!open} id={panel}>
        {open && <div className="grid min-w-0 grid-cols-1 gap-2 rounded-lg border border-line bg-panel p-2 text-xs text-fg">
          <ShotNote key={JSON.stringify([h.sharedStageSessionScopeKey, h.cutWorkId, h.cutDocumentKey, h.liveSharedSceneSession?.enteringElementId])}
            choose={choose} selected={selected} />
          <div className="grid min-w-0 grid-cols-2 gap-1.5" role="group" aria-label={bt("컷의 상황", "Panel intent")}>
            {STAGE_SHOT_INTENTS.map(item => <button key={item.id} type="button" className={button} aria-pressed={item.id === selected}
              onClick={() => choose(item.id)}>{bt(item.labelKo, item.labelEn)}</button>)}
          </div>
          {plan ? <IntentActions key={plan.key + (plan.issue ?? "")} {...props} plan={plan} /> :
            <p role="status">{bt("인물이 바뀌었어요. 배역을 다시 골라 주세요.", "The cast changed. Choose the actors again.")}</p>}
        </div>}
      </div>
    </section>
  );
}

function IntentActions({ h, plan, dialoguePair, busy, readFraming, onApplied, onReveal }: Props & { plan: StageShotIntentPlan }) {
  const bt = useBilingual("StudioStageShotIntents");
  const { actor, pose, choice, cast, issue } = plan;
  const modeButton = useRef<HTMLButtonElement>(null);
  const steps = useRef<HTMLDivElement>(null);
  const [step, setMode] = useState<"framing" | "acting" | { readonly pose: string }>("framing");
  const [notice, setNotice] = useState<string>();
  const [applied, setApplied] = useState<StageActorFraming>();
  const readPose = () => {
    const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
    const model = models?.find(item => item.id === actor.model?.id && item.modelId === actor.model?.modelId);
    return JSON.stringify([model?.pose, model?.bodyProportions]);
  };
  const changed = typeof step === "object" && step.pose !== readPose();
  const mode = typeof step === "string" ? step : changed ? "acting" : "posed";
  const [failed, setFailed] = useState<string>();
  const disabled = busy || plan.blocked;
  const [first, second] = cast.pair;
  const reversed = !!first && !!second && stageActorsReversed(first.position, second.position,
    h.viewportApiRef?.current?.readView?.() ?? h.sceneBaseDocument?.camera);
  const focus = choice === "dialogue" ? "both" : choice === "waistUp" ? "waistUp"
    : choice === "speakerA" || choice === "speakerB" ? (choice === "speakerA") !== reversed ? "left" : "right" : "hands";
  const shot = focus === "both" ? bt("두 사람 함께", "Both actors") : focus === "hands" ? bt("얼굴과 손", "Face and hands")
    : focus === "waistUp" ? bt("상반신", "Waist up") : bt("가슴 위", "Chest up");
  const choices = readStageObjectChoices(h, bt);
  const targets = cast.pair.map(member => {
    const node = member.model ? choices.nodes.find(node => node.id === member.model?.id)
      : choices.linked.find(node => node.linkedId === member.linked?.elementId);
    return { member, node, name: node?.name ?? member.label };
  });
  const name = targets.find(target => target.member === actor)?.name ?? actor.label;
  const src = stagePoseSheetForHash(actor.contentHash);
  const index = STAGE_POSE_TILES.findIndex(([id]) => id === pose?.id);
  const stale = bt("인물이나 작업 상태가 바뀌었어요. 배역을 다시 확인해 주세요.", "The cast or editor state changed. Check the actors again.");
  const guidance = issue === "held" ? bt("손에 든 소품을 유지해요. 구도만 바꿀 수 있어요.", "Keeping the held prop. Only framing is available.")
    : issue === "contact" ? bt("맞댄 손을 유지해요. 구도만 바꿀 수 있어요.", "Keeping the hands in contact. Only framing is available.")
    : issue === "linked" ? bt("원고 인물은 구도만 바꿀 수 있어요.", "Only framing is available for linked actors.")
    : issue === "locked" ? bt("잠긴 인물은 구도만 바꿀 수 있어요.", "Only framing is available for locked actors.")
    : issue === "select" ? bt("동작도 바꾸려면 인물 한 명을 선택하세요.", "Select one actor to change the pose too.")
    : issue === "stale" ? stale : issue === "rig" ? bt("이 인물은 현재 자세를 유지하고 구도만 바꿔요.", "Keeping this actor’s current pose. Only framing is available.") : null;

  const applyPose = () => {
    if (disabled || issue) return;
    setApplied(undefined);
    if (!applyStageShotIntentPose(h, plan)) {
      setNotice(bt("동작이 바뀌지 않았어요. 선택과 현재 자세를 확인해 주세요.", "Pose unchanged. Check the selection and current pose."));
      return;
    }
    if (steps.current?.contains(document.activeElement)) steps.current.focus({ preventScroll: true });
    setMode({ pose: readPose() });
    setNotice(bt("동작만 적용했어요. 새 자세를 확인한 뒤 구도를 맞추세요.", "Pose applied. Check the new pose before framing."));
    onReveal?.();
  };

  const frame = () => {
    if (disabled) return;
    setApplied(undefined);
    const current = currentStageShotIntent(h, plan);
    if (!current || typeof step === "object" && step.pose !== readPose()) { setNotice(stale); return; }
    const last = readFraming?.();
    const anchor = last?.actorKeys.length === 1 && last.actorKeys[0] === actor.key && last.aspectRatio === stageFramingAspectRatio(h)
      ? last.anchor : undefined;
    const result = applyStageActorFraming(h, current.cast, current.choice, anchor);
    if (result.status !== "applied") {
      const reason = result.status === "rejected" ? bt("구도를 적용하지 못했어요. 잠금을 확인하고 다시 시도하세요.", "Could not apply framing. Check the lock and retry.")
        : bt("구도를 잡지 못했어요. 인물이 보이는지, 두 사람 사이에 간격이 있는지 확인하세요.", "Check actor visibility and spacing, then try again.");
      setNotice(mode === "posed" ? bt("적용한 동작은 그대로예요. ", "The new pose is unchanged. ") + reason : reason);
      return;
    }
    dialoguePair.remember();
    if (mode === "posed") modeButton.current?.focus({ preventScroll: true });
    setMode("framing");
    setApplied(result.framing);
    setNotice(result.usedFullBodyFallback ? bt("얼굴과 손 위치를 모두 찾을 수 없어 전신을 담았어요.", "Could not locate the face and hands. Framed the whole actor.")
      : bt("구도를 적용했어요.", "Framing applied."));
    onApplied(result.framing);
    onReveal?.();
  };

  return <>
    {(targets.length > 1 || issue === "select") && targets.some(target => target.node) && (
      <div role="group" aria-label={bt("중심 인물", "Featured actor")} className="flex min-w-0 flex-wrap gap-1.5">
        {targets.map(({ member, name, node }) => <button key={member.key} type="button" className={button + " flex-1"}
          disabled={disabled || !node} aria-pressed={!!node?.active && choices.count === 1}
          onClick={() => {
            if (!node || !currentStageShotIntent(h, plan)) { setNotice(stale); return; }
            dialoguePair.remember(); node.choose(); setNotice(""); setMode("framing");
          }}>{name}</button>)}
      </div>
    )}
    <div className="flex min-w-0 items-center gap-2">
      {pose && !issue && src && src !== failed && index >= 0 && <span className="w-11 shrink-0">
        <StudioStagePoseTile src={src} index={index} compact onError={() => setFailed(src)} />
      </span>}
      <div className="min-w-0 flex-1 leading-relaxed">
        <strong>{name}</strong>
        <p>{!issue && pose ? bt(pose.labelKo, pose.labelEn) : bt("현재 동작 유지", "Keep current pose")} · {shot}</p>
      </div>
      <StageShotIcon focus={focus} />
    </div>
    {disabled || guidance ? <p className="leading-relaxed" role="status">
      {disabled ? h.cameraFrameLocked ? bt("구도 고정을 먼저 풀어 주세요.", "Unlock framing first.")
        : bt("작업을 마치고 인물이 보이면 적용할 수 있어요.", "Wait for editing to finish and the actors to be visible.") : guidance}
    </p> : null}
    <div className="flex flex-wrap gap-1.5">
      {(mode === "framing" || issue) && <button type="button" disabled={disabled} className={button + " flex-1"} onClick={frame}>
        {bt("구도만 적용", "Apply framing only")}
      </button>}
      {!issue && <button type="button" ref={modeButton} className={button + " flex-1"} aria-expanded={mode !== "framing"} disabled={disabled}
        onClick={() => { setMode(mode === "framing" ? "acting" : "framing"); setNotice(""); }}>
        {mode === "framing" ? bt("동작까지", "Include pose") : bt("구도만", "Framing only")}
      </button>}
    </div>
    {!issue && mode !== "framing" && <>
      <p>{bt("동작과 구도는 한 번씩 따로 되돌릴 수 있어요.", "Undo the pose and framing separately.")}</p>
      <div ref={steps} role="group" tabIndex={-1} aria-label={bt("동작과 구도 적용 순서", "Pose and framing steps")}
        className={"grid grid-cols-2 gap-1.5 rounded-lg " + STUDIO_FOCUS_RING}>
        <button type="button" className={button} disabled={disabled || mode === "posed"} onClick={applyPose}>{bt("1. 동작 적용", "1. Apply pose")}</button>
        <button type="button" className={button} disabled={disabled || mode !== "posed"} onClick={frame}>{bt("2. 구도 맞추기", "2. Frame the pose")}</button>
      </div>
    </>}
    {changed ? <p role="status">{bt("자세가 바뀌었어요. 동작을 다시 적용하거나 ‘구도만’을 선택하세요.",
      "The pose changed. Apply it again or choose framing only.")}</p>
      : notice && (!applied || !readFraming || readFraming() === applied) && <p role="status" className="leading-relaxed">{notice}</p>}
  </>;
}
