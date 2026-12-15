// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StoryColorSourceEditor } from "./StoryColorInputs";
import type { StoryColorSource } from "./story-color-model";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./use-story-color-workspace", () => ({ useStoryColorBlobUrl: () => "blob:explicit-input-layout-fixture" }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const source: StoryColorSource = { id: "b986667e-ff5f-4f4f-a5a5-4bfb7d330e51", name: "가로 원본.png", blob: new Blob(["coordinate-only fixture"], { type: "image/png" }), mime: "image/png", sha256: "0".repeat(64), width: 400, height: 200 };
function show(disabled = false) {
  const onMarks = vi.fn(), onSelect = vi.fn(), onRemove = vi.fn();
  render(<StoryColorSourceEditor source={source} marks={[]} selected disabled={disabled} onMarks={onMarks} onSelect={onSelect} onRemove={onRemove} />);
  const surface = screen.getByRole("button", { name: /위치 표시/u }); vi.spyOn(surface, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 200));
  return { onMarks, onSelect, onRemove, surface };
}
describe("원본 크기와 여백을 반영한 A–F 마킹", () => {
  it("object-contain 여백 클릭을 무시하고 실제 이미지의 중앙을 0.5/0.5로 보낸다", () => {
    const h = show(); fireEvent.click(h.surface, { detail: 1, clientX: 100, clientY: 20 }); expect(h.onMarks).not.toHaveBeenCalled();
    fireEvent.click(h.surface, { detail: 1, clientX: 100, clientY: 100 }); expect(h.onMarks).toHaveBeenLastCalledWith([{ label: "A", x: .5, y: .5 }]);
    fireEvent.click(h.surface, { detail: 1, clientX: 50, clientY: 75 }); expect(h.onMarks).toHaveBeenLastCalledWith([{ label: "A", x: .25, y: .25 }]);
  });
  it("키보드 활성화는 X/Y 입력과 선택한 문자를 사용하며 빈값은 마킹하지 않는다", () => {
    const h = show(); fireEvent.change(screen.getByLabelText("A–F 마킹"), { target: { value: "F" } }); fireEvent.change(screen.getByLabelText("X (%)"), { target: { value: "25" } }); fireEvent.change(screen.getByLabelText("Y (%)"), { target: { value: "75" } });
    fireEvent.click(h.surface, { detail: 0 }); expect(h.onMarks).toHaveBeenCalledWith([{ label: "F", x: .25, y: .75 }]); h.onMarks.mockClear();
    fireEvent.change(screen.getByLabelText("X (%)"), { target: { value: "" } }); fireEvent.click(h.surface, { detail: 0 }); expect(h.onMarks).not.toHaveBeenCalled(); expect(screen.getByRole("button", { name: "입력 좌표에 마킹 추가" }).matches(":disabled")).toBe(true);
  });
  it("비동기 작업 동안 마킹·선택·원본 제외 제어를 함께 잠근다", () => {
    const h = show(true); expect(h.surface.matches(":disabled")).toBe(true); expect(screen.getByRole("checkbox").matches(":disabled")).toBe(true); expect(screen.getByRole("button", { name: "가져온 목록에서 제외" }).matches(":disabled")).toBe(true);
    fireEvent.click(h.surface, { detail: 1, clientX: 100, clientY: 100 }); expect(h.onMarks).not.toHaveBeenCalled();
  });
});
