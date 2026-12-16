// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Studio3dGenerationHttpClient,
  Studio3dGenerationRequestError,
  type Studio3dGenerationJob,
} from "./studio-3d-generation-client";
import { StudioAi3dGenerationPanel } from "./StudioAi3dGenerationPanel";
import { downloadCreatorBlob } from "../studio-shell/creator-essentials/creator-essentials-download";

vi.mock("../studio-shell/creator-essentials/creator-essentials-download", () => ({ downloadCreatorBlob: vi.fn() }));

const job: Studio3dGenerationJob = {
  id: "job-1",
  state: "generating-geometry",
  generation: 2,
  estimatedCredits: 1,
  createdAtMs: 1,
  updatedAtMs: 2,
  deadlineAtMs: 100_000,
  request: {
    mode: "text-to-3d",
    provider: "hyper3d-rodin",
    model: "Rodin Gen-2.5",
    tier: "Gen-2.5-Medium",
    seed: 73,
    transport: "server",
  },
};

const response = (payload: unknown): Response =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(downloadCreatorBlob).mockClear();
});

function mockedClient(items: readonly Studio3dGenerationJob[] = []) {
  const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: vi.fn<typeof fetch>() });
  vi.spyOn(client, "list").mockResolvedValue(items);
  return client;
}

async function tick(ms = 0) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

const readyJob: Studio3dGenerationJob = {
  ...job, state: "ready", generation: 5,
  artifactRevision: { id: "revision-1", modelId: "model-1", contentHashSha256: "a".repeat(64),
    byteLength: 28, mimeType: "model/gltf-binary", createdAtMs: 3, sourceJobId: job.id },
};

describe("StudioAi3dGenerationPanel", () => {
  it("submits a text-to-3D job after explicit preflight", async () => {
    const fetchMock = vi.fn<typeof fetch>((input) =>
      Promise.resolve(String(input).endsWith("/jobs") ? response(job) : response([])),
    );
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: fetchMock });
    render(<StudioAi3dGenerationPanel client={client} />);
    fireEvent.change(screen.getByLabelText("생성 설명"), {
      target: { value: "웹툰 교실용 학생 책상" },
    });
    fireEvent.click(screen.getByRole("button", { name: "3D 생성 시작" }));
    await waitFor(() => {
      expect(screen.getByRole("status", { name: "현재 3D 생성 상태" }).textContent)
        .toMatch(/형상 생성 중/u);
    });
    const createCall = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(createCall).toBeDefined();
    expect(String(createCall?.[1]?.body)).toContain("웹툰 교실용 학생 책상");
  });

  it("blocks selected files whose aggregate size would exceed the API JSON boundary", async () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(response([])));
    const client = new Studio3dGenerationHttpClient({
      userId: "user-1",
      fetchImpl: fetchMock,
    });
    render(<StudioAi3dGenerationPanel client={client} />);

    fireEvent.click(screen.getByRole("tab", { name: "이미지 → 3D" }));
    const oversized = new File(
      [new Uint8Array(11 * 1024 * 1024)],
      "oversized.png",
      { type: "image/png" },
    );
    fireEvent.change(screen.getByLabelText("참조 이미지 1장"), {
      target: { files: [oversized] },
    });

    expect(await screen.findByText(/10MB까지 지원해요/u)).not.toBeNull();
    expect(screen.getByRole("button", { name: "3D 생성 시작" }).hasAttribute("disabled")).toBe(true);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("cancels an active job and clears the action state", async () => {
    let calls = 0;
    const cancelled = { ...job, state: "cancelled" as const, generation: 3 };
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (!init?.method) return Promise.resolve(response(calls++ === 0 ? [job] : job));
      if (url.endsWith("/cancel")) return Promise.resolve(response(cancelled));
      return Promise.resolve(response(job));
    });
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: fetchMock });
    render(<StudioAi3dGenerationPanel client={client} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "취소" })).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    await waitFor(() => {
      expect(screen.getByRole("status", { name: "현재 3D 생성 상태" }).textContent)
        .toMatch(/취소됨/u);
    });
  });

  it("allows selecting VARCO 3D provider and forwards provider: varco-3d in options", async () => {
    const varcoJob: Studio3dGenerationJob = {
      ...job,
      id: "job-varco-1",
      request: {
        ...job.request,
        provider: "varco-3d",
        model: "VARCO-3D-v1.0",
      },
    };
    const fetchMock = vi.fn<typeof fetch>((input) =>
      Promise.resolve(String(input).endsWith("/jobs") ? response(varcoJob) : response([])),
    );
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: fetchMock });
    render(<StudioAi3dGenerationPanel client={client} />);

    fireEvent.change(screen.getByTestId("studio-ai-3d-provider-select"), {
      target: { value: "varco-3d" },
    });
    fireEvent.change(screen.getByLabelText("생성 설명"), {
      target: { value: "무협 매화검 3D 소품" },
    });
    fireEvent.click(screen.getByRole("button", { name: "3D 생성 시작" }));

    await waitFor(() => {
      const createCall = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
      expect(createCall).toBeDefined();
      expect(String(createCall?.[1]?.body)).toContain('"provider":"varco-3d"');
    });
  });

  it("Meshy에 맞는 옵션을 보내고 입력 한도를 적용한다", async () => {
    const client = mockedClient();
    const create = vi.spyOn(client, "create").mockResolvedValue({ ...job, request: { ...job.request, provider: "meshy-3d" } });
    render(<StudioAi3dGenerationPanel client={client} availableProviders={["meshy-3d"]} />);
    expect(screen.getByRole<HTMLOptionElement>("option", { name: "Meshy" }).selected).toBe(true);
    expect(screen.getByLabelText("생성 설명").getAttribute("maxlength")).toBe("800");
    fireEvent.change(screen.getByLabelText("생성 설명"), { target: { value: "작은 도자기 찻잔" } });
    fireEvent.click(screen.getByRole("button", { name: "3D 생성 시작" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0]?.[0].options).toMatchObject({ provider: "meshy-3d", shouldTexture: true, textureModel: "meshy-7" });
    expect(create.mock.calls[0]?.[0].options).not.toHaveProperty("tier");
  });

  it("Meshy와 Tripo의 다섯 번째 참조 이미지를 자동으로 버리지 않고 제출을 막는다", () => {
    const client = mockedClient();
    render(<StudioAi3dGenerationPanel client={client} availableProviders={["meshy-3d", "tripo-3d"]} />);
    fireEvent.click(screen.getByRole("tab", { name: "멀티뷰 → 3D" }));
    const files = Array.from({ length: 5 }, (_, i) => new File(["png"], `view-${i}.png`, { type: "image/png" }));
    fireEvent.change(screen.getByLabelText("참조 이미지 2–4장"), { target: { files } });
    expect(screen.getByRole("alert").textContent).toContain("최대 4장");
    expect(screen.getByRole("button", { name: "3D 생성 시작" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("참조 이미지 2–4장"), { target: { files: files.slice(0, 4) } });
    expect(screen.getByRole("button", { name: "3D 생성 시작" }).hasAttribute("disabled")).toBe(false);
    fireEvent.change(screen.getByTestId("studio-ai-3d-provider-select"), { target: { value: "tripo-3d" } });
    expect(screen.getByRole("tab", { name: "모델 재질 생성" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("정면 → 왼쪽 → 뒷면 → 오른쪽 순서로 2–4장을 선택하세요.")).not.toBeNull();
  });

  it("Meshy 재질 설명도 800자이며 모델과 설명만으로 제출할 수 있다", async () => {
    const client = mockedClient();
    render(<StudioAi3dGenerationPanel client={client} availableProviders={["meshy-3d"]} />);
    fireEvent.click(screen.getByRole("tab", { name: "모델 재질 생성" }));
    expect(screen.getByLabelText("생성 설명").getAttribute("maxlength")).toBe("800");
    fireEvent.change(screen.getByLabelText("생성 설명"), { target: { value: "따뜻한 목재 무늬" } });
    fireEvent.change(screen.getByLabelText("원본 3D 모델"), { target: { files: [new File(["glb"], "desk.glb", { type: "model/gltf-binary" })] } });
    expect(screen.getByRole("button", { name: "3D 생성 시작" }).hasAttribute("disabled")).toBe(false);
    fireEvent.change(screen.getByLabelText("참조 이미지 1장"), { target: { files: [new File(["png"], "wood.png", { type: "image/png" })] } });
    expect(screen.getByRole("button", { name: "3D 생성 시작" }).hasAttribute("disabled")).toBe(true);
    await act(async () => {});
  });

  it("POST 응답을 잃은 뒤 같은 입력을 다시 누르면 같은 요청 키를 사용한다", async () => {
    const client = mockedClient();
    const create = vi.spyOn(client, "create").mockRejectedValueOnce(new TypeError("connection closed"))
      .mockResolvedValueOnce(job);
    render(<StudioAi3dGenerationPanel client={client} />);
    fireEvent.change(screen.getByLabelText("생성 설명"), { target: { value: "나무 책상" } });
    fireEvent.click(screen.getByRole("button", { name: "3D 생성 시작" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "3D 생성 시작" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[0]?.[1]).toBe(create.mock.calls[1]?.[1]);
  });

  it("실패 후 생성 입력을 바꾸면 새 요청 키를 사용한다", async () => {
    const client = mockedClient();
    const create = vi.spyOn(client, "create").mockRejectedValueOnce(new TypeError("connection closed")).mockResolvedValueOnce(job);
    render(<StudioAi3dGenerationPanel client={client} />);
    fireEvent.change(screen.getByLabelText("생성 설명"), { target: { value: "나무 책상" } });
    fireEvent.click(screen.getByRole("button", { name: "3D 생성 시작" }));
    await screen.findByRole("alert");
    fireEvent.change(screen.getByLabelText("생성 설명"), { target: { value: "황동 조명" } });
    fireEvent.click(screen.getByRole("button", { name: "3D 생성 시작" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[0]?.[1]).not.toBe(create.mock.calls[1]?.[1]);
  });

  it("429 Retry-After가 지난 뒤 기존 작업만 다시 조회한다", async () => {
    vi.useFakeTimers();
    const client = mockedClient([job]);
    const create = vi.spyOn(client, "create");
    const advance = vi.spyOn(client, "advance").mockRejectedValueOnce(new Studio3dGenerationRequestError("잠시 대기", 429, 12_000))
      .mockResolvedValueOnce({ ...job, state: "cancelled", generation: 3 });
    render(<StudioAi3dGenerationPanel client={client} />);
    await tick();
    await tick(4_000);
    expect(advance).toHaveBeenCalledTimes(1);
    await tick(11_999);
    expect(advance).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(advance).toHaveBeenCalledTimes(2);
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByRole("status", { name: "현재 3D 생성 상태" }).textContent).toContain("취소됨");
  });

  it("연속 조회 실패 네 번 후 멈추며 재개 버튼은 새 생성 없이 조회한다", async () => {
    vi.useFakeTimers();
    const client = mockedClient([job]);
    const create = vi.spyOn(client, "create");
    const advance = vi.spyOn(client, "advance").mockRejectedValue(new TypeError("network unavailable"));
    render(<StudioAi3dGenerationPanel client={client} />);
    await tick();
    await tick(58_000);
    expect(advance).toHaveBeenCalledTimes(4);
    await tick(60_000);
    expect(advance).toHaveBeenCalledTimes(4);
    advance.mockResolvedValue({ ...job, state: "cancelled", generation: 3 });
    fireEvent.click(screen.getByRole("button", { name: "기존 작업 상태 다시 확인" }));
    await tick();
    expect(advance).toHaveBeenCalledTimes(5);
    expect(create).not.toHaveBeenCalled();
  });

  it("취소 뒤 늦게 도착한 조회 결과가 취소 상태를 되돌리지 않는다", async () => {
    vi.useFakeTimers();
    const client = mockedClient([job]);
    let resolvePoll: ((value: Studio3dGenerationJob) => void) | undefined;
    const advance = vi.spyOn(client, "advance").mockImplementation(() => new Promise((resolve) => { resolvePoll = resolve; }));
    vi.spyOn(client, "cancel").mockResolvedValue({ ...job, state: "cancelled", generation: 4 });
    render(<StudioAi3dGenerationPanel client={client} />);
    await tick();
    await tick(4_000);
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    await tick();
    expect(advance.mock.calls[0]?.[1]?.aborted).toBe(true);
    await act(async () => { resolvePoll?.({ ...job, generation: 10 }); });
    expect(screen.getByRole("status", { name: "현재 3D 생성 상태" }).textContent).toContain("취소됨");
  });

  it("공급자가 취소를 거절하면 기존 작업을 보존하고 조회를 재개한다", async () => {
    vi.useFakeTimers();
    const client = mockedClient([job]);
    const create = vi.spyOn(client, "create");
    const advance = vi.spyOn(client, "advance").mockResolvedValue(readyJob);
    vi.spyOn(client, "cancel").mockRejectedValue(new Studio3dGenerationRequestError("아직 취소할 수 없어요.", 409));
    render(<StudioAi3dGenerationPanel client={client} />);
    await tick();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    await tick();
    expect(screen.getByRole("status", { name: "현재 3D 생성 상태" }).textContent).toContain("형상 생성 중");
    expect(screen.getByRole("button", { name: "3D 생성 시작" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "기존 작업 상태 다시 확인" }));
    await tick();
    expect(advance.mock.calls[0]?.[0]).toBe(job.id);
    expect(screen.getByRole("button", { name: "GLB 다운로드" })).not.toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("GLB 다운로드 중 다른 결과 작업을 잠그고 검증한 파일만 Blender용으로 저장한다", async () => {
    const client = mockedClient([readyJob]);
    let resolveDownload: ((value: Blob) => void) | undefined;
    const download = vi.spyOn(client, "downloadArtifact").mockImplementation(() => new Promise((resolve) => { resolveDownload = resolve; }));
    render(<StudioAi3dGenerationPanel client={client} onInsertArtifact={vi.fn()} onSaveArtifact={vi.fn()} onOpenTextureEditor={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /텍스트 → 3D · 사용 준비 완료/u }));
    fireEvent.click(screen.getByRole("button", { name: "GLB 다운로드" }));
    for (const name of ["GLB 다운로드", "장면에 삽입", "소재로 저장", "텍스처 편집"]) {
      expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
    }
    const blob = new Blob(["glb"], { type: "model/gltf-binary" });
    await act(async () => { resolveDownload?.(blob); });
    expect(download).toHaveBeenCalledTimes(1);
    expect(downloadCreatorBlob).toHaveBeenCalledWith(blob, "job-1.glb");
  });

  it("화면을 닫은 뒤 도착한 다운로드는 파일을 저장하지 않는다", async () => {
    const client = mockedClient([readyJob]);
    let resolveDownload: ((value: Blob) => void) | undefined;
    vi.spyOn(client, "downloadArtifact").mockImplementation(() => new Promise((resolve) => { resolveDownload = resolve; }));
    const view = render(<StudioAi3dGenerationPanel client={client} />);
    fireEvent.click(await screen.findByRole("button", { name: /텍스트 → 3D · 사용 준비 완료/u }));
    fireEvent.click(screen.getByRole("button", { name: "GLB 다운로드" }));
    view.unmount();
    await act(async () => { resolveDownload?.(new Blob(["glb"])); });
    expect(downloadCreatorBlob).not.toHaveBeenCalled();
  });

  it("실패한 작업은 실패 이유와 자동 환불 안내를 보여준다", async () => {
    const failedJob: Studio3dGenerationJob = {
      ...job, state: "failed", generation: 4, terminalReason: "provider geometry failed",
    };
    const client = mockedClient([failedJob]);
    render(<StudioAi3dGenerationPanel client={client} />);
    fireEvent.click(await screen.findByRole("button", { name: /텍스트 → 3D · 생성 실패/u }));
    const issue = await screen.findByTestId("studio-ai-3d-terminal-issue");
    expect(issue.textContent).toContain("실패 이유");
    expect(issue.textContent).toContain("provider geometry failed");
    expect(issue.textContent).toContain("자동으로 돌려줘요");
    expect(issue.textContent).toContain("새 작업으로 시작해요");
  });
});
