// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionProductionWorkspace } from "./MotionProductionWorkspace";
import type { MotionWorkflowRequest } from "./motion-workflow-editor";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./motion-workflow-storage", () => ({ motionWorkflowRepository: { load: async () => null } }));
vi.mock("./MotionProductionPanel", () => ({
  MotionProductionPanel: ({ ownerId, projectId, image, workflowRequest, onBoard, boardPending }: {
    readonly ownerId: string; readonly projectId: string; readonly image: string | null;
    readonly onBoard?: (value: { id: string; name: string; blob: Blob }) => void; readonly boardPending?: boolean;
    readonly workflowRequest?: MotionWorkflowRequest;
  }) => {
    const [prompt, setPrompt] = useState("");
    useEffect(() => { setPrompt(workflowRequest?.prompt ?? ""); }, [workflowRequest]);
    return <div data-testid="prepared-workbench" data-owner={ownerId} data-project={projectId} data-image={image ?? ""}>
      {workflowRequest ? JSON.stringify(workflowRequest) : "준비 전"}
      {onBoard && <button type="button" disabled={boardPending} onClick={() => onBoard({ id: "board", name: "original.png", blob: new Blob(["original"], { type: "image/png" }) })}>창작 보드로 보내기</button>}
      <input aria-label="준비된 제작 지시" value={prompt} onChange={(event) => setPrompt(event.target.value)} />
    </div>;
  },
}));
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function ready() {
  await waitFor(() => expect(screen.getByRole("region", { name: "제작 흐름" }).getAttribute("aria-busy")).toBe("false"));
}

describe("제작 흐름과 워크벤치 연결", () => {
  it("원본 전달과 보드의 대기 여부를 직접 제작 패널에 함께 전달한다", async () => {
    const props = { ownerId: "owner", projectId: "project", image: null, onGenerated: vi.fn(), onBoard: vi.fn() };
    const view = render(<MotionProductionWorkspace {...props} />);
    const send = await screen.findByRole("button", { name: "창작 보드로 보내기" });
    fireEvent.click(send);
    expect(props.onBoard).toHaveBeenCalledWith(expect.objectContaining({ name: "original.png" }));
    view.rerender(<MotionProductionWorkspace {...props} boardPending />);
    expect(send).toHaveProperty("disabled", true); expect(props.onGenerated).not.toHaveBeenCalled();
  });
  it("명시적 준비 클릭만 방식과 지시를 전달하고 API 요청을 보내지 않는다", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<MotionProductionWorkspace ownerId="owner" projectId="project" image="data:image/png;base64,fixture" onGenerated={vi.fn()} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
    fireEvent.click(screen.getByRole("tab", { name: "제작 흐름" }));
    await ready();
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

  it("계정이나 작품이 바뀌면 이전 제작 준비 요청을 넘기지 않는다", async () => {
    const view = render(<MotionProductionWorkspace ownerId="owner" projectId="first" image={null} onGenerated={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "제작 흐름" }));
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 워크벤치에 준비" }));
    view.rerender(<MotionProductionWorkspace ownerId="owner" projectId="second" image={null} onGenerated={vi.fn()} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
    expect(screen.getByTestId("prepared-workbench").getAttribute("data-project")).toBe("second");
    fireEvent.click(screen.getByRole("tab", { name: "제작 흐름" }));
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 워크벤치에 준비" }));
    view.rerender(<MotionProductionWorkspace ownerId="another" projectId="second" image={null} onGenerated={vi.fn()} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
    expect(screen.getByTestId("prepared-workbench").getAttribute("data-owner")).toBe("another");
  });

  it("같은 계정·작품의 이미지 준비 요청을 전달하고 제작 탭으로 이동하지만 요청을 실행하지 않는다", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const onGenerated = vi.fn();
    const props = { ownerId: "owner", projectId: "project", image: "data:image/png;base64,fixture", onGenerated };
    const view = render(<MotionProductionWorkspace {...props} />);
    fireEvent.click(screen.getByRole("tab", { name: "제작 흐름" }));
    view.rerender(<MotionProductionWorkspace {...props} preparation={{ id: "image-selection", ownerId: "owner", projectId: "project", operation: "image-to-video", prompt: "그림 속 인물이 고개를 든다." }} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe(JSON.stringify({ id: "image-selection", operation: "image-to-video", prompt: "그림 속 인물이 고개를 든다." }));
    expect(screen.getByTestId("prepared-workbench").getAttribute("data-image")).toBe(props.image);
    expect(screen.getByRole("tab", { name: "바로 제작" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tabpanel", { name: "바로 제작" }));
    expect(fetch).not.toHaveBeenCalled(); expect(onGenerated).not.toHaveBeenCalled();
  });

  it("한 번 받은 외부 요청은 초안과 선택 탭을 보존하고 새 식별자의 요청만 준비한다", () => {
    const props = { ownerId: "owner", projectId: "project", image: null, onGenerated: vi.fn() };
    const preparation = { id: "first-image", ownerId: "owner", projectId: "project", operation: "image-to-video" as const, prompt: "첫 지시" };
    const view = render(<MotionProductionWorkspace {...props} preparation={preparation} />);
    fireEvent.change(screen.getByLabelText("준비된 제작 지시"), { target: { value: "사용자가 고친 지시" } });
    fireEvent.click(screen.getByRole("tab", { name: "제작 흐름" }));
    view.rerender(<MotionProductionWorkspace {...props} preparation={{ ...preparation, prompt: "같은 식별자로 바뀐 지시" }} />);
    const draft = screen.getByLabelText("준비된 제작 지시");
    expect(draft instanceof HTMLInputElement && draft.value).toBe("사용자가 고친 지시");
    expect(screen.getByRole("tab", { name: "제작 흐름" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("prepared-workbench").textContent).toContain('"prompt":"첫 지시"');
    view.rerender(<MotionProductionWorkspace {...props} preparation={{ ...preparation, id: "second-image", prompt: "새 그림의 지시" }} />);
    expect(draft instanceof HTMLInputElement && draft.value).toBe("새 그림의 지시");
    expect(screen.getByRole("tab", { name: "바로 제작" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tabpanel", { name: "바로 제작" }));
    view.rerender(<MotionProductionWorkspace {...props} preparation={{ ...preparation }} />);
    expect(draft instanceof HTMLInputElement && draft.value).toBe("새 그림의 지시");
    expect(screen.getByTestId("prepared-workbench").textContent).toContain('"id":"second-image"');
  });

  it("다른 계정이나 작품의 외부 요청은 소비하지 않고 범위 전환 때 이전 요청을 제거한다", () => {
    const props = { ownerId: "owner", projectId: "project", image: null, onGenerated: vi.fn() };
    const preparation = { id: "scoped-image", ownerId: "another", projectId: "project", operation: "image-to-video" as const, prompt: "이미지 지시" };
    const view = render(<MotionProductionWorkspace {...props} preparation={preparation} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
    view.rerender(<MotionProductionWorkspace {...props} preparation={{ ...preparation, ownerId: "owner", projectId: "other-project" }} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
    const matching = { ...preparation, ownerId: "owner" };
    view.rerender(<MotionProductionWorkspace {...props} preparation={matching} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toContain('"id":"scoped-image"');
    view.rerender(<MotionProductionWorkspace {...props} projectId="new-project" preparation={matching} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
    view.rerender(<MotionProductionWorkspace {...props} ownerId="new-owner" preparation={matching} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe("준비 전");
  });

  it("흐름에서 새 입력을 준비한 뒤 남아 있는 외부 요청을 다시 적용하지 않는다", async () => {
    const props = { ownerId: "owner", projectId: "project", image: null, onGenerated: vi.fn() };
    const preparation = { id: "source-image", ownerId: "owner", projectId: "project", operation: "image-to-video" as const, prompt: "외부 이미지 지시" };
    const view = render(<MotionProductionWorkspace {...props} preparation={preparation} />);
    fireEvent.click(screen.getByRole("tab", { name: "제작 흐름" }));
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 워크벤치에 준비" }));
    const preparedGraph = screen.getByTestId("prepared-workbench").textContent;
    expect(preparedGraph).toContain('"operation":"text-to-video"');
    fireEvent.change(screen.getByLabelText("준비된 제작 지시"), { target: { value: "흐름 준비 후 고친 지시" } });
    view.rerender(<MotionProductionWorkspace {...props} />);
    view.rerender(<MotionProductionWorkspace {...props} preparation={{ ...preparation }} />);
    expect(screen.getByTestId("prepared-workbench").textContent).toBe(preparedGraph);
    const draft = screen.getByLabelText("준비된 제작 지시");
    expect(draft instanceof HTMLInputElement && draft.value).toBe("흐름 준비 후 고친 지시");
  });

  it("화살표·Home·End로 탭을 이동하고 탭 전환 중 편집한 초안을 유지한다", async () => {
    render(<MotionProductionWorkspace ownerId="owner" projectId="project" image={null} onGenerated={vi.fn()} />);
    const production = screen.getByRole("tab", { name: "바로 제작" });
    const workflow = screen.getByRole("tab", { name: "제작 흐름" });
    expect(production.tabIndex).toBe(0); expect(workflow.tabIndex).toBe(-1);
    fireEvent.keyDown(production, { key: "ArrowRight" });
    expect(document.activeElement).toBe(workflow);
    await ready();
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "탭을 오가며 만드는 흐름" } });
    fireEvent.keyDown(workflow, { key: "Home" });
    expect(document.activeElement).toBe(production);
    fireEvent.keyDown(production, { key: "End" });
    expect(document.activeElement).toBe(workflow);
    const title = screen.getByLabelText("흐름 제목");
    expect(title instanceof HTMLInputElement && title.value).toBe("탭을 오가며 만드는 흐름");
  });
});
