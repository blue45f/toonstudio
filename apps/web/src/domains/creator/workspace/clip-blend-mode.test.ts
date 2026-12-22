import { describe, expect, it } from "vitest";
import { clipCompositeModeId } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-model";
import { STUDIO_TO_PSD_BLEND_MODE } from "../export/studio-psd-blend-modes";
import { clipBlendMode } from "./clip-blend-mode";

describe("clipBlendMode", () => {
  it("캔버스에 있는 모드는 그대로, 더하기 두 가지는 lighter로 바꾼다", () => {
    expect(clipBlendMode(null)).toEqual({ canvas: undefined, note: null });
    expect(clipBlendMode("multiply")).toEqual({ canvas: "multiply", note: null });
    expect(clipBlendMode("add")).toEqual({ canvas: "lighter", note: null });
    expect(clipBlendMode("glow-add")).toEqual({ canvas: "lighter", note: null });
  });

  it("없는 모드는 가까운 것으로 바꾸고 알린다", () => {
    expect(clipBlendMode("linear-burn")).toEqual({ canvas: "multiply", note: "합성 모드(리니어 번)는 Studio에 없어 가장 가까운 '곱하기'로 가져왔어요." });
    expect(clipBlendMode("divide")).toEqual({ canvas: undefined, note: "합성 모드(나누기)는 Studio에 없어 일반 합성으로 가져왔어요." });
    expect(clipBlendMode("새 모드")).toEqual({ canvas: undefined, note: "합성 모드(새 모드)는 Studio에 없어 일반 합성으로 가져왔어요." });
  });

  it("판독기가 주는 모든 모드를 Studio가 아는 합성 값으로 바꾼다", () => {
    const known = new Set(Object.keys(STUDIO_TO_PSD_BLEND_MODE));
    const modes = Array.from({ length: 64 }, (_value, raw) => clipCompositeModeId(raw)).filter((mode) => mode !== null && mode !== "normal" && mode !== "pass-through");
    expect(modes).toHaveLength(27);
    expect(modes.filter((mode) => !known.has(clipBlendMode(mode).canvas ?? ""))).toEqual(["divide"]);
    // 영어 이름이 안내에 그대로 나오지 않는다.
    expect(modes.map((mode) => clipBlendMode(mode).note ?? "").filter((note) => /[a-z]/.test(note.replace("Studio", "")))).toEqual([]);
  });
});
