// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StoryHandDrawnContiDrawer } from "./StoryHandDrawnContiDrawer";
import { createEmptyPlotrDocument, createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { decodeContiPageToDraft } from "./story-hand-drawn-conti-raster";
import { renderLocalMindmapNodeImageDataUrl } from "./story-local-conti-rasterizer";

import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";

vi.mock("./story-hand-drawn-conti-raster", () => ({
  decodeContiPageToDraft: vi.fn(),
  prepareContiPanelImages: vi.fn(),
}));
vi.mock("./story-image-raster", () => ({
  readStoryImageFileDetails: async () => ({ dataUrl: "data:image/png;base64,iVBORw0KGgo=", width: 4, height: 4 }),
}));

afterEach(cleanup);

function samplePage(): HandDrawnContiPageDraft {
  return {
    pageId: "page-1", fileName: "review-rough.png", width: 120, height: 180,
    pageDataUrl: renderLocalMindmapNodeImageDataUrl({ titleKo: "원본", bodyKo: "실제 픽셀" }),
    grid: { width: 120, height: 180, data: new Uint8ClampedArray(120 * 180) },
    sensitivity: 50,
    cuts: [
      { id: "upper", order: 0, source: "auto", inkRatio: 0.5, rect: { x: 0.05, y: 0.1, width: 0.9, height: 0.3 } },
      { id: "lower", order: 1, source: "auto", inkRatio: 0.5, rect: { x: 0.05, y: 0.5, width: 0.9, height: 0.4 } },
    ],
  };
}

it("미리보기는 원본 경계를 표시하고 민감도 조절 또는 취소로 수동 제외를 되돌리지 않는다", async () => {
  const page = samplePage();
  vi.mocked(decodeContiPageToDraft).mockResolvedValue(page);
  render(<StoryHandDrawnContiDrawer document={createEmptyPlotrDocument("conti-preview")} onClose={vi.fn()} onApplySynthesizedConti={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("손그림 콘티 페이지 업로드"), {
    target: { files: [new File(["fixture"], page.fileName, { type: "image/png" })] },
  });
  const image = await screen.findByRole("img", { name: `원본 콘티: ${page.fileName}` });
  expect(image.getAttribute("src")).toBe(page.pageDataUrl);
  const list = screen.getByRole("list", { name: "감지된 손그림 컷 후보 목록" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(2);
  fireEvent.click(within(list).getByRole("button", { name: "컷 2 경계 보기" }));
  expect(screen.getAllByTestId("conti-preview-boundary")[1]?.getAttribute("data-selected")).toBe("true");
  expect(screen.getAllByTestId("conti-preview-boundary")[1]?.style.top).toBe("50%");
  expect(screen.getAllByTestId("conti-preview-boundary")[1]?.style.height).toBe("40%");
  fireEvent.click(within(list).getByRole("button", { name: "손그림 컷 1 제외" }));
  const slider = screen.getByRole("slider", { name: /선 감지 민감도/ });
  fireEvent.change(slider, { target: { value: "75" } });
  expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getAllByTestId("conti-preview-boundary")[0]?.style.top).toBe("50%");

  fireEvent.click(screen.getByRole("button", { name: "이 페이지 다시 감지" }));
  expect(screen.getByText("다시 감지하면 이 페이지의 분할·병합·제외 편집이 사라져요.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "편집 유지" }));
  expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getAllByTestId("conti-preview-boundary")[0]?.style.top).toBe("50%");

  fireEvent.click(screen.getByRole("button", { name: "이 페이지 다시 감지" }));
  fireEvent.click(screen.getByRole("button", { name: "편집을 버리고 다시 감지" }));
  expect(screen.getByText("선택한 페이지의 컷 경계를 다시 감지했어요.")).toBeTruthy();
  expect(screen.queryByText("다시 감지하면 이 페이지의 분할·병합·제외 편집이 사라져요.")).toBeNull();
});

it("원본의 컷을 선택해 경계를 미세 조정하고 다시 감지 취소 시 조정값을 보존한다", async () => {
  const page = samplePage();
  vi.mocked(decodeContiPageToDraft).mockResolvedValue(page);
  const close = vi.fn();
  render(<StoryHandDrawnContiDrawer document={createEmptyPlotrDocument("conti-boundary")}
    onClose={close} onApplySynthesizedConti={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("손그림 콘티 페이지 업로드"), {
    target: { files: [new File(["fixture"], page.fileName, { type: "image/png" })] },
  });
  const boundary = await screen.findByRole("button", { name: "감지된 손그림 컷 2 경계 선택" });
  fireEvent.click(boundary);
  expect(boundary.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "세로 넓히기" }));
  expect(Number.parseFloat(boundary.style.height)).toBeCloseTo(44);
  fireEvent.click(screen.getByRole("button", { name: "이 페이지 다시 감지" }));
  fireEvent.click(screen.getByRole("button", { name: "편집 유지" }));
  expect(Number.parseFloat(boundary.style.height)).toBeCloseTo(44);
  fireEvent.keyDown(boundary, { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
});

function mount() {
  const doc = createPlotrDocumentFromTemplate("conti-limits", "thriller");
  const apply = vi.fn();
  render(<StoryHandDrawnContiDrawer document={doc} onClose={vi.fn()} onApplySynthesizedConti={apply} />);
  return apply;
}

describe("손그림 콘티 입력 제한", () => {
  it("여러 파일 선택을 합쳐 시트 여섯 장을 초과할 수 없다", async () => {
    mount();
    const input = screen.getByLabelText("캐릭터 시트 이미지 업로드");
    const files = Array.from({ length: 4 }, (_, n) => new File(["png"], `sheet-${n}.png`, { type: "image/png" }));
    fireEvent.change(input, { target: { files } });
    await screen.findByRole("button", { name: "캐릭터 시트 첨부 (4장)" });
    fireEvent.change(input, { target: { files } });
    expect((await screen.findByRole("status")).textContent).toContain("총 6장");
    expect(screen.getByRole("button", { name: "캐릭터 시트 첨부 (4장)" })).toBeDefined();
    fireEvent.change(input, { target: { files: files.slice(0, 2) } });
    await screen.findByRole("button", { name: "캐릭터 시트 첨부 (6장)" });
  });

  it("긴 대본의 마지막 장면을 잘라 저장하지 않고 기존 입력을 그대로 둔다", async () => {
    const apply = mount();
    const script = screen.getByTestId<HTMLTextAreaElement>("conti-drawer-companion-script");
    fireEvent.change(script, { target: { value: "보존할 기존 대본" } });
    const source = `[컷 1] ${"a".repeat(80_000)}\n[컷 2] 유일한 마지막 장면`;
    const file = new File([source], "story.txt", { type: "text/plain" });
    Object.defineProperty(file, "text", { value: async () => source });
    fireEvent.change(screen.getByLabelText("동반 대본 텍스트 파일 업로드"), { target: { files: [file] } });
    expect((await screen.findByRole("status")).textContent).toContain("8만 자를 넘어요");
    expect(script.value).toBe("보존할 기존 대본");
    expect(apply).not.toHaveBeenCalled();
  });
});
