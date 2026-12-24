// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { measureCutSheetInk, type cutSheetInkOf } from "../lettering/cut-sheet-ink";
import { useStudioImageInk } from "./studio-image-ink";

vi.mock("../lettering/cut-sheet-ink", () => ({ measureCutSheetInk: vi.fn() }));
afterEach(() => { cleanup(); vi.mocked(measureCutSheetInk).mockReset(); });

it("페이지만 한 그림은 한 장씩 풀어 재고, 같은 그림은 다시 재지 않는다. 읽지 못한 그림은 null로 남는다", async () => {
  type Ink = ReturnType<typeof cutSheetInkOf> | null;
  const answers: ((ink: Ink) => void)[] = [];
  vi.mocked(measureCutSheetInk).mockImplementation(() => new Promise<Ink>((resolve) => { answers.push(resolve); }));
  const answer = (ink: Ink) => act(async () => { answers.shift()!(ink); await Promise.resolve(); });
  const ink = { left: 0, top: 0.5, right: 1, bottom: 0.6, filled: false };
  const { result, rerender } = renderHook(({ images }) => useStudioImageInk(images), { initialProps: { images: [{ src: "/a.png" }, { src: "/b.png" }] } });
  await act(async () => { await Promise.resolve(); });
  expect(vi.mocked(measureCutSheetInk).mock.calls).toEqual([["/a.png"]]);
  expect(result.current.has("/a.png")).toBe(false);
  await answer(ink);
  expect(result.current.get("/a.png")).toEqual(ink);
  expect(vi.mocked(measureCutSheetInk).mock.calls).toEqual([["/a.png"], ["/b.png"]]);
  rerender({ images: [{ src: "/a.png" }, { src: "/b.png" }] });
  await answer(null);
  expect(result.current.get("/b.png")).toBeNull();
  expect(measureCutSheetInk).toHaveBeenCalledTimes(2);
});
