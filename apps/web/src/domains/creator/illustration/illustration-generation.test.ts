import { beforeEach, describe, expect, it, vi } from "vitest";

import { prepareStudioFreeImageReference } from "../ai/studio-ai-free-image-reference";
import { generateStudioServerFreeImage, type StudioServerFreeImageReference } from "../workspace/server-ai-client";

import {
  buildIllustrationPrompt,
  illustrationReferenceByteLength,
  ILLUSTRATION_MAX_PREPARED_REFERENCE_BYTES,
  ILLUSTRATION_MAX_SOURCE_BYTES,
  runIllustrationGeneration,
  snapshotIllustrationGenerationInput,
  type IllustrationGenerationInput,
} from "./illustration-generation";
import {
  DEFAULT_ILLUSTRATION_OPTIONS,
  getIllustrationTool,
  ILLUSTRATION_STYLES,
  ILLUSTRATION_TOOL_IDS,
  ILLUSTRATION_TOOLS,
  type IllustrationToolId,
} from "./illustration-tool-catalog";

vi.mock("../ai/studio-ai-free-image-reference", () => ({ prepareStudioFreeImageReference: vi.fn() }));
vi.mock("../workspace/server-ai-client", () => ({ generateStudioServerFreeImage: vi.fn(), STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH: 2_000 }));

const SOURCE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/lfB/VsAAAAASUVORK5CYII=";
const SECONDARY = "data:image/webp;base64,UklGRg==";
const OPERATION_ID = "illustration-test-00000001";
const PREPARED: StudioServerFreeImageReference = { contentType: "image/jpeg", base64: "/9j/2Q==" };
const SUCCESS: Awaited<ReturnType<typeof generateStudioServerFreeImage>> = {
  ok: true,
  data: { dataUrl: SOURCE, width: 1280, height: 768, model: "reference-image-model", provider: "cloudflare" },
};

function request(tool: IllustrationToolId = "text-image", changes: Partial<IllustrationGenerationInput> = {}): IllustrationGenerationInput {
  return { tool, options: { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "A quiet library at sunset" }, operationId: OPERATION_ID, ...changes };
}

/** 디코딩은 준비 함수 모의에 맡기며, 여기서는 원본 바이트 예산만 검사한다. */
function imageOfBytes(bytes: number): string {
  const full = "A".repeat(Math.floor(bytes / 3) * 4);
  const tail = bytes % 3 === 1 ? "AA==" : bytes % 3 === 2 ? "AAA=" : "";
  return `data:image/png;base64,${full}${tail}`;
}

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("미완성 테스트 promise예요."); };
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.mocked(prepareStudioFreeImageReference).mockReset().mockResolvedValue(PREPARED);
  vi.mocked(generateStudioServerFreeImage).mockReset().mockResolvedValue(SUCCESS);
});

describe("작화 도구 계약", () => {
  it("지정한 15개 도구와 생성 11개·로컬 4개, 일곱 스타일을 유지한다", () => {
    expect(ILLUSTRATION_TOOLS.map(({ id }) => id)).toEqual([...ILLUSTRATION_TOOL_IDS]);
    expect(new Set(ILLUSTRATION_TOOL_IDS).size).toBe(15);
    expect(ILLUSTRATION_TOOLS.filter(({ execution }) => execution === "generation")).toHaveLength(11);
    expect(ILLUSTRATION_TOOLS.filter(({ execution }) => execution === "local").map(({ id }) => id)).toEqual([
      "shading", "remove-background", "separate-layers", "upscale",
    ]);
    expect(ILLUSTRATION_STYLES).toHaveLength(7);
    for (const tool of ILLUSTRATION_TOOLS) {
      expect(tool.label.ko).toMatch(/[가-힣]/u);
      expect(tool.label.en.length).toBeGreaterThan(0);
      if (tool.execution === "generation") expect(tool.executionNote.en).toContain("not provider-native");
    }
  });

  it.each(["rough-color", "image-edit", "lineart", "inking", "flat-color", "coloring", "camera-angle", "pose-transfer", "photo-lineart"] as const)(
    "%s는 원본 없이 생성하지 않는다", async (tool) => {
      await expect(runIllustrationGeneration(request(tool))).rejects.toMatchObject({ code: "reference-required" });
      expect(prepareStudioFreeImageReference).not.toHaveBeenCalled();
      expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
    },
  );

  it.each(["flat-color", "coloring", "pose-transfer"] as const)("%s의 두 번째 참고가 없으면 요청하지 않는다", async (tool) => {
    await expect(runIllustrationGeneration(request(tool, { sourceDataUrl: SOURCE }))).rejects.toMatchObject({ code: "reference-required" });
    expect(prepareStudioFreeImageReference).not.toHaveBeenCalled();
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
  });

  it.each(["shading", "remove-background", "separate-layers", "upscale"] as const)("로컬 %s를 생성 서버로 넘기지 않는다", async (tool) => {
    await expect(runIllustrationGeneration(request(tool, { sourceDataUrl: SOURCE }))).rejects.toMatchObject({ code: "unsupported-tool" });
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
  });

  it.each(["assistant", "image-edit", "text-image"] as const)("%s의 필수 설명이 비었으면 실행하지 않는다", async (tool) => {
    const sourceDataUrl = tool === "image-edit" ? SOURCE : undefined;
    await expect(runIllustrationGeneration(request(tool, { ...(sourceDataUrl ? { sourceDataUrl } : {}), options: DEFAULT_ILLUSTRATION_OPTIONS })))
      .rejects.toMatchObject({ code: "invalid-input" });
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
  });
});

describe("참고 이미지 역할과 용량", () => {
  it("작화 도우미는 원본 없이 설명만 사용할 수 있다", async () => {
    await expect(runIllustrationGeneration(request("assistant"))).resolves.toMatchObject({ width: 1280, height: 768 });
    expect(prepareStudioFreeImageReference).not.toHaveBeenCalled();
    expect(vi.mocked(generateStudioServerFreeImage).mock.calls[0]?.[0]).not.toHaveProperty("references");
  });

  it("도우미는 원본+추가 세 장을 504px 준비 경로로 순서대로 보내고 다섯 장은 거절한다", async () => {
    await runIllustrationGeneration(request("assistant", { sourceDataUrl: SOURCE, additionalDataUrls: [SECONDARY, SOURCE, SECONDARY] }));
    expect(prepareStudioFreeImageReference).toHaveBeenCalledTimes(4);
    expect(prepareStudioFreeImageReference).toHaveBeenNthCalledWith(1, SOURCE, 512);
    expect(prepareStudioFreeImageReference).toHaveBeenNthCalledWith(2, SECONDARY, 512);
    expect(vi.mocked(generateStudioServerFreeImage).mock.calls[0]?.[0].references).toHaveLength(4);
    expect(() => snapshotIllustrationGenerationInput(request("assistant", { sourceDataUrl: SOURCE, additionalDataUrls: [SOURCE, SOURCE, SOURCE, SOURCE] })))
      .toThrow("최대 네 장");
    expect(generateStudioServerFreeImage).toHaveBeenCalledTimes(1);
  });

  it("도우미는 원본 슬롯 없이도 추가 참고 네 장을 받고 image 0부터 번호를 붙인다", async () => {
    await runIllustrationGeneration(request("assistant", { additionalDataUrls: [SOURCE, SOURCE, SOURCE, SOURCE] }));
    const body = vi.mocked(generateStudioServerFreeImage).mock.calls[0]?.[0];
    expect(body?.references).toHaveLength(4);
    expect(body?.prompt).toContain("Image 0: additional visual reference");
    expect(body?.prompt).toContain("Image 3: additional visual reference");
    expect(body?.prompt).not.toContain("Image 4:");
  });

  it("다른 도구의 빈 추가 목록은 허용하고 숨은 참고 이미지나 잘못된 슬롯은 거절한다", async () => {
    await runIllustrationGeneration(request("lineart", { sourceDataUrl: SOURCE, additionalDataUrls: [] }));
    await expect(runIllustrationGeneration(request("lineart", { sourceDataUrl: SOURCE, additionalDataUrls: [SOURCE] })))
      .rejects.toMatchObject({ code: "invalid-input" });
    await expect(runIllustrationGeneration(request("text-image", { sourceDataUrl: SOURCE }))).rejects.toMatchObject({ code: "invalid-input" });
    await expect(runIllustrationGeneration(request("assistant", { secondaryDataUrl: SECONDARY }))).rejects.toMatchObject({ code: "invalid-input" });
    expect(generateStudioServerFreeImage).toHaveBeenCalledTimes(1);
  });

  it("포즈 원본과 두 번째 참고의 순서와 역할을 유지한다", async () => {
    const second: StudioServerFreeImageReference = { contentType: "image/jpeg", base64: "cG9zZQ==" };
    vi.mocked(prepareStudioFreeImageReference).mockResolvedValueOnce(PREPARED).mockResolvedValueOnce(second);
    await runIllustrationGeneration(request("pose-transfer", { sourceDataUrl: SOURCE, secondaryDataUrl: SECONDARY }));
    expect(prepareStudioFreeImageReference).toHaveBeenNthCalledWith(1, SOURCE, 512);
    expect(prepareStudioFreeImageReference).toHaveBeenNthCalledWith(2, SECONDARY, 512);
    const body = vi.mocked(generateStudioServerFreeImage).mock.calls[0]?.[0];
    expect(body?.references).toEqual([PREPARED, second]);
    expect(body?.prompt).toContain("Image 1: pose reference only");
    expect(body?.prompt).toContain("not image 1's identity, clothing or colors");
  });

  it.each(["https://example.test/a.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,A===", "data:image/png;base64,AAAA=AA=", "data:image/png;base64,AA$="])(
    "잘못된 참고를 디코딩이나 생성 전에 거른다: %s", async (sourceDataUrl) => {
      await expect(runIllustrationGeneration(request("lineart", { sourceDataUrl }))).rejects.toMatchObject({ code: "invalid-reference" });
      expect(prepareStudioFreeImageReference).not.toHaveBeenCalled();
      expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
    },
  );

  it("원본 한 장의 16MiB와 전체 32MiB 경계를 padding까지 계산한다", () => {
    const maximum = imageOfBytes(ILLUSTRATION_MAX_SOURCE_BYTES);
    expect(illustrationReferenceByteLength(maximum)).toBe(ILLUSTRATION_MAX_SOURCE_BYTES);
    expect(() => illustrationReferenceByteLength(imageOfBytes(ILLUSTRATION_MAX_SOURCE_BYTES + 1))).toThrow("16MiB");
    expect(snapshotIllustrationGenerationInput(request("assistant", { sourceDataUrl: maximum, additionalDataUrls: [maximum] })).additionalDataUrls).toHaveLength(1);
    expect(() => snapshotIllustrationGenerationInput(request("assistant", { sourceDataUrl: maximum, additionalDataUrls: [maximum, SOURCE] }))).toThrow("32MiB");
    expect(prepareStudioFreeImageReference).not.toHaveBeenCalled();
  });

  it("준비 실패를 참고 없는 생성으로 바꾸지 않는다", async () => {
    vi.mocked(prepareStudioFreeImageReference).mockResolvedValueOnce(null);
    await expect(runIllustrationGeneration(request("lineart", { sourceDataUrl: SOURCE }))).rejects.toMatchObject({ code: "reference-prepare-failed" });
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
  });

  it("JPEG가 아닌 준비 결과와 768KiB 초과 결과는 서버로 보내지 않는다", async () => {
    vi.mocked(prepareStudioFreeImageReference).mockResolvedValueOnce({ ...PREPARED, contentType: "image/png" });
    await expect(runIllustrationGeneration(request("lineart", { sourceDataUrl: SOURCE }))).rejects.toMatchObject({ code: "reference-prepare-failed" });
    const oversized = imageOfBytes(ILLUSTRATION_MAX_PREPARED_REFERENCE_BYTES + 1).split(",")[1] ?? "";
    vi.mocked(prepareStudioFreeImageReference).mockResolvedValueOnce({ contentType: "image/jpeg", base64: oversized });
    await expect(runIllustrationGeneration(request("lineart", { sourceDataUrl: SOURCE }))).rejects.toMatchObject({ code: "reference-too-large" });
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
  });
});

describe("옵션과 서버 요청의 손실 없는 전달", () => {
  it("시드 0은 전달하고 빈 시드는 생략한다", async () => {
    await runIllustrationGeneration(request("text-image", { options: { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "A cat", seed: 0 } }));
    expect(vi.mocked(generateStudioServerFreeImage).mock.calls[0]?.[0].seed).toBe(0);
    await runIllustrationGeneration(request());
    expect(vi.mocked(generateStudioServerFreeImage).mock.calls[1]?.[0]).not.toHaveProperty("seed");
  });

  it.each([-1, 0.5, 2_147_483_648, Number.NaN, Number.POSITIVE_INFINITY])("잘못된 시드 %s는 요청 전에 거절한다", async (seed) => {
    await expect(runIllustrationGeneration(request("text-image", { options: { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "A cat", seed } })))
      .rejects.toMatchObject({ code: "invalid-input" });
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
  });

  it("충실도·카메라 각도·0인 zoom·색 유지 선택을 실제 요청 지시문에 넣는다", async () => {
    await runIllustrationGeneration(request("camera-angle", { sourceDataUrl: SOURCE, options: {
      ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "Keep the scarf", fidelity: 0.25,
      horizontalAngle: -175, verticalAngle: 60, zoom: 0, preserveColors: false,
    } }));
    const prompt = vi.mocked(generateStudioServerFreeImage).mock.calls[0]?.[0].prompt;
    expect(prompt).toContain("Source fidelity 0.25");
    expect(prompt).toContain("Horizontal camera orbit -175 degrees");
    expect(prompt).toContain("Vertical camera angle 60 degrees");
    expect(prompt).toContain("Framing zoom 0 on 0..2");
    expect(prompt).toContain("Colors may change");
    expect(prompt).toContain("Keep the scarf");
  });

  it("포즈 강도와 선의 굵기·테이퍼·투명 후처리 요청을 잃지 않는다", () => {
    expect(buildIllustrationPrompt(request("pose-transfer", { sourceDataUrl: SOURCE, secondaryDataUrl: SECONDARY,
      options: { ...DEFAULT_ILLUSTRATION_OPTIONS, poseStrength: 0 } }))).toContain("Pose transfer strength 0 on 0..1");
    const line = buildIllustrationPrompt(request("lineart", { sourceDataUrl: SOURCE,
      options: { ...DEFAULT_ILLUSTRATION_OPTIONS, lineWidth: -1, taper: 1, transparentOutput: true, detail: 0 } }));
    expect(line).toContain("Line width -1 on -1..1");
    expect(line).toContain("Stroke taper 1 on 0..1");
    expect(line).toContain("Detail 0 on 0..1");
    expect(line).toContain("subsequent transparent-line extraction");
    expect(buildIllustrationPrompt(request("text-image", { options: { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "A cat", style: "oil-painting" } })))
      .toContain("oil-painting brushwork");
  });

  it("설명과 도구 지시를 합친 2000자는 보내고 초과 입력은 자르지 않고 거절한다", async () => {
    const base = buildIllustrationPrompt(request("text-image", { options: { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "x" } }));
    const length = 2_000 - (base.length - 1);
    const input = request("text-image", { options: { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "x".repeat(length) } });
    await runIllustrationGeneration(input);
    expect(vi.mocked(generateStudioServerFreeImage).mock.calls[0]?.[0].prompt.length).toBe(2_000);
    await expect(runIllustrationGeneration({ ...input, options: { ...input.options, prompt: "x".repeat(length + 1) } }))
      .rejects.toMatchObject({ code: "prompt-too-long" });
    await expect(runIllustrationGeneration({ ...input, options: { ...input.options, prompt: "가".repeat(2_001) } }))
      .rejects.toMatchObject({ code: "prompt-too-long" });
    expect(generateStudioServerFreeImage).toHaveBeenCalledTimes(1);
  });

  it.each([
    { fidelity: -0.01 }, { detail: 1.01 }, { lineWidth: 1.01 }, { taper: -0.01 },
    { horizontalAngle: -181 }, { verticalAngle: 91 }, { zoom: 2.01 },
    { poseStrength: Number.NaN }, { lightAzimuth: 361 }, { lightElevation: -1 }, { lightStrength: 1.01 },
  ])("공통 옵션 범위를 벗어나면 요청하지 않는다: %j", async (changes) => {
    await expect(runIllustrationGeneration(request("text-image", { options: { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "A cat", ...changes } })))
      .rejects.toMatchObject({ code: "invalid-input" });
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
  });
});

describe("취소·재시도·반환값", () => {
  it("이미 취소된 요청은 준비와 생성 모두 시작하지 않는다", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(runIllustrationGeneration(request("lineart", { sourceDataUrl: SOURCE, signal: controller.signal }))).rejects.toMatchObject({ name: "AbortError" });
    expect(prepareStudioFreeImageReference).not.toHaveBeenCalled();
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
  });

  it("참고 준비 중 취소하면 즉시 중단하고 늦게 준비된 이미지를 서버에 보내지 않는다", async () => {
    const pending = deferred<StudioServerFreeImageReference | null>();
    const controller = new AbortController();
    vi.mocked(prepareStudioFreeImageReference).mockReturnValueOnce(pending.promise);
    const promise = runIllustrationGeneration(request("lineart", { sourceDataUrl: SOURCE, signal: controller.signal }));
    await Promise.resolve();
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    pending.resolve(PREPARED);
    await Promise.resolve();
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
  });

  it("생성 중 취소 신호를 전달하고 늦은 성공 응답을 적용하지 않는다", async () => {
    const pending = deferred<Awaited<ReturnType<typeof generateStudioServerFreeImage>>>();
    const controller = new AbortController();
    vi.mocked(generateStudioServerFreeImage).mockReturnValueOnce(pending.promise);
    const promise = runIllustrationGeneration(request("text-image", { signal: controller.signal }));
    await Promise.resolve();
    expect(generateStudioServerFreeImage).toHaveBeenCalledWith(expect.any(Object), controller.signal);
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    pending.resolve(SUCCESS);
    await Promise.resolve();
    expect(generateStudioServerFreeImage).toHaveBeenCalledTimes(1);
  });

  it("저장한 재시도 입력은 이후 옵션·참고 편집과 분리되고 식별자도 유지된다", async () => {
    const options = { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "Keep the blue scarf" };
    const additionalDataUrls = [SOURCE];
    const snapshot = snapshotIllustrationGenerationInput(request("assistant", { options, additionalDataUrls }));
    options.prompt = "Changed after the click";
    additionalDataUrls.length = 0;
    vi.mocked(generateStudioServerFreeImage).mockResolvedValueOnce({ ok: false, code: "network_error", error: "연결 실패" });
    await expect(runIllustrationGeneration(snapshot)).rejects.toMatchObject({ code: "provider-error", providerCode: "network_error" });
    await runIllustrationGeneration(snapshot);
    const requests = vi.mocked(generateStudioServerFreeImage).mock.calls.map(([body]) => body);
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual(requests[1]);
    expect(requests[0]?.prompt).toContain("Keep the blue scarf");
    expect(requests[0]?.prompt).not.toContain("Changed after the click");
    expect(requests[0]?.references).toHaveLength(1);
    expect(requests[0]?.operationId).toBe(OPERATION_ID);
  });

  it("제공자 오류를 명시하고 같은 호출 안에서 자동 재시도하지 않는다", async () => {
    vi.mocked(generateStudioServerFreeImage).mockResolvedValueOnce({ ok: false, code: "free_exhausted", error: "오늘 사용할 수 있는 장수를 모두 썼어요." });
    await expect(runIllustrationGeneration(request())).rejects.toMatchObject({ code: "provider-error", providerCode: "free_exhausted", message: "오늘 사용할 수 있는 장수를 모두 썼어요." });
    expect(generateStudioServerFreeImage).toHaveBeenCalledTimes(1);
  });

  it("예상하지 못한 준비/요청 예외를 원본 데이터 없이 보고한다", async () => {
    vi.mocked(prepareStudioFreeImageReference).mockRejectedValueOnce(new Error(SOURCE));
    await expect(runIllustrationGeneration(request("lineart", { sourceDataUrl: SOURCE }))).rejects.toMatchObject({ code: "reference-prepare-failed" });
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
    vi.mocked(generateStudioServerFreeImage).mockRejectedValueOnce(new Error("internal request error"));
    await expect(runIllustrationGeneration(request())).rejects.toMatchObject({ code: "provider-error" });
  });

  it("서버가 돌려준 실제 크기와 모델을 유지하며 잘못된 크기는 거절한다", async () => {
    await expect(runIllustrationGeneration(request())).resolves.toEqual({ dataUrl: SOURCE, width: 1280, height: 768, model: "reference-image-model" });
    if (!SUCCESS.ok) throw new Error("성공 fixture가 필요해요.");
    vi.mocked(generateStudioServerFreeImage).mockResolvedValueOnce({ ok: true, data: { ...SUCCESS.data, width: 0 } });
    await expect(runIllustrationGeneration(request())).rejects.toMatchObject({ code: "invalid-response" });
  });

  it.each(ILLUSTRATION_TOOLS.filter(({ execution }) => execution === "generation").map(({ id }) => id))(
    "%s는 필요한 참고를 갖추면 하나의 실제 클라이언트 요청으로 연결된다", async (toolId) => {
      const tool = getIllustrationTool(toolId);
      await runIllustrationGeneration(request(toolId, {
        ...(tool.source === "required" ? { sourceDataUrl: SOURCE } : {}),
        ...(tool.secondary === "required" ? { secondaryDataUrl: SECONDARY } : {}),
      }));
      expect(generateStudioServerFreeImage).toHaveBeenCalledTimes(1);
    },
  );
});
