"use no memo";
// 카메라와 원고 연결 상태는 같은 호스트에서 바뀐다.
import { Move3D } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StagePortraitReview } from "./studio-bg3d-camera-composition";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Host = Pick<StudioBg3dSceneAssistantHost, "readLocationAlignment" | "viewportApiRef">;
type Props = {
  readonly h: Host;
  readonly review: StagePortraitReview;
  readonly disabled: boolean;
  readonly onMoved: () => void;
};

export function StudioStagePortraitReview({ h, review, disabled, onMoved }: Props) {
  const bt = useBilingual("StudioStagePortraitReview");
  const hint = useId();
  const operation = useRef<AbortController | null>(null);
  const [active, setActive] = useState<StagePortraitReview | null>(null);
  const moving = active === review;
  const [failed, setFailed] = useState<StagePortraitReview | null>(null);
  // 다른 컷이나 구도로 바뀌면 이전 요청이 새 안내를 닫지 못하게 한다.
  useLayoutEffect(() => () => {
    operation.current?.abort();
    operation.current = null;
  }, [review]);

  const viewMatches = () => {
    const view = h.viewportApiRef?.current?.readFramingState?.()?.view;
    return view && sameStudioBg3dNavigationView(view, review.view, 1e-4);
  };
  const place = review.location && h.readLocationAlignment?.();
  if (!moving && (!viewMatches() || (review.location && (!place || place.key !== review.location)))) return null;
  const align = async () => {
    if (disabled || operation.current) return;
    const live = h.readLocationAlignment?.();
    if (!live || live.key !== review.location || !viewMatches()) {
      setFailed(review);
      return;
    }
    const controller = new AbortController();
    operation.current = controller;
    setActive(review);
    setFailed(null);
    try {
      const moved = await live.move(controller.signal);
      if (controller.signal.aborted) return;
      if (moved) onMoved();
      else setFailed(review);
    } catch {
      if (!controller.signal.aborted) setFailed(review);
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setActive(null);
      }
    }
  };
  const adjusted = review.status === "adjusted";
  return (
    <div className="mt-1 w-full min-w-0 text-xs leading-relaxed text-fg [word-break:keep-all]">
      <p id={hint} role="status">
        {failed === review
          ? bt("장소를 옮기지 못했어요. 배치에서 인물 위치를 확인해 주세요.", "Couldn’t move the set. Check the actor’s position in Arrange.")
          : adjusted
          ? bt("인물이 잘 보이도록 카메라 각도를 조정했어요.", "Adjusted the camera angle to keep the actor in view.")
          : review.status === "overlap"
          ? bt("인물과 배경 물체가 겹쳐요.", "The actor overlaps part of the set.")
          : bt("배경 물체가 인물을 가려요.", "Part of the set blocks the actor.")}
        {!adjusted && !place && !moving && failed !== review
          && bt(" 배치에서 위치를 확인해 주세요.", " Check the placement in Arrange.")}
      </p>
      {!adjusted && (place || moving) && (
        <button type="button" onClick={() => void align()} disabled={moving || disabled} aria-describedby={hint}
          className={cn("mt-1 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1 font-semibold text-fg hover:bg-raised disabled:opacity-60", STUDIO_FOCUS_RING)}>
          <Move3D size={16} aria-hidden className="shrink-0" />
          {moving ? bt("장소 맞추는 중…", "Aligning set…") : bt("발밑에 장소 다시 맞추기", "Realign set to feet")}
        </button>
      )}
    </div>
  );
}
