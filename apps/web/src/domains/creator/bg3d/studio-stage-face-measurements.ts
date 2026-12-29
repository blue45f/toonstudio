import { illustrated } from "./studio-stage-illustrated-models";
import type { WebtoonStageActor } from "./studio-stage-webtoon-scenes";

/** 머리뼈 기준 정면에서 잰 mm 단위 기준점. 앞머리에 가린 쪽은 변위를 0으로 제한한다. */
type FaceFit = {
  readonly lipShade?: number;
  readonly recessedEyes?: readonly [leftX: number, leftY: number, rightX: number, rightY: number];
  readonly lip: readonly [centerX: number, centerY: number, halfWidth: number, front: number, gain: number];
  readonly brow: readonly [leftX: number, leftY: number, rightX: number, rightY: number,
    height: number, width: number, depthLimit: number, leftGain: number, rightGain: number];
  readonly counts: readonly [desktop: number, mobile: number];
};

const fits = {
  seoyun: { lip: [3, 41, 27, 94, 1], brow: [-15, 126, 23, 126, 13, 28, 124, 3.8, 3.8], counts: [52378, 36200] },
  dojin: { lip: [0, 38, 28, 101, 1], brow: [-17, 122, 17, 122, 8, 17, 118, 1.5, 1.5], counts: [53936, 36925] },
  miryeo: { lip: [1, 31, 25, 123, 1], brow: [-17, 115, 18, 115, 9, 25, 146, 2.4, 2.4], counts: [50017, 34564] },
  hajun: { lip: [4, 49, 26, 112, 1], brow: [-9, 127, 15, 127, 6, 25, 126, 0.85, 0.65], counts: [53413, 37020] },
  eunha: { lip: [4, 18, 33, 113, 1], brow: [-15, 113, 21, 113, 9, 32, 147, 1.65, 1.55], counts: [55082, 37292] },
  taeoh: { lip: [1, 39, 28, 98, 1], brow: [-15, 118, 15, 118, 8, 28, 128, 1.95, 0], counts: [78488, 59664] },
  seoha: { lip: [-4, 18, 27, 129, 1], brow: [-43, 157, 30, 157, 25, 39, 153, 3.45, 3.35], counts: [51917, 30027] },
  yugyeom: { lipShade: 0.52, lip: [-9, -19, 29, 109, 1], brow: [-39, 84, 7, 84, 16, 32, 136, 0, 4.1], counts: [53444, 31418] },
  haeri: { lipShade: 0.2, lip: [-9, -13, 25, 129, 1], brow: [-36, 102, 19, 102, 7, 32, 126, 0.5, 0], counts: [53699, 31346] },
  dohun: { lipShade: 0.32, lip: [-5, 24, 37, 172, 1], brow: [-35, 159, 19, 160, 21, 36, 158, 2.65, 2.7], counts: [51711, 29755] },
  hyeonju: { lipShade: 0.41, lip: [-4, 4, 27, 100, 1], brow: [-29, 105, 16, 106, 11, 33, 131, 2.25, 2.25], counts: [50986, 28830] },
  harim: { lipShade: 0.28, lip: [-8, 13, 28, 97, 1], brow: [-45, 106, 13, 108, 17, 33, 116, 0, 1.15], counts: [53094, 30936] },
  "chaeon-ink": { lip: [1, -5, 27, 127, 0.6], brow: [-19, 87, 31, 88, 13, 26, 121, 1.5, 0], counts: [51830, 29816] },
  "kyohan-ink": { recessedEyes: [-49, 38.8, 35.9, 37.1], lipShade: 0.3, lip: [-10, -33, 28, 90, 1], brow: [-36, 66, 13, 66, 6, 23, 121, 0, 0], counts: [55187, 32652] },
  hyeon: { lip: [-3, -24, 25, 77, 1], brow: [-15, 43, 11, 43, 6, 12, 97, 0, 0], counts: [54910, 31852] },
  sian: { lip: [-4, -13, 20, 75, 0.9], brow: [-19, 52, 10, 53, 5, 19, 84, 0, 1.2], counts: [58449, 34443] },
  dahye: { lip: [-2, -39, 18, 72, 0.88], brow: [-18, 29, 11, 29, 7, 18, 90, 1.05, 1.2], counts: [55387, 32857] },
  taekyung: { lip: [15, -20, 24, 85, 0.7], brow: [0, 52, 33, 54, 7, 22, 102, 0, 0], counts: [56705, 33755] },
  hwayun: { lip: [3, -6, 28, 113, 1], brow: [-25, 82, 20, 86, 6, 16, 130, 0, 1.4], counts: [52287, 29557] },
  minjun: { lip: [-7, -11, 19, 80, 1], brow: [-18, 59, 6, 57, 9, 12, 99, 0, 0], counts: [55399, 32298] },
  yeonhwa: { lip: [8, 9, 31, 89, 0.9], brow: [-10, 101, 25, 100, 13, 26, 119, 2.8, 2.5], counts: [49762, 27940] },
  wonjae: { lip: [-11, 14, 45, 132, 1], brow: [-29, 163, 7, 163, 28, 49, 164, 4.7, 4.65], counts: [49116, 27086] },
} as const satisfies Record<WebtoonStageActor, FaceFit>;

// 얼굴을 계측한 22명의 두 해상도만 연결한다. 별칭이나 비슷한 뼈대만으로는 적용하지 않는다.
const models = new Map<string, { readonly fit: FaceFit; readonly vertices: number; readonly hasBrows: boolean }>();
for (const id of Object.keys(fits) as WebtoonStageActor[]) {
  const source = illustrated[id];
  const fit = fits[id];
  const hasBrows = fit.brow[7] > 0 || fit.brow[8] > 0;
  models.set("sha256:" + source.desktop.sha256, { fit, hasBrows, vertices: fit.counts[0] });
  models.set("sha256:" + source.mobile.sha256, { fit, hasBrows, vertices: fit.counts[1] });
}

export function stageFaceMeasurements(verifiedHash: string) {
  return models.get(verifiedHash);
}
