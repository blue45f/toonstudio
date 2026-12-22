/**
 * 폭 있는 선을 따라가며 수직으로 자른 단면들에서 남은 구간을 이어 새 선을 만든다.
 *
 * 지우개(`clip-ink-erase.ts`)와 마스크·클리핑(`clip-ink-cover.ts`)이 함께 쓴다. 단면마다 남은 구간의 가운데 자리와 폭을 앞 단면에서 겹치는 구간에 잇고,
 * 구간이 갈라지거나 합쳐지는 자리에서는 새 선을 시작한다.
 */
import type { ClipInk } from "./clip-ink";

/** 단면의 직선: 점 (x, y)를 지나 방향 (nx, ny)(길이 1)로 간다. */
export interface ClipInkSection {
  readonly x: number;
  readonly y: number;
  readonly nx: number;
  readonly ny: number;
}

/** 단면에서 남은 구간. 직선의 기준점에서 잰 두 끝이다. */
export type ClipInkSpan = readonly [low: number, high: number];

export interface ClipInkTracks {
  /** 다음 단면에서 남은 구간들을 잇는다. `fit`은 새 선의 자리에 놓을 원의 반지름을 정한다. `half`는 구간의 절반이다. */
  readonly add: (section: ClipInkSection, spans: readonly ClipInkSpan[], fit: (x: number, y: number, half: number) => number) => void;
  /** 이어지던 선을 모두 끝낸다. */
  readonly stop: () => void;
  readonly inks: () => readonly ClipInk[];
}

/** 이어지고 있는 새 선. 마지막 단면에서 남은 구간의 두 끝(페이지 좌표)을 함께 둔다. */
interface Track {
  readonly x: number[];
  readonly y: number[];
  readonly radius: number[];
  ends: readonly [number, number, number, number];
}

export function createClipInkTracks(): ClipInkTracks {
  const tracks: Track[] = [];
  let active: Track[] = [];
  return {
    add: ({ x: cx, y: cy, nx, ny }, spans, fit) => {
      const links = active.map((track) => {
        const [ax, ay, bx, by] = track.ends;
        const from = (ax - cx) * nx + (ay - cy) * ny;
        const to = (bx - cx) * nx + (by - cy) * ny;
        return spans.flatMap(([low, high], index) => (Math.min(high, Math.max(from, to)) - Math.max(low, Math.min(from, to)) > -1e-6 ? [index] : []));
      });
      active = spans.map(([low, high], index): Track => {
        const linked = links.flatMap((own, at) => (own.includes(index) ? [at] : []));
        const before = linked.length === 1 && links[linked[0]!]!.length === 1 ? active[linked[0]!] : undefined;
        const track = before ?? { x: [], y: [], radius: [], ends: [0, 0, 0, 0] };
        if (before === undefined) tracks.push(track);
        const middle = (low + high) / 2;
        const x = cx + nx * middle;
        const y = cy + ny * middle;
        track.x.push(x);
        track.y.push(y);
        track.radius.push(fit(x, y, (high - low) / 2));
        track.ends = [cx + nx * low, cy + ny * low, cx + nx * high, cy + ny * high];
        return track;
      });
    },
    stop: () => {
      active = [];
    },
    inks: () => tracks.map(({ x, y, radius }) => ({ x, y, radius })),
  };
}
