// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useStudioHeldFilteredPicture, type StudioFilteredPictureInput } from "./useStudioHeldFilteredPicture";

const canvas = () => document.createElement("canvas");
const raw = canvas(), filtered = canvas(), nextRaw = canvas(), nextFiltered = canvas();
const shown = (first: StudioFilteredPictureInput) => renderHook((input: StudioFilteredPictureInput) => useStudioHeldFilteredPicture(input), { initialProps: first });
const look = "밝기 0.2|640×400";

describe("그림을 고친 뒤 필터가 다시 계산되는 동안 보이는 그림", () => {
  it("새 그림의 필터가 끝날 때까지 앞에 보이던 그림을 붙들고, 끝나면 새 그림으로 바꾼다", () => {
    const h = shown({ raw, filtered, filtering: true, sameLook: look });
    expect(h.result.current).toBe(filtered);
    h.rerender({ raw: nextRaw, filtered: undefined, filtering: true, sameLook: look });
    expect(h.result.current).toBe(filtered);
    h.rerender({ raw: nextRaw, filtered: nextFiltered, filtering: true, sameLook: look });
    expect(h.result.current).toBe(nextFiltered);
  });

  it("앞에 보이던 그림이 없으면 원본을 보인다: 처음 열 때", () => {
    expect(shown({ raw, filtered: undefined, filtering: true, sameLook: look }).result.current).toBe(raw);
  });

  it("필터를 끄거나 계산에 실패하면 붙들지 않는다", () => {
    const h = shown({ raw, filtered, filtering: true, sameLook: look });
    h.rerender({ raw: nextRaw, filtered: undefined, filtering: false, sameLook: look });
    expect(h.result.current).toBe(nextRaw);
  });

  it("필터나 크기가 함께 바뀌면 붙들지 않는다: 앞 그림을 새 크기로 늘이거나 옛 필터로 보이지 않는다", () => {
    const h = shown({ raw, filtered, filtering: true, sameLook: look });
    h.rerender({ raw: nextRaw, filtered: undefined, filtering: true, sameLook: "밝기 0.4|640×400" });
    expect(h.result.current).toBe(nextRaw);
  });

  it("보일 그림이 아직 없으면 아무 것도 보이지 않는다", () => {
    const h = shown({ raw, filtered, filtering: true, sameLook: look });
    h.rerender({ raw: undefined, filtered: undefined, filtering: true, sameLook: look });
    expect(h.result.current).toBeUndefined();
  });
});
