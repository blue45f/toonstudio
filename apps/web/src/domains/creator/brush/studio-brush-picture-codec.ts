/**
 * 회색 그림 한 장을 획이 들고 다닐 만큼 작게 적는 형식 — 푸는 쪽.
 *
 * 획 하나의 저장 한도(16KiB)를 촉·질감·설정이 나눠 쓴다. 칸마다 몇 비트씩 적으면 96칸이 한계라, 8칸 네모마다 밝기를 물결
 * 64개의 세기로 바꾸고 세기를 일정한 간격으로 반올림해 적는다. 종이·천·얼룩은 세기 대부분이 0이라 같은 크기에 몇 배 넓은
 * 그림이 들어간다. 첫 바이트가 간격이고 나머지는 세기를 차례로 적은 산술 부호다.
 *
 * 저장된 획이 이 형식을 쓴다. 차례·상수·확률을 배우는 식을 바꾸면 이미 그린 그림이 달라진다. 덧셈·곱셈·나눗셈과 여기 적은
 * 상수만 쓰므로 어느 기기에서나 텍셀 하나까지 같다.
 */

export interface StudioBrushPicture {
  readonly width: number;
  readonly height: number;
  /** base64. */
  readonly data: string;
}

/** 물결 하나의 세기에서 가장 큰 자릿수. 가장 촘촘한 간격으로 적은 검정–흰색 차이가 들어간다. */
const LARGEST_BITS = 13;
const CONTEXTS_PER_WAVE = 3;
const CONTEXT_SLOTS = 16;
/** 확률을 배우는 속도의 바닥. 처음에는 본 대로 따르고 이만큼 보고 나면 천천히 바꾼다. */
const SLOWEST_LEARNING = 60;
/** 네모 사이의 계단으로 보는 높이(간격의 비율). 두 배를 넘으면 그림의 윤곽으로 보고 그대로 둔다. */
const JOIN = 0.15;

/** cos(n·π/16). */
const COSINES = [
  1, 0.9807852804032304, 0.9238795325112867, 0.8314696123025452, 0.7071067811865476,
  0.5555702330196022, 0.3826834323650898, 0.19509032201612825, 0,
] as const;

/** 물결 여덟 개의 여덟 칸 값(정규 직교). `[물결 * 8 + 칸]` */
export const STUDIO_PICTURE_WAVES = Float64Array.from({ length: 64 }, (_, index) => {
  const wave = index >> 3, turn = (2 * (index & 7) + 1) * wave % 32, folded = turn > 16 ? 32 - turn : turn;
  return (folded > 8 ? -COSINES[16 - folded]! : COSINES[folded]!) * (wave ? 0.5 : COSINES[4] / 2);
});

/** 간격 부호 0..255. 열여섯마다 두 배가 된다. */
export function studioPictureStep(code: number): number {
  return (16 + (code & 15)) * (1 << (code >> 4)) / 64;
}

/** 자리마다 0이 나올 확률(16비트). 읽는 쪽과 쓰는 쪽이 같은 차례로 배운다. */
export class StudioPictureOdds {
  private readonly zero = new Uint16Array(64 * CONTEXTS_PER_WAVE * CONTEXT_SLOTS).fill(32_768);
  private readonly seen = new Uint8Array(64 * CONTEXTS_PER_WAVE * CONTEXT_SLOTS);

  /** `range`에서 0의 몫. 자리가 -1이면 반반이다. */
  share(range: number, context: number): number {
    return context < 0 ? range >>> 1 : (range >>> 16) * this.zero[context]!;
  }

  learn(context: number, bit: number): void {
    if (context < 0) return;
    const seen = this.seen[context]!;
    this.zero[context]! += Math.trunc(((bit ? 64 : 65_472) - this.zero[context]!) / (seen + 1.5));
    if (seen < SLOWEST_LEARNING) this.seen[context] = seen + 1;
  }
}

/**
 * 세기를 정해진 차례로 지나며 한 비트씩 `code`에 넘긴다. 쓰는 쪽은 받은 비트를 적고 그대로 돌려주며, 읽는 쪽은 받은 비트를
 * 무시하고 읽은 비트를 돌려준다. 돌려받은 비트로 만든 세기를 `levels`에 적으므로 두 쪽이 같은 함수를 쓴다. 쓰는 쪽이 자리가
 * 모자라 -1을 돌려주면 그만둔다.
 */
export function walkStudioPictureLevels(levels: Int32Array, across: number, code: (context: number, bit: number) => number): void {
  for (let at = 0; at < levels.length; at += 1) {
    const wave = at & 63, block = at >> 6;
    const left = block % across ? levels[at - 64]! : 0, above = block >= across ? levels[at - 64 * across]! : 0;
    // 첫 물결은 네모의 평균 밝기라 이웃에서 짐작한다. 나머지는 이웃에 같은 물결이 있는지만 본다.
    const guess = wave ? 0 : block % across && block >= across ? (left + above) >> 1 : left + above;
    const context = (wave * CONTEXTS_PER_WAVE + (wave ? Math.min(2, Math.abs(left) + Math.abs(above)) : 0)) * CONTEXT_SLOTS;
    const value = levels[at]! - guess, size = Math.abs(value);
    const any = code(context, size ? 1 : 0);
    if (any < 0) return;
    let read = 0;
    if (any) {
      const negative = code(-1, value < 0 ? 1 : 0);
      let bits = 0;
      while (bits < LARGEST_BITS && code(context + 1 + bits, size >> (bits + 1) ? 1 : 0)) bits += 1;
      read = 1;
      for (let bit = bits - 1; bit >= 0; bit -= 1) read = read * 2 + code(-1, (size >> bit) & 1);
      if (negative) read = -read;
    }
    levels[at] = guess + read;
  }
}

function readLevels(bytes: string, levels: Int32Array, across: number): void {
  const odds = new StudioPictureOdds();
  let at = 1, range = 0xffff_ffff, value = 0;
  // 끝의 0은 적지 않는다. 글자가 모자라도 0으로 이어 읽는다.
  const shift = () => { value = (value * 256 + (bytes.charCodeAt(at) || 0)) % 0x1_0000_0000; at += 1; };
  for (let index = 0; index < 4; index += 1) shift();
  walkStudioPictureLevels(levels, across, (context) => {
    const share = odds.share(range, context), bit = value < share ? 0 : 1;
    if (bit) {
      value -= share;
      range -= share;
    } else range = share;
    odds.learn(context, bit);
    while (range < 0x100_0000) {
      range *= 256;
      shift();
    }
    return bit;
  });
}

/**
 * `first`부터 `stride`씩 떨어진 `count`칸 한 줄에서 네모와 네모 사이의 계단을 잇는다. 네모마다 세기를 따로 반올림하므로
 * 매끈한 결에는 8칸마다 계단이 생긴다. 무늬는 되풀이되므로 줄의 끝과 처음도 잇는다.
 */
function joinBlocks(values: Float64Array, first: number, stride: number, count: number, limit: number): void {
  for (let edge = 0; edge < count; edge += 8) {
    const a = first + (edge + count - 2) % count * stride, b = first + (edge + count - 1) % count * stride;
    const c = first + edge * stride, d = first + (edge + 1) % count * stride;
    const jump = (values[a]! - 4 * values[b]! + 4 * values[c]! - values[d]!) / 8, size = Math.abs(jump);
    const move = Math.sign(jump) * Math.max(0, Math.min(size, 2 * limit - size));
    const lean = Math.min(Math.abs(move) / 2, Math.max(-Math.abs(move) / 2, (values[a]! - values[d]!) / 4));
    values[a]! -= lean;
    values[b]! += move;
    values[c]! -= move;
    values[d]! += lean;
  }
}

/** 0(검정)..255(흰색) 회색 바이트. 글자가 망가졌어도 그림의 크기는 지킨다. */
export function decodeStudioBrushPicture(picture: StudioBrushPicture): Uint8Array {
  return new Uint8Array(new Uint8ClampedArray(decodeStudioBrushPictureValues(picture)).buffer);
}

/** 바이트로 반올림하기 전의 밝기. 0보다 작거나 255보다 큰 값도 나온다. */
export function decodeStudioBrushPictureValues({ width, height, data }: StudioBrushPicture): Float64Array {
  const bytes = atob(data), step = studioPictureStep(bytes.charCodeAt(0) || 0);
  const across = Math.ceil(width / 8), levels = new Int32Array(across * Math.ceil(height / 8) * 64);
  readLevels(bytes, levels, across);
  const values = new Float64Array(width * height), half = new Float64Array(64);
  for (let first = 0; first < levels.length; first += 64) {
    for (let index = 0; index < 64; index += 1) {
      let sum = 0;
      for (let wave = 0; wave < 8; wave += 1) sum += levels[first + (index & 56) + wave]! * STUDIO_PICTURE_WAVES[wave * 8 + (index & 7)]!;
      half[index] = sum * step;
    }
    const block = first >> 6, left = block % across * 8, top = Math.floor(block / across) * 8;
    for (let index = 0; index < 64; index += 1) {
      const x = left + (index & 7), y = top + (index >> 3);
      if (x >= width || y >= height) continue;
      let sum = 128;
      for (let wave = 0; wave < 8; wave += 1) sum += half[wave * 8 + (index & 7)]! * STUDIO_PICTURE_WAVES[wave * 8 + (index >> 3)]!;
      values[y * width + x] = sum;
    }
  }
  for (let y = 0; y < height; y += 1) joinBlocks(values, y * width, 1, width, step * JOIN);
  for (let x = 0; x < width; x += 1) joinBlocks(values, x, width, height, step * JOIN);
  return values;
}
