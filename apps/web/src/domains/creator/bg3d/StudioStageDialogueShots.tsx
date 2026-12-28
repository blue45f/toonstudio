"use no memo";
// 호스트는 참조를 유지한 채 선택 인물과 카메라를 갱신한다.
import { Clapperboard } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import {
  resolveStageCameraShot, resolveStageCast, resolveStageDialogueSequence,
  readPortraitReview, stageActorsReversed, type StagePortraitReview, type StageActorShot, type StageCameraHost,
} from "./studio-bg3d-camera-composition";
import type { FitStudioBg3dCameraToBoundsInput } from "./studio-bg3d-camera-framing";
import { STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { StagePortraitShot } from "./studio-bg3d-portrait-framing";
import { StudioStageDialoguePairPicker } from "./StudioStageDialoguePairPicker";
import type { StageDialoguePair } from "./useStageDialoguePair";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface StageActorFraming {
  readonly choice: StageActorShot;
  readonly actorKeys: readonly string[];
  readonly aspectRatio: number | null;
  readonly review?: StagePortraitReview;
  readonly portrait?: {
    readonly anchor?: FitStudioBg3dCameraToBoundsInput["subjectAnchor"];
    readonly view: StudioBg3dCameraSettings;
  };
}

type Props = {
  readonly h: StageCameraHost & Pick<StudioBg3dSceneAssistantHost, "saveDialogueSequence" | "readLocationAlignment">
    & { readonly savedShots?: readonly unknown[] };
  readonly dialoguePair?: StageDialoguePair;
  readonly readFraming?: () => StageActorFraming | undefined;
  readonly busy: boolean;
  readonly onApplied: (framing: StageActorFraming) => void;
};

type Focus = "left" | "right" | "both" | "hands" | StagePortraitShot;
type Option = [StageActorShot, string, Focus];

function ShotIcon({ focus }: { focus: Focus }) {
  if (focus === "hands") {
    return (
      <svg width="40" height="24" viewBox="0 0 40 24" fill="none" stroke="currentColor" aria-hidden>
        <rect x="1" y="1" width="38" height="22" rx="3" opacity=".55" />
        <circle cx="18" cy="8" r="3.8" fill="currentColor" stroke="none" />
        <path d="M11 20a7 7 0 0 1 14 0Z" fill="currentColor" stroke="none" />
        <path d="m22 16 5 2 3-7m-2-4 2 4 2-5m-2 4V5" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (focus === "figure" || focus === "waistUp" || focus === "headshot") {
    const scale = { figure: 1, waistUp: 1.84, headshot: 3.4 }[focus];
    return (
      <svg width="40" height="24" viewBox="0 0 40 24" fill="none" stroke="currentColor" aria-hidden>
        <rect x="1" y="1" width="38" height="22" rx="3" opacity=".55" />
        <svg x="2" y="2" width="36" height="20" overflow="hidden">
          <g fill="currentColor" stroke="none" transform={"translate(18 1) scale(" + scale + ")"}>
            <circle r="2.05" cy="2.25" />
            <path d="M-3 6Q0 3.5 3 6L4.4 11L3.2 11.5 2.1 8.5 2.3 18.7H.75L0 12.5-.75 18.7H-2.3L-2.1 8.5-3.2 11.5-4.4 11Z" />
          </g>
        </svg>
      </svg>
    );
  }
  return (
    <svg width="40" height="24" viewBox="0 0 40 24" fill="none" stroke="currentColor" aria-hidden>
      <rect x="1" y="1" width="38" height="22" rx="3" opacity=".55" />
      {focus === "both" ? (
        <g fill="currentColor" stroke="none">
          <circle cx="12" cy="10" r="3.4" /><path d="M5 20a7 6.5 0 0 1 14 0Z" />
          <circle cx="28" cy="10" r="3.4" /><path d="M21 20a7 6.5 0 0 1 14 0Z" />
        </g>
      ) : (
        <g transform={focus === "right" ? "translate(40 0) scale(-1 1)" : undefined}>
          <g fill="currentColor" stroke="none">
            <circle cx="16" cy="9.5" r="5" /><path d="M6 21a10 6 0 0 1 20 0Z" />
          </g>
          <path d="M24 10h8m-3-3 3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}

export function StudioStageDialogueShots({ h, busy, onApplied, dialoguePair, readFraming }: Props) {
  const bt = useBilingual("StudioStageDialogueShots");
  const title = useId();
  const [notice, setNotice] = useState<string | null>(null);
  if (!h.updateCameraLens) return null;
  const picker = dialoguePair && <StudioStageDialoguePairPicker dialoguePair={dialoguePair} busy={busy} />;
  const { pair, stale } = dialoguePair?.cast ?? resolveStageCast(h);
  if (stale && picker) return picker;
  const [a, b] = pair;
  if (!a?.position) return null;
  const solo = pair.length === 1;
  // 버튼 순서에는 현재 시점만 필요하다. 저장할 때는 세 컷 모두 하나의 촬영 정보로 계산한다.
  const reversed = b?.position && stageActorsReversed(a.position, b.position,
    h.viewportApiRef?.current?.readView?.() ?? h.sceneBaseDocument?.camera);
  const [left, right] = reversed ? [b, a] : [a, b];
  const ready = pair.every(member => member.status === "ready");
  const sameName = left?.label === right?.label;
  const leftLabel = !sameName && left?.label ? left.label : bt("왼쪽 인물", "Left actor");
  const rightLabel = !sameName && right?.label ? right.label : bt("오른쪽 인물", "Right actor");
  const options: readonly Option[] = solo ? [
    ["headshot", bt("얼굴", "Face"), "headshot"],
    ["waistUp", bt("상반신", "Waist up"), "waistUp"],
    ["hands", a.label, "hands"],
    ["figure", bt("전신", "Full body"), "figure"],
  ] : [
    [reversed ? "speakerB" : "speakerA", leftLabel, "left"],
    ["dialogue", bt("두 사람", "Both"), "both"],
    [reversed ? "speakerA" : "speakerB", rightLabel, "right"],
    [reversed ? "handsB" : "handsA", leftLabel, "hands"],
    [reversed ? "handsA" : "handsB", rightLabel, "hands"],
  ];
  const action = (focus: Focus, text: string) => {
    if (focus === "hands") return bt(`${text} 얼굴과 손 담기`, `Frame ${text}'s face and hands`);
    if (solo) return bt(`${a.label} ${text} 담기`, `${a.label}, ${text}`);
    return focus === "both" ? bt("두 사람 함께 담기", "Frame both actors") : bt(`${text} 가슴 위로 담기`, `Frame ${text} from the chest up`);
  };
  const roomForSequence = (h.savedShots?.length ?? 0) + 3 <= STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS;
  const readPortrait = () => {
    const shot = solo ? readFraming?.() : undefined;
    return shot?.portrait && shot.actorKeys[0] === a.key ? shot : undefined;
  };
  const activePortrait = (shot?: StageActorFraming) =>
    shot && shot.aspectRatio === (h.sceneBaseDocument?.output?.exportAspectRatio ?? null) ? shot.portrait : undefined;
  const portrait = readPortrait();
  const active = activePortrait(portrait);
  const selectedAnchor = active && (active.anchor ?? (!active.view.lensShift?.[0] ? "center" : undefined));
  const take = (choice: Option[0] | "sequence", anchor = activePortrait(readPortrait())?.anchor) => {
    if (busy || !h.updateCameraLens || !ready) return;
    const subjects = resolveStageCast(h, dialoguePair?.selection);
    if (pair.length !== subjects.pair.length || pair.some((actor, index) => actor.key !== subjects.pair[index]?.key)) {
      setNotice(bt("선택한 인물이 바뀌었어요. 다시 골라 주세요.", "The cast changed. Choose again."));
      return;
    }
    if (choice === "sequence") {
      if (!h.saveDialogueSequence || !b || !roomForSequence) return;
      const sequence = resolveStageDialogueSequence(h, subjects);
      if (!sequence) {
        setNotice(bt("두 인물이 보이는지 확인하고 조금 떨어뜨려 놓아 주세요.", "Make sure both actors are visible and spaced apart."));
        return;
      }
      const { cameras, actorKeys, firstOnLeft } = sequence;
      const first = firstOnLeft ? bt("왼쪽 인물", "Left actor") : bt("오른쪽 인물", "Right actor");
      const second = firstOnLeft ? bt("오른쪽 인물", "Right actor") : bt("왼쪽 인물", "Left actor");
      const labels = [bt("두 사람", "Both"), sameName ? first : subjects.slots[0]?.label || first,
        sameName ? second : subjects.slots[1]?.label || second] as const;
      const start = (h.savedShots?.length ?? 0) + 1;
      if (!h.saveDialogueSequence({ cameras, labels, actorKeys, firstOnLeft })) {
        setNotice(bt("세 컷을 저장하지 못했어요. 장면 상태와 남은 용량을 확인해 주세요.", "Couldn’t save the three shots. Check the scene and available space."));
        return;
      }
      dialoguePair?.remember();
      const review = sequence.visibility.flatMap((status, index) =>
        status === "blocked" || status === "unknown" ? [start + index] : []);
      if (review.length) {
        setNotice(bt(`세 컷을 저장했어요. ${review.join("·")}번 컷에서 얼굴이 잘 보이는지 확인해 주세요.`,
          `Saved all three angles. Check face visibility in shot${review.length === 1 ? "" : "s"} ${review.join(", ")}.`));
      } else if (sequence.visibility.includes("adjusted")) {
        setNotice(bt("얼굴이 더 잘 보이게 각도를 조정해 세 컷을 저장했어요.", "Adjusted the framing for clearer faces and saved all three angles."));
      } else {
        setNotice(bt("두 사람과 각 인물의 구도를 저장했어요. 아래 목록에서 골라 보세요.", "Saved all three angles. Choose one below."));
      }
      return;
    }
    const shot = resolveStageCameraShot(h, subjects, choice, anchor);
    if (!shot) {
      setNotice(solo ? bt("인물이 표시되면 구도를 다시 골라 주세요.", "Choose the shot once the actor is visible.")
        : bt("두 인물이 보이는지 확인하고 조금 떨어뜨려 놓아 주세요.", "Make sure both actors are visible and spaced apart."));
      return;
    }
    if (h.updateCameraLens(current => ({ ...current, ...shot.camera })) === false) {
      setNotice(bt("작업이 끝나면 다시 시도해 주세요.", "Try again once the current operation ends."));
      return;
    }
    setNotice(shot.usedFullBodyFallback
      ? bt("얼굴과 양손의 위치를 모두 확인할 수 없어 전신으로 담았어요.", "Couldn’t locate the face and both hands. Showing the whole actor.")
      : null);
    dialoguePair?.remember();
    onApplied({
      ...(solo && { portrait: { anchor, view: shot.camera } }),
      choice, actorKeys: subjects.pair.map(actor => actor.key), review: readPortraitReview(shot, h.readLocationAlignment),
      aspectRatio: h.sceneBaseDocument?.output?.exportAspectRatio ?? null,
    });
  };

  return (
    <section aria-labelledby={title} data-testid={solo ? "stage-portrait-shots" : "stage-dialogue-shots"}>
      <div className="scene-assistant__section-title compact">
        <h4 id={title}>{solo ? bt("인물 구도", "Portrait shots") : bt("대화 컷", "Dialogue shots")}</h4>
        <span className="min-w-0 truncate">{solo ? a.label : bt("좌우를 유지하며 카메라만 이동", "Keep screen direction")}</span>
      </div>
      {picker}
      <div className={cn("grid gap-1.5", solo ? "grid-cols-4" : "grid-cols-3")}>
        {options.map(([choice, text, focus]) => (
          <button type="button" key={choice} disabled={busy || !ready}
            className={cn("grid min-w-11 content-center justify-items-center gap-1 rounded-lg border border-line bg-card px-1 py-1.5 text-xs font-semibold text-fg hover:bg-raised [word-break:keep-all]",
              focus === "both" && "row-span-2", focus === "hands" && !solo ? "min-h-11" : "min-h-14", STUDIO_FOCUS_RING)}
            onClick={() => take(choice)}
            aria-label={action(focus, text)} title={action(focus, text)}>
            {(solo || focus !== "hands") && <ShotIcon focus={focus} />}
            <span className={cn("min-w-0 max-w-full", (focus === "left" || focus === "right") && "truncate")}>
              {focus === "hands" ? bt("얼굴과 손", "Face and hands") : text}
            </span>
          </button>
        ))}
      </div>
      {portrait && (
        <div role="group" aria-label={bt("구도 속 인물 위치", "Subject placement")} className="mt-2 grid grid-cols-3 gap-1.5">
          {(["left", "center", "right"] as const).map((anchor, index) => {
            const label = anchor === "left" ? bt("왼쪽", "Left") : anchor === "right" ? bt("오른쪽", "Right") : bt("가운데", "Center");
            const hint = anchor === "left" ? bt("인물 오른쪽에 대사 자리 남기기", "Leave room for dialogue on the right")
              : anchor === "right" ? bt("인물 왼쪽에 대사 자리 남기기", "Leave room for dialogue on the left")
              : bt("인물을 컷 가운데에 담기", "Center the actor in the panel");
            return (
              <button key={anchor} type="button" disabled={busy || !ready} aria-pressed={selectedAnchor === anchor}
                title={hint} aria-label={label} aria-describedby={`${title}-${anchor}`} onClick={() => {
                  const current = readPortrait();
                  if (current) take(current.choice, anchor);
                }}
                className={cn("flex min-h-11 min-w-11 flex-wrap items-center justify-center gap-1 rounded-lg border px-1 py-1 text-xs font-semibold text-fg [word-break:keep-all]",
                  selectedAnchor === anchor ? "border-accent bg-accent-soft" : "border-line bg-card hover:bg-raised", STUDIO_FOCUS_RING)}>
                <svg width="28" height="18" viewBox="0 0 28 18" aria-hidden fill="none">
                  <rect x=".75" y=".75" width="26.5" height="16.5" rx="3" stroke="currentColor" strokeOpacity=".6" />
                  <g fill="currentColor" transform={"translate(" + (9 + index * 5) + " 6)"}>
                    <circle r="2.7" />
                    <path d="M-5 8a5 5 0 0 1 10 0Z" />
                  </g>
                </svg>
                {label}
                <span className="sr-only" id={`${title}-${anchor}`}>{hint}</span>
              </button>
            );
          })}
        </div>
      )}
      {!solo && h.saveDialogueSequence && (
        <button type="button" disabled={busy || !ready || !roomForSequence} onClick={() => take("sequence")}
          className={cn("mt-1.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-60 [word-break:keep-all]", STUDIO_FOCUS_RING)}>
          <Clapperboard aria-hidden size={16} className="shrink-0" />
          {roomForSequence ? bt("대화 3컷 저장", "Save three dialogue shots") : bt("빈자리 3개가 필요해요", "Three free shot slots required")}
        </button>
      )}
      {(!ready || notice) && <p role="status" className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
        {ready ? notice : solo ? bt("인물이 표시되면 구도를 선택할 수 있어요.", "Waiting for the actor to appear.")
          : bt("두 인물이 모두 표시되면 구도를 선택할 수 있어요.", "Both actors need to be visible.")}
      </p>}
    </section>
  );
}
