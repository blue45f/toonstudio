// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import type { MotionEpisode } from "./motion-webtoon-model";
import type { ScenarioFetchFn } from "./scenario-runtime-endpoint-client";
import { StudioScenarioNodeWorkbench } from "./StudioScenarioNodeWorkbench";

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => null,
}));
vi.mock("@/shared/ai/user-ai-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/user-ai-store")>()),
  userAiAutomaticExternalConnectionsForCapability: () => [],
}));

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });
}

function mockNativeDecoders(): void {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn().mockResolvedValue({ width: 2, height: 2, close: vi.fn() })
  );
  vi.spyOn(URL, "createObjectURL").mockReturnValue(
    "blob:verified-director-video"
  );
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(2);
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(2);
  vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(1);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(
    () => undefined
  );
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(
    () => undefined
  );
  vi.spyOn(HTMLMediaElement.prototype, "src", "set").mockImplementation(
    function (this: HTMLMediaElement) {
      queueMicrotask(() => {
        this.dispatchEvent(new Event("loadedmetadata"));
        this.dispatchEvent(new Event("loadeddata"));
      });
    }
  );
}

function runtimeFetch(): ReturnType<typeof vi.fn<ScenarioFetchFn>> {
  return vi.fn<ScenarioFetchFn>(async (url) => {
    if (url.endsWith("/object_info"))
      return json({
        CheckpointLoaderSimple: {
          input: { required: { ckpt_name: [["studio.safetensors"]] } },
        },
      });
    if (url.endsWith("/models"))
      return json({ data: [{ id: "studio-writer" }] });
    if (url.endsWith("/health")) return json({ configured: true });
    if (url.endsWith("/chat/completions"))
      return json({
        choices: [
          {
            message: {
              content: "승강장 불빛 아래 주은이 스케치북을 움켜쥐었다.",
            },
          },
        ],
      });
    if (url.endsWith("/prompt")) return json({ prompt_id: "prompt-live-001" });
    if (url.includes("/history/prompt-live-001"))
      return json({
        "prompt-live-001": {
          outputs: {
            "15": {
              images: [{ filename: "cut.png", subfolder: "", type: "output" }],
            },
          },
        },
      });
    if (url.includes("/view?"))
      return new Response(
        Uint8Array.from(atob(LAYERED_TEST_PNG), (value) => value.charCodeAt(0)),
        {
          headers: { "Content-Type": "image/png" },
        }
      );
    if (url.endsWith("/videos/generations"))
      return new Response(
        new Uint8Array([
          0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0,
        ]),
        { headers: { "Content-Type": "video/mp4" } }
      );
    throw new Error(`예상하지 않은 테스트 요청: ${url}`);
  });
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("시나리오 워크벤치의 실제 런타임 결과 연결", () => {
  it("서버 응답을 검증하고 본문·콘티·테이크 카드와 타임라인에 연결하며 접기와 테이크 비교에서 결과를 보존한다", async () => {
    mockNativeDecoders();
    const fetchMock = runtimeFetch();
    vi.stubGlobal("fetch", fetchMock);
    const open = vi.fn<(episode: MotionEpisode) => void>();
    render(<StudioScenarioNodeWorkbench onOpenDraft={open} />);
    for (const [role, url] of [
      ["comfyui", "https://comfy.example"],
      ["llm", "https://llm.example/v1"],
      ["t2v", "https://video.example"],
    ]) {
      fireEvent.change(screen.getByTestId(`runtime-${role}-url-input`), {
        target: { value: url },
      });
    }
    fireEvent.click(screen.getByTestId("runtime-probe-all-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("runtime-t2v-probe-msg").textContent).toContain(
        "연결 확인됨"
      )
    );
    expect(screen.getByDisplayValue("studio-writer")).toBeTruthy();
    expect(screen.getByDisplayValue("studio.safetensors")).toBeTruthy();

    fireEvent.click(screen.getByTestId("runtime-exec-llm-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("writer-beat-prose-1")).toHaveProperty(
        "value",
        "승강장 불빛 아래 주은이 스케치북을 움켜쥐었다."
      )
    );
    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    const imageUrl = `data:image/png;base64,${LAYERED_TEST_PNG}`;
    await waitFor(() =>
      expect(
        screen.getByTestId("conti-cut-preview-1").getAttribute("src")
      ).toBe(imageUrl)
    );

    fireEvent.click(screen.getByTestId("runtime-exec-t2v-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("director-shot-video-1").getAttribute("src")
      ).toBe("blob:verified-director-video")
    );
    fireEvent.click(screen.getByTestId("scenario-workbench-toggle"));
    fireEvent.click(screen.getByTestId("scenario-workbench-toggle"));
    expect(
      screen.getByTestId("director-shot-video-1").getAttribute("src")
    ).toBe("blob:verified-director-video");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("director-retake-add-1"));
    expect(screen.queryByTestId("director-shot-video-1")).toBeNull();
    fireEvent.click(screen.getByTestId("director-retake-prev-1"));
    expect(
      screen.getByTestId("director-shot-video-1").getAttribute("src")
    ).toBe("blob:verified-director-video");
    fireEvent.click(screen.getByTestId("scenario-quick-open-timeline-btn"));
    expect(open.mock.calls[0]?.[0].cuts[0]?.imageUrl).toBe(imageUrl);
    expect(
      fetchMock.mock.calls.filter(([url]) => url.endsWith("/prompt"))
    ).toHaveLength(1);
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        url.endsWith("/videos/generations")
      )
    ).toHaveLength(1);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.credentials).toBe("omit");
      expect(init?.redirect).toBe("error");
    }

    fireEvent.click(
      screen.getByRole("button", { name: "다운로드한 영상 닫기" })
    );
    expect(screen.queryByTestId("director-shot-video-1")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(
      "blob:verified-director-video"
    );
  });

  it("탭은 화살표와 Home/End로 선택·포커스가 함께 이동한다", () => {
    render(<StudioScenarioNodeWorkbench onOpenDraft={() => undefined} />);
    const first = screen.getByTestId("scenario-tab-project");
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(document.activeElement).toBe(
      screen.getByTestId("scenario-tab-writer")
    );
    expect(
      screen.getByTestId("scenario-tab-writer").getAttribute("aria-selected")
    ).toBe("true");
    fireEvent.keyDown(document.activeElement ?? first, { key: "End" });
    expect(document.activeElement).toBe(
      screen.getByTestId("scenario-tab-director")
    );
    fireEvent.keyDown(document.activeElement ?? first, { key: "Home" });
    expect(document.activeElement).toBe(first);
  });
});
