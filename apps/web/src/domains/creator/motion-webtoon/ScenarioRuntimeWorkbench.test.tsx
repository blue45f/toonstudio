// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_TONE_STYLE_PROFILES,
  parseScenarioToNodeGraph,
  type ScenarioNodeGraphDocument,
} from "@toonstudio/contracts/scenario-node-pipeline";

import {
  ScenarioRuntimeWorkbench,
  type ScenarioRenderedImage,
} from "./ScenarioRuntimeWorkbench";
import {
  executeLiveComfyContiRender,
  executeLiveLlmCompletion,
  executeLiveT2vShotRender,
} from "./scenario-runtime-endpoint-client";
import "./__tests__/scenario-device-database";
import { DEFAULT_SAMPLE_SCENARIO_TEXT } from "./scenario-node-sample";

vi.mock("./scenario-runtime-endpoint-client", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("./scenario-runtime-endpoint-client")
  >();
  return {
    ...actual,
    executeLiveComfyContiRender: vi.fn(),
    executeLiveLlmCompletion: vi.fn(),
    executeLiveT2vShotRender: vi.fn(),
  };
});
const llm = vi.mocked(executeLiveLlmCompletion);
const comfy = vi.mocked(executeLiveComfyContiRender);
const video = vi.mocked(executeLiveT2vShotRender);
function deferred<T>() {
  let finish: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    finish = resolve;
  });
  return {
    promise,
    resolve: (value: T) => {
      if (!finish) throw new Error("대기 객체 초기화 실패");
      finish(value);
    },
  };
}
function props() {
  const tone = DEFAULT_TONE_STYLE_PROFILES[0];
  if (!tone) throw new Error("기본 문체 fixture 누락");
  return {
    actorId: "actor-a",
    graph: parseScenarioToNodeGraph({
      title: "원고",
      rawScenarioText: DEFAULT_SAMPLE_SCENARIO_TEXT,
    }),
    selectedSceneNumber: 1,
    tone,
    onEdit: vi.fn<(graph: ScenarioNodeGraphDocument) => boolean>(() => true),
    onImages:
      vi.fn<
        (
          projectId: string,
          images: Readonly<Record<string, ScenarioRenderedImage>>
        ) => void
      >(),
  };
}
beforeEach(() => {
  localStorage.clear();
  llm.mockReset();
  comfy.mockReset();
  video.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("실제 런타임 워크벤치의 원고 적용과 요청 수명", () => {
  it("중복 클릭은 1개 요청만 전송하고 현재 씬에 결과를 적용한다", async () => {
    const input = props();
    const pending =
      deferred<Awaited<ReturnType<typeof executeLiveLlmCompletion>>>();
    llm.mockReturnValue(pending.promise);
    render(<ScenarioRuntimeWorkbench {...input} />);
    await waitFor(() => expect(screen.getByTestId("runtime-exec-llm-btn").matches(":disabled")).toBe(false));
    const button = screen.getByTestId("runtime-exec-llm-btn");
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(llm).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve({ ok: true, text: "완성된 본문" }));
    expect(input.onEdit).toHaveBeenCalledTimes(1);
    expect(input.onEdit.mock.calls[0]?.[0]).toMatchObject({
      scenes: [
        expect.objectContaining({
          beats: [expect.objectContaining({ generatedProse: "완성된 본문" })],
        }),
        expect.anything(),
        expect.anything(),
      ],
    });
    expect(llm.mock.calls[0]?.[0].systemPrompt).toContain(
      input.tone.signatureDirectivesKo
    );
  });
  it("요청 중 세계관이나 문체가 바뀌면 생성 결과만 보관하고 원고를 덮지 않는다", async () => {
    const input = props();
    const pending =
      deferred<Awaited<ReturnType<typeof executeLiveLlmCompletion>>>();
    llm.mockReturnValue(pending.promise);
    const view = render(<ScenarioRuntimeWorkbench {...input} />);
    await waitFor(() => expect(screen.getByTestId("runtime-exec-llm-btn").matches(":disabled")).toBe(false));
    fireEvent.click(screen.getByTestId("runtime-exec-llm-btn"));
    view.rerender(
      <ScenarioRuntimeWorkbench
        {...input}
        graph={{ ...input.graph, worldSetting: "바뀐 세계관" }}
      />
    );
    await act(async () =>
      pending.resolve({ ok: true, text: "이전 맥락의 본문" })
    );
    expect(input.onEdit).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("이전 맥락의 본문")).toBeTruthy();
  });
  it("계정 세션이 바뀌면 이전 요청을 중단하고 늦은 결과를 적용하지 않는다", async () => {
    const input = props();
    const pending =
      deferred<Awaited<ReturnType<typeof executeLiveLlmCompletion>>>();
    llm.mockReturnValue(pending.promise);
    const view = render(<ScenarioRuntimeWorkbench key="actor-a" {...input} />);
    await waitFor(() => expect(screen.getByTestId("runtime-exec-llm-btn").matches(":disabled")).toBe(false));
    fireEvent.click(screen.getByTestId("runtime-exec-llm-btn"));
    const signal = llm.mock.calls[0]?.[0].signal;
    view.rerender(
      <ScenarioRuntimeWorkbench key="actor-b" {...input} actorId="actor-b" />
    );
    expect(signal?.aborted).toBe(true);
    await act(async () =>
      pending.resolve({ ok: true, text: "다른 계정 본문" })
    );
    expect(input.onEdit).not.toHaveBeenCalled();
    expect(screen.queryByDisplayValue("다른 계정 본문")).toBeNull();
  });
  it("Comfy 접수 영수증으로 같은 작업만 다시 조회한다", async () => {
    const input = props();
    comfy
      .mockImplementationOnce(async (request) => {
        request.onPromptAccepted?.("job-1");
        return { ok: true, status: "pending", promptId: "job-1" };
      })
      .mockResolvedValueOnce({
        ok: true,
        status: "complete",
        promptId: "job-1",
        imageDataUrl: "data:image/png;base64,test",
      });
    render(<ScenarioRuntimeWorkbench {...input} />);
    await waitFor(() => expect(screen.getByTestId("runtime-exec-llm-btn").matches(":disabled")).toBe(false));
    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    await waitFor(() => expect(screen.getByText(/작업 job-1/u)).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId("runtime-exec-comfyui-btn")).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    await waitFor(() => expect(comfy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(input.onImages).toHaveBeenCalledTimes(1));
    expect(comfy.mock.calls[1]?.[0].resumePromptId).toBe("job-1");
  });
  it("접수 여부가 불명확하면 자동·반복 재제출을 막는다", async () => {
    const input = props();
    comfy.mockResolvedValue({
      ok: false,
      reasonKo: "연결 끊김",
      submitted: true,
    });
    render(<ScenarioRuntimeWorkbench {...input} />);
    await waitFor(() => expect(screen.getByTestId("runtime-exec-llm-btn").matches(":disabled")).toBe(false));
    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("연결 끊김")
    );
    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("대기열")
    );
    expect(comfy).toHaveBeenCalledTimes(1);
  });
  it("씬 변경 후 온 이미지는 다운로드용으로만 보관하고 후속 씬 적용에도 섞지 않는다", async () => {
    const input = props();
    const pending =
      deferred<Awaited<ReturnType<typeof executeLiveComfyContiRender>>>();
    comfy
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({
        ok: true,
        status: "complete",
        promptId: "job-2",
        imageDataUrl: "data:image/png;base64,second",
      });
    const view = render(<ScenarioRuntimeWorkbench {...input} />);
    await waitFor(() => expect(screen.getByTestId("runtime-exec-llm-btn").matches(":disabled")).toBe(false));
    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    const changed = {
      ...input.graph,
      scenes: input.graph.scenes.map((scene, index) =>
        index === 0 ? { ...scene, title: "새 씬" } : scene
      ),
    };
    view.rerender(
      <ScenarioRuntimeWorkbench
        {...input}
        graph={changed}
        selectedSceneNumber={2}
      />
    );
    await act(async () =>
      pending.resolve({
        ok: true,
        status: "complete",
        promptId: "job-1",
        imageDataUrl: "data:image/png;base64,first",
      })
    );
    expect(input.onImages).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    await waitFor(() => expect(input.onImages).toHaveBeenCalledTimes(1));
    expect(Object.keys(input.onImages.mock.calls[0]?.[1] ?? {})).toEqual([
      changed.scenes[1]?.cuts[0]?.id,
    ]);
  });
  it("취소 후 늦게 준비된 영상 URL은 미리보기에 붙이지 않고 해제한다", async () => {
    const input = props();
    const pending =
      deferred<Awaited<ReturnType<typeof executeLiveT2vShotRender>>>();
    video.mockReturnValue(pending.promise);
    const revoke = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);
    render(<ScenarioRuntimeWorkbench {...input} />);
    await waitFor(() => expect(screen.getByTestId("runtime-exec-llm-btn").matches(":disabled")).toBe(false));
    fireEvent.click(screen.getByTestId("runtime-exec-t2v-btn"));
    fireEvent.click(screen.getByRole("button", { name: /요청 취소/u }));
    await act(async () =>
      pending.resolve({
        ok: true,
        videoObjectUrl: "blob:late",
        contentType: "video/mp4",
        byteLength: 50,
      })
    );
    expect(revoke).toHaveBeenCalledWith("blob:late");
    expect(document.querySelector("video")).toBeNull();
  });
});
