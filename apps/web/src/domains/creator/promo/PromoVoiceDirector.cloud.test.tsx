// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  creatorIntelligenceClient,
  type CreatorIntelligenceStatus,
} from "../creator-intelligence/studio-creator-intelligence-client";
import { emptyPromoProject, type PromoProject } from "./promo-model";
import { PromoVoiceDirector } from "./PromoVoiceDirector";
import { promoCloudVoiceInputIdentity } from "./promo-cloud-voice-cache";
import { buildPromoCloudVoiceRequest } from "./promo-cloud-voice-request";

type PaidExecution = NonNullable<CreatorIntelligenceStatus["paidExecution"]>;

const READY_EXECUTION: PaidExecution = {
  enabled: true,
  distributed: true,
  requiresAuthentication: true,
  requiresIdempotencyKey: true,
  failClosedInProduction: true,
  reason: "ready",
};
const READY_PROVIDER = { status: "ready", reason: "configured" } as const;
const MISSING_PROVIDER = { status: "not_configured", reason: "not-configured" } as const;
const mediaDevicesDescriptor = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");

function statusWith(options: {
  execution?: PaidExecution | null;
  voice?: CreatorIntelligenceStatus["voice"];
} = {}): CreatorIntelligenceStatus {
  const execution = options.execution === undefined ? READY_EXECUTION : options.execution;
  return {
    schema: "toonstudio.creator-intelligence.status.v1",
    references: { openverse: MISSING_PROVIDER, pexels: MISSING_PROVIDER, pixabay: MISSING_PROVIDER },
    translation: { deepl: MISSING_PROVIDER, libretranslate: MISSING_PROVIDER },
    voice: options.voice ?? { gemini: READY_PROVIDER, deepgram: READY_PROVIDER },
    scene: MISSING_PROVIDER,
    anilist: MISSING_PROVIDER,
    freesound: MISSING_PROVIDER,
    soundEffects: MISSING_PROVIDER,
    meshy: MISSING_PROVIDER,
    safeSearch: MISSING_PROVIDER,
    ...(execution ? { paidExecution: execution } : {}),
  };
}

function voiceProject(text = "Hello there.", durationSec = 12, overlap = false): PromoProject {
  return {
    ...emptyPromoProject(),
    cta: "",
    voiceStudio: {
      version: 1,
      captionMode: "scene",
      speakers: [{
        id: "narrator", name: "내레이터", gender: "neutral", voiceKey: "",
        presetId: "natural", rate: 1, pitch: 1, volume: 0.9,
      }],
      clips: [
        { id: "line-1", speakerId: "narrator", text, startSec: 0, durationSec },
        ...(overlap ? [{ id: "line-2", speakerId: "narrator", text, startSec: 0, durationSec }] : []),
      ],
      pronunciations: [],
    },
  };
}

function renderDirector(project = voiceProject(), disabled = false) {
  const onChange = vi.fn();
  const onGenerate = vi.fn();
  const onGenerateCloud = vi.fn();
  render(<PromoVoiceDirector project={project} disabled={disabled} onChange={onChange} onGenerate={onGenerate} onGenerateCloud={onGenerateCloud} />);
  return { onChange, onGenerate, onGenerateCloud };
}

function cloudButtons() {
  return {
    gemini: screen.getByRole<HTMLButtonElement>("button", { name: "Gemini 한국어 AI 음성 만들기" }),
    deepgram: screen.getByRole<HTMLButtonElement>("button", { name: "Deepgram 영문 Aura 음성 만들기" }),
  };
}

beforeEach(() => {
  // 브라우저 음성 기능은 지원되지만 실제 녹음·음성 서비스 요청은 실행하지 않는다.
  vi.stubGlobal("speechSynthesis", {
    getVoices: () => [],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    cancel: vi.fn(),
  });
  vi.stubGlobal("SpeechSynthesisUtterance", class {});
  vi.stubGlobal("MediaRecorder", class {});
  vi.stubGlobal("MediaStream", class {});
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getDisplayMedia: vi.fn() },
  });
});

it("보관 원본 적용은 유료 실행과 로컬 음성 길이 추정에 막히지 않는다", async () => {
  vi.spyOn(creatorIntelligenceClient, "status").mockResolvedValue(statusWith({ execution: { ...READY_EXECUTION, enabled: false, reason: "disabled" } }));
  const project = voiceProject("This sentence is too long for the local speech estimate.", 0.5);
  const request = buildPromoCloudVoiceRequest(project, "gemini");
  const clip = request.clips[0];
  if (!clip) throw new Error("대사가 필요해요.");
  const onApply = vi.fn();
  const onGenerateCloud = vi.fn();
  render(<PromoVoiceDirector project={project} disabled={false} onChange={vi.fn()} onGenerate={vi.fn()} onGenerateCloud={onGenerateCloud} cloudRecovery={{
    originals: [{ inputIdentity: promoCloudVoiceInputIdentity("gemini", clip), provider: "gemini", audioBase64: "AQID", mimeType: "audio/wav", durationSec: 0.4 }],
    onApply, onClear: vi.fn(),
  }} />);
  await screen.findByText(/클라우드 음성 생성이 꺼져 있어요/u);
  expect(cloudButtons().gemini.disabled).toBe(true);
  const apply = screen.getByRole<HTMLButtonElement>("button", { name: "Gemini 보관한 음성 적용" });
  expect(apply.disabled).toBe(false);
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledExactlyOnceWith(request);
  expect(onGenerateCloud).not.toHaveBeenCalled();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (mediaDevicesDescriptor) Object.defineProperty(navigator, "mediaDevices", mediaDevicesDescriptor);
  else Reflect.deleteProperty(navigator, "mediaDevices");
});

describe("클라우드 음성 생성 가능 상태", () => {
  it.each([
    {
      name: "실행 꺼짐",
      execution: { ...READY_EXECUTION, enabled: false, distributed: false, reason: "disabled" } satisfies PaidExecution,
      message: "클라우드 음성 생성이 꺼져 있어요.",
    },
    {
      name: "실행 조정 미준비",
      execution: { ...READY_EXECUTION, enabled: false, distributed: false, reason: "coordination-required" } satisfies PaidExecution,
      message: "지금은 클라우드 음성을 생성할 수 없어요.",
    },
    {
      name: "실행 상태 누락",
      execution: null,
      message: "클라우드 음성 생성 가능 상태를 확인하지 못했어요.",
    },
    {
      name: "실행 상태 불일치",
      execution: { ...READY_EXECUTION, enabled: false } satisfies PaidExecution,
      message: "클라우드 음성 생성 가능 상태를 확인하지 못했어요.",
    },
  ])("$name이면 공급자가 ready여도 요청을 보내지 않고 로컬 제작은 유지한다", async ({ execution, message }) => {
    const readStatus = vi.spyOn(creatorIntelligenceClient, "status").mockResolvedValue(statusWith({ execution }));
    const { onChange, onGenerate, onGenerateCloud } = renderDirector();
    await screen.findByText(message, { exact: false });

    for (const button of Object.values(cloudButtons())) {
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }
    expect(onGenerateCloud).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByText(/Gemini 연결됨/u)).toBeNull();
    expect(readStatus).toHaveBeenCalledTimes(1);

    const localGeneration = screen.getByRole<HTMLButtonElement>("button", { name: "무료 전체 음성 파일 만들기" });
    expect(localGeneration.disabled).toBe(false);
    fireEvent.click(localGeneration);
    expect(onGenerate).toHaveBeenCalledTimes(1);
    expect(onGenerateCloud).not.toHaveBeenCalled();
  });

  it("조회 중에는 클라우드 버튼과 중복 조회를 막는다", () => {
    vi.spyOn(creatorIntelligenceClient, "status").mockImplementation(() => new Promise<CreatorIntelligenceStatus>(() => undefined));
    const { onGenerateCloud } = renderDirector();
    expect(screen.getByText("클라우드 음성 연결 상태를 확인하는 중이에요.")).toBeTruthy();
    expect(cloudButtons().gemini.disabled).toBe(true);
    expect(cloudButtons().deepgram.disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "상태 다시 확인" }).disabled).toBe(true);
    fireEvent.click(cloudButtons().gemini);
    expect(onGenerateCloud).not.toHaveBeenCalled();
  });

  it("조회 실패를 알리고 읽기 전용 재시도로 회복한 뒤 명시적으로 생성한다", async () => {
    const readStatus = vi.spyOn(creatorIntelligenceClient, "status")
      .mockRejectedValueOnce(new Error("status unavailable"))
      .mockResolvedValueOnce(statusWith());
    const { onGenerateCloud } = renderDirector();
    await screen.findByText("클라우드 음성 연결 상태를 확인하지 못했어요.");
    expect(cloudButtons().gemini.disabled).toBe(true);
    expect(cloudButtons().deepgram.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "상태 다시 확인" }));
    await screen.findByText("Gemini · Deepgram 음성을 생성할 수 있어요.");
    expect(readStatus).toHaveBeenCalledTimes(2);
    expect(onGenerateCloud).not.toHaveBeenCalled();
    expect(cloudButtons().gemini.disabled).toBe(false);
    fireEvent.click(cloudButtons().gemini);
    expect(onGenerateCloud).toHaveBeenCalledTimes(1);
  });

  it("재조회하는 동안 이전 ready 상태를 폐기하고 새 차단 상태를 반영한다", async () => {
    let finishStatus: (status: CreatorIntelligenceStatus) => void = () => undefined;
    const nextStatus = new Promise<CreatorIntelligenceStatus>((resolve) => { finishStatus = resolve; });
    vi.spyOn(creatorIntelligenceClient, "status")
      .mockResolvedValueOnce(statusWith())
      .mockReturnValueOnce(nextStatus);
    const { onGenerateCloud } = renderDirector();
    await screen.findByText("Gemini · Deepgram 음성을 생성할 수 있어요.");

    fireEvent.click(screen.getByRole("button", { name: "상태 다시 확인" }));
    expect(cloudButtons().gemini.disabled).toBe(true);
    fireEvent.click(cloudButtons().gemini);
    await act(async () => {
      finishStatus(statusWith({ execution: { ...READY_EXECUTION, enabled: false, reason: "disabled" } }));
    });
    await screen.findByText("클라우드 음성 생성이 꺼져 있어요.", { exact: false });
    expect(cloudButtons().gemini.disabled).toBe(true);
    expect(cloudButtons().deepgram.disabled).toBe(true);
    expect(onGenerateCloud).not.toHaveBeenCalled();
  });

  it.each(["gemini", "deepgram"] as const)("서버가 승인한 개발 환경에서는 distributed=false여도 %s 생성이 한 번 실행된다", async (provider) => {
    vi.spyOn(creatorIntelligenceClient, "status").mockResolvedValue(statusWith({
      execution: { ...READY_EXECUTION, distributed: false },
    }));
    const { onChange, onGenerateCloud } = renderDirector();
    await waitFor(() => expect(cloudButtons()[provider].disabled).toBe(false));
    fireEvent.click(cloudButtons()[provider]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onGenerateCloud).toHaveBeenCalledExactlyOnceWith({
      provider,
      durationSec: 15,
      clips: [expect.objectContaining({
        id: "line-1", text: "Hello there.", startSec: 0, durationSec: 12, language: "en",
        ...(provider === "gemini" ? { voice: "Kore" } : {}),
      })],
    });
  });

  it("실행이 허용돼도 미연결 공급자는 차단하고 준비된 공급자만 제공한다", async () => {
    vi.spyOn(creatorIntelligenceClient, "status").mockResolvedValue(statusWith({
      voice: { gemini: MISSING_PROVIDER, deepgram: READY_PROVIDER },
    }));
    const { onGenerateCloud } = renderDirector();
    await screen.findByText("Deepgram 음성을 생성할 수 있어요.");
    expect(cloudButtons().gemini.disabled).toBe(true);
    expect(cloudButtons().deepgram.disabled).toBe(false);
    fireEvent.click(cloudButtons().gemini);
    expect(onGenerateCloud).not.toHaveBeenCalled();
    fireEvent.click(cloudButtons().deepgram);
    expect(onGenerateCloud).toHaveBeenCalledTimes(1);
  });

  it("사용 가능한 공급자가 없으면 연결 필요를 안내한다", async () => {
    vi.spyOn(creatorIntelligenceClient, "status").mockResolvedValue(statusWith({
      voice: { gemini: MISSING_PROVIDER, deepgram: MISSING_PROVIDER },
    }));
    renderDirector();
    await screen.findByText("연결된 클라우드 음성 제공처가 없어요.", { exact: false });
    expect(cloudButtons().gemini.disabled).toBe(true);
    expect(cloudButtons().deepgram.disabled).toBe(true);
  });

  it("서버 실행 가능 상태여도 한국어 대사를 Deepgram으로 보내지 않는다", async () => {
    vi.spyOn(creatorIntelligenceClient, "status").mockResolvedValue(statusWith());
    const { onGenerateCloud } = renderDirector(voiceProject("안녕하세요."));
    await waitFor(() => expect(cloudButtons().gemini.disabled).toBe(false));
    expect(cloudButtons().deepgram.disabled).toBe(true);
    fireEvent.click(cloudButtons().deepgram);
    expect(onGenerateCloud).not.toHaveBeenCalled();
    fireEvent.click(cloudButtons().gemini);
    expect(onGenerateCloud).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: "배정 시간 초과", project: () => voiceProject("This sentence cannot fit into such a short time.", 0.1) },
    { name: "대사 겹침", project: () => voiceProject("Hello there.", 12, true) },
    { name: "상위 작업 진행 중", project: () => voiceProject(), disabled: true },
  ])("$name이면 기존 타임라인 보호를 유지한다", async ({ project, disabled }) => {
    vi.spyOn(creatorIntelligenceClient, "status").mockResolvedValue(statusWith());
    const { onGenerateCloud } = renderDirector(project(), disabled);
    await screen.findByText("Gemini · Deepgram 음성을 생성할 수 있어요.");
    expect(cloudButtons().gemini.disabled).toBe(true);
    expect(cloudButtons().deepgram.disabled).toBe(true);
    fireEvent.click(cloudButtons().gemini);
    expect(onGenerateCloud).not.toHaveBeenCalled();
  });
});
