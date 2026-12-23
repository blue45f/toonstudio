import { describe, expect, it } from "vitest";

import { parseStudioCrdtBrushEraseExtension } from "@toonstudio/contracts/studio-crdt-authoring/element-projection";
import {
  projectValidatedStudioCrdtDrawStroke,
} from "@toonstudio/contracts/studio-crdt-authoring/scene-element-projection";

/** 브러시로 지운 획은 지우개 획에 표시 하나를 더한 것이다. 표시를 모르는 쪽은 평범한 둥근 지우개로 본다. */

function stroke(mode: string, extensions?: Record<string, unknown>) {
  return {
    id: "stroke",
    layerId: "page-root",
    payload: { points: [0, 0, 10, 10], stroke: "#111111", strokeWidth: 8, mode, extensions },
  };
}

describe("parseStudioCrdtBrushEraseExtension", () => {
  it.each([
    [{ version: 1 }, { version: 1 }],
    [{ version: 1, paintModel: undefined }, { version: 1 }],
    [{ version: 1, paintModel: "layered-flow-v1" }, { version: 1, paintModel: "layered-flow-v1" }],
    [{ version: 1, paintModel: "bounded-flow-v2" }, { version: 1, paintModel: "bounded-flow-v2" }],
  ])("지우개 획의 올바른 표시를 새 객체로 읽는다: %j", (value, expected) => {
    const parsed = parseStudioCrdtBrushEraseExtension(value, "eraser");

    expect(parsed).toStrictEqual(expected);
    expect(parsed).not.toBe(value);
  });

  it.each([["pen"], [undefined], [null], ["Eraser"]])("지우개가 아닌 획(mode %j)의 표시는 읽지 않는다", (mode) => {
    expect(parseStudioCrdtBrushEraseExtension({ version: 1 }, mode)).toBeNull();
  });

  it.each([
    [undefined], [null], [true], ["brush"], [1], [[{ version: 1 }]], [{}],
    [{ version: 2 }], [{ version: "1" }], [{ version: 1, tip: "round" }],
    [{ version: 1, paintModel: null }], [{ version: 1, paintModel: "future-flow-v9" }], [{ paintModel: "layered-flow-v1" }],
  ])("모르는 판·모르는 키·잘못된 값은 읽지 않아 둥근 지우개로 남는다: %j", (value) => {
    expect(parseStudioCrdtBrushEraseExtension(value, "eraser")).toBeNull();
  });
});

describe("projectValidatedStudioCrdtDrawStroke의 브러시 지우개 표시", () => {
  it("지우개 획의 표시를 원본과 분리된 값으로 옮긴다", () => {
    const marker = { version: 1, paintModel: "bounded-flow-v2" };
    const projected = projectValidatedStudioCrdtDrawStroke(stroke("eraser", { eraseWithBrush: marker }));

    expect(projected.mode).toBe("eraser");
    expect(projected.eraseWithBrush).toStrictEqual(marker);
    expect(projected.eraseWithBrush).not.toBe(marker);
  });

  it("표시가 없거나 읽을 수 없으면 필드 자체를 만들지 않는다", () => {
    for (const record of [
      stroke("eraser"),
      stroke("eraser", { eraseWithBrush: { version: 2 } }),
      stroke("pen", { eraseWithBrush: { version: 1 } }),
    ]) {
      expect(Object.hasOwn(projectValidatedStudioCrdtDrawStroke(record), "eraseWithBrush")).toBe(false);
    }
  });
});

describe("종이 결 모델", () => {
  it.each(["contact-tooth-v2", "contact-tooth-v3"])("%s 획은 어떤 종이 위에 그었는지 잃지 않는다", (paperModel) => {
    expect(projectValidatedStudioCrdtDrawStroke(stroke("pen", { paperModel }))).toMatchObject({ paperModel });
  });

  it("모르는 종이 모델은 옮기지 않는다", () => {
    expect(projectValidatedStudioCrdtDrawStroke(stroke("pen", { paperModel: "contact-tooth-v99" }))).not.toHaveProperty("paperModel");
  });
});
