/**
 * `.clip` 지우개 획이 앞선 획에서 지우는 자리.
 *
 * 지우개도 다른 획처럼 폭 있는 선이거나, 끝 모양 그림을 이어 붙인 그림(리본 브러시)이다. 앞선 획이 선이면 잘라 내고 그림이면 화소를 지운다.
 */
import type { ClipVectorStrokeLine } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-stroke";
import { clipPagePath, simplifyClipInk, type ClipInk, type ClipPagePlacement } from "./clip-ink";
import { createClipInkCutter } from "./clip-ink-cover";
import { clipInkEraser, eraseClipInk, type ClipEraseBudget } from "./clip-ink-erase";
import { eraseClipPicture, paintClipPicture, type ClipPagePicture } from "./clip-page-picture";
import { paintClipInk } from "./clip-plane";

export interface ClipStrokeEraser {
  /** 지우는 곳을 감싼 네모(페이지 px). */
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  /** 지우고 남은 선들. 닿지 않으면 받은 선 하나, 남은 계산 횟수가 모자라면 null이다. */
  readonly eraseInk: (ink: ClipInk) => readonly ClipInk[] | null;
  /** 지우고 남은 그림. 모두 지워졌으면 null이다. */
  readonly erasePicture: (picture: ClipPagePicture) => ClipPagePicture | null;
}

export interface ClipMadeEraser {
  /** 지우는 자리가 없으면 null이다. */
  readonly eraser: ClipStrokeEraser | null;
  /** 눈에 띄게 지우는 양의 절반 넘게가 연해서 지우지 않는지. 가장자리와 가늘어진 끝은 늘 연하므로 있는 것만으로는 세지 않는다. */
  readonly isFaint: boolean;
}

/** 지우개의 진하기가 이보다 연한 자리는 지우지 않는다. */
const ERASER_DENSITY = 0.5;
/** 반지름 × 진하기가 이보다 작은 자리는 지우지 않아도 눈에 띄지 않는다(페이지 px). */
const UNSEEN_ERASE = 0.05;
/** 지운 자리를 재는 간격의 최소(페이지 px). */
const ERASE_STEP = 0.1;

const movedInk = (ink: ClipInk, dx: number, dy: number): ClipInk => ({ ...ink, x: ink.x.map((value) => value + dx), y: ink.y.map((value) => value + dy) });

/** 폭 있는 선으로 된 지우개. */
export function clipLineEraser(line: ClipVectorStrokeLine, opacity: number, placement: ClipPagePlacement, budget: ClipEraseBudget): ClipMadeEraser {
  const { x, y } = line;
  const lengthTo = (index: number): number => (index > 0 && index < x.length ? Math.hypot(x[index]! - x[index - 1]!, y[index]! - y[index - 1]!) : 0);
  let [faint, solid] = [0, 0];
  const radius = Array.from(line.radius, (value, index) => {
    const density = line.density[index]! * opacity;
    // 꼭짓점마다 이웃까지의 절반과 둥근 끝이 지우는 양.
    const amount = value * density * (value + (lengthTo(index) + lengthTo(index + 1)) / 2);
    if (density < ERASER_DENSITY) {
      if (value * density * placement.scale >= UNSEEN_ERASE) faint += amount;
      return 0;
    }
    solid += amount;
    return value * placement.scale;
  });
  const isFaint = faint > solid;
  const ink = simplifyClipInk({ ...clipPagePath(line, placement), radius });
  const eraser = clipInkEraser(ink);
  if (eraser === null) return { eraser, isFaint };
  const { left, top, right, bottom } = eraser;
  return {
    eraser: {
      left,
      top,
      right,
      bottom,
      eraseInk: (piece) => eraseClipInk(piece, eraser, { step: ERASE_STEP, budget }),
      erasePicture: (picture) => eraseClipPicture(picture, (plane, grid) => paintClipInk(plane, grid, movedInk(ink, -picture.x, -picture.y), 1)),
    },
    isFaint,
  };
}

/** 그림으로 된 지우개. */
export function clipPictureEraser(picture: ClipPagePicture, opacity: number, budget: ClipEraseBudget): ClipMadeEraser {
  const { x, y, pixel, width, height, data } = picture;
  // 둘레에 지우지 않는 칸을 한 줄 둔다. 그림 밖의 선은 가장 가까운 그 칸의 값으로 남는다.
  const grid = { step: 1, width: width + 2, height: height + 2, density: 1 / pixel };
  const plane = new Uint8Array(grid.width * grid.height).fill(255);
  let [faint, solid] = [0, 0];
  for (let index = 0; index < width * height; index += 1) {
    const alpha = (data[index * 4 + 3]! / 255) * opacity;
    if (alpha < ERASER_DENSITY) {
      faint += alpha;
      continue;
    }
    solid += alpha;
    plane[(Math.floor(index / width) + 1) * grid.width + (index % width) + 1] = 0;
  }
  const isFaint = faint > solid;
  const cut = createClipInkCutter({ grid, plane }, budget);
  return {
    eraser: {
      left: x,
      top: y,
      right: x + width * pixel,
      bottom: y + height * pixel,
      eraseInk: (ink) => {
        const inside = movedInk(ink, pixel - x, pixel - y);
        const rest = cut(inside);
        if (rest === null) return null;
        return rest.inks[0] === inside ? [ink] : rest.inks.map((piece) => movedInk(piece, x - pixel, y - pixel));
      },
      erasePicture: (other) => eraseClipPicture(other, (cells, own) => paintClipPicture(cells, own, { ...picture, x: x - other.x, y: y - other.y }, opacity)),
    },
    isFaint,
  };
}
