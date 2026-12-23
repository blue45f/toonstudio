/**
 * 3D 서비스 19종 자료를 공용 비교 화면이 읽는 모양으로 옮긴다.
 * 점수·근거·현재/목표 구분은 원본(three-d-competitor-*)이 정본이다.
 */

import type {
  DomainBenchmarkDataset,
  DomainBilingualText,
  DomainPeerScore,
  DomainServiceProfile,
} from "./domain-peer-benchmark-types";
import {
  THREE_D_BENCHMARK_AXES,
  THREE_D_COMPARE_PRESETS,
  THREE_D_INTERNALIZATION_TAKEAWAYS,
  THREE_D_SERVICE_CATEGORIES,
  THREE_D_TIER_LABELS,
  type ThreeDServiceProfile,
} from "./three-d-competitor-benchmark-data";
import { THREE_D_BENCHMARK_SERVICES, getThreeDServiceById } from "./three-d-competitor-profiles-data";

function toDomainService(service: ThreeDServiceProfile): DomainServiceProfile {
  const scores: Record<string, DomainPeerScore> = {};
  const scoreNotes: Record<string, DomainBilingualText> = {};
  for (const axis of THREE_D_BENCHMARK_AXES) {
    scores[axis.id] = service.axes[axis.id].score;
    scoreNotes[axis.id] = service.axes[axis.id].note;
  }
  return {
    id: service.id,
    name: `${service.name} (${service.koSubtitle})`,
    nameEn: service.name,
    shortName: service.shortName,
    categoryId: service.category,
    isSelfPosition: service.tier === "self-reference",
    roleBadge: THREE_D_TIER_LABELS[service.tier],
    summary: service.role,
    strengths: service.keyStrengths,
    limits: service.honestTradeoffs,
    bestPairing: service.bestPairedWith,
    pricing: service.pricingModel,
    platform: service.platforms,
    officialUrl: service.officialUrl,
    scores,
    scoreNotes,
  };
}

const position = getThreeDServiceById("toonstudio")?.currentVsTarget;

export const THREE_D_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "3d-benchmarks",
  path: "/about/technology/3d-benchmarks",
  routeSlug: "3d-benchmarks",
  testIdPrefix: "three-d-peer",
  title: { ko: "웹툰·창작 3D 보조 서비스 19종 비교", en: "19 webtoon and creative 3D services compared" },
  subtitle: {
    ko: "캐릭터, 포즈, 배경, 선화 추출에 함께 쓰는 Tooning Plus, CSP 3D (4.x), 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll 등 19개 3D 서비스를 서로 견줍니다.",
    en: "Tooning Plus, CSP 3D (4.x), 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll and more: 19 real 3D services for characters, poses, sets and line extraction, compared with each other.",
  },
  honestyBannerTitle: { ko: "점수 기준과 내부 3D 제작 방식", en: "How scores work and how we make 3D assets" },
  honestyBannerBody: {
    ko: "0~5 점수는 공개된 기능 설명을 바탕으로 한 자체 편집 평가이며 실측 FPS나 설문이 아닙니다. Tripo Studio·Meshy MCP/CLI는 이용자 화면에서 호출하지 않고 내부 3D 에셋 공장의 오프라인 배치 생성·변환에만 씁니다. OpenAPI 지갑 크레딧이 0원이면 로컬 배치와 오프라인 GLB·Rights BOM 검증을 먼저 합니다.",
    en: "Scores from 0 to 5 are our own editorial review of public feature descriptions, not measured FPS or surveys. Tripo Studio and Meshy MCP/CLI are never called from a visitor's session; they only serve our offline 3D asset pipeline. When OpenAPI wallet credits are zero, local batches and offline GLB/Rights BOM checks come first.",
  },
  snapshotNote: {
    ko: "웹툰 3D 보조 핵심 11종을 앞에 두고, 실사 캐릭터·AI 3D·전문 DCC/CAD 참고군과 ToonStudio를 함께 둡니다.",
    en: "Eleven core webtoon 3D tools come first, followed by photoreal characters, AI 3D, reference DCC/CAD and ToonStudio.",
  },
  categories: THREE_D_SERVICE_CATEGORIES.filter((category) => category.id !== "all"),
  axes: THREE_D_BENCHMARK_AXES,
  services: THREE_D_BENCHMARK_SERVICES.map(toDomainService),
  presets: THREE_D_COMPARE_PRESETS.map((preset) => ({
    id: preset.id,
    label: preset.label,
    description: preset.subtitle,
    serviceIds: preset.serviceIds,
  })),
  defaultPresetId: THREE_D_COMPARE_PRESETS[0]?.id ?? "",
  selfPositionIntro: {
    ko: "3D 원형에서 선화와 음영을 나누고 웹툰 컷으로 마무리하는 흐름을 현재 구현과 고도화 목표로 나눠 적었습니다.",
    en: "From 3D scene to line and tone split to finished webtoon panel, split into what works now and what comes next.",
  },
  selfPositionPoints: [
    ...(position?.current ?? []).map((title, index) => ({ id: `current-${index}`, maturity: "current" as const, title })),
    ...(position?.target ?? []).map((title, index) => ({ id: `target-${index}`, maturity: "target" as const, title })),
  ],
  figures: [
    {
      src: "/brand/atelier-editorial/pipeline-three-stage-transform.webp",
      alt: { ko: "3D 장면이 선화를 거쳐 웹툰 컷이 되는 세 단계 그림", en: "Three stages from 3D scene to line art to webtoon panel" },
      caption: { ko: "3D → 선화·음영 → 웹툰 컷", en: "3D → line and tone → webtoon panel" },
    },
    {
      src: "/images/section-studio-lobby.webp",
      alt: { ko: "ToonStudio 통합 작업실 화면", en: "ToonStudio workspace" },
      caption: { ko: "배경·포즈·컷 편집을 한 작업실에서", en: "Sets, poses and panels in one studio" },
    },
  ],
  ...(position
    ? {
        positionNote: {
          title: { ko: "내부 3D 에셋 공장 (Tripo · Meshy MCP/CLI)", en: "Internal 3D asset pipeline (Tripo · Meshy MCP/CLI)" },
          body: position.internalFactoryPrinciple,
          evidencePaths: position.evidencePaths,
        },
      }
    : {}),
  insights: THREE_D_INTERNALIZATION_TAKEAWAYS.map((takeaway) => ({
    id: takeaway.id,
    sourceService: takeaway.sourcePeers,
    title: takeaway.title,
    takeaway: takeaway.peerMechanism,
    progress: [takeaway.currentStatus, takeaway.targetUpgrade],
    evidencePaths: takeaway.evidencePaths,
  })),
  relatedLinks: [
    { id: "bg3d", href: "/studio/bg3d", label: { ko: "3D 배경 열기", en: "Open 3D sets" } },
    { id: "poser", href: "/studio/poser", label: { ko: "3D 포즈 열기", en: "Open 3D poser" } },
    { id: "code-3d", href: "/about/technology/benchmarks/3d-studio", label: { ko: "3D 기능 비교", en: "3D tools" } },
    { id: "exclusive", href: "/about/technology/exclusive-capabilities", label: { ko: "독자 기능", en: "Only here" } },
    { id: "drawing", href: "/about/technology/drawing-compare", label: { ko: "드로잉 도구 비교", en: "Drawing tools" } },
  ],
};
