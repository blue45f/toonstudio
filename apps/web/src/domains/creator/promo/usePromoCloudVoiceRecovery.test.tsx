// @vitest-environment jsdom
import { TextEncoder } from "node:util";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { creatorIntelligenceClient, type VoiceSynthesizeResponse } from "../creator-intelligence/studio-creator-intelligence-client";
import { buildPromoCloudVoiceRequest } from "./promo-cloud-voice-request";
import { createPromoCloudVoiceRecoverySession } from "./promo-cloud-voice-recovery-session";
import { importPromoAudio } from "./promo-import";
import { emptyPromoProject, type PromoProject } from "./promo-model";
import { usePromoCloudVoiceRecovery } from "./usePromoCloudVoiceRecovery";

vi.mock("./promo-import", () => ({ importPromoAudio: vi.fn() }));

function audioBuffer(duration: number): AudioBuffer {
  const samples = new Float32Array(Math.round(duration * 24_000));
  return {
    duration, sampleRate: 24_000, length: samples.length, numberOfChannels: 1,
    getChannelData: () => samples,
    copyFromChannel: (target) => { target.set(samples.subarray(0, target.length)); },
    copyToChannel: (source) => { samples.set(source.subarray(0, samples.length)); },
  };
}
const decode = vi.fn<() => Promise<AudioBuffer>>();
class Decoder {
  decodeAudioData = decode;
  close = async () => undefined;
}
class Mixer {
  destination = {};
  createBufferSource() { return { buffer: null, connect: vi.fn(), start: vi.fn() }; }
  createGain() { return { connect: vi.fn(), gain: { setValueAtTime: vi.fn() } }; }
  async startRendering() { return audioBuffer(15); }
}

function response(): VoiceSynthesizeResponse {
  return { status: "ready", provider: "gemini", model: "actual-model", voice: "ActualVoice", audioBase64: "AQIDBA==", mimeType: "audio/wav" };
}
function projectWithVoice(durationSec = 2): PromoProject {
  return {
    ...emptyPromoProject(), title: "현재 프로젝트", cta: "",
    voiceover: { src: "data:audio/wav;base64,b2xk", durationSec: 15, volume: 0.8, startSec: 0 },
    voiceStudio: {
      version: 1, captionMode: "voice", pronunciations: [],
      speakers: [{ id: "speaker", name: "화자", gender: "neutral", voiceKey: "", presetId: "natural", rate: 1, pitch: 1, volume: 0.9 }],
      clips: [{ id: "line", speakerId: "speaker", text: "Hi.", startSec: 0, durationSec }],
    },
  };
}
function deferred<T>() {
  let complete: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, resolve(value: T) { if (!complete) throw new Error("응답이 준비되지 않았어요."); complete(value); } };
}
const testSessions = new Set<ReturnType<typeof createPromoCloudVoiceRecoverySession>>();
const testControllers = new Set<AbortController>();
function setup(initial = projectWithVoice(), session = createPromoCloudVoiceRecoverySession()) {
  testSessions.add(session);
  let project = initial;
  const onApply = vi.fn((voiceover: NonNullable<PromoProject["voiceover"]>) => { project = { ...project, voiceover }; });
  const options = {
    session, getProject: () => project, onApply,
    start: vi.fn(() => {
      const controller = new AbortController();
      testControllers.add(controller);
      return controller;
    }), finish: vi.fn(), onError: vi.fn(), onMessage: vi.fn(), onProgress: vi.fn(),
  };
  const view = renderHook(() => usePromoCloudVoiceRecovery(options));
  return {
    ...view, session, options, getProject: () => project,
    replace(next: PromoProject) { project = next; view.rerender(); },
    async run(cacheOnly = false) {
      await act(async () => { await view.result.current.run(buildPromoCloudVoiceRequest(project, "gemini"), cacheOnly); });
    },
  };
}

beforeEach(() => {
  decode.mockReset().mockResolvedValue(audioBuffer(1.5));
  vi.mocked(importPromoAudio).mockReset().mockResolvedValue({ src: "data:audio/wav;base64,bmV3", durationSec: 15 });
  vi.spyOn(creatorIntelligenceClient, "voiceSynthesize").mockResolvedValue(response());
  vi.stubGlobal("AudioContext", Decoder);
  vi.stubGlobal("OfflineAudioContext", Mixer);
  vi.stubGlobal("TextEncoder", TextEncoder);
  vi.stubGlobal("crypto", {});
});
afterEach(() => {
  cleanup();
  for (const controller of testControllers) {
    controller.abort();
    for (const session of testSessions) session.finish(controller);
  }
  for (const session of testSessions) session.clear();
  testControllers.clear();
  testSessions.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("클라우드 원본 회복 흐름", () => {
  it("다른 화면으로 이동해도 원본이 남으면 탭 종료를 안내하고 목록을 비우면 해제한다", async () => {
    const view = setup();
    const unload = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(unload()).toBe(true);
    await view.run();
    expect(view.result.current.originals).toHaveLength(1);
    expect(unload()).toBe(false);
    view.unmount();
    expect(unload()).toBe(false);
    expect(view.session.clear()).toBe(true);
    expect(unload()).toBe(true);
  });

  it("실제 길이 초과 시 기존 내레이션을 유지하고 시간 변경 후 추가 생성 없이 적용한다", async () => {
    decode.mockResolvedValue(audioBuffer(2.02));
    const view = setup();
    const oldVoice = view.getProject().voiceover;
    await view.run();
    expect(view.getProject().voiceover).toBe(oldVoice);
    expect(importPromoAudio).not.toHaveBeenCalled();
    expect(view.result.current.originals[0]?.durationSec).toBe(2.02);
    const studio = view.getProject().voiceStudio;
    if (!studio) throw new Error("대사 설정이 필요해요.");
    view.replace({ ...view.getProject(), voiceStudio: { ...studio, clips: studio.clips.map((clip) => ({ ...clip, startSec: 3, durationSec: 3 })) } });
    await view.run(true);
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    expect(view.options.onApply).toHaveBeenCalledTimes(1);
    expect(view.getProject().voiceStudio?.clips[0]?.startSec).toBe(3);
    expect(view.getProject().voiceover?.generation?.clips[0]).toMatchObject({ provider: "gemini", model: "actual-model", startSec: 3, durationSec: 2.02 });
  });

  it("혼합 파일 import 실패에도 원본을 보관하고 cacheOnly 재시도는 과금 요청을 추가하지 않는다", async () => {
    vi.mocked(importPromoAudio).mockRejectedValueOnce(new Error("import failed"));
    const view = setup();
    const oldVoice = view.getProject().voiceover;
    await view.run();
    expect(view.getProject().voiceover).toBe(oldVoice);
    expect(view.result.current.originals).toHaveLength(1);
    expect(view.options.onError).toHaveBeenCalledTimes(1);
    await view.run(true);
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    expect(importPromoAudio).toHaveBeenCalledTimes(2);
    expect(view.options.onApply).toHaveBeenCalledTimes(1);
  });

  it("취소 직전에 도착한 유료 응답도 보관하며 이전 내레이션을 교체하지 않는다", async () => {
    const pending = deferred<VoiceSynthesizeResponse>();
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockReturnValueOnce(pending.promise);
    const view = setup();
    let task: Promise<void> | undefined;
    act(() => { task = view.result.current.run(buildPromoCloudVoiceRequest(view.getProject(), "gemini")); });
    const controller = view.options.start.mock.results[0]?.value;
    if (!controller) throw new Error("실행 중인 작업이 필요해요.");
    controller.abort();
    await act(async () => { pending.resolve(response()); await task; });
    expect(view.result.current.originals[0]?.audioBase64).toBe("AQIDBA==");
    expect(view.options.onApply).not.toHaveBeenCalled();
    expect(importPromoAudio).not.toHaveBeenCalled();
    expect(view.getProject().voiceover?.src).toBe("data:audio/wav;base64,b2xk");
  });

  it("재마운트 때 원본은 남고 종료된 화면의 비동기 결과는 적용하지 않는다", async () => {
    const pending = deferred<VoiceSynthesizeResponse>();
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockReturnValueOnce(pending.promise);
    const view = setup();
    let task: Promise<void> | undefined;
    act(() => { task = view.result.current.run(buildPromoCloudVoiceRequest(view.getProject(), "gemini")); });
    view.unmount();
    await act(async () => { pending.resolve(response()); await task; });
    expect(view.options.onApply).not.toHaveBeenCalled();
    const remounted = setup(projectWithVoice(), view.session);
    expect(remounted.result.current.originals).toHaveLength(1);
    await remounted.run(true);
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    expect(remounted.options.onApply).toHaveBeenCalledTimes(1);
  });

  it("뒤 대사 실패 후 다시 생성해도 먼저 받은 대사는 재호출하지 않는다", async () => {
    const project = projectWithVoice();
    if (!project.voiceStudio) throw new Error("대사 설정이 필요해요.");
    const twoLines = { ...project, voiceStudio: { ...project.voiceStudio, clips: [...project.voiceStudio.clips, { id: "line-2", speakerId: "speaker", text: "Bye.", startSec: 3, durationSec: 2 }] } };
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockResolvedValueOnce(response()).mockRejectedValueOnce(new Error("provider failed"));
    const view = setup(twoLines);
    await view.run();
    expect(view.result.current.originals).toHaveLength(1);
    expect(view.options.onApply).not.toHaveBeenCalled();
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(2);
    await view.run();
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(3);
    expect(view.result.current.originals).toHaveLength(2);
    expect(view.options.onApply).toHaveBeenCalledTimes(1);
  });

  it("import 중 프로젝트가 교체되면 새 프로젝트와 기존 내레이션을 덮어쓰지 않는다", async () => {
    const importing = deferred<{ src: string; durationSec: number }>();
    vi.mocked(importPromoAudio).mockReturnValueOnce(importing.promise);
    const view = setup();
    let task: Promise<void> | undefined;
    await act(async () => { task = view.result.current.run(buildPromoCloudVoiceRequest(view.getProject(), "gemini")); });
    expect(importPromoAudio).toHaveBeenCalledTimes(1);
    view.replace({ ...projectWithVoice(), title: "교체한 프로젝트" });
    await act(async () => { importing.resolve({ src: "data:audio/wav;base64,bmV3", durationSec: 15 }); await task; });
    expect(view.getProject().title).toBe("교체한 프로젝트");
    expect(view.getProject().voiceover?.src).toBe("data:audio/wav;base64,b2xk");
    expect(view.options.onApply).not.toHaveBeenCalled();
    expect(view.result.current.originals).toHaveLength(1);
  });

  it("연속 클릭은 진행 중인 유료 요청을 중복 실행하지 않는다", async () => {
    const pending = deferred<VoiceSynthesizeResponse>();
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockReturnValueOnce(pending.promise);
    const view = setup();
    const request = buildPromoCloudVoiceRequest(view.getProject(), "gemini");
    let first: Promise<void> | undefined;
    let second: Promise<void> | undefined;
    act(() => { first = view.result.current.run(request); second = view.result.current.run(request); });
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    expect(view.options.start).toHaveBeenCalledTimes(1);
    await act(async () => { pending.resolve(response()); await Promise.all([first, second]); });
    expect(view.options.onApply).toHaveBeenCalledTimes(1);
  });
});
