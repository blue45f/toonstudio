/**
 * 기술·기능 소개 페이지의 내려받기 문서 원본.
 *
 * 각 빌더는 화면이 이미 쓰는 데이터(기능 카탈로그·경쟁 비교·작업실
 * 둘러보기·기술 쇼케이스·기술 도감)를 그대로 DownloadDocument로 옮긴다.
 * 화면과 파일이 어긋나지 않도록, 화면에 없는 수치는 여기에 새로 적지
 * 않고 아래에 적힌 사업계획서 최종 제출본(2026-11-30 멘토 검토) 수치만
 * 쓴다. 검증 목표는 결과와 구분해 "목표"로만 적는다.
 */

import type { DownloadDocument, DownloadDocumentSection } from "./document-download";
import {
  CAPABILITY_STATUS_META,
  COMPARISON_AXES,
  COMPARISON_SNAPSHOT_DATE,
  COMPETITOR_PROFILES,
  CURRENT_VS_TARGET_BOUNDARIES,
  DECISION_SCENARIOS,
  countComparisonCriteria,
  getCompetitorProfile,
  type BilingualCopy,
} from "./competitor-comparison-data";
import {
  FEATURE_OVERVIEW_CATALOG_PLATFORM_COUNT,
  FEATURE_OVERVIEW_CATALOG_SNAPSHOT_DATE,
  FEATURE_OVERVIEW_CATALOG_TITLES,
  FEATURE_OVERVIEW_CATALOG_WEBNOVEL_TITLES,
  FEATURE_OVERVIEW_CATALOG_WEBTOON_TITLES,
  FEATURE_OVERVIEW_CATEGORIES,
  FEATURE_OVERVIEW_PLATFORM_COUNT,
  type FeatureOverviewText,
} from "./features-overview-data";
import { ENGINEERING_ATLAS_WEB_PLATFORM_MEDIA } from "../legal/public/engineering-atlas-web-platform-media";
import {
  AI_HARNESS_PILLARS,
  NEXTGEN_CHROME_API_SPECS,
  REMOTION_PIPELINE_STEPS,
  TECH_ARCHITECTURE_CARDS,
} from "../showcase/public/modern-tech-showcase-data";
import { STUDIO_DEPTH_LINKS, STUDIO_REGIONS, STUDIO_SUPPORT_TILES } from "./studio-tour-content";
import { WORKFLOW_STAGES } from "./public/workflow-stages";
import {
  BG3D_ASSET_INVENTORY,
  BG3D_ASSET_INVENTORY_EN,
} from "../../shared/lib/bg3d-asset-inventory-figures";

export type TechnicalDocumentLocale = "ko" | "en";

function pick(copy: BilingualCopy | FeatureOverviewText, locale: TechnicalDocumentLocale): string {
  return locale === "ko" ? copy.ko : copy.en;
}

function pickText(copy: { ko: string; en: string }, locale: TechnicalDocumentLocale): string {
  return locale === "ko" ? copy.ko : copy.en;
}

/** 사업계획서 최종 제출본(2026-11-30 멘토 검토) 기준. 부가세 제외. */
const BUSINESS_PLAN_FACTS = {
  ko: {
    positioning: "포지셔닝: 클립스튜디오와 공존하며, 올인원으로 간다.",
    pricing:
      "요금제(부가세 제외, 과금은 2027년 6월부터): 개인 9,900원/월(20GB), 팀 5석 29,000원/월(80GB), 팀 15석 79,000원/월(250GB), 제작사 990,000원/월(2년차).",
    product:
      `제품 규모(${BG3D_ASSET_INVENTORY.measuredDate} 현 HEAD 실측, theme-packs.json totals 기준): 테마팩 ${BG3D_ASSET_INVENTORY.themePackCount}종, 배치 가능 배경 에셋 ${BG3D_ASSET_INVENTORY.placeableAssetCount.toLocaleString("ko-KR")}개.`,
    validation:
      "검증 목표(결과가 아님): 작가 5,000명, MAU 20,000명, 작품 1,000편, 구독자 1,000명. 매출 목표: 2년차 3.35억 원, 3년차 12.70억 원, 4년차 28.90억 원.",
    solo: "운영 주체: 1인 예비창업자 김희준 (팀 없음, 사업자 등록 없음).",
  },
  en: {
    positioning: "Positioning: coexist with Clip Studio, go all-in-one.",
    pricing:
      "Pricing (VAT excluded, billing from June 2027): Personal KRW 9,900/month (20GB), Team 5 seats KRW 29,000/month (80GB), Team 15 seats KRW 79,000/month (250GB), Studio KRW 990,000/month (year 2).",
    product:
      `Product scale (measured on current HEAD ${BG3D_ASSET_INVENTORY.measuredDate}, theme-packs.json totals): ${BG3D_ASSET_INVENTORY_EN}.`,
    validation:
      "Validation goals (not results): 5,000 writers, 20,000 MAU, 1,000 works, 1,000 subscribers. Revenue goals: year 2 KRW 335M, year 3 KRW 1.27B, year 4 KRW 2.89B.",
    solo: "Operator: solo pre-founder Kim Heejun (no team, no business registration).",
  },
} as const;

function businessPlanSection(locale: TechnicalDocumentLocale): DownloadDocumentSection {
  const facts = BUSINESS_PLAN_FACTS[locale];
  return {
    id: "business-plan-basis",
    eyebrow: locale === "ko" ? "사업계획서 기준" : "BUSINESS PLAN BASIS",
    title: locale === "ko" ? "사업계획서 최종 제출본 기준" : "Final submitted business plan",
    paragraphs: [facts.positioning, facts.pricing, facts.product, facts.validation, facts.solo],
    bullets: [],
    tables: [],
    note:
      locale === "ko"
        ? "이 절의 요금·검증 목표 수치는 2026-11-30 멘토 검토를 거친 최종 제출본 기준이며, 제품 규모는 2026-12-10 현 HEAD 실측(theme-packs.json totals)이다. 검증 목표는 달성 결과가 아니다."
        : "Pricing and validation goals in this section follow the final submitted business plan (mentor-reviewed 2026-11-30); product scale is measured on current HEAD 2026-12-10 (theme-packs.json totals). Validation goals are not achieved results.",
  };
}

/* ------------------------------------------------------------------ */
/* 기능 지도 (/features)                                                */
/* ------------------------------------------------------------------ */

export function buildFeaturesOverviewDocument(
  locale: TechnicalDocumentLocale,
): DownloadDocument {
  const sections: DownloadDocumentSection[] = [
    {
      id: "overview",
      eyebrow: "TOONSTUDIO FEATURES",
      title: locale === "ko" ? "기능 지도 한눈에 보기" : "Features at a glance",
      lead:
        locale === "ko"
          ? "기획과 스토리부터 2D 작화, 3D 배경, AI 보조, 제작 관리, 작품 발견과 커뮤니티까지 — 웹툰 한 편이 독자에게 닿는 흐름을 영역별로 정리한 지도다."
          : "From planning and story to drawing, 3D, AI, production, discovery and community — the whole journey of a webtoon, from first idea to readers.",
      paragraphs: [
        locale === "ko"
          ? `외부 플랫폼 작품 정보 ${FEATURE_OVERVIEW_CATALOG_TITLES.toLocaleString("ko-KR")}건은 ${FEATURE_OVERVIEW_CATALOG_SNAPSHOT_DATE} 수집 스냅샷 기준이다. 웹툰 ${FEATURE_OVERVIEW_CATALOG_WEBTOON_TITLES.toLocaleString("ko-KR")}건, 웹소설 ${FEATURE_OVERVIEW_CATALOG_WEBNOVEL_TITLES.toLocaleString("ko-KR")}건이며, 서비스에 정의된 플랫폼은 ${FEATURE_OVERVIEW_PLATFORM_COUNT}곳, 이 카탈로그에 연재처가 기록된 곳은 ${FEATURE_OVERVIEW_CATALOG_PLATFORM_COUNT}곳이다.`
          : `The ${FEATURE_OVERVIEW_CATALOG_TITLES.toLocaleString("en-US")} catalog entries are a ${FEATURE_OVERVIEW_CATALOG_SNAPSHOT_DATE} collection snapshot: ${FEATURE_OVERVIEW_CATALOG_WEBTOON_TITLES.toLocaleString("en-US")} webtoons and ${FEATURE_OVERVIEW_CATALOG_WEBNOVEL_TITLES.toLocaleString("en-US")} web novels. ${FEATURE_OVERVIEW_PLATFORM_COUNT} platforms are defined in the service; this catalog records availability on ${FEATURE_OVERVIEW_CATALOG_PLATFORM_COUNT} of them.`,
        locale === "ko"
          ? "베타나 실험 표시가 붙은 기능은 아직 검증 중이라 동작과 범위가 바뀔 수 있다. 로그인이나 프로젝트가 필요한 기능, 데스크톱을 권장하는 기능도 카드에 함께 적혀 있다."
          : "Features marked beta or experimental are still being validated, so behavior and scope may change. Features that need sign-in or a project, or that work best on desktop, are marked on their cards too.",
      ],
      bullets: [],
      tables: [],
    },
    {
      id: "workflow",
      eyebrow: locale === "ko" ? "제작 7단계" : "SEVEN PRODUCTION STAGES",
      title: locale === "ko" ? "기획에서 연재 운영까지 일곱 단계" : "Seven stages from planning to release",
      lead:
        locale === "ko"
          ? "각 단계는 실제 작업공간 한 곳으로 이어지고, 단계의 결과물이 다음 담당자와 다음 작업공간의 입력이 된다."
          : "Each stage leads to one real workspace, and each stage's output becomes the next owner's input.",
      paragraphs: [],
      bullets: WORKFLOW_STAGES.map((stage) => {
        const stageCopy = locale === "ko" ? stage.ko : stage.en;
        return `${stageCopy.tab} — ${stageCopy.title}: ${stageCopy.summary} (결과물: ${stageCopy.outputs.join(", ")}, 바로가기: ${stage.href})`;
      }),
      tables: [],
    },
    ...FEATURE_OVERVIEW_CATEGORIES.map((category, index) => ({
      id: `features-${category.id}`,
      eyebrow: String(index + 1).padStart(2, "0"),
      title: pick(category.title, locale),
      lead: pick(category.summary, locale),
      paragraphs: [],
      bullets: category.items.map(
        (item) => `${pick(item.name, locale)} — ${pick(item.description, locale)} (${item.href})`,
      ),
      tables: [],
    })),
    businessPlanSection(locale),
  ];
  return {
    title: locale === "ko" ? "툰스튜디오 기능 지도" : "ToonStudio feature map",
    subtitle:
      locale === "ko"
        ? "기획에서 발견까지, 영역별 기능 정리"
        : "Features by area, from planning to discovery",
    authorLine:
      locale === "ko"
        ? "작성자 김희준 (1인 예비창업자, 팀 없음)"
        : "Author: Kim Heejun (solo pre-founder, no team)",
    basisLine:
      locale === "ko"
        ? `기준: ${FEATURE_OVERVIEW_CATALOG_SNAPSHOT_DATE} 수집 스냅샷 · 사업계획서 최종 제출본(2026-11-30 멘토 검토)`
        : `Basis: ${FEATURE_OVERVIEW_CATALOG_SNAPSHOT_DATE} collection snapshot · final submitted business plan (mentor-reviewed 2026-11-30)`,
    footerLabel: locale === "ko" ? "툰스튜디오 기능 지도" : "ToonStudio feature map",
    fileBase: "toonstudio-features",
    sections,
  };
}

/* ------------------------------------------------------------------ */
/* 경쟁 비교 (/about/compare)                                           */
/* ------------------------------------------------------------------ */

export function buildCompetitorComparisonDocument(
  locale: TechnicalDocumentLocale,
): DownloadDocument {
  const totalCriteria = countComparisonCriteria();
  const sections: DownloadDocumentSection[] = [
    {
      id: "overview",
      eyebrow: `TOOL COMPARISON · ${COMPARISON_SNAPSHOT_DATE}`,
      title:
        locale === "ko"
          ? "ToonStudio vs 주요 제작 도구 7종, 사실 기준 비교"
          : "ToonStudio vs. 7 leading creative tools — grounded in code",
      lead:
        locale === "ko"
          ? "Clip Studio Paint · Procreate · Photoshop · Rebelle · Blender · Creco · ACON3D와 ToonStudio를 드로잉·3D·식자·협업·UX·비용 5개 축으로 대조했다. 허위 벤치마크나 과장 수치 없이 실제 코드·테스트 근거와 타사 강점을 함께 밝힌다."
          : "ToonStudio against Clip Studio Paint, Procreate, Photoshop, Rebelle, Blender, Creco and ACON3D across 5 axes: drawing, 3D, lettering, collaboration and UX/cost — backed by real code paths and candid competitor strengths.",
      paragraphs: [
        locale === "ko"
          ? `비교 범위: 도구 ${COMPETITOR_PROFILES.length}종(ToonStudio 포함), 비교 축 ${COMPARISON_AXES.length}개, 실측 대조 항목 ${totalCriteria}개. 기준일 ${COMPARISON_SNAPSHOT_DATE} 코드·문서 실측 기준이다.`
          : `Scope: ${COMPETITOR_PROFILES.length} tools (including ToonStudio), ${COMPARISON_AXES.length} axes, ${totalCriteria} verified criteria. Measured from the ${COMPARISON_SNAPSHOT_DATE} repository and docs.`,
        locale === "ko"
          ? "각 항목은 현재 구현(Current)·전환 중(In progress)·향후 목표(Target)를 구분해 표기하며, 타사 금액은 지역·환율·프로모션 변동이 크므로 임의 원화 추정 대신 공식 과금 구조만 적었다. 경쟁 도구를 전면 대체하기보다 각 도구의 강점을 인정하고 PSD·GLB·VRM·SKP 파일 왕복으로 연결하는 구성을 전제로 한다."
          : "Every capability separates Current, In progress and Target states. Competitor pricing lists official billing structures rather than stale currency estimates. Rather than claiming total replacement, ToonStudio respects each tool's strengths and connects via PSD, GLB, VRM and SKP round-trips.",
      ],
      bullets: [],
      tables: [
        {
          caption: locale === "ko" ? "비교 대상 8종의 역할과 과금 구조" : "Roles and billing across all 8 tools",
          headers:
            locale === "ko"
              ? ["도구", "역할", "과금 구조", "ToonStudio 연동"]
              : ["Tool", "Role", "Billing model", "ToonStudio interop"],
          rows: COMPETITOR_PROFILES.map((profile) => [
            profile.name,
            pick(profile.role, locale),
            pick(profile.pricingModel, locale),
            pick(profile.interopWithToonStudio, locale),
          ]),
        },
      ],
      note:
        locale === "ko"
          ? "상태 표기: 현재 구현(구현 완료), 전환·검증 중(진행 중), 향후 목표(아직 구현 전), 핵심 강점(해당 도구의 강점), 부분·보조(일부만 해당), 영역 외(해당 도구의 영역이 아님)."
          : "Status labels: Current (implemented), In progress (being validated), Target (not yet implemented), Core strength, Partial, Out of scope.",
    },
    ...COMPARISON_AXES.map((axis) => ({
      id: `axis-${axis.id}`,
      eyebrow: pick(axis.tabLabel, locale),
      title: pick(axis.title, locale),
      lead: pick(axis.subtitle, locale),
      paragraphs: [
        locale === "ko"
          ? `이 영역에서 언제 어떤 도구가 유리한가: ${pick(axis.whenToUseGuide, locale)}`
          : `When to choose which tool in this area: ${pick(axis.whenToUseGuide, locale)}`,
      ],
      bullets: axis.criteria.map((criterion) => {
        const status = CAPABILITY_STATUS_META[criterion.toonStudioEvidence.maturity].label;
        return `${pick(criterion.title, locale)} [ToonStudio: ${pick(status, locale)}] — ${pick(criterion.summary, locale)} 근거: ${pick(criterion.toonStudioEvidence.summary, locale)} (${criterion.toonStudioEvidence.repoPaths.join(", ")})`;
      }),
      tables: [],
    })),
    {
      id: "decision-guide",
      eyebrow: "OBJECTIVE DECISION GUIDE",
      title: locale === "ko" ? "언제 어떤 도구를 쓰면 좋을까" : "When should you pick which tool?",
      lead:
        locale === "ko"
          ? "작업 환경과 연재 단계에 따라 가장 합리적인 조합은 다르다. ToonStudio가 최선이 아닌 경우도 솔직하게 적었다."
          : "The best stack depends on your hardware, habits and team size — including cases where another tool fits better.",
      paragraphs: [],
      bullets: DECISION_SCENARIOS.map((scenario) => {
        const tools = scenario.recommendedTools
          .map((toolId) => getCompetitorProfile(toolId).name)
          .join(", ");
        return `${pick(scenario.situation, locale)} — 권장: ${tools}. ${pick(scenario.reason, locale)} 함께 쓰는 방법: ${pick(scenario.coexistenceTip, locale)}`;
      }),
      tables: [],
    },
    {
      id: "current-vs-target",
      eyebrow: "CURRENT VS TARGET",
      title:
        locale === "ko"
          ? "현재 구현(Current)과 향후 목표(Target)의 경계"
          : "Current implementation vs. Target goals",
      lead:
        locale === "ko"
          ? "아직 진행 중이거나 베타 실증이 필요한 영역을 완성된 성과처럼 포장하지 않는다."
          : "Ongoing migrations and unvalidated beta goals are disclosed openly rather than presented as finished milestones.",
      paragraphs: [],
      bullets: CURRENT_VS_TARGET_BOUNDARIES.map(
        (item) =>
          `${pick(item.area, locale)} — 현재: ${pick(item.currentState, locale)} / 목표: ${pick(item.targetState, locale)} (근거: ${item.repoPaths.join(", ")})`,
      ),
      tables: [],
    },
    businessPlanSection(locale),
  ];
  return {
    title:
      locale === "ko"
        ? "ToonStudio vs 경쟁 도구 7종 비교"
        : "ToonStudio vs. 7 creative tools",
    subtitle:
      locale === "ko"
        ? "기능·디자인·품질·비용, 사실 기준 대조"
        : "Features, design, quality and cost, grounded in code",
    authorLine:
      locale === "ko"
        ? "작성자 김희준 (1인 예비창업자, 팀 없음)"
        : "Author: Kim Heejun (solo pre-founder, no team)",
    basisLine:
      locale === "ko"
        ? `기준: ${COMPARISON_SNAPSHOT_DATE} 코드·문서 실측 · 사업계획서 최종 제출본(2026-11-30 멘토 검토)`
        : `Basis: ${COMPARISON_SNAPSHOT_DATE} repository measurement · final submitted business plan (mentor-reviewed 2026-11-30)`,
    footerLabel:
      locale === "ko" ? "ToonStudio 경쟁 도구 비교" : "ToonStudio tool comparison",
    fileBase: "toonstudio-tool-comparison",
    sections,
  };
}

/* ------------------------------------------------------------------ */
/* 작업실 둘러보기 (/about/studio)                                       */
/* ------------------------------------------------------------------ */

export function buildStudioTourDocument(locale: TechnicalDocumentLocale): DownloadDocument {
  const sections: DownloadDocumentSection[] = [
    {
      id: "overview",
      eyebrow: locale === "ko" ? "STUDIO TOUR" : "STUDIO TOUR",
      title: locale === "ko" ? "작업실 화면 구성 둘러보기" : "Studio screen tour",
      lead:
        locale === "ko"
          ? "첫 컷부터 연재까지. 그림에 표시된 번호를 따라 작업실의 다섯 영역을 살펴보세요. 각 설명에서 해당 도구를 바로 열 수 있어요."
          : "From sketch to series. Follow the five numbered areas of the studio and open each tool from its guide.",
      paragraphs: [],
      bullets: [],
      tables: [],
    },
    ...STUDIO_REGIONS.map((region, index) => {
      const regionCopy = locale === "ko" ? region.ko : region.en;
      return {
        id: `region-${region.id}`,
        eyebrow: `${String(index + 1).padStart(2, "0")} · ${regionCopy.label}`,
        title: regionCopy.title,
        lead: regionCopy.body,
        paragraphs: [
          locale === "ko"
            ? `먼저 해 보기: ${regionCopy.firstStep}`
            : `Try this first: ${regionCopy.firstStep}`,
          locale === "ko"
            ? `바로 열기: ${region.href} (${regionCopy.cta})`
            : `Open it: ${region.href} (${regionCopy.cta})`,
        ],
        bullets: [...regionCopy.points],
        tables: [],
      };
    }),
    {
      id: "support",
      eyebrow: locale === "ko" ? "그리다 막힐 때" : "WHEN YOU NEED A HAND",
      title:
        locale === "ko"
          ? "찾고 배우고 함께 만들기"
          : "Find assets, meet collaborators and learn",
      paragraphs: [],
      bullets: STUDIO_SUPPORT_TILES.map((tile) => {
        const tileCopy = locale === "ko" ? tile.ko : tile.en;
        return `${tileCopy.tag} — ${tileCopy.title}: ${tileCopy.body} (${tile.href})`;
      }),
      tables: [],
    },
    {
      id: "depth",
      eyebrow: locale === "ko" ? "더 깊이 읽기" : "READ DEEPER",
      title: locale === "ko" ? "이어 읽는 소개 페이지" : "Continue reading",
      paragraphs: [],
      bullets: STUDIO_DEPTH_LINKS.map(
        (link) => `${locale === "ko" ? link.ko : link.en} (${link.href})`,
      ),
      tables: [],
    },
    businessPlanSection(locale),
  ];
  return {
    title: locale === "ko" ? "툰스튜디오 작업실 둘러보기" : "ToonStudio studio tour",
    subtitle:
      locale === "ko" ? "다섯 가지 연습과 소재 찾기, 협업, 도움말" : "Five exercises and where to find assets, collaborators and help",
    authorLine:
      locale === "ko"
        ? "작성자 김희준 (1인 예비창업자, 팀 없음)"
        : "Author: Kim Heejun (solo pre-founder, no team)",
    basisLine:
      locale === "ko"
        ? "기준: /about/studio 소개 서사 · 사업계획서 최종 제출본(2026-11-30 멘토 검토)"
        : "Basis: /about/studio introduction · final submitted business plan (mentor-reviewed 2026-11-30)",
    footerLabel: locale === "ko" ? "툰스튜디오 작업실 둘러보기" : "ToonStudio studio tour",
    fileBase: "toonstudio-studio-tour",
    sections,
  };
}

/* ------------------------------------------------------------------ */
/* 기술 쇼케이스 (/tech)                                                 */
/* ------------------------------------------------------------------ */

export function buildNextGenTechDocument(locale: TechnicalDocumentLocale): DownloadDocument {
  const sections: DownloadDocumentSection[] = [
    {
      id: "overview",
      eyebrow: "TECH SHOWCASE",
      title:
        locale === "ko" ? "최신 웹·Remotion·AI 하네스 기술 쇼케이스" : "Next-gen web, Remotion and AI harness showcase",
      lead:
        locale === "ko"
          ? "실제 저장소 경로·스크립트·패키지 구조에 근거해 정리했다. 미실측 수치나 미구현 기능 과장은 싣지 않는다. 각 탭은 발표·아키텍처·Remotion·AI 하네스·최신 웹 API·LLM/MCP·논문과 R&D로 나뉜다."
          : "Grounded in real repository paths, scripts and package structure — no unmeasured figures or unimplemented features. Tabs cover presentation, architecture, Remotion, the AI harness, next-gen web APIs, LLM/MCP and papers & R&D.",
      paragraphs: [
        locale === "ko"
          ? "읽는 방법: 아키텍처 탭에서 네 개 계층(L1 GPU/WASM, L2 로컬 DB와 CRDT, L3 영상과 권리, L4 엣지 하이브리드)을 먼저 보고, Remotion 탭에서 영상 파이프라인, AI 하네스 탭에서 자동화 게이트, 최신 웹 API 탭에서 이 브라우저의 실제 지원 여부를 직접 확인한다."
          : "How to read it: start with the four architecture layers (L1 GPU/WASM, L2 local DB & CRDT, L3 video & rights, L4 edge hybrid), then the Remotion pipeline, the AI harness gates, and the live browser probe in the next-gen web APIs tab.",
      ],
      bullets: [],
      tables: [],
    },
    {
      id: "architecture",
      eyebrow: "SYSTEM TOPOLOGY",
      title: locale === "ko" ? "아키텍처 카드" : "Architecture cards",
      paragraphs: [],
      bullets: TECH_ARCHITECTURE_CARDS.map((card) => {
        const status =
          card.status === "current"
            ? locale === "ko"
              ? "현재 구현"
              : "Current"
            : locale === "ko"
              ? "확장 중"
              : "Expanding";
        return `${pickText(card.title, locale)} [${status}] — ${pickText(card.subtitle, locale)} ${pickText(card.whyInteresting, locale)} 기술: ${card.stackTags.join(", ")}. 근거: ${card.repoPaths.join(", ")}.`;
      }),
      tables: [],
    },
    {
      id: "remotion",
      eyebrow: "REMOTION PIPELINE",
      title: locale === "ko" ? "Remotion 영상 파이프라인" : "Remotion video pipeline",
      paragraphs: [],
      bullets: REMOTION_PIPELINE_STEPS.map(
        (step) =>
          `${step.step} — ${pickText(step.title, locale)}: ${pickText(step.detail, locale)}`,
      ),
      tables: [],
    },
    {
      id: "ai-harness",
      eyebrow: "AI AGENT HARNESS",
      title: locale === "ko" ? "AI 에이전트 하네스 기둥" : "AI agent harness pillars",
      paragraphs: [],
      bullets: AI_HARNESS_PILLARS.map(
        (pillar) =>
          `${pickText(pillar.title, locale)} (${pillar.command}): ${pickText(pillar.detail, locale)}`,
      ),
      tables: [],
    },
    {
      id: "chrome-apis",
      eyebrow: "NEXT-GEN WEB APIS",
      title:
        locale === "ko" ? "최신 웹 API와 ToonStudio에서의 쓰임" : "Next-gen web APIs in ToonStudio",
      paragraphs: [
        locale === "ko"
          ? "아래 표의 Chrome 버전은 각 API가 들어온 시점이며, 이 브라우저의 실제 지원 여부는 /tech 페이지의 실시간 프로브에서 확인한다. 미지원이면 표에 적힌 폴백 전략이 동작한다."
          : "Chrome versions below mark when each API arrived; live support in this browser is shown by the probe on /tech. When unsupported, the listed fallback strategy applies.",
      ],
      bullets: [],
      tables: [
        {
          caption:
            locale === "ko" ? "최신 웹 API 8종" : "Eight next-gen web APIs",
          headers:
            locale === "ko"
              ? ["API", "Chrome", "ToonStudio에서의 쓰임", "폴백 전략"]
              : ["API", "Chrome", "Use in ToonStudio", "Fallback strategy"],
          rows: NEXTGEN_CHROME_API_SPECS.map((api) => [
            api.name,
            api.chromeSince,
            pickText(api.useInToonStudio, locale),
            pickText(api.fallbackStrategy, locale),
          ]),
        },
      ],
    },
    {
      id: "atlas-web-platform-media",
      eyebrow: "ENGINEERING ATLAS · WEB PLATFORM",
      title:
        locale === "ko"
          ? "기술 도감: 웹 플랫폼 영상·미디어 전달"
          : "Engineering atlas: web-platform video & media delivery",
      lead:
        locale === "ko"
          ? "9분 18초 제품 투어(/product-tour)와 24초 브랜드 필름(/brand-film)을 만든 기술이다. 각 항목은 배경·핵심 요점·도식·쓰임·샘플 코드·참고 링크까지 갖춘 도감 카드다."
          : "The technology behind the 9-minute 18-second product tour (/product-tour) and the 24-second brand film (/brand-film). Each entry is an atlas card with background, key points, diagram, usage, samples and references.",
      paragraphs: [],
      bullets: ENGINEERING_ATLAS_WEB_PLATFORM_MEDIA.map(
        (entry) =>
          `${entry.name} — ${pickText(entry.title, locale)} [${entry.status}]: ${pickText(entry.tagline, locale)} 핵심: ${entry.keyPoints.map((point) => pickText(point, locale)).join(" / ")}`,
      ),
      tables: [],
    },
    businessPlanSection(locale),
  ];
  return {
    title:
      locale === "ko"
        ? "툰스튜디오 웹 기술 쇼케이스"
        : "ToonStudio next-gen tech showcase",
    subtitle:
      locale === "ko"
        ? "아키텍처·Remotion·AI 하네스·최신 웹 API"
        : "Architecture, Remotion, AI harness and next-gen web APIs",
    authorLine:
      locale === "ko"
        ? "작성자 김희준 (1인 예비창업자, 팀 없음)"
        : "Author: Kim Heejun (solo pre-founder, no team)",
    basisLine:
      locale === "ko"
        ? "기준: /tech 기술 쇼케이스 · 기술 도감 web-platform 미디어 · 사업계획서 최종 제출본(2026-11-30 멘토 검토)"
        : "Basis: /tech showcase · engineering atlas web-platform media · final submitted business plan (mentor-reviewed 2026-11-30)",
    footerLabel:
      locale === "ko" ? "툰스튜디오 기술 쇼케이스" : "ToonStudio tech showcase",
    fileBase: "toonstudio-tech-showcase",
    sections,
  };
}
