"use no memo";
// 호스트는 참조를 유지한 채 선택 인물과 카메라를 갱신한다.
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { composeStageCamera, resolveStageCameraSubjects, type StageCameraHost, type StageDialogueShot } from "./studio-bg3d-camera-composition";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Props = {
  readonly h: StageCameraHost;
  readonly busy: boolean;
  readonly onApplied: () => void;
};

function resolveDialoguePair(h: StageCameraHost) {
  const identify = createStageModelResolver(h);
  const cast = (h.customModels ?? []).filter(model =>
    model.visible !== false && !h.failedCloneIds?.has(model.id) && identify(model).kind === "character");
  return resolveStageCameraSubjects(h, cast);
}

function ShotIcon({ focus }: { focus: "left" | "right" | "both" }) {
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

export function StudioStageDialogueShots({ h, busy, onApplied }: Props) {
  const bt = useBilingual("StudioStageDialogueShots");
  const title = useId();
  const [error, setError] = useState<string | null>(null);
  if (!h.updateCameraLens) return null;
  const { pair } = resolveDialoguePair(h);
  const [a, b] = pair;
  if (!a?.position || !b?.position) return null;
  const view = h.sceneBaseDocument?.camera;
  const [x, , z] = view?.position ?? [0, 0, 1];
  const [tx, , tz] = view?.target ?? [0, 0, 0];
  const reversed = (b.position[0] - a.position[0]) * (z - tz) - (b.position[2] - a.position[2]) * (x - tx) < 0;
  const [left, right] = reversed ? [b, a] : [a, b];
  const ready = pair.every(member => member.status === "ready");
  const sameName = left.label === right.label;
  const options: readonly [StageDialogueShot, string, "left" | "right" | "both"][] = [
    [reversed ? "speakerB" : "speakerA", sameName ? bt("왼쪽 인물", "Left actor") : left.label, "left"],
    ["dialogue", bt("두 사람", "Both"), "both"],
    [reversed ? "speakerA" : "speakerB", sameName ? bt("오른쪽 인물", "Right actor") : right.label, "right"],
  ];
  const take = (choice: StageDialogueShot) => {
    if (busy || !h.updateCameraLens || !ready) return;
    const subjects = resolveDialoguePair(h);
    if (pair.some((actor, index) => actor.id !== subjects.pair[index]?.id)) {
      setError(bt("선택한 인물이 바뀌었어요. 다시 골라 주세요.", "The cast changed. Choose again."));
      return;
    }
    const camera = composeStageCamera(h, subjects, choice);
    if (!camera) {
      setError(bt("두 인물이 보이는지 확인하고 조금 떨어뜨려 놓아 주세요.", "Make sure both actors are visible and spaced apart."));
      return;
    }
    if (h.updateCameraLens(current => ({ ...current, ...camera })) === false) {
      setError(bt("작업이 끝나면 다시 시도해 주세요.", "Try again once the current operation ends."));
      return;
    }
    setError(null);
    onApplied();
  };

  return (
    <section aria-labelledby={title} data-testid="stage-dialogue-shots">
      <div className="scene-assistant__section-title compact">
        <h4 id={title}>{bt("대화 컷", "Dialogue shots")}</h4>
        <span>{bt("좌우를 유지하며 카메라만 이동", "Keep screen direction")}</span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {options.map(([choice, text, focus]) => (
          <button type="button" key={choice} disabled={busy || !ready}
            className={cn("grid min-h-14 min-w-0 justify-items-center gap-1 rounded-lg border border-line bg-card px-1 py-1.5 text-xs font-semibold text-fg hover:bg-raised", STUDIO_FOCUS_RING)}
            onClick={() => take(choice)}
            aria-label={focus === "both" ? bt("두 사람 함께 담기", "Frame both actors") : bt(`${text} 가슴 위로 담기`, `Frame ${text} from the chest up`)}>
            <ShotIcon focus={focus} />
            <span className="max-w-full truncate" title={text}>{text}</span>
          </button>
        ))}
      </div>
      {(!ready || error) && <p role="status" className="mt-1 text-xs text-fg-2">
        {!ready ? bt("두 인물이 모두 표시되면 구도를 선택할 수 있어요.", "Both actors need to be visible.") : error}
      </p>}
    </section>
  );
}
