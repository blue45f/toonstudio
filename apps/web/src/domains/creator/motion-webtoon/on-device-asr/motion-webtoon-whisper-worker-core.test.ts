import { describe, expect, it, vi } from "vitest";

import { MOTION_WEBTOON_WHISPER_TOTAL_BYTES } from "./motion-webtoon-whisper-model";
import { createMotionWebtoonWhisperWorkerCore } from "./motion-webtoon-whisper-worker-core";
import {
  MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION,
  MotionWebtoonWhisperLoadError,
  type MotionWebtoonWhisperWorkerResponse,
} from "./motion-webtoon-whisper-worker-protocol";

import type {
  LoadedMotionWebtoonWhisper,
  MotionWebtoonWhisperCallOptions,
  MotionWebtoonWhisperLoadHooks,
  MotionWebtoonWhisperPipelineLike,
} from "./motion-webtoon-whisper-runtime-assets";

const P = MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION;
const TOTAL = MOTION_WEBTOON_WHISPER_TOTAL_BYTES;
/** 창 3개(30초 창, 20초씩 이동)가 되는 길이. */
const THREE_WINDOWS = 800_001;

const OUTPUT = {
  text: " 안녕하세요. 반가워요.",
  chunks: [
    { timestamp: [0, 2.5], text: " 안녕하세요." },
    { timestamp: [2.5, 4], text: " 반가워요." },
  ],
};

/** transformers.js 모델처럼 generate가 프로토타입 메서드다. */
class FakeWhisperModel {
  calls = 0;

  async generate(...args: unknown[]): Promise<unknown> {
    this.calls += 1;
    return [args];
  }
}

interface FakePipeOptions {
  readonly model?: { generate: (...args: unknown[]) => Promise<unknown> };
  readonly windows?: number;
  readonly output?: unknown;
  readonly error?: unknown;
  readonly onCall?: () => void;
}

function fakePipe(options: FakePipeOptions = {}) {
  const model = options.model ?? new FakeWhisperModel();
  const calls: { audio: Float32Array; options: MotionWebtoonWhisperCallOptions }[] = [];
  const pipe = Object.assign(async (audio: Float32Array, callOptions: MotionWebtoonWhisperCallOptions) => {
    calls.push({ audio, options: callOptions });
    // _call_whisper처럼 창마다 this.model.generate를 차례로 부른다.
    for (let index = 0; index < (options.windows ?? 3); index += 1) await model.generate({ inputs: index });
    options.onCall?.();
    if (options.error !== undefined) throw options.error;
    return options.output ?? OUTPUT;
  }, { model }) satisfies MotionWebtoonWhisperPipelineLike;
  return { pipe, model, calls };
}

function runMessage(id: number, length = THREE_WINDOWS, language: "ko" | "en" = "ko") {
  return { type: "run", protocol: P, id, language, sampleRate: 16_000, samples: new Float32Array(length) } as const;
}

function setup(
  load: (hooks: MotionWebtoonWhisperLoadHooks) => Promise<LoadedMotionWebtoonWhisper>,
  clock: { now: number } = { now: 0 },
) {
  const posted: MotionWebtoonWhisperWorkerResponse[] = [];
  const loadPipeline = vi.fn(load);
  const core = createMotionWebtoonWhisperWorkerCore({ post: (message) => posted.push(message), loadPipeline, now: () => clock.now });
  return { core, posted, clock, loadPipeline };
}

function stages(posted: readonly MotionWebtoonWhisperWorkerResponse[]): string[] {
  return posted.map((message) => {
    if (message.type === "progress") {
      if (message.stage === "download") return `download ${Math.round((message.loaded / message.total) * 100)}%`;
      if (message.stage === "transcribe") return `transcribe ${message.done}/${message.total}`;
      return "session";
    }
    return message.type === "error" ? `error ${message.code}` : message.type;
  });
}

describe("모션 웹툰 음성 인식 워커 코어", () => {
  it("첫 실행은 내려받기 → 세션 → 창별 전사 → 결과 순서로 알린다", async () => {
    const clock = { now: 0 };
    const fake = fakePipe({
      onCall: () => {
        clock.now = 2_200;
      },
    });
    const { core, posted, loadPipeline } = setup(async (hooks) => {
      hooks.onDownload(0, TOTAL);
      // 정수 퍼센트(내림)가 바뀔 때만 알린다. 0.4%와 50.5%는 앞 값과 같아 건너뛴다.
      hooks.onDownload(Math.floor(TOTAL * 0.004), TOTAL);
      hooks.onDownload(Math.ceil(TOTAL * 0.5), TOTAL);
      hooks.onDownload(Math.floor(TOTAL * 0.505), TOTAL);
      hooks.onDownload(TOTAL, TOTAL);
      clock.now = 1_000;
      hooks.onSessionStage();
      hooks.onSessionStage();
      // 세션 단계 뒤에 끝난 JSON 바이트는 알리지 않는다.
      hooks.onDownload(TOTAL, TOTAL);
      clock.now = 1_500;
      return { pipe: fake.pipe, threads: 2 };
    }, clock);
    const message = runMessage(1);
    const originalGenerate = fake.model.generate;
    await core.handle(message);

    expect(loadPipeline).toHaveBeenCalledTimes(1);
    expect(stages(posted)).toEqual([
      "download 0%",
      "download 50%",
      "download 100%",
      "session",
      "transcribe 0/3",
      "transcribe 1/3",
      "transcribe 2/3",
      "transcribe 3/3",
      "result",
    ]);
    expect(posted[0]).toEqual({ type: "progress", protocol: P, id: 1, stage: "download", loaded: 0, total: TOTAL });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.audio).toBe(message.samples);
    expect(fake.calls[0]?.options).toEqual({
      language: "ko",
      task: "transcribe",
      return_timestamps: true,
      chunk_length_s: 30,
      stride_length_s: 5,
    });
    // 감싼 generate는 끝나면 없어지고 프로토타입 메서드가 다시 보인다.
    expect(Object.prototype.hasOwnProperty.call(fake.model, "generate")).toBe(false);
    expect(fake.model.generate).toBe(originalGenerate);
    expect((fake.model as FakeWhisperModel).calls).toBe(3);
    expect(posted.at(-1)).toEqual({
      type: "result",
      protocol: P,
      id: 1,
      text: OUTPUT.text,
      chunks: [
        { start: 0, end: 2.5, text: " 안녕하세요." },
        { start: 2.5, end: 4, text: " 반가워요." },
      ],
      timings: { downloadMs: 1_000, sessionMs: 500, transcribeMs: 700 },
      threads: 2,
    });
  });

  it("두 번째 실행은 불러온 파이프라인을 다시 쓰고 내려받기·세션 소식과 시간이 없다", async () => {
    const fake = fakePipe({ windows: 1 });
    const { core, posted, clock, loadPipeline } = setup(async (hooks) => {
      hooks.onSessionStage();
      return { pipe: fake.pipe, threads: 1 };
    });
    await core.handle(runMessage(1, 16_000));
    posted.length = 0;
    clock.now = 10_000;
    await core.handle(runMessage(2, 16_000, "en"));
    expect(loadPipeline).toHaveBeenCalledTimes(1);
    expect(stages(posted)).toEqual(["transcribe 0/1", "transcribe 1/1", "result"]);
    expect(fake.calls[1]?.options.language).toBe("en");
    const resultMessage = posted.at(-1);
    expect(resultMessage?.type === "result" ? resultMessage.timings : null).toEqual({ downloadMs: 0, sessionMs: 0, transcribeMs: 0 });
  });

  it("모델 파일 검증 알림 없이 불러와도 세션 단계를 알린다", async () => {
    const fake = fakePipe({ windows: 1 });
    const { core, posted } = setup(async () => ({ pipe: fake.pipe, threads: 1 }));
    await core.handle(runMessage(4, 16_000));
    expect(stages(posted)).toEqual(["download 0%", "session", "transcribe 0/1", "transcribe 1/1", "result"]);
  });

  it("generate가 모델 자신의 속성이면 끝난 뒤 원래 함수로 돌려놓는다", async () => {
    const own = vi.fn(async () => [[1, 2, 3]]);
    const model = { generate: own };
    const fake = fakePipe({ model, windows: 2 });
    const { core } = setup(async () => ({ pipe: fake.pipe, threads: 1 }));
    await core.handle(runMessage(1, 480_001));
    expect(model.generate).toBe(own);
    expect(own).toHaveBeenCalledTimes(2);
  });

  it.each([
    [new MotionWebtoonWhisperLoadError("modelIntegrity"), { code: "modelIntegrity" }],
    [new MotionWebtoonWhisperLoadError("modelLoad", 404), { code: "modelLoad", status: 404 }],
    [new RangeError("Array buffer allocation failed"), { code: "memory" }],
    [new Error("Unsupported device: \"wasm\""), { code: "session" }],
  ])("불러오기 실패 %#는 코드로 알리고 다음 실행에서 다시 불러온다", async (cause, expected) => {
    const fake = fakePipe({ windows: 1 });
    let attempt = 0;
    const { core, posted, loadPipeline } = setup(async () => {
      attempt += 1;
      if (attempt === 1) throw cause;
      return { pipe: fake.pipe, threads: 1 };
    });
    await core.handle(runMessage(1, 16_000));
    expect(posted.at(-1)).toEqual({ type: "error", protocol: P, id: 1, ...expected });
    expect(fake.calls).toHaveLength(0);
    await core.handle(runMessage(2, 16_000));
    expect(loadPipeline).toHaveBeenCalledTimes(2);
    expect(posted.at(-1)?.type).toBe("result");
  });

  it.each([
    [new Error("RuntimeError: memory access out of bounds"), "memory"],
    [new Error("Cannot read properties of undefined"), "inference"],
  ])("추론 예외 %#는 코드로 알리고 파이프라인을 비운다", async (error, code) => {
    let attempt = 0;
    const { core, posted, loadPipeline } = setup(async () => {
      attempt += 1;
      return { pipe: fakePipe(attempt === 1 ? { error, windows: 1 } : { windows: 1 }).pipe, threads: 1 };
    });
    await core.handle(runMessage(1, 16_000));
    expect(posted.at(-1)).toEqual({ type: "error", protocol: P, id: 1, code });
    await core.handle(runMessage(2, 16_000));
    expect(loadPipeline).toHaveBeenCalledTimes(2);
    expect(posted.at(-1)?.type).toBe("result");
  });

  it("추론 예외가 나도 감싼 generate를 걷어 낸다", async () => {
    const fake = fakePipe({ error: new Error("boom"), windows: 1 });
    const { core } = setup(async () => ({ pipe: fake.pipe, threads: 1 }));
    await core.handle(runMessage(1, 16_000));
    expect(Object.prototype.hasOwnProperty.call(fake.model, "generate")).toBe(false);
  });

  it("출력 형식이 다르면 inference로 알리고 파이프라인을 비운다", async () => {
    const { core, posted, loadPipeline } = setup(async () => ({ pipe: fakePipe({ output: { text: 1 }, windows: 1 }).pipe, threads: 1 }));
    await core.handle(runMessage(1, 16_000));
    expect(posted.at(-1)).toEqual({ type: "error", protocol: P, id: 1, code: "inference" });
    await core.handle(runMessage(2, 16_000));
    expect(loadPipeline).toHaveBeenCalledTimes(2);
  });

  it("출력에 구간이 없으면 글 전체를 구간 하나로 돌려준다", async () => {
    const { core, posted } = setup(async () => ({ pipe: fakePipe({ output: { text: " hello" }, windows: 1 }).pipe, threads: 1 }));
    await core.handle(runMessage(1, 16_000, "en"));
    const last = posted.at(-1);
    expect(last?.type === "result" ? last.chunks : null).toEqual([{ start: 0, end: null, text: " hello" }]);
  });

  it("잘못된 요청은 id가 있으면 inference로 알리고 없으면 무시한다", async () => {
    const { core, posted, loadPipeline } = setup(async () => ({ pipe: fakePipe().pipe, threads: 1 }));
    await core.handle({ ...runMessage(7), language: "ja" });
    await core.handle({ ...runMessage(8), samples: new Float32Array(0) });
    await core.handle({ type: "run", protocol: P });
    await core.handle("run");
    await core.handle({ ...runMessage(9), id: -1 });
    expect(posted).toEqual([
      { type: "error", protocol: P, id: 7, code: "inference" },
      { type: "error", protocol: P, id: 8, code: "inference" },
    ]);
    expect(loadPipeline).not.toHaveBeenCalled();
  });

  it("동시에 들어온 요청은 들어온 순서대로 하나씩 처리한다", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fake = fakePipe({ windows: 1 });
    const { core, posted, loadPipeline } = setup(async () => {
      await gate;
      return { pipe: fake.pipe, threads: 1 };
    });
    const first = core.handle(runMessage(1, 16_000));
    const second = core.handle(runMessage(2, 16_000));
    await Promise.resolve();
    expect(posted.every((message) => message.type !== "ready" && message.id === 1)).toBe(true);
    release?.();
    await Promise.all([first, second]);
    expect(loadPipeline).toHaveBeenCalledTimes(1);
    const ids = posted.map((message) => (message.type === "ready" ? -1 : message.id));
    const lastOfFirst = ids.lastIndexOf(1);
    expect(ids.indexOf(2)).toBeGreaterThan(lastOfFirst);
    expect(posted.filter((message) => message.type === "result")).toHaveLength(2);
  });
});
