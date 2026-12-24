import { studioBubbleBody, studioBubblePartBox } from "./studio-bubble-body";
import { BUBBLE_TEXT_MEASURER } from "./studio-bubble-text-runtime";
import { layoutStudioBubbleWords, resolveStudioBubbleWords } from "./studio-bubble-words";

import type { StudioShapedBalloon } from "./studio-shaped-balloon";
import type { ReactElement } from "react";

/** 캔버스에 들어갈 말풍선을 그대로 그린 그림. 몸통은 캔버스가 읽는 도형에서, 대사는 캔버스의 줄 나누기에서 가져온다. */
export function StudioShapedBalloonPreview({ balloon, label, className }: {
  readonly balloon: StudioShapedBalloon;
  readonly label: string;
  readonly className?: string;
}): ReactElement | null {
  const [body] = studioBubbleBody({ id: "preview", ...balloon }, "classic");
  if (body?.shape !== "polygon") return null;
  const box = studioBubblePartBox(body);
  const margin = body.strokeWidth / 2 + 2;
  const words = resolveStudioBubbleWords(balloon, "classic", BUBBLE_TEXT_MEASURER);
  const { layout, lift } = layoutStudioBubbleWords(balloon.text, words, BUBBLE_TEXT_MEASURER);
  return (
    <svg viewBox={`${box.x - margin} ${box.y - margin} ${box.width + margin * 2} ${box.height + margin * 2}`} role="img" aria-label={label} className={className}>
      <polygon points={body.points.join(" ")} fill={body.fill} stroke={body.stroke} strokeWidth={body.strokeWidth} strokeLinejoin="round" />
      <g transform={`translate(${words.left} ${words.top + lift})`} fill={balloon.textFill} fontFamily={words.fontFamily} letterSpacing={words.letterSpacing}
        fontWeight={words.fontStyle.includes("bold") ? 700 : 400}>
        {layout.lines.flatMap(({ pieces }) => pieces).map((piece) => (
          <text key={piece.start} x={piece.x} y={piece.baseline} fontSize={piece.fontSize} xmlSpace="preserve">{piece.text}</text>
        ))}
      </g>
    </svg>
  );
}
