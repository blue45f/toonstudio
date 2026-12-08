import { memo, useId } from "react";

import { resolveOffice2dPoseKinematics } from "./office2d-avatar-presets";
import {
  OFFICE2D_AVATAR_EXPRESSIONS,
  resolveAvatarLookParts,
  type Office2dAvatarExpressionId,
  type Office2dAvatarLook,
  type Office2dAvatarPoseId,
  type Office2dFacingDir,
} from "./office2d-avatar-sprite-system";

export interface Office2dAvatarSvgProps {
  readonly look: Office2dAvatarLook;
  readonly pose: Office2dAvatarPoseId;
  readonly expression: Office2dAvatarExpressionId;
  readonly facing?: Office2dFacingDir;
  readonly sizePx?: number;
  readonly label?: string;
  readonly frameIndex?: number;
  readonly reducedMotion?: boolean;
  readonly className?: string;
}

const OUTLINE_INK = "oklch(0.24 0.02 252)";
const SHADOW_FILL = "oklch(0.20 0.02 252 / 0.22)";
const SURFACE_WHITE = "oklch(0.98 0.005 90)";
const SOFT_HIGHLIGHT = "oklch(0.99 0.01 88 / 0.36)";
const DEEP_SHADE = "oklch(0.18 0.02 250 / 0.16)";

/**
 * 확대해도 계단·깨짐이 없는 다층 벡터 2D 아바타 SVG 미리보기.
 * 10,080+ 조합과 14종 포즈(요가·체조·댄스·하이파이브)·12종 표정·4방향 착석을 표현한다.
 */
export const Office2dAvatarSvg = memo(function Office2dAvatarSvg({
  look,
  pose,
  expression,
  facing = "down",
  sizePx = 56,
  label,
  frameIndex = 0,
  reducedMotion = false,
  className,
}: Office2dAvatarSvgProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const faceGradId = `face-${uid}`;
  const torsoGradId = `torso-${uid}`;
  const hairGradId = `hair-${uid}`;
  const { skin, hair, outfit, accessory } = resolveAvatarLookParts(look);
  const exprMeta =
    OFFICE2D_AVATAR_EXPRESSIONS.find((item) => item.id === expression)
    ?? OFFICE2D_AVATAR_EXPRESSIONS[0]!;

  const kin = resolveOffice2dPoseKinematics(pose, frameIndex, reducedMotion);
  const showHeadphones = accessory.kind === "headphones" || pose === "focus-dnd-headphones";
  const bodyTransform = kin.inverted
    ? `translate(0 ${kin.bobOffsetY.toFixed(1)}) translate(0 -4) rotate(${(180 + kin.bodyTiltDeg).toFixed(1)})`
    : `translate(0 ${kin.bobOffsetY.toFixed(1)}) rotate(${kin.bodyTiltDeg.toFixed(1)})`;

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox="-26 -38 52 56"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-avatar-pose={pose}
      data-avatar-expression={expression}
      data-avatar-facing={facing}
      data-avatar-hair={hair.id}
      data-avatar-outfit={outfit.id}
      data-avatar-accessory={accessory.id}
      className={className}
    >
      <defs>
        <radialGradient id={faceGradId} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor={skin.fill} />
          <stop offset="75%" stopColor={skin.fill} />
          <stop offset="100%" stopColor={skin.shade} />
        </radialGradient>
        <linearGradient id={torsoGradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={outfit.primary} />
          <stop offset="100%" stopColor={outfit.secondary} />
        </linearGradient>
        <linearGradient id={hairGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={hair.highlight} />
          <stop offset="35%" stopColor={hair.color} />
          <stop offset="100%" stopColor={hair.color} />
        </linearGradient>
      </defs>
      {/* 접지 그림자 & 요가/체조 균형 오라 */}
      <ellipse cx="0" cy="14" rx={13 * kin.shadowScale} ry={4.2 * kin.shadowScale} fill={SHADOW_FILL} />
      {kin.showAuraRing ? (
        <ellipse cx="0" cy="13.5" rx="16.5" ry="5.5" fill="none" stroke={outfit.trim} strokeWidth="1.4" strokeDasharray="3 2" />
      ) : null}

      <g transform={bodyTransform}>
        {/* 다리 레이어 (보행 · 요가 나무/전사 · 체조 점프 · 물구나무 · 댄스) */}
        {kin.legKind === "yoga-tree" ? (
          <>
            <rect x="-2.4" y="5" width="4.8" height="8.8" rx="2.4" fill={outfit.secondary} stroke={OUTLINE_INK} strokeWidth="1.5" />
            <rect x="1.8" y="2.2" width="6.2" height="4.2" rx="2.1" fill={outfit.secondary} stroke={OUTLINE_INK} strokeWidth="1.5" />
          </>
        ) : kin.legKind === "yoga-warrior" ? (
          <>
            <rect x="-10.5" y="5.2" width="5.2" height="8.2" rx="2.4" transform="rotate(14 -8 7)" fill={outfit.secondary} stroke={OUTLINE_INK} strokeWidth="1.5" />
            <rect x="5.2" y="5.2" width="5.2" height="8.2" rx="2.4" transform="rotate(-14 8 7)" fill={outfit.secondary} stroke={OUTLINE_INK} strokeWidth="1.5" />
          </>
        ) : kin.legKind === "gym-jump" || kin.legKind === "handstand" ? (
          <>
            <rect x="-9.4" y="4.2" width="4.8" height="8.4" rx="2.3" transform="rotate(22 -7 6)" fill={outfit.secondary} stroke={OUTLINE_INK} strokeWidth="1.5" />
            <rect x="4.6" y="4.2" width="4.8" height="8.4" rx="2.3" transform="rotate(-22 7 6)" fill={outfit.secondary} stroke={OUTLINE_INK} strokeWidth="1.5" />
          </>
        ) : (
          <>
            <rect x="-6.5" y={5 + kin.strideSwing * 0.45} width="5" height="8.5" rx="2.4" fill={outfit.secondary} stroke={OUTLINE_INK} strokeWidth="1.5" />
            <rect x="1.5" y={5 - kin.strideSwing * 0.45} width="5" height="8.5" rx="2.4" fill={outfit.secondary} stroke={OUTLINE_INK} strokeWidth="1.5" />
          </>
        )}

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

        {/* 다층 입체 의상 몸통 + 칼라/어깨 음영 */}
        <path
          d="M -10 -4 C -10 -7.5 -6 -8.5 0 -8.5 C 6 -8.5 10 -7.5 10 -4 L 10.4 4.5 C 10.4 6.8 8.2 7.8 5.5 7.8 L -5.5 7.8 C -8.2 7.8 -10.4 6.8 -10.4 4.5 Z"
          fill={`url(#${torsoGradId})`}
          stroke={OUTLINE_INK}
          strokeWidth="1.45"
        />
        <path d="M -6.5 -7.2 Q 0 -3.5 6.5 -7.2" fill="none" stroke={SURFACE_WHITE} strokeWidth="1.35" strokeLinecap="round" opacity="0.8" />
        <rect x="-3.8" y="-4" width="7.6" height="8.5" rx="2.2" fill={outfit.trim} />
        <rect x="-2.2" y="-5.6" width="4.4" height="3.2" rx="1.2" fill={skin.shade} />

        {/* 포즈별 팔 · 소품 */}
        {kin.armKind === "up-cheer" || kin.armKind === "yoga-lotus" || kin.armKind === "handstand" ? (
          <>
            <rect x={kin.armKind === "yoga-lotus" ? -9 : -14} y="-18" width="4.4" height="11" rx="2.2" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x={kin.armKind === "yoga-lotus" ? 4.6 : 9.6} y="-18" width="4.4" height="11" rx="2.2" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
          </>
        ) : kin.armKind === "warrior-spread" ? (
          <>
            <rect x="-18.5" y="-6" width="9.2" height="4.4" rx="2.2" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x="9.3" y="-6" width="9.2" height="4.4" rx="2.2" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
          </>
        ) : kin.armKind === "dance-wave" || kin.armKind === "high-five" ? (
          <>
            <rect x="-13" y="-4" width="4.4" height="8.5" rx="2.1" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x="9.4" y="-18" width="4.4" height="11.5" rx="2.2" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            {kin.armKind === "high-five" ? (
              <path d="M 11 -22 L 11 -26 M 15 -20 L 18 -23 M 7 -20 L 4 -23" stroke={outfit.trim} strokeWidth="1.4" strokeLinecap="round" />
            ) : null}
          </>
        ) : kin.armKind === "tablet" ? (
          <>
            <rect x="-13" y="-4" width="4.4" height="8.5" rx="2.1" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x="8.6" y="-6" width="4.4" height="8.5" rx="2.1" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <line x1="11" y1="-2" x2="17" y2="-9" stroke={outfit.trim} strokeWidth="2.1" strokeLinecap="round" />
          </>
        ) : kin.armKind === "coffee" ? (
          <>
            <rect x="-13" y="-4" width="4.4" height="8.5" rx="2.1" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x="6.5" y="-7" width="5" height="7" rx="2" fill={skin.fill} stroke={OUTLINE_INK} strokeWidth="1.4" />
            <rect x="6" y="-10" width="6" height="6" rx="1.2" fill={SURFACE_WHITE} stroke={OUTLINE_INK} strokeWidth="1.2" />
          </>
        ) : (
          <>
            <rect
              x="-13"
              y={-5 - kin.strideSwing * 0.25}
              width="4.4"
              height="9"
              rx="2.1"
              transform={kin.leftArmSwingDeg !== 0 ? `rotate(${kin.leftArmSwingDeg.toFixed(1)} -10.8 -4)` : undefined}
              fill={skin.fill}
              stroke={OUTLINE_INK}
              strokeWidth="1.4"
            />
            <rect
              x="8.6"
              y={-5 + kin.strideSwing * 0.25}
              width="4.4"
              height="9"
              rx="2.1"
              transform={kin.rightArmSwingDeg !== 0 ? `rotate(${kin.rightArmSwingDeg.toFixed(1)} 10.8 -4)` : undefined}
              fill={skin.fill}
              stroke={OUTLINE_INK}
              strokeWidth="1.4"
            />
          </>
        )}

        {/* 입체 그라데이션 얼굴 (up 방향일 때는 뒷모습 헤어 커버) */}
        <circle cx="0" cy="-16" r="10.6" fill={facing === "up" ? `url(#${hairGradId})` : `url(#${faceGradId})`} stroke={OUTLINE_INK} strokeWidth="1.5" />
        {facing !== "up" ? (
          <>
            <path d="M -8 -12 A 9.6 9.6 0 0 0 8 -12" fill="none" stroke={DEEP_SHADE} strokeWidth="1.6" strokeLinecap="round" />
            <ellipse cx="-5.5" cy="-13.4" rx="2.3" ry="1.35" fill={skin.cheek} opacity="0.85" />
            <ellipse cx="5.5" cy="-13.4" rx="2.3" ry="1.35" fill={skin.cheek} opacity="0.85" />

            {/* 눈 표정 (12종) */}
            {expression === "sleepy" || expression === "meditate-calm" ? (
              <>
                <path d="M -5.8 -16.6 Q -4.1 -15.2 -2.4 -16.6" fill="none" stroke={OUTLINE_INK} strokeWidth="1.5" strokeLinecap="round" />
                <path d="M 2.4 -16.6 Q 4.1 -15.2 5.8 -16.6" fill="none" stroke={OUTLINE_INK} strokeWidth="1.5" strokeLinecap="round" />
              </>
            ) : expression === "wink-playful" ? (
              <>
                <circle cx="-3.9" cy="-16.4" r="1.5" fill={OUTLINE_INK} />
                <path d="M 2.2 -16.2 Q 4 -17.4 5.8 -16.2" fill="none" stroke={OUTLINE_INK} strokeWidth="1.5" strokeLinecap="round" />
              </>
            ) : expression === "sparkle-joy" ? (
              <>
                <circle cx="-3.9" cy="-16.4" r="2.0" fill={OUTLINE_INK} />
                <circle cx="3.9" cy="-16.4" r="2.0" fill={OUTLINE_INK} />
                <circle cx="-4.4" cy="-17.0" r="0.7" fill={SURFACE_WHITE} />
                <circle cx="3.4" cy="-17.0" r="0.7" fill={SURFACE_WHITE} />
              </>
            ) : (
              <>
                <circle cx="-3.9" cy="-16.4" r={expression === "deadline-panic" || expression === "amazed" || expression === "cheer-fire" ? 2.0 : 1.45} fill={OUTLINE_INK} />
                <circle cx="3.9" cy="-16.4" r={expression === "deadline-panic" || expression === "amazed" || expression === "cheer-fire" ? 2.0 : 1.45} fill={OUTLINE_INK} />
              </>
            )}

            {/* 입 표정 */}
            {expression === "smile" || expression === "thanks" || expression === "sparkle-joy" || expression === "wink-playful" || expression === "meditate-calm" ? (
              <path d="M -2.6 -12.6 Q 0 -10.2 2.6 -12.6" fill="none" stroke={OUTLINE_INK} strokeWidth="1.4" strokeLinecap="round" />
            ) : expression === "deep-focus" ? (
              <line x1="-2.5" y1="-12.2" x2="2.5" y2="-12.2" stroke={OUTLINE_INK} strokeWidth="1.4" strokeLinecap="round" />
            ) : (
              <ellipse cx="0" cy="-12.0" rx="2.1" ry="1.6" fill="none" stroke={OUTLINE_INK} strokeWidth="1.35" />
            )}
          </>
        ) : null}

        {/* 앞머리 (정면/측면) */}
        {facing !== "up" ? (
          <>
            <path d="M -10.5 -18.2 A 10.6 10.6 0 0 1 10.5 -18.2 Q 5 -20.5 0 -17.8 Q -5 -20.6 -10.5 -18.2 Z" fill={`url(#${hairGradId})`} />
            <ellipse cx="-2.8" cy="-22.8" rx="4.2" ry="1.6" fill={SOFT_HIGHLIGHT} />
          </>
        ) : null}

        {/* 액세서리 레이어 */}
        {showHeadphones ? (
          <>
            <path d="M -11.5 -17 A 11.8 11.8 0 0 1 11.5 -17" fill="none" stroke={accessory.kind === "headphones" ? accessory.accent : outfit.trim} strokeWidth="2.3" />
            <rect x="-13.2" y="-19.5" width="3.6" height="7" rx="1.6" fill={OUTLINE_INK} />
            <rect x="9.6" y="-19.5" width="3.6" height="7" rx="1.6" fill={OUTLINE_INK} />
          </>
        ) : null}
        {accessory.kind === "glasses" && facing !== "up" ? (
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
