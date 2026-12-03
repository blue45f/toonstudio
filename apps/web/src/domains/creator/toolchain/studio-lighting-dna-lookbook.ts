/**
 * 비파괴 조명 DNA 룩북 5종, 에피소드 60컷 색온도·노출 일괄 동기화,
 * CSS 필터 + WebGPU 12-float 유니폼 버퍼(`Float32Array(12)`) 생성 엔진.
 *
 * 원본 컷 픽셀 버퍼(`sourcePixels`)를 절대 변조하지 않고 메타 그레이드만 산출한다.
 */

export type LightingDnaPresetId =
  | "seoul-sunset-alley"
  | "midnight-alley-ink"
  | "warm-atelier-daylight"
  | "cold-rain-thriller"
  | "golden-ballroom";

export interface LightingDnaProfile {
  readonly id: LightingDnaPresetId;
  readonly nameKo: string;
  readonly nameEn: string;
  readonly descriptionKo: string;
  readonly moodTagKo: string;
  readonly keyLightColorRgb: readonly [number, number, number];
  readonly rimLightColorRgb: readonly [number, number, number];
  readonly ambientColorRgb: readonly [number, number, number];
  readonly colorTempKelvin: number;
  readonly exposureEv: number;
  readonly contrast: number;
  readonly saturation: number;
  readonly hueShiftDeg: number;
  readonly shadowLift: number;
  readonly vignetteStrength: number;
  readonly sepiaAmount: number;
}

export const LIGHTING_DNA_LOOKBOOK_PRESETS: readonly LightingDnaProfile[] = Object.freeze([
  {
    id: "seoul-sunset-alley",
    nameKo: "서울 노을 골목",
    nameEn: "Seoul Sunset Alley",
    descriptionKo: "황혼의 주황 키라이트와 차가운 남빛 림라이트로 퇴근길 감정선을 살려요.",
    moodTagKo: "감성 드라마",
    keyLightColorRgb: [0.98, 0.58, 0.36],
    rimLightColorRgb: [0.36, 0.46, 0.88],
    ambientColorRgb: [0.28, 0.22, 0.34],
    colorTempKelvin: 3650,
    exposureEv: 0.08,
    contrast: 1.12,
    saturation: 1.14,
    hueShiftDeg: -4,
    shadowLift: 0.06,
    vignetteStrength: 0.24,
    sepiaAmount: 0.14,
  },
  {
    id: "midnight-alley-ink",
    nameKo: "심야 먹빛 골목",
    nameEn: "Midnight Alley Ink",
    descriptionKo: "깊은 청록 그림자와 먹선 대비를 유지해 야간 액션·서스펜스를 선명하게 해요.",
    moodTagKo: "누아르·액션",
    keyLightColorRgb: [0.54, 0.72, 0.96],
    rimLightColorRgb: [0.92, 0.38, 0.46],
    ambientColorRgb: [0.1, 0.14, 0.24],
    colorTempKelvin: 6900,
    exposureEv: -0.14,
    contrast: 1.24,
    saturation: 0.92,
    hueShiftDeg: 8,
    shadowLift: 0.03,
    vignetteStrength: 0.42,
    sepiaAmount: 0.02,
  },
  {
    id: "warm-atelier-daylight",
    nameKo: "따뜻한 아틀리에 자연광",
    nameEn: "Warm Atelier Daylight",
    descriptionKo: "원본 피부톤·선화를 왜곡 없이 살리는 맑은 5200K 주광 기준 룩이에요.",
    moodTagKo: "일상·로맨스",
    keyLightColorRgb: [1, 0.96, 0.9],
    rimLightColorRgb: [0.82, 0.9, 1],
    ambientColorRgb: [0.38, 0.36, 0.34],
    colorTempKelvin: 5200,
    exposureEv: 0.05,
    contrast: 1.04,
    saturation: 1.06,
    hueShiftDeg: 0,
    shadowLift: 0.08,
    vignetteStrength: 0.1,
    sepiaAmount: 0.04,
  },
  {
    id: "cold-rain-thriller",
    nameKo: "차가운 빗속 스릴러",
    nameEn: "Cold Rain Thriller",
    descriptionKo: "채도를 낮춘 7800K 청회색과 네온 시안 림으로 빗속 긴장감을 높여요.",
    moodTagKo: "스릴러·미스터리",
    keyLightColorRgb: [0.58, 0.82, 0.95],
    rimLightColorRgb: [0.34, 0.92, 0.86],
    ambientColorRgb: [0.14, 0.2, 0.28],
    colorTempKelvin: 7800,
    exposureEv: -0.08,
    contrast: 1.18,
    saturation: 0.82,
    hueShiftDeg: 14,
    shadowLift: 0.04,
    vignetteStrength: 0.36,
    sepiaAmount: 0,
  },
  {
    id: "golden-ballroom",
    nameKo: "황금빛 연회장",
    nameEn: "Golden Ballroom",
    descriptionKo: "화려한 샹들리에 금빛 키라이트와 부드러운 하이라이트 글로우를 입혀요.",
    moodTagKo: "로판·판타지",
    keyLightColorRgb: [1, 0.82, 0.48],
    rimLightColorRgb: [0.98, 0.68, 0.78],
    ambientColorRgb: [0.34, 0.26, 0.2],
    colorTempKelvin: 3300,
    exposureEv: 0.14,
    contrast: 1.08,
    saturation: 1.18,
    hueShiftDeg: -6,
    shadowLift: 0.1,
    vignetteStrength: 0.18,
    sepiaAmount: 0.18,
  },
]);

export function getLightingDnaPreset(presetId: LightingDnaPresetId): LightingDnaProfile {
  return (
    LIGHTING_DNA_LOOKBOOK_PRESETS.find((preset) => preset.id === presetId) ??
    LIGHTING_DNA_LOOKBOOK_PRESETS[0]
  );
}

export interface EpisodeLightingCutSample {
  readonly id: string;
  readonly cutNumber: number;
  readonly meanRgb: readonly [number, number, number];
  readonly colorTempKelvin: number;
  readonly exposureEv: number;
  readonly sourcePixels?: Uint8ClampedArray;
}

export interface SyncedCutLightingGrade {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly beforeRgb: readonly [number, number, number];
  readonly syncedRgb: readonly [number, number, number];
  readonly deltaColorTempKelvin: number;
  readonly deltaExposureEv: number;
  readonly nonDestructiveCssFilter: string;
}

export interface EpisodeLightingSyncResult {
  readonly keyPresetId: LightingDnaPresetId;
  readonly totalCuts: number;
  readonly beforeColorVariance: number;
  readonly afterColorVariance: number;
  readonly varianceDropPct: number;
  readonly sourceMutated: false;
  readonly syncedCuts: readonly SyncedCutLightingGrade[];
}

function computeColorVariance(samples: readonly (readonly [number, number, number])[]): number {
  if (samples.length <= 1) return 0;
  const count = samples.length;
  let meanR = 0;
  let meanG = 0;
  let meanB = 0;
  for (const [r, g, b] of samples) {
    meanR += r;
    meanG += g;
    meanB += b;
  }
  meanR /= count;
  meanG /= count;
  meanB /= count;

  let sumSq = 0;
  for (const [r, g, b] of samples) {
    const dr = r - meanR;
    const dg = g - meanG;
    const db = b - meanB;
    sumSq += (dr * dr + dg * dg + db * db) / 3;
  }
  return Number((sumSq / count).toFixed(4));
}

export interface LightingDnaCssAndUniforms {
  readonly cssFilter: string;
  readonly shaderUniforms: Float32Array;
  readonly accentGlowColorCss: string;
}

/**
 * 비파괴 조명 DNA 프로필에서 즉시 미리보기용 CSS filter 문자열과 WebGPU `Float32Array(12)` 유니폼을 생성한다.
 */
export function buildLightingDnaCssAndShaderUniforms(
  dna: LightingDnaProfile,
): LightingDnaCssAndUniforms {
  const brightness = Math.max(0.55, Math.min(1.5, 1 + dna.exposureEv * 0.45));
  const cssFilter = [
    `brightness(${brightness.toFixed(2)})`,
    `contrast(${dna.contrast.toFixed(2)})`,
    `saturate(${dna.saturation.toFixed(2)})`,
    `hue-rotate(${Math.round(dna.hueShiftDeg)}deg)`,
    `sepia(${dna.sepiaAmount.toFixed(2)})`,
  ].join(" ");

  const uniforms = new Float32Array(12);
  uniforms[0] = dna.keyLightColorRgb[0];
  uniforms[1] = dna.keyLightColorRgb[1];
  uniforms[2] = dna.keyLightColorRgb[2];
  uniforms[3] = Math.max(0, Math.min(1, (dna.colorTempKelvin - 2000) / 8000));

  uniforms[4] = dna.rimLightColorRgb[0];
  uniforms[5] = dna.rimLightColorRgb[1];
  uniforms[6] = dna.rimLightColorRgb[2];
  uniforms[7] = dna.exposureEv;

  uniforms[8] = dna.ambientColorRgb[0];
  uniforms[9] = dna.ambientColorRgb[1];
  uniforms[10] = dna.ambientColorRgb[2];
  uniforms[11] = dna.contrast;

  const tempHue = dna.colorTempKelvin <= 4500 ? 48 : dna.colorTempKelvin >= 6500 ? 236 : 168;
  return {
    cssFilter,
    shaderUniforms: uniforms,
    accentGlowColorCss: `oklch(0.72 0.14 ${tempHue})`,
  };
}

/**
 * 키 컷의 조명 DNA를 에피소드 전 컷(예: 60컷)에 비파괴로 동기화해 컷 간 색감 분산을 낮춘다.
 * 입력 컷 배열과 `sourcePixels` 버퍼는 단 한 바이트도 변경하지 않는다.
 */
export function syncLightingDnaAcrossEpisode(
  keyCutDna: LightingDnaProfile,
  cuts: readonly EpisodeLightingCutSample[],
  blendStrength = 0.78,
): EpisodeLightingSyncResult {
  const alpha = Math.max(0.1, Math.min(1, blendStrength));
  const targetRgb: readonly [number, number, number] = [
    Math.round(keyCutDna.keyLightColorRgb[0] * 180 + keyCutDna.ambientColorRgb[0] * 75),
    Math.round(keyCutDna.keyLightColorRgb[1] * 180 + keyCutDna.ambientColorRgb[1] * 75),
    Math.round(keyCutDna.keyLightColorRgb[2] * 180 + keyCutDna.ambientColorRgb[2] * 75),
  ];

  const beforeSamples = cuts.map((cut) => cut.meanRgb);
  const syncedCuts: SyncedCutLightingGrade[] = cuts.map((cut) => {
    const [r, g, b] = cut.meanRgb;
    const syncedRgb: readonly [number, number, number] = [
      Math.round(r + (targetRgb[0] - r) * alpha),
      Math.round(g + (targetRgb[1] - g) * alpha),
      Math.round(b + (targetRgb[2] - b) * alpha),
    ];
    const deltaKelvin = Math.round((keyCutDna.colorTempKelvin - cut.colorTempKelvin) * alpha);
    const deltaExposureEv = Number(((keyCutDna.exposureEv - cut.exposureEv) * alpha).toFixed(3));
    const perCutGrade: LightingDnaProfile = {
      ...keyCutDna,
      exposureEv: keyCutDna.exposureEv + deltaExposureEv * 0.25,
    };
    const { cssFilter } = buildLightingDnaCssAndShaderUniforms(perCutGrade);

    return {
      cutId: cut.id,
      cutNumber: cut.cutNumber,
      beforeRgb: [r, g, b],
      syncedRgb,
      deltaColorTempKelvin: deltaKelvin,
      deltaExposureEv,
      nonDestructiveCssFilter: cssFilter,
    };
  });

  const afterSamples = syncedCuts.map((item) => item.syncedRgb);
  const beforeColorVariance = computeColorVariance(beforeSamples);
  const afterColorVariance = computeColorVariance(afterSamples);
  const varianceDropPct =
    beforeColorVariance > 0
      ? Number(
          Math.max(
            0,
            ((beforeColorVariance - afterColorVariance) / beforeColorVariance) * 100,
          ).toFixed(1),
        )
      : 0;

  return {
    keyPresetId: keyCutDna.id,
    totalCuts: cuts.length,
    beforeColorVariance,
    afterColorVariance,
    varianceDropPct,
    sourceMutated: false,
    syncedCuts,
  };
}
