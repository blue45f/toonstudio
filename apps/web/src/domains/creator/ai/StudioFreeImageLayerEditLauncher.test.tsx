// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { requestStudioFreeLayerEdit, takeStudioFreeLayerEditRequest } from "./studio-free-image-layer-edit-request";
import { StudioFreeImageLayerEditLauncher } from "./StudioFreeImageLayerEditLauncher";

import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

const dialog = vi.hoisted(() => ({ loaded: 0 }));
vi.mock("./StudioFreeImageLayerEditDialog", () => {
  dialog.loaded += 1;
  return {
    StudioFreeImageLayerEditDialog: ({ initialMode, onClose }: { initialMode: string; onClose: () => void }) => (
      <div role="dialog" aria-label="가짜 대화 상자" data-mode={initialMode}>
        <button type="button" onClick={onClose}>닫기</button>
      </div>
    ),
  };
});

type ImageLayer = Extract<El, { type: "image" }>;
const IMAGE: ImageLayer = { id: "art", type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 100, height: 80, rotation: 0 };

function model(overrides: Partial<StudioInspectorAsideModel> = {}): StudioInspectorAsideModel {
  return {
    selected: IMAGE,
    masterEditMode: false,
    groups: [],
    activeSurfaceReviewLocked: false,
    collaborationDocumentLocked: false,
    pixelSel: null,
    ...overrides,
  } as unknown as StudioInspectorAsideModel;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  takeStudioFreeLayerEditRequest();
});

describe("그림 레이어 AI 편집 실행 버튼", () => {
  it("누르기 전에는 대화 상자 모듈을 불러오지 않고, 누르면 지우기로 연다", async () => {
    render(<StudioFreeImageLayerEditLauncher model={model()} entry="quick" />);
    expect(screen.getByText("지우기는 기기에서 무제한, 채우기·넓히기는 무료 AI(하루 장수 제한)로 해요.")).toBeTruthy();
    await act(async () => undefined);
    expect(dialog.loaded).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "AI로 지우기·채우기·넓히기" }));
    const opened = await screen.findByRole("dialog", { name: "가짜 대화 상자" });
    expect(dialog.loaded).toBe(1);
    expect(opened.getAttribute("data-mode")).toBe("remove");
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("빠른 수정 탭은 대기 요청을 꺼내 그 모드로 열고, 선택·보정 탭은 꺼내지 않는다", async () => {
    requestStudioFreeLayerEdit("expand");
    const retouch = render(<StudioFreeImageLayerEditLauncher model={model()} entry="retouch" />);
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
    retouch.unmount();

    render(<StudioFreeImageLayerEditLauncher model={model()} entry="quick" />);
    expect((await screen.findByRole("dialog", { name: "가짜 대화 상자" })).getAttribute("data-mode")).toBe("expand");
    expect(takeStudioFreeLayerEditRequest()).toBeNull();
  });

  it("선택·보정 탭은 캔버스 선택이 있으면 채우기로 연다", async () => {
    const pixelSel = { featherPx: 0, invert: false, subpaths: [{ mode: "add", points: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.5 }] }] };
    render(<StudioFreeImageLayerEditLauncher model={model({ pixelSel } as Partial<StudioInspectorAsideModel>)} entry="retouch" />);
    expect(screen.getByText("고른 영역을 AI로 채우거나 지워요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "AI로 지우기·채우기·넓히기" }));
    expect((await screen.findByRole("dialog", { name: "가짜 대화 상자" })).getAttribute("data-mode")).toBe("fill");
  });

  it("막힌 이유를 보이고 버튼을 잠그며, 대기 요청도 꺼내지 않는다", async () => {
    requestStudioFreeLayerEdit("fill");
    render(<StudioFreeImageLayerEditLauncher model={model({ selected: { ...IMAGE, hidden: true } })} entry="quick" />);
    await act(async () => undefined);
    const button = screen.getByRole("button", { name: "AI로 지우기·채우기·넓히기" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("숨긴 레이어예요. 보이게 한 뒤 다시 해 주세요.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(takeStudioFreeLayerEditRequest()).toBe("fill");
  });

  it("그림 레이어가 아니면 그리지 않는다", () => {
    const text: El = { id: "t", type: "text", text: "대사", x: 0, y: 0, width: 10, fontSize: 12, fill: "#000000", rotation: 0 };
    const { container } = render(<StudioFreeImageLayerEditLauncher model={model({ selected: text })} entry="quick" />);
    expect(container.innerHTML).toBe("");
  });
});
