/**
 * 문지르기 도장이 끌어올 색.
 *
 * 바로 앞 도장 자리 한 곳의 색만 옮기면, 도장 사이보다 가는 선이 그 간격으로 줄지어 복사되어 빗살처럼 남는다. 그래서 지금 자리에서 두 도장
 * 뒤까지를 고르게 나눠 읽어 평균낸다. 평균 거리는 도장 하나이므로 색이 끌려가는 거리는 그대로이고, 복사본만 이어져 매끄러워진다.
 *
 * 읽을 자리를 가까운 절반(near)과 먼 절반(far)으로 나눠 준다. 물감 방식은 두 절반을 물감으로 섞고, 나머지는 그대로 평균낸다.
 */

/**
 * 절반마다 읽는 자리 수를 두 배로 늘리는 횟수의 상한. 한 절반에 서른두 자리까지 읽으므로, 가로와 세로를 더해 서른한 칸까지는 지나온 칸을
 * 빠짐없이 읽는다. 그보다 멀리 옮기는 큰 붓은 자리 사이가 벌어지지만, 그런 붓에서는 가는 선이 옅게 퍼져 줄지어 보이지 않는다.
 */
const MOST_DOUBLINGS = 5;
/** 자리가 몇이든 한 절반의 합은 색의 이만큼이다. 한 채널이 16비트에 들어간다. */
export const SMUDGE_GROUND_SCALE = 256;

export interface SmudgeGroundBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface SmudgeGround {
  /** 쓰기 전의 색(RGBA). 도장이 닿는 네모와 그 뒤쪽이다. packed 는 같은 메모리를 픽셀마다 한 수로 본다. */
  readonly held: Uint8ClampedArray;
  readonly packed: Uint32Array;
  /** 알파를 곱한 색의 합(색의 SMUDGE_GROUND_SCALE 배). 한 수에 빨강(아래 16비트)과 파랑(위), 초록과 알파를 묶는다. */
  readonly redBlue: Uint32Array;
  readonly greenAlpha: Uint32Array;
  /** 뜬 네모의 왼쪽 위와 너비. (x, y)의 자리는 (y - top) * across + x - left 다. */
  left: number;
  top: number;
  across: number;
  /** 가까운 절반, 먼 절반, 앞 도장 자리로 가는 자리 차이. */
  near: number;
  far: number;
  behind: number;
  /**
   * 네모와 그 뒤쪽의 색을 뜬다. (shiftX, shiftY)는 앞 도장으로 가는 이동이다. straight 는 앞 도장도 같은 쪽에서 왔다는 뜻이다. 아니면 그 뒤는
   * 붓이 지나온 곳이 아니므로 앞 도장까지만 읽는다. 그림 밖은 가장자리 색으로 친다.
   */
  take: (data: Uint8ClampedArray, box: SmudgeGroundBox, shiftX: number, shiftY: number, straight: boolean) => void;
}

/** 이동의 절반. 홀수면 큰 쪽으로 올린다. */
function halfShift(shift: number): number {
  return Math.sign(shift) * Math.ceil(Math.abs(shift) / 2);
}

/**
 * 이동을 처음 자리와, 자리 수를 두 배로 늘리는 걸음들로 나눈다. 반올림해도 평균은 꼭 이동의 절반이다. 자리 차이는 across 를 곱해 한 수로 묶는다.
 *
 * 길이는 가로나 세로로 한 칸씩 가는 계단 길로 잰다. 곧은 거리로 재어 가로와 세로를 똑같이 나누면, 대각선으로 갈 때 짝수 칸은 짝수 칸끼리만
 * 이어져 계단진 선이 체스판 무늬로 번진다.
 */
function splitShift(shiftX: number, shiftY: number, across: number, doublings: number, steps: Int32Array): number {
  const wide = Math.abs(shiftX), size = wide + Math.abs(shiftY);
  const offset = (cells: number, x: number) => Math.sign(shiftY) * (cells - x) * across + Math.sign(shiftX) * x;
  const first = Math.round(size / 2 ** (doublings + 1)), firstX = Math.round((first * wide) / size);
  const length = size - 2 * first, lengthX = wide - 2 * firstX;
  let gone = 0, goneX = 0;
  for (let at = doublings; at >= 1; at -= 1) {
    const step = Math.round(((length - gone) * 2 ** (at - 1)) / (2 ** at - 1));
    gone += step;
    const reachedX = Math.round((gone * lengthX) / length);
    steps[at - 1] = offset(step, reachedX - goneX);
    goneX = reachedX;
  }
  return offset(first, firstX);
}

/** reach 는 가장 큰 도장의 반지름, stride 는 도장 사이의 거리(px)다. width 와 height 는 그림의 크기다. */
export function createSmudgeGround(reach: number, stride: number, width: number, height: number): SmudgeGround {
  const dab = Math.ceil(reach) * 2 + 2, behind = (Math.ceil(stride) + 1) * 2;
  const most = (Math.min(width, dab) + behind) * (Math.min(height, dab) + behind);
  const held = new Uint8ClampedArray(most * 4);
  const packed = new Uint32Array(held.buffer);
  const redBlue = new Uint32Array(most), greenAlpha = new Uint32Array(most);
  const steps = new Int32Array(MOST_DOUBLINGS);

  const ground: SmudgeGround = {
    held, packed, redBlue, greenAlpha,
    left: 0, top: 0, across: 0, near: 0, far: 0, behind: 0,
    take(data, box, shiftX, shiftY, straight) {
      const pullX = straight ? shiftX : halfShift(shiftX), pullY = straight ? shiftY : halfShift(shiftY);
      const left = box.minX + Math.min(0, pullX * 2), top = box.minY + Math.min(0, pullY * 2);
      const across = box.maxX - box.minX + 1 + Math.abs(pullX * 2), down = box.maxY - box.minY + 1 + Math.abs(pullY * 2);
      const from = Math.max(0, left), to = Math.min(width, left + across);
      for (let row = 0; row < down; row += 1) {
        const line = Math.min(height - 1, Math.max(0, top + row)) * width;
        const start = row * across, first = start + from - left, end = start + to - left;
        held.set(data.subarray((line + from) * 4, (line + to) * 4), first * 4);
        if (first > start) packed.fill(packed[first]!, start, first);
        if (end < start + across) packed.fill(packed[end - 1]!, end, start + across);
      }

      const cells = Math.abs(pullX) + Math.abs(pullY);
      // 바로 옆 칸에서 왔으면 그 사이에 읽을 칸이 없다.
      const doublings = cells < 2 ? 0 : Math.min(MOST_DOUBLINGS, Math.ceil(Math.log2(cells + 1)));
      const fine = SMUDGE_GROUND_SCALE / 2 ** doublings;
      const count = across * down;
      for (let at = 0; at < count; at += 1) {
        const color = packed[at]!, alpha = color >>> 24;
        if (alpha === 255) {
          redBlue[at] = (color & 0x00ff_00ff) * fine;
          greenAlpha[at] = ((color >>> 8) & 0x00ff_00ff) * fine;
        } else {
          const scale = (alpha * fine) / 255;
          redBlue[at] = Math.round((color & 255) * scale) + Math.round(((color >>> 16) & 255) * scale) * 0x1_0000;
          greenAlpha[at] = Math.round(((color >>> 8) & 255) * scale) + alpha * fine * 0x1_0000;
        }
      }

      ground.left = left;
      ground.top = top;
      ground.across = across;
      ground.behind = shiftY * across + shiftX;
      const pull = pullY * across + pullX;
      if (doublings === 0) {
        ground.near = pull;
        ground.far = pull;
        return;
      }
      ground.near = splitShift(pullX, pullY, across, doublings, steps);
      ground.far = ground.near + pull;
      // 한 번 지날 때마다 두 자리를 더하므로 몇 번만 지나도 여러 자리의 합이 된다. 아직 더하지 않은 쪽을 읽도록 읽는 쪽부터 훑는다.
      for (let at = 0; at < doublings; at += 1) {
        const step = steps[at]!;
        if (step > 0) {
          for (let to = 0, last = count - step; to < last; to += 1) {
            redBlue[to]! += redBlue[to + step]!;
            greenAlpha[to]! += greenAlpha[to + step]!;
          }
        } else if (step < 0) {
          for (let to = count - 1; to >= -step; to -= 1) {
            redBlue[to]! += redBlue[to + step]!;
            greenAlpha[to]! += greenAlpha[to + step]!;
          }
        } else {
          for (let to = 0; to < count; to += 1) {
            redBlue[to]! *= 2;
            greenAlpha[to]! *= 2;
          }
        }
      }
    },
  };
  return ground;
}
