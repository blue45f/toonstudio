// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionProductionWorkspace } from "./MotionProductionWorkspace";
import type { MotionWorkflowRequest } from "./motion-workflow-editor";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./MotionProductionPanel", () => ({
  MotionProductionPanel: ({ ownerId, projectId, image, workflowRequest }: {
    readonly ownerId: string; readonly projectId: string; readonly image: string | null;
    readonly workflowRequest?: MotionWorkflowRequest;
  }) => <div data-testid="prepared-workbench" data-owner={ownerId} data-project={projectId} data-image={image ?? ""}>{workflowRequest ? JSON.stringify(workflowRequest) : "준비 전"}</div>,
}));
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("제작 흐름과 워크벤치 연결", () => {
  it("명시적 준비 클릭만 방식과 지시를 전달하고 API 요청을 보내지 않는다", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<MotionProductionWorkspace ownerId="owner" projectId="project" image="data:image/png;base64,fixture" onGenerated={vi.fn()} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
    fireEvent.click(screen.getByRole("tab", { name: "제작 흐름" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 워크벤치에 준비" }));
    expect(screen.getByTestId("prepared-workbench").textContent).toContain('"operation":"text-to-video"');
    expect(screen.getByTestId("prepared-workbench").textContent).toContain('"prompt":"인물이 창밖의 비를 바라보고 카메라가 천천히 다가간다."');
    expect(screen.getByTestId("prepared-workbench").getAttribute("data-image")).toBe("data:image/png;base64,fixture");
    expect(document.activeElement).toBe(screen.getByTestId("prepared-workbench").parentElement);
    expect(screen.getByRole("tab", { name: "바로 제작" }).getAttribute("aria-selected")).toBe("true");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("계정이나 작품이 바뀌면 이전 제작 준비 요청을 넘기지 않는다", () => {
    const view = render(<MotionProductionWorkspace ownerId="owner" projectId="first" image={null} onGenerated={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "제작 흐름" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 워크벤치에 준비" }));
    view.rerender(<MotionProductionWorkspace ownerId="owner" projectId="second" image={null} onGenerated={vi.fn()} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
    expect(screen.getByTestId("prepared-workbench").getAttribute("data-project")).toBe("second");
    fireEvent.click(screen.getByRole("tab", { name: "제작 흐름" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 워크벤치에 준비" }));
    view.rerender(<MotionProductionWorkspace ownerId="another" projectId="second" image={null} onGenerated={vi.fn()} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
    expect(screen.getByTestId("prepared-workbench").getAttribute("data-owner")).toBe("another");
  });

  it("화살표·Home·End로 탭을 이동하고 탭 전환 중 편집한 초안을 유지한다", () => {
    render(<MotionProductionWorkspace ownerId="owner" projectId="project" image={null} onGenerated={vi.fn()} />);
    const production = screen.getByRole("tab", { name: "바로 제작" });
    const workflow = screen.getByRole("tab", { name: "제작 흐름" });
    expect(production.tabIndex).toBe(0); expect(workflow.tabIndex).toBe(-1);
    fireEvent.keyDown(production, { key: "ArrowRight" });
    expect(document.activeElement).toBe(workflow);
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "탭을 오가며 만드는 흐름" } });
    fireEvent.keyDown(workflow, { key: "Home" });
    expect(document.activeElement).toBe(production);
    fireEvent.keyDown(production, { key: "End" });
    expect(document.activeElement).toBe(workflow);
    const title = screen.getByLabelText("흐름 제목");
    expect(title instanceof HTMLInputElement && title.value).toBe("탭을 오가며 만드는 흐름");
  });
});
