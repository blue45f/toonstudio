import type { StudioVirtualDayPhasePreference } from "../studio-virtual-space-environment-preference";
import type { StudioSpaceThemeKey } from "../studio-virtual-space-theme";
import type { Office2dVisibleRect } from "./office2d-camera";
import { office2dRoundRect, paintOffice2dFallbackObject, type Office2dCanvas2D } from "./office2d-procedural-art";
import type { Office2dDrawable, Office2dPropVisual } from "./office2d-renderer";
import type { Office2dScene } from "./office2d-scene";
import { OFFICE2D_SPRITE_SPECS, office2dObjectUrl } from "./office2d-sprite-catalog";
import { office2dThemeLightingProfile } from "./office2d-theme-tint";

/** 환경 설정의 시간대(새벽·낮·노을·밤)를 2D 캔버스 주광 계수(0~1)로 환산한다. "auto"는 기존 주야 주기를 유지한다. */
export function resolveOffice2dDaylightForPreference(
  dayPhase: StudioVirtualDayPhasePreference | null | undefined,
  cycleDaylight: number,
): number {
  switch (dayPhase) {
    case "dawn":
      return 0.64;
    case "day":
      return 1;
    case "dusk":
      return 0.46;
    case "night":
      return 0.16;
    default:
      return cycleDaylight;
  }
}

function withAlpha(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  if (!Number.isFinite(value) || hex.length !== 7) return `rgba(255, 255, 255, ${alpha})`;
  return `rgba(${(value >> 16) & 0xff}, ${(value >> 8) & 0xff}, ${value & 0xff}, ${Math.max(0, alpha)})`;
}

export function paintOffice2dPortals(
  ctx: Office2dCanvas2D,
  scene: Office2dScene,
  time: number,
  reducedMotion: boolean,
): void {
  for (const portal of scene.portals) {
    const pulse = reducedMotion ? 0.5 : 0.5 + Math.sin(time * 3) * 0.25;
    ctx.fillStyle = "rgba(90, 70, 52, 0.85)";
    office2dRoundRect(ctx, portal.point.x - 48, portal.point.y - 14, 96, 28, 8);
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 214, 140, ${pulse})`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = `rgba(255, 228, 170, ${0.55 + pulse * 0.4})`;
    for (let index = 0; index < 3; index += 1) {
      const cx = portal.point.x - 16 + index * 16;
      ctx.beginPath();
      ctx.moveTo(cx - 5, portal.point.y - 4);
      ctx.lineTo(cx, portal.point.y + 3);
      ctx.lineTo(cx + 5, portal.point.y - 4);
      ctx.lineTo(cx + 5, portal.point.y - 1);
      ctx.lineTo(cx, portal.point.y + 6);
      ctx.lineTo(cx - 5, portal.point.y - 1);
      ctx.closePath();
      ctx.fill();
    }
  }
}

export function paintOffice2dPropVisual(
  ctx: Office2dCanvas2D,
  prop: Office2dPropVisual,
  getImage: (url: string) => Office2dDrawable | null,
): void {
  const image = getImage(office2dObjectUrl(prop.sprite));
  const height = image
    ? prop.width * (image.height / image.width)
    : prop.width * OFFICE2D_SPRITE_SPECS[prop.sprite].fallbackAspect;
  const baseY = prop.y + prop.radius * 0.55;
  const vx = prop.vx ?? 0;
  const vy = prop.vy ?? 0;
  const speed = Math.hypot(vx, vy);
  // 묵직한 작업실 가구 접지 그림자
  ctx.save();
  ctx.fillStyle = "rgba(28, 22, 18, 0.2)";
  ctx.beginPath();
  ctx.ellipse(prop.x, baseY - 2, prop.width * 0.42, Math.max(5, prop.radius * 0.34), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (prop.rolls && speed > 95) {
    ctx.save();
    ctx.strokeStyle = "rgba(255, 248, 230, 0.28)";
    ctx.lineWidth = Math.min(5, prop.radius * 0.32);
    ctx.beginPath();
    ctx.moveTo(prop.x, prop.y);
    ctx.lineTo(prop.x - vx * 0.065, prop.y - vy * 0.065);
    ctx.stroke();
    ctx.restore();
  }
  const maxSquash = prop.rolls ? 0.22 : 0.04;
  const squash = Math.max(0, Math.min(maxSquash, prop.impactSquash ?? 0));
  const scaleX = 1 + squash;
  const scaleY = 1 / scaleX;
  const bodyAngle = prop.angle ?? 0;
  if (prop.rolls) {
    ctx.save();
    ctx.translate(prop.x, baseY - height / 2);
    ctx.scale(scaleX, scaleY);
    ctx.rotate(prop.spin + bodyAngle);
    if (image) ctx.drawImage(image, -prop.width / 2, -height / 2, prop.width, height);
    else {
      ctx.fillStyle = OFFICE2D_SPRITE_SPECS[prop.sprite].tone;
      ctx.beginPath();
      ctx.arc(0, 0, prop.width / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }
  const wobble = Math.sin(bodyAngle) * 0.08;
  ctx.save();
  ctx.translate(prop.x, baseY);
  ctx.scale(scaleX, scaleY);
  ctx.rotate(wobble);
  if (image) ctx.drawImage(image, -prop.width / 2, -height, prop.width, height);
  else paintOffice2dFallbackObject(ctx, 0, 0, prop.width, height, OFFICE2D_SPRITE_SPECS[prop.sprite].tone);
  ctx.restore();
}

export function paintOffice2dLighting(
  ctx: Office2dCanvas2D,
  scene: Office2dScene,
  daylight: number,
  time: number,
  reducedMotion: boolean,
  visible: Office2dVisibleRect,
  spaceTheme?: StudioSpaceThemeKey | null,
  dayPhase?: StudioVirtualDayPhasePreference | null,
): void {
  const profile = office2dThemeLightingProfile(spaceTheme);
  const clockNight = Math.max(0, Math.min(1, 1 - daylight));
  const explicitDay = dayPhase === "day";
  const effectiveMinNight = explicitDay ? 0 : profile.minNightFactor;
  const night = Math.max(clockNight, effectiveMinNight);
  const viewW = visible.maxX - visible.minX;
  const viewH = visible.maxY - visible.minY;
  const isCelestial = spaceTheme === "celestial-observatory";
  if (dayPhase === "dusk") {
    ctx.fillStyle = isCelestial ? "rgba(186, 112, 92, 0.11)" : "rgba(196, 108, 52, 0.14)";
    ctx.fillRect(visible.minX, visible.minY, viewW, viewH);
  } else if (dayPhase === "dawn") {
    ctx.fillStyle = "rgba(208, 152, 126, 0.11)";
    ctx.fillRect(visible.minX, visible.minY, viewW, viewH);
  } else if (night > 0.02) {
    const rawShade = clockNight > 0.02 ? 0.26 * night : 0.32 * effectiveMinNight;
    const shadeAlpha = Math.min(0.22, rawShade);
    ctx.fillStyle = `rgba(${profile.nightTintRgb}, ${shadeAlpha})`;
    ctx.fillRect(visible.minX, visible.minY, viewW, viewH);
  }
  const windowRgb = dayPhase === "night"
    ? "148, 184, 240"
    : dayPhase === "dusk"
      ? (isCelestial ? "192, 178, 244" : "255, 184, 108")
      : dayPhase === "dawn"
        ? "255, 214, 188"
        : profile.windowRgb;
  const windowBoost = dayPhase === "dusk" ? 1.55 : dayPhase === "dawn" ? 1.3 : dayPhase === "night" ? 1.15 : 1;
  ctx.globalCompositeOperation = "lighter";
  for (const light of scene.lights) {
    if (
      light.x + light.radius < visible.minX ||
      light.x - light.radius > visible.maxX ||
      light.y + light.radius < visible.minY ||
      light.y - light.radius > visible.maxY
    ) {
      continue;
    }
    if (light.kind === "window") {
      const strength = 0.1 * Math.max(0.25, daylight) * windowBoost;
      if (strength < 0.01) continue;
      const gradient = ctx.createLinearGradient(0, light.y - 60, 0, light.y + light.radius);
      gradient.addColorStop(0, `rgba(${windowRgb}, ${strength})`);
      gradient.addColorStop(1, `rgba(${windowRgb}, 0)`);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(light.x - 40, light.y - 60);
      ctx.lineTo(light.x + 40, light.y - 60);
      ctx.lineTo(light.x + 78, light.y + light.radius);
      ctx.lineTo(light.x - 26, light.y + light.radius);
      ctx.closePath();
      ctx.fill();
      continue;
    }
    const flicker = light.kind === "screen" && !reducedMotion ? 0.92 + Math.sin(time * 7 + light.x) * 0.04 : 1;
    const strength = (light.kind === "lamp" ? 0.1 + night * 0.22 : 0.06 + night * 0.16) * flicker * profile.lampBoost;
    const gradient = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, light.radius);
    gradient.addColorStop(0, withAlpha(light.color, strength));
    gradient.addColorStop(1, withAlpha(light.color, 0));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(light.x, light.y, light.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
}
