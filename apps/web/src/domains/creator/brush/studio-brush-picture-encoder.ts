/** 회색 그림을 정해진 크기 안에 적는다. 형식은 `studio-brush-picture-codec`이 정한다. */

import {
  STUDIO_PICTURE_WAVES,
  StudioPictureOdds,
  studioPictureStep,
  walkStudioPictureLevels,
  type StudioBrushPicture,
} from "./studio-brush-picture-codec";

/** 가장 성긴 간격의 부호. 여기서는 검정–흰색 무늬의 세기도 모두 0이 된다. */
const COARSEST = 191;
/** 반올림의 문턱. 절반보다 조금 높여 작은 세기를 버리면 같은 크기에 더 촘촘한 간격을 쓸 수 있다. */
const ROUNDING = 0.4;

/** 8칸 네모마다 물결 64개의 세기. 모자라는 칸은 무늬가 되풀이된다고 보고 맞은편에서 채운다. */
function wavesOf(gray: ArrayLike<number>, width: number, height: number, across: number): Float64Array {
  const waves = new Float64Array(across * Math.ceil(height / 8) * 64), half = new Float64Array(64);
  for (let first = 0; first < waves.length; first += 64) {
    const block = first >> 6, left = block % across * 8, top = Math.floor(block / across) * 8;
    for (let row = 0; row < 8; row += 1) {
      const line = (top + row) % height * width;
      for (let wave = 0; wave < 8; wave += 1) {
        let sum = 0;
        for (let cell = 0; cell < 8; cell += 1) sum += (gray[line + (left + cell) % width]! - 128) * STUDIO_PICTURE_WAVES[wave * 8 + cell]!;
        half[row * 8 + wave] = sum;
      }
    }
    for (let index = 0; index < 64; index += 1) {
      let sum = 0;
      for (let cell = 0; cell < 8; cell += 1) sum += half[cell * 8 + (index & 7)]! * STUDIO_PICTURE_WAVES[(index & 56) + cell]!;
      waves[first + index] = sum;
    }
  }
  return waves;
}

/** `limit`을 넘으면 도중에 그만두고 null을 돌려준다. */
function write(waves: Float64Array, across: number, code: number, limit: number): number[] | null {
  const step = studioPictureStep(code), odds = new StudioPictureOdds(), bytes = [code];
  const levels = new Int32Array(waves.length);
  for (let index = 0; index < waves.length; index += 1) {
    levels[index] = Math.sign(waves[index]!) * Math.floor(Math.abs(waves[index]!) / step + ROUNDING);
  }
  let low = 0, range = 0xffff_ffff, held = -1, full = 0, over = false;
  // 자리올림이 앞 바이트로 번질 수 있어, 255가 이어지는 동안은 적지 않고 센다.
  const shift = () => {
    const carry = low >= 0x1_0000_0000 ? 1 : 0;
    if (carry || low < 0xff00_0000) {
      if (held >= 0) bytes.push((held + carry) & 255);
      for (; full; full -= 1) bytes.push((255 + carry) & 255);
      held = Math.floor(low / 0x100_0000) & 255;
    } else full += 1;
    low = low % 0x100_0000 * 256;
  };
  walkStudioPictureLevels(levels, across, (context, bit) => {
    over ||= bytes.length > limit;
    if (over) return -1;
    const share = odds.share(range, context);
    if (bit) {
      low += share;
      range -= share;
    } else range = share;
    odds.learn(context, bit);
    while (range < 0x100_0000) {
      range *= 256;
      shift();
    }
    return bit;
  });
  if (over) return null;
  for (let index = 0; index < 5; index += 1) shift();
  while (bytes.length > 1 && bytes[bytes.length - 1] === 0) bytes.pop();
  return bytes.length > limit ? null : bytes;
}

/** `bytes` 안에 들어가는 가장 촘촘한 간격으로 적는다. 가장 성긴 간격으로도 넘치면 그 그림을 돌려준다. */
export function encodeStudioBrushPicture(width: number, height: number, gray: ArrayLike<number>, bytes: number): StudioBrushPicture {
  const across = Math.ceil(width / 8), waves = wavesOf(gray, width, height, across);
  let finest = 0, coarsest = COARSEST, best = write(waves, across, COARSEST, Infinity)!;
  while (finest < coarsest) {
    const middle = (finest + coarsest) >> 1, written = write(waves, across, middle, bytes);
    if (written) {
      coarsest = middle;
      best = written;
    } else finest = middle + 1;
  }
  return { width, height, data: btoa(String.fromCharCode(...best)) };
}
