import { describe, expect, it } from "vitest";

import {
  CHARACTER_TRAINING_NOTICES,
  canTransitionCharacterTraining,
  characterTrainingReadyGate,
  estimateCharacterTrainingCost,
} from "./character-model-training";
import {
  canTransitionExternalPublish,
  createDryRunOnlyAdapter,
  validateExternalPublishDraft,
} from "./external-publish";
import {
  formatShotDuration,
  frameAnimationDurationSeconds,
  onionSkinFrameIds,
  validateFrameAnimationTimeline,
} from "./frame-animation";
import { HIGH_COST_FOUNDATION_MODULES } from "./foundations-index";
import { poseScanConfirmGate, validatePoseScanDraft } from "./pose-scanner";
import { PRINT_SPECS, buildPrintSubmissionPackage, requiredPrintPixels } from "./print-intake";
import {
  canTransitionSerialEpisode,
  serialEpisodePublishGate,
  sortScheduledEpisodes,
  type SerialEpisode,
  type SerialWork,
} from "./serial-platform";
import { planShortformConversion, shortformCaptionBand } from "./shortform-conversion";
import {
  SUBSCRIPTION_PLAN_TIERS,
  decideMaterialAccess,
  licenseCoversUse,
  type SubscriptionMaterial,
} from "./subscription-material-market";

describe("캐릭터 모델 학습 기반", () => {
  const dataset = {
    characterId: "c1",
    identityAnchorId: "anchor-1",
    imageCount: 20,
    rightsDeclared: true,
    includesRealPerson: false,
    realPersonConsent: false,
  };

  it("자격과 고지를 모두 충족해야 ready다", () => {
    expect(characterTrainingReadyGate({ dataset, acknowledged: CHARACTER_TRAINING_NOTICES }).ready).toBe(true);
    const missing = characterTrainingReadyGate({ dataset, acknowledged: [] });
    expect(missing.ready).toBe(false);
    expect(missing.blockers).toContain("notices-not-acknowledged");
    const noAnchor = characterTrainingReadyGate({
      dataset: { ...dataset, identityAnchorId: null, imageCount: 3 },
      acknowledged: CHARACTER_TRAINING_NOTICES,
    });
    expect(noAnchor.blockers).toEqual(expect.arrayContaining(["missing-identity-anchor", "too-few-images"]));
  });

  it("비용은 추정치로 표기하고 상태 전이는 순서를 지킨다", () => {
    const estimate = estimateCharacterTrainingCost({ imageCount: 20 });
    expect(estimate.kind).toBe("estimate");
    expect(estimate.credits).toBeGreaterThan(0);
    expect(canTransitionCharacterTraining("draft", "queued")).toBe(false);
    expect(canTransitionCharacterTraining("ready", "queued")).toBe(true);
    expect(canTransitionCharacterTraining("completed", "draft")).toBe(false);
  });
});

describe("포즈 스캐너 기반", () => {
  const draft = {
    landmarks: ["neck", "left-shoulder", "right-shoulder", "left-hip", "right-hip"].map((joint) => ({
      joint,
      x: 0.5,
      y: 0.5,
      confidence: 0.9,
    })),
    uploadedToServer: true,
    capturedAt: "2026-12-16T00:00:00Z",
  };

  it("핵심 관절이 있어야 확정할 수 있다", () => {
    expect(validatePoseScanDraft(draft).usable).toBe(true);
    expect(poseScanConfirmGate({ state: "preview", draft, kind: "body" }).confirmable).toBe(true);
    expect(poseScanConfirmGate({ state: "capturing", draft, kind: "body" }).confirmable).toBe(false);
    expect(poseScanConfirmGate({ state: "preview", draft, kind: "hand" }).reason).toBe("hand-side-required");
    const broken = { ...draft, landmarks: draft.landmarks.slice(1) };
    expect(validatePoseScanDraft(broken).missingCoreJoints).toContain("neck");
  });
});

describe("구독 소재 마켓 기반", () => {
  const material: SubscriptionMaterial = {
    id: "m1",
    licenseScope: "commercial",
    includedInSubscription: true,
    priceKrw: null,
    rightsHolder: "creator",
  };

  it("요금 정본을 쓰고 무료 모드에서는 구독 소재를 열지 않는다", () => {
    expect(SUBSCRIPTION_PLAN_TIERS.map((tier) => tier.monthlyKrw)).toEqual([9900, 29000, 79000, 990000]);
    expect(
      decideMaterialAccess(material, { planTierId: "personal", billingMode: "free", ownedMaterialIds: [], downloadsThisMonth: 0 }),
    ).toEqual({ allowed: false, reason: "billing-not-open" });
    expect(
      decideMaterialAccess(material, { planTierId: "personal", billingMode: "paid", ownedMaterialIds: [], downloadsThisMonth: 0 }),
    ).toEqual({ allowed: true, via: "subscription" });
    expect(
      decideMaterialAccess(material, { planTierId: "personal", billingMode: "paid", ownedMaterialIds: [], downloadsThisMonth: 100 }),
    ).toEqual({ allowed: false, reason: "download-limit-reached" });
    expect(material.priceKrw).toBeNull();
  });

  it("라이선스 범위가 사용 목적을 덮는지 판정한다", () => {
    expect(licenseCoversUse("personal", "commercial-work")).toBe(false);
    expect(licenseCoversUse("commercial", "commercial-work")).toBe(true);
    expect(licenseCoversUse("commercial", "redistribute")).toBe(false);
  });
});

describe("연재 플랫폼 기반", () => {
  const work: SerialWork = {
    id: "w1",
    title: "작품",
    genres: ["판타지"],
    synopsis: "충분히 긴 작품 소개 문장입니다. 스무 자를 넘깁니다.",
    ageRating: "all",
    state: "published",
  };
  const episode: SerialEpisode = {
    id: "e1",
    workId: "w1",
    number: 1,
    title: "1화",
    state: "draft",
    scheduledAt: null,
    imageCount: 30,
  };

  it("연령 등급과 규격을 충족해야 회차를 공개할 수 있다", () => {
    expect(serialEpisodePublishGate({ work, episode, nowIso: "2026-12-16T00:00:00Z" }).publishable).toBe(true);
    const blocked = serialEpisodePublishGate({
      work: { ...work, ageRating: null, genres: ["a", "b", "c"] },
      episode: { ...episode, imageCount: 0 },
      nowIso: "2026-12-16T00:00:00Z",
    });
    expect(blocked.blockers).toEqual(
      expect.arrayContaining(["age-rating-missing", "too-many-genres", "episode-images-missing"]),
    );
  });

  it("예약 목록은 공개 순서대로 정렬된다", () => {
    const scheduled = (id: string, number: number, at: string): SerialEpisode => ({
      ...episode,
      id,
      number,
      state: "scheduled",
      scheduledAt: at,
    });
    const sorted = sortScheduledEpisodes([
      scheduled("e3", 3, "2026-12-20T00:00:00Z"),
      scheduled("e2", 2, "2026-12-18T00:00:00Z"),
      episode,
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["e2", "e3"]);
    expect(canTransitionSerialEpisode("published", "scheduled")).toBe(false);
  });
});

describe("인쇄 입고 기반", () => {
  it("규격 픽셀과 검수 이슈를 수치로 돌려준다", () => {
    const spec = PRINT_SPECS[0];
    if (!spec) throw new Error("spec missing");
    const required = requiredPrintPixels(spec);
    expect(required.width).toBeGreaterThan(2000);
    const good = buildPrintSubmissionPackage(spec, [
      { pageNumber: 1, widthPx: required.width, heightPx: required.height, dpi: 350, colorMode: "cmyk", hasBleed: true },
    ]);
    expect(good.submittable).toBe(true);
    const bad = buildPrintSubmissionPackage(spec, [
      { pageNumber: 1, widthPx: 800, heightPx: 1000, dpi: 72, colorMode: "rgb", hasBleed: false },
    ]);
    expect(bad.submittable).toBe(false);
    expect(bad.issues.map((issue) => issue.kind)).toEqual(
      expect.arrayContaining(["dpi-too-low", "color-mode-mismatch", "bleed-missing", "page-size-mismatch"]),
    );
  });
});

describe("프레임 애니메이션 기반", () => {
  const timeline = {
    fps: 12 as const,
    frames: [
      { id: "f1", holdFrames: 12, cameraMove: "static" as const, note: "" },
      { id: "f2", holdFrames: 6, cameraMove: "pan-left" as const, note: "" },
      { id: "f3", holdFrames: 6, cameraMove: "zoom-in" as const, note: "" },
    ],
  };

  it("길이와 어니언 스킨을 계산한다", () => {
    expect(frameAnimationDurationSeconds(timeline)).toBe(2);
    expect(formatShotDuration(125)).toBe("2:05");
    expect(onionSkinFrameIds(timeline, "f2")).toEqual({ before: ["f1"], after: ["f3"] });
    expect(validateFrameAnimationTimeline(timeline).valid).toBe(true);
    expect(validateFrameAnimationTimeline({ fps: 12, frames: [] }).valid).toBe(false);
  });
});

describe("숏폼 변환 기반", () => {
  it("컷별 잘림 비율과 총 길이를 계획한다", () => {
    const plan = planShortformConversion([
      { id: "c1", widthPx: 800, heightPx: 1200, hasDialogue: true },
      { id: "c2", widthPx: 1600, heightPx: 900, hasDialogue: false },
    ]);
    expect(plan.targetWidthPx).toBe(1080);
    expect(plan.items[0]?.captionRequired).toBe(true);
    expect(plan.items[1]?.croppedWidthRatio).toBeGreaterThan(0.5);
    expect(plan.totalDurationSeconds).toBe(6.5);
    expect(plan.overTargetDuration).toBe(false);
    const band = shortformCaptionBand(plan);
    expect(band.bottomPx).toBeLessThan(1920);
    expect(band.topPx).toBeGreaterThan(0);
  });
});

describe("외부 게시 연동 기반", () => {
  const target = {
    id: "t1",
    kind: "social" as const,
    label: "외부 채널",
    connected: false,
    maxImagesPerPost: 10,
    maxCaptionLength: 100,
  };

  it("연결 전에는 드라이런에서 막히고 승인 없이 게시로 갈 수 없다", () => {
    const draft = { title: "제목", caption: "설명", imageCount: 5, scheduledAt: null };
    expect(validateExternalPublishDraft(target, draft).blockers).toContain("target-not-connected");
    const adapter = createDryRunOnlyAdapter({ ...target, connected: true });
    expect(adapter.dryRun(draft).ready).toBe(true);
    expect(canTransitionExternalPublish("validated", "publishing")).toBe(false);
    expect(canTransitionExternalPublish("awaiting-approval", "publishing")).toBe(true);
  });

  it("기반 모듈 목록이 여덟 개다", () => {
    expect(HIGH_COST_FOUNDATION_MODULES).toHaveLength(8);
  });
});
