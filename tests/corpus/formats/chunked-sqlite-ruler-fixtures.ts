/** 시험용 `.clip`에 특수 자의 표를 넣는다. 표와 열의 이름은 제3자 명세 S1의 스키마 목록을 따르고, 값은 시험이 정한다. */

import { FIXTURE_CANVAS_ID, FIXTURE_ROOT_ID, type FixtureDocumentSpec, type FixtureSqlValue } from "./chunked-sqlite-document-fixtures";

export type FixtureRulerRow = Readonly<Record<string, FixtureSqlValue>>;

export interface FixtureRulerLayer {
  /** `Layer.SpecialRulerManager`. */
  readonly manager: FixtureSqlValue;
  readonly range?: FixtureSqlValue;
  readonly visibility?: number;
  readonly offset?: readonly [number, number];
}

/** 레이어의 id는 10부터 차례대로다. 아래 레이어부터 적는다. */
export function rulerDocument(layers: readonly FixtureRulerLayer[], tables: Readonly<Record<string, readonly FixtureRulerRow[]>>): FixtureDocumentSpec {
  const ids = layers.map((_layer, index) => 10 + index);
  return {
    layers: [
      { id: FIXTURE_ROOT_ID, folder: true, children: ids },
      ...layers.map(({ visibility = 1, offset = [0, 0] }, index) => ({ id: ids[index]!, name: `자 ${index + 1}`, layerType: 1, visibility, offset })),
    ],
    afterBuild: (run) => {
      run('ALTER TABLE "Layer" ADD COLUMN "SpecialRulerManager"');
      run('ALTER TABLE "Layer" ADD COLUMN "RulerRange"');
      layers.forEach(({ manager, range = null }, index) => run('UPDATE "Layer" SET "SpecialRulerManager" = ?, "RulerRange" = ? WHERE "MainId" = ?', manager, range, ids[index]!));
      for (const [table, rows] of Object.entries(tables)) {
        const columns = [...new Set(["CanvasId", ...rows.flatMap((row) => Object.keys(row))])];
        run(`CREATE TABLE "${table}" (${columns.map((name) => `"${name}"`).join(", ")})`);
        for (const row of rows) {
          const values = columns.map((name) => (name in row ? row[name]! : name === "CanvasId" ? FIXTURE_CANVAS_ID : null));
          run(`INSERT INTO "${table}" VALUES (${columns.map(() => "?").join(", ")})`, ...values);
        }
      }
    },
  };
}
