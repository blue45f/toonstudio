/**
 * 웹툰 포즈 프리셋의 선 그림. 웹툰 그리드·통합 포즈 라이브러리·레퍼런스 오버레이가 함께 쓴다.
 * 몸 뒤로 간 팔다리는 흐리게, 몸 앞을 지나는 팔다리는 둘레를 비워 몸통과 붙어 보이지 않게 그린다.
 * 머리 안에는 몸을 그리지 않는다.
 */

import { useId, type ReactElement } from "react";

import {
  drawStudioWebtoonPoseFigure,
  STUDIO_WEBTOON_POSE_FIGURE_HEAD_RADIUS,
  STUDIO_WEBTOON_POSE_FIGURE_HEIGHT,
  STUDIO_WEBTOON_POSE_FIGURE_WIDTH,
  type StudioWebtoonPoseFigureBone,
  type StudioWebtoonPoseFigureLimb,
} from "./studio-webtoon-pose-figure";

import type { CharacterFullBodyPosePreset } from "./studio-3d-advanced-poses-library";

const STROKE_WIDTH = { arm: 3, leg: 3.4 } as const;
/** 몸 앞을 지나는 팔다리 둘레에 비워 두는 폭. */
const GAP = 1.2;

const CANVAS = {
  x: 0,
  y: 0,
  width: STUDIO_WEBTOON_POSE_FIGURE_WIDTH,
  height: STUDIO_WEBTOON_POSE_FIGURE_HEIGHT,
} as const;

const coordinate = (value: number) => value.toFixed(1);

function Bone({ bone, width }: { readonly bone: StudioWebtoonPoseFigureBone; readonly width: number }): ReactElement {
  return (
    <line
      x1={coordinate(bone.from.x)}
      y1={coordinate(bone.from.y)}
      x2={coordinate(bone.to.x)}
      y2={coordinate(bone.to.y)}
      strokeWidth={width}
    />
  );
}

function limbBones(limb: StudioWebtoonPoseFigureLimb, behind: boolean): StudioWebtoonPoseFigureBone[] {
  return limb.behind === behind ? [limb.upper, limb.lower] : [];
}

/** 어깨와 골반에 붙은 자리는 비우지 않는다. */
function gapBones(limb: StudioWebtoonPoseFigureLimb): StudioWebtoonPoseFigureBone[] {
  if (limb.behind) return [];
  const { from, to } = limb.upper;
  const start = { x: from.x + (to.x - from.x) * 0.45, y: from.y + (to.y - from.y) * 0.45 };
  return [{ from: start, to }, limb.lower];
}

export function StudioWebtoonPoseSilhouette({
  preset,
  label,
  className = "h-16 w-full text-fg-3",
}: {
  readonly preset: CharacterFullBodyPosePreset;
  /** 화면 읽기에 쓸 이름. 옆에 이름이 따로 있는 장식 그림이면 비운다. */
  readonly label?: string;
  readonly className?: string;
}): ReactElement {
  const gapId = useId();
  const outsideHeadId = useId();
  const figure = drawStudioWebtoonPoseFigure(preset);
  const head = {
    cx: coordinate(figure.head.x),
    cy: coordinate(figure.head.y),
    r: STUDIO_WEBTOON_POSE_FIGURE_HEAD_RADIUS,
  };
  const outsideHead = `M0 0H${CANVAS.width}V${CANVAS.height}H0Z`
    + `M${coordinate(figure.head.x - head.r)} ${head.cy}a${head.r} ${head.r} 0 1 0 ${head.r * 2} 0`
    + `a${head.r} ${head.r} 0 1 0 ${-head.r * 2} 0Z`;
  const drawBones = (pick: (limb: StudioWebtoonPoseFigureLimb) => StudioWebtoonPoseFigureBone[], extraWidth = 0) =>
    figure.limbs.flatMap((limb, limbIndex) =>
      pick(limb).map((bone, index) => (
        <Bone key={`${limbIndex}-${index}`} bone={bone} width={STROKE_WIDTH[limb.kind] + extraWidth} />
      )));

  return (
    <svg
      viewBox={`0 0 ${CANVAS.width} ${CANVAS.height}`}
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <mask id={gapId} maskUnits="userSpaceOnUse" {...CANVAS}>
        <rect {...CANVAS} fill="var(--color-on-scrim)" />
        <g stroke="var(--color-scrim)" strokeLinecap="round">{drawBones(gapBones, GAP * 2)}</g>
      </mask>
      <clipPath id={outsideHeadId}>
        <path clipRule="evenodd" d={outsideHead} />
      </clipPath>
      <g stroke="currentColor" strokeLinecap="round" fill="none">
        <g mask={`url(#${gapId})`}>
          <g clipPath={`url(#${outsideHeadId})`}>
            <g opacity={0.35}>{drawBones((limb) => limbBones(limb, true))}</g>
            {drawBones((limb) => [limb.girdle])}
            <Bone bone={figure.torso} width={4} />
          </g>
          <circle {...head} strokeWidth={2.4} />
        </g>
        {drawBones((limb) => limbBones(limb, false))}
      </g>
    </svg>
  );
}
