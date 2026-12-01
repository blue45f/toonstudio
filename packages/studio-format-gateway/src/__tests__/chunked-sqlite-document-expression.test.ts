import { describe, expect, it } from "vitest";

import { codes, importSpec, layerNamed, pattern, rasterLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { CLIP_BY_DESIGN_UNSUPPORTED_CODES } from "../chunked-sqlite-document";

import type { FixtureLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";

type Run = (sql: string, ...params: (number | null)[]) => void;

/** 레이어마다 표현색 열 셋을 붙인다(합성 문서의 스키마에는 없는 열이다). */
const expression = (settings: ReadonlyArray<readonly [number, number, number, number]>) => (run: Run): void => {
  for (const column of ["LayerColorTypeIndex", "LayerColorTypeBlackChecked", "LayerColorTypeWhiteChecked"]) run(`ALTER TABLE Layer ADD COLUMN ${column} INTEGER`);
  for (const [id, index, black, white] of settings) {
    run("UPDATE Layer SET LayerColorTypeIndex = ?, LayerColorTypeBlackChecked = ?, LayerColorTypeWhiteChecked = ? WHERE MainId = ?", index, black, white, id);
  }
};

/** 렌더 오프스크린이 알파 한 평면(마스크 형식)인 래스터 레이어. */
const coverageLayer = (id: number, name: string, kind: "mask8" | "mask1", alphaAt: (x: number) => number): FixtureLayer =>
  rasterLayer(id, name, 4, 1, { raster: { width: 4, height: 1, kind, pixelAt: (x) => [alphaAt(x)] } });

describe("importChunkedSqliteDocument: 표현색과 덮임 정도만 저장된 렌더", () => {
  it("그레이·모노크롬이고 검정이나 흰색 하나만 켜진 레이어의 알파 한 평면 렌더를 그 색의 회색 픽셀로 읽는다(R0 실측 규칙)", async () => {
    const result = await importSpec({
      layers: [
        { id: 1, children: [2, 3] },
        coverageLayer(2, "black-ink", "mask8", (x) => [0, 90, 180, 255][x]!),
        coverageLayer(3, "white-ink", "mask1", (x) => (x % 2 === 0 ? 255 : 0)),
      ],
      afterBuild: expression([
        [2, 1, 1, 0],
        [3, 2, 0, 1],
      ]),
    });

    expect(result.unsupported).toEqual([]);
    const black = layerNamed(result, "black-ink");
    expect(black).toMatchObject({ colorMode: "gray", expressionColor: { mode: "gray", index: 1, black: true, white: false } });
    expect(Array.from(black.pixels!)).toEqual([0, 0, 0, 0, 0, 0, 0, 90, 0, 0, 0, 180, 0, 0, 0, 255]);
    const white = layerNamed(result, "white-ink");
    expect(white.expressionColor).toEqual({ mode: "monochrome", index: 2, black: false, white: true });
    expect(Array.from(white.pixels!)).toEqual([255, 255, 255, 255, 255, 255, 255, 0, 255, 255, 255, 255, 255, 255, 255, 0]);
  });

  it("검정·흰색이 둘 다 켜졌거나 컬러인 레이어의 알파 한 평면 렌더는 형식 불일치로 남는다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2, 3] }, coverageLayer(2, "both", "mask8", () => 255), coverageLayer(3, "color", "mask8", () => 255)],
      afterBuild: expression([
        [2, 1, 1, 1],
        [3, 0, 1, 0],
      ]),
    });

    expect(codes(result.unsupported)).toEqual(["clip-offscreen-format", "clip-offscreen-format"]);
    expect(CLIP_BY_DESIGN_UNSUPPORTED_CODES.has("clip-offscreen-format")).toBe(false);
    expect(layerNamed(result, "both").pixels).toBeNull();
  });

  it("표현색 열이 없는 표에서는 expressionColor가 null이고 색 렌더는 그대로 읽는다", async () => {
    const result = await importSpec({ layers: [{ id: 1, children: [2] }, rasterLayer(2, "plain", 3, 2)] });

    expect(layerNamed(result, "plain")).toMatchObject({ expressionColor: null, colorMode: "color" });
  });
});

describe("importChunkedSqliteDocument: 애니메이션 키프레임 레이어", () => {
  it("LayerType 0에 키프레임이 켜진 레이어는 keyframe으로 판정하고 저장된 렌더 캐시 픽셀만 읽는다(R0 실측)", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2, 3] }, rasterLayer(2, "anim", 5, 3, { layerType: 0 }), rasterLayer(3, "still", 5, 3, { layerType: 0 })],
      afterBuild: (run) => {
        run("ALTER TABLE Layer ADD COLUMN TimeLineLayerKeyFrameEnabled INTEGER");
        run("UPDATE Layer SET TimeLineLayerKeyFrameEnabled = 1 WHERE MainId = 2");
      },
    });

    const anim = layerNamed(result, "anim");
    expect(anim.kind).toBe("keyframe");
    expect(anim.pixels!.subarray(0, 4)).toEqual(Uint8Array.from(pattern(0, 0)));
    expect(layerNamed(result, "still").kind).toBe("other");
    // 결과 배열은 위쪽 레이어가 먼저라서 still(id 3)이 layers[0]이다.
    expect(result.unsupported.map((issue) => [issue.code, issue.message, issue.path])).toEqual([
      ["clip-layer-kind-unknown", "other 레이어: 명세의 종류 판정 표 어디에도 맞지 않아 종류를 모르며 픽셀도 읽지 않는다 (LayerType 0)", 'layers[0] (id 3 "still")'],
      ["clip-layer-cache-only", "keyframe 레이어: 편집 정보는 해석하지 않고 저장된 렌더 캐시 픽셀만 읽는다", 'layers[1] (id 2 "anim")'],
    ]);
  });
});
