/**
 * @file chunked-sqlite-tone-noise.ts
 * @description 레이어 효과 '톤'의 노이즈 망점을 CLIP STUDIO PAINT 5.1.5(macOS)가 찍는 식대로 만든다(32차 개정, 설계 문서 3.21절).
 *
 * 노이즈 망점에는 되풀이하는 칸이 없다. 매끄럽게 오르내리는 기울기 노이즈(Ken Perlin, 1985)를 문턱으로 써서, 농도만큼 낮은 곳에 점을 찍는다.
 * 알갱이의 크기는 설정한 값으로만 정해지고 해상도와는 상관없다. 길쭉하게 하면 알갱이가 톤의 각도를 따라 늘어난다.
 *
 * 노이즈의 표(기울기 256개와 섞은 차례)는 데이터로 옮기지 않는다. Perlin이 공개한 초기화 절차를, 씨앗이 1이고 곱수가 22695477인 선형 합동
 * 난수로 돌리면 CSP의 표와 끝자리까지 같은 값이 나온다. 그래서 알갱이의 자리까지 CSP와 같다. 사실의 출처는 정적 분석(R1)이다. 표본 파일에는
 * 켜진 톤이 없고, CSP가 그린 노이즈 망점과는 견주지 못했다.
 */
import { CLIP_TONE_LEVELS, type ClipToneScreen, type ClipToneValues } from "./chunked-sqlite-tone-screen";

/** 톤의 모양이 노이즈인 번호. */
export const CLIP_TONE_NOISE_SHAPE = 7;

export interface ClipToneNoise {
  readonly noise: {
    /** 알갱이의 크기(10~1000). 기울기를 둔 격자의 한 칸이 이 값의 0.06375배(px)다. */
    readonly size: number;
    /** 알갱이를 각도의 방향으로 늘이는 정도(0~1000). (값 + 10) ÷ 10배로 늘인다. */
    readonly stretch: number;
  };
  /** 각도(도). 시계 방향이다. */
  readonly angle: number;
  /** CSP가 망점을 계산하는 방법의 번호. */
  readonly calculation: number;
  /** 망점의 격자를 옮긴 거리(px). */
  readonly offset: { readonly x: number; readonly y: number };
}

/** 기울기를 두는 격자가 되풀이하는 칸의 수. */
const CELLS = 256;
const LAST = CELLS - 1;
/** 노이즈의 자리에 더하는 수. CSP는 단정도로 더하므로 자리가 1/128칸으로 끊긴다. */
const ORIGIN = 65_536;
const WHITE = 255;
/** 크기가 1인 알갱이의 진동수. */
const BASE_FREQUENCY = 4000 / WHITE;
const [LOWEST, HIGHEST] = [Math.fround(0.002), Math.fround(0.998)];
/** 두 방향의 진동수가 모두 이보다 크면 한 번 더 촘촘하게 한다. */
const FINE_FREQUENCY = Math.fround(0.99);
const FINE_OCTAVE = 1.5;
/** 이 계산 번호부터 찍는 넓이가 농도와 같도록 문턱을 고친다. */
const EVEN_CALCULATION = 200;
/** 고친 문턱을 구하려고 노이즈를 재는 네모의 한 변(px). */
const SURVEY_EDGE = 512;

const clamp = (value: number, lowest: number, highest: number): number => Math.min(highest, Math.max(lowest, value));
const smooth = (value: number): number => value * value * (3 - 2 * value);

/** 자리 (x, y)의 노이즈. 0 위아래로 1을 넘지 않게 오르내린다. */
type Noise = (x: number, y: number) => number;

/** Perlin의 기울기 노이즈. 격자의 꼭짓점 넷에 둔 기울기로 잰 높이를 부드럽게 잇는다. */
function createGradientNoise(): Noise {
  let state = 1;
  const next = (): number => {
    state = (Math.imul(state, 22_695_477) + 1) | 0;
    return (state >>> 16) & 0x7fff;
  };
  const part = (): number => ((next() % (CELLS * 2)) - CELLS) / CELLS;
  const slopes = new Float64Array(CELLS * 2);
  for (let index = 0; index < CELLS; index += 1) {
    // 절차는 1차원 기울기 하나, 2차원 둘, 3차원 셋을 차례로 뽑는다. 톤은 2차원만 쓴다.
    next();
    const [x, y] = [part(), part()];
    const scale = Math.fround(1 / Math.sqrt(x * x + y * y));
    // CSP는 소수 여섯 자리로 적은 값을 쓴다.
    slopes[index * 2] = Number(Math.fround(x * scale).toFixed(6));
    slopes[index * 2 + 1] = Number(Math.fround(y * scale).toFixed(6));
    for (let skipped = 0; skipped < 3; skipped += 1) next();
  }
  const order = Uint8Array.from({ length: CELLS }, (_value, index) => index);
  for (let index = LAST; index > 0; index -= 1) {
    const other = next() % CELLS;
    const held = order[index]!;
    order[index] = order[other]!;
    order[other] = held;
  }

  /** 꼭짓점 하나의 기울기로 잰 높이. */
  const rise = (corner: number, dx: number, dy: number): number => {
    const slope = order[corner & LAST]! * 2;
    return slopes[slope]! * dx + slopes[slope + 1]! * dy;
  };
  // 화소마다 도는 곳이라 배열을 만들지 않는다.
  return (x, y) => {
    const h = Math.fround(x + ORIGIN);
    const v = Math.fround(y + ORIGIN);
    const column = h | 0;
    const row = v | 0;
    const left = h - column;
    const top = v - row;
    const near = order[column & LAST]! + row;
    const far = order[(column + 1) & LAST]! + row;
    const across = smooth(left);
    const upper = rise(near, left, top);
    const lower = rise(near + 1, left, top - 1);
    const above = upper + across * (rise(far, left - 1, top) - upper);
    const below = lower + across * (rise(far + 1, left - 1, top - 1) - lower);
    return above + smooth(top) * (below - above);
  };
}

/** 노이즈 망점을 찍을 준비를 한다. */
export function createClipToneNoise({ noise, angle, calculation, offset }: ClipToneNoise): ClipToneScreen {
  const turned = clamp(angle, 0, 359);
  const radians = ((turned % 90) * Math.PI) / 180;
  const [sin, cos] = [Math.sin(radians), Math.cos(radians)];
  const frequency = BASE_FREQUENCY / clamp(noise.size, 10, 1000);
  const stretched = frequency / ((clamp(noise.stretch, 0, 1000) + 10) / 10);
  // 격자는 90도 안에서만 돌린다. 그보다 돌아간 각도는 늘이는 변을 바꿔 맞춘다.
  const isAlong = turned % 180 < 90;
  const [across, down] = (isAlong ? [stretched, frequency] : [frequency, stretched]).map((value) => Math.fround(clamp(value, LOWEST, HIGHEST))) as [number, number];
  const octave = across > FINE_FREQUENCY && down > FINE_FREQUENCY ? FINE_OCTAVE : 1;
  const isEven = calculation >= EVEN_CALCULATION;
  /** 노이즈를 0~1로 옮길 때 곱하는 수. */
  const gain = isEven ? 1 / Math.fround(1.1414213) : 1.5 / octave;
  const gradient = createGradientNoise();
  /** 격자를 따라 잰 자리(px)의 높이(0~1). */
  const heightAt = (u: number, v: number): number => clamp(gradient(Math.fround(u * across) * octave, Math.fround(v * down) * octave) * gain + 0.5, 0, 1);

  /** 높이가 `level ÷ 255` 이하인 넓이의 비율. */
  const spread = (): readonly number[] => {
    const counts = new Array<number>(WHITE + 1).fill(0);
    for (let y = 0; y < SURVEY_EDGE; y += 1) for (let x = 0; x < SURVEY_EDGE; x += 1) counts[Math.trunc(heightAt(x - offset.x, y - offset.y) * WHITE)]! += 1;
    let sum = 0;
    return counts.map((count) => (sum += count) / (SURVEY_EDGE * SURVEY_EDGE));
  };
  const areas = isEven ? spread() : null;
  /** 농도(0~255)가 `level`일 때 점을 찍는 가장 높은 자리(0~255). 처음과 끝은 그대로 둔다. */
  const heightFor = (level: number): number => {
    const found = areas === null || level === 0 || level === WHITE ? -1 : areas.findIndex((area) => level / WHITE < area);
    return found === -1 ? level : found;
  };

  const valuesOf = (valueAt: (height: number) => number): ClipToneValues => ({
    readRow: (x, y, row) => {
      const u = y * sin;
      const v = y * cos;
      for (let at = 0; at < row.length; at += 1) row[at] = valueAt(heightAt((x + at) * cos + u, v - (x + at) * sin));
    },
  });
  return {
    isSubstituted: false,
    thresholds: () => {
      const heights = Array.from({ length: WHITE + 1 }, (_value, level) => heightFor(level));
      /** 높이(0~254)마다, 그 자리를 찍는 가장 옅은 농도의 바로 앞. */
      const thresholds = Int16Array.from({ length: WHITE }, (_value, height) => Math.floor((heights.findIndex((highest) => highest > height) * CLIP_TONE_LEVELS) / WHITE) - 1);
      return valuesOf((height) => thresholds[Math.trunc(height * WHITE - 0.5)]!);
    },
    dots: (percent) => {
      const density = clamp(percent, 0, 100) / 100;
      const highest = isEven ? heightFor(Math.trunc(density * WHITE + 0.5)) / WHITE : density;
      return valuesOf((height) => (density === 1 || height < highest ? 1 : 0));
    },
  };
}
