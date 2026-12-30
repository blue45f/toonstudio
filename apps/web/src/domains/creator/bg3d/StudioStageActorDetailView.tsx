import { ArrowLeftRight, Check, ChevronLeft, ChevronRight, CornerUpLeft, Hand, Orbit, PersonStanding, ScanFace, ZoomIn } from "lucide-react";
import { useId, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { alignStageTool, useStageToolAnchor } from "./useStageToolAnchor";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StageActorDetailView, StageDetailFailure } from "./useStageActorDetailView";
import type { StageHandSelection } from "./useStageHandSelection";

const choices = [
  ["figure", PersonStanding, "전신", "Body"],
  ["sideView", Orbit, "옆모습", "Side"],
  ["headshot", ScanFace, "얼굴", "Face"],
  ["leftHand", Hand, "왼손", "Left hand"],
  ["rightHand", Hand, "오른손", "Right hand"],
] as const;

// 얼굴 자체를 돌리지 않고 현재 표정과 기울기를 기준으로 카메라만 옮긴다.
const bearings = [180, 135, 90, 60, 45, 30, 0, -30, -45, -60, -90, -135];
const turnButton = "flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-card text-xs font-semibold text-fg hover:bg-raised active:bg-accent-soft disabled:opacity-60 " + STUDIO_FOCUS_RING;

function FaceAngles({ yaw, disabled, onTurn }: {
  yaw: number; disabled: boolean; onTurn: (angle: number) => void;
}) {
  const bt = useBilingual("StageActorDetailTools");
  const index = bearings.indexOf(yaw);
  const left = bearings.at(index - 1) ?? 0;
  const right = bearings[(index + 1) % bearings.length];
  const opposite = yaw === 0 ? 180 : yaw === 180 ? 0 : -yaw;
  const name = (degrees: number) => {
    if (!degrees) return bt("정면", "Front");
    if (degrees === 180) return bt("뒷모습", "Back");
    const side = degrees > 0 ? bt("왼쪽", "Left") : bt("오른쪽", "Right");
    return side + " " + Math.abs(degrees) + "°";
  };
  const view = (angle: number) => bt("인물의 {angle} 보기", "View character · {angle}").replace("{angle}", name(angle));
  return <div role="group" aria-label={bt("얼굴과 헤어 각도 비교", "Compare face and hair angles")}
    className="flex min-w-0 items-center gap-1">
    <button type="button" className={turnButton} disabled={disabled} title={view(left)} aria-label={view(left)}
      onClick={() => onTurn(left)}>
      <ChevronLeft size={18} aria-hidden />
    </button>
    <select value={yaw} disabled={disabled} aria-label={bt("인물 기준 보기 각도", "View relative to the character")}
      className={"min-h-11 min-w-0 flex-1 cursor-pointer rounded-lg border border-line bg-card px-1 text-center text-xs font-semibold text-fg tabular-nums disabled:opacity-60 " + STUDIO_FOCUS_RING}
      onChange={event => {
        const next = Number(event.currentTarget.value);
        if (bearings.includes(next) && next !== yaw) onTurn(next);
      }}>
      {bearings.map(angle => <option key={angle} value={angle}>{name(angle)}</option>)}
    </select>
    <button type="button" className={turnButton} disabled={disabled} title={view(right)} aria-label={view(right)}
      onClick={() => onTurn(right)}>
      <ChevronRight size={18} aria-hidden />
    </button>
    <button type="button" className={turnButton + " px-1.5"} disabled={disabled} title={view(opposite)}
      aria-label={bt("반대편 보기 · {angle}", "Opposite view · {angle}").replace("{angle}", name(opposite))}
      onClick={() => onTurn(opposite)}>
      <ArrowLeftRight size={15} aria-hidden />
      {opposite === 180 ? bt("뒤", "Back") : opposite === 0 ? bt("앞", "Front") : bt("좌우", "Swap")}
    </button>
  </div>;
}

export function StageActorDetailTools({ detail, locked, handSelection }: {
  detail: StageActorDetailView; locked: boolean; handSelection?: StageHandSelection;
}) {
  const bt = useBilingual("StageActorDetailTools");
  const anchor = useStageToolAnchor("detail");
  const handHintId = useId();
  const angleHintId = useId();
  const [failed, setFailed] = useState<StageDetailFailure | null>(null);
  // 손 모양 편집 대상과 실제로 카메라가 보고 있는 부위는 다를 수 있다.
  const currentView = choices.find(([shot]) => shot === detail.activeShot);
  const viewedHand = detail.activeShot === "leftHand" || detail.activeShot === "rightHand" ? detail.activeShot : null;
  const alignHand = detail.activeHandAligned ?? true;
  const viewedFace = detail.activeShot === "headshot";
  const adjustable = viewedFace ? "headshot" : viewedHand;
  const alignFace = detail.activeFaceAligned ?? true;
  const aligned = viewedFace ? alignFace : alignHand;
  const faceYaw = viewedFace ? detail.activeFaceYaw : undefined;
  const turned = Boolean(faceYaw);
  const angleHint = adjustable && aligned && (viewedFace ? detail.faceAngleKept || detail.facePropsHidden : detail.handAngleKept) ? angleHintId : undefined;
  const hints = {
    selection: bt("화면에서 인물 한 명을 선택하세요.", "Select one character on the stage."),
    hidden: bt("인물과 소품을 보이게 한 뒤 다시 시도하세요.", "Show the character and prop, then retry."),
    loading: bt("인물과 소품이 모두 보이면 다시 누르세요.", "Retry when the character and props have loaded."),
    joint: bt("이 모델에서는 관절 위치를 확인할 수 없어요.", "This model has no usable joint positions."),
    unavailable: bt("인물과 소품을 불러온 뒤 다시 시도하세요.", "Reload the character and props, then retry."),
    framing: bt("화면이 준비되면 구도를 다시 맞춰 보세요.", "Retry when the view is ready."),
  } satisfies Record<StageDetailFailure, string>;
  return <section {...anchor} tabIndex={-1} aria-label={bt("자세 살펴보기", "Inspect pose")}
    className={"space-y-1 rounded-xl [word-break:keep-all] sm:space-y-1.5 " + STUDIO_FOCUS_RING}>
    <div className="flex min-h-11 items-center justify-between gap-x-2">
      <h4 className={angleHint ? "sr-only" : "flex items-center gap-1.5 text-sm font-semibold text-fg"}>
        <ZoomIn size={15} aria-hidden />{bt("자세 살펴보기", "Inspect pose")}
      </h4>
      {angleHint && <p id={angleHint} role="status" className="min-w-0 flex-1 text-xs leading-4 text-fg-2">
        {detail.facePropsHidden ? bt("표정을 볼 때만 손 소품을 숨겨요. 촬영에는 그대로 나옵니다.", "Handheld props are hidden for this face check. They still appear in the shot.")
          : viewedFace ? bt("정면을 찾기 어려워 기존 각도로 확대했어요.", "Couldn’t find the front of the face. Kept the original angle.")
          : bt("손등을 향하기 어려워 기존 각도로 확대했어요.", "Couldn’t face the back of the hand. Zoomed in from the original angle.")}
      </p>}
      {adjustable ? <button type="button" aria-pressed={aligned && !turned} aria-describedby={angleHint} disabled={detail.disabled}
        title={viewedFace ? bt("고개를 돌려도 인물의 정면에서 표정을 확인합니다.", "Face the character even after they turn their head.")
          : bt("손을 확대할 때 손등 쪽으로 카메라를 돌립니다.", "Turn toward the back of the hand when zooming in.")}
        onClick={() => setFailed(detail.focus(adjustable, turned || !aligned))}
        className={"inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold text-fg hover:bg-raised aria-pressed:bg-accent-soft disabled:opacity-60 " + STUDIO_FOCUS_RING}>
        <span className="grid size-4 place-items-center rounded border border-current">{aligned && !turned && <Check aria-hidden size={13} />}</span>
        {viewedFace ? bt("얼굴 정면", "Face front") : bt("손등 맞춤", "Hand angle")}
      </button> : currentView ? <span className="text-xs font-semibold text-fg">
        {bt("현재 · {view}", "Current · {view}").replace("{view}", bt(currentView[2], currentView[3]))}
      </span> : null}
    </div>
    <span id={handHintId} className="sr-only">{bt("손 모양과 소품을 편집할 손", "Selected for hand and prop editing")}</span>
    <div role="group" aria-label={bt("선택 인물 확대", "Frame selected character")}
      className="grid grid-cols-[repeat(auto-fit,minmax(44px,1fr))] gap-1 rounded-xl border border-line bg-card p-1">
      {choices.map(([shot, Icon, ko, en]) => {
        const target = shot === "leftHand" || shot === "rightHand" ? shot : null;
        const side = target === "leftHand" ? "left" : target === "rightHand" ? "right" : null;
        const current = side && handSelection?.single === side;
        const active = shot === detail.activeShot;
        return <button type="button" key={shot} disabled={detail.disabled}
          aria-pressed={active}
          aria-current={current ? "true" : undefined}
          aria-describedby={[current && handHintId, active && angleHint].filter(Boolean).join(" ") || undefined}
          title={shot === "sideView" ? bt("인물과 손에 든 소품을 옆에서 비스듬히 봅니다.", "View the character and held props from a side angle.")
            : current ? bt("선택한 손", "Selected hand") : undefined}
          aria-label={shot === "figure" ? bt("전신 보기", "Frame body")
            : shot === "sideView" ? bt("옆모습 보기", "Frame side view") : bt(ko + " 크게 보기", "Frame " + en.toLowerCase())}
          className={"relative flex min-h-11 min-w-11 touch-manipulation flex-col items-center justify-center gap-1 rounded-lg py-1 text-xs font-semibold leading-tight text-fg max-sm:tracking-tight sm:min-h-12 sm:py-1.5 "
            + "hover:bg-raised active:bg-accent-soft aria-pressed:bg-accent-soft aria-pressed:text-fg aria-pressed:inset-ring-1 aria-pressed:inset-ring-accent disabled:text-fg-3 " + STUDIO_FOCUS_RING}
          onClick={event => {
            const section = event.currentTarget.closest("section");
            if (section && window.matchMedia?.("(max-width: 1023px)")?.matches) alignStageTool(section);
            const keepAngle = shot === "headshot" ? !alignFace : target && !alignHand;
            const error = keepAngle ? detail.focus(shot, false) : detail.focus(shot);
            if (!error && side) handSelection?.select(side);
            setFailed(error);
          }}>
          {active && <Check aria-hidden size={12} className="absolute right-0.5 top-0.5 text-accent" />}
          <Icon size={17} aria-hidden className={shot === "leftHand" ? "-scale-x-100" : undefined} />
          {bt(ko, en)}
        </button>;
      })}
    </div>
    {faceYaw !== undefined && <FaceAngles yaw={faceYaw} disabled={locked || detail.disabled}
      onTurn={angle => setFailed(detail.focus("headshot", true, angle))} />}
    {(locked || failed) && <p role="status" className="text-xs leading-relaxed text-fg-2">
      {locked ? bt("구도 고정을 풀면 확대할 수 있어요.", "Unlock framing to zoom in.")
        : failed && hints[failed]}
    </p>}
  </section>;
}

export function StageReturnToView({ detail }: { detail: StageActorDetailView }) {
  const bt = useBilingual("StageReturnToView");
  const [failed, setFailed] = useState(false);
  if (!detail.restore) {
    if (failed) setFailed(false);
    return null;
  }
  return <button type="button" disabled={detail.disabled}
    aria-label={bt("확대 전 구도로 돌아가기", "Return to framing before zoom")}
    title={bt("인물과 소품은 그대로 두고 카메라만 되돌립니다.", "Restore only the camera and keep your edits.")}
    onClick={event => {
      const group = event.currentTarget.parentElement;
      if (!detail.restore?.()) {
        setFailed(true);
        return;
      }
      const next = group?.querySelector<HTMLButtonElement>("button[aria-pressed]:enabled")
        ?? group?.querySelector<HTMLButtonElement>("button:enabled");
      next?.focus({ preventScroll: true });
    }}
    className={"flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg bg-accent-soft px-2 text-xs font-semibold text-fg hover:bg-raised disabled:text-fg-3 " + STUDIO_FOCUS_RING}>
    <CornerUpLeft aria-hidden size={16} />
    <span className="whitespace-nowrap" aria-live="polite">
      {failed ? bt("다시 시도", "Retry") : bt("원래 구도", "Go back")}
    </span>
  </button>;
}
