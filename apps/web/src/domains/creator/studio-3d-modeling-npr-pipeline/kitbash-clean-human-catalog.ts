/**
 * 웹툰 5대 장르별 저작권 클린 조립형 3D 부품 카탈로그 & 자동 Rights BOM 증명서 엔진.
 *
 * - 인간 제작 파라메트릭·CC0 검증 부품을 표준화하고 출처 비율과 상업 연재 안전성을 증명한다.
 */

import type { Parametric3dOperation, Vec3Tuple } from "./parametric-3d-kitbash-editor";

export type KitbashGenreId =
  | "rofan-palace"
  | "modern-office"
  | "korean-school"
  | "hunter-dungeon"
  | "korean-night-alley";

export type KitbashProvenanceKind =
  | "human-authored-parametric"
  | "cc0-verified"
  | "ai-assisted-remeshed";

export interface KitbashCatalogPart {
  readonly id: string;
  readonly genre: KitbashGenreId;
  readonly genreLabelKo: string;
  readonly nameKo: string;
  readonly categoryKo: string;
  readonly summaryKo: string;
  readonly dimensionsM: Vec3Tuple;
  readonly triangleCount: number;
  readonly quadCount: number;
  readonly materialSlots: readonly string[];
  readonly provenance: KitbashProvenanceKind;
  readonly licenseId: string;
  readonly commercialSafe: boolean;
  readonly attributionRequired: boolean;
  readonly defaultOperations: readonly Parametric3dOperation[];
}

export interface KitbashBomEntryInput {
  readonly part: KitbashCatalogPart;
  readonly quantity: number;
  readonly aiRemeshReviewed?: boolean;
}

export interface KitbashRightsBomCertificate {
  readonly certificateId: string;
  readonly projectTitle: string;
  readonly totalPartInstances: number;
  readonly uniquePartCount: number;
  readonly totalTriangles: number;
  readonly totalQuads: number;
  readonly uniqueMaterialSlots: readonly string[];
  readonly provenanceBreakdown: {
    readonly humanAuthoredCount: number;
    readonly cc0VerifiedCount: number;
    readonly aiAssistedRemeshedCount: number;
  };
  readonly humanCleanRatio: number;
  readonly aiAssistedRatio: number;
  readonly commercialClearance: "cleared" | "review-required" | "blocked";
  readonly copyrightRiskLevel: "clean" | "review-needed" | "blocked";
  readonly integrityDigest: string;
  readonly summaryKo: string;
  readonly warningsKo: readonly string[];
}

const ORIGIN_LIC = "TOONSTUDIO-ORIGIN-COMMERCIAL-1.0";
const FLOOR_OP: Parametric3dOperation = {
  kind: "floor-ground-z0",
  labelKo: "바닥 Z=0 접지",
  freezeUnitScale: true,
};

export const CLEAN_HUMAN_KITBASH_CATALOG: readonly KitbashCatalogPart[] = Object.freeze([
  {
    id: "rofan-arch-window",
    genre: "rofan-palace",
    genreLabelKo: "로판 궁전",
    nameKo: "고딕 아치형 창문 모듈",
    categoryKo: "개구부 · 창호",
    summaryKo: "대리석 아치 프레임과 스테인드글라스 분할선을 갖춘 로판 연회장 표준 창문",
    dimensionsM: [2.2, 0.36, 3.6],
    triangleCount: 920,
    quadCount: 460,
    materialSlots: ["ivory-marble", "brushed-brass", "clear-glass"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "아치 벽체 돌출", profile: "rect", widthM: 2.2, depthM: 0.36, heightM: 3.6 },
      { kind: "boolean-difference", labelKo: "창문 개구부 뚫기", openingWidthM: 1.35, openingHeightM: 2.3, sillHeightM: 0.65 },
      FLOOR_OP,
    ],
  },
  {
    id: "rofan-marble-column",
    genre: "rofan-palace",
    genreLabelKo: "로판 궁전",
    nameKo: "플루티드 대리석 기둥",
    categoryKo: "구조 · 기둥",
    summaryKo: "8각 마이크로 베벨 주두와 주초가 포함된 궁전 회랑 반복 배열용 기둥",
    dimensionsM: [0.68, 0.68, 4.2],
    triangleCount: 1280,
    quadCount: 640,
    materialSlots: ["ivory-marble", "brushed-brass"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "8각 기둥 돌출", profile: "octagon", widthM: 0.68, depthM: 0.68, heightM: 4.2 },
      { kind: "edge-bevel", labelKo: "모서리 2단 베벨", segments: 2, bevelWidthM: 0.05 },
      FLOOR_OP,
    ],
  },
  {
    id: "rofan-brass-chandelier",
    genre: "rofan-palace",
    genreLabelKo: "로판 궁전",
    nameKo: "2단 황동 촛대 샹들리에",
    categoryKo: "조명 · 소품",
    summaryKo: "대칭 황동 링과 크리스털 펜던트를 경량 쿼드로 정리한 연회장 천장 샹들리에",
    dimensionsM: [1.8, 1.8, 1.4],
    triangleCount: 2460,
    quadCount: 1230,
    materialSlots: ["brushed-brass", "crystal-glass", "warm-candle-emissive"],
    provenance: "cc0-verified",
    licenseId: "CC0-1.0",
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "샹들리에 본체", profile: "octagon", widthM: 1.8, depthM: 1.8, heightM: 1.4 },
      { kind: "edge-bevel", labelKo: "링 모서리 다듬기", segments: 1, bevelWidthM: 0.04 },
      FLOOR_OP,
    ],
  },
  {
    id: "office-glass-partition",
    genre: "modern-office",
    genreLabelKo: "현대 오피스",
    nameKo: "알루미늄 프레임 유리 파티션",
    categoryKo: "벽체 · 파티션",
    summaryKo: "회의실과 사무 구역을 나누는 슬림 멀리언 유리 파티션 모듈",
    dimensionsM: [2.4, 0.12, 2.7],
    triangleCount: 420,
    quadCount: 210,
    materialSlots: ["anodized-aluminum", "clear-glass"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "파티션 돌출", profile: "rect", widthM: 2.4, depthM: 0.12, heightM: 2.7 },
      { kind: "boolean-difference", labelKo: "유리 개구부 뚫기", openingWidthM: 2.0, openingHeightM: 2.1, sillHeightM: 0.3 },
      FLOOR_OP,
    ],
  },
  {
    id: "office-meeting-table",
    genre: "modern-office",
    genreLabelKo: "현대 오피스",
    nameKo: "8인 우드 회의 테이블",
    categoryKo: "가구",
    summaryKo: "마이크로 베벨 상판과 중앙 케이블 박스를 갖춘 현대극 회의실 중심 가구",
    dimensionsM: [2.8, 1.2, 0.75],
    triangleCount: 640,
    quadCount: 320,
    materialSlots: ["satin-walnut-wood", "matte-steel"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "상판 돌출", profile: "rect", widthM: 2.8, depthM: 1.2, heightM: 0.75 },
      { kind: "edge-bevel", labelKo: "모서리 다듬기", segments: 2, bevelWidthM: 0.03 },
      FLOOR_OP,
    ],
  },
  {
    id: "office-dual-monitor-desk",
    genre: "modern-office",
    genreLabelKo: "현대 오피스",
    nameKo: "듀얼 모니터 워크스테이션",
    categoryKo: "가구 · 소품",
    summaryKo: "사무실 군중 컷 배열에 최적화된 베젤 분리형 듀얼 모니터·책상 세트",
    dimensionsM: [1.5, 0.75, 1.25],
    triangleCount: 1120,
    quadCount: 560,
    materialSlots: ["matte-plastic-dark", "satin-oak-wood", "screen-emissive"],
    provenance: "cc0-verified",
    licenseId: "CC0-1.0",
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "책상 프레임", profile: "rect", widthM: 1.5, depthM: 0.75, heightM: 0.74 },
      { kind: "boolean-union", labelKo: "모니터 거치대 결합", addWidthM: 1.0, addDepthM: 0.14, addHeightM: 0.45, offsetM: [0, 0.22, 0.74] },
      FLOOR_OP,
    ],
  },
  {
    id: "school-corridor-window",
    genre: "korean-school",
    genreLabelKo: "한국 학교",
    nameKo: "복도 미닫이 창문 모듈",
    categoryKo: "개구부 · 창호",
    summaryKo: "한국 고교 교실·복도 표준 규격(2.4m 스팬) 미닫이 섀시 창문",
    dimensionsM: [2.4, 0.24, 2.8],
    triangleCount: 540,
    quadCount: 270,
    materialSlots: ["painted-plaster", "silver-sash-metal", "clear-glass"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "복도 벽체 돌출", profile: "rect", widthM: 2.4, depthM: 0.24, heightM: 2.8 },
      { kind: "boolean-difference", labelKo: "미닫이 창 개구부", openingWidthM: 1.85, openingHeightM: 1.45, sillHeightM: 0.95 },
      FLOOR_OP,
    ],
  },
  {
    id: "school-shoe-locker",
    genre: "korean-school",
    genreLabelKo: "한국 학교",
    nameKo: "현관 신발장 12칸 유닛",
    categoryKo: "가구 · 수납",
    summaryKo: "등하교·고백 씬에 자주 등장하는 모듈형 학교 현관 신발장",
    dimensionsM: [1.6, 0.42, 1.35],
    triangleCount: 780,
    quadCount: 390,
    materialSlots: ["powder-coated-steel", "birch-plywood"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "신발장 본체", profile: "rect", widthM: 1.6, depthM: 0.42, heightM: 1.35 },
      { kind: "edge-bevel", labelKo: "모서리 다듬기", segments: 1, bevelWidthM: 0.02 },
      FLOOR_OP,
    ],
  },
  {
    id: "school-stair-railing",
    genre: "korean-school",
    genreLabelKo: "한국 학교",
    nameKo: "계단 철제 난간 모듈",
    categoryKo: "구조 · 난간",
    summaryKo: "선형 배열로 층간 계단을 손쉽게 연장하는 우드 핸드레일 철제 난간",
    dimensionsM: [1.8, 0.14, 1.05],
    triangleCount: 620,
    quadCount: 310,
    materialSlots: ["painted-steel", "satin-oak-wood"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "난간 기둥", profile: "rect", widthM: 0.12, depthM: 0.12, heightM: 1.05 },
      { kind: "linear-array", labelKo: "기둥 4본 배열", axis: "x", count: 4, spacingM: 0.55 },
      FLOOR_OP,
    ],
  },
  {
    id: "dungeon-stone-arch",
    genre: "hunter-dungeon",
    genreLabelKo: "헌터 던전",
    nameKo: "풍화 석조 포털 아치",
    categoryKo: "구조 · 아치",
    summaryKo: "보스룸 진입 컷에 강한 실루엣을 부여하는 각진 석조 아치 프레임",
    dimensionsM: [3.6, 0.85, 4.4],
    triangleCount: 1540,
    quadCount: 770,
    materialSlots: ["weathered-basalt", "moss-trim"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "석조 게이트 돌출", profile: "rect", widthM: 3.6, depthM: 0.85, heightM: 4.4 },
      { kind: "boolean-difference", labelKo: "아치 통로 뚫기", openingWidthM: 2.2, openingHeightM: 3.3, sillHeightM: 0.2 },
      FLOOR_OP,
    ],
  },
  {
    id: "dungeon-rune-altar",
    genre: "hunter-dungeon",
    genreLabelKo: "헌터 던전",
    nameKo: "룬 각인 제단 블록",
    categoryKo: "소품 · 중심물",
    summaryKo: "마력 발광 슬롯과 계단식 기단이 분리된 던전 각성 이벤트 제단",
    dimensionsM: [2.0, 1.4, 1.15],
    triangleCount: 1040,
    quadCount: 520,
    materialSlots: ["weathered-basalt", "rune-emissive"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "제단 기단", profile: "octagon", widthM: 2.0, depthM: 1.4, heightM: 1.15 },
      { kind: "edge-bevel", labelKo: "석재 모서리 베벨", segments: 2, bevelWidthM: 0.06 },
      FLOOR_OP,
    ],
  },
  {
    id: "dungeon-shattered-pillar",
    genre: "hunter-dungeon",
    genreLabelKo: "헌터 던전",
    nameKo: "파손 석재 기둥 파편",
    categoryKo: "구조 · 파괴물",
    summaryKo: "전투 씬 전경 프레이밍과 엄폐물 배치에 쓰이는 경량 리메쉬 기둥 파편",
    dimensionsM: [0.9, 0.9, 2.1],
    triangleCount: 1680,
    quadCount: 840,
    materialSlots: ["weathered-basalt", "rubble-dust"],
    provenance: "ai-assisted-remeshed",
    licenseId: "TOONSTUDIO-AI-REMESH-REVIEWED",
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "파편 기둥 기초", profile: "octagon", widthM: 0.9, depthM: 0.9, heightM: 2.1 },
      { kind: "edge-bevel", labelKo: "파단면 베벨", segments: 1, bevelWidthM: 0.04 },
      FLOOR_OP,
    ],
  },
  {
    id: "alley-utility-pole",
    genre: "korean-night-alley",
    genreLabelKo: "한국 야간 골목",
    nameKo: "배전 변압기 전신주",
    categoryKo: "도시 인프라",
    summaryKo: "한국 주택가 골목 특유의 원통 변압기와 가로등 브래킷을 갖춘 전신주",
    dimensionsM: [0.65, 0.65, 7.8],
    triangleCount: 1180,
    quadCount: 590,
    materialSlots: ["aged-concrete", "galvanized-steel", "sodium-lamp-emissive"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "전신주 몸통", profile: "octagon", widthM: 0.42, depthM: 0.42, heightM: 7.8 },
      { kind: "boolean-union", labelKo: "변압기 드럼 결합", addWidthM: 0.52, addDepthM: 0.52, addHeightM: 0.9, offsetM: [0.5, 0, 5.2] },
      FLOOR_OP,
    ],
  },
  {
    id: "alley-convenience-sign",
    genre: "korean-night-alley",
    genreLabelKo: "한국 야간 골목",
    nameKo: "24시 편의점 돌출 간판 프레임",
    categoryKo: "간판 · 조명",
    summaryKo: "상표권 침해 없는 중립 라이트박스 전면과 벽면 브래킷 간판 모듈",
    dimensionsM: [0.9, 0.28, 1.4],
    triangleCount: 460,
    quadCount: 230,
    materialSlots: ["matte-steel", "neutral-lightbox-emissive"],
    provenance: "human-authored-parametric",
    licenseId: ORIGIN_LIC,
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "간판 박스", profile: "rect", widthM: 0.9, depthM: 0.28, heightM: 1.4 },
      { kind: "edge-bevel", labelKo: "프레임 베벨", segments: 1, bevelWidthM: 0.025 },
      FLOOR_OP,
    ],
  },
  {
    id: "alley-concrete-stairs",
    genre: "korean-night-alley",
    genreLabelKo: "한국 야간 골목",
    nameKo: "좁은 콘크리트 골목 계단",
    categoryKo: "지형 · 계단",
    summaryKo: "달동네·주택가 추격 씬에 즉시 배치하는 모듈형 콘크리트 계단·옹벽",
    dimensionsM: [1.8, 2.4, 1.6],
    triangleCount: 740,
    quadCount: 370,
    materialSlots: ["aged-concrete", "rusted-handrail"],
    provenance: "cc0-verified",
    licenseId: "CC0-1.0",
    commercialSafe: true,
    attributionRequired: false,
    defaultOperations: [
      { kind: "sketch-extrude", labelKo: "단차 블록", profile: "rect", widthM: 1.8, depthM: 0.34, heightM: 0.2 },
      { kind: "linear-array", labelKo: "계단 6단 배열", axis: "y", count: 6, spacingM: 0.36 },
      FLOOR_OP,
    ],
  },
]);

function computeDeterministicHexDigest(payload: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < payload.length; i += 1) {
    const code = payload.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `bom-${part1}${part2}`;
}

function roundTo(v: number, digits: number): number {
  const s = 10 ** digits;
  return Math.round(v * s) / s;
}

export function buildKitbashRightsBomCertificate(
  entries: readonly KitbashBomEntryInput[],
  projectTitle: string,
): KitbashRightsBomCertificate {
  const safeTitle = projectTitle.trim() || "제목 미지정 3D 배경 씬";
  const warningsKo: string[] = [];
  const materialSet = new Set<string>();

  let totalPartInstances = 0;
  let totalTriangles = 0;
  let totalQuads = 0;
  let humanAuthoredCount = 0;
  let cc0VerifiedCount = 0;
  let aiAssistedRemeshedCount = 0;
  let hasBlockedCommercial = false;
  let hasUnreviewedAi = false;
  const signatureParts: string[] = [safeTitle];

  for (const entry of entries) {
    const qty = Math.max(0, Math.floor(entry.quantity));
    if (qty === 0) continue;
    const { part } = entry;
    totalPartInstances += qty;
    totalTriangles += part.triangleCount * qty;
    totalQuads += part.quadCount * qty;
    for (const slot of part.materialSlots) materialSet.add(slot);

    if (part.provenance === "human-authored-parametric") humanAuthoredCount += qty;
    else if (part.provenance === "cc0-verified") cc0VerifiedCount += qty;
    else {
      aiAssistedRemeshedCount += qty;
      if (entry.aiRemeshReviewed !== true) {
        hasUnreviewedAi = true;
        warningsKo.push(`'${part.nameKo}'(AI 보조 리메쉬)의 수동 토폴로지·권리 검수 서명이 필요합니다.`);
      }
    }

    if (!part.commercialSafe) {
      hasBlockedCommercial = true;
      warningsKo.push(`'${part.nameKo}'은(는) 상업 연재 허용 라이선스가 확인되지 않아 출고가 차단됩니다.`);
    }
    signatureParts.push(`${part.id}:${qty}:${part.provenance}:${part.licenseId}`);
  }

  const denom = Math.max(1, totalPartInstances);
  const humanCleanRatio = roundTo((humanAuthoredCount + cc0VerifiedCount) / denom, 4);
  const aiAssistedRatio = roundTo(aiAssistedRemeshedCount / denom, 4);

  let commercialClearance: "cleared" | "review-required" | "blocked" = "cleared";
  let copyrightRiskLevel: "clean" | "review-needed" | "blocked" = "clean";

  if (totalPartInstances === 0) {
    commercialClearance = "review-required";
    copyrightRiskLevel = "review-needed";
    warningsKo.push("BOM에 등록된 3D 부품이 없습니다. 최소 1개 이상의 부품을 추가하세요.");
  } else if (hasBlockedCommercial) {
    commercialClearance = "blocked";
    copyrightRiskLevel = "blocked";
  } else if (hasUnreviewedAi) {
    commercialClearance = "review-required";
    copyrightRiskLevel = "review-needed";
  }

  const integrityDigest = computeDeterministicHexDigest(signatureParts.join("|"));
  const summaryKo =
    copyrightRiskLevel === "clean"
      ? `총 ${totalPartInstances}개 부품(${Math.round(humanCleanRatio * 100)}% 인간 제작·CC0 클린)으로 상업 연재 권리 검증을 통과했습니다.`
      : copyrightRiskLevel === "review-needed"
        ? `총 ${totalPartInstances}개 부품 중 AI 보조 리메쉬 ${aiAssistedRemeshedCount}건에 대한 검수 확인이 필요합니다.`
        : "상업 연재 불가 라이선스 부품이 포함되어 출고가 차단되었습니다.";

  return {
    certificateId: `RBOM-${integrityDigest.slice(4, 12).toUpperCase()}`,
    projectTitle: safeTitle,
    totalPartInstances,
    uniquePartCount: entries.filter((e) => e.quantity > 0).length,
    totalTriangles,
    totalQuads,
    uniqueMaterialSlots: [...materialSet],
    provenanceBreakdown: { humanAuthoredCount, cc0VerifiedCount, aiAssistedRemeshedCount },
    humanCleanRatio,
    aiAssistedRatio,
    commercialClearance,
    copyrightRiskLevel,
    integrityDigest,
    summaryKo,
    warningsKo,
  };
}
