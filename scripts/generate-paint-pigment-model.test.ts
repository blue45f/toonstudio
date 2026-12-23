/**
 * 물감 안료 모델 생성 스크립트 시험. 실측 표의 출처 표기, 곡선의 성질, 결정성을 확인하고
 * `--check` 모드를 실제 프로세스로 실행해 저장소의 생성 파일이 최신임을 증명한다.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import {
  GENERATED_MODEL_RELATIVE_PATH,
  PAINT_PIGMENT_DESIGN,
  REFLECTANCE_CSV_RELATIVE_PATH,
  buildPaintPigmentModel,
  checkGeneratedModel,
  compareGeneratedText,
  evaluateLinearRgb,
  formatGeneratedNumber,
  okLabLightness,
  parseReflectanceCsv,
  renderPaintPigmentModelModule,
} from "./generate-paint-pigment-model.mts";

import type { Concentrations, PaintPigmentModel } from "./generate-paint-pigment-model.mts";
import type { SpawnSyncReturns } from "node:child_process";

const REPO_ROOT = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const SCRIPT_PATH = path.join(REPO_ROOT, "scripts", "generate-paint-pigment-model.mts");
const CSV_TEXT = readFileSync(path.join(REPO_ROOT, REFLECTANCE_CSV_RELATIVE_PATH), "utf8");
const README_TEXT = readFileSync(path.join(REPO_ROOT, "third_party/usgs-spectral-library/README.md"), "utf8");

const buildModel = (): PaintPigmentModel => buildPaintPigmentModel(parseReflectanceCsv(CSV_TEXT));
const bandOf = (wavelength: number): number => (wavelength - 400) / 10;

function runScript(args: readonly string[]): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, ["--import", "tsx", SCRIPT_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 240_000,
  });
}

/** 합이 1인 농도 격자. */
function simplexGrid(divisions: number): readonly Concentrations[] {
  const points: Concentrations[] = [];
  for (let a = 0; a <= divisions; a += 1) {
    for (let b = 0; a + b <= divisions; b += 1) {
      for (let c = 0; a + b + c <= divisions; c += 1) {
        points.push([a / divisions, b / divisions, c / divisions, (divisions - a - b - c) / divisions]);
      }
    }
  }
  return points;
}

const temporaryRoots: string[] = [];

/** 실측 표와 생성 파일만 담은 임시 저장소 루트를 만든다. 생성 파일을 null로 주면 만들지 않는다. */
function createTemporaryRoot(generated: string | null): string {
  const root = mkdtempSync(path.join(tmpdir(), "paint-pigment-model-"));
  temporaryRoots.push(root);
  const files: readonly (readonly [string, string | null])[] = [[REFLECTANCE_CSV_RELATIVE_PATH, CSV_TEXT], [GENERATED_MODEL_RELATIVE_PATH, generated]];
  for (const [relativePath, text] of files) {
    if (text === null) continue;
    mkdirSync(path.dirname(path.join(root, relativePath)), { recursive: true });
    writeFileSync(path.join(root, relativePath), text);
  }
  return root;
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("실측 반사율 표", () => {
  it("380~740nm를 10nm 간격으로 담고 모든 값이 0과 1 사이다", () => {
    const table = parseReflectanceCsv(CSV_TEXT);
    expect(table.wavelengths).toEqual(Array.from({ length: 37 }, (_, index) => 380 + index * 10));
    for (const curve of [table.titaniumDioxide, table.hansaYellow, table.phthalocyanineBlue]) {
      expect(curve).toHaveLength(37);
      expect(curve.every((value) => value > 0 && value < 1)).toBe(true);
    }
  });

  it("머리글·파장·숫자가 틀린 표를 한국어 안내와 함께 거부한다", () => {
    const lines = CSV_TEXT.trimEnd().split("\n");
    expect(() => parseReflectanceCsv(CSV_TEXT.replace("hansa_yellow_gds785", "yellow"))).toThrow(/머리글/u);
    expect(() => parseReflectanceCsv(lines.slice(0, -1).join("\n"))).toThrow(/37줄/u);
    expect(() => parseReflectanceCsv([lines[0], ...lines.slice(2), lines[1]].join("\n"))).toThrow(/파장/u);
    expect(() => parseReflectanceCsv(CSV_TEXT.replace(/^(400,)[0-9.]+/mu, "$1x"))).toThrow(/0과 1 사이/u);
    expect(() => parseReflectanceCsv(CSV_TEXT.replace(/^(400,)[0-9.]+/mu, "$11.2"))).toThrow(/0과 1 사이/u);
  });

  it("출처 문서가 표본 번호·DOI·이용 조건 주소·감사 문구를 적는다", () => {
    for (const column of CSV_TEXT.split("\n")[0].split(",").slice(1)) {
      expect(README_TEXT).toContain(column.replace(/^.*_gds/u, "GDS"));
    }
    expect(README_TEXT).toContain("https://doi.org/10.5066/F7RR1WDJ");
    expect(README_TEXT).toContain("http://www.usa.gov/publicdomain/label/1.0/");
    expect(README_TEXT).toContain("U.S. Geological Survey");
  });
});

describe("안료 곡선", () => {
  it("흡수·산란은 안료 4종 × 31밴드이고 모두 유한한 양수이며 흰 물감의 산란은 1이다", () => {
    const model = buildModel();
    expect(model.absorption).toHaveLength(4);
    expect(model.scattering).toHaveLength(4);
    expect(model.toLinearSrgb).toHaveLength(3);
    for (const row of [...model.absorption, ...model.scattering]) {
      expect(row).toHaveLength(31);
      expect(row.every((value) => Number.isFinite(value) && value > 0)).toBe(true);
    }
    expect(model.toLinearSrgb.every((row) => row.length === 31 && row.every(Number.isFinite))).toBe(true);
    expect(model.scattering[0].every((value) => value === 1)).toBe(true);
  });

  it("곡선 모양이 이름과 맞는다(노랑은 청자색, 파랑은 주황·빨강, 자홍은 초록을 흡수하고 600nm에서 급히 투명해진다)", () => {
    const model = buildModel();
    const ratio = (pigment: number, wavelength: number): number => model.absorption[pigment][bandOf(wavelength)] / model.scattering[pigment][bandOf(wavelength)];
    expect(ratio(1, 440)).toBeGreaterThan(20 * ratio(1, 580));
    expect(ratio(2, 630)).toBeGreaterThan(20 * ratio(2, 460));
    expect(ratio(2, 690)).toBeGreaterThan(10 * ratio(2, 460));
    expect(ratio(3, 530)).toBeGreaterThan(5 * ratio(3, 430));
    expect(ratio(3, 560)).toBeGreaterThan(5 * ratio(3, 600));
  });

  it("바닥에 붙은 실측 프탈로시아닌 값(520nm 이상)은 모델에 들어가지 않는다", () => {
    const table = parseReflectanceCsv(CSV_TEXT);
    const altered = {
      ...table,
      phthalocyanineBlue: table.phthalocyanineBlue.map((value, index) => (table.wavelengths[index] >= 520 ? 0.5 : value)),
    };
    expect(buildPaintPigmentModel(altered)).toEqual(buildPaintPigmentModel(table));
  });

  it("흰 물감은 정해 둔 밝기의 무채색이다", () => {
    for (const channel of evaluateLinearRgb(buildModel(), [1, 0, 0, 0])) {
      expect(Math.abs(channel - PAINT_PIGMENT_DESIGN.whiteLuminance)).toBeLessThanOrEqual(5e-4);
    }
  });

  it("색 물감의 세기는 흰색과 1:1로 섞은 OKLab 명도가 두 끝의 한가운데가 되도록 정해진다", () => {
    const model = buildModel();
    const lightness = (concentrations: Concentrations): number => okLabLightness(evaluateLinearRgb(model, concentrations));
    const white = lightness([1, 0, 0, 0]);
    const cases: readonly (readonly [Concentrations, Concentrations])[] = [
      [[0, 1, 0, 0], [0.5, 0.5, 0, 0]], [[0, 0, 1, 0], [0.5, 0, 0.5, 0]], [[0, 0, 0, 1], [0.5, 0, 0, 0.5]],
    ];
    for (const [pure, tint] of cases) expect(lightness(tint)).toBeCloseTo((white + lightness(pure)) / 2, 9);
  });

  it("모든 배합이 sRGB 안에 있고, 배합에서 색으로 가는 사상이 어디서도 뒤집히지 않는다", () => {
    const model = buildModel();
    const signs = new Set<number>();
    for (const point of simplexGrid(16)) {
      const color = evaluateLinearRgb(model, point);
      for (const channel of color) {
        expect(channel).toBeGreaterThan(0);
        expect(channel).toBeLessThan(1);
      }
      // 흰색 대신 다른 물감을 조금 늘리는 세 방향의 미분으로 행렬식을 만든다. 부호가 한결같으면 접힌 곳이 없다.
      const step = 1e-6;
      const rows = [1, 2, 3].map((pigment) => {
        const moved: [number, number, number, number] = [point[0], point[1], point[2], point[3]];
        moved[0] -= step;
        moved[pigment] += step;
        const next = evaluateLinearRgb(model, moved);
        return next.map((value, channel) => (value - color[channel]) / step);
      });
      const [a, b, c] = rows;
      signs.add(Math.sign(a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])));
    }
    expect(signs.size).toBe(1);
    expect(signs.has(0)).toBe(false);
  });
});

describe("생성의 결정성과 직렬화", () => {
  it("두 번 만들면 비트 단위로 같고 텍스트도 같다", () => {
    const first = buildModel();
    const second = buildModel();
    expect(second).toEqual(first);
    expect(renderPaintPigmentModelModule(second)).toBe(renderPaintPigmentModelModule(first));
  });

  it("생성 텍스트는 실측·합성 구분과 출처를 적고, 시각·경로 같은 환경 정보는 넣지 않는다", () => {
    const text = renderPaintPigmentModelModule(buildModel());
    expect(text).toContain("생성 파일이다. 직접 고치지 않는다");
    expect(text).toContain("scripts/generate-paint-pigment-model.mts");
    expect(text).toContain("10.5066/F7RR1WDJ");
    expect(text).toMatch(/실측/u);
    expect(text).toMatch(/합성/u);
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/u);
    expect(text).not.toContain("/home/");
    expect(text).not.toContain("/tmp/");
    expect(text.endsWith("\n")).toBe(true);
    expect(text.split("\n").length).toBeLessThan(200);
  });

  it("숫자 서식은 유효숫자 12자리로 줄이고 -0을 0으로 쓴다", () => {
    expect(formatGeneratedNumber(1 / 3)).toBe("0.333333333333");
    expect(formatGeneratedNumber(-0)).toBe("0");
    expect(formatGeneratedNumber(1234.56789012345)).toBe("1234.56789012");
  });

  it("텍스트 비교는 마지막 자리 차이를 봐주고 구조나 큰 숫자 차이는 잡아낸다", () => {
    const base = "export const A = [0.5, 1.25, -3];\n";
    expect(compareGeneratedText(base, base).upToDate).toBe(true);
    expect(compareGeneratedText(base.replace("0.5,", "0.500000000001,"), base).upToDate).toBe(true);
    expect(compareGeneratedText(base.replace("0.5,", "0.501,"), base).upToDate).toBe(false);
    expect(compareGeneratedText(base.replace("const A", "const B"), base).upToDate).toBe(false);
    expect(compareGeneratedText(base.replace(", -3", ""), base).upToDate).toBe(false);
  });
});

describe("--check 모드", () => {
  it("저장소의 생성 파일은 현재 생성기 출력과 같다", () => {
    const result = checkGeneratedModel(REPO_ROOT);
    expect(result.detail).not.toContain("없습니다");
    expect(result.upToDate).toBe(true);
  });

  it("생성 파일이 없거나 값·구조가 달라지면 최신이 아니라고 한다", () => {
    const text = renderPaintPigmentModelModule(buildModel());
    expect(checkGeneratedModel(createTemporaryRoot(text)).upToDate).toBe(true);
    expect(checkGeneratedModel(createTemporaryRoot(null))).toMatchObject({ upToDate: false, detail: expect.stringContaining("없습니다") });
    expect(checkGeneratedModel(createTemporaryRoot(text.replace(/0\.04/u, "0.05"))).upToDate).toBe(false);
    expect(checkGeneratedModel(createTemporaryRoot(text.replace("magenta", "red"))).upToDate).toBe(false);
  });

  it("명령행 --check는 최신이면 종료 코드 0과 안내 문구를 낸다", () => {
    const result = runScript(["--check"]);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(GENERATED_MODEL_RELATIVE_PATH);
    expect(result.stdout).toContain("최신입니다");
  }, 240_000);

  it("알 수 없는 인자나 둘 이상의 모드는 사용법을 출력하고 종료 코드 2를 낸다", () => {
    for (const args of [["--bogus"], ["--check", "--report"]]) {
      const result = runScript(args);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("사용법");
    }
  }, 240_000);

  it("--report는 세 모델의 비교표를 출력하고 생성 파일을 건드리지 않는다", () => {
    const target = path.join(REPO_ROOT, GENERATED_MODEL_RELATIVE_PATH);
    const before = readFileSync(target, "utf8");
    const result = runScript(["--report"]);
    expect(result.status).toBe(0);
    for (const heading of ["새 물감 모델", "기존 잠재 안료", "단순 평균"]) expect(result.stdout).toContain(heading);
    expect(result.stdout).toContain("#002185");
    expect(readFileSync(target, "utf8")).toBe(before);
  }, 240_000);
});
