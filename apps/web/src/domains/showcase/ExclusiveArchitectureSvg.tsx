import { useId, type ReactElement } from "react";

import { ECOSYSTEM_STATUS_LABELS, type ToonStudioDeliveryStatus } from "./ecosystem-benchmark-data";
import { EXCLUSIVE_ARCHITECTURE_LAYERS } from "./exclusive-capabilities-data";

const LAYER_STYLE: Readonly<Record<ToonStudioDeliveryStatus, { readonly fill: string; readonly stroke: string; readonly dash?: string }>> = {
  current: { fill: "var(--eb-forest-soft)", stroke: "var(--eb-forest)" },
  "in-progress": { fill: "var(--eb-amber-soft)", stroke: "var(--eb-amber)", dash: "8 4" },
  target: { fill: "none", stroke: "var(--eb-terracotta)", dash: "2 5" },
};

const WIDTH = 360;
const ROW = 48;
const STEP = 53;

/** 아래층부터 쌓아 올린 다섯 층. 위로 갈수록 앞으로 할 일이다. */
export function ExclusiveArchitectureSvg({ locale, note }: { readonly locale: "ko" | "en"; readonly note: string }): ReactElement {
  const listId = useId();
  const title = locale === "en" ? "Five layers of ToonStudio, from current to target" : "현재 구현부터 향후 목표까지 쌓은 툰스튜디오 다섯 층";
  const layers = [...EXCLUSIVE_ARCHITECTURE_LAYERS].reverse();
  return (
    <div className="mx-auto w-full max-w-[30rem]">
      <svg
        data-testid="exclusive-architecture-svg"
        viewBox={`0 0 ${WIDTH} ${layers.length * STEP}`}
        role="img"
        aria-label={title}
        aria-describedby={listId}
        className="block h-auto w-full"
      >
        <title>{title}</title>
        <desc>{note}</desc>
        {layers.map((layer, index) => {
          const style = LAYER_STYLE[layer.status];
          const inset = 38 - index * 9;
          const y = index * STEP + 2;
          return (
            <g key={layer.id} data-layer-status={layer.status}>
              <rect x={inset} y={y} width={WIDTH - inset * 2} height={ROW} rx={6} fill={style.fill} stroke={style.stroke} strokeWidth={2} strokeDasharray={style.dash} />
              <text x={WIDTH / 2} y={y + ROW / 2 + 1} fill="var(--eb-ink)" fontSize="15" fontWeight="700" textAnchor="middle" dominantBaseline="middle">
                {layer.name[locale]}
              </text>
            </g>
          );
        })}
      </svg>
      <ol id={listId} className="sr-only">
        {EXCLUSIVE_ARCHITECTURE_LAYERS.map((layer) => (
          <li key={layer.id}>
            {layer.title[locale]} ({ECOSYSTEM_STATUS_LABELS[layer.status][locale]}): {layer.detail[locale]}
          </li>
        ))}
      </ol>
    </div>
  );
}
