import { memo } from "react";

import {
  OFFICE2D_AVATAR_EXPRESSIONS,
  resolveAvatarLookParts,
  type Office2dAvatarExpressionId,
  type Office2dAvatarLook,
  type Office2dAvatarPoseId,
} from "./office2d-avatar-sprite-system";

export interface Office2dAvatarSvgProps {
  readonly look: Office2dAvatarLook;
  readonly pose: Office2dAvatarPoseId;
  readonly expression: Office2dAvatarExpressionId;
  readonly sizePx?: number;
  readonly label?: string;
  readonly frameIndex?: number;
  readonly reducedMotion?: boolean;
  readonly className?: string;
}

const OUTLINE_INK = "oklch(0.24 0.02 252)";
const SHADOW_FILL = "oklch(0.20 0.02 252 / 0.22)";
const SURFACE_WHITE = "oklch(0.98 0.005 90)";

/**
 * 확대해도 계단·깨짐이 없는 다층 벡터 2D 아바타 SVG 미리보기.
 * 10,080+ 조합(피부 6 × 헤어 14 × 의상 12 × 액세서리 10)과 8포즈·8표정을 그대로 표현한다.
 */
export const Office2dAvatarSvg = memo(function Office2dAvatarSvg({
  look,
  pose,
  expression,
  sizePx = 56,
  label,
  frameIndex = 0,
  reducedMotion = false,
  className,
}: Office2dAvatarSvgProps) {
  const { skin, hair, outfit, accessory } = resolveAvatarLookParts(look);
  const exprMeta =
    OFFICE2D_AVATAR_EXPRESSIONS.find((item) => item.id === expression)
    ?? OFFICE2D_AVATAR_EXPRESSIONS[0]!;

  const bobOffset = reducedMotion
    ? 0
    : pose === "walk-4dir"
      ? Math.round(Math.sin((frameIndex / 8) * Math.PI * 2) * 2)
      : pose === "cheer-finish"
        ? -2
        : pose === "deadline-slump"
          ? 2
          : 0;
  const legSwing = reducedMotion || pose !== "walk-4dir"
    ? 0
    : Math.round(Math.sin((frameIndex / 8) * Math.PI * 2) * 2);
  const showHeadphones = accessory.kind === "headphones" || pose === "focus-dnd-headphones";

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox="-24 -36 48 54"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-avatar-pose={pose}
      data-avatar-expression={expression}
      data-avatar-hair={hair.id}
      data-avatar-outfit={outfit.id}
      data-avatar-accessory={accessory.id}
      className={className}
    >
      {/* 접지 그림자 */}
      <ellipse cx="0" cy="14" rx="13" ry="4.2" fill={SHADOW_FILL} />

      <g transform={`translate(0 ${bobOffset})`}>
        {/* 다리 (8프레임 보행 교대) */}
        <rect
          x="-6.5"
          y={5 + legSwing}
          width="5"
          height="8.5"
          rx="2.4"
          fill={outfit.secondary}
          stroke={OUTLINE_INK}
          strokeWidth="1.5"
        />
        <rect
          x="1.5"
          y={5 - legSwing}
          width="5"
          height="8.5"
          rx="2.4"
          fill={outfit.secondary}
          stroke={OUTLINE_INK}
          strokeWidth="1.5"
        />

        {/* 뒷머리 레이어 */}
        {hair.silhouette === "long" || hair.silhouette === "wave" || hair.silhouette === "layered" ? (
          <rect x="-12" y="-20" width="24" height="23" rx="10" fill={hair.color} />
        ) : null}
        {hair.silhouette === "ponytail" ? (
          <ellipse cx="11" cy="-14" rx="5" ry="9" transform="rotate(14 11 -14)" fill={hair.color} />
        ) : null}
        {hair.silhouette === "twintails" ? (
          <>
            <ellipse cx="-13" cy="-12" rx="4.4" ry="8.5" transform="rotate(-12 -13 -12)" fill={hair.color} />
            <ellipse cx="13" cy="-12" rx="4.4" ry="8.5" transform="rotate(12 13 -12)" fill={hair.color} />
          </>
        ) : null}
        {hair.silhouette === "bun" ? <circle cx="0" cy="-27" r="5.4" fill={hair.color} /> : null}
        {hair.silhouette === "curly" ? (
          <>
            <circle cx="-10" cy="-17" r="5.5" fill={hair.color} />
            <circle cx="10" cy="-17" r="5.5" fill={hair.color} />
            <circle cx="0" cy="-24" r="6.5" fill={hair.color} />
          </>
        ) : null}

        {/* 의상 몸통 */}
        <rect
          x="-10"
          y="-7"
          width="20"
          height="14.5"
          rx="5.5"
          fill={outfit.primary}
          stroke={OUTLINE_INK}
          strokeWidth="1.5"
        />
        <rect x="-4" y="-5" width="8" height="9" rx="1.8" fill={outfit.trim} />

        {/* 포즈별 팔 · 소품 */}
        {pose === "cheer-finish" || pose === "stretch-break" ? (
          <>
            <rect x="-14" y="-17" width="4.4" height="10.5" rx="2.2" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x="9.6" y="-17" width="4.4" height="10.5" rx="2.2" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
          </>
        ) : pose === "draw-at-tablet" ? (
          <>
            <rect x="-13" y="-4" width="4.4" height="8.5" rx="2.1" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x="8.6" y="-6" width="4.4" height="8.5" rx="2.1" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <line x1="11" y1="-2" x2="17" y2="-9" stroke={outfit.trim} strokeWidth="2.1" strokeLinecap="round" />
          </>
        ) : pose === "sip-coffee" ? (
          <>
            <rect x="-13" y="-4" width="4.4" height="8.5" rx="2.1" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x="6.5" y="-7" width="5" height="7" rx="2" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x="6" y="-10" width="6" height="6" rx="1.2" fill={SURFACE_WHITE} stroke={OUTLINE_INK} strokeWidth="1.2" />
          </>
        ) : (
          <>
            <rect x="-13" y={-5 - legSwing} width="4.4" height="9" rx="2.1" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x="8.6" y={-5 + legSwing} width="4.4" height="9" rx="2.1" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
          </>
        )}

        {/* 얼굴 */}
        <circle cx="0" cy="-16" r="10.5" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.5" />
        <ellipse cx="-5.5" cy="-13.4" rx="2.2" ry="1.3" fill={skin.cheek} />
        <ellipse cx="5.5" cy="-13.4" rx="2.2" ry="1.3" fill={skin.cheek} />

        {/* 눈 표정 */}
        {expression === "sleepy" ? (
          <>
            <line x1="-5.6" y1="-16.4" x2="-2.4" y2="-16.4" stroke={OUTLINE_INK} strokeWidth="1.5" strokeLinecap="round" />
            <line x1="2.4" y1="-16.4" x2="5.6" y2="-16.4" stroke={OUTLINE_INK} strokeWidth="1.5" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="-3.9" cy="-16.4" r={expression === "deadline-panic" || expression === "amazed" ? 2.0 : 1.45} fill={OUTLINE_INK} />
            <circle cx="3.9" cy="-16.4" r={expression === "deadline-panic" || expression === "amazed" ? 2.0 : 1.45} fill={OUTLINE_INK} />
          </>
        )}

        {/* 입 표정 */}
        {expression === "smile" || expression === "thanks" ? (
          <path d="M -2.6 -12.6 Q 0 -10.2 2.6 -12.6" fill="none" stroke={OUTLINE_INK} strokeWidth="1.4" strokeLinecap="round" />
        ) : expression === "deep-focus" ? (
          <line x1="-2.5" y1="-12.2" x2="2.5" y2="-12.2" stroke={OUTLINE_INK} strokeWidth="1.4" strokeLinecap="round" />
        ) : (
          <ellipse cx="0" cy="-12.0" rx="2.1" ry="1.6" fill="none" stroke={OUTLINE_INK} strokeWidth="1.35" />
        )}

        {/* 앞머리 */}
        <path d="M -10.5 -18.2 A 10.6 10.6 0 0 1 10.5 -18.2 Z" fill={hair.color} />
        <ellipse cx="-3" cy="-22.6" rx="3.8" ry="1.5" fill={hair.highlight} />

        {/* 액세서리 레이어 */}
        {showHeadphones ? (
          <>
            <path d="M -11.5 -17 A 11.8 11.8 0 0 1 11.5 -17" fill="none" stroke={accessory.kind === "headphones" ? accessory.accent : outfit.trim} strokeWidth="2.3" />
            <rect x="-13.2" y="-19.5" width="3.6" height="7" rx="1.6" fill={OUTLINE_INK} />
            <rect x="9.6" y="-19.5" width="3.6" height="7" rx="1.6" fill={OUTLINE_INK} />
          </>
        ) : null}
        {accessory.kind === "glasses" ? (
          <>
            <circle cx="-4" cy="-16.4" r="3.1" fill={accessory.accent} stroke={accessory.color} strokeWidth="1.3" />
            <circle cx="4" cy="-16.4" r="3.1" fill={accessory.accent} stroke={accessory.color} strokeWidth="1.3" />
            <line x1="-0.9" y1="-16.4" x2="0.9" y2="-16.4" stroke={accessory.color} strokeWidth="1.2" />
          </>
        ) : null}
        {accessory.kind === "beret" ? (
          <ellipse cx="1" cy="-25.8" rx="9.5" ry="4.1" transform="rotate(-10 1 -25.8)" fill={accessory.color} stroke={OUTLINE_INK} strokeWidth="1.2" />
        ) : null}
        {accessory.kind === "scarf" ? (
          <rect x="-8.5" y="-8.4" width="17" height="4.4" rx="2" fill={accessory.color} stroke={OUTLINE_INK} strokeWidth="1.1" />
        ) : null}
        {accessory.kind === "cat-ears" ? (
          <>
            <polygon points="-8,-23 -5,-31 -1,-24" fill={accessory.color} stroke={OUTLINE_INK} strokeWidth="1.1" />
            <polygon points="8,-23 5,-31 1,-24" fill={accessory.color} stroke={OUTLINE_INK} strokeWidth="1.1" />
          </>
        ) : null}
        {accessory.kind === "badge" ? (
          <rect x="2" y="-4" width="5.2" height="6.2" rx="1" fill={accessory.color} stroke={accessory.accent} strokeWidth="1.2" />
        ) : null}
        {accessory.kind === "stylus" ? (
          <line x1="9" y1="-21" x2="15.5" y2="-26.5" stroke={accessory.accent} strokeWidth="2.1" strokeLinecap="round" />
        ) : null}
        {accessory.kind === "coffee-cup" ? (
          <rect x="-15.5" y="-3" width="4.8" height="6.8" rx="1.2" fill={accessory.color} stroke={accessory.accent} strokeWidth="1.2" />
        ) : null}
        {accessory.kind === "tablet-glove" ? (
          <rect x="8.4" y="0" width="4.8" height="4.2" rx="1.2" fill={accessory.color} stroke={accessory.accent} strokeWidth="1.1" />
        ) : null}

        {/* 실시간 표정 배지 */}
        {exprMeta.emblemText ? (
          <g transform="translate(12 -28)">
            <rect x="-8" y="-6" width="16" height="11" rx="5" fill={exprMeta.badgeTone} />
            <text x="0" y="2.2" textAnchor="middle" fill={SURFACE_WHITE} fontSize="6.2" fontWeight="700">
              {exprMeta.emblemText.slice(0, 2)}
            </text>
          </g>
        ) : null}
      </g>
    </svg>
  );
});
