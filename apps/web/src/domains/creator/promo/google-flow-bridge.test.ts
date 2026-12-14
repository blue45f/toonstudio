import { describe, expect, it } from "vitest";

import {
  ATELIER_ART_DIRECTION_LOCK,
  buildGoogleFlowCaptionPairing,
  buildGoogleFlowCliCommandPlan,
  buildGoogleFlowKeyframePanel,
  buildGoogleFlowProductionPack,
  formatGoogleFlowBytes,
  formatGoogleFlowClipboardScript,
  GOOGLE_FLOW_CLI_AUTH_COMMAND,
  GOOGLE_FLOW_CLI_BUDGET_POLICY_KO,
  GOOGLE_FLOW_CLI_VERSION,
  GOOGLE_FLOW_DAILY_FREE_CREDITS,
  GOOGLE_FLOW_FALLBACK_KEYFRAME_PNG,
  GOOGLE_FLOW_LABS_URL,
  GOOGLE_FLOW_MAX_VIDEO_BYTES,
  GOOGLE_FLOW_MODELS,
  GOOGLE_FLOW_STAGE_MOOD_IMAGE,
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
  it("builds Veo 3.1 Lite shots, Ingredients anchors, and free-daily credit guidance for a 3-shot trailer", () => {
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
      modelPreset: "veo-lite",
    });

    expect(pack.version).toBe(1);
    expect(pack.targetTool).toBe("google-flow");
    expect(pack.models).toEqual(["Veo 3.1", "Nano Banana", "Gemini Omni"]);
    expect(pack.models).toEqual([...GOOGLE_FLOW_MODELS]);
    expect(pack.flowUrl).toBe("https://flow.google.com");
    expect(pack.flowUrl).toBe(GOOGLE_FLOW_URL);
    expect(pack.fallbackFlowUrl).toBe(GOOGLE_FLOW_LABS_URL);
    expect(pack.aspectRatio).toBe("9:16");
    expect(pack.totalSeconds).toBe(15);
    expect(pack.shots).toHaveLength(3);
    expect(pack.estimatedCredits).toBe(15);
    expect(pack.paidOverageBlocked).toBe(true);
    expect(pack.creditTierGuidance.paidOverageBlocked).toBe(true);
    expect(pack.creditTierGuidance.withinDailyFreeLimit).toBe(true);
    expect(pack.creditTierGuidance.tier).toBe("free-daily");
    expect(pack.creditTierGuidance.remainingDailyFreeCredits).toBe(GOOGLE_FLOW_DAILY_FREE_CREDITS - 15);
    expect(pack.creditTierGuidance.summaryKo).toContain("일일 지급량 기준");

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
    expect(pack.shots[0]?.veoPrompt).toContain("Opening Hook Direction");
    expect(pack.shots[0]?.veoPrompt).toContain("Warm floating embers");
    expect(pack.shots[0]?.veoPrompt).toContain("zero burned-in subtitles");
    expect(pack.shots[1]?.cameraDirection).toContain("Custom keyframed camera");
    expect(pack.shots[1]?.cameraDirection).toContain("zoom in");
    expect(pack.shots[2]?.hookRole).toBe("closing-beat");

    expect(pack.clipboardPromptText).toBe(formatGoogleFlowClipboardScript(pack));
    expect(pack.clipboardPromptText).toContain("별빛 검객의 귀환");
    expect(pack.clipboardPromptText).toContain("Veo 3.1 · Nano Banana · Gemini Omni");
    expect(pack.clipboardPromptText).toContain("Check the Flow balance and cost before generating.");
    expect(pack.clipboardPromptText).toContain(GOOGLE_FLOW_URL);
    expect(pack.clipboardPromptText).toContain(GOOGLE_FLOW_LABS_URL);
  });

  it("shows the budget difference when estimated credits exceed 50 daily free credits", () => {
    const elevenCutLite = buildGoogleFlowProductionPack(makeProject(11), {
      modelPreset: "veo-lite",
    });
    expect(elevenCutLite.estimatedCredits).toBe(55);
    expect(elevenCutLite.creditTierGuidance.withinDailyFreeLimit).toBe(false);
    expect(elevenCutLite.creditTierGuidance.tier).toBe("pro-monthly");
    expect(elevenCutLite.creditTierGuidance.remainingDailyFreeCredits).toBe(0);
    expect(elevenCutLite.creditTierGuidance.summaryKo).toContain("일일 지급량보다 5크레딧 많음");
    expect(elevenCutLite.creditTierGuidance.paidOverageBlocked).toBe(true);
    expect(elevenCutLite.creditTierGuidance.recommendationKo).toContain("잔액과 차감량");
    expect(elevenCutLite.creditTierGuidance.recommendationKo).not.toContain("바로 생성");

    const threeCutOmni = buildGoogleFlowProductionPack(makeProject(3), {
      modelPreset: "omni-1-2-flash",
    });
    expect(threeCutOmni.estimatedCredits).toBe(54);
    expect(threeCutOmni.creditTierGuidance.withinDailyFreeLimit).toBe(false);
    expect(threeCutOmni.creditTierGuidance.creditsPerShot).toBe(18);
    expect(threeCutOmni.creditTierGuidance.summaryKo).toContain("일일 지급량보다 4크레딧 많음");
  });

  it("handles empty projects cleanly without fabricating shots", () => {
    const pack = buildGoogleFlowProductionPack(emptyPromoProject());
    expect(pack.shots).toEqual([]);
    expect(pack.estimatedCredits).toBe(0);
    expect(pack.creditTierGuidance.withinDailyFreeLimit).toBe(true);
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
    expect(lockedPack.shots[0]?.veoPrompt).toContain(ATELIER_ART_DIRECTION_LOCK);
    expect(lockedPack.shots[0]?.veoPrompt).toContain("pine green");
    expect(lockedPack.shots[0]?.veoPrompt).toContain("oak wood");
    expect(lockedPack.shots[0]?.veoPrompt).toContain("exclude dark gothic backdrops, purple or cyan neon glow");
    expect(lockedPack.ingredients[0]?.anchorPrompt).toContain("natural cream paper light");
    expect(lockedPack.clipboardPromptText).toContain("Atelier Art Direction Lock: ON");

    const unlockedPack = buildGoogleFlowProductionPack(makeProject(2), {
      applyAtelierArtDirectionLock: false,
    });
    expect(unlockedPack.atelierArtDirectionLocked).toBe(false);
    expect(unlockedPack.shots[0]?.veoPrompt).not.toContain(ATELIER_ART_DIRECTION_LOCK);
    expect(unlockedPack.clipboardPromptText).toContain("Atelier Art Direction Lock: OFF");
  });

  it("builds a shell-safe gflow CLI command plan with auth login notice, credits list, character, storyboard batch image, and download recipes", () => {
    const trickyProject = makeProject(2, {
      title: "별빛's $(whoami)\n검객",
      voiceStudio: {
        version: 1,
        captionMode: "scene",
        speakers: [
          { id: "spk-1", name: "카엘's", gender: "male", voiceKey: "ko-kr-male-1", presetId: "calm", rate: 1, pitch: 1, volume: 1 },
        ],
        clips: [],
        pronunciations: [],
      },
    });
    const pack = buildGoogleFlowProductionPack(trickyProject, { modelPreset: "veo-lite" });
    const litePlan = buildGoogleFlowCliCommandPlan(pack, "veo-lite");

    expect(GOOGLE_FLOW_STAGE_MOOD_IMAGE).toBe("/images/atelier-flow-promo-stage.webp");
    expect(litePlan.cliVersion).toBe(GOOGLE_FLOW_CLI_VERSION);
    expect(litePlan.authProfileCount).toBeNull();
    expect(litePlan.authLoginCommand).toBe(GOOGLE_FLOW_CLI_AUTH_COMMAND);
    expect(litePlan.authNoticeKo).toContain("gflow auth login");
    expect(litePlan.paidOverageBlocked).toBe(true);
    expect(litePlan.budgetPolicyNoteKo).toContain("복사한 예시는 잔액만 조회해요.");
    expect(litePlan.budgetPolicyNoteKo).toContain(GOOGLE_FLOW_CLI_BUDGET_POLICY_KO);
    expect(litePlan.budgetPolicyNoteKo).toContain("일일 지급량 기준");
    expect(litePlan.budgetPolicyNoteKo).not.toContain("undefined");
    expect(litePlan.creditsCheckCommand).toBe("toonstudio design-tools --check flow-credits");
    expect(litePlan.characterCommand).toMatch(/^gflow character create --project 'FLOW_PROJECT_ID' --name /u);
    expect(litePlan.characterCommand).toContain("카엘'\\''s");
    expect(litePlan.storyboardBatchCommands).toHaveLength(2);
    expect(litePlan.imageCommand).toMatch(/^gflow image gen --model 'nano2' --aspect '9:16' --out '\.\/flow-renders' /u);
    expect(litePlan.imageCommand).not.toContain("\n");
    expect(litePlan.downloadCommand).toBe("gflow data download '<MEDIA_ID>' --out './flow-renders'");
    expect(litePlan.recipes.map((recipe) => recipe.id)).toEqual(["credits", "character", "image", "download"]);
    expect(litePlan.recipes.find((recipe) => recipe.id === "image")?.descriptionKo).toContain("일일 한도");
    expect(litePlan.recipes.find((recipe) => recipe.id === "download")?.descriptionKo).toContain("50cr");
    const commands = litePlan.combinedScript.split("\n").filter((line) => !line.startsWith("# "));
    expect(commands).toEqual(["toonstudio design-tools --check flow-credits"]);
    expect(litePlan.combinedScript).not.toContain("gflow credits list");
    expect(litePlan.combinedScript).toContain("# gflow auth login");
    expect(litePlan.combinedScript).toContain("toonstudio design-tools --check flow-credits");
    expect(litePlan.combinedScript).toContain("gflow character create");
    expect(litePlan.combinedScript).toContain("gflow image gen");
    expect(litePlan.combinedScript).toContain("# gflow video r2v --model 'veo-lite'");
    expect(litePlan.combinedScript).toContain("gflow data download");
    expect(litePlan.combinedScript).toContain("# gflow video upscale");
    expect(litePlan.combinedScript).not.toMatch(/veo-3\.1-(?:fast|quality)|imagen4/u);

    const omniPlan = buildGoogleFlowCliCommandPlan(pack, "omni-1-2-flash");
    expect(omniPlan.modelLabel).toBe("Omni 1.2 Flash 720p (6s)");
    expect(omniPlan.imageCommand).toContain("--model 'nano-pro'");
    expect(omniPlan.combinedScript).toContain("--model 'omni-1.2-flash'");
    expect(omniPlan.combinedScript).toContain("--resolution '720p'");
    expect(omniPlan.combinedScript).not.toMatch(/veo-3\.1-(?:fast|quality)|imagen4/u);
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
