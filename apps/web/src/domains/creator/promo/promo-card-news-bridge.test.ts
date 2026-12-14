import { describe, expect, it } from "vitest";

import {
  buildPromoCardNewsPack,
  PROMO_CARD_NEWS_COVER_HEIGHT,
  PROMO_CARD_NEWS_COVER_IMAGE,
  PROMO_CARD_NEWS_COVER_WIDTH,
  PROMO_CARD_NEWS_JSON_FILENAME,
  PROMO_CARD_NEWS_PRESETS,
  PROMO_CARD_NEWS_VERIFIED_DRAFT,
} from "./promo-card-news-bridge";
import { emptyPromoProject, type PromoPanel, type PromoProject } from "./promo-model";

const SAMPLE_PNG = "data:image/png;base64,aGVsbG8=";

function makePanel(index: number, overrides: Partial<PromoPanel> = {}): PromoPanel {
  return {
    id: `cut-${index + 1}`,
    src: SAMPLE_PNG,
    description: `컷 ${index + 1} 장면 설명`,
    caption: `대사 자막 ${index + 1}`,
    motion: "push-in",
    fit: "cover",
    weight: 1,
    ...overrides,
  };
}

function makeProject(panelCount: number, extra: Partial<PromoProject> = {}): PromoProject {
  return {
    ...emptyPromoProject(),
    title: "별빛 아틀리에 연대기",
    synopsis: "오래된 옥상 화실에서 깨어난 비밀 스케치북. 한 장의 컷이 현실의 시간을 되돌린다.",
    cta: "지금 1화 무료 보기",
    ratio: "16:9",
    seconds: 15,
    style: "mystery",
    panels: Array.from({ length: panelCount }, (_, idx) => makePanel(idx)),
    ...extra,
  };
}

describe("buildPromoCardNewsPack", () => {
  it("4장 카드뉴스와 기존 초안을 유지하면서 무료·구독 사용 요청을 계정 확인·결제 차단과 구분한다", () => {
    const project = makeProject(3, {
      panels: [
        makePanel(0, { caption: "이 그림을 지우면 내일도 사라진다" }),
        makePanel(1, { caption: "옥상 화실의 깨진 시계", description: "시간이 멈춘 화실에서 발견된 단서" }),
        makePanel(2, { foregroundSrc: SAMPLE_PNG, description: "결의를 다지는 주인공 서연" }),
      ],
      voiceStudio: {
        version: 1,
        captionMode: "scene",
        speakers: [
          { id: "spk-1", name: "서연", gender: "female", voiceKey: "ko-kr-female-1", presetId: "calm", rate: 1, pitch: 1, volume: 1 },
        ],
        clips: [
          { id: "clip-1", speakerId: "spk-1", panelId: "cut-3", text: "이번엔 내가 마지막 페이지를 바꿀 거야.", startSec: 0, durationSec: 2.4 },
        ],
        pronunciations: [],
      },
    });

    const pack = buildPromoCardNewsPack(project, {
      presetId: "ig-feed-4x5",
      hookArchetype: "cliffhanger-0to3s",
    });

    expect(PROMO_CARD_NEWS_COVER_IMAGE).toBe("/images/atelier-flow-launch-card.webp");
    expect(PROMO_CARD_NEWS_COVER_WIDTH).toBe(1280);
    expect(PROMO_CARD_NEWS_COVER_HEIGHT).toBe(720);
    expect(PROMO_CARD_NEWS_JSON_FILENAME).toBe("toonstudio-launch-card-news.json");
    expect(pack.verifiedDraft).toEqual(PROMO_CARD_NEWS_VERIFIED_DRAFT);
    expect(pack.verifiedDraft.designId).toBe("DAHc-UHbDnc");
    expect(pack.verifiedDraft.editUrl).toBe("https://www.canva.com/d/KRf3-tD3pSS9d7d");
    expect(pack.verifiedDraft.viewUrl).toBe("https://www.canva.com/d/BqmDPq28X738zrV");

    expect(pack).toMatchObject({
      requestedSpendScope: "free-or-included", billingGuardEnforced: false,
      accountVerified: false, executionMode: "manual-handoff",
    });
    expect(pack).not.toHaveProperty("paidOverageBlocked");
    expect(pack).not.toHaveProperty("additionalPaidBillingKrw");
    expect(pack.usagePolicyKo).toContain("무료·구독 포함 범위만 사용 요청");
    expect(pack.preset).toEqual(PROMO_CARD_NEWS_PRESETS["ig-feed-4x5"]);
    expect(pack.preset.width).toBe(1080);
    expect(pack.preset.height).toBe(1350);

    expect(pack.slides).toHaveLength(4);
    expect(pack.slides.map((slide) => slide.role)).toEqual([
      "cover-hook",
      "conflict-turn",
      "character-appeal",
      "launch-cta",
    ]);
    expect(pack.slides[0]?.headline).toContain("이 그림을 지우면 내일도 사라진다");
    expect(pack.slides[1]?.body).toContain("시간이 멈춘 화실에서 발견된 단서");
    expect(pack.slides[2]?.headline).toContain("서연");
    expect(pack.slides[2]?.body).toContain("이번엔 내가 마지막 페이지를 바꿀 거야.");
    expect(pack.slides[3]?.headline).toBe("지금 1화 무료 보기");

    const parsedJson = JSON.parse(pack.serializedJson) as typeof pack.transferPayload;
    expect(parsedJson).toMatchObject({
      requestedSpendScope: "free-or-included", billingGuardEnforced: false,
      accountVerified: false, executionMode: "manual-handoff",
    });
    expect(parsedJson).not.toHaveProperty("paidOverageBlocked");
    expect(parsedJson).not.toHaveProperty("additionalPaidBillingKrw");
    expect(parsedJson.cards).toHaveLength(4);
    expect(parsedJson.verifiedDraft.designId).toBe("DAHc-UHbDnc");

    expect(pack.slidesAndDocsBriefText).toContain("GOOGLE SLIDES 4장 슬라이드 아웃라인");
    expect(pack.slidesAndDocsBriefText).toContain("GOOGLE DOCS SNS 업로드 본문 초안");
    expect(pack.slidesAndDocsBriefText).toContain("1080×1350");
    expect(pack.slidesAndDocsBriefText).toContain("#미스터리웹툰");
    expect(pack.slidesAndDocsBriefText).toContain("사용 요청 정책: 무료·구독 포함 범위만 사용 요청");
    expect(pack.slidesAndDocsBriefText).toContain("외부 계정 확인·결제 차단은 적용하지 않아요");
    expect(pack.slidesAndDocsBriefText).not.toContain("추가 결제 ₩0 차단");
  });

  it("supports reels/shorts 1080x1920 preset and character-voice-tease hook framing", () => {
    const project = makeProject(1, {
      ratio: "9:16",
      voiceStudio: {
        version: 1,
        captionMode: "scene",
        speakers: [
          { id: "spk-1", name: "도윤", gender: "male", voiceKey: "ko-kr-male-1", presetId: "calm", rate: 1, pitch: 1, volume: 1 },
        ],
        clips: [
          { id: "clip-1", speakerId: "spk-1", panelId: "cut-1", text: "오늘 밤, 그 문을 열어야만 해.", startSec: 0, durationSec: 2 },
        ],
        pronunciations: [],
      },
    });

    const pack = buildPromoCardNewsPack(project, {
      hookArchetype: "character-voice-tease",
    });

    expect(pack.preset.id).toBe("reels-shorts-9x16");
    expect(pack.preset.width).toBe(1080);
    expect(pack.preset.height).toBe(1920);
    expect(pack.slides[0]?.headline).toBe("\"오늘 밤, 그 문을 열어야만 해.\"");
  });

  it("handles empty projects without panels by falling back to atelier cover art cleanly", () => {
    const pack = buildPromoCardNewsPack(emptyPromoProject());
    expect(pack.slides).toHaveLength(4);
    expect(pack.slides[0]?.previewImageSrc).toBe(PROMO_CARD_NEWS_COVER_IMAGE);
    expect(pack.slides[0]?.usesAtelierCoverBackdrop).toBe(true);
    expect(pack.slides[3]?.headline).toBe("지금 첫 화를 만나보세요");
  });
});
