// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioSelectionBrushControl } from "./StudioSelectionBrushControl";
import { loadStudioHistogramImageData } from "../workspace/histogram";
import { DEFAULT_STUDIO_BRUSH_SNAPSHOT, type StudioSavedBrush } from "./studio-brush-library";

const repository = vi.hoisted(() => ({
  put: vi.fn(async (brush: StudioSavedBrush) => brush),
  notify: vi.fn(),
}));
vi.mock("../project/page-editor-runtime-loaders", () => ({
  loadStudioBrushLibrarySqliteRepository: async () => ({
    openProductBrushLibraryRepository: async () => ({ authority: "sqlite", repository }),
    notifyStudioBrushLibraryChanged: repository.notify,
  }),
}));
vi.mock("../workspace/histogram", () => ({ loadStudioHistogramImageData: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const props = {
  element: { id: "image", type: "image" as const, src: "local", width: 1, height: 1, x: 0, y: 0, rotation: 0 },
  readableSrc: "local", selection: null, canvasWidth: 720, canvasHeight: 900, color: "#223344",
  onApply: vi.fn(), onAnnounce: vi.fn(),
};

function submit() {
  fireEvent.click(screen.getByText(/선택한 그림으로 브러시 만들기|Make a brush from selection/));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "리본 A" } });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "ribbon" } });
  fireEvent.click(screen.getByRole("button", { name: /내 브러시에 저장하고 그리기|Save to My Brushes and draw/ }));
}

it("선택한 리본을 실제 브러시 라이브러리에 저장한 다음 그리기에 적용한다", async () => {
  vi.mocked(loadStudioHistogramImageData).mockResolvedValue({ data: new Uint8ClampedArray([0, 0, 0, 255]), width: 1, height: 1 });
  render(<StudioSelectionBrushControl {...props} />);
  submit();
  await waitFor(() => expect(props.onApply).toHaveBeenCalledOnce());
  const stored = repository.put.mock.calls[0]?.[0];
  expect(stored?.name).toBe("리본 A");
  expect(stored?.brushDynamics.tip.alphaMapBase64).toBeTruthy();
  expect(stored?.brushDynamics.tip).not.toEqual(DEFAULT_STUDIO_BRUSH_SNAPSHOT.brushDynamics.tip);
  expect(props.onApply).toHaveBeenCalledWith(stored);
  expect(repository.notify).toHaveBeenCalledOnce();
});

it("쓰기에 실패하면 그림 도구를 바꾸지 않고 재시도를 허용한다", async () => {
  vi.mocked(loadStudioHistogramImageData).mockResolvedValue({ data: new Uint8ClampedArray([0, 0, 0, 255]), width: 1, height: 1 });
  repository.put.mockRejectedValueOnce(new Error("쓰기 실패"));
  render(<StudioSelectionBrushControl {...props} />);
  submit();
  expect((await screen.findByRole("alert")).textContent).toBe("쓰기 실패");
  expect(props.onApply).not.toHaveBeenCalled();
  expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(false);
});
