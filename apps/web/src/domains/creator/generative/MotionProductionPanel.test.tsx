// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionProductionPanel } from "./MotionProductionPanel";
import { motionScope } from "./motion-production-contract";

const mocks = vi.hoisted(() => ({ initialize: vi.fn(), dispose: vi.fn(), start: vi.fn(), refresh: vi.fn(), recover: vi.fn(), collect: vi.fn(), original: vi.fn(), catalog: vi.fn(), utility: vi.fn(), file: vi.fn(), upload: vi.fn() }));
const auth = vi.hoisted(() => ({ owner: "owner" }));
const results = vi.hoisted(() => ({ jobs: [] as Array<{ id: string; scope: string; operation: string; state: string; kind: string; payload: Record<string, unknown> }> }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => auth.owner, getAuthSessionRevision: () => 0, listeners: new Set() }));
vi.mock("./motion-production-store", () => ({ motionProductionRepository: { list: async () => [], listWorkflowReferences: async () => [], bindWorkflowReference: async () => undefined } }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./motion-production-manager", () => {
  const snapshot = { ready: true, busy: false, jobs: results.jobs, error: "" };
  return { MOTION_AUDIO_VERIFICATION_ERROR: "오디오 확인 실패", withMotionSubmissionLock: async <T,>(_scope: string, run: () => Promise<T>) => run(), createMotionProductionManager: () => ({ getSnapshot: () => snapshot, subscribe: () => () => undefined,
    initialize: mocks.initialize, dispose: mocks.dispose, start: mocks.start, refresh: mocks.refresh,
    recover: mocks.recover, collect: mocks.collect, original: mocks.original, stopWaiting: () => undefined }) };
});
vi.mock("./motion-production-client", () => ({ readMotionCatalog: mocks.catalog, submitMotionRequest: mocks.utility, motionFileData: mocks.file, uploadMotionInput: mocks.upload }));
beforeEach(() => { auth.owner = "owner"; results.jobs.length = 0; for (const mock of Object.values(mocks)) mock.mockReset().mockResolvedValue(undefined); });
afterEach(cleanup);
async function connect() {
  fireEvent.change(screen.getByLabelText("API 키"), { target: { value: "fixture-not-a-real-key" } });
  fireEvent.click(screen.getByRole("button", { name: "키 사용" }));
  await waitFor(() => expect(mocks.initialize).toHaveBeenCalled());
}
const confirmCost = () => screen.getByRole("checkbox", { name: "선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요." });
const changeInput = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const chooseDestination = (value: string) => changeInput("업로드할 입력", value);
const sourceFile = () => screen.getByLabelText("원본 파일 · 8MiB 이하");
async function addSource(id: string, mime: string, name: string) {
  mocks.file.mockResolvedValueOnce("data:" + mime + ";base64,fixture");
  mocks.upload.mockResolvedValueOnce({ id, kind: mime.split("/")[0] });
  fireEvent.change(sourceFile(), { target: { files: [new File(["fixture"], name, { type: mime })] } });
  await waitFor(() => {
    expect(mocks.upload).toHaveBeenCalledWith(mime.split("/")[0], "data:" + mime + ";base64,fixture", name, "fixture-not-a-real-key", expect.any(AbortSignal));
    const file = sourceFile(); expect(file instanceof HTMLInputElement && file.disabled).toBe(false);
  });
}

describe("네이티브 영상 제작 UI", () => {
  it("완료한 이미지의 원본을 명시적으로 보드에 보내며 영상 편집은 실행하지 않는다", async () => {
    const scope = motionScope("owner", "project", "fixture-not-a-real-key");
    const job = { id: "image-result", scope, operation: "image-template", kind: "image", state: "completed", payload: {} };
    results.jobs.push(job, { ...job, id: "waiting", state: "queued" }, { ...job, id: "video-result", operation: "text-to-video", kind: "video" });
    const original = { id: job.id, blob: new Blob(["image"], { type: "image/png" }), name: "result.png" };
    mocks.original.mockResolvedValueOnce(original);
    const onBoard = vi.fn(); const onGenerated = vi.fn();
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={onGenerated} onBoard={onBoard} />);
    await connect(); expect(mocks.original).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "창작 보드로 보내기" }));
    await waitFor(() => expect(onBoard).toHaveBeenCalledWith(expect.objectContaining({ blob: original.blob, name: original.name })));
    expect(mocks.original).toHaveBeenCalledWith(job.id); expect(onGenerated).not.toHaveBeenCalled(); expect(mocks.start).not.toHaveBeenCalled();
  });
  it.each(["대기 중인 보드", "다른 작품", "다른 계정"])("원본을 읽는 동안 %s으로 바뀌면 보드로 전달하지 않는다", async (change) => {
    const scope = motionScope("owner", "project", "fixture-not-a-real-key");
    results.jobs.push({ id: "result", scope, operation: "image-template", kind: "image", state: "completed", payload: {} });
    const original = { id: "result", blob: new Blob(["image"], { type: "image/png" }), name: "result.png" };
    let complete: (value: typeof original) => void = () => undefined;
    const pending = new Promise<typeof original>((resolve) => { complete = resolve; });
    mocks.original.mockReturnValueOnce(pending);
    const props = { ownerId: "owner", projectId: "project", image: null, onGenerated: vi.fn(), onBoard: vi.fn() };
    const view = render(<MotionProductionPanel {...props} />); await connect();
    fireEvent.click(screen.getByRole("button", { name: "창작 보드로 보내기" }));
    expect(mocks.original).toHaveBeenCalledOnce();
    if (change === "다른 계정") auth.owner = "other";
    view.rerender(<MotionProductionPanel {...props} projectId={change === "다른 작품" ? "other" : "project"} boardPending={change === "대기 중인 보드"} />);
    complete(original); await pending;
    if (change === "대기 중인 보드") expect((await screen.findByRole("alert")).textContent).toContain("먼저 보낸 이미지");
    expect(props.onBoard).not.toHaveBeenCalled(); expect(props.onGenerated).not.toHaveBeenCalled();
  });
  it("뮤직비디오에 음악·인물·스타일 원본을 연결하고 미리 본 뒤 새 비용 확인으로만 접수한다", async () => {
    const prepared = "data:image/png;base64,prepared";
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={prepared} onGenerated={() => undefined} />);
    await connect(); fireEvent.click(screen.getByRole("button", { name: "뮤직비디오" }));
    expect(sourceFile().getAttribute("accept")).toContain("audio/aac");
    expect(sourceFile().getAttribute("accept")).toContain("audio/x-m4a");
    fireEvent.click(confirmCost());
    await addSource("42", "audio/aac", "song.aac");
    expect(screen.getByLabelText("음악 미리 듣기").getAttribute("src")).toBe("data:audio/aac;base64,fixture");
    expect(screen.getByLabelText("음악 ID *")).toHaveProperty("value", "42");
    expect(confirmCost()).toHaveProperty("checked", false);
    chooseDestination("image_references");
    await addSource("43", "image/jpeg", "portrait.jpg");
    expect(screen.getByRole("img", { name: "인물 이미지" }).getAttribute("src")).toContain("image/jpeg");
    chooseDestination("style_img_references");
    mocks.upload.mockResolvedValueOnce({ id: "44", kind: "image" });
    fireEvent.click(screen.getByRole("button", { name: "위에서 준비한 이미지 사용" }));
    expect((await screen.findByRole("img", { name: "스타일 이미지" })).getAttribute("src")).toBe(prepared);
    expect(screen.getByLabelText("영상 스타일")).toHaveProperty("value", "Custom");
    fireEvent.click(screen.getByRole("button", { name: "위에서 준비한 이미지 사용" }));
    expect(screen.getByRole("alert").textContent).toContain("목록");
    expect(mocks.upload).toHaveBeenCalledTimes(3);
    changeInput("음악 장르", "R&B"); changeInput("가사", "첫\n눈");
    const captionTrack = () => screen.getByLabelText("음악 미리 듣기").querySelector("track")?.getAttribute("src") ?? "";
    expect(decodeURIComponent(captionTrack())).toContain("첫 눈");
    changeInput("단어별 가사 시간 (JSON)", JSON.stringify({ words: [{ word: "<첫눈>", start: 0.5, end: 1.75 }] }));
    expect(decodeURIComponent(captionTrack())).toContain("00:00:00.500 --> 00:00:01.750\n&lt;첫눈&gt;");
    changeInput("단어별 가사 시간 (JSON)", "");
    fireEvent.click(screen.getByLabelText("가사 자막 표시"));
    const run = screen.getByRole("button", { name: "이 설정으로 한 번 생성" });
    fireEvent.click(run); expect(mocks.start).not.toHaveBeenCalled();
    fireEvent.click(confirmCost()); fireEvent.click(run);
    await waitFor(() => expect(mocks.start).toHaveBeenCalledOnce());
    expect(mocks.start).toHaveBeenCalledWith(expect.objectContaining({ operation: "vibe-mv", costConfirmed: true, payload: {
      audio_media_id: 42, image_references: [{ img_id: 43 }], style_img_references: [{ img_id: 44 }],
      music_style: "R&B", mv_style: "Custom", lyric_text: "첫\n눈", aspect_ratio: "16:9", quality: "720p", caption_switch: true, lip_sync_switch: false,
    } }));
    await waitFor(() => expect(confirmCost()).toHaveProperty("checked", false));
    changeInput("음악 ID *", "45");
    expect(screen.queryByLabelText("음악 미리 듣기")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "스타일 이미지 연결 해제" }));
    expect(screen.queryByRole("img", { name: "스타일 이미지" })).toBeNull();
    expect(screen.getByLabelText("영상 스타일")).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByText("내 생성 계정 연결")); fireEvent.click(screen.getByRole("button", { name: "연결 해제" }));
    expect(screen.queryByRole("img", { name: "인물 이미지" })).toBeNull();
  });
  it("참조 영상 두 개를 순서대로 추가하면 Omni·길이 0이 적용되고 추가 업로드는 막는다", async () => {
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />);
    await connect(); fireEvent.click(screen.getByRole("button", { name: "참조로 영상" }));
    changeInput("장면·움직임 설명 *", "인물의 보폭을 맞춘다");
    chooseDestination("video_references"); expect(sourceFile().getAttribute("accept")).toContain("video/quicktime");
    await addSource("21", "video/quicktime", "first.mov"); await addSource("22", "video/mp4", "last.mp4");
    expect(screen.getByLabelText("참조 방식")).toHaveProperty("value", "omni");
    expect(screen.getByLabelText("영상 길이 (초) *")).toHaveProperty("value", "0");
    expect(screen.getByLabelText("참조 영상 목록")).toHaveProperty("value", '[{"video_media_id":21},{"video_media_id":22}]');
    fireEvent.change(sourceFile(), { target: { files: [new File(["fixture"], "extra.mp4", { type: "video/mp4" })] } });
    expect(screen.getByRole("alert").textContent).toContain("목록");
    expect(mocks.upload).toHaveBeenCalledTimes(2);
    fireEvent.click(confirmCost()); fireEvent.click(screen.getByRole("button", { name: "이 설정으로 한 번 생성" }));
    await waitFor(() => expect(mocks.start).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ duration: 0, reference_mode: "omni", video_references: [{ video_media_id: 21 }, { video_media_id: 22 }] }) })));
    changeInput("참조 영상 목록", "");
    expect(screen.getByLabelText("영상 길이 (초) *")).toHaveProperty("value", "5");
  });
  it("부동산 투어에 순서대로 사진을 추가하고 화자를 고를 때 제작 방식과 사진 목록을 유지한다", async () => {
    mocks.catalog.mockResolvedValueOnce({ kind: "speakers", page: 1, items: [{ id: "voice_us", name: "영어 음성" }], details: "{}" });
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />);
    await connect(); fireEvent.click(screen.getByRole("button", { name: "부동산 투어" }));
    changeInput("매물 소개 *", "거실에서 강이 보이는 집");
    for (const id of ["1", "2", "3", "4", "5"]) await addSource(id, "image/png", id + ".png");
    fireEvent.click(screen.getByText("템플릿·화자·잔액 확인")); changeInput("조회할 목록", "speakers");
    fireEvent.click(screen.getByRole("button", { name: "목록 조회" }));
    fireEvent.click(await screen.findByRole("button", { name: "이 항목 사용" }));
    expect(screen.getByLabelText("TTS 화자 ID *")).toHaveProperty("value", "voice_us");
    fireEvent.click(confirmCost()); fireEvent.click(screen.getByRole("button", { name: "이 설정으로 한 번 생성" }));
    await waitFor(() => expect(mocks.start).toHaveBeenCalledWith(expect.objectContaining({ operation: "real-estate-agent", costConfirmed: true, payload: {
      prompt: "거실에서 강이 보이는 집", lip_sync_tts_speaker_id: "voice_us", img_references: [1, 2, 3, 4, 5].map((img_id) => ({ img_id })),
    } })));
  });
  it("글과 이미지의 모델을 바꾸면 지원하지 않는 여러 컷 선택을 해제한다", async () => {
    render(<MotionProductionPanel ownerId="owner" projectId="project" image={null} onGenerated={() => undefined} />);
    await connect(); fireEvent.click(screen.getByLabelText("여러 컷으로 생성"));
    changeInput("생성 모델 *", "c1"); expect(screen.queryByLabelText("여러 컷으로 생성")).toBeNull();
    changeInput("생성 모델 *", "v6-max"); expect(screen.getByLabelText("여러 컷으로 생성")).toHaveProperty("checked", false);
    fireEvent.click(screen.getByRole("button", { name: "이미지 움직이기" })); changeInput("생성 모델 *", "v6-max");
    expect(screen.queryByLabelText("여러 컷으로 생성")).toBeNull();
  });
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

