import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";

import { loadPromoDraft, savePromoDraft } from "./promo-draft";
import { emptyPromoProject, parsePromoProject, type PromoProject } from "./promo-model";
import modelSource from "./promo-model.ts?raw";
import { promoRemotionFiles } from "./promo-remotion";
import { parsePromoVoiceGeneration, type PromoVoiceGeneration } from "./promo-voice-generation";
import voiceGenerationModelSource from "./promo-voice-generation.ts?raw";
import voiceStudioModelSource from "./promo-voice-studio-model.ts?raw";

const generation: PromoVoiceGeneration = {
  version: 1,
  clips: [{
    clipId: "line-1",
    provider: "openai-retired",
    model: "gpt-4o-mini-tts-2025-12-15",
    voice: "onyx",
    generatedAt: "2026-12-09T10:23:45.000Z",
    durationSec: 1.24,
    startSec: 2,
    inputHash: "a".repeat(64),
    outputHash: "b".repeat(64),
  }],
};

function projectWithGeneration(): PromoProject {
  return {
    ...emptyPromoProject(),
    panels: [{
      id: "panel-1", src: "data:image/png;base64,aGVsbG8=", description: "", caption: "안녕",
      motion: "still", fit: "contain", weight: 1,
    }],
    voiceover: {
      src: "data:audio/wav;base64,aGVsbG8=", volume: 0.9, startSec: 0, durationSec: 15,
      generation,
    },
  };
}

describe("음성 생성 출처의 프로젝트 보존", () => {
  it("퇴역한 공급자와 실제 생성 모델·음색·시각·해시를 JSON 왕복 후에도 보존한다", () => {
    const project = projectWithGeneration();
    const restored = parsePromoProject(JSON.parse(JSON.stringify(project)));
    expect(restored).toEqual(project);
    expect(restored.voiceover?.src).toBe(project.voiceover?.src);
    expect(restored.voiceover?.generation).toEqual(generation);
  });

  it("출처 없는 구 프로젝트와 직접 올린 내레이션도 원래대로 읽는다", () => {
    const project = projectWithGeneration();
    project.voiceover = {
      src: "data:audio/mpeg;base64,aGVsbG8=", volume: 0.8, startSec: 2, durationSec: 4,
    };
    expect(parsePromoProject(project)).toEqual(project);
    expect(parsePromoProject(project).voiceover).not.toHaveProperty("generation");
    expect(parsePromoProject({ ...project, voiceover: null }).voiceover).toBeNull();
    expect(parsePromoProject(emptyPromoProject())).not.toHaveProperty("voiceover");
  });

  it("미응답 선택 필드를 현재 기본 모델이나 날짜로 채우지 않는다", () => {
    const minimal = { version: 1, clips: [{ clipId: "line-1", provider: "gemini", durationSec: 0.25 }] };
    expect(parsePromoVoiceGeneration(minimal)).toEqual(minimal);
    expect(parsePromoVoiceGeneration(minimal).clips[0]).not.toHaveProperty("model");
    expect(parsePromoVoiceGeneration(minimal).clips[0]).not.toHaveProperty("generatedAt");
  });

  it("기존 영상 길이를 편집해도 생성 당시 배치 기록을 덮어쓰지 않는다", () => {
    const project = projectWithGeneration();
    const recorded = { ...generation, clips: generation.clips.map((clip) => ({ ...clip, startSec: 30 })) };
    expect(parsePromoProject({
      ...project,
      voiceover: { ...project.voiceover, generation: recorded },
    }).voiceover?.generation).toEqual(recorded);
  });

  it("윤년과 시간대가 있는 올바른 ISO 생성 시각을 그대로 보존한다", () => {
    const generatedAt = "2024-02-29T23:59:59.123456+09:00";
    const recorded = { ...generation, clips: generation.clips.map((clip) => ({ ...clip, generatedAt })) };
    expect(parsePromoVoiceGeneration(recorded)).toEqual(recorded);
  });

  it.each([
    { provider: "" }, { provider: "a".repeat(65) }, { provider: "provider\nheader" },
    { model: "a".repeat(201) }, { voice: "a".repeat(121) },
    { durationSec: 0 }, { durationSec: 181 }, { durationSec: Number.NaN },
    { startSec: -1 }, { startSec: 61 }, { startSec: Number.POSITIVE_INFINITY },
    { generatedAt: "yesterday" }, { generatedAt: "2026-13-99T00:00:00Z" },
    { generatedAt: "2026-02-30T00:00:00Z" }, { generatedAt: "2023-02-29T00:00:00Z" },
    { generatedAt: "2026-12-09T24:00:00Z" }, { generatedAt: "2026-12-09T23:60:00Z" },
    { generatedAt: "2026-12-09T23:59:60Z" }, { generatedAt: "2026-12-09T23:59:59+24:00" },
    { inputHash: "short" }, { outputHash: "z".repeat(64) },
    { clipId: "../line-1" },
  ])("잘못된 출처 값 %j을 거절한다", (patch) => {
    const invalid = { ...generation, clips: generation.clips.map((clip) => ({ ...clip, ...patch })) };
    expect(() => parsePromoVoiceGeneration(invalid)).toThrow();
    const project = projectWithGeneration();
    expect(() => parsePromoProject({
      ...project, voiceover: { ...project.voiceover, generation: invalid },
    })).toThrow();
  });

  it("출처 버전·대사 개수와 중복 ID를 검증한다", () => {
    expect(() => parsePromoVoiceGeneration({ ...generation, version: 2 })).toThrow();
    expect(() => parsePromoVoiceGeneration({ version: 1, clips: [] })).toThrow();
    expect(() => parsePromoVoiceGeneration({ version: 1, clips: {} })).toThrow();
    expect(() => parsePromoVoiceGeneration({ version: 1, clips: [null] })).toThrow();
    expect(() => parsePromoVoiceGeneration({ ...generation, clips: [...generation.clips, ...generation.clips] })).toThrow();
    expect(() => parsePromoVoiceGeneration({
      version: 1,
      clips: Array.from({ length: 49 }, (_, index) => ({ clipId: `line-${index}`, provider: "gemini", durationSec: 1 })),
    })).toThrow();
  });

  it("Remotion ZIP에 출처와 parser 의존 모듈을 포함하면서 음성 바이트를 보존한다", () => {
    const files = promoRemotionFiles(projectWithGeneration(), {
      model: modelSource, canvas: "canvas source", voiceStudioModel: voiceStudioModelSource,
      voiceGenerationModel: voiceGenerationModelSource,
    });
    const serialized = files["project.json"];
    if (typeof serialized !== "string") throw new Error("프로젝트 JSON이 없어요.");
    expect(JSON.parse(serialized)).toMatchObject({ voiceover: { generation, src: "narration.wav" } });
    expect(files["public/narration.wav"]).toEqual(new TextEncoder().encode("hello"));
    expect(files["src/promo-model.ts"]).toContain('from "./promo-voice-generation"');
    expect(files["src/promo-voice-generation.ts"]).toBe(voiceGenerationModelSource);
  });
});

describe("생성 출처의 로컬 초안 저장", () => {
  beforeEach(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase("toonstudio-promo-drafts");
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  });

  it("초안을 다시 열 때 같은 음성과 생성 출처를 복원한다", async () => {
    const project = projectWithGeneration();
    expect(await savePromoDraft(project, 0)).toBe(1);
    expect((await loadPromoDraft())?.project).toEqual(project);
  });

  it("저장 충돌 뒤에도 기존 음성과 출처를 유지한다", async () => {
    const project = projectWithGeneration();
    await savePromoDraft(project, 0);
    await expect(savePromoDraft({ ...project, title: "다른 수정" }, 0)).rejects.toThrow("다른 탭");
    expect((await loadPromoDraft())?.project.voiceover).toEqual(project.voiceover);
  });
});
