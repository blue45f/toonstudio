// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionProductionPanel } from "./MotionProductionPanel";

const mocks = vi.hoisted(() => ({ initialize: vi.fn(), dispose: vi.fn(), start: vi.fn(), refresh: vi.fn(), recover: vi.fn(), collect: vi.fn(), original: vi.fn(), catalog: vi.fn(), utility: vi.fn(), file: vi.fn(), upload: vi.fn() }));
const auth = vi.hoisted(() => ({ owner: "owner" }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => auth.owner, getAuthSessionRevision: () => 0, listeners: new Set() }));
vi.mock("./motion-production-store", () => ({ motionProductionRepository: { list: async () => [], listWorkflowReferences: async () => [], bindWorkflowReference: async () => undefined } }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./motion-production-manager", () => {
  const snapshot = { ready: true, busy: false, jobs: [], error: "" };
  return { withMotionSubmissionLock: async <T,>(_scope: string, run: () => Promise<T>) => run(), createMotionProductionManager: () => ({ getSnapshot: () => snapshot, subscribe: () => () => undefined,
    initialize: mocks.initialize, dispose: mocks.dispose, start: mocks.start, refresh: mocks.refresh,
    recover: mocks.recover, collect: mocks.collect, original: mocks.original, stopWaiting: () => undefined }) };
});
vi.mock("./motion-production-client", () => ({ readMotionCatalog: mocks.catalog, submitMotionRequest: mocks.utility, motionFileData: mocks.file, uploadMotionInput: mocks.upload }));
beforeEach(() => { auth.owner = "owner"; for (const mock of Object.values(mocks)) mock.mockReset().mockResolvedValue(undefined); });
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
  it("화풍 흐름의 설명은 실제 화풍 입력에 연결한다", async () => {
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined}
      workflowRequest={{ id: "style-node", operation: "restyle", prompt: "수채화의 번짐" }} />);
    const input = screen.getByLabelText("직접 설명할 화풍");
    await waitFor(() => expect(input instanceof HTMLTextAreaElement && input.value).toBe("수채화의 번짐"));
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("연결 실행의 입력을 고정하고 단계마다 비용 확인과 전송 전 검증을 전달한다", async () => {
    const beforeSubmit = vi.fn(async () => undefined);
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined}
      workflowRequest={{ id: "bound-step", operation: "text-to-video", prompt: "저장한 지시", execution: {
        label: "영상 생성", fields: { prompt: "저장한 지시" }, lockedFields: ["prompt"], beforeSubmit,
      } }} />);
    await connect();
    const prompt = screen.getByLabelText("장면·움직임 설명 *");
    expect(prompt instanceof HTMLTextAreaElement && prompt.disabled).toBe(true);
    const director = screen.getByTestId("apply-motion-director-prompt-btn");
    expect(director instanceof HTMLButtonElement && director.disabled).toBe(true);
    fireEvent.click(director);
    expect(prompt instanceof HTMLTextAreaElement && prompt.value).toBe("저장한 지시");
    expect(mocks.start).not.toHaveBeenCalled(); expect(beforeSubmit).not.toHaveBeenCalled();
    const cost = screen.getByRole("checkbox", { name: "선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요." });
    fireEvent.click(cost); fireEvent.click(screen.getByRole("button", { name: "이 설정으로 한 번 생성" }));
    await waitFor(() => expect(mocks.start).toHaveBeenCalledWith(expect.objectContaining({ beforeSubmit, costConfirmed: true })));
    await waitFor(() => expect(cost instanceof HTMLInputElement && cost.checked).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "흐름 연결을 풀고 직접 제작" }));
    expect(prompt instanceof HTMLTextAreaElement && prompt.disabled).toBe(false);
    expect(director instanceof HTMLButtonElement && director.disabled).toBe(false);
    fireEvent.change(prompt, { target: { value: "직접 변경" } }); fireEvent.click(cost);
    fireEvent.click(screen.getByRole("button", { name: "이 설정으로 한 번 생성" }));
    await waitFor(() => expect(mocks.start).toHaveBeenLastCalledWith(expect.objectContaining({ beforeSubmit: undefined, payload: expect.objectContaining({ prompt: "직접 변경" }) })));
  });
  it("실제 카탈로그 항목을 카드로 선택하며 입력만 준비한다", async () => {
    mocks.catalog.mockResolvedValueOnce({ kind: "templates", page: 1, items: [{ id: "123", name: "잉크 효과", prompt: "", qualities: ["720p"], durations: [5] }], details: "{\"items\":[]}" });
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />); await connect();
    fireEvent.click(screen.getByText("템플릿·화자·잔액 확인")); fireEvent.click(screen.getByRole("button", { name: "목록 조회" }));
    const title = await screen.findByText("잉크 효과"); const card = title.closest("li"); if (!card) throw new Error("missing card");
    fireEvent.click(within(card).getByRole("button", { name: "이 항목 사용" }));
    const id = screen.getByLabelText("템플릿 ID *"); expect(id instanceof HTMLInputElement && id.value).toBe("123");
    expect(screen.getByText("목록 상세 정보").closest("details")?.open).toBe(false);
    expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.utility).not.toHaveBeenCalled();
  });
  it("카탈로그 다음 페이지는 사용자 클릭으로만 읽는다", async () => {
    mocks.catalog.mockResolvedValueOnce({ kind: "templates", page: 1, nextPage: 2, items: [{ id: "123", name: "첫 효과" }], details: "{}" })
      .mockResolvedValueOnce({ kind: "templates", page: 2, items: [{ id: "456", name: "다음 효과" }], details: "{}" });
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />); await connect();
    fireEvent.click(screen.getByText("템플릿·화자·잔액 확인")); fireEvent.click(screen.getByRole("button", { name: "목록 조회" }));
    await screen.findByText("첫 효과"); expect(mocks.catalog).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "다음 목록" })); await screen.findByText("다음 효과");
    expect(mocks.catalog).toHaveBeenLastCalledWith("templates", "fixture-not-a-real-key", expect.any(AbortSignal), 2);
    const next = screen.getByRole("button", { name: "다음 목록" }); expect(next instanceof HTMLButtonElement && next.disabled).toBe(true);
  });
  it("키를 바꾸면 이전 키의 원본 ID와 목록 결과를 비운다", async () => {
    mocks.catalog.mockResolvedValueOnce({ kind: "templates", page: 1, items: [{ id: "123", name: "이전 계정 효과" }], details: "{}" });
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />); await connect();
    fireEvent.click(screen.getByRole("button", { name: "이미지 움직이기" }));
    fireEvent.change(screen.getByLabelText("이미지 ID *"), { target: { value: "1234" } });
    fireEvent.click(screen.getByText("템플릿·화자·잔액 확인")); fireEvent.click(screen.getByRole("button", { name: "목록 조회" }));
    await screen.findByText("이전 계정 효과");
    fireEvent.click(screen.getByText("내 생성 계정 연결"));
    fireEvent.change(screen.getByLabelText("API 키"), { target: { value: "another-fixture-key" } });
    fireEvent.click(screen.getByRole("button", { name: "키 사용" }));
    const id = screen.getByLabelText("이미지 ID *"); expect(id instanceof HTMLInputElement && id.value).toBe("");
    expect(screen.queryByText("이전 계정 효과")).toBeNull();
  });
  it("큰 업로드 ID를 참조 이미지 숫자로 반올림해서 넣지 않는다", async () => {
    mocks.file.mockResolvedValueOnce("data:image/png;base64,fixture"); mocks.upload.mockResolvedValueOnce({ id: "18446744073709551615", kind: "image" });
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />); await connect();
    fireEvent.click(screen.getByRole("button", { name: "참조로 영상" }));
    fireEvent.change(screen.getByLabelText("원본 파일 · 8MiB 이하"), { target: { files: [new File(["fixture"], "source.png", { type: "image/png" })] } });
    await screen.findByRole("alert"); const references = screen.getByLabelText("참조 이미지 목록 *");
    expect(references instanceof HTMLTextAreaElement && references.value).toBe(""); expect(mocks.start).not.toHaveBeenCalled();
  });
  it("영역 찾기도 비용 확인이 필요하며 응답 유실 뒤 확인을 해제한다", async () => {
    let reject: (cause: Error) => void = () => undefined;
    mocks.utility.mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail; }));
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />); await connect();
    fireEvent.click(screen.getByRole("button", { name: "교체 영역 찾기" }));
    fireEvent.change(screen.getByLabelText("업로드한 영상 ID *"), { target: { value: "123" } });
    const run = screen.getByRole("button", { name: "입력 확인 실행" }); expect(run instanceof HTMLButtonElement && run.disabled).toBe(true);
    const confirm = screen.getByRole("checkbox", { name: "선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요." });
    fireEvent.click(confirm); fireEvent.click(run); fireEvent.click(run);
    await waitFor(() => expect(mocks.utility).toHaveBeenCalledOnce());
    expect(mocks.utility).toHaveBeenCalledWith("select-mask", { video_media_id: 123, keyframe_id: 0 }, "fixture-not-a-real-key", expect.any(AbortSignal), true);
    reject(new Error("receipt lost")); await screen.findByRole("alert");
    expect(confirm instanceof HTMLInputElement && confirm.checked).toBe(false);
    expect(screen.getByRole("alert").textContent).toContain("비용이 발생했을 수");
    fireEvent.click(run); expect(mocks.utility).toHaveBeenCalledOnce();
  });
  it("실제 로그인 계정이 바뀌면 남아 있는 화면에서 영역 찾기를 전송하지 않는다", async () => {
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />); await connect();
    fireEvent.click(screen.getByRole("button", { name: "교체 영역 찾기" }));
    fireEvent.change(screen.getByLabelText("업로드한 영상 ID *"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요." }));
    auth.owner = "another-owner"; fireEvent.click(screen.getByRole("button", { name: "입력 확인 실행" }));
    expect(mocks.utility).not.toHaveBeenCalled();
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

