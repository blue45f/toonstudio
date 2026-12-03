/**
 * 2D 스튜디오 캔버스 동적 포즈(요가·체조·댄스·하이파이브)·4종 신규 표정·의자/인터랙티브 소품 절차형 Canvas2D 렌더러.
 *
 * - WebP 시트가 없는 신규 동적 포즈(요가 나무/전사, 체조 점프/물구나무, 리듬 댄스, 동료 하이파이브)를
 *   관절 실루엣·오라·표정으로 생생히 그린다.
 * - prefers-reduced-motion이 켜지면 흔들림 없이 안정된 정지 포즈를 유지한다.
 * - 보라 계열 색상(#8b5cf6 등 hue 270~320°)을 전혀 사용하지 않는다.
 */
import type { Office2dActor } from "./office2d-actors";
import { office2dRoundRect, type Office2dCanvas2D } from "./office2d-procedural-art";
import type { Office2dSpriteKey } from "./office2d-sprite-catalog";

export type Office2dCanvasDynamicPoseId =
  | "yoga-tree"
  | "yoga-warrior"
  | "gymnastics-jump"
  | "gymnastics-handstand"
  | "dance-groove"
  | "high-five-wave";

export type Office2dCanvasExpressionId =
  | "sparkle-joy"
  | "wink-playful"
  | "meditate-calm"
  | "cheer-fire";

const EMOTE_TO_DYNAMIC_POSE: Readonly<Record<string, Office2dCanvasDynamicPoseId>> = Object.freeze({
  "yoga-tree": "yoga-tree",
  yoga: "yoga-tree",
  "yoga-warrior": "yoga-warrior",
  "tai-chi": "yoga-warrior",
  "gymnastics-jump": "gymnastics-jump",
  calisthenics: "gymnastics-jump",
  "gymnastics-handstand": "gymnastics-handstand",
  "dance-groove": "dance-groove",
  "kpop-dance": "dance-groove",
  shuffle: "dance-groove",
  "high-five-wave": "high-five-wave",
  cheers: "high-five-wave",
});

const EMOTE_TO_EXPRESSION: Readonly<Record<string, Office2dCanvasExpressionId>> = Object.freeze({
  "yoga-tree": "meditate-calm",
  "yoga-warrior": "meditate-calm",
  yoga: "meditate-calm",
  "gymnastics-jump": "sparkle-joy",
  "gymnastics-handstand": "cheer-fire",
  "dance-groove": "wink-playful",
  "kpop-dance": "sparkle-joy",
  "high-five-wave": "sparkle-joy",
  cheers: "cheer-fire",
});

const CHARACTER_ROLE_HAIR: Readonly<Record<string, { readonly hair: string; readonly skin: string }>> = Object.freeze({
  artist: { hair: "#1f2937", skin: "#f7d6be" },
  writer: { hair: "#4a3222", skin: "#f4d0b2" },
  colorist: { hair: "#0f766e", skin: "#fce3d2" },
  bgartist: { hair: "#2b4538", skin: "#e8bc96" },
  letterer: { hair: "#b45309", skin: "#fbe0cc" },
  modeler: { hair: "#1e3a5f", skin: "#f0c8a4" },
  pd: { hair: "#27272a", skin: "#f5d4bc" },
  editor: { hair: "#3f2e26", skin: "#edd0b6" },
});

export function resolveOffice2dCanvasDynamicPose(emoteKind: string | null | undefined): Office2dCanvasDynamicPoseId | null {
  return emoteKind ? EMOTE_TO_DYNAMIC_POSE[emoteKind] ?? null : null;
}

export function resolveOffice2dCanvasExpression(emoteKind: string | null | undefined): Office2dCanvasExpressionId | null {
  return emoteKind ? EMOTE_TO_EXPRESSION[emoteKind] ?? null : null;
}

/**
 * 의자 및 신규 인터랙티브 스튜디오 소품을 절차형 Canvas2D 아트로 그린다.
 * 이미지 에셋이 있는 기존 소품은 false를 반환해 기본 이미지 패스를 유지한다.
 */
export function paintOffice2dStudioObjectArt(
  ctx: Office2dCanvas2D,
  sprite: Office2dSpriteKey | null,
  x: number,
  y: number,
  width: number,
  height: number,
  tone: string,
  time = 0,
  reducedMotion = false,
): boolean {
  if (!sprite) return false;
  if (sprite === "chair-back") {
    ctx.save();
    const w = width;
    const h = height;
    // 5발 바퀴 다리
    ctx.strokeStyle = "#262a31";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x, y - 8);
    ctx.lineTo(x - w * 0.34, y - 2);
    ctx.moveTo(x, y - 8);
    ctx.lineTo(x + w * 0.34, y - 2);
    ctx.moveTo(x, y - 16);
    ctx.lineTo(x, y - 4);
    ctx.stroke();
    // 좌석 하단 프레임
    ctx.fillStyle = "#2e343d";
    office2dRoundRect(ctx, x - w * 0.38, y - h * 0.42, w * 0.76, h * 0.16, 4);
    ctx.fill();
    // 남쪽 등받이 쉘 (카메라 방향에서 아바타 등·엉덩이를 감싼다)
    ctx.fillStyle = tone || "#3b3f46";
    office2dRoundRect(ctx, x - w * 0.36, y - h * 0.92, w * 0.72, h * 0.56, 7);
    ctx.fill();
    ctx.strokeStyle = "#1f242b";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // 요추 지지 라인 하이라이트
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.beginPath();
    ctx.moveTo(x - w * 0.22, y - h * 0.76);
    ctx.lineTo(x + w * 0.22, y - h * 0.76);
    ctx.stroke();
    ctx.restore();
    return true;
  }
  if (sprite === "chair-front") {
    ctx.save();
    const w = width;
    const h = height;
    // 북쪽 등받이 (아바타 뒤에 놓인다)
    ctx.fillStyle = tone || "#3b3f46";
    office2dRoundRect(ctx, x - w * 0.36, y - h * 0.96, w * 0.72, h * 0.52, 7);
    ctx.fill();
    ctx.strokeStyle = "#1f242b";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // 앞쪽 좌판 쿠션 + 팔걸이
    ctx.fillStyle = "#4b525c";
    office2dRoundRect(ctx, x - w * 0.4, y - h * 0.52, w * 0.8, h * 0.28, 5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return true;
  }
  if (sprite === "yoga-mat") {
    ctx.save();
    office2dRoundRect(ctx, x - width / 2, y - height, width, height, 8);
    ctx.fillStyle = "#2d6a4f";
    ctx.fill();
    ctx.strokeStyle = "#74c69d";
    ctx.lineWidth = 2;
    ctx.stroke();
    // 말린 상단 쿠션 & 센터 연꽃 정렬선
    office2dRoundRect(ctx, x - width / 2 + 4, y - height + 3, width - 8, 9, 4);
    ctx.fillStyle = "#40916c";
    ctx.fill();
    ctx.strokeStyle = "rgba(236, 253, 245, 0.55)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(x, y - height * 0.44, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return true;
  }
  if (sprite === "gymnastics-pad") {
    ctx.save();
    office2dRoundRect(ctx, x - width / 2, y - height, width, height, 6);
    ctx.fillStyle = "#0f766e";
    ctx.fill();
    ctx.strokeStyle = "#99f6e4";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = "rgba(240, 253, 250, 0.38)";
    ctx.lineWidth = 1.5;
    for (let idx = 1; idx <= 2; idx += 1) {
      const segX = x - width / 2 + (width / 3) * idx;
      ctx.beginPath();
      ctx.moveTo(segX, y - height + 3);
      ctx.lineTo(segX, y - 3);
      ctx.stroke();
    }
    ctx.restore();
    return true;
  }
  if (sprite === "espresso-bar") {
    ctx.save();
    // 월넛 카운터
    office2dRoundRect(ctx, x - width / 2, y - height * 0.55, width, height * 0.55, 5);
    ctx.fillStyle = "#7c4a2d";
    ctx.fill();
    ctx.strokeStyle = "#422414";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // 스틸 에스프레소 머신 + 스팀 컵
    office2dRoundRect(ctx, x - width * 0.28, y - height, width * 0.56, height * 0.54, 4);
    ctx.fillStyle = "#d1d5db";
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.arc(x, y - height * 0.76, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fffaf0";
    ctx.fillRect(x + width * 0.14, y - height * 0.64, 7, 6);
    ctx.restore();
    return true;
  }
  if (sprite === "dj-turntable") {
    ctx.save();
    office2dRoundRect(ctx, x - width / 2, y - height * 0.72, width, height * 0.72, 6);
    ctx.fillStyle = "#1f2937";
    ctx.fill();
    ctx.strokeStyle = "#14b8a6";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // 듀얼 바이닐 플래터 + 믹서 바
    for (const dx of [-width * 0.26, width * 0.26]) {
      ctx.beginPath();
      ctx.arc(x + dx, y - height * 0.42, 11, 0, Math.PI * 2);
      ctx.fillStyle = "#0f172a";
      ctx.fill();
      ctx.strokeStyle = "#5eead4";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + dx, y - height * 0.42, 3, 0, Math.PI * 2);
      ctx.fillStyle = "#f59e0b";
      ctx.fill();
    }
    const pulse = reducedMotion ? 0.65 : 0.45 + Math.abs(Math.sin(time * 5)) * 0.5;
    ctx.fillStyle = `rgba(52, 211, 153, ${pulse})`;
    ctx.fillRect(x - 6, y - height * 0.55, 4, 11);
    ctx.fillStyle = `rgba(251, 191, 36, ${pulse})`;
    ctx.fillRect(x + 2, y - height * 0.6, 4, 16);
    ctx.restore();
    return true;
  }
  if (sprite === "tablet-desk") {
    ctx.save();
    office2dRoundRect(ctx, x - width / 2, y - height * 0.68, width, height * 0.68, 5);
    ctx.fillStyle = "#b8895c";
    ctx.fill();
    ctx.strokeStyle = "#5c3d22";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // 기울어진 액정 타블렛 화면
    office2dRoundRect(ctx, x - width * 0.28, y - height * 0.96, width * 0.56, height * 0.48, 4);
    ctx.fillStyle = "#1e293b";
    ctx.fill();
    ctx.fillStyle = "#e0f2fe";
    ctx.fillRect(x - width * 0.23, y - height * 0.9, width * 0.46, height * 0.34);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x - width * 0.23, y - height * 0.9, width * 0.46, height * 0.34);
    ctx.restore();
    return true;
  }
  if (sprite === "pd-review-board") {
    ctx.save();
    office2dRoundRect(ctx, x - width / 2, y - height, width, height * 0.86, 5);
    ctx.fillStyle = "#f8fafc";
    ctx.fill();
    ctx.strokeStyle = "#1f4435";
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // 3D 원근 투시 가이드 선 + PASS 뱃지
    ctx.strokeStyle = "#0ea5e9";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x - width * 0.36, y - height * 0.84, width * 0.72, height * 0.48);
    ctx.beginPath();
    ctx.moveTo(x - width * 0.36, y - height * 0.84);
    ctx.lineTo(x + width * 0.36, y - height * 0.36);
    ctx.stroke();
    ctx.fillStyle = "#10b981";
    ctx.fillRect(x - width * 0.24, y - height * 0.28, width * 0.48, 7);
    ctx.restore();
    return true;
  }
  return false;
}

function addRoundRectSubpath(ctx: Office2dCanvas2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
}

/**
 * 2D 스테이지 캔버스에서 요가·체조·댄스·하이파이브 역동 포즈를 관절 실루엣으로 직접 그린다.
 */
export function paintOffice2dDynamicPoseActor(
  ctx: Office2dCanvas2D,
  actor: Pick<Office2dActor, "character" | "accent" | "facing" | "emote">,
  pose: Office2dCanvasDynamicPoseId,
  footX: number,
  footY: number,
  height: number,
  time: number,
  reducedMotion: boolean,
): void {
  const palette = CHARACTER_ROLE_HAIR[actor.character] ?? { hair: "#262b34", skin: "#f6d5bc" };
  const pulse = reducedMotion ? 0 : Math.sin(time * 5.2);
  const scale = height / 64;
  const expr = resolveOffice2dCanvasExpression(actor.emote?.kind) ?? "sparkle-joy";

  ctx.save();
  ctx.translate(footX, footY);
  ctx.scale(scale, scale);

  // 요가/체조 균형 오라 링
  if (pose === "yoga-tree" || pose === "yoga-warrior" || pose === "gymnastics-handstand") {
    ctx.strokeStyle = pose === "gymnastics-handstand" ? "#f59e0b" : "#10b981";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, -1, 18, 6.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const jumpLift = pose === "gymnastics-jump" ? (reducedMotion ? -6 : -6 - Math.abs(pulse) * 6) : pose === "dance-groove" ? (reducedMotion ? 0 : -Math.abs(pulse) * 2.5) : 0;
  ctx.translate(0, jumpLift - 16);

  if (pose === "gymnastics-handstand") {
    ctx.translate(0, -10);
    ctx.rotate(Math.PI + (reducedMotion ? 0 : pulse * 0.08));
  } else if (pose === "dance-groove") {
    ctx.rotate(reducedMotion ? 0 : pulse * 0.14);
  } else if (pose === "high-five-wave") {
    ctx.rotate(-0.06);
  }

  // 다리
  ctx.fillStyle = "#1e293b";
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (pose === "yoga-tree") {
    addRoundRectSubpath(ctx, -2.5, 4, 5, 11, 2.2);
    addRoundRectSubpath(ctx, 1.5, 1.5, 6.5, 4, 2);
  } else if (pose === "yoga-warrior") {
    addRoundRectSubpath(ctx, -11.5, 4, 5.5, 10, 2.2);
    addRoundRectSubpath(ctx, 6, 4, 5.5, 10, 2.2);
  } else if (pose === "gymnastics-jump" || pose === "gymnastics-handstand") {
    addRoundRectSubpath(ctx, -10, 2, 5, 10, 2.2);
    addRoundRectSubpath(ctx, 5, 2, 5, 10, 2.2);
  } else {
    const legDelta = reducedMotion ? 0 : pulse * 2.5;
    addRoundRectSubpath(ctx, -6.5, 4 + legDelta, 5, 10.5, 2.2);
    addRoundRectSubpath(ctx, 1.5, 4 - legDelta, 5, 10.5, 2.2);
  }
  ctx.fill();
  ctx.stroke();

  // 몸통 의상
  ctx.fillStyle = actor.accent || "#14b8a6";
  ctx.beginPath();
  addRoundRectSubpath(ctx, -9.5, -10, 19, 16, 5.5);
  ctx.fill();
  ctx.stroke();

  // 팔
  ctx.fillStyle = palette.skin;
  ctx.beginPath();
  if (pose === "yoga-tree") {
    addRoundRectSubpath(ctx, -8.5, -24, 4.4, 15, 2.2);
    addRoundRectSubpath(ctx, 4.1, -24, 4.4, 15, 2.2);
  } else if (pose === "yoga-warrior") {
    addRoundRectSubpath(ctx, -20, -9, 11, 4.4, 2.2);
    addRoundRectSubpath(ctx, 9, -9, 11, 4.4, 2.2);
  } else if (pose === "gymnastics-jump" || pose === "gymnastics-handstand") {
    addRoundRectSubpath(ctx, -14.5, -22, 4.5, 14, 2.2);
    addRoundRectSubpath(ctx, 10, -22, 4.5, 14, 2.2);
  } else {
    addRoundRectSubpath(ctx, -13.5, -8, 4.4, 10, 2.1);
    addRoundRectSubpath(ctx, 9.2, -23, 4.6, 15, 2.2);
  }
  ctx.fill();
  ctx.stroke();

  // 하이파이브/환호 스파크
  if (pose === "high-five-wave" || pose === "gymnastics-jump") {
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(11, -27);
    ctx.lineTo(11, -31);
    ctx.moveTo(15, -25);
    ctx.lineTo(18, -28);
    ctx.stroke();
  }

  // 머리 & 헤어
  ctx.fillStyle = actor.facing === "up" ? palette.hair : palette.skin;
  ctx.beginPath();
  ctx.arc(0, -19.5, 10.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (actor.facing !== "up") {
    ctx.fillStyle = palette.hair;
    ctx.beginPath();
    ctx.arc(0, -22, 10.7, Math.PI, Math.PI * 2);
    ctx.fill();

    // 4종 표정 오버레이
    ctx.strokeStyle = "#111827";
    ctx.fillStyle = "#111827";
    ctx.lineWidth = 1.4;
    if (expr === "meditate-calm") {
      ctx.beginPath();
      ctx.arc(-3.8, -19.5, 2.2, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(3.8, -19.5, 2.2, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
    } else if (expr === "wink-playful") {
      ctx.beginPath();
      ctx.arc(-3.8, -19.5, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(2, -19.2);
      ctx.lineTo(5.8, -20.2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-3.8, -19.5, 1.8, 0, Math.PI * 2);
      ctx.arc(3.8, -19.5, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, -15.8, 2.6, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  ctx.restore();
}
