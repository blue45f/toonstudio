// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionProductionPanel } from "./MotionProductionPanel";

const mocks = vi.hoisted(() => ({ initialize: vi.fn(), dispose: vi.fn(), start: vi.fn(), refresh: vi.fn(), recover: vi.fn(), collect: vi.fn(), original: vi.fn() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./motion-production-manager", () => {
  const snapshot = { ready: true, busy: false, jobs: [], error: "" };
  return { createMotionProductionManager: () => ({ getSnapshot: () => snapshot, subscribe: () => () => undefined,
    initialize: mocks.initialize, dispose: mocks.dispose, start: mocks.start, refresh: mocks.refresh,
    recover: mocks.recover, collect: mocks.collect, original: mocks.original, stopWaiting: () => undefined }) };
});
vi.mock("./motion-production-client", () => ({ readMotionCatalog: vi.fn(), submitMotionRequest: vi.fn(), motionFileData: vi.fn(), uploadMotionInput: vi.fn() }));
beforeEach(() => { for (const mock of Object.values(mocks)) mock.mockReset().mockResolvedValue(undefined); });
afterEach(cleanup);
async function connect() {
  fireEvent.change(screen.getByLabelText("API 키"), { target: { value: "fixture-not-a-real-key" } });
  fireEvent.click(screen.getByRole("button", { name: "키 사용" }));
  await waitFor(() => expect(mocks.initialize).toHaveBeenCalled());
}

describe("네이티브 영상 제작 UI", () => {
  it("키와 비용 확인이 없으면 생성할 수 없고 사용자 클릭 한 번만 전달한다", async () => {
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />);
    const submit = screen.getByRole("button", { name: "이 설정으로 한 번 생성" });
    expect(submit instanceof HTMLButtonElement && submit.disabled).toBe(true);
    await connect();
    fireEvent.change(screen.getByLabelText("장면·움직임 설명 *"), { target: { value: "카메라가 천천히 전진" } });
    expect(submit instanceof HTMLButtonElement && submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요." }));
    fireEvent.click(submit);
    await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(1));
    expect(mocks.start).toHaveBeenCalledWith(expect.objectContaining({ operation: "text-to-video", costConfirmed: true, payload: expect.objectContaining({ prompt: "카메라가 천천히 전진", model: "v6" }) }));
    const keyInput = screen.getByLabelText("API 키");
    expect(keyInput instanceof HTMLInputElement && keyInput.value).toBe("");
  });
  it("전환 모드에는 지원 모델만 표시하고 비용 확인을 초기화한다", async () => {
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />);
    await connect();
    fireEvent.click(screen.getByRole("checkbox", { name: "선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요." }));
    fireEvent.click(screen.getByRole("button", { name: "시작·끝 장면" }));
    expect(within(screen.getByLabelText("생성 모델 *")).getAllByRole("option").map((option) => option.textContent)).toEqual(["v6", "c1"]);
    const checkbox = screen.getByRole("checkbox", { name: "선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요." });
    expect(checkbox instanceof HTMLInputElement && checkbox.checked).toBe(false);
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("흐름에서 준비한 지시는 폼에만 반영하고 자동 실행하지 않는다", async () => {
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined}
      workflowRequest={{ id: "flow-node", operation: "text-to-video", prompt: "창밖의 비를 보는 인물" }} />);
    const prompt = screen.getByLabelText("장면·움직임 설명 *");
    await waitFor(() => expect(prompt instanceof HTMLTextAreaElement && prompt.value).toBe("창밖의 비를 보는 인물"));
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("계정·작품 전환 시 키를 이전 화면에서 이어받지 않는다", async () => {
    const view = render(<MotionProductionPanel ownerId="owner" projectId="first" image={null} onGenerated={() => undefined} />);
    await connect();
    view.rerender(<MotionProductionPanel ownerId="owner" projectId="second" image={null} onGenerated={() => undefined} />);
    const submit = screen.getByRole("button", { name: "이 설정으로 한 번 생성" });
    expect(submit instanceof HTMLButtonElement && submit.disabled).toBe(true);
    expect(mocks.dispose).toHaveBeenCalled();
  });
});
