import type { ReactElement } from "react";

import type { PuppetPin } from "../workspace/puppet-warp";

export function StudioPuppetWarpMiniDiagram({
  pins,
  selectedLayerCount = 1,
}: {
  readonly pins: readonly PuppetPin[];
  readonly selectedLayerCount?: number;
}): ReactElement {
  const lockedCount = pins.filter((pin) => pin.locked).length;
  const movedCount = pins.filter((pin) => pin.x !== pin.restX || pin.y !== pin.restY).length;

  let minX = 0;
  let maxX = 100;
  let minY = 0;
  let maxY = 100;
  if (pins.length > 0) {
    minX = Math.min(...pins.flatMap((p) => [p.restX, p.x]));
    maxX = Math.max(...pins.flatMap((p) => [p.restX, p.x]));
    minY = Math.min(...pins.flatMap((p) => [p.restY, p.y]));
    maxY = Math.max(...pins.flatMap((p) => [p.restY, p.y]));
  }
  const spanX = Math.max(40, maxX - minX);
  const spanY = Math.max(40, maxY - minY);
  const mapX = (val: number) => 14 + ((val - minX) / spanX) * 68;
  const mapY = (val: number) => 10 + ((val - minY) / spanY) * 40;

  return (
    <div
      data-testid="puppet-warp-mini-diagram"
      className="flex items-center gap-2.5 rounded-xl border border-line/70 bg-panel/60 px-2.5 py-2"
    >
      <svg
        width="96"
        height="60"
        viewBox="0 0 96 60"
        role="img"
        aria-label={`퍼펫 워프 메쉬 미리보기: 총 핀 ${pins.length}개, 이동 ${movedCount}개, 고정 ${lockedCount}개`}
        className="shrink-0 rounded-lg border border-line bg-card"
      >
        {[20, 40].map((y) => (
          <line key={`h-${y}`} x1="10" y1={y} x2="86" y2={y} stroke="var(--color-line)" strokeWidth="1" strokeDasharray="2 2" />
        ))}
        {[35, 61].map((x) => (
          <line key={`v-${x}`} x1={x} y1="6" x2={x} y2="54" stroke="var(--color-line)" strokeWidth="1" strokeDasharray="2 2" />
        ))}
        {pins.map((pin) => {
          const rx = mapX(pin.restX);
          const ry = mapY(pin.restY);
          const cx = mapX(pin.x);
          const cy = mapY(pin.y);
          return (
            <g key={pin.id}>
              <line x1={rx} y1={ry} x2={cx} y2={cy} stroke="var(--color-fg-3)" strokeWidth="1.2" strokeDasharray="2 1.5" />
              <circle cx={rx} cy={ry} r="2" fill="var(--color-line-strong)" />
              <circle
                cx={cx}
                cy={cy}
                r="3.8"
                fill={pin.locked ? "var(--color-warn)" : "var(--color-accent)"}
                stroke="var(--color-card)"
                strokeWidth="1"
              />
            </g>
          );
        })}
      </svg>
      <div className="min-w-0 flex-1 space-y-0.5 text-[11px] leading-snug [word-break:keep-all]">
        <p className="font-semibold text-fg">
          {selectedLayerCount > 1 ? `다중 ${selectedLayerCount}개 레이어 메쉬` : "실시간 변형 메쉬"}
        </p>
        <p className="tabular-nums text-fg-2">
          이동 핀 {movedCount}개 · 고정(앵커) {lockedCount}개
        </p>
        <p className="text-fg-3">
          {pins.length === 0 ? "캔버스 관절을 찍으면 격자 이동이 보여요." : "실선 핀을 끌어 휘고 고정 핀으로 기준점을 잡아요."}
        </p>
      </div>
    </div>
  );
}
