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

import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import {
  clearStagedStudioComfyFaceSheet,
  clearStagedStudioComfyLineartGuide,
  stageStudioComfyFaceSheet,
  stageStudioComfyLineartGuide,
} from "../ai/studio-comfy-lineart-guide-bridge";
import type { MotionEpisode } from "./motion-webtoon-model";
import type { ScenarioFetchFn } from "./scenario-runtime-endpoint-client";
import "./__tests__/scenario-device-database";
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

  it("커스텀 노드 워크플로 템플릿(ControlNet·IPAdapter·WanVideo I2V) 준비 상태를 표시하고 WanVideo WebM 결과를 디렉터 샷 영상에 바인딩한다", async () => {
    mockNativeDecoders();
    let lastSubmittedPrompt: Record<string, { class_type: string; inputs: Record<string, unknown> }> = {};
    const fetchMock = vi.fn<ScenarioFetchFn>(async (url, init) => {
      if (url.endsWith("/object_info"))
        return json({
          CheckpointLoaderSimple: {
            input: { required: { ckpt_name: [["studio.safetensors"]] } },
          },
          CLIPTextEncode: {},
          EmptyLatentImage: {},
          KSampler: {},
          VAEDecode: {},
          SaveImage: {},
          LoadImage: { input: { required: { image: [["guide.png"]] } } },
          ControlNetLoader: {
            input: { required: { control_net_name: [["cn_lineart_xl.safetensors"]] } },
          },
          LineArtPreprocessor: {},
          ControlNetApplyAdvanced: {},
          UNETLoader: {
            input: { required: { unet_name: [["wan2.2_ti2v_5B_fp16.safetensors"]] } },
          },
          CLIPLoader: {},
          VAELoader: {},
          Wan22ImageToVideoLatent: {},
          ModelSamplingSD3: {},
          SaveWEBM: {},
        });
      if (url.endsWith("/prompt")) {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as {
          prompt: Record<string, { class_type: string; inputs: Record<string, unknown> }>;
        };
        lastSubmittedPrompt = parsed.prompt;
        return json({ prompt_id: "wan-job-001" });
      }
      if (url.includes("/history/wan-job-001"))
        return json({
          "wan-job-001": {
            outputs: {
              "11": {
                videos: [{ filename: "shot_r0.webm", subfolder: "", type: "output" }],
              },
            },
          },
        });
      if (url.includes("/view?"))
        return new Response(
          new Uint8Array([
            26, 69, 223, 163, 147, 66, 130, 132, 119, 101, 98, 109, 66, 135,
            129, 2, 66, 133, 129, 2,
          ]),
          { headers: { "Content-Type": "video/webm" } }
        );
      throw new Error(`예상하지 않은 테스트 요청: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<StudioScenarioNodeWorkbench onOpenDraft={() => undefined} />);
    fireEvent.change(screen.getByTestId("runtime-comfyui-url-input"), {
      target: { value: "https://comfy.example" },
    });
    fireEvent.click(screen.getByTestId("runtime-probe-comfyui-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("runtime-comfyui-template-readiness").textContent
      ).toContain("준비됨")
    );

    const templateSelect = screen.getByTestId("runtime-comfyui-template-select");
    fireEvent.change(templateSelect, { target: { value: "controlnet-lineart" } });
    expect(screen.getByTestId("runtime-comfyui-controlnet-input")).toBeTruthy();
    expect(
      screen.getByTestId("runtime-comfyui-template-readiness").textContent
    ).toContain("필수 노드 10개 준비됨");

    fireEvent.change(templateSelect, { target: { value: "ipadapter-faceid" } });
    expect(screen.getByTestId("runtime-comfyui-face-input")).toBeTruthy();
    expect(
      screen.getByTestId("runtime-comfyui-template-readiness").textContent
    ).toContain("미설치 노드: IPAdapterUnifiedLoaderFaceID, IPAdapterFaceID");

    fireEvent.change(templateSelect, { target: { value: "wanvideo-i2v" } });
    expect(screen.getByTestId("runtime-comfyui-wan-unet-input")).toBeTruthy();
    expect(
      screen.getByTestId("runtime-comfyui-template-readiness").textContent
    ).toContain("필수 노드 10개 준비됨");

    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("director-shot-video-1").getAttribute("src")
      ).toBe("blob:verified-director-video")
    );
    expect(lastSubmittedPrompt["1"]?.class_type).toBe("UNETLoader");
    expect(lastSubmittedPrompt["7"]?.class_type).toBe("Wan22ImageToVideoLatent");
    expect(lastSubmittedPrompt["11"]?.class_type).toBe("SaveWEBM");
  });

  it("브라우저에서 로컬 스케치·캐릭터 시트·렌더 콘티를 ComfyUI /upload/image로 업로드해 LoadImage 파일명을 자동 채우고 위조 파일은 차단한다", async () => {
    mockNativeDecoders();
    const pngBytes = Uint8Array.from(atob(LAYERED_TEST_PNG), (c) =>
      c.charCodeAt(0)
    );
    let uploadSeq = 0;
    const uploadedForms: FormData[] = [];
    const submittedPrompts: Record<
      string,
      { class_type: string; inputs: Record<string, unknown> }
    >[] = [];

    const fetchMock = vi.fn<ScenarioFetchFn>(async (url, init) => {
      if (url.endsWith("/upload/image")) {
        uploadSeq += 1;
        const form = init?.body as FormData;
        uploadedForms.push(form);
        return json({
          name: `uploaded_asset_${uploadSeq}.png`,
          subfolder: "",
          type: "input",
        });
      }
      if (url.endsWith("/prompt")) {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as {
          prompt: Record<
            string,
            { class_type: string; inputs: Record<string, unknown> }
          >;
        };
        submittedPrompts.push(parsed.prompt);
        return json({ prompt_id: `job-${submittedPrompts.length}` });
      }
      if (url.includes("/history/job-1"))
        return json({
          "job-1": {
            outputs: {
              "15": {
                images: [{ filename: "conti1.png", subfolder: "", type: "output" }],
              },
            },
          },
        });
      if (url.includes("/history/job-2"))
        return json({
          "job-2": {
            outputs: {
              "11": {
                videos: [
                  { filename: "wan_out.webm", subfolder: "", type: "output" },
                ],
              },
            },
          },
        });
      if (url.includes("filename=conti1.png"))
        return new Response(pngBytes, {
          headers: { "Content-Type": "image/png" },
        });
      if (url.includes("filename=wan_out.webm"))
        return new Response(
          new Uint8Array([
            26, 69, 223, 163, 147, 66, 130, 132, 119, 101, 98, 109, 66, 135,
            129, 2, 66, 133, 129, 2,
          ]),
          { headers: { "Content-Type": "video/webm" } }
        );
      throw new Error(`예상하지 않은 요청: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<StudioScenarioNodeWorkbench onOpenDraft={() => undefined} />);
    fireEvent.change(screen.getByTestId("runtime-comfyui-url-input"), {
      target: { value: "https://comfy.example" },
    });

    const templateSelect = screen.getByTestId("runtime-comfyui-template-select");
    fireEvent.change(templateSelect, {
      target: { value: "controlnet-ipadapter-hybrid" },
    });

    // 1) 위조 확장자(.png이지만 실제 텍스트) 파일은 네트워크 요청 전에 즉시 거절
    const fakeFile = new File(["not-an-image"], "fake.png", {
      type: "image/png",
    });
    fireEvent.change(screen.getByTestId("runtime-comfyui-upload-guide-file"), {
      target: { files: [fakeFile] },
    });
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "PNG·JPEG·WebP 래스터 이미지만"
      )
    );
    expect(uploadedForms).toHaveLength(0);

    // 2) 유효한 로컬 스케치 PNG 업로드 -> comfyGuideImageName 자동 반영
    const sketchFile = new File([pngBytes], "러프 스케치 (1컷).png", {
      type: "image/png",
    });
    fireEvent.change(screen.getByTestId("runtime-comfyui-upload-guide-file"), {
      target: { files: [sketchFile] },
    });
    await waitFor(() =>
      expect(screen.getByTestId("runtime-comfyui-guide-input")).toHaveProperty(
        "value",
        "uploaded_asset_1.png"
      )
    );
    expect(uploadedForms[0]?.get("type")).toBe("input");
    expect(uploadedForms[0]?.get("overwrite")).toBe("false");

    // 3) 유효한 캐릭터 기준 시트 PNG 업로드 -> comfyFaceRefImageName 자동 반영
    const faceFile = new File([pngBytes], "jueun_front.png", {
      type: "image/png",
    });
    fireEvent.change(screen.getByTestId("runtime-comfyui-upload-face-file"), {
      target: { files: [faceFile] },
    });
    await waitFor(() =>
      expect(screen.getByTestId("runtime-comfyui-face-input")).toHaveProperty(
        "value",
        "uploaded_asset_2.png"
      )
    );

    // 4) 복합 템플릿 콘티 실렌더링 -> LoadImage 노드 "6"(선화) 및 "3"(얼굴) 파일명 일치 확인
    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("conti-cut-preview-1").getAttribute("src")
      ).toContain("data:image/png;base64,")
    );
    expect(submittedPrompts[0]?.["6"]?.inputs.image).toBe(
      "uploaded_asset_1.png"
    );
    expect(submittedPrompts[0]?.["3"]?.inputs.image).toBe(
      "uploaded_asset_2.png"
    );

    // 5) WanVideo I2V로 전환 후 방금 렌더링된 콘티를 원클릭으로 input에 업로드하여 바로 I2V 실행
    fireEvent.change(templateSelect, { target: { value: "wanvideo-i2v" } });
    fireEvent.click(screen.getByTestId("runtime-comfyui-promote-cut-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("runtime-comfyui-guide-input")).toHaveProperty(
        "value",
        "uploaded_asset_3.png"
      )
    );

    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("director-shot-video-1").getAttribute("src")
      ).toBe("blob:verified-director-video")
    );
    expect(submittedPrompts[1]?.["4"]?.inputs.image).toBe(
      "uploaded_asset_3.png"
    );
  });

  it("2D 캔버스·3D 스테이지 뷰포트에서 스테이징한 구도를 파일 저장 없이 실시간 수신해 ControlNet Lineart로 자동 전환·업로드·실렌더링한다", async () => {
    mockNativeDecoders();
    clearStagedStudioComfyLineartGuide(null);
    const pngBytes = Uint8Array.from(atob(LAYERED_TEST_PNG), (c) =>
      c.charCodeAt(0)
    );
    let lastPrompt: Record<
      string,
      { class_type: string; inputs: Record<string, unknown> }
    > = {};

    const fetchMock = vi.fn<ScenarioFetchFn>(async (url, init) => {
      if (url.endsWith("/upload/image"))
        return json({
          name: "stage3d_bridge_01.png",
          subfolder: "",
          type: "input",
        });
      if (url.endsWith("/prompt")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          prompt: Record<
            string,
            { class_type: string; inputs: Record<string, unknown> }
          >;
        };
        lastPrompt = body.prompt;
        return json({ prompt_id: "bridge-job-1" });
      }
      if (url.includes("/history/bridge-job-1"))
        return json({
          "bridge-job-1": {
            outputs: {
              "15": {
                images: [
                  { filename: "cn_out.png", subfolder: "", type: "output" },
                ],
              },
            },
          },
        });
      if (url.includes("/view?"))
        return new Response(pngBytes, {
          headers: { "Content-Type": "image/png" },
        });
      throw new Error(`예상하지 않은 요청: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<StudioScenarioNodeWorkbench onOpenDraft={() => undefined} />);
    fireEvent.change(screen.getByTestId("runtime-comfyui-url-input"), {
      target: { value: "https://comfy.example" },
    });
    expect(screen.getByTestId("runtime-comfyui-template-select")).toHaveProperty(
      "value",
      "sdxl-base"
    );

    act(() => {
      stageStudioComfyLineartGuide({
        actorId: null,
        origin: "3d-unified-stage",
        labelKo: "3D 스테이지 · 중앙역 35mm 로우앵글",
        suggestedFileName: "stage3d_camera_guide.png",
        dataUrl: `data:image/png;base64,${LAYERED_TEST_PNG}`,
      });
    });

    expect(screen.getByTestId("runtime-studio-guide-bridge-card").textContent).toContain(
      "3D 통합 스테이지 브리지 수신"
    );

    fireEvent.click(screen.getByTestId("runtime-apply-studio-guide-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("runtime-comfyui-template-select")).toHaveProperty(
        "value",
        "controlnet-lineart"
      )
    );
    expect(screen.getByTestId("runtime-comfyui-guide-input")).toHaveProperty(
      "value",
      "stage3d_bridge_01.png"
    );
    expect(screen.queryByTestId("runtime-studio-guide-bridge-card")).toBeNull();

    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("conti-cut-preview-1").getAttribute("src")
      ).toContain("data:image/png;base64,")
    );
    expect(lastPrompt["6"]?.inputs.image).toBe("stage3d_bridge_01.png");
    expect(lastPrompt["7"]?.class_type).toBe("LineArtPreprocessor");
    expect(lastPrompt["16"]?.class_type).toBe("ControlNetApplyAdvanced");
  });

  it("2D 레이어 선화 가이드와 캐릭터 정면 시트를 동시 수신하면 원클릭으로 controlnet-ipadapter-hybrid로 전환·2장 업로드·복합 고정 렌더링한다", async () => {
    mockNativeDecoders();
    clearStagedStudioComfyLineartGuide(null);
    clearStagedStudioComfyFaceSheet(null);
    const pngBytes = Uint8Array.from(atob(LAYERED_TEST_PNG), (c) =>
      c.charCodeAt(0)
    );
    let uploadCount = 0;
    let lastPrompt: Record<
      string,
      { class_type: string; inputs: Record<string, unknown> }
    > = {};

    const fetchMock = vi.fn<ScenarioFetchFn>(async (url, init) => {
      if (url.endsWith("/upload/image")) {
        uploadCount += 1;
        return json({
          name:
            uploadCount === 1
              ? "hybrid_sketch_01.png"
              : "hybrid_jueun_face_02.png",
          subfolder: "",
          type: "input",
        });
      }
      if (url.endsWith("/prompt")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          prompt: Record<
            string,
            { class_type: string; inputs: Record<string, unknown> }
          >;
        };
        lastPrompt = body.prompt;
        return json({ prompt_id: "hybrid-job-1" });
      }
      if (url.includes("/history/hybrid-job-1"))
        return json({
          "hybrid-job-1": {
            outputs: {
              "15": {
                images: [
                  {
                    filename: "hybrid_conti.png",
                    subfolder: "",
                    type: "output",
                  },
                ],
              },
            },
          },
        });
      if (url.includes("/view?"))
        return new Response(pngBytes, {
          headers: { "Content-Type": "image/png" },
        });
      throw new Error(`예상하지 않은 요청: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<StudioScenarioNodeWorkbench onOpenDraft={() => undefined} />);
    fireEvent.change(screen.getByTestId("runtime-comfyui-url-input"), {
      target: { value: "https://comfy.example" },
    });

    act(() => {
      stageStudioComfyLineartGuide({
        actorId: null,
        origin: "2d-layered-canvas",
        labelKo: "1화 원고 · 01 스케치 레이어",
        suggestedFileName: "canvas_layer_guide.png",
        dataUrl: `data:image/png;base64,${LAYERED_TEST_PNG}`,
      });
      stageStudioComfyFaceSheet({
        actorId: null,
        characterName: "주은",
        view: "front",
        modality: "color",
        dataUrl: `data:image/png;base64,${LAYERED_TEST_PNG}`,
      });
    });

    expect(screen.getByTestId("runtime-studio-guide-bridge-card")).toBeTruthy();
    expect(
      screen.getByTestId("runtime-studio-face-bridge-card").textContent
    ).toContain("주은 · 정면 채색 시트");

    fireEvent.click(screen.getByTestId("runtime-apply-hybrid-bridge-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("runtime-comfyui-template-select")
      ).toHaveProperty("value", "controlnet-ipadapter-hybrid")
    );
    expect(screen.getByTestId("runtime-comfyui-guide-input")).toHaveProperty(
      "value",
      "hybrid_sketch_01.png"
    );
    expect(screen.getByTestId("runtime-comfyui-face-input")).toHaveProperty(
      "value",
      "hybrid_jueun_face_02.png"
    );
    expect(screen.queryByTestId("runtime-studio-guide-bridge-card")).toBeNull();
    expect(screen.queryByTestId("runtime-studio-face-bridge-card")).toBeNull();

    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("conti-cut-preview-1").getAttribute("src")
      ).toContain("data:image/png;base64,")
    );
    expect(lastPrompt["3"]?.inputs.image).toBe("hybrid_jueun_face_02.png");
    expect(lastPrompt["4"]?.class_type).toBe("IPAdapterFaceID");
    expect(lastPrompt["6"]?.inputs.image).toBe("hybrid_sketch_01.png");
    expect(lastPrompt["16"]?.class_type).toBe("ControlNetApplyAdvanced");
    expect(lastPrompt["13"]?.inputs.model).toEqual(["4", 0]);
    expect(lastPrompt["13"]?.inputs.positive).toEqual(["16", 0]);
  });
});
