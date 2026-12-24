/** 시험용 `.clip`의 캔버스에 재단 설정을 넣는다. 열의 이름은 제3자 명세 S1의 스키마 목록을 따르고, 값은 시험이 정한다. */

import { FIXTURE_CANVAS_ID, FIXTURE_ROOT_ID, type FixtureDocumentSpec, type FixtureSqlValue } from "./chunked-sqlite-document-fixtures";

export type FixtureCropFrame = Readonly<Record<`CropFrame${string}`, FixtureSqlValue>>;

/** 레이어가 없는 문서다. 적지 않은 열은 문서에도 없다. */
export function printFrameDocument(cropFrame: FixtureCropFrame, canvas: FixtureDocumentSpec["canvas"] = {}): FixtureDocumentSpec {
  return {
    canvas,
    layers: [{ id: FIXTURE_ROOT_ID, folder: true }],
    afterBuild: (run) => {
      for (const [name, value] of Object.entries(cropFrame)) {
        run(`ALTER TABLE "Canvas" ADD COLUMN "${name}"`);
        run(`UPDATE "Canvas" SET "${name}" = ? WHERE "MainId" = ?`, value, FIXTURE_CANVAS_ID);
      }
    },
  };
}
