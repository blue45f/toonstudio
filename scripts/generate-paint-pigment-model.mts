/**
 * 물감 혼합기(toonstudio-paint-pigment-v1)의 안료 상수를 생성한다. 개발 전용이며 결정적이다.
 *
 * 무엇을 하는가
 *  1. third_party/usgs-spectral-library/pigment-reflectance.csv 의 실측 반사율(이산화티타늄·한자 옐로·프탈로시아닌
 *     블루)과 아래 설계 상수로 네 물감의 흡수·산란 비(K/S)를 400~700nm 31밴드에서 만든다.
 *  2. 색 물감마다 K와 S에 같은 배율을 곱해 세기를 맞춘다. 규칙은 한 문장이다:
 *     "흰색과 1:1로 섞은 색의 OKLab 명도가 두 끝 명도의 한가운데가 되게 한다."
 *  3. 저장소의 관찰자·광원(spectral-pigment-mixing-provider)으로 반사 스펙트럼 → 선형 sRGB 행렬(3×31)을 뽑는다.
 *     흰 물감이 정확히 무채색이 되도록 밴드마다 흰 물감 자신의 반사율로 나눈다(매체 기준 상대 측색).
 *  4. 결과를 brush/stroke-sandbox/pigment/paint-pigment-model.generated.ts 로 쓴다.
 *
 * 무엇이 실측이고 무엇이 합성인가
 *  - 흰색: 실측 그대로다.
 *  - 노랑: 실측 곡선을 30nm 짧은 쪽으로 옮기고(레몬 옐로) 배율과 바닥 흡수를 더했다.
 *  - 파랑: 520nm 미만만 실측이다. 그 위는 표본이 너무 어두워 측정값이 바닥에 붙어 있으므로 합성 띠로 채웠다.
 *    띠의 위치 504·537·629·689nm 는 α형 구리 프탈로시아닌 박막에서 보고된 흡수 에너지 2.46·2.31·1.97·1.80 eV 를
 *    파장으로 바꾼 값이고(Popielarski 외, 2022, https://doi.org/10.3390/ijms231911055), 폭과 세기는 설계값이다.
 *  - 자홍: 모두 합성이다. 퀴나크리돈처럼 초록을 흡수하고 600nm 앞에서 급히 투명해지는 모양만 빌렸다.
 *  - 산란의 파장 의존성은 네 물감 모두 설계값이다.
 *
 * 상용·비상업 라이선스 혼색 라이브러리의 코드·표·상수·출력값은 보지도 쓰지도 않았다. 입력은 위 CSV, 이 파일의
 * 상수, 교과서의 Kubelka–Munk·Saunderson 식, CIE 측색뿐이다.
 *
 * 사용법(저장소 루트에서)
 *   ./node_modules/.bin/tsx scripts/generate-paint-pigment-model.mts            # 생성 파일을 쓴다(같으면 건드리지 않는다)
 *   ./node_modules/.bin/tsx scripts/generate-paint-pigment-model.mts --check    # 최신이 아니면 종료 코드 1
 *   ./node_modules/.bin/tsx scripts/generate-paint-pigment-model.mts --report   # 기준표(새 모델·기존 모델·단순 평균 비교)
 *
 * 종료 코드: 0 정상 / 1 생성 파일이 최신이 아님 / 2 사용법 오류.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  STUDIO_SPECTRAL_PIGMENT_MIN_WAVELENGTH_NM,
  STUDIO_SPECTRAL_PIGMENT_SAMPLE_COUNT,
  STUDIO_SPECTRAL_PIGMENT_WAVELENGTH_STEP_NM,
  createStudioSpectralPigmentRecipe,
  mixStudioSpectralPigmentRecipe,
} from "../apps/web/src/domains/creator/workspace/spectral-pigment-mixing-provider";

const REPO_ROOT = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
export const GENERATED_MODEL_RELATIVE_PATH =
  "apps/web/src/domains/creator/brush/stroke-sandbox/pigment/paint-pigment-model.generated.ts";
export const REFLECTANCE_CSV_RELATIVE_PATH = "third_party/usgs-spectral-library/pigment-reflectance.csv";
const SCRIPT_COMMAND = "./node_modules/.bin/tsx scripts/generate-paint-pigment-model.mts";

/** 안료 순서. 농도 배열과 생성 파일의 행 순서가 모두 이 순서를 따른다. */
const PIGMENT_IDS = ["white", "yellow", "blue", "magenta"] as const;
const BAND_COUNT = STUDIO_SPECTRAL_PIGMENT_SAMPLE_COUNT;
const WAVELENGTHS: readonly number[] = Array.from(
  { length: BAND_COUNT },
  (_, band) => STUDIO_SPECTRAL_PIGMENT_MIN_WAVELENGTH_NM + band * STUDIO_SPECTRAL_PIGMENT_WAVELENGTH_STEP_NM,
);
/** `--check`가 숫자를 비교할 때 허용하는 절대 오차(수학 라이브러리의 마지막 자리 차이 흡수용). */
const CHECK_ABSOLUTE_TOLERANCE = 1e-9;

/** 좌우 폭이 다를 수 있는 가우스 흡수 띠. 세기는 흰색 산란을 1로 본 K/S 단위다. */
interface AbsorptionBand {
  readonly center: number;
  readonly strength: number;
  readonly widthBelow: number;
  readonly widthAbove: number;
}

/** 1에서 1+gain 으로 넘어가는 완만한 산란 계단. width 가 양수면 긴 파장 쪽, 음수면 짧은 파장 쪽이 높다. */
interface ScatteringStep {
  readonly gain: number;
  readonly center: number;
  readonly width: number;
}

const band = (center: number, strength: number, widthBelow: number, widthAbove = widthBelow): AbsorptionBand => ({
  center, strength, widthBelow, widthAbove,
});

/**
 * 설계 상수. 실측이 정하지 못하는 부분을 여기서 정한다. 값을 고른 기준은 `--report` 의 성질 기준(맑은 초록·주황·보라,
 * 옅은 색의 채도, 무채색 축, 매끄러움)과 "모든 배합이 sRGB 안에 있고 배합→색이 접히지 않는다"는 조건뿐이다.
 */
export const PAINT_PIGMENT_DESIGN = {
  /** Saunderson 외부 반사율 k1: 굴절률 1.5 도막의 수직 입사 프레넬 반사(4%). 정반사 제외 배치로 쓴다. */
  externalReflectance: 0.04,
  /** Saunderson 내부 반사율 k2: 도막 안에서 바깥으로 나가려다 되돌아오는 확산광 비율의 교과서 값. */
  internalReflectance: 0.6,
  /** 흰 물감의 선형 휘도. 1보다 낮춰 두어야 흰색에 가까운 옅은 색이 sRGB 밖으로 나가지 않는다. */
  whiteLuminance: 0.915,
  yellow: {
    /** 실측 한자 옐로 곡선을 짧은 파장 쪽으로 옮기는 양(nm). 표 간격의 정수배라 보간하지 않는다. */
    shift: 30,
    measuredGain: 0.3,
    /** 모든 파장에 깔리는 약한 흡수. 순색이 sRGB 밖으로 나가는 것을 막는다. */
    baseline: 0.25,
    scattering: { gain: 1, center: 515, width: 8 } satisfies ScatteringStep,
  },
  blue: {
    measuredGain: 0.09,
    /** 실측에서 합성 띠로 넘어가는 지점. 실측 가중치는 이 로지스틱이고 measuredLimit 이상에서는 0이다. */
    handover: { center: 506, width: 4 },
    measuredLimit: 520,
    /** 실측과 겹치는 띠. 실측을 쓰지 않는 만큼만 더해 두 번 세지 않는다. */
    handoverBand: band(504, 2.8, 18),
    bands: [band(537, 2.8, 20), band(629, 24, 26, 28), band(689, 6, 26, 40)],
    scattering: { gain: 1.2, center: 505, width: -12 } satisfies ScatteringStep,
  },
  magenta: {
    bands: [band(491, 30, 24), band(531, 12, 20, 18), band(562, 8, 18, 11)],
    baseline: 1,
    scattering: { gain: 1.2, center: 595, width: 8 } satisfies ScatteringStep,
  },
} as const;

export interface ReflectanceTable {
  readonly wavelengths: readonly number[];
  readonly titaniumDioxide: readonly number[];
  readonly hansaYellow: readonly number[];
  readonly phthalocyanineBlue: readonly number[];
}

const CSV_HEADER = "wavelength_nm,titanium_dioxide_gds798,hansa_yellow_gds785,phthalocyanine_blue_gds799";
const CSV_FIRST_WAVELENGTH = 380;
const CSV_ROW_COUNT = 37;

/** 실측 반사율 CSV를 읽는다. 머리글·줄 수·파장·값 범위가 틀리면 어디가 왜 틀렸는지 알리고 멈춘다. */
export function parseReflectanceCsv(text: string): ReflectanceTable {
  const [header, ...rows] = text.replaceAll("\r\n", "\n").trimEnd().split("\n");
  if (header !== CSV_HEADER) {
    throw new Error(`${REFLECTANCE_CSV_RELATIVE_PATH} 의 머리글이 다릅니다. 기대: ${CSV_HEADER}`);
  }
  if (rows.length !== CSV_ROW_COUNT) {
    throw new Error(`${REFLECTANCE_CSV_RELATIVE_PATH} 의 자료는 ${CSV_ROW_COUNT}줄이어야 합니다(받은 줄 수: ${rows.length}).`);
  }
  const table = rows.map((row, index) => {
    const [wavelength, ...values] = row.split(",").map(Number);
    const expected = CSV_FIRST_WAVELENGTH + index * STUDIO_SPECTRAL_PIGMENT_WAVELENGTH_STEP_NM;
    if (wavelength !== expected) {
      throw new Error(`${REFLECTANCE_CSV_RELATIVE_PATH} 의 ${index + 2}번째 줄 파장은 ${expected}이어야 합니다.`);
    }
    if (values.length !== 3 || !values.every((value) => value > 0 && value < 1)) {
      throw new Error(`${REFLECTANCE_CSV_RELATIVE_PATH} 의 ${wavelength}nm 값은 0과 1 사이의 수 3개여야 합니다.`);
    }
    return { wavelength, values };
  });
  const column = (index: number): readonly number[] => table.map(({ values }) => values[index]);
  return {
    wavelengths: table.map(({ wavelength }) => wavelength),
    titaniumDioxide: column(0),
    hansaYellow: column(1),
    phthalocyanineBlue: column(2),
  };
}

/** 불투명한 층의 확산 반사율 → K/S (Kubelka–Munk). */
const reflectanceToRatio = (reflectance: number): number => (1 - reflectance) ** 2 / (2 * reflectance);
/** K/S → 불투명한 층의 확산 반사율. */
const ratioToReflectance = (ratio: number): number => 1 + ratio - Math.sqrt(ratio * (ratio + 2));

/** 도막 안 반사율 → 바깥에서 재는 반사율(Saunderson, 정반사 제외). */
function saundersonReflectance(internal: number): number {
  const { externalReflectance, internalReflectance } = PAINT_PIGMENT_DESIGN;
  return (1 - externalReflectance) * (1 - internalReflectance) * internal / (1 - internalReflectance * internal);
}

const logistic = (value: number): number => 1 / (1 + Math.exp(-value));

function bandAbsorption({ center, strength, widthBelow, widthAbove }: AbsorptionBand, wavelength: number): number {
  const distance = (wavelength - center) / (wavelength < center ? widthBelow : widthAbove);
  return strength * Math.exp(-0.5 * distance * distance);
}

const sumOfBands = (bands: readonly AbsorptionBand[], wavelength: number): number =>
  bands.reduce((sum, item) => sum + bandAbsorption(item, wavelength), 0);

const scatteringAt = ({ gain, center, width }: ScatteringStep, wavelength: number): number =>
  1 + gain * logistic((wavelength - center) / width);

export type Concentrations = readonly [number, number, number, number];
export type LinearRgb = readonly [number, number, number];

export interface PaintPigmentModel {
  /** 안료별 흡수 계수 K. 흰 물감의 산란을 1로 본 상대값이다. */
  readonly absorption: readonly (readonly number[])[];
  /** 안료별 산란 계수 S. */
  readonly scattering: readonly (readonly number[])[];
  /** 겉보기 반사율 31개 → 선형 sRGB. 흰 물감이 무채색이 되도록 정규화되어 있다. */
  readonly toLinearSrgb: readonly (readonly number[])[];
  /** 색 물감에 곱한 세기 배율(노랑·파랑·자홍). 보고용이며 이미 K와 S에 들어 있다. */
  readonly strengths: readonly number[];
}

/** 모델의 순방향 계산(검산·세기 결정용). 실행 시간 구현은 paint-pigment-mixer.ts 에 따로 있다. */
export function evaluateLinearRgb(
  model: Pick<PaintPigmentModel, "absorption" | "scattering" | "toLinearSrgb">,
  concentrations: readonly number[],
): LinearRgb {
  const color: [number, number, number] = [0, 0, 0];
  for (let index = 0; index < BAND_COUNT; index += 1) {
    const mixed = (rows: readonly (readonly number[])[]): number =>
      concentrations.reduce((sum, concentration, pigment) => sum + concentration * rows[pigment][index], 0);
    const reflectance = saundersonReflectance(ratioToReflectance(mixed(model.absorption) / mixed(model.scattering)));
    for (let channel = 0; channel < 3; channel += 1) color[channel] += reflectance * model.toLinearSrgb[channel][index];
  }
  return color;
}

/** 선형 sRGB → OKLab(Ottosson 공개 행렬). */
function toOkLab([red, green, blue]: LinearRgb): readonly [lightness: number, a: number, b: number] {
  const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const middle = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  return [
    0.2104542553 * long + 0.793617785 * middle - 0.0040720468 * short,
    1.9779984951 * long - 2.428592205 * middle + 0.4505937099 * short,
    0.0259040371 * long + 0.7827717662 * middle - 0.808675766 * short,
  ];
}

export const okLabLightness = (color: LinearRgb): number => toOkLab(color)[0];

/**
 * 저장소의 분광 파이프라인에서 밴드별 반사율 → 선형 sRGB 행렬을 뽑는다.
 * 파이프라인이 반사율 하한을 두므로, 모두 하한인 스펙트럼을 빼고 하한만큼 비율을 되돌린다.
 */
function probeSpectrumToLinearSrgb(): readonly (readonly number[])[] {
  const probe = (litBand: number | "none" | "all"): LinearRgb => {
    const reflectance = WAVELENGTHS.map((_, index) => (litBand === "all" || litBand === index ? 1 : 0));
    const created = createStudioSpectralPigmentRecipe({ pigments: [{ id: "probe", reflectance, weight: 1, concentration: 1 }] });
    if (created.status !== "ready") throw new Error(`분광 파이프라인이 탐침 스펙트럼을 거부했습니다: ${created.path}`);
    return mixStudioSpectralPigmentRecipe(created.recipe).artifact.sceneLinearRgb;
  };
  const dark = probe("none");
  const white = probe("all");
  const columns = WAVELENGTHS.map((_, index) => probe(index));
  return [0, 1, 2].map((channel) => {
    const floor = dark[channel] / white[channel];
    return columns.map((column) => (column[channel] - dark[channel]) / (1 - floor));
  });
}

/** 색 물감의 세기 배율: 흰색과 1:1로 섞은 OKLab 명도가 두 끝의 한가운데가 되는 값을 이분법으로 찾는다. */
function solveStrength(
  whiteRatio: readonly number[],
  absorption: readonly number[],
  scattering: readonly number[],
  toLinearSrgb: readonly (readonly number[])[],
): number {
  const lightness = (strength: number, white: number, color: number): number => okLabLightness(evaluateLinearRgb({
    absorption: [whiteRatio, absorption.map((value) => value * strength)],
    scattering: [whiteRatio.map(() => 1), scattering.map((value) => value * strength)],
    toLinearSrgb,
  }, [white, color]));
  let low = Math.log(1e-3);
  let high = Math.log(1e2);
  for (let iteration = 0; iteration < 60; iteration += 1) {
    const middle = (low + high) / 2;
    const strength = Math.exp(middle);
    const target = (lightness(strength, 1, 0) + lightness(strength, 0, 1)) / 2;
    if (lightness(strength, 0.5, 0.5) < target) high = middle;
    else low = middle;
  }
  return Math.exp((low + high) / 2);
}

/** 실측 표와 설계 상수로 모델을 만든다. 같은 입력이면 같은 결과다. */
export function buildPaintPigmentModel(table: ReflectanceTable): PaintPigmentModel {
  const { yellow, blue, magenta, whiteLuminance } = PAINT_PIGMENT_DESIGN;
  const measuredRatio = (curve: readonly number[], wavelength: number): number =>
    reflectanceToRatio(curve[table.wavelengths.indexOf(wavelength)]);

  const whiteRatio = WAVELENGTHS.map((wavelength) => measuredRatio(table.titaniumDioxide, wavelength));
  const yellowRatio = WAVELENGTHS.map((wavelength) =>
    yellow.measuredGain * measuredRatio(table.hansaYellow, wavelength + yellow.shift) + yellow.baseline);
  const blueRatio = WAVELENGTHS.map((wavelength) => {
    const measuredShare = wavelength < blue.measuredLimit ? logistic((blue.handover.center - wavelength) / blue.handover.width) : 0;
    return measuredShare * blue.measuredGain * measuredRatio(table.phthalocyanineBlue, wavelength)
      + (1 - measuredShare) * bandAbsorption(blue.handoverBand, wavelength)
      + sumOfBands(blue.bands, wavelength);
  });
  const magentaRatio = WAVELENGTHS.map((wavelength) => sumOfBands(magenta.bands, wavelength) + magenta.baseline);

  const whiteReflectance = whiteRatio.map((ratio) => saundersonReflectance(ratioToReflectance(ratio)));
  const toLinearSrgb = probeSpectrumToLinearSrgb().map((row) =>
    row.map((value, index) => value * whiteLuminance / whiteReflectance[index]));

  const absorption: (readonly number[])[] = [whiteRatio];
  const scattering: (readonly number[])[] = [whiteRatio.map(() => 1)];
  const strengths: number[] = [];
  const colors: readonly (readonly [readonly number[], ScatteringStep])[] = [
    [yellowRatio, yellow.scattering], [blueRatio, blue.scattering], [magentaRatio, magenta.scattering],
  ];
  for (const [ratio, step] of colors) {
    const relativeScattering = WAVELENGTHS.map((wavelength) => scatteringAt(step, wavelength));
    const relativeAbsorption = ratio.map((value, index) => value * relativeScattering[index]);
    const strength = solveStrength(whiteRatio, relativeAbsorption, relativeScattering, toLinearSrgb);
    absorption.push(relativeAbsorption.map((value) => value * strength));
    scattering.push(relativeScattering.map((value) => value * strength));
    strengths.push(strength);
  }
  return { absorption, scattering, toLinearSrgb, strengths };
}

/** 숫자를 유효숫자 12자리로 줄여 안정적으로 출력한다(-0은 0으로). */
export function formatGeneratedNumber(value: number): string {
  const rounded = Number(value.toPrecision(12));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function renderRows(rows: readonly (readonly number[])[], labels: readonly string[]): string[] {
  const perLine = 6;
  return rows.flatMap((row, index) => {
    const lines: string[] = [`  // ${labels[index]}`, "  ["];
    for (let start = 0; start < row.length; start += perLine) {
      lines.push(`    ${row.slice(start, start + perLine).map(formatGeneratedNumber).join(", ")},`);
    }
    return [...lines, "  ],"];
  });
}

/** 생성 파일의 전체 텍스트. 시각·경로·환경 정보를 넣지 않아 같은 모델이면 같은 텍스트다. */
export function renderPaintPigmentModelModule(model: PaintPigmentModel): string {
  const { externalReflectance, internalReflectance } = PAINT_PIGMENT_DESIGN;
  const pigmentLabels = ["흰색(실측)", "노랑(실측을 옮기고 조정)", "파랑(520nm 미만 실측, 그 위 합성)", "자홍(합성)"];
  return [
    "/**",
    " * 물감 혼합기 안료 상수 — 생성 파일이다. 직접 고치지 않는다.",
    " *",
    " * 생성기: scripts/generate-paint-pigment-model.mts (개발 전용, 결정적)",
    ` * 재생성: ${SCRIPT_COMMAND}`,
    ` * 최신 여부 검증: ${SCRIPT_COMMAND} --check`,
    " *",
    " * 출처: 흰색·노랑과 파랑의 520nm 미만은 미국 지질조사국 분광 라이브러리 7판(Kokaly 외, 퍼블릭 도메인,",
    " *       https://doi.org/10.5066/F7RR1WDJ)의 실측 반사율을 고쳐 쓴 값이다. 고친 내용은",
    " *       third_party/usgs-spectral-library/README.md 에 있다. 파랑의 나머지, 자홍 전체, 산란의 파장 의존성,",
    " *       물감의 세기는 생성기에 적힌 설계값으로 만든 합성 곡선이며 어떤 제품의 물감을 잰 값도 아니다.",
    " */",
    "",
    "/** 안료 순서. 아래 두 표의 행 순서이자 농도 배열의 순서다. */",
    `export const PAINT_PIGMENT_IDS = [${PIGMENT_IDS.map((id) => JSON.stringify(id)).join(", ")}] as const;`,
    "",
    `/** 스펙트럼 밴드: ${WAVELENGTHS[0]}nm 부터 ${STUDIO_SPECTRAL_PIGMENT_WAVELENGTH_STEP_NM}nm 간격 ${BAND_COUNT}개. */`,
    `export const PAINT_PIGMENT_BAND_COUNT = ${BAND_COUNT};`,
    "",
    "/** Saunderson 표면 보정 상수(교과서 값, 정반사 제외). */",
    `export const PAINT_PIGMENT_EXTERNAL_REFLECTANCE = ${formatGeneratedNumber(externalReflectance)};`,
    `export const PAINT_PIGMENT_INTERNAL_REFLECTANCE = ${formatGeneratedNumber(internalReflectance)};`,
    "",
    "/** 안료별 흡수 계수 K(흰 물감의 산란 = 1). */",
    "export const PAINT_PIGMENT_ABSORPTION: readonly (readonly number[])[] = [",
    ...renderRows(model.absorption, pigmentLabels),
    "];",
    "",
    "/** 안료별 산란 계수 S(흰 물감 = 1). */",
    "export const PAINT_PIGMENT_SCATTERING: readonly (readonly number[])[] = [",
    ...renderRows(model.scattering, PIGMENT_IDS),
    "];",
    "",
    "/** 겉보기 반사율 스펙트럼 → 선형 sRGB. 흰 물감이 무채색이 되도록 밴드마다 흰 물감의 반사율로 나눴다. */",
    "export const PAINT_PIGMENT_TO_LINEAR_SRGB: readonly (readonly number[])[] = [",
    ...renderRows(model.toLinearSrgb, ["적색(R)", "녹색(G)", "청색(B)"]),
    "];",
    "",
  ].join("\n");
}

const NUMBER_PATTERN = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/giu;

export interface CheckResult {
  readonly upToDate: boolean;
  readonly detail: string;
}

/** 두 생성 텍스트를 비교한다. 숫자 외 부분은 같아야 하고 숫자는 절대 오차 안에서 같으면 된다. */
export function compareGeneratedText(actual: string, expected: string): CheckResult {
  if (actual === expected) return { upToDate: true, detail: "텍스트가 일치합니다." };
  const actualLines = actual.replace(NUMBER_PATTERN, "#").split("\n");
  const expectedLines = expected.replace(NUMBER_PATTERN, "#").split("\n");
  for (let line = 0; line < Math.max(actualLines.length, expectedLines.length); line += 1) {
    if (actualLines[line] !== expectedLines[line]) {
      return {
        upToDate: false,
        detail: `구조가 다릅니다(첫 차이: ${line + 1}번째 줄) 디스크: ${JSON.stringify(actualLines[line] ?? "<없음>")} 기대: ${JSON.stringify(expectedLines[line] ?? "<없음>")}`,
      };
    }
  }
  const actualNumbers = actual.match(NUMBER_PATTERN) ?? [];
  const expectedNumbers = expected.match(NUMBER_PATTERN) ?? [];
  for (let index = 0; index < expectedNumbers.length; index += 1) {
    if (!(Math.abs(Number(actualNumbers[index]) - Number(expectedNumbers[index])) <= CHECK_ABSOLUTE_TOLERANCE)) {
      return {
        upToDate: false,
        detail: `${index + 1}번째 숫자가 다릅니다: 디스크 ${actualNumbers[index]}, 기대 ${expectedNumbers[index]} (허용 오차 ${CHECK_ABSOLUTE_TOLERANCE})`,
      };
    }
  }
  return { upToDate: true, detail: `숫자 ${expectedNumbers.length}개가 허용 오차 ${CHECK_ABSOLUTE_TOLERANCE} 안에서 일치합니다.` };
}

/** 주어진 루트의 실측 표로 만들 생성 파일 텍스트. */
function renderFromRoot(root: string): string {
  const source = path.join(root, REFLECTANCE_CSV_RELATIVE_PATH);
  if (!existsSync(source)) {
    throw new Error(`${REFLECTANCE_CSV_RELATIVE_PATH} 가 없습니다. 저장소에서 이 파일을 되돌린 뒤 다시 실행해 주세요.`);
  }
  return renderPaintPigmentModelModule(buildPaintPigmentModel(parseReflectanceCsv(readFileSync(source, "utf8"))));
}

/** 생성 파일이 현재 생성기 출력과 같은지 확인한다. */
export function checkGeneratedModel(root: string = REPO_ROOT): CheckResult {
  const target = path.join(root, GENERATED_MODEL_RELATIVE_PATH);
  if (!existsSync(target)) return { upToDate: false, detail: `${GENERATED_MODEL_RELATIVE_PATH} 가 없습니다.` };
  return compareGeneratedText(readFileSync(target, "utf8"), renderFromRoot(root));
}

/* ------------------------------------------------------------------ 기준표(--report) */

type Bytes = readonly [number, number, number];
/** 0~255 채널 두 색을 비율 t 로 섞어 out 에 쓴다. 두 혼합기의 고속 경로와 같은 모양이다. */
type MixInto = (r0: number, g0: number, b0: number, r1: number, g1: number, b1: number, t: number, out: Float64Array) => void;

interface Lch {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

/** 1:1 혼합 하나와 견줄 값들. plain 은 같은 두 색의 단순 평균이다. */
interface PairSample {
  readonly mixed: Lch;
  readonly ends: readonly [Lch, Lch];
  readonly plain: Lch;
}

/** 기준 항목의 이름과 지켰는지 여부. */
type Verdict = readonly (readonly [name: string, kept: boolean])[];

interface PairCriterion {
  readonly title: string;
  readonly pairs: readonly (readonly [string, string])[];
  readonly judge: (sample: PairSample) => Verdict;
}

const parseHex = (code: string): Bytes => {
  const value = Number.parseInt(code.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
};
const formatHex = (bytes: Bytes): string => `#${bytes.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

/** 0~255 감마 인코딩 sRGB → OKLCH. 색상각은 0~360도다. */
function toOkLch(bytes: Bytes): Lch {
  const linear = (value: number): number => (value <= 0.04045 * 255 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  const [l, a, b] = toOkLab([linear(bytes[0]), linear(bytes[1]), linear(bytes[2])]);
  return { l, c: Math.hypot(a, b), h: (Math.atan2(b, a) * 180 / Math.PI + 360) % 360 };
}

function mixBytes(into: MixInto, a: Bytes, b: Bytes, t: number): Bytes {
  const out = new Float64Array(3);
  into(a[0], a[1], a[2], b[0], b[1], b[2], t, out);
  return [out[0], out[1], out[2]];
}

const mixPlainInto: MixInto = (r0, g0, b0, r1, g1, b1, t, out) => {
  out[0] = r0 + (r1 - r0) * t;
  out[1] = g0 + (g1 - g0) * t;
  out[2] = b0 + (b1 - b0) * t;
};

/** 색상각 from 에서 to 로 가는 부호 있는 최단 각도(-180~180). */
const hueShift = (from: number, to: number): number => ((to - from + 540) % 360) - 180;

/** 두 끝(무채색은 뺀다)이 이루는 짧은 호에서 색상각이 벗어난 정도. */
function hueEscape({ mixed, ends }: PairSample): number {
  const shifts = ends.filter(({ c }) => c > 0.02).map(({ h }) => hueShift(h, mixed.h));
  const inside = shifts.length === 2 && shifts[0] * shifts[1] <= 0 && Math.abs(shifts[0] - shifts[1]) < 180;
  return inside ? 0 : Math.min(...shifts.map(Math.abs));
}

const meanLightnessGap = ({ mixed, ends }: PairSample): number => Math.abs(mixed.l - (ends[0].l + ends[1].l) / 2);
const judgeVivid = (hueFrom: number, hueTo: number, chroma: number) => ({ mixed }: PairSample): Verdict =>
  [["색상", mixed.h >= hueFrom && mixed.h <= hueTo], ["채도", mixed.c >= chroma]];
const judgeGreen = (chroma: number) => (sample: PairSample): Verdict => [
  ...judgeVivid(120, 160, chroma)(sample),
  ["명도", sample.mixed.l >= Math.min(sample.ends[0].l, sample.ends[1].l) && meanLightnessGap(sample) <= 0.12],
];
const judgeTint = (sample: PairSample): Verdict =>
  [["채도", sample.mixed.c > sample.plain.c], ["명도", meanLightnessGap(sample) <= 0.08]];

const PAIR_CRITERIA: readonly PairCriterion[] = [
  {
    title: "진한 파랑 + 노랑 = 맑은 초록 (h 120~160, C 0.12 이상, L 은 어두운 끝 이상이고 평균과 0.12 이내)",
    pairs: [["#002185", "#fcd300"], ["#0091c8", "#ffe000"]],
    judge: judgeGreen(0.12),
  },
  {
    title: "밝은 파랑 + 노랑 = 맑은 초록 (C 0.10 이상, 나머지는 위와 같음)",
    pairs: [["#2a6fdb", "#fdd835"], ["#4fc3f7", "#fdd835"]],
    judge: judgeGreen(0.1),
  },
  {
    title: "빨강·자홍 + 노랑 = 주황·다홍 (h 35~70, C 0.15 이상)",
    pairs: [["#d8232a", "#fdd835"], ["#e0218a", "#ffdd00"]],
    judge: judgeVivid(35, 70, 0.15),
  },
  { title: "자홍 + 파랑 = 보라 (h 290~325, C 0.13 이상)", pairs: [["#d6006c", "#1f4fd8"]], judge: judgeVivid(290, 325, 0.13) },
  {
    title: "파랑 + 흰색 (단순 평균보다 C 가 높고, L 은 평균과 0.08 이내이며, h 가 청록 쪽으로 줄어듦)",
    pairs: [["#1e40af", "#ffffff"], ["#002185", "#ffffff"]],
    judge: (sample) => [...judgeTint(sample), ["색상", hueShift(sample.ends[0].h, sample.mixed.h) < 0]],
  },
  {
    title: "빨강·자홍 + 흰색 (단순 평균보다 C 가 높고, L 은 평균과 0.08 이내)",
    pairs: [["#d8232a", "#ffffff"], ["#d6006c", "#ffffff"]],
    judge: judgeTint,
  },
  {
    title: "보색 = 갈색·올리브·회색 (C 0.13 이하)",
    pairs: [["#d8232a", "#1b8a3a"], ["#fb8c00", "#2a6fdb"], ["#8e24aa", "#fdd835"]],
    judge: ({ mixed }) => [["채도", mixed.c <= 0.13]],
  },
  {
    title: "흔한 색 (h 는 두 끝 사이이거나 가까운 끝과 20도 이내, C 는 진한 끝 + 0.01 이하)",
    pairs: [["#f5cba7", "#6e4b3a"], ["#f5cba7", "#d8232a"], ["#81d4fa", "#ffffff"]],
    judge: (sample) => [
      ["색상", hueEscape(sample) <= 20],
      ["채도", sample.mixed.c <= Math.max(sample.ends[0].c, sample.ends[1].c) + 0.01],
    ],
  },
];

/** Park–Miller 선형 합동 생성기. 같은 시드면 같은 색을 낸다. */
function createByteRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return Math.floor(state / 2147483647 * 256);
  };
}

const largestChange = (a: Bytes, b: Bytes): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/** 회색끼리 섞었을 때의 가장 큰 채도와, 명도가 비율을 따라 한 번이라도 줄었는지. */
function measureGreys(into: MixInto): { readonly chroma: number; readonly monotone: boolean } {
  let chroma = 0;
  let monotone = true;
  for (let dark = 0; dark < 255; dark += 17) {
    for (let light = dark + 17; light <= 255; light += 17) {
      let previous = -1;
      for (let step = 0; step <= 32; step += 1) {
        const { l, c } = toOkLch(mixBytes(into, [dark, dark, dark], [light, light, light], step / 32));
        chroma = Math.max(chroma, c);
        monotone &&= l >= previous - 1e-9;
        previous = l;
      }
    }
  }
  return { chroma, monotone };
}

/** 비율을 1/256 씩 옮길 때 가장 큰 채널 변화를 허용치(평균 변화의 3배 + 1/255)로 나눈 값. */
function measureLargestStep(into: MixInto, a: Bytes, b: Bytes): number {
  let previous = mixBytes(into, a, b, 0);
  let largest = 0;
  let total = 0;
  for (let step = 1; step <= 256; step += 1) {
    const current = mixBytes(into, a, b, step / 256);
    largest = Math.max(largest, largestChange(previous, current));
    total += largestChange(previous, current);
    previous = current;
  }
  return largest / (3 * total / 256 + 1);
}

/** 한 채널을 8비트로 한 단계 바꿨을 때 결과가 가장 크게 바뀐 양(0~255 단위). */
function measureNeighborChange(into: MixInto): number {
  const random = createByteRandom(19);
  let worst = 0;
  for (let index = 0; index < 5000; index += 1) {
    const a: Bytes = [random(), random(), random()];
    const b: Bytes = [random(), random(), random()];
    const t = random() / 255;
    const neighbor: [number, number, number] = [a[0], a[1], a[2]];
    neighbor[index % 3] += neighbor[index % 3] === 255 ? -1 : 1;
    worst = Math.max(worst, largestChange(mixBytes(into, a, b, t), mixBytes(into, neighbor, b, t)));
  }
  return worst;
}

/** 첫 호출(표 굽기 포함)과 그 뒤 혼합 한 번의 시간. 다른 측정보다 먼저 불러야 첫 호출이 잡힌다. */
function measureSpeed(into: MixInto): { readonly firstCallMs: number; readonly perMixUs: number } {
  const out = new Float64Array(3);
  const start = performance.now();
  into(0, 33, 133, 252, 211, 0, 0.5, out);
  const firstCallMs = performance.now() - start;
  const random = createByteRandom(97);
  const channels = Float64Array.from({ length: 4096 }, random);
  const run = (count: number): number => {
    const from = performance.now();
    for (let index = 0; index < count; index += 1) {
      const at = index * 7 & 4088;
      into(channels[at], channels[at + 1], channels[at + 2], channels[at + 3], channels[at + 4], channels[at + 5], (index & 255) / 256, out);
    }
    return performance.now() - from;
  };
  run(100_000);
  return { firstCallMs, perMixUs: run(500_000) * 1000 / 500_000 };
}

/** 한글이 두 칸을 차지한다고 보고 오른쪽을 빈칸으로 채운다. */
const padCell = (text: string, width: number): string =>
  text + " ".repeat(Math.max(1, width - text.length - (text.match(/[가-힣]/gu)?.length ?? 0)));

const describeVerdict = (verdict: Verdict): string => {
  const missed = verdict.filter(([, kept]) => !kept).map(([name]) => name);
  return missed.length === 0 ? "통과" : `미달(${missed.join("·")})`;
};

async function printReport(): Promise<void> {
  const check = checkGeneratedModel();
  if (!check.upToDate) console.warn(`주의: 생성 파일이 최신이 아니라서 아래 값은 디스크에 있는 예전 상수의 결과입니다. ${check.detail}\n`);
  // 혼합기는 생성 파일을 읽으므로 여기서만 불러온다. 생성 파일이 없을 때도 이 스크립트로 만들 수 있어야 한다.
  const [paint, latent] = await Promise.all([
    import("../apps/web/src/domains/creator/brush/stroke-sandbox/pigment/paint-pigment-mixer"),
    import("../apps/web/src/domains/creator/brush/stroke-sandbox/pigment/latent-pigment-table"),
  ]);
  const models: readonly (readonly [name: string, into: MixInto])[] = [
    ["새 물감 모델", paint.mixSrgb8PaintPigmentInto],
    ["기존 잠재 안료", latent.mixSrgb8LatentPigmentTableInto],
    ["단순 평균", mixPlainInto],
  ];
  const speeds = models.map(([, into]) => measureSpeed(into));
  const printRow = (label: string, cells: readonly string[], labelWidth: number, cellWidth: number): void =>
    console.log(`  ${padCell(label, labelWidth)}${cells.map((cell) => padCell(cell, cellWidth)).join("")}`.trimEnd());

  console.log("1:1 혼합. 칸마다 색, OKLab 명도 L, OKLCH 채도 C, 색상각 h, 판정 순서입니다.");
  printRow("", models.map(([name]) => name), 21, 46);
  for (const { title, pairs, judge } of PAIR_CRITERIA) {
    console.log(`\n${title}`);
    for (const [first, second] of pairs) {
      const [a, b] = [parseHex(first), parseHex(second)];
      const plain = toOkLch(mixBytes(mixPlainInto, a, b, 0.5));
      printRow(`${first} + ${second}`, models.map(([, into]) => {
        const color = mixBytes(into, a, b, 0.5);
        const mixed = toOkLch(color);
        const verdict = describeVerdict(judge({ mixed, ends: [toOkLch(a), toOkLch(b)], plain }));
        return `${formatHex(color)} L${mixed.l.toFixed(3)} C${mixed.c.toFixed(3)} h${mixed.h.toFixed(0)} ${verdict}`;
      }), 21, 46);
    }
  }

  const random = createByteRandom(77);
  const corners = Array.from({ length: 8 }, (_, mask): Bytes => [(mask & 1) * 255, ((mask >> 1) & 1) * 255, ((mask >> 2) & 1) * 255]);
  const gradients: readonly (readonly [Bytes, Bytes])[] = [
    ...PAIR_CRITERIA.flatMap(({ pairs }) => pairs.map(([a, b]) => [parseHex(a), parseHex(b)] as const)),
    ...corners.flatMap((a, index) => corners.slice(index + 1).map((b) => [a, b] as const)),
    ...Array.from({ length: 500 }, (): readonly [Bytes, Bytes] => [[random(), random(), random()], [random(), random(), random()]]),
  ];
  const limited = (value: number, limit: number, digits: number): string => `${value.toFixed(digits)} ${value <= limit ? "통과" : "미달"}`;
  const greys = models.map(([, into]) => measureGreys(into));
  const axisRows: readonly (readonly [string, readonly string[]])[] = [
    ["회색 혼합의 최대 채도 (0.015 이하)", greys.map(({ chroma }) => limited(chroma, 0.015, 4))],
    ["회색 혼합의 명도가 비율을 따라 단조로움", greys.map(({ monotone }) => (monotone ? "통과" : "미달"))],
    [
      `가장 큰 한 걸음 ÷ 허용치, ${gradients.length}쌍 (1 이하)`,
      models.map(([, into]) => limited(gradients.reduce((worst, [a, b]) => Math.max(worst, measureLargestStep(into, a, b)), 0), 1, 3)),
    ],
    ["이웃한 8비트 입력의 최대 변화 (6/255 이하)", models.map(([, into]) => limited(measureNeighborChange(into), 6, 2))],
    ["첫 호출(표 굽기 포함)", speeds.map(({ firstCallMs }) => `${firstCallMs.toFixed(0)}ms`)],
    ["혼합 한 번", speeds.map(({ perMixUs }) => `${perMixUs.toFixed(2)}µs`)],
  ];
  console.log("\n무채색 축·매끄러움·속도");
  printRow("", models.map(([name]) => name), 46, 18);
  for (const [label, cells] of axisRows) printRow(label, cells, 46, 18);
}

/* ------------------------------------------------------------------ 명령행 */

const USAGE = [
  "사용법: tsx scripts/generate-paint-pigment-model.mts [--check | --report]",
  "  (인자 없음)  생성 파일을 씁니다. 내용이 같으면 건드리지 않습니다.",
  "  --check      생성 파일이 최신인지 확인합니다. 최신이 아니면 종료 코드 1입니다.",
  "  --report     새 물감 모델·기존 잠재 안료·단순 평균의 기준표를 출력합니다. 파일을 쓰지 않습니다.",
].join("\n");

async function main(args: readonly string[]): Promise<number> {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check" && args[0] !== "--report")) {
    console.error(`알 수 없는 인자이거나 모드가 둘 이상입니다: ${args.join(" ")}\n${USAGE}`);
    return 2;
  }
  if (args[0] === "--check") {
    const result = checkGeneratedModel();
    if (result.upToDate) {
      console.log(`${GENERATED_MODEL_RELATIVE_PATH} 는 최신입니다. ${result.detail}`);
      return 0;
    }
    console.error(`${GENERATED_MODEL_RELATIVE_PATH} 가 최신이 아닙니다. ${result.detail}\n다시 만들려면: ${SCRIPT_COMMAND}`);
    return 1;
  }
  if (args[0] === "--report") {
    await printReport();
    return 0;
  }
  const target = path.join(REPO_ROOT, GENERATED_MODEL_RELATIVE_PATH);
  const text = renderFromRoot(REPO_ROOT);
  if (existsSync(target) && readFileSync(target, "utf8") === text) {
    console.log(`${GENERATED_MODEL_RELATIVE_PATH} 는 이미 최신입니다. 파일을 건드리지 않았습니다.`);
    return 0;
  }
  writeFileSync(target, text);
  console.log(`${GENERATED_MODEL_RELATIVE_PATH} 를 썼습니다.`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
