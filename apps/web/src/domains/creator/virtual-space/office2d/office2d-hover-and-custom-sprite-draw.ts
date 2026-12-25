import {
  planOffice2dCustomSpriteDraw,
  resolveSpriteDirectionFromVelocity,
  type StudioSpriteSheetConfig,
} from "../studio-virtual-space-sprite-sheet";
import { office2dActorFrame, type Office2dActor, type Office2dActorGaitKinematics } from "./office2d-actors";
import { OFFICE2D_FOOT_RATIO } from "./office2d-actor-geometry";
import { office2dAtlasDrawFrame } from "./office2d-atlas-frames";
import type { Office2dCamera } from "./office2d-camera";
import { office2dRoundRect, type Office2dCanvas2D } from "./office2d-procedural-art";
import type { Office2dHoverTarget } from "./office2d-seat-selection";
import type { Office2dDrawable, Office2dPropVisual } from "./office2d-renderer";
import { OFFICE2D_SPRITE_SPECS } from "./office2d-sprite-catalog";

/**
 * 전력 질주 잔상(Afterimage Ghost Trail) 렌더링 — 기본 아틀라스와 커스텀 시트를 모두 지원한다.
 */
export function paintOffice2dActorAfterimages(params: {
  readonly ctx: Office2dCanvas2D;
  readonly actor: Office2dActor;
  readonly opacity: number;
  readonly ghostTone: string;
  readonly height: number;
  readonly width: number;
  readonly drawHeight: number;
  readonly customSpriteSheet: StudioSpriteSheetConfig | null;
  readonly customSpriteImage: Office2dDrawable | null;
  readonly walkImage: Office2dDrawable | null;
  readonly generatedWalkImage: boolean;
}): void {
  const {
    ctx,
    actor,
    opacity,
    ghostTone,
    height,
    width,
    drawHeight,
    customSpriteSheet,
    customSpriteImage,
    walkImage,
    generatedWalkImage,
  } = params;
  if (!actor.afterimages || actor.afterimages.length === 0) return;
  for (let idx = actor.afterimages.length - 1; idx >= 0; idx -= 1) {
    const ghost = actor.afterimages[idx];
    if (!ghost || ghost.alpha <= 0.02) continue;
    const ghostScale = Math.max(0.84, 0.96 - idx * 0.04);
    ctx.save();
    ctx.globalAlpha = opacity * ghost.alpha * 0.72;
    ctx.fillStyle = ghostTone;
    ctx.beginPath();
    ctx.ellipse(ghost.x, ghost.y + 1, 12 * ghostScale, 4.5 * ghostScale, 0, 0, Math.PI * 2);
    ctx.fill();
    if (customSpriteSheet && customSpriteImage) {
      const prevSmooth = ctx.imageSmoothingEnabled;
      const ghostPlan = planOffice2dCustomSpriteDraw(customSpriteSheet, {
        direction: ghost.facing,
        facing: ghost.facing,
        moving: true,
        seated: false,
        stridePx: ghost.stride,
        baseActorHeight: height,
        scaleMultiplier: ghostScale,
      });
      ctx.translate(ghost.x, ghost.y + 3);
      ctx.imageSmoothingEnabled = customSpriteSheet.frameWidth >= 96;
      ctx.drawImage(
        customSpriteImage,
        ghostPlan.sourceX,
        ghostPlan.sourceY,
        ghostPlan.sourceWidth,
        ghostPlan.sourceHeight,
        ghostPlan.destX,
        ghostPlan.destY,
        ghostPlan.destWidth,
        ghostPlan.destHeight,
      );
      ctx.imageSmoothingEnabled = prevSmooth;
    } else if (walkImage) {
      const ghostFrame = office2dActorFrame({ facing: ghost.facing, moving: true, stride: ghost.stride, seat: null });
      const ghostDraw = office2dAtlasDrawFrame(
        actor.character,
        "walk",
        ghostFrame.row,
        ghostFrame.col,
        walkImage,
        1,
        generatedWalkImage,
      );
      const gs = ghostDraw.source;
      const gt = ghostDraw.destination;
      const gw = width * ghostScale;
      const gh = drawHeight * ghostScale;
      ctx.translate(ghost.x, ghost.y + 3);
      ctx.drawImage(
        walkImage,
        gs.x,
        gs.y,
        gs.width,
        gs.height,
        -gw / 2 + (gt.x / 128) * gw,
        -gh * OFFICE2D_FOOT_RATIO + (gt.y / 192) * gh,
        (gt.width / 128) * gw,
        (gt.height / 192) * gh,
      );
    }
    ctx.restore();
  }
  ctx.globalAlpha = opacity;
}

/**
 * 로컬 아바타 커스텀 스프라이트 시트(4/8방향 속도 기반 보행·착석 크롭) 렌더링.
 */
export function paintOffice2dCustomSpriteActor(params: {
  readonly ctx: Office2dCanvas2D;
  readonly actor: Office2dActor;
  readonly customSpriteSheet: StudioSpriteSheetConfig;
  readonly customSpriteImage: Office2dDrawable;
  readonly seated: boolean;
  readonly lying: boolean;
  readonly activeFacing: Office2dActor["facing"];
  readonly effectiveFacing: Office2dActor["facing"];
  readonly footX: number;
  readonly anchorY: number;
  readonly tilt: number;
  readonly height: number;
  readonly gait: Office2dActorGaitKinematics;
}): void {
  const {
    ctx,
    actor,
    customSpriteSheet,
    customSpriteImage,
    seated,
    lying,
    activeFacing,
    effectiveFacing,
    footX,
    anchorY,
    tilt,
    height,
    gait,
  } = params;
  const customDirection = seated
    ? activeFacing
    : resolveSpriteDirectionFromVelocity(actor.vx, actor.vy, effectiveFacing);
  const customPlan = planOffice2dCustomSpriteDraw(customSpriteSheet, {
    direction: customDirection,
    facing: activeFacing,
    moving: actor.moving || actor.gaitBlend > 0.08,
    seated,
    stridePx: actor.stride,
    baseActorHeight: height,
  });
  const prevSmooth = ctx.imageSmoothingEnabled;
  ctx.save();
  try {
    ctx.translate(footX, anchorY);
    ctx.rotate(tilt);
    if (!lying) ctx.scale(gait.turnPivotScaleX, gait.idleBreathScale);
    ctx.imageSmoothingEnabled = customSpriteSheet.frameWidth >= 96;
    ctx.drawImage(
      customSpriteImage,
      customPlan.sourceX,
      customPlan.sourceY,
      customPlan.sourceWidth,
      customPlan.sourceHeight,
      customPlan.destX,
      customPlan.destY,
      customPlan.destWidth,
      customPlan.destHeight,
    );
  } finally {
    ctx.restore();
    ctx.imageSmoothingEnabled = prevSmooth;
  }
}

/**
 * 고유 위상 기반 자연스러운 눈 깜빡임(Micro Eye Blink) 오버레이.
 */
export function paintOffice2dActorEyeBlink(params: {
  readonly ctx: Office2dCanvas2D;
  readonly blink: number;
  readonly activeFacing: Office2dActor["facing"];
  readonly footX: number;
  readonly anchorY: number;
  readonly tilt: number;
  readonly drawHeight: number;
  readonly accessoryOffsetY: number;
}): void {
  const { ctx, blink, activeFacing, footX, anchorY, tilt, drawHeight, accessoryOffsetY } = params;
  if (blink <= 0.35 || activeFacing === "up") return;
  ctx.save();
  ctx.translate(footX, anchorY);
  ctx.rotate(tilt);
  ctx.strokeStyle = "rgba(42, 30, 24, 0.78)";
  ctx.lineWidth = Math.max(1.3, 1.8 * blink);
  const eyeY = -drawHeight * 0.66 + accessoryOffsetY * 0.5;
  if (activeFacing === "down") {
    ctx.beginPath();
    ctx.moveTo(-6.5, eyeY);
    ctx.lineTo(-2.5, eyeY + 0.5);
    ctx.moveTo(2.5, eyeY + 0.5);
    ctx.lineTo(6.5, eyeY);
    ctx.stroke();
  } else {
    const dir = activeFacing === "left" ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(dir * 2.5, eyeY);
    ctx.lineTo(dir * 6.8, eyeY + 0.4);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 월드 좌표계 상호작용 대상 포인터 호버 헤일로 링.
 */
export function paintOffice2dHoverHalo(
  ctx: Office2dCanvas2D,
  hovered: Office2dHoverTarget,
  time: number,
  reducedMotion: boolean,
): void {
  const pulse = reducedMotion ? 0.78 : 0.62 + Math.sin(time * 4.5) * 0.2;
  const ringTone =
    hovered.kind === "interaction" || hovered.kind === "toggle-object"
      ? `rgba(245, 158, 11, ${pulse})`
      : hovered.kind === "seat" || hovered.kind === "prop"
        ? `rgba(56, 189, 248, ${pulse})`
        : `rgba(20, 184, 166, ${pulse})`;
  ctx.save();
  ctx.fillStyle = hovered.kind === "interaction" ? "rgba(245, 158, 11, 0.1)" : "rgba(20, 184, 166, 0.1)";
  ctx.beginPath();
  ctx.ellipse(hovered.x, hovered.y, hovered.radiusX, hovered.radiusY, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ringTone;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

/**
 * 화면 좌표계로 클램프되는 포인터 호버 액션 힌트 알약 배지.
 */
export function paintOffice2dHoverHintPill(
  ctx: Office2dCanvas2D,
  camera: Office2dCamera,
  language: "ko" | "en",
  hovered: Office2dHoverTarget,
): void {
  const viewport = camera.getViewport();
  const anchor = camera.worldToScreen({ x: hovered.x, y: hovered.y - hovered.liftY });
  const title = language === "en" ? hovered.labelEn : hovered.labelKo;
  const action = language === "en" ? hovered.actionEn : hovered.actionKo;
  const text = `${title} · ${action}`;
  ctx.save();
  ctx.font = "600 11.5px Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif";
  const textWidth = ctx.measureText(text).width;
  const pillWidth = Math.min(Math.max(96, textWidth + 24), Math.max(120, viewport.width - 24));
  const pillHeight = 25;
  const clampedX = Math.max(12 + pillWidth / 2, Math.min(viewport.width - 12 - pillWidth / 2, anchor.x));
  const clampedY = Math.max(18 + pillHeight / 2, Math.min(viewport.height - 20 - pillHeight / 2, anchor.y));
  office2dRoundRect(ctx, clampedX - pillWidth / 2, clampedY - pillHeight / 2, pillWidth, pillHeight, 12.5);
  ctx.fillStyle = "rgba(20, 24, 31, 0.9)";
  ctx.fill();
  ctx.strokeStyle =
    hovered.kind === "interaction" || hovered.kind === "toggle-object"
      ? "rgba(245, 158, 11, 0.72)"
      : "rgba(45, 212, 191, 0.68)";
  ctx.lineWidth = 1.25;
  ctx.stroke();
  ctx.fillStyle = "#f8fafc";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, clampedX, clampedY + 0.5);
  ctx.restore();
}

type Office2dPropWithOptionalHeight = Office2dPropVisual & { readonly height?: number };

/**
 * 근접 물리 소품 바닥 점선 가이드 링(호버 헤일로가 이미 떠 있으면 중복 표시하지 않는다).
 */
export function paintOffice2dNearbyPropRing(
  ctx: Office2dCanvas2D,
  props: readonly Office2dPropWithOptionalHeight[],
  nearbyPropId: string | null | undefined,
  hoveredTargetId: string | null | undefined,
  time: number,
  reducedMotion: boolean,
): void {
  if (!nearbyPropId || hoveredTargetId === nearbyPropId) return;
  const prop = props.find((item) => item.id === nearbyPropId);
  if (!prop) return;
  const pulse = reducedMotion ? 0.72 : 0.62 + Math.sin(time * 4.5) * 0.18;
  const radiusX = Math.max(prop.width * 0.48, prop.radius + 7);
  const radiusY = Math.max(7, prop.radius * 0.48);
  ctx.save();
  ctx.strokeStyle = `rgba(245, 194, 107, ${pulse})`;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.ellipse(prop.x, prop.y + prop.radius * 0.45, radiusX, radiusY, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/**
 * 근접 물리 소품 상단 Space 키캡 힌트(작업대 [E] 우선, 호버 배지·텔레포트 가림막 활성 시 생략).
 */
export function paintOffice2dNearbyPropKeycap(
  ctx: Office2dCanvas2D,
  camera: Office2dCamera,
  props: readonly Office2dPropWithOptionalHeight[],
  nearbyPropId: string | null | undefined,
  nearbyInteractionId: string | null | undefined,
  hoveredTargetId: string | null | undefined,
  viewVeil: number | undefined,
  drawKeycap: (ctx: Office2dCanvas2D, x: number, y: number, key: string) => void,
): void {
  if (!nearbyPropId || nearbyInteractionId || hoveredTargetId === nearbyPropId) return;
  if (viewVeil !== undefined && viewVeil >= 0.25) return;
  const prop = props.find((item) => item.id === nearbyPropId);
  if (!prop) return;
  const propHeight = prop.height ?? prop.width * OFFICE2D_SPRITE_SPECS[prop.sprite].fallbackAspect;
  const point = camera.worldToScreen({ x: prop.x, y: prop.y - propHeight - 6 });
  drawKeycap(ctx, point.x, point.y, "Space");
}
