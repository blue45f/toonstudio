/** 말풍선 모양 패널의 «곡선 스플라인·다관절 꼬리» 서랍. 계산은 `studio-balloon-outline-tools.ts`가 한다. */
import { useEffect, useRef, useState, type ReactElement } from "react";

import { hasCustomBubbleShape, type BubbleShapeTheme } from "./studio-bubble-custom-shape";
import {
  balloonHasTail,
  balloonOutlineDropsStyle,
  planBalloonOutline,
  thoughtBalloonPatch,
  type BalloonOutlineFailure,
  type BalloonOutlineTool,
} from "./studio-balloon-outline-tools";

import type { BubbleEl } from "../studio-element-model";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 단추가 바꿀 말풍선. */
export interface StudioBalloonOutlineTarget {
  readonly bubble: BubbleEl;
  readonly theme: BubbleShapeTheme;
  readonly onApply: (patch: Partial<BubbleEl>) => void;
}

export interface StudioBalloonPenAndTailsDrawerProps {
  readonly disabled: boolean;
  readonly target: StudioBalloonOutlineTarget;
}

const BUTTON_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none hover:border-accent/45 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40";

export function StudioBalloonPenAndTailsDrawer({ disabled, target }: StudioBalloonPenAndTailsDrawerProps): ReactElement {
  const bt = useBilingual("studio.balloonOutlineTools");
  const { bubble, theme, onApply } = target;
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<{ readonly bubbleId: string; readonly text: string } | null>(null);
  const latestBubble = useRef<BubbleEl | null>(null);
  useEffect(() => {
    latestBubble.current = bubble;
    return () => { latestBubble.current = null; };
  }, [bubble]);

  const edited = hasCustomBubbleShape(bubble.customShapePoints);
  const thought = !edited && bubble.variant === "thought" && bubble.tail !== "none";
  // 꼬리까지 한 번에 그린 말풍선은 어디가 꼬리인지 적혀 있지 않다. 그런 꼬리는 떼지 못하고 하나가 더 붙는다.
  const replacesTail = balloonHasTail(bubble);
  const refusalText = (reason: BalloonOutlineFailure): string => {
    switch (reason) {
      case "split":
        return bt(
          "꼬리와 말풍선이 한 덩어리로 이어지지 않아서 바꾸지 않았어요. 윤곽이 서로 엇갈리지 않게 점을 옮긴 뒤 다시 눌러 주세요.",
          "Nothing changed: the tail and balloon don't join into one outline. Move the points so the outline doesn't cross itself, then try again.",
        );
      case "thought-dots":
        return bt(
          "생각 방울은 떨어져 있어서 한 윤곽에 담을 수 없어요. 말풍선 종류를 바꾸거나 꼬리를 없앤 뒤 눌러 주세요.",
          "Thought bubbles are separate dots, so they can't join one outline. Change the balloon type or remove the tail, then try again.",
        );
      case "already-smooth":
        return bt("이미 부드러운 곡선이라 바꾸지 않았어요.", "Nothing changed: the outline is already smooth.");
      default:
        return bt(
          "윤곽을 계산하지 못해서 바꾸지 않았어요. 말풍선 크기를 조금 바꾼 뒤 다시 눌러 주세요.",
          "Nothing changed: the outline couldn't be calculated. Resize the balloon slightly, then try again.",
        );
    }
  };
  const run = async (tool: BalloonOutlineTool) => {
    setBusy(true);
    setRefusal(null);
    const result = await planBalloonOutline(bubble, theme, tool);
    setBusy(false);
    // 계산하는 사이에 말풍선이 바뀌었으면 옛 크기로 만든 윤곽을 덮어쓰지 않는다.
    if (latestBubble.current !== bubble) return;
    if (result.ok) onApply(result.patch);
    else setRefusal({ bubbleId: bubble.id, text: refusalText(result.reason) });
  };

  const tools: readonly { readonly tool: BalloonOutlineTool; readonly label: string; readonly title: string }[] = [
    {
      tool: "spline",
      label: bt("스플라인 곡선 윤곽", "Spline curve outline"),
      title: edited
        ? bt("찍어 둔 점을 모두 지나는 부드러운 곡선으로 이어요.", "Joins every point you placed with a smooth curve.")
        : bt("말풍선 크기에 맞춘 부드러운 곡선 윤곽으로 바꿔요.", "Turns the balloon into a smooth curve that fits its size."),
    },
    {
      tool: "jointed",
      label: bt("다관절 대사 꼬리", "Jointed speech tail"),
      title: replacesTail
        ? bt(
          "지금 꼬리 자리에 두 번 꺾인 꼬리를 이어 붙여요. 짧은 꼬리는 꺾임이 보이도록 길어져요.",
          "Adds a tail that bends twice where the tail is now. A short tail gets longer so the bends show.",
        )
        : bt("두 번 꺾인 꼬리를 새로 이어 붙여요.", "Adds a new tail that bends twice."),
    },
    {
      tool: "lightning",
      label: bt("전파·번개 꼬리", "Radio/lightning tail"),
      title: replacesTail
        ? bt(
          "지금 꼬리 자리에 지그재그 꼬리를 이어 붙여요. 짧은 꼬리는 꺾임이 보이도록 길어져요.",
          "Adds a zigzag tail where the tail is now. A short tail gets longer so the bends show.",
        )
        : bt("지그재그 꼬리를 새로 이어 붙여요.", "Adds a new zigzag tail."),
    },
  ];

  return (
    <details className="rounded-lg border border-line/60 bg-panel/50 p-1.5 [word-break:keep-all]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-2 py-1 text-xs font-semibold text-fg-2 transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none hover:bg-raised/70">
        <span>{bt("곡선 스플라인·다관절 꼬리", "Spline curves and jointed tails")}</span>
      </summary>
      <div className="mt-1.5 grid grid-cols-2 gap-1.5 px-1 pb-1">
        {tools.map(({ tool, label, title }) => (
          <button key={tool} type="button" disabled={disabled || busy} title={title} onClick={() => void run(tool)} className={BUTTON_CLASS}>
            {label}
          </button>
        ))}
        <button
          type="button"
          disabled={disabled || busy || edited || thought}
          title={thought
            ? bt("이미 생각 방울 꼬리가 있어요.", "This balloon already has thought dots.")
            : bt("동그라미 방울 꼬리가 있는 생각 말풍선으로 바꿔요.", "Changes this to a thought balloon with a dotted tail.")}
          onClick={() => { setRefusal(null); onApply(thoughtBalloonPatch(bubble)); }}
          className={BUTTON_CLASS}
        >
          {bt("생각 말풍선으로 바꾸기", "Change to thought balloon")}
        </button>
      </div>
      <p className="px-1 pb-1 text-xs leading-relaxed text-fg-3">
        {edited && !replacesTail
          ? bt(
            "다듬은 윤곽은 그대로 두고 꼬리를 하나 새로 이어 붙여요. 직접 그린 꼬리가 있으면 그대로 남아요. 생각 방울은 떨어져 있어서 직접 만든 윤곽에는 붙일 수 없어요. 실행 취소 한 번이면 돌아와요.",
            "Your edited outline stays as it is and one new tail is attached. If you drew a tail yourself, that stays too. Thought dots are separate, so they can't be added to a custom outline. One undo brings everything back.",
          )
          : edited
          ? bt(
            "다듬은 윤곽은 그대로 두고 꼬리만 새로 이어 붙여요. 생각 방울은 떨어져 있어서 직접 만든 윤곽에는 붙일 수 없어요. 실행 취소 한 번이면 돌아와요.",
            "Your edited outline stays as it is and only a new tail is attached. Thought dots are separate, so they can't be added to a custom outline. One undo brings everything back.",
          )
          : bt(
            "곡선 윤곽과 꺾인 꼬리는 직접 만든 윤곽이 돼요. 그러면 꼬리 방향·길이·자동 부착 칸이 사라지고, 꼬리는 «점 편집»으로 고쳐요. 실행 취소 한 번이면 돌아와요.",
            "The curve and bent tails become a custom outline. The tail direction, length, and auto-attach controls then disappear, and you edit the tail by moving points. One undo brings everything back.",
          )}
        {bubble.tailAnchorId || bubble.tailAnchorPoint
          ? ` ${bt(
            "직접 만든 윤곽의 꼬리는 붙여 둔 대상을 따라가지 않아요. «되돌리기»로 기본 모양이 되면 다시 따라가요.",
            "On a custom outline the tail stops following what it was attached to. It follows again when you revert to the standard shape.",
          )}`
          : null}
        {balloonOutlineDropsStyle(bubble)
          ? ` ${bt(
            "점선 테두리와 그라데이션, 이 종류만의 색은 직접 만든 윤곽에 나타나지 않아요.",
            "Dashed borders, gradients, and this type's own colors don't show on a custom outline.",
          )}`
          : null}
      </p>
      <p role="status" className="px-1 text-xs leading-relaxed text-warning empty:hidden">
        {refusal?.bubbleId === bubble.id ? refusal.text : null}
      </p>
    </details>
  );
}
