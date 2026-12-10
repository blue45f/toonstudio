import { describe, expect, it, vi } from "vitest";

import { acquireStudioBg3dCaptureEnvironmentReceipt, assertStudioBg3dCaptureEnvironmentCurrent,
  attachStudioBg3dCaptureEnvironmentReceipt, publishStudioBg3dCaptureEnvironment } from "./studio-bg3d-capture-environment-receipt";
import { StudioBg3dLtRenderWorkerError } from "./studio-bg3d-lt-render-worker-client";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT } from "../contracts/studio-bg3d-six-pass-settings";
import { renderStudioBg3dLtLayers } from "./studio-bg3d-lt-render";
import {
  buildStudioBg3dShotArtifacts,
  type StudioBg3dShotArtifactPipelineDependencies,
  type StudioBg3dShotArtifactPipelineInput,
} from "./studio-bg3d-shot-artifact-pipeline";
import { STUDIO_BG3D_SHOT_BATCH_PASSES } from "./studio-bg3d-shot-batch-pass-catalog";
import { StudioBg3dShotPngWorkerError } from "./studio-bg3d-shot-png-worker-client";

import type {
  StudioBg3dLtRasterLayer,
  StudioBg3dLtRenderResult,
} from "./studio-bg3d-lt-render";
import type { StudioBg3dShotBatchPlannedShot } from "./studio-bg3d-shot-batch-plan";

function pngBlob(size: number): Blob {
  return new Blob([new Uint8Array(size)], { type: "image/png" });
}

function psdBlob(size: number): Blob {
  return new Blob([new Uint8Array(size)], { type: "image/vnd.adobe.photoshop" });
}

function rasterLayer(
  role: StudioBg3dLtRasterLayer["role"],
  value: number,
  width = 1,
  height = 1,
): StudioBg3dLtRasterLayer {
  const data = new Uint8ClampedArray(width * height * 4);
  data.fill(value);
  return { role, width, height, data };
}

function plannedShot(width = 1, height = 1): StudioBg3dShotBatchPlannedShot {
  return {
    shotId: "shot-1",
    shotName: "첫 컷",
    shotIndex: 0,
    capture: {
      width,
      height,
      requestedHeight: height * 2,
      wasReduced: true,
      includeDepth: true,
      shadows: false,
      shadowMapSize: 0,
      background: { color: "#ffffff", alpha: 1 },
    },
    files: [],
  };
}

function renderedResult(
  layers: readonly StudioBg3dLtRasterLayer[] = [rasterLayer("color", 80)],
  width = 1,
  height = 1,
): StudioBg3dLtRenderResult {
  return { width, height, layers };
}

function dependencies(
  overrides: Partial<StudioBg3dShotArtifactPipelineDependencies> = {},
): StudioBg3dShotArtifactPipelineDependencies {
  return {
    renderLtInWorker: vi.fn(async () => renderedResult()),
    createDepthLayer: vi.fn((width, height) => rasterLayer("color", 160, width, height)),
    createNormalLayer: vi.fn((width, height) => rasterLayer("color", 170, width, height)),
    encodePngInWorker: vi.fn(async () => pngBlob(1)),
    admitPsdLayers: vi.fn(() => ({ ok: true, width: 1, height: 1 } as const)),
    buildLayeredPsdInWorker: vi.fn(async () => psdBlob(1)),
    workersAvailable: vi.fn(() => true),
    maxImageBytes: 1_000,
    maxTotalBytes: 10_000,
    ...overrides,
  };
}

function pipelineInput(
  overrides: Partial<StudioBg3dShotArtifactPipelineInput> = {},
): StudioBg3dShotArtifactPipelineInput {
  return {
    shot: plannedShot(),
    captured: {
      width: 1,
      height: 1,
      rgba: new Uint8Array([10, 20, 30, 255]),
      depth: new Float32Array([0.5]),
    },
    settings: {
      line: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
      tone: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone,
    },
    passes: STUDIO_BG3D_SHOT_BATCH_PASSES,
    includeLayeredPsd: false,
    committedArtifactBytes: 0,
    ...overrides,
  };
}

function deferred<T>() {
  let complete: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, resolve(value: T) {
    if (!complete) throw new Error("지연 입력이 아직 준비되지 않았습니다.");
    complete(value);
  } };
}

async function capturedEnvironment(output: object) {
  const scene = {}, renderer = {};
  const owner = publishStudioBg3dCaptureEnvironment(scene, renderer, {
    fingerprint: "shot-pipeline-environment", ready: Promise.resolve(true), isApplied: () => true,
  });
  const receipt = await acquireStudioBg3dCaptureEnvironmentReceipt(scene, renderer);
  attachStudioBg3dCaptureEnvironmentReceipt(output, receipt);
  return owner;
}

describe("컷 인코딩과 환경 영수증의 인계", () => {
  it("배치 6패스의 밑색·그림자·미터 깊이를 LT 처리에 넘겨 실제 여섯 레이어를 만든다", async () => {
    const source = pipelineInput({ passes: ["lt-composite"] });
    const captured = { ...source.captured, unprocessedRgba: new Uint8Array([30, 40, 50, 255]),
      flatColorRgba: new Uint8Array([150, 100, 50, 255]), shadowRgba: new Uint8Array([0, 0, 0, 128]),
      linearDepth: new Float32Array([0.5]), linearDepthNearMeters: 0.1, linearDepthFarMeters: 50 };
    const configured = { ...source.settings, sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT };
    const deps = dependencies({ renderLtInWorker: vi.fn(async (input, settings) => renderStudioBg3dLtLayers(input, settings)) });
    await buildStudioBg3dShotArtifacts({ ...source, captured, settings: configured }, deps);
    const passed = vi.mocked(deps.renderLtInWorker).mock.calls[0]?.[0];
    expect(passed).toEqual({ width: 1, height: 1, rgba: captured.unprocessedRgba, depth: captured.depth,
      flatColorRgba: captured.flatColorRgba, shadowRgba: captured.shadowRgba,
      linearDepth: captured.linearDepth, linearDepthNearMeters: 0.1, linearDepthFarMeters: 50 });
    const encoded = vi.mocked(deps.encodePngInWorker).mock.calls[0]?.[0];
    expect(encoded?.map(layer => layer.role)).toEqual(["color", "tone", "shadow", "depth", "texture-line", "main-line"]);
    expect(encoded?.[0]?.data).toEqual(new Uint8ClampedArray(captured.flatColorRgba));
    expect(encoded?.[2]?.data).toEqual(new Uint8ClampedArray(captured.shadowRgba));
    expect(captured.rgba).toEqual(source.captured.rgba);
  });
  it("효과 전 RGBA를 LT로 전달하고 beauty 파일에는 효과 후 RGBA를 유지한다", async () => {
    const beauty = new Uint8Array([210, 190, 170, 128]), raw = new Uint8Array([80, 60, 40, 128]);
    const source = pipelineInput({ passes: ["beauty"], captured: { width: 1, height: 1, rgba: beauty, unprocessedRgba: raw, depth: new Float32Array([0.5]) } });
    const deps = dependencies(); await buildStudioBg3dShotArtifacts(source, deps);
    expect(deps.renderLtInWorker).toHaveBeenCalledWith(expect.objectContaining({ rgba: raw }), source.settings, { signal: undefined });
    const layer = vi.mocked(deps.encodePngInWorker).mock.calls[0]?.[0][0]; expect(layer?.data).toEqual(new Uint8ClampedArray(beauty));
    expect(source.captured.rgba).toEqual(beauty); expect(source.captured.unprocessedRgba).toEqual(raw);
  });
  it.each(["png", "psd"] as const)("%s 인코딩 대기 중 환경이 해제되면 artifact를 반환하지 않는다", async (stage) => {
    const source = pipelineInput({ passes: ["beauty"], includeLayeredPsd: true });
    const owner = await capturedEnvironment(source.captured);
    const encoded = deferred<Blob>();
    const deps = dependencies(stage === "png"
      ? { encodePngInWorker: vi.fn(() => encoded.promise) }
      : { buildLayeredPsdInWorker: vi.fn(() => encoded.promise) });
    const pending = buildStudioBg3dShotArtifacts(source, deps);
    const rejected = expect(pending).rejects.toMatchObject({ code: "disposed" });
    try {
      await vi.waitFor(() => expect(stage === "png" ? deps.encodePngInWorker : deps.buildLayeredPsdInWorker).toHaveBeenCalledOnce());
      owner.dispose();
      encoded.resolve(stage === "png" ? pngBlob(1) : psdBlob(1));
      await rejected;
      if (stage === "png") expect(deps.buildLayeredPsdInWorker).not.toHaveBeenCalled();
      expect(source.captured.rgba).toEqual(new Uint8Array([10, 20, 30, 255]));
    } finally { owner.dispose(); }
  });

  it("완성 artifact에 원본 raster 영수증을 승계하고 이후 검사도 같은 세대를 확인한다", async () => {
    const source = pipelineInput({ passes: ["beauty"] });
    const owner = await capturedEnvironment(source.captured);
    try {
      const output = await buildStudioBg3dShotArtifacts(source, dependencies());
      expect(() => assertStudioBg3dCaptureEnvironmentCurrent(output, "shot-pipeline-environment")).not.toThrow();
      owner.dispose();
      expect(() => assertStudioBg3dCaptureEnvironmentCurrent(output)).toThrow(expect.objectContaining({ code: "disposed" }));
      expect(output.images).toHaveLength(1);
      expect(output.artifactBytes).toBe(1);
    } finally { owner.dispose(); }
  });
});

describe("Studio BG3D shot artifact pipeline", () => {
  it("이미 취소된 출력은 LT와 PNG Worker를 시작하지 않는다", async () => {
    const controller = new AbortController();
    controller.abort();
    const deps = dependencies();

    await expect(buildStudioBg3dShotArtifacts(
      pipelineInput({ signal: controller.signal }),
      deps,
    )).rejects.toMatchObject({ name: "AbortError" });
    expect(deps.renderLtInWorker).not.toHaveBeenCalled();
    expect(deps.encodePngInWorker).not.toHaveBeenCalled();
  });

  it.each(["lt", "png", "psd"] as const)(
    "%s 완료 직후 취소되면 다음 패스를 실행하거나 완료 artifact를 반환하지 않는다",
    async (stage) => {
      const controller = new AbortController();
      const deps = dependencies({
        renderLtInWorker: vi.fn(async () => {
          if (stage === "lt") controller.abort();
          return renderedResult();
        }),
        encodePngInWorker: vi.fn(async () => {
          if (stage === "png") controller.abort();
          return pngBlob(1);
        }),
        buildLayeredPsdInWorker: vi.fn(async () => {
          controller.abort();
          return psdBlob(1);
        }),
      });

      await expect(buildStudioBg3dShotArtifacts(pipelineInput({
        signal: controller.signal,
        passes: ["beauty", "color"],
        includeLayeredPsd: true,
      }), deps)).rejects.toMatchObject({ name: "AbortError" });
      if (stage === "lt") expect(deps.encodePngInWorker).not.toHaveBeenCalled();
      if (stage === "png") expect(deps.encodePngInWorker).toHaveBeenCalledOnce();
      if (stage !== "psd") expect(deps.buildLayeredPsdInWorker).not.toHaveBeenCalled();
    },
  );

  it("PSD 실패와 취소가 겹치면 PNG 성공 fallback으로 처리하지 않는다", async () => {
    const controller = new AbortController();
    const deps = dependencies({
      buildLayeredPsdInWorker: vi.fn(async () => {
        controller.abort();
        throw new Error("worker failed");
      }),
    });

    await expect(buildStudioBg3dShotArtifacts(pipelineInput({
      signal: controller.signal,
      passes: ["beauty"],
      includeLayeredPsd: true,
    }), deps)).rejects.toMatchObject({ name: "AbortError" });
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5, 10_001])(
    "누적 artifact 예산 %s가 잘못되면 Worker 실행 전에 거부한다",
    async (committedArtifactBytes) => {
      const deps = dependencies();
      await expect(buildStudioBg3dShotArtifacts(
        pipelineInput({ committedArtifactBytes }),
        deps,
      )).rejects.toBeInstanceOf(RangeError);
      expect(deps.renderLtInWorker).not.toHaveBeenCalled();
    },
  );

  it("stages PNG passes in frozen plan order without mutating captured beauty pixels", async () => {
    const renderedLayers = [
      rasterLayer("color", 60),
      rasterLayer("texture-line", 120),
      rasterLayer("main-line", 180),
    ] as const;
    const encodedLayers: Array<readonly StudioBg3dLtRasterLayer[]> = [];
    const deps = dependencies({
      renderLtInWorker: vi.fn(async () => renderedResult(renderedLayers)),
      encodePngInWorker: vi.fn(async (layers) => {
        encodedLayers.push(layers);
        return pngBlob(1);
      }),
    });
    const capturedRgba = new Uint8Array([10, 20, 30, 255]);

    const result = await buildStudioBg3dShotArtifacts(
      pipelineInput({
        captured: {
          width: 1,
          height: 1,
          rgba: capturedRgba,
          depth: new Float32Array([0.5]),
          normalRgba: new Uint8Array([128, 128, 255, 255]),
        },
      }),
      deps,
    );

    expect(result.images.map((image) => image.pass)).toEqual([
      "beauty",
      "lt-composite",
      "color",
      "texture-line",
      "main-line",
      "depth",
      "normal",
    ]);
    expect(result.skippedArtifacts).toEqual([{
      shotId: "shot-1",
      shotName: "첫 컷",
      pass: "tone",
      reason: "disabled",
    }]);
    expect(result.artifactBytes).toBe(7);
    expect(result.images.every((image) => image.requestedHeight === 2)).toBe(true);
    expect(result.images.every((image) => image.wasReduced === true)).toBe(true);
    expect(encodedLayers[0]?.[0]?.data).toEqual(new Uint8ClampedArray(capturedRgba));
    expect(encodedLayers[0]?.[0]?.data).not.toBe(capturedRgba);
    expect(capturedRgba).toEqual(new Uint8Array([10, 20, 30, 255]));
  });

  it("stages the promoted normal pass from captured packed normals without copying by reference", async () => {
    const encodedLayers: Array<readonly StudioBg3dLtRasterLayer[]> = [];
    const deps = dependencies({
      encodePngInWorker: vi.fn(async (layers) => {
        encodedLayers.push(layers);
        return pngBlob(1);
      }),
    });
    const normalRgba = new Uint8Array([128, 64, 255, 255]);

    const result = await buildStudioBg3dShotArtifacts(
      pipelineInput({
        captured: {
          width: 1,
          height: 1,
          rgba: new Uint8Array([10, 20, 30, 255]),
          depth: new Float32Array([0.5]),
          normalRgba,
        },
        passes: ["normal"],
      }),
      deps,
    );

    expect(result.images.map((image) => image.pass)).toEqual(["normal"]);
    expect(result.skippedArtifacts).toEqual([]);
    expect(deps.createNormalLayer).toHaveBeenCalledWith(1, 1, normalRgba);
    expect(normalRgba).toEqual(new Uint8Array([128, 64, 255, 255]));
  });

  it("distinguishes disabled outputs from configured outputs that are unavailable", async () => {
    const deps = dependencies({
      renderLtInWorker: vi.fn(async () => renderedResult([])),
    });
    const passes = [
      "lt-composite",
      "color",
      "tone",
      "texture-line",
      "main-line",
      "depth",
      "normal",
    ] as const;

    const configured = await buildStudioBg3dShotArtifacts(
      pipelineInput({
        captured: { width: 1, height: 1, rgba: new Uint8Array(4) },
        passes,
      }),
      deps,
    );
    expect(configured.skippedArtifacts.map(({ pass, reason }) => [pass, reason])).toEqual([
      ["lt-composite", "unavailable"],
      ["color", "unavailable"],
      ["tone", "disabled"],
      ["texture-line", "unavailable"],
      ["main-line", "unavailable"],
      ["depth", "unavailable"],
      ["normal", "unavailable"],
    ]);

    const disabled = await buildStudioBg3dShotArtifacts(
      pipelineInput({
        captured: { width: 1, height: 1, rgba: new Uint8Array(4) },
        settings: {
          line: {
            ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
            enabled: false,
          },
          tone: {
            ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone,
            mode: "none",
          },
        },
        passes,
      }),
      deps,
    );
    expect(disabled.skippedArtifacts.map(({ pass, reason }) => [pass, reason])).toEqual([
      ["lt-composite", "disabled"],
      ["color", "disabled"],
      ["tone", "disabled"],
      ["texture-line", "disabled"],
      ["main-line", "disabled"],
      ["depth", "unavailable"],
      ["normal", "unavailable"],
    ]);
  });

  it("keeps an unavailable LT Worker terminal without rerunning on the main thread", async () => {
    const workerUnavailable = new StudioBg3dLtRenderWorkerError("worker-unavailable");
    const deps = dependencies({
      renderLtInWorker: vi.fn(async () => { throw workerUnavailable; }),
    });

    await expect(buildStudioBg3dShotArtifacts(
      pipelineInput({ passes: ["beauty"] }),
      deps,
    )).rejects.toBe(workerUnavailable);
    expect(deps.encodePngInWorker).not.toHaveBeenCalled();
  });

  it("중간 PNG 실패 뒤 같은 원본과 고정 컷으로 재시도하면 완성된 패스만 반환한다", async () => {
    const source = pipelineInput({ passes: ["beauty", "color"], includeLayeredPsd: true });
    const originalPixels = source.captured.rgba.slice();
    const encode = vi.fn(async () => pngBlob(4))
      .mockResolvedValueOnce(pngBlob(4))
      .mockRejectedValueOnce(new Error("PNG 인코딩 실패"));
    const deps = dependencies({ encodePngInWorker: encode });

    await expect(buildStudioBg3dShotArtifacts(source, deps)).rejects.toThrow("PNG 인코딩 실패");
    expect(deps.buildLayeredPsdInWorker).not.toHaveBeenCalled();
    expect(source.captured.rgba).toEqual(originalPixels);
    expect(source.committedArtifactBytes).toBe(0);

    const recovered = await buildStudioBg3dShotArtifacts(source, deps);
    expect(recovered.images.map(({ pass }) => pass)).toEqual(["beauty", "color"]);
    expect(recovered.layeredPsds).toHaveLength(1);
    expect(recovered.artifactBytes).toBe(9);
    expect(source.captured.rgba).toEqual(originalPixels);
  });

  it("keeps Worker and OffscreenCanvas PNG unavailability terminal", async () => {
    for (const code of ["worker-unavailable", "offscreen-unavailable"] as const) {
      const unavailable = new StudioBg3dShotPngWorkerError(code);
      const deps = dependencies({
        encodePngInWorker: vi.fn(async () => { throw unavailable; }),
      });

      await expect(buildStudioBg3dShotArtifacts(
        pipelineInput({ passes: ["beauty"] }),
        deps,
      )).rejects.toBe(unavailable);
    }
  });

  it("keeps PNG protocol, runtime, timeout, and cancellation failures terminal", async () => {
    for (const code of [
      "invalid-request",
      "protocol",
      "encode-failed",
      "timeout",
      "worker-failed",
      "aborted",
    ] as const) {
      const failure = new StudioBg3dShotPngWorkerError(code);
      const deps = dependencies({
        encodePngInWorker: vi.fn(async () => { throw failure; }),
      });

      await expect(buildStudioBg3dShotArtifacts(
        pipelineInput({ passes: ["beauty"] }),
        deps,
      )).rejects.toBe(failure);
    }
  });

  it("rejects PNG budget overflow before a shot can be committed", async () => {
    const perImageDeps = dependencies({
      encodePngInWorker: vi.fn(async () => pngBlob(4)),
      maxImageBytes: 3,
    });
    await expect(buildStudioBg3dShotArtifacts(
      pipelineInput({ passes: ["beauty"] }),
      perImageDeps,
    )).rejects.toBeInstanceOf(RangeError);

    const aggregateDeps = dependencies({
      encodePngInWorker: vi.fn(async () => pngBlob(2)),
      maxTotalBytes: 5,
    });
    await expect(buildStudioBg3dShotArtifacts(
      pipelineInput({
        passes: ["beauty"],
        committedArtifactBytes: 4,
      }),
      aggregateDeps,
    )).rejects.toBeInstanceOf(RangeError);
  });

  it("reserves required PNG bytes before degrading an optional PSD on budget", async () => {
    const deps = dependencies({
      encodePngInWorker: vi.fn(async () => pngBlob(4)),
      buildLayeredPsdInWorker: vi.fn(async () => psdBlob(2)),
      maxTotalBytes: 5,
    });

    const result = await buildStudioBg3dShotArtifacts(
      pipelineInput({ passes: ["beauty"], includeLayeredPsd: true }),
      deps,
    );

    expect(result.images).toHaveLength(1);
    expect(result.layeredPsds).toEqual([]);
    expect(result.psdFallbacks).toEqual([{
      shotId: "shot-1",
      shotName: "첫 컷",
      reason: "budget",
    }]);
    expect(result.artifactBytes).toBe(4);
  });

  it("propagates PSD aborts while converting other worker failures to a fallback", async () => {
    const abort = Object.assign(new Error("cancelled"), { name: "AbortError" });
    const abortDeps = dependencies({
      buildLayeredPsdInWorker: vi.fn(async () => { throw abort; }),
    });
    await expect(buildStudioBg3dShotArtifacts(
      pipelineInput({ passes: ["beauty"], includeLayeredPsd: true }),
      abortDeps,
    )).rejects.toBe(abort);

    const failureDeps = dependencies({
      buildLayeredPsdInWorker: vi.fn(async () => { throw new Error("worker failed"); }),
    });
    const failed = await buildStudioBg3dShotArtifacts(
      pipelineInput({ passes: ["beauty"], includeLayeredPsd: true }),
      failureDeps,
    );
    expect(failed.psdFallbacks).toEqual([{
      shotId: "shot-1",
      shotName: "첫 컷",
      reason: "worker-failed",
    }]);

    const unavailableDeps = dependencies({ workersAvailable: vi.fn(() => false) });
    const unavailable = await buildStudioBg3dShotArtifacts(
      pipelineInput({ passes: ["beauty"], includeLayeredPsd: true }),
      unavailableDeps,
    );
    expect(unavailable.psdFallbacks[0]?.reason).toBe("unavailable");
    expect(unavailableDeps.buildLayeredPsdInWorker).not.toHaveBeenCalled();
  });
});
