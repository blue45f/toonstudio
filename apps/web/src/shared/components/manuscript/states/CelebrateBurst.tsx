import type { CSSProperties } from "react";

import { SfxGlyph } from "../core/SfxGlyph";
import type { PlateId, SfxId } from "../core/print-types";
import "../core/ms-core.css";
import "./ms-states.css";

export interface CelebrateBurstProps {
  readonly sfx: SfxId;
  /** 터지는 자리 — 위치가 정해진 부모 상자 안의 px 좌표. */
  readonly origin: { readonly x: number; readonly y: number };
  readonly plate: PlateId;
}

const RAYS = 8;
const INNER = 13;
const OUTER = 30;

/** 효과선 여덟 가닥(가운데 비움) — 한 번 그어지고 사라진다. */
const LINES = Array.from({ length: RAYS }, (_, index) => {
  const angle = (index / RAYS) * Math.PI * 2 - Math.PI / 2;
  const reach = index % 2 === 0 ? OUTER : OUTER - 7;
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    x1: round(36 + Math.cos(angle) * INNER),
    y1: round(36 + Math.sin(angle) * INNER),
    x2: round(36 + Math.cos(angle) * reach),
    y2: round(36 + Math.sin(angle) * reach),
  };
});

/**
 * 축하 한 컷 — 먹 효과선 여덟 가닥(200ms) + 효과음 도장 하나. 이모지·색종이 없음.
 * 사용자가 누른 직후 한 번만 그리고, 부모가 잠시 뒤 걷어 낸다. 모션 감소면 그리지 않는다(소리·진동은 부모 몫).
 */
export function CelebrateBurst({ sfx, origin, plate }: CelebrateBurstProps) {
  return (
    <span className="ms-burst" style={{ left: origin.x, top: origin.y } as CSSProperties} aria-hidden="true" data-celebrate-burst={sfx}>
      <svg className="ms-burst__lines" viewBox="0 0 72 72" focusable="false">
        {LINES.map((line) => (
          <line
            key={`${line.x2}-${line.y2}`}
            {...line}
            pathLength={1}
            stroke="currentColor"
            strokeWidth={2.6}
            strokeLinecap="round"
          />
        ))}
      </svg>
      <SfxGlyph className="ms-burst__stamp" glyph={sfx} plate={plate} size={26} beat="none" decorative />
    </span>
  );
}
