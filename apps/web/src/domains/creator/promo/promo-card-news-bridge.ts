import { PROMO_STYLE_LABELS, type PromoPanel, type PromoProject, type PromoStyle } from "./promo-model";
import type { PromoHookArchetypeId } from "./studio-promo-csv";

export const PROMO_CARD_NEWS_COVER_IMAGE = "/images/atelier-flow-launch-card.webp";
export const PROMO_CARD_NEWS_COVER_WIDTH = 1280;
export const PROMO_CARD_NEWS_COVER_HEIGHT = 720;
export const PROMO_CARD_NEWS_JSON_FILENAME = "toonstudio-launch-card-news.json";

export const PROMO_CARD_NEWS_VERIFIED_DRAFT = Object.freeze({
  designId: "DAHc-UHbDnc",
  title: "ToonStudio 아틀리에 런칭 카드뉴스 초안",
  editUrl: "https://www.canva.com/d/KRf3-tD3pSS9d7d",
  viewUrl: "https://www.canva.com/d/BqmDPq28X738zrV",
});

export const PROMO_CARD_NEWS_USAGE_POLICY = Object.freeze({
  requestedSpendScope: "free-or-included" as const,
  billingGuardEnforced: false as const,
  accountVerified: false as const,
  executionMode: "manual-handoff" as const,
  usagePolicyKo: "무료·구독 포함 범위만 사용 요청 · 외부 계정 확인·결제 차단은 적용하지 않아요. 사용 전 Canva·Google에서 비용을 확인하세요.",
  usagePolicyEn: "Request free or included resources only. External accounts are not verified and billing is not blocked. Check costs in Canva or Google before use.",
});
export type PromoCardNewsUsagePolicy = typeof PROMO_CARD_NEWS_USAGE_POLICY;

export type PromoCardNewsPresetId = "ig-feed-4x5" | "reels-shorts-9x16";
export type PromoCardNewsSlideRole = "cover-hook" | "conflict-turn" | "character-appeal" | "launch-cta";

export interface PromoCardNewsRatioSpec {
  readonly id: PromoCardNewsPresetId;
  readonly width: 1080;
  readonly height: 1350 | 1920;
  readonly ratio: "4:5" | "9:16";
  readonly labelKo: string;
  readonly shortLabelKo: string;
  readonly platformHintKo: string;
}

export const PROMO_CARD_NEWS_PRESETS: Readonly<Record<PromoCardNewsPresetId, PromoCardNewsRatioSpec>> = Object.freeze({
  "ig-feed-4x5": Object.freeze({
    id: "ig-feed-4x5", width: 1080, height: 1350, ratio: "4:5",
    labelKo: "인스타 피드 (1080×1350)", shortLabelKo: "피드 1080×1350",
    platformHintKo: "인스타그램 4:5 세로 캐러셀 피드 최적화",
  }),
  "reels-shorts-9x16": Object.freeze({
    id: "reels-shorts-9x16", width: 1080, height: 1920, ratio: "9:16",
    labelKo: "릴스·쇼츠 (1080×1920)", shortLabelKo: "릴스·쇼츠 1080×1920",
    platformHintKo: "9:16 릴스·쇼츠 커버 및 스토리 연속 카드",
  }),
});

export interface PromoCardNewsSlide {
  readonly slideNumber: 1 | 2 | 3 | 4;
  readonly role: PromoCardNewsSlideRole;
  readonly roleLabelKo: string;
  readonly kicker: string;
  readonly headline: string;
  readonly body: string;
  readonly captionLine: string;
  readonly visualCue: string;
  readonly sourcePanelId: string | null;
  readonly previewImageSrc: string;
  readonly usesAtelierCoverBackdrop: boolean;
}

export interface PromoCardNewsTransferPayload extends PromoCardNewsUsagePolicy {
  readonly version: 1;
  readonly targetFormat: "launch-card-news-4cut";
  readonly verifiedDraft: typeof PROMO_CARD_NEWS_VERIFIED_DRAFT;
  readonly preset: PromoCardNewsRatioSpec;
  readonly workTitle: string;
  readonly style: PromoStyle;
  readonly hookArchetype: PromoHookArchetypeId;
  readonly brandColor: string;
  readonly brandText: string;
  readonly atelierCoverBackdropUrl: string;
  readonly cards: readonly {
    readonly slideNumber: 1 | 2 | 3 | 4;
    readonly role: PromoCardNewsSlideRole;
    readonly roleLabelKo: string;
    readonly headline: string;
    readonly body: string;
    readonly captionLine: string;
    readonly visualCue: string;
    readonly sourcePanelId: string | null;
  }[];
}

export interface PromoCardNewsPack extends PromoCardNewsUsagePolicy {
  readonly preset: PromoCardNewsRatioSpec;
  readonly workTitle: string;
  readonly styleLabelKo: string;
  readonly hookLabelKo: string;
  readonly brandColor: string;
  readonly brandText: string;
  readonly verifiedDraft: typeof PROMO_CARD_NEWS_VERIFIED_DRAFT;
  readonly slides: readonly PromoCardNewsSlide[];
  readonly hashtags: readonly string[];
  readonly transferPayload: PromoCardNewsTransferPayload;
  readonly serializedJson: string;
  readonly slidesAndDocsBriefText: string;
}

export interface PromoCardNewsOptions {
  readonly presetId?: PromoCardNewsPresetId;
  readonly hookArchetype?: PromoHookArchetypeId;
}

const HOOK_CARD_META: Record<PromoHookArchetypeId, { labelKo: string; leadPrefix: string; coverCue: string }> = {
  "cliffhanger-0to3s": {
    labelKo: "클리프행어 결말 선공개 훅",
    leadPrefix: "첫 장면부터 눈을 뗄 수 없는 반전",
    coverCue: "강렬한 시선 고정 클로즈업과 짧은 질문 카피를 상단에 배치",
  },
  "worldview-lore-reveal": {
    labelKo: "세계관·로어 시네마틱 타이틀 훅",
    leadPrefix: "단 하나의 세계가 열리는 순간",
    coverCue: "넓은 배경 일러스트 위로 작품 타이틀과 세계관 한 줄 배치",
  },
  "character-voice-tease": {
    labelKo: "주인공 결정적 대사·독백 훅",
    leadPrefix: "주인공의 한마디로 시작하는 이야기",
    coverCue: "인물 표정 컷 옆에 핵심 대사를 큰 따옴표로 강조 배치",
  },
  "action-beat-drop": {
    labelKo: "BGM 비트 드롭 & 고속 컷 전환",
    leadPrefix: "리듬을 가르는 단 한 번의 격돌",
    coverCue: "사선 구도와 굵은 액션 헤드라인으로 1초 시선 집중",
  },
};

const STYLE_HASHTAG: Record<PromoStyle, string> = {
  cinematic: "#시네마틱웹툰",
  romance: "#로맨스웹툰",
  action: "#액션웹툰",
  mystery: "#미스터리웹툰",
};

function cleanLine(value: string | undefined, maxChars: number): string {
  const collapsed = (value ?? "").replace(/\s+/gu, " ").trim();
  if (collapsed.length <= maxChars) return collapsed;
  return `${collapsed.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function splitSynopsisParts(synopsis: string): readonly string[] {
  return synopsis
    .split(/[.!?。\n]+/u)
    .map((part) => cleanLine(part, 88))
    .filter(Boolean);
}

function pickPanel(panels: readonly PromoPanel[], index: number): PromoPanel | null {
  return panels[index] ?? panels[panels.length - 1] ?? null;
}

function buildSlidesAndDocsBrief(
  workTitle: string,
  preset: PromoCardNewsRatioSpec,
  styleLabelKo: string,
  hookLabelKo: string,
  slides: readonly PromoCardNewsSlide[],
  hashtags: readonly string[],
  ctaText: string,
): string {
  const lines: string[] = [
    "=== TOONSTUDIO 4컷 런칭 카드뉴스 · GOOGLE SLIDES & DOCS 카피 브리프 ===",
    `작품명: ${workTitle} | 분위기: ${styleLabelKo} | 훅 연출: ${hookLabelKo}`,
    `규격: ${preset.labelKo} (${preset.width}×${preset.height}px) | 사용 요청 정책: ${PROMO_CARD_NEWS_USAGE_POLICY.usagePolicyKo}`,
    `검증된 디자인 초안: ${PROMO_CARD_NEWS_VERIFIED_DRAFT.title} (${PROMO_CARD_NEWS_VERIFIED_DRAFT.designId})`,
    `편집 링크: ${PROMO_CARD_NEWS_VERIFIED_DRAFT.editUrl}`,
    "",
    "[GOOGLE SLIDES 4장 슬라이드 아웃라인]",
    ...slides.flatMap((slide) => [
      `Slide ${slide.slideNumber} — ${slide.roleLabelKo}`,
      `  • Kicker: ${slide.kicker}`,
      `  • Headline: ${slide.headline}`,
      `  • Body: ${slide.body}`,
      `  • Caption: ${slide.captionLine}`,
      `  • Visual Note: ${slide.visualCue}`,
    ]),
    "",
    "[GOOGLE DOCS SNS 업로드 본문 초안]",
    `${workTitle} — ${slides[0]?.headline ?? workTitle}`,
    `${slides[1]?.body ?? ""}`,
    `${slides[2]?.captionLine ?? ""}`,
    `👉 ${ctaText}`,
    hashtags.join(" "),
  ];
  return lines.join("\n");
}

export function buildPromoCardNewsPack(
  project: PromoProject,
  options: PromoCardNewsOptions = {},
): PromoCardNewsPack {
  const presetId: PromoCardNewsPresetId = options.presetId ?? (project.ratio === "9:16" ? "reels-shorts-9x16" : "ig-feed-4x5");
  const preset = PROMO_CARD_NEWS_PRESETS[presetId];
  const hookArchetype: PromoHookArchetypeId = options.hookArchetype ?? "cliffhanger-0to3s";
  const hookMeta = HOOK_CARD_META[hookArchetype];
  const styleLabelKo = PROMO_STYLE_LABELS[project.style];
  const workTitle = cleanLine(project.title, 60) || "나의 웹툰";
  const ctaText = cleanLine(project.cta, 64) || "지금 첫 화를 만나보세요";
  const brandColor = project.presentation?.brandColor ?? "#2f5d50";
  const brandText = cleanLine(project.presentation?.brandText, 40) || "TOONSTUDIO";
  const synopsisParts = splitSynopsisParts(project.synopsis);

  const panel1 = pickPanel(project.panels, 0);
  const panel2 = pickPanel(project.panels, 1);
  const panel3 = pickPanel(project.panels, 2);
  const panel4 = pickPanel(project.panels, 3) ?? panel3 ?? panel1;

  const firstSpeaker = project.voiceStudio?.speakers[0];
  const firstVoiceClip = project.voiceStudio?.clips[0];
  const speakerName = cleanLine(firstSpeaker?.name, 24);
  const voiceLine = cleanLine(firstVoiceClip?.text, 72);

  const slide1Headline = cleanLine(
    hookArchetype === "character-voice-tease" && voiceLine
      ? `"${voiceLine}"`
      : panel1?.caption || synopsisParts[0] || `${workTitle} — ${hookMeta.leadPrefix}`,
    54,
  );
  const slide1Body = cleanLine(
    panel1?.description || synopsisParts[0] || `${styleLabelKo} 신작 웹툰 '${workTitle}' 런칭 첫 화 공개`,
    96,
  );

  const slide2Headline = cleanLine(
    panel2?.caption || synopsisParts[1] || "예고 없이 뒤바뀐 선택의 순간",
    54,
  );
  const slide2Body = cleanLine(
    panel2?.description || synopsisParts[1] || synopsisParts[0] || `${workTitle}의 핵심 갈등이 시작되는 전환 장면을 담아요.`,
    96,
  );

  const slide3Headline = cleanLine(
    speakerName
      ? `${speakerName}의 멈출 수 없는 선택`
      : panel3?.caption || "인물의 매력이 폭발하는 한 컷",
    54,
  );
  const slide3Body = cleanLine(
    voiceLine
      ? `"${voiceLine}"`
      : panel3?.description || `${speakerName || "주인공"}의 표정과 개성이 살아나는 대표 장면으로 독자 몰입을 높여요.`,
    96,
  );

  const slide4Headline = cleanLine(ctaText, 54);
  const slide4Body = cleanLine(
    `${workTitle} · ${styleLabelKo} 신작 — 지금 바로 1화를 감상하고 다음 화 알림을 켜 보세요.`,
    96,
  );

  const slides: readonly PromoCardNewsSlide[] = [
    {
      slideNumber: 1,
      role: "cover-hook",
      roleLabelKo: "1장 · 표지 훅",
      kicker: `${workTitle} · ${styleLabelKo}`,
      headline: slide1Headline,
      body: slide1Body,
      captionLine: cleanLine(panel1?.caption || hookMeta.labelKo, 48),
      visualCue: cleanLine(`${hookMeta.coverCue} (기본 표지: 아틀리에 런칭 카드 일러스트)`, 90),
      sourcePanelId: panel1?.id ?? null,
      previewImageSrc: panel1?.src || PROMO_CARD_NEWS_COVER_IMAGE,
      usesAtelierCoverBackdrop: true,
    },
    {
      slideNumber: 2,
      role: "conflict-turn",
      roleLabelKo: "2장 · 갈등·전환",
      kicker: "전개 · 핵심 갈등",
      headline: slide2Headline,
      body: slide2Body,
      captionLine: cleanLine(panel2?.caption || "사건이 본격화되는 전환 컷", 48),
      visualCue: cleanLine(panel2 ? "2번 컷 중심 크롭 + 말풍선 대비 강조" : "줄거리 전환 문장 중심 타이포 카드", 90),
      sourcePanelId: panel2?.id ?? null,
      previewImageSrc: panel2?.src || PROMO_CARD_NEWS_COVER_IMAGE,
      usesAtelierCoverBackdrop: !panel2?.src,
    },
    {
      slideNumber: 3,
      role: "character-appeal",
      roleLabelKo: "3장 · 인물 매력",
      kicker: speakerName ? `인물 · ${speakerName}` : "인물 · 캐릭터 매력",
      headline: slide3Headline,
      body: slide3Body,
      captionLine: cleanLine(voiceLine ? `${speakerName || "주인공"} 대사 티저` : panel3?.caption || "캐릭터 클로즈업 포인트", 48),
      visualCue: cleanLine(panel3?.foregroundSrc ? "전경 캐릭터 레이어 확대 + 대사 인용 배치" : "인물 상반신 크롭 + 여백 대사 카드", 90),
      sourcePanelId: panel3?.id ?? null,
      previewImageSrc: panel3?.foregroundSrc || panel3?.src || PROMO_CARD_NEWS_COVER_IMAGE,
      usesAtelierCoverBackdrop: !(panel3?.foregroundSrc || panel3?.src),
    },
    {
      slideNumber: 4,
      role: "launch-cta",
      roleLabelKo: "4장 · 연재 CTA",
      kicker: brandText,
      headline: slide4Headline,
      body: slide4Body,
      captionLine: cleanLine(`${workTitle} · 무료 감상 바로가기`, 48),
      visualCue: "하단 브랜드 컬러 배지 + 연재 링크 안내 카드",
      sourcePanelId: panel4?.id ?? null,
      previewImageSrc: panel4?.src || PROMO_CARD_NEWS_COVER_IMAGE,
      usesAtelierCoverBackdrop: !panel4?.src,
    },
  ];

  const hashtags = ["#툰스튜디오", "#웹툰추천", "#신작런칭", STYLE_HASHTAG[project.style]] as const;

  const transferPayload: PromoCardNewsTransferPayload = {
    version: 1,
    targetFormat: "launch-card-news-4cut",
    ...PROMO_CARD_NEWS_USAGE_POLICY,
    verifiedDraft: PROMO_CARD_NEWS_VERIFIED_DRAFT,
    preset,
    workTitle,
    style: project.style,
    hookArchetype,
    brandColor,
    brandText,
    atelierCoverBackdropUrl: PROMO_CARD_NEWS_COVER_IMAGE,
    cards: slides.map((slide) => ({
      slideNumber: slide.slideNumber,
      role: slide.role,
      roleLabelKo: slide.roleLabelKo,
      headline: slide.headline,
      body: slide.body,
      captionLine: slide.captionLine,
      visualCue: slide.visualCue,
      sourcePanelId: slide.sourcePanelId,
    })),
  };

  const serializedJson = JSON.stringify(transferPayload, null, 2);
  const slidesAndDocsBriefText = buildSlidesAndDocsBrief(
    workTitle,
    preset,
    styleLabelKo,
    hookMeta.labelKo,
    slides,
    hashtags,
    ctaText,
  );

  return {
    preset,
    workTitle,
    styleLabelKo,
    hookLabelKo: hookMeta.labelKo,
    brandColor,
    brandText,
    ...PROMO_CARD_NEWS_USAGE_POLICY,
    verifiedDraft: PROMO_CARD_NEWS_VERIFIED_DRAFT,
    slides,
    hashtags,
    transferPayload,
    serializedJson,
    slidesAndDocsBriefText,
  };
}
