import { describe, expect, it } from "vitest";

import {
  ATELIER_ART_DIRECTION_LOCK,
  buildGoogleFlowCaptionPairing,
  buildGoogleFlowKeyframePanel,
  buildGoogleFlowProductionPack,
  formatGoogleFlowBytes,
  formatGoogleFlowClipboardScript,
  GOOGLE_FLOW_FALLBACK_KEYFRAME_PNG,
  GOOGLE_FLOW_LABS_URL,
  GOOGLE_FLOW_MAX_VIDEO_BYTES,
  GOOGLE_FLOW_MODELS,
  GOOGLE_FLOW_URL,
  sanitizeGoogleFlowFilename,
  validateGoogleFlowVideoFile,
} from "./google-flow-bridge";
import { emptyPromoProject, parsePromoProject, type PromoPanel, type PromoProject } from "./promo-model";

const SAMPLE_PNG = "data:image/png;base64,aGVsbG8=";

function makePanel(index: number, overrides: Partial<PromoPanel> = {}): PromoPanel {
  return {
    id: `cut-${index + 1}`,
    src: SAMPLE_PNG,
    description: `장면 ${index + 1} 설명`,
    caption: `자막 ${index + 1}`,
    motion: index === 0 ? "impact" : "push-in",
    fit: "cover",
    weight: 1,
    transition: index === 0 ? "cut" : "dissolve",
    effect: index === 0 ? "embers" : "none",
    ...overrides,
  };
}

function makeProject(panelCount: number, extra: Partial<PromoProject> = {}): PromoProject {
  return {
    ...emptyPromoProject(),
    title: "별빛 검객의 귀환",
    synopsis: "폐허가 된 왕국에서 깨어난 검객이 마지막 약속을 지키는 판타지 액션 웹툰",
    cta: "지금 1화 무료 공개",
    ratio: "9:16",
    seconds: 15,
    style: "action",
    panels: Array.from({ length: panelCount }, (_, index) => makePanel(index)),
    ...extra,
  };
}

describe("buildGoogleFlowProductionPack", () => {
  it("실제 생성 길이를 반영하고 확인하지 않은 잔액은 추정하지 않는다", () => {
    const project = makeProject(3, {
      panels: [
        makePanel(0, { foregroundSrc: SAMPLE_PNG, description: "붉은 달 아래 주인공 클로즈업" }),
        makePanel(1, {
          description: "성벽 위 대치 장면",
          camera: {
            from: { x: 0.2, y: 0.3, zoom: 1.0 },
            to: { x: 0.7, y: 0.5, zoom: 1.5 },
            easing: "smooth",
          },
        }),
        makePanel(2, { description: "검기가 폭발하는 클라이맥스" }),
      ],
      voiceStudio: {
        version: 1,
        captionMode: "scene",
        speakers: [
          { id: "spk-1", name: "카엘", gender: "male", voiceKey: "ko-kr-male-1", presetId: "calm", rate: 1, pitch: 1, volume: 1 },
        ],
        clips: [
          { id: "clip-1", speakerId: "spk-1", panelId: "cut-1", text: "약속은 끝나지 않았어.", startSec: 0, durationSec: 2.5 },
        ],
        pronunciations: [],
      },
    });

    const pack = buildGoogleFlowProductionPack(project, {
      hookArchetype: "cliffhanger-0to3s",
      modelPreset: "omni-flash-720p",
    });

    expect(pack.version).toBe(1);
    expect(pack.targetTool).toBe("google-flow");
    expect(pack.models).toEqual(["Omni Flash 1.2", "Veo 3.1 Lite", "Nano Banana 3"]);
    expect(pack.models).toEqual([...GOOGLE_FLOW_MODELS]);
    expect(pack.flowUrl).toBe("https://flow.google.com");
    expect(pack.flowUrl).toBe(GOOGLE_FLOW_URL);
    expect(pack.fallbackFlowUrl).toBe(GOOGLE_FLOW_LABS_URL);
    expect(pack.aspectRatio).toBe("9:16");
    expect(pack.totalSeconds).toBe(15);
    expect(pack.shots).toHaveLength(3);
    expect(pack.estimatedCredits).toBe(45);
    expect(pack.shots.map((shot) => shot.generationSeconds)).toEqual([5, 5, 5]);
    expect(pack.executionMode).toBe("plan-only");
    expect(pack.spendScope).toBe("free-or-included");
    const exportedPack = JSON.parse(JSON.stringify(pack));
    expect(exportedPack.costAssumptions).toEqual({ outputCountPerShot: 1, priority: "standard", settingsVerified: false });
    for (const shot of exportedPack.shots) expect(shot).toMatchObject({ outputCount: 1, priority: "standard" });
    expect(pack.creditTierGuidance.accountVerified).toBe(false);
    expect(pack.creditTierGuidance.withinBudget).toBeNull();
    expect(pack.creditTierGuidance.availableVideoCredits).toBeNull();
    expect(pack.creditTierGuidance.remainingVideoCredits).toBeNull();
    expect(pack.creditTierGuidance.summaryKo).toContain("잔액 확인 필요");

    // Ingredients include style, character, and environment anchors
    expect(pack.ingredients.some((item) => item.kind === "style")).toBe(true);
    expect(pack.ingredients.some((item) => item.kind === "character" && item.label.includes("카엘"))).toBe(true);
    expect(pack.ingredients.some((item) => item.kind === "environment")).toBe(true);

    // Every ingredient ID remains unique even when both speaker and foreground panels co-exist on different cuts
    const uniqueCutProject = makeProject(2, {
      panels: [
        makePanel(0, { foregroundSrc: SAMPLE_PNG, description: "다른 컷 전경 인물" }),
        makePanel(1, { foregroundSrc: SAMPLE_PNG, description: "화자 연결 컷" }),
      ],
      voiceStudio: {
        version: 1,
        captionMode: "scene",
        speakers: [
          { id: "spk-1", name: "서린", gender: "female", voiceKey: "ko-kr-female-1", presetId: "calm", rate: 1, pitch: 1, volume: 1 },
        ],
        clips: [
          { id: "clip-1", speakerId: "spk-1", panelId: "cut-2", text: "대사", startSec: 0, durationSec: 2 },
        ],
        pronunciations: [],
      },
    });
    const uniqueIds = buildGoogleFlowProductionPack(uniqueCutProject).ingredients.map((item) => item.id);
    expect(new Set(uniqueIds).size).toBe(uniqueIds.length);

    // Shot 1 gets opening hook and VFX cue; Shot 2 reflects custom keyframed camera
    expect(pack.shots[0]?.hookRole).toBe("opening-hook");
    expect(pack.shots[0]?.videoPrompt).toContain("Opening Hook Direction");
    expect(pack.shots[0]?.videoPrompt).toContain("Warm floating embers");
    expect(pack.shots[0]?.videoPrompt).toContain("zero burned-in subtitles");
    expect(pack.shots[1]?.cameraDirection).toContain("Custom keyframed camera");
    expect(pack.shots[1]?.cameraDirection).toContain("zoom in");
    expect(pack.shots[2]?.hookRole).toBe("closing-beat");

    expect(pack.clipboardPromptText).toBe(formatGoogleFlowClipboardScript(pack));
    expect(pack.clipboardPromptText).toContain("별빛 검객의 귀환");
    expect(pack.clipboardPromptText).toContain("Omni Flash 1.2 · Veo 3.1 Lite · Nano Banana 3");
    expect(pack.clipboardPromptText).toContain("Check the Flow balance and cost before generating.");
    expect(pack.clipboardPromptText).toContain(GOOGLE_FLOW_URL);
    expect(pack.clipboardPromptText).toContain(GOOGLE_FLOW_LABS_URL);
  });

  it("입력한 잔액과 0을 구분하고 Ultra 할인은 확인한 플랜에만 적용한다", () => {
    const project = makeProject(3);
    const enough = buildGoogleFlowProductionPack(project, { remainingVideoCredits: 50 });
    expect(enough.creditTierGuidance).toMatchObject({
      withinBudget: true, availableVideoCredits: 50, remainingVideoCredits: 5, balanceSource: "user-entered", accountVerified: false,
    });
    const empty = buildGoogleFlowProductionPack(project, { remainingVideoCredits: 0 });
    expect(empty.creditTierGuidance.withinBudget).toBe(false);
    expect(empty.creditTierGuidance.availableVideoCredits).toBe(0);
    expect(empty.creditTierGuidance.summaryKo).toContain("45크레딧 많음");
    const liteUnknown = buildGoogleFlowProductionPack(project, { modelPreset: "veo-lite" });
    expect(liteUnknown.estimatedCredits).toBeNull();
    const liteUltra = buildGoogleFlowProductionPack(project, { modelPreset: "veo-lite", subscriptionPlan: "ultra-20x" });
    expect(liteUltra.estimatedCredits).toBe(15);
    expect(liteUltra.shots.map((shot) => shot.generationSeconds)).toEqual([8, 8, 8]);
    expect(buildGoogleFlowProductionPack(project, { modelPreset: "veo-lite", subscriptionPlan: "pro" }).estimatedCredits).toBe(30);
  });

  it("지원 범위를 넘는 긴 장면과 정사각 비율의 비용을 임의로 만들지 않는다", () => {
    expect(buildGoogleFlowProductionPack(makeProject(1, { seconds: 60 }), { subscriptionPlan: "ultra-20x" }).estimatedCredits).toBeNull();
    expect(buildGoogleFlowProductionPack(makeProject(1, { seconds: 15 }), { subscriptionPlan: "pro" }).estimatedCredits).toBe(48);
    expect(buildGoogleFlowProductionPack(makeProject(2, { ratio: "1:1" }), { subscriptionPlan: "pro" }).estimatedCredits).toBeNull();
    expect(buildGoogleFlowProductionPack(makeProject(1, { seconds: 15 }), { modelPreset: "veo-lite", subscriptionPlan: "ultra-20x" }).estimatedCredits).toBeNull();
  });

  it("handles empty projects cleanly without fabricating shots", () => {
    const pack = buildGoogleFlowProductionPack(emptyPromoProject());
    expect(pack.shots).toEqual([]);
    expect(pack.estimatedCredits).toBe(0);
    expect(pack.creditTierGuidance.withinBudget).toBeNull();
    expect(pack.ingredients.length).toBeGreaterThanOrEqual(1);
    expect(pack.clipboardPromptText).toContain("[SHOTS (0)]");
  });

  it("does not throw if a synthetic project exceeds the short-form panel cap", () => {
    const synthetic = makeProject(8, { seconds: 10 });
    const pack = buildGoogleFlowProductionPack(synthetic);
    expect(pack.shots).toHaveLength(8);
    expect(pack.shots.every((shot) => shot.durationSec > 0)).toBe(true);
  });

  it("applies the ToonStudio Atelier art direction lock by default and allows opting out", () => {
    const lockedPack = buildGoogleFlowProductionPack(makeProject(2));
    expect(lockedPack.atelierArtDirectionLocked).toBe(true);
    expect(lockedPack.shots[0]?.videoPrompt).toContain(ATELIER_ART_DIRECTION_LOCK);
    expect(lockedPack.shots[0]?.videoPrompt).toContain("pine green");
    expect(lockedPack.shots[0]?.videoPrompt).toContain("oak wood");
    expect(lockedPack.shots[0]?.videoPrompt).toContain("exclude dark gothic backdrops, purple or cyan neon glow");
    expect(lockedPack.ingredients[0]?.anchorPrompt).toContain("natural cream paper light");
    expect(lockedPack.clipboardPromptText).toContain("Atelier Art Direction Lock: ON");

    const unlockedPack = buildGoogleFlowProductionPack(makeProject(2), {
      applyAtelierArtDirectionLock: false,
    });
    expect(unlockedPack.atelierArtDirectionLocked).toBe(false);
    expect(unlockedPack.shots[0]?.videoPrompt).not.toContain(ATELIER_ART_DIRECTION_LOCK);
    expect(unlockedPack.clipboardPromptText).toContain("Atelier Art Direction Lock: OFF");
  });

  it("복사한 제작 팩은 현재 모델·예상값·영상 편집 길이를 설명하고 비공식 생성 명령을 포함하지 않는다", () => {
    const pack = buildGoogleFlowProductionPack(makeProject(2, { title: "별빛's $(whoami)\n검객" }), { subscriptionPlan: "pro" });
    expect(pack.clipboardPromptText).toContain("Plan only; free or included credits");
    expect(pack.clipboardPromptText).toContain("Cost assumptions: standard priority; outputCount=1 per shot");
    expect(pack.clipboardPromptText).toContain("These settings are not verified in Flow");
    expect(pack.clipboardPromptText).toContain("Generation settings: standard priority; outputCount=1");
    expect(pack.clipboardPromptText).toContain("Multiple outputs or changed settings require a new estimate");
    expect(pack.clipboardPromptText).toContain("edit ");
    expect(pack.clipboardPromptText).toContain("generate ");
    expect(pack.clipboardPromptText).not.toMatch(/gflow|nano2|imagen4|Veo 3.1 Fast|Veo 3.1 Quality/u);
    expect(pack.generatedFromTitle).not.toContain("\n");
  });
});

describe("validateGoogleFlowVideoFile & sanitizeGoogleFlowFilename", () => {
  it("accepts valid mp4 and webm files up to 120MB and sanitizes filenames", () => {
    const mp4 = validateGoogleFlowVideoFile({
      name: "../../exports/Flow Trailer (Final)!.MP4",
      type: "video/mp4; codecs=avc1",
      size: 12 * 1024 * 1024,
    });
    expect(mp4).toEqual({
      ok: true,
      mime: "video/mp4",
      sizeBytes: 12 * 1024 * 1024,
      name: "Flow-Trailer-(Final)!.mp4",
    });

    const webmAtLimit = validateGoogleFlowVideoFile({
      name: "veo_scene.webm",
      type: "video/webm",
      size: GOOGLE_FLOW_MAX_VIDEO_BYTES,
    });
    expect(webmAtLimit).toEqual({
      ok: true,
      mime: "video/webm",
      sizeBytes: GOOGLE_FLOW_MAX_VIDEO_BYTES,
      name: "veo_scene.webm",
    });

    expect(sanitizeGoogleFlowFilename(".mp4", ".mp4")).toBe("google-flow-clip.mp4");
    expect(sanitizeGoogleFlowFilename("a\\b\\c:bad?.webm", ".webm")).toBe("c-bad.webm");
    expect(sanitizeGoogleFlowFilename("shot\u0007\u001f_01.mp4", ".mp4")).toBe("shot_01.mp4");
  });

  it("rejects empty files, oversized files, invalid MIME types, and extension mismatches", () => {
    const emptyRes = validateGoogleFlowVideoFile({ name: "a.mp4", type: "video/mp4", size: 0 });
    expect(emptyRes.ok).toBe(false);

    const tooLarge = validateGoogleFlowVideoFile({
      name: "huge.mp4",
      type: "video/mp4",
      size: GOOGLE_FLOW_MAX_VIDEO_BYTES + 1,
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.reason).toContain("120MB");

    const wrongMime = validateGoogleFlowVideoFile({
      name: "clip.mov",
      type: "video/quicktime",
      size: 1024,
    });
    expect(wrongMime.ok).toBe(false);

    const mismatch = validateGoogleFlowVideoFile({
      name: "spoofed.html",
      type: "video/mp4",
      size: 1024,
    });
    expect(mismatch.ok).toBe(false);
  });

  it("formats byte sizes cleanly", () => {
    expect(formatGoogleFlowBytes(512)).toBe("512 B");
    expect(formatGoogleFlowBytes(64 * 1024)).toBe("64 KB");
    expect(formatGoogleFlowBytes(15.5 * 1024 * 1024)).toBe("15.5 MB");
  });
});

describe("buildGoogleFlowCaptionPairing & buildGoogleFlowKeyframePanel", () => {
  it("pairs project SRT/VTT captions with imported Flow clip stem and checks duration alignment", () => {
    const project = makeProject(2, { seconds: 15 });
    const aligned = buildGoogleFlowCaptionPairing(project, "my-flow-render.mp4", 15.2);
    expect(aligned.captionCount).toBe(3); // 2 panel captions + ending CTA
    expect(aligned.srtFilename).toBe("my-flow-render-captions.srt");
    expect(aligned.vttFilename).toBe("my-flow-render-captions.vtt");
    expect(aligned.srtContent).toContain("자막 1");
    expect(aligned.vttContent).toContain("WEBVTT");
    expect(aligned.alignmentNoteKo).toContain("거의 일치해요");

    const shorter = buildGoogleFlowCaptionPairing(project, "short.webm", 8.0);
    expect(shorter.durationDeltaSec).toBe(-7);
    expect(shorter.alignmentNoteKo).toContain("짧아요");
  });

  it("builds a PromoPanel with safe PNG fallback that passes strict parsePromoProject validation", () => {
    const fallbackPanel = buildGoogleFlowKeyframePanel({
      clipName: "scene-01.mp4",
      mime: "video/mp4",
      timeSec: 2.4,
      src: "data:image/svg+xml;base64,PHN2Zz4=", // rejected by promoDataUrl -> safe PNG fallback
      existingPanelCount: 1,
      width: 1080,
      height: 1920,
    });
    expect(fallbackPanel.src).toBe(GOOGLE_FLOW_FALLBACK_KEYFRAME_PNG);
    expect(fallbackPanel.description).toContain("scene-01.mp4");
    expect(fallbackPanel.description).toContain("1080x1920");
    expect(fallbackPanel.caption).toBe("Flow 장면 2");

    const project: PromoProject = {
      ...emptyPromoProject(),
      panels: [fallbackPanel],
    };
    const parsed = parsePromoProject(project);
    expect(parsed.panels).toHaveLength(1);
    expect(parsed.panels[0]?.id).toBe(fallbackPanel.id);
  });
});
