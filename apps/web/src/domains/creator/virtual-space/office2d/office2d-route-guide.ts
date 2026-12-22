import type { StudioVirtualSpacePoint } from "../studio-virtual-space-model";
import type { Office2dVisibleRect } from "./office2d-camera";
import { OFFICE2D_OVERLAY_FONT } from "./office2d-overlay";
import type { Office2dCanvas2D } from "./office2d-procedural-art";

type RouteCanvas = Pick<
  Office2dCanvas2D,
  | "save"
  | "restore"
  | "beginPath"
  | "moveTo"
  | "lineTo"
  | "quadraticCurveTo"
  | "closePath"
  | "stroke"
  | "fill"
  | "ellipse"
  | "setLineDash"
  | "lineWidth"
  | "lineCap"
  | "lineJoin"
  | "fillStyle"
  | "strokeStyle"
  | "font"
  | "fillText"
  | "textAlign"
  | "textBaseline"
> & {
  measureText(text: string): { readonly width: number };
};

export interface Office2dRouteGuideOptions {
  readonly sprinting?: boolean;
  readonly language?: "ko" | "en";
}

function measureRemainingRoutePx(
  start: StudioVirtualSpacePoint,
  waypoints: readonly StudioVirtualSpacePoint[],
  destination: StudioVirtualSpacePoint,
): number {
  let total = 0;
  let prev = start;
  const points = waypoints.length > 0 ? waypoints : [destination];
  for (const pt of points) {
    total += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    prev = pt;
  }
  return total;
}

/** 경로 탐색기가 고른 남은 경유점을 바닥에 표시한다. 화면 밖 구간은 캔버스 경로에 추가하지 않는다. */
export function paintOffice2dRouteGuide(
  ctx: RouteCanvas,
  start: StudioVirtualSpacePoint,
  waypoints: readonly StudioVirtualSpacePoint[],
  destination: StudioVirtualSpacePoint,
  visible: Office2dVisibleRect,
  zoom: number,
  time: number,
  reducedMotion: boolean,
  options?: Office2dRouteGuideOptions,
): void {
  const unit = 1 / zoom;
  const sprinting = options?.sprinting === true;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  let previous = start;
  let connected = false;
  let hasRoute = false;
  for (const next of waypoints) {
    // 양 끝이 같은 화면 경계 밖에 있을 때만 제외한다. 화면을 가로지르는 긴 선분은 유지한다.
    const outside =
      (previous.x < visible.minX && next.x < visible.minX) ||
      (previous.x > visible.maxX && next.x > visible.maxX) ||
      (previous.y < visible.minY && next.y < visible.minY) ||
      (previous.y > visible.maxY && next.y > visible.maxY);
    if (!outside) {
      if (!connected) ctx.moveTo(previous.x, previous.y);
      ctx.lineTo(next.x, next.y);
      hasRoute = true;
    }
    connected = !outside;
    previous = next;
  }
  if (hasRoute) {
    ctx.setLineDash([4 * unit, 9 * unit]);
    ctx.strokeStyle = "rgba(12, 46, 54, 0.78)";
    ctx.lineWidth = (sprinting ? 4.8 : 4) * unit;
    ctx.stroke();
    ctx.strokeStyle = sprinting ? "#fef08a" : "#c7fff3";
    ctx.lineWidth = (sprinting ? 2.2 : 1.8) * unit;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const { x, y } = destination;
  if (x >= visible.minX && x <= visible.maxX && y >= visible.minY && y <= visible.maxY) {
    const speed = sprinting ? 1.8 : 1.25;
    const wave = reducedMotion ? 0.42 : (time * speed) % 1;
    const secondaryWave = reducedMotion ? 0.72 : (time * speed + 0.5) % 1;
    ctx.beginPath();
    ctx.ellipse(x, y, (10 + wave * 14) * unit, (5 + wave * 7) * unit, 0, 0, Math.PI * 2);
    ctx.strokeStyle = sprinting
      ? `rgba(217, 119, 6, ${0.46 - 0.34 * wave})`
      : `rgba(31, 68, 53, ${0.42 - 0.34 * wave})`;
    ctx.lineWidth = 3.2 * unit;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(x, y, (8 + secondaryWave * 12) * unit, (4 + secondaryWave * 6) * unit, 0, 0, Math.PI * 2);
    ctx.strokeStyle = sprinting
      ? `rgba(253, 224, 71, ${0.9 - 0.65 * secondaryWave})`
      : `rgba(98, 232, 198, ${0.88 - 0.65 * secondaryWave})`;
    ctx.lineWidth = 2 * unit;
    ctx.stroke();

    // 어두운 외곽선과 고정된 마름모 중심점은 밝은 바닥과 야간 조명에서 모두 읽힌다.
    ctx.beginPath();
    ctx.moveTo(x, y - 6 * unit);
    ctx.lineTo(x + 6 * unit, y);
    ctx.lineTo(x, y + 6 * unit);
    ctx.lineTo(x - 6 * unit, y);
    ctx.closePath();
    ctx.fillStyle = sprinting ? "#fef08a" : "#b8ffe9";
    ctx.fill();
    ctx.strokeStyle = "#153f44";
    ctx.lineWidth = 2 * unit;
    ctx.stroke();

    const remainingPx = measureRemainingRoutePx(start, waypoints, destination);
    if (
      (sprinting || remainingPx >= 220) &&
      typeof ctx.measureText === "function" &&
      typeof ctx.fillText === "function" &&
      typeof ctx.quadraticCurveTo === "function"
    ) {
      const meters = Math.max(1, Math.round(remainingPx / 48));
      const label = sprinting ? `⚡ ${meters}m` : `${meters}m`;
      const fontPx = Math.round(10.5 * unit * 10) / 10;
      ctx.font = `700 ${fontPx}px ${OFFICE2D_OVERLAY_FONT}`;
      const pillW = ctx.measureText(label).width + 12 * unit;
      const pillH = 16 * unit;
      const pillY = y - 25 * unit;
      const left = x - pillW / 2;
      const top = pillY - pillH / 2;
      const r = Math.min(8 * unit, pillW / 2, pillH / 2);
      ctx.beginPath();
      ctx.moveTo(left + r, top);
      ctx.lineTo(left + pillW - r, top);
      ctx.quadraticCurveTo(left + pillW, top, left + pillW, top + r);
      ctx.lineTo(left + pillW, top + pillH - r);
      ctx.quadraticCurveTo(left + pillW, top + pillH, left + pillW - r, top + pillH);
      ctx.lineTo(left + r, top + pillH);
      ctx.quadraticCurveTo(left, top + pillH, left, top + pillH - r);
      ctx.lineTo(left, top + r);
      ctx.quadraticCurveTo(left, top, left + r, top);
      ctx.closePath();
      ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
      ctx.fill();
      ctx.strokeStyle = sprinting ? "rgba(250, 204, 21, 0.82)" : "rgba(45, 212, 191, 0.72)";
      ctx.lineWidth = 1.2 * unit;
      ctx.stroke();
      ctx.fillStyle = sprinting ? "#fef08a" : "#ccfbf1";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x, pillY);
    }
  }
  ctx.restore();
}
