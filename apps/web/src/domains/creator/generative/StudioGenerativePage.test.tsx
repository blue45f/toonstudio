// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioGenerativePage } from "./StudioGenerativePage";

import type { PropsWithChildren } from "react";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  create: vi.fn(),
  get: vi.fn(),
  list: vi.fn(),
  image: vi.fn(),
}));

vi.mock("./media-inference-client", () => ({
  inferenceStatus: mocks.status,
  createInferenceJob: mocks.create,
  getInferenceJob: mocks.get,
  listInferenceJobs: mocks.list,
  cancelInferenceJob: vi.fn(),
  inferenceArtifact: vi.fn(),
  isInferenceTerminal: (state: string) => ["succeeded", "failed", "cancelled"].includes(state),
}));

vi.mock("../spatial-reader/spatial-book", () => ({
  localSpatialImage: mocks.image,
}));

vi.mock("./GlbCapture", () => ({
  GlbCapture: ({ onCapture }: { onCapture: (source: string) => void }) => (
    <button type="button" onClick={() => onCapture("data:image/png;base64,R0xC")}>GLB 구도 테스트 캡처</button>
  ),
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/studio/generate"]}>
      <StudioGenerativePage />
    </MemoryRouter>,
  );
}

const queuedVideo = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "image-to-video",
  state: "queued",
  error: null,
  createdAt: "2026-09-30T00:00:00.000Z",
  updatedAt: "2026-09-30T00:00:00.000Z",
  artifacts: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.image.mockResolvedValue("data:image/png;base64,AAAA");
});

afterEach(cleanup);

describe("StudioGenerativePage", () => {
  it("explains an offline server, blocks generation and offers real alternatives", async () => {
    mocks.status.mockRejectedValue(new Error("추론 서버 점검 중"));
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "캐릭터에서, 움직이는 이야기로" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "추론 서버에 연결하지 못했어요." })).toBeTruthy();
    expect(screen.getByText("추론 서버 점검 중")).toBeTruthy();
    expect(screen.getByRole("button", { name: /실제 모델로 생성/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("link", { name: /내 AI 런타임에서 같은 변환 실행/u }).getAttribute("href")).toBe("/studio/ai-lab#ai-runtime");
    expect(screen.getByRole("link", { name: /모션 웹툰으로 직접 연출/u }).getAttribute("href")).toBe("/studio/motion-webtoon");

    const modes = screen.getByRole("group", { name: "변환 방식" });
    fireEvent.click(within(modes).getByRole("button", { name: /2D → 3D 모델/u }));
    expect(within(modes).getByRole("button", { name: /2D → 3D 모델/u }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: /3D 캐릭터 작업실에서 직접 만들기/u }).getAttribute("href")).toBe("/studio/assets/characters/new");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("submits a ready mode once an image is prepared and tracks the job steps", async () => {
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] });
    mocks.create.mockResolvedValue(queuedVideo);
    renderPage();

    expect(await screen.findByRole("heading", { name: /추론 서버 준비됨/u })).toBeTruthy();
    const generate = screen.getByRole("button", { name: /실제 모델로 생성/u });
    expect(generate.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("입력 이미지를 넣으면 생성 버튼이 켜져요.")).toBeTruthy();

    const file = new File(["png"], "panel.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("만화 컷 · 구도 이미지 선택"), { target: { files: [file] } });
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));
    fireEvent.click(generate);

    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    const [input, key] = mocks.create.mock.calls[0] as [{ kind: string; image: string }, string];
    expect(input.kind).toBe("image-to-video");
    expect(input.image).toBe("data:image/png;base64,AAAA");
    expect(key).toMatch(/^[0-9a-f-]{36}$/u);
    expect(await screen.findByText("GPU 작업 대기")).toBeTruthy();
    const steps = screen.getByRole("list", { name: "생성 진행 단계" });
    expect(within(steps).getAllByRole("listitem")[1]?.getAttribute("aria-current")).toBe("step");
  });

  it("새 파일을 읽을 때 이전 입력 전송을 막고 마지막으로 확인한 파일만 제출한다", async () => {
    const older = Promise.withResolvers<string>();
    const current = Promise.withResolvers<string>();
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] });
    mocks.create.mockResolvedValue(queuedVideo);
    mocks.image.mockResolvedValueOnce("data:image/png;base64,AAAA")
      .mockReturnValueOnce(older.promise).mockReturnValueOnce(current.promise);
    renderPage();

    await screen.findByRole("heading", { name: /추론 서버 준비됨/u });
    const form = screen.getByRole("form", { name: "입력 준비" });
    const generate = screen.getByRole("button", { name: /실제 모델로 생성/u });
    const input = screen.getByLabelText("만화 컷 · 구도 이미지 선택");
    const choose = (name: string) => fireEvent.change(input, { target: { files: [new File([name], name, { type: "image/png" })] } });
    choose("original.png");
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));

    choose("older.png");
    expect(generate.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("새 입력 이미지를 확인하는 중이에요.")).toBeTruthy();
    fireEvent.submit(form);
    expect(mocks.create).not.toHaveBeenCalled();

    act(() => {
      choose("current.png");
      fireEvent.submit(form);
    });
    await act(async () => older.resolve("data:image/png;base64,BBBB"));
    expect(generate.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("img", { name: "변환 입력 미리보기" }).getAttribute("src")).toBe("data:image/png;base64,AAAA");
    fireEvent.submit(form);
    expect(mocks.create).not.toHaveBeenCalled();

    await act(async () => current.resolve("data:image/png;base64,CCCC"));
    expect(generate.hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("img", { name: "변환 입력 미리보기" }).getAttribute("src")).toBe("data:image/png;base64,CCCC");
    fireEvent.click(generate);
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({ kind: "image-to-video", image: "data:image/png;base64,CCCC" });
  });

  it("대체 파일 확인에 실패하면 이전에 확인한 미리보기와 수동 제출 경로를 유지한다", async () => {
    const replacement = Promise.withResolvers<string>();
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] });
    mocks.image.mockResolvedValueOnce("data:image/png;base64,AAAA").mockReturnValueOnce(replacement.promise);
    renderPage();

    const input = screen.getByLabelText("만화 컷 · 구도 이미지 선택");
    const generate = screen.getByRole("button", { name: /실제 모델로 생성/u });
    fireEvent.change(input, { target: { files: [new File(["png"], "original.png", { type: "image/png" })] } });
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));
    fireEvent.change(input, { target: { files: [new File(["invalid"], "broken.png", { type: "image/png" })] } });
    expect(generate.hasAttribute("disabled")).toBe(true);
    await act(async () => replacement.reject(new Error("이미지를 읽을 수 없어요.")));

    expect(screen.getAllByRole("alert").filter((alert) => alert.textContent?.includes("이미지를 읽을 수 없어요."))).toHaveLength(1);
    expect(screen.getByRole("img", { name: "변환 입력 미리보기" }).getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(generate.hasAttribute("disabled")).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("새 3D 구도 캡처로 바꾸면 늦게 읽힌 사진을 무시한다", async () => {
    const pending = Promise.withResolvers<string>();
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "render-to-2d", ready: true, missing: [] }] });
    mocks.image.mockReturnValueOnce(pending.promise);
    renderPage();

    const modes = screen.getByRole("group", { name: "변환 방식" });
    fireEvent.click(within(modes).getByRole("button", { name: /3D.*2D/u }));
    fireEvent.change(screen.getByLabelText("3D 캐릭터 GLB 선택"), {
      target: { files: [new File(["glb"], "pose.glb", { type: "model/gltf-binary" })] },
    });
    fireEvent.change(screen.getByLabelText("또는 3D 캡처 PNG 선택"), {
      target: { files: [new File(["png"], "still.png", { type: "image/png" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "GLB 구도 테스트 캡처" }));
    await act(async () => pending.resolve("data:image/png;base64,UE5H"));

    expect(screen.getByRole("img", { name: "변환 입력 미리보기" }).getAttribute("src")).toBe("data:image/png;base64,R0xC");
    const generate = screen.getByRole("button", { name: /실제 모델로 생성/u });
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
