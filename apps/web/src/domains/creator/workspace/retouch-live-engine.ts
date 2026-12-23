/** 그림 하나를 펼쳐 두고, 긋는 획의 새 도장만 찍어 바뀐 네모를 돌려준다. Worker 안에서 돈다. */

import { createWetMixStrokeSession, warmWetMixModel } from "../brush/studio-wet-mix";
import { createDodgeBurnStrokeSession } from "./dodge-burn";
import {
  RETOUCH_LIVE_MAX_DABS,
  type RetouchLiveFrame,
  type RetouchLiveRequest,
  type RetouchLiveTool,
} from "./retouch-live-protocol";
import { createSmudgeStrokeSession } from "./smudge";

import type { RetouchDabPoint } from "./retouch-dab-path";
import type { RetouchDirtyRect, RetouchStrokeSession, RetouchStrokeSessionOptions } from "./retouch-stroke-session";

interface OpenImage {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

interface LiveStroke {
  readonly stroke: number;
  readonly margin: number;
  readonly session: RetouchStrokeSession;
  readonly undo: () => void;
}

const TILE = 64;

/** 획이 처음 닿는 칸을 떠 두었다가, 획을 취소하면 그 칸들을 되돌린다. */
function keepTouchedTiles({ data, width, height }: OpenImage) {
  const kept = new Map<number, Uint8ClampedArray>();
  const eachRow = (tile: number, visit: (from: number, length: number, at: number) => void): void => {
    const columns = Math.ceil(width / TILE);
    const left = (tile % columns) * TILE;
    const top = Math.floor(tile / columns) * TILE;
    const length = (Math.min(width, left + TILE) - left) * 4;
    for (let y = top; y < Math.min(height, top + TILE); y += 1) visit((y * width + left) * 4, length, (y - top) * length);
  };
  return {
    keep(rect: RetouchDirtyRect): void {
      const columns = Math.ceil(width / TILE);
      for (let row = Math.floor(rect.y / TILE); row * TILE < rect.y + rect.height; row += 1) {
        for (let column = Math.floor(rect.x / TILE); column * TILE < rect.x + rect.width; column += 1) {
          const tile = row * columns + column;
          if (kept.has(tile)) continue;
          const copy = new Uint8ClampedArray(TILE * TILE * 4);
          eachRow(tile, (from, length, at) => copy.set(data.subarray(from, from + length), at));
          kept.set(tile, copy);
        }
      }
    },
    restore(): void {
      for (const [tile, copy] of kept) {
        eachRow(tile, (from, length, at) => data.set(copy.subarray(at, at + length), from));
      }
    },
  };
}

function beginSession(
  { data, width, height }: OpenImage,
  tool: RetouchLiveTool,
  options: RetouchStrokeSessionOptions,
): RetouchStrokeSession {
  if (tool.kind === "smudge") {
    return createSmudgeStrokeSession(data, width, height, tool.radiusPx, tool.strength, tool.options, options);
  }
  if (tool.kind === "dodge-burn") return createDodgeBurnStrokeSession(data, width, height, tool.settings, options);
  return createWetMixStrokeSession(data, width, height, tool.settings, options);
}

function widen(rect: RetouchDirtyRect, margin: number, { width, height }: OpenImage): RetouchDirtyRect {
  const x = Math.max(0, rect.x - margin);
  const y = Math.max(0, rect.y - margin);
  return {
    x,
    y,
    width: Math.min(width, rect.x + rect.width + margin) - x,
    height: Math.min(height, rect.y + rect.height + margin) - y,
  };
}

function copyRect({ data, width }: OpenImage, rect: RetouchDirtyRect): Uint8ClampedArray<ArrayBuffer> {
  const copy = new Uint8ClampedArray(rect.width * rect.height * 4);
  for (let row = 0; row < rect.height; row += 1) {
    const from = ((rect.y + row) * width + rect.x) * 4;
    copy.set(data.subarray(from, from + rect.width * 4), row * rect.width * 4);
  }
  return copy;
}

function readPoints(samples: Float64Array): RetouchDabPoint[] {
  const points: RetouchDabPoint[] = [];
  for (let at = 0; at + 3 < samples.length; at += 4) {
    points.push({ x: samples[at]!, y: samples[at + 1]!, size: samples[at + 2]!, strength: samples[at + 3]! });
  }
  return points;
}

/** 요청 하나를 처리한다. 점을 받으면 그 획의 프레임을 돌려주고, 그 밖에는 null 이다. */
export function createRetouchLiveEngine(): (request: RetouchLiveRequest) => RetouchLiveFrame | null {
  let image: OpenImage | null = null;
  let active: LiveStroke | null = null;

  const frame = ({ stroke, margin }: LiveStroke, changed: RetouchDirtyRect | null, done: boolean): RetouchLiveFrame => {
    const rect = changed && image ? widen(changed, margin, image) : null;
    return { type: "frame", stroke, rect, data: rect && image ? copyRect(image, rect) : null, done };
  };

  return (request) => {
    if (request.type === "open") {
      image = { data: request.pixels, width: request.width, height: request.height };
      active = null;
      return null;
    }
    if (request.type === "warm") {
      warmWetMixModel(request.mixModel);
      return null;
    }
    if (!image) return null;
    if (request.type === "begin") {
      const tiles = keepTouchedTiles(image);
      const options = { dabLimit: RETOUCH_LIVE_MAX_DABS, beforeDab: tiles.keep };
      active = {
        stroke: request.stroke, margin: request.margin,
        session: beginSession(image, request.tool, options), undo: tiles.restore,
      };
      return null;
    }
    if (active?.stroke !== request.stroke) return null;
    if (request.type === "points") {
      return frame(active, active.session.extend(readPoints(request.samples)), false);
    }
    const ended = active;
    active = null;
    if (request.type === "end") return frame(ended, ended.session.finish(), true);
    ended.undo();
    return frame(ended, null, true);
  };
}
