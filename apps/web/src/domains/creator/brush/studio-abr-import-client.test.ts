import { afterEach, describe, expect, it, vi } from "vitest";

import { importStudioAbrFile, studioAbrApproximationNote } from "../studio-abr-import-client";
import { STUDIO_ABR_WORKER_PROTOCOL_VERSION } from "./abr-import-worker-protocol";

import type { StudioAbrImportResult } from "../studio-abr-import";
import type { StudioAbrWorkerRequest } from "./abr-import-worker-protocol";

import { useI18n } from "@/shared/lib/i18n";

function abrFile(): File {
  return new File([Uint8Array.of(0, 10, 0, 1)], "pack.abr", { type: "application/octet-stream" });
}

function emptyResult(): StudioAbrImportResult {
  return {
    brushes: [],
    sourceBrushCount: 0,
    sourceSampleCount: 0,
    skippedBrushCount: 0,
    approximatedBrushCount: 0,
  };
}

describe("Studio ABR worker client", () => {
  it("transfers the owned buffer, accepts one correlated response and terminates the worker", async () => {
    const messageListeners = new Set<(event: MessageEvent<unknown>) => void>();
    let terminated = 0;
    let transferred: Transferable[] = [];
    const result = await importStudioAbrFile(abrFile(), {
      executionBackend: "worker",
      workerFactory: () => ({
        postMessage(request: StudioAbrWorkerRequest, transfer: Transferable[]) {
          transferred = transfer;
          queueMicrotask(() => {
            for (const listener of messageListeners) listener({ data: {
              version: STUDIO_ABR_WORKER_PROTOCOL_VERSION,
              requestId: request.requestId,
              ok: true,
              result: emptyResult(),
            } } as MessageEvent<unknown>);
          });
        },
        addEventListener(type, listener) {
          if (type === "message") messageListeners.add(listener as (event: MessageEvent<unknown>) => void);
        },
        removeEventListener(type, listener) {
          if (type === "message") messageListeners.delete(listener as (event: MessageEvent<unknown>) => void);
        },
        terminate() { terminated++; },
      }),
    });
    expect(result.sourceBrushCount).toBe(0);
    expect(transferred).toHaveLength(1);
    expect(terminated).toBe(1);
  });

  it("runs the direct provider only when direct was selected before reading the file", async () => {
    const directImporter = vi.fn(async (bytes: ArrayBuffer) => {
      expect(Array.from(new Uint8Array(bytes))).toEqual([0, 10, 0, 1]);
      return emptyResult();
    });
    const workerFactory = vi.fn(() => null);

    const result = await importStudioAbrFile(abrFile(), {
      executionBackend: "direct",
      workerFactory,
      directImporter,
    });

    expect(result).toEqual(emptyResult());
    expect(directImporter).toHaveBeenCalledOnce();
    expect(workerFactory).not.toHaveBeenCalled();
  });

  it("defaults to Worker and fails closed when that backend is unavailable or cannot be created", async () => {
    const directImporter = vi.fn(async () => emptyResult());

    await expect(importStudioAbrFile(abrFile(), {
      workerFactory: null,
      directImporter,
    })).rejects.toMatchObject({ code: "worker" });

    const throwingFactory = vi.fn(() => {
      throw new Error("worker constructor blocked");
    });
    await expect(importStudioAbrFile(abrFile(), {
      executionBackend: "worker",
      workerFactory: throwingFactory,
      directImporter,
    })).rejects.toMatchObject({ code: "worker" });

    expect(throwingFactory).toHaveBeenCalledOnce();
    expect(directImporter).not.toHaveBeenCalled();
  });

  it("does not rerun direct import after Worker post or runtime failure", async () => {
    const directImporter = vi.fn(async () => emptyResult());
    let postAttempts = 0;
    let postFailureTerminations = 0;
    await expect(importStudioAbrFile(abrFile(), {
      executionBackend: "worker",
      directImporter,
      workerFactory: () => ({
        postMessage() {
          postAttempts += 1;
          throw new DOMException("clone failed", "DataCloneError");
        },
        addEventListener() {},
        removeEventListener() {},
        terminate() { postFailureTerminations += 1; },
      }),
    })).rejects.toMatchObject({ code: "worker" });
    expect(postAttempts).toBe(1);
    expect(postFailureTerminations).toBe(1);

    const errorListeners = new Set<() => void>();
    let runtimePostAttempts = 0;
    let runtimeFailureTerminations = 0;
    await expect(importStudioAbrFile(abrFile(), {
      executionBackend: "worker",
      directImporter,
      workerFactory: () => ({
        postMessage() {
          runtimePostAttempts += 1;
          queueMicrotask(() => {
            for (const listener of errorListeners) listener();
          });
        },
        addEventListener(type, listener) {
          if (type === "error") errorListeners.add(listener as () => void);
        },
        removeEventListener(type, listener) {
          if (type === "error") errorListeners.delete(listener as () => void);
        },
        terminate() { runtimeFailureTerminations += 1; },
      }),
    })).rejects.toMatchObject({ code: "worker" });
    expect(runtimePostAttempts).toBe(1);
    expect(runtimeFailureTerminations).toBe(1);
    expect(directImporter).not.toHaveBeenCalled();
  });

  it("treats a missing Worker response as terminal without changing backends", async () => {
    vi.useFakeTimers();
    try {
      const directImporter = vi.fn(async () => emptyResult());
      let resolvePosted: () => void = () => undefined;
      const posted = new Promise<void>((resolve) => {
        resolvePosted = resolve;
      });
      let terminated = 0;
      const pending = importStudioAbrFile(abrFile(), {
        executionBackend: "worker",
        timeoutMs: 1_000,
        directImporter,
        workerFactory: () => ({
          postMessage() { resolvePosted(); },
          addEventListener() {},
          removeEventListener() {},
          terminate() { terminated += 1; },
        }),
      });
      const rejection = expect(pending).rejects.toMatchObject({ code: "timeout" });
      await posted;
      await vi.advanceTimersByTimeAsync(1_000);
      await rejection;
      expect(terminated).toBe(1);
      expect(directImporter).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("hard-cancels a running parser worker", async () => {
    const controller = new AbortController();
    const directImporter = vi.fn(async () => emptyResult());
    let terminated = 0;
    const promise = importStudioAbrFile(abrFile(), {
      executionBackend: "worker",
      signal: controller.signal,
      directImporter,
      workerFactory: () => ({
        postMessage() { controller.abort(); },
        addEventListener() {},
        removeEventListener() {},
        terminate() { terminated++; },
      }),
    });
    await expect(promise).rejects.toMatchObject({ code: "aborted" });
    expect(terminated).toBe(1);
    expect(directImporter).not.toHaveBeenCalled();
  });
});

describe("그대로 옮기지 못한 설정의 안내", () => {
  const { lang } = useI18n.getState();
  afterEach(() => useI18n.setState({ lang }));

  /** 가져오기가 돌려주는 이름과, 두 언어로 보이는 말. */
  const names = [
    ["initialDirection", "처음 획 방향에 맞추는 각도", "angle set by the first stroke direction"],
    ["initialRotation", "처음 펜 회전에 맞추는 각도", "angle set by the first pen rotation"],
    ["fade", "정해진 도장 수만큼 바뀌는 페이드", "fade over a set number of marks"],
    ["cursorSpacing", "커서 속도로 정하는 간격", "spacing set by cursor speed"],
    ["penTilt", "펜 기울기에 연결한 설정(기울기를 아는 펜에서만 바뀜)", "settings linked to pen tilt (they change only with a pen that reports tilt)"],
    ["penRotation", "펜 회전에 연결한 설정(회전을 아는 펜에서만 바뀜)", "settings linked to pen rotation (they change only with a pen that reports rotation)"],
    ["penWheel", "펜 휠에 연결한 설정(휠이 있는 펜에서만 바뀜)", "settings linked to the pen wheel (they change only with a pen that has one)"],
    ["strokeColorControl", "획마다 한 번 정하는 색의 제어", "color control applied once per stroke"],
    ["dualTipFlip", "촉이 두 개인 브러시의 무작위 뒤집기", "random flips of a brush with two tips"],
    ["texturePattern", "텍스처 무늬 그림", "texture pattern image"],
    ["erodibleTip", "닳는 촉의 모양", "shape of an erodible tip"],
    ["unknownControl", "알 수 없는 제어", "unknown controls"],
    ["mixerBrush", "혼합 브러시의 촉과 제어", "tip and controls of a mixer brush"],
    ["smudgeBrush", "문지르기 브러시의 각도와 제어", "angle and controls of a smudge brush"],
  ] as const;

  it.each([
    ["ko", 1, "브러시 2개는 Photoshop과 다르게 그려질 수 있어요: ", "."],
    ["en", 2, "2 of the brushes may look different than in Photoshop: ", "."],
  ] as const)("이름마다 화면의 언어로 적고, 같은 이름은 한 번만 적는다(%s)", (language, column, before, after) => {
    useI18n.setState({ lang: language });
    const note = studioAbrApproximationNote({ approximatedBrushCount: 2, brushes: [{ approximatedFeatures: names.map(([name]) => name) }, { approximatedFeatures: ["fade"] }] });
    expect(note).toBe(`${before}${names.map((name) => name[column]).join(", ")}${after}`);
  });
});
