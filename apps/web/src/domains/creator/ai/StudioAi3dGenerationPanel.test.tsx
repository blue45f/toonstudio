// @vitest-environment jsdom

import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";

import {
  Studio3dGenerationHttpClient,
  Studio3dGenerationRequestError,
  type Studio3dGenerationJob,
} from "./studio-3d-generation-client";
import { StudioAi3dGenerationPanel } from "./StudioAi3dGenerationPanel";
import * as images from "./studio-ai-reference-images";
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

const originalLanguage = useI18n.getState().lang;
const initialGeneration = useApp.getState().authGeneration;
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: originalLanguage });
  useApp.setState({ authGeneration: initialGeneration });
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

function photo(name: string): File {
  const bytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="),
    char => char.charCodeAt(0));
  return new File([bytes], name, { type: "image/png" });
}

function choose(name: string, file: File) {
  fireEvent.change(screen.getByLabelText(name), { target: { files: [file] } });
}

const start = () => screen.getByRole<HTMLButtonElement>("button", { name: "3D 생성 시작" });
const imageJob: Studio3dGenerationJob = {
  ...job, id: "job-photo", request: { ...job.request, provider: "varco-3d", mode: "image-to-3d", transport: "byok" },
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

  it("VARCO로 바꾸면 보이지 않는 프롬프트·원본 모델을 제외하고 발급처를 직접 고른 뒤 사진만 전송한다", async () => {
    const fetchMock = vi.fn<typeof fetch>((_, init) => Promise.resolve(response(init?.method === "POST" ? imageJob : [])));
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: fetchMock });
    render(<StudioAi3dGenerationPanel client={client} />);
    fireEvent.click(screen.getByRole("tab", { name: "모델 재질 생성" }));
    fireEvent.change(screen.getByLabelText("생성 설명"), { target: { value: "이전 설명" } });
    choose("원본 3D 모델", new File(["glb"], "original.glb"));
    fireEvent.change(screen.getByTestId("studio-ai-3d-provider-select"), { target: { value: "varco-3d" } });
    expect(screen.queryByLabelText("생성 설명")).toBeNull();
    expect(screen.queryByLabelText("원본 3D 모델")).toBeNull();
    expect(screen.queryByRole("tab", { name: "텍스트 → 3D" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "모델 재질 생성" })).toBeNull();
    expect(screen.getByRole("tab", { name: "이미지 → 3D" }).getAttribute("aria-selected")).toBe("true");
    choose("참조 이미지 1장", photo("desk.png"));
    await waitFor(() => expect(screen.queryByText("사진 형식을 확인하고 있어요.")).toBeNull());
    expect(start().disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "NC OpenAPI" }));
    expect(screen.getByRole<HTMLButtonElement>("tab", { name: "멀티뷰 → 3D" }).disabled).toBe(true);
    await waitFor(() => expect(start().disabled).toBe(false));
    fireEvent.click(start());
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const body = String(fetchMock.mock.calls.find(([, init]) => init?.method === "POST")?.[1]?.body);
    expect(JSON.parse(body)).toMatchObject({
      mode: "image-to-3d", transport: "byok", images: [{ filename: "desk.png", label: "view-1" }],
      options: { provider: "varco-3d", surface: "nc-openapi" },
    });
    expect(body).not.toMatch(/이전 설명|original.glb|textureResolution|"pose"/u);
  });

  it("다각도 좌우를 생략해도 사진과 방향이 일치하며 한 장 모드의 사진은 섞이지 않는다", async () => {
    const client = mockedClient();
    const create = vi.spyOn(client, "create").mockResolvedValue({ ...imageJob, request: { ...imageJob.request, mode: "multiview-to-3d" } });
    render(<StudioAi3dGenerationPanel client={client} availableProviders={["varco-3d"]} />);
    expect(screen.getByLabelText("참조 이미지 1장").getAttribute("accept")).toBe("image/png,image/jpeg,image/webp");
    fireEvent.click(screen.getByRole("radio", { name: "VARCO Studio" }));
    choose("참조 이미지 1장", photo("solo.png"));
    fireEvent.keyDown(screen.getByRole("tab", { name: "이미지 → 3D" }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "멀티뷰 → 3D" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "좌우 바꾸기" }).disabled).toBe(true);
    choose("왼쪽", photo("right.png"));
    choose("정면", photo("back.png"));
    expect(start().disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("뒷면");
    choose("뒷면", photo("front.png"));
    choose("오른쪽", photo("left.png"));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "앞뒤 바꾸기" }).disabled).toBe(true);
    await waitFor(() => expect(start().disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "앞뒤 바꾸기" }));
    fireEvent.click(screen.getByRole("button", { name: "좌우 바꾸기" }));
    fireEvent.click(screen.getByRole("button", { name: "왼쪽 사진 빼기" }));
    fireEvent.change(screen.getByLabelText("출력 품질"), { target: { value: "free" } });
    expect(screen.queryByLabelText("삼각형 면 수")).toBeNull();
    expect(screen.getByText(/크레딧이 차감될 수 있어요/u)).not.toBeNull();
    const submit = start();
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    const input = create.mock.calls[0]?.[0];
    expect(input?.mode).toBe("multiview-to-3d");
    expect(input?.images?.map(item => [item.filename, item.label])).toEqual([
      ["front.png", "front"], ["back.png", "back"], ["right.png", "right"],
    ]);
    expect(input?.options).toMatchObject({ surface: "studio", meshMode: "Raw", targetFaceCount: 500_000 });
    expect(input?.options).not.toHaveProperty("seed");
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "처리 경로" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("tab", { name: "이미지 → 3D" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "취소" }).disabled).toBe(false);
  });

  it("둔갑한 파일과 잘못된 면 수를 거부하고 입력을 고치면 다시 사용할 수 있다", async () => {
    const client = mockedClient();
    const create = vi.spyOn(client, "create");
    render(<StudioAi3dGenerationPanel client={client} availableProviders={["varco-3d"]} />);
    fireEvent.click(screen.getByRole("radio", { name: "VARCO Studio" }));
    const label = "참조 이미지 1장";
    for (const file of [
      new File(["fake"], "fake.png", { type: "image/png" }),
      new File(["a"], "other.gif", { type: "image/gif" }),
      new File([], "empty.png", { type: "image/png" }),
      photo("../invalid.png"),
    ]) {
      choose(label, file);
      await screen.findByRole("alert");
      expect(start().disabled).toBe(true);
      fireEvent.click(start());
    }
    choose(label, photo("chair.png"));
    await waitFor(() => expect(start().disabled).toBe(false));
    fireEvent.change(screen.getByLabelText("출력 품질"), { target: { value: "character" } });
    const count = screen.getByLabelText<HTMLInputElement>("사각형 면 수");
    fireEvent.change(count, { target: { value: "100001" } });
    expect(count.value).toBe("100001");
    expect(screen.getByRole("alert").textContent).toContain("100000");
    expect(start().disabled).toBe(true);
    fireEvent.change(count, { target: { value: "80000" } });
    expect(start().disabled).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it("각 사진과 전체 본문 제한을 구분하고 잘못된 다섯 번째 사진을 제출하지 않는다", async () => {
    const client = mockedClient();
    render(<StudioAi3dGenerationPanel client={client} availableProviders={["varco-3d"]} />);
    fireEvent.click(screen.getByRole("radio", { name: "VARCO Studio" }));
    fireEvent.click(screen.getByRole("tab", { name: "멀티뷰 → 3D" }));
    const fileWithSize = (size: number) => Object.defineProperty(photo("picture.png"), "size", { value: size });
    choose("정면", fileWithSize(10_000_001));
    expect((await screen.findByRole("alert")).textContent).toContain("한 장");
    choose("정면", fileWithSize(6_000_000));
    choose("뒷면", fileWithSize(6_000_000));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("합계"));
    expect(start().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("정면"), { target: { files: [photo("a.png"), photo("b.png")] } });
    expect(screen.getByRole("alert").textContent).toContain("한 장씩");
    expect(start().disabled).toBe(true);
  });

  it("교체한 사진의 늦은 검사 결과를 무시하고 화면에서 뺀 미리보기를 해제한다", async () => {
    let finish: ((matches: boolean) => void) | undefined;
    const signature = vi.spyOn(images, "matchesStudioAiReferenceImageSignature");
    signature.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(true);
    const preview = "blob:studio-3d-preview";
    vi.spyOn(URL, "createObjectURL").mockReturnValue(preview);
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    render(<StudioAi3dGenerationPanel client={mockedClient()} availableProviders={["varco-3d"]} />);
    fireEvent.click(screen.getByRole("radio", { name: "VARCO Studio" }));
    choose("참조 이미지 1장", photo("first.png"));
    await waitFor(() => expect(signature).toHaveBeenCalledTimes(1));
    choose("참조 이미지 1장", photo("replacement.png"));
    await waitFor(() => expect(start().disabled).toBe(false));
    await act(async () => { finish?.(false); });
    expect(start().disabled).toBe(false);
    expect(screen.getByText("replacement.png")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /사진 빼기/u }));
    expect(start().disabled).toBe(true);
    expect(revoke).toHaveBeenCalledWith(preview);
  });

  it("영어 화면에서 발급처와 비용·필수 방향을 안내한다", async () => {
    useI18n.setState({ lang: "en" });
    render(<StudioAi3dGenerationPanel client={mockedClient()} availableProviders={["varco-3d"]} />);
    fireEvent.click(screen.getByRole("radio", { name: "VARCO Studio" }));
    fireEvent.click(screen.getByRole("tab", { name: "Multi-view → 3D" }));
    expect(screen.getByLabelText("Front")).toBeDefined();
    expect(screen.getByLabelText("Back")).toBeDefined();
    expect(screen.getByText(/may charge credits/u)).toBeDefined();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start 3D generation" }).disabled).toBe(true);
    await act(async () => {});
  });

  it("키가 없는 원고에서는 완성본만 더 불러오고 기존 작업을 폴링하지 않는다", async () => {
    const history = Array.from({ length: 21 }, (_, index) => ({ ...readyJob, id: `ready-${index}` }));
    const client = mockedClient([imageJob, ...history]);
    const advance = vi.spyOn(client, "advance");
    render(<StudioAi3dGenerationPanel client={client} availableProviders={[]} />);
    await screen.findByText("생성 작업 내역 21건");
    expect(screen.queryByRole("button", { name: "3D 생성 시작" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이전 작업 더 보기" }));
    const jobs = screen.getAllByRole("button", { name: /텍스트 → 3D · 사용 준비 완료/u });
    expect(jobs).toHaveLength(21);
    fireEvent.click(jobs[20]);
    expect(screen.getByRole("button", { name: "GLB 다운로드" })).toBeDefined();
    expect(advance).not.toHaveBeenCalled();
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

  it("진행 중 사진 모델 조회가 멈춰도 이전 결과를 쓰고 원래 작업만 다시 확인한다", async () => {
    vi.useFakeTimers();
    const client = mockedClient([imageJob, readyJob]);
    const create = vi.spyOn(client, "create");
    const advance = vi.spyOn(client, "advance")
      .mockRejectedValueOnce(new Studio3dGenerationRequestError("발급처 확인", 400))
      .mockResolvedValue({ ...imageJob, generation: imageJob.generation + 1, state: "cancelled" });
    const file = new Blob([new Uint8Array(28)]);
    const read = vi.spyOn(client, "downloadArtifact").mockResolvedValue(file);
    render(<StudioAi3dGenerationPanel client={client} availableProviders={["varco-3d"]} />);
    await tick();
    fireEvent.click(screen.getByText(/생성 작업 내역 2건/u));
    const saved = () => screen.getByRole<HTMLButtonElement>("button", { name: /텍스트 → 3D · 사용 준비 완료/u });
    expect(saved().disabled).toBe(true);
    await tick(4_000);
    expect(saved().disabled).toBe(false);
    fireEvent.click(saved());
    expect(start().disabled).toBe(true);
    expect(screen.getByTestId("studio-ai-3d-provider-select")).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "GLB 다운로드" }));
    await tick();
    expect(read).toHaveBeenCalledExactlyOnceWith("revision-1", expect.any(AbortSignal));
    fireEvent.click(screen.getByRole("button", { name: "기존 작업 상태 다시 확인" }));
    await tick();
    expect(advance.mock.calls.map(([id]) => id)).toEqual([imageJob.id, imageJob.id]);
    expect(create).not.toHaveBeenCalled();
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

  it("장면에 넣을 종류와 실제 높이를 고르고 범위를 벗어나면 파일을 요청하지 않는다", async () => {
    const client = mockedClient([readyJob]);
    const file = new Blob(["glb"], { type: "model/gltf-binary" });
    const download = vi.spyOn(client, "downloadArtifact").mockResolvedValue(file);
    const insert = vi.fn();
    render(<StudioAi3dGenerationPanel client={client} onInsertArtifact={insert} />);
    fireEvent.click(await screen.findByRole("button", { name: /텍스트 → 3D · 사용 준비 완료/u }));
    const height = screen.getByRole("spinbutton", { name: "전체 높이 (cm)" });
    expect(height).toHaveProperty("value", "80");
    fireEvent.click(screen.getByRole("button", { name: "배경" }));
    expect(height).toHaveProperty("value", "300");
    fireEvent.click(screen.getByRole("button", { name: "인물" }));
    expect(height).toHaveProperty("value", "170");
    fireEvent.change(height, { target: { value: "0" } });
    const place = screen.getByRole("button", { name: "장면에 삽입" });
    expect(place.hasAttribute("disabled")).toBe(true);
    fireEvent.click(place);
    expect(download).not.toHaveBeenCalled();
    fireEvent.change(height, { target: { value: "163" } });
    await act(async () => { fireEvent.click(place); });
    expect(insert).toHaveBeenCalledExactlyOnceWith(readyJob, file, { classification: "character", heightMeters: 1.63 });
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

  it.each(["소재로 저장", "장면에 삽입", "GLB 다운로드"])("%s 도중 같은 계정으로 재로그인하면 다운로드를 폐기한다", async action => {
    const client = mockedClient([readyJob]);
    const transfer = Promise.withResolvers<Blob>();
    const download = vi.spyOn(client, "downloadArtifact").mockReturnValue(transfer.promise);
    const save = vi.fn();
    const insert = vi.fn();
    render(<StudioAi3dGenerationPanel client={client} onSaveArtifact={save} onInsertArtifact={insert} />);
    fireEvent.click(await screen.findByRole("button", { name: /텍스트 → 3D · 사용 준비 완료/u }));
    fireEvent.click(screen.getByRole("button", { name: action }));
    expect(download).toHaveBeenCalledOnce();
    act(() => useApp.setState({ authGeneration: initialGeneration + 1 }));
    expect(download.mock.calls[0]?.[1]?.aborted).toBe(true);
    await act(async () => transfer.resolve(new Blob(["glb"])));
    expect(save).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(downloadCreatorBlob).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: action }).hasAttribute("disabled")).toBe(false);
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

  it("같은 이름의 원화로 교체해도 이전 미리보기와 전송 확인을 재사용하지 않는다", async () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:artwork");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const client = mockedClient();
    const seedFile = new File([new Uint8Array(128)], "cutout.png", { type: "image/png" });
    const panel = (file: File) => <StudioAi3dGenerationPanel client={client} seedFile={file} seedRequestId="same-selection" />;
    const view = render(panel(seedFile));
    const image = () => screen.getByRole("img", { name: "3D 생성에 사용할 원화" });
    const confirm = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /이 그림을/u });
    const submit = () => screen.getByRole<HTMLButtonElement>("button", { name: "원화 보내고 3D 생성 시작" });
    expect(screen.getByRole("tab", { name: "이미지 → 3D" }).getAttribute("aria-selected")).toBe("true");
    expect(confirm().disabled).toBe(true);
    fireEvent.load(image());
    fireEvent.click(confirm());
    expect(submit().disabled).toBe(false);
    const previous = image();
    view.rerender(panel(photo("cutout.png")));
    expect(image()).not.toBe(previous);
    fireEvent.load(previous);
    expect(confirm().disabled).toBe(true);
    expect(confirm().checked).toBe(false);
    fireEvent.load(image());
    expect(confirm().disabled).toBe(false);
    expect(submit().disabled).toBe(true);
    await act(async () => {});
  });

  it("StrictMode 이중 마운트에서 아직 진행 중인 조회를 중단하지 않고 한 번만 보낸다", async () => {
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: vi.fn<typeof fetch>() });
    const pending = Promise.withResolvers<readonly Studio3dGenerationJob[]>();
    const list = vi.spyOn(client, "list").mockReturnValue(pending.promise);
    const view = render(<StrictMode><StudioAi3dGenerationPanel client={client} /></StrictMode>);
    await act(async () => {});
    expect(list).toHaveBeenCalledOnce();
    const signal = list.mock.calls[0]?.[0];
    expect(signal?.aborted).toBe(false);
    await act(async () => { pending.resolve([readyJob]); });
    expect(await screen.findByRole("button", { name: /텍스트 → 3D · 사용 준비 완료/u })).toBeTruthy();
    view.unmount();
    await act(async () => {});
    expect(signal?.aborted).toBe(true);
  });

  it("실제 화면 종료 시 미완료 목록 조회를 중단한다", async () => {
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: vi.fn<typeof fetch>() });
    const pending = Promise.withResolvers<readonly Studio3dGenerationJob[]>();
    const list = vi.spyOn(client, "list").mockReturnValue(pending.promise);
    const view = render(<StudioAi3dGenerationPanel client={client} />);
    const signal = list.mock.calls[0]?.[0];
    expect(signal?.aborted).toBe(false);
    view.unmount();
    await act(async () => {});
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve([readyJob]); });
    expect(screen.queryByRole("button", { name: /사용 준비 완료/u })).toBeNull();
  });

  it("계정 클라이언트 전환은 이전 미완료 조회를 중단하고 늦은 행을 표시하지 않는다", async () => {
    const first = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: vi.fn<typeof fetch>() });
    const second = new Studio3dGenerationHttpClient({ userId: "user-2", fetchImpl: vi.fn<typeof fetch>() });
    const pending = Promise.withResolvers<readonly Studio3dGenerationJob[]>();
    const oldList = vi.spyOn(first, "list").mockReturnValue(pending.promise);
    const nextList = vi.spyOn(second, "list").mockResolvedValue([]);
    const view = render(<StudioAi3dGenerationPanel client={first} />);
    const signal = oldList.mock.calls[0]?.[0];
    expect(signal?.aborted).toBe(false);
    view.rerender(<StudioAi3dGenerationPanel client={second} />);
    expect(signal?.aborted).toBe(true);
    expect(nextList.mock.calls[0]?.[0]?.aborted).toBe(false);
    await act(async () => { pending.resolve([readyJob]); });
    expect(screen.queryByRole("button", { name: /사용 준비 완료/u })).toBeNull();
    expect(oldList).toHaveBeenCalledOnce();
    expect(nextList).toHaveBeenCalledOnce();
  });

  it("목록 오류 뒤 재시도는 앞 요청을 재사용하지 않고 새 신호로 읽는다", async () => {
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: vi.fn<typeof fetch>() });
    const list = vi.spyOn(client, "list").mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([readyJob]);
    render(<StudioAi3dGenerationPanel client={client} />);
    const retry = await screen.findByRole("button", { name: "생성 내역 다시 불러오기" });
    const signal = list.mock.calls[0]?.[0];
    fireEvent.click(retry);
    expect(signal?.aborted).toBe(true);
    expect(list.mock.calls[1]?.[0]?.aborted).toBe(false);
    expect(list.mock.calls[1]?.[0]).not.toBe(signal);
    expect(await screen.findByRole("button", { name: /텍스트 → 3D · 사용 준비 완료/u })).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });
});
