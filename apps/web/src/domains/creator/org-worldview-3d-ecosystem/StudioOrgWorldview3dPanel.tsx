/**
 * 팀 3D 세계관 공유·조직 규모별 3D 라우팅·파급 범위(Blast-Radius)·듀오 정산·출고 게이트 패널.
 * Calm Atelier 의미 토큰 · WAI-ARIA 3탭(방향키/Home/End) · `org-worldview-3d-ecosystem` 순수 도메인 엔진 연결.
 */

import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  GitBranch,
  Layers,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import {
  settleDuoRevenueAndCreditLedger,
  validateDuoSplitRoleHandshake,
  type DuoPartnerAssignment,
} from "./duo-split-role-handshake";
import { evaluateMultiMediaExportGate } from "./enterprise-forensic-export-ledger";
import {
  ORGANIZATION_SCALE_LABELS_KO,
  ORGANIZATION_SCALE_TIERS,
  type BaseWorldview,
  type MultiMediaExportTarget,
  type OrganizationScaleTier,
  type Shared3dAssetVariantBranch,
  type TitleDeltaOverride,
} from "./org-ecosystem-types";
import {
  getOrganizationTierProfile,
  route3dAssetGenerationWorkflow,
} from "./org-tier-capability-matrix";
import {
  branchShared3dAssetVariant,
  createShared3dAssetBase,
} from "./shared-worldview-3d-registry";
import {
  computeSharedAssetBlastRadius,
  type SharedChangeKind,
} from "./worldview-blast-radius";

export type OrgWorldviewTabId = "tier-routing" | "worldview-blast" | "duo-enterprise-gate";

export interface StudioOrgWorldview3dPanelProps {
  readonly initialTab?: OrgWorldviewTabId;
  readonly className?: string;
}

const TABS: readonly { readonly id: OrgWorldviewTabId; readonly labelKo: string }[] = Object.freeze([
  { id: "tier-routing", labelKo: "조직 규모 · 3D 라우팅" },
  { id: "worldview-blast", labelKo: "공유 3D · 파급 범위" },
  { id: "duo-enterprise-gate", labelKo: "듀오 협업 · 출고 게이트" },
]);

const ROUTING_LANE_LABELS_KO: Readonly<Record<string, string>> = Object.freeze({
  local_blender_zero_cost: "로컬 Blender 브리지 (0크레딧)",
  procedural_wasm_zero_cost: "내장 프로시저럴 엔진 (0크레딧)",
  cloud_mcp_hero_escalation: "클라우드 히어로 승격 레인",
  byok_onprem_gpu_farm: "사내 BYOK 전용 GPU 팜 (0크레딧)",
});

const CHANGE_KIND_OPTIONS: readonly { readonly id: SharedChangeKind; readonly labelKo: string }[] = Object.freeze([
  { id: "asset_geometry_breaking", labelKo: "지오메트리 구조 변경" },
  { id: "asset_material_skin_update", labelKo: "재질·스킨 갱신" },
  { id: "asset_license_revoked", labelKo: "라이선스 철회" },
  { id: "canon_rule_changed", labelKo: "세계관 정본 규칙 변경" },
]);

const EXPORT_TARGETS: readonly { readonly id: MultiMediaExportTarget; readonly labelKo: string }[] = Object.freeze([
  { id: "webtoon_npr", labelKo: "웹툰 NPR 컷" },
  { id: "anime_vrma", labelKo: "애니메이션 VRMA" },
  { id: "game_glb_lod", labelKo: "게임 GLB/LOD" },
  { id: "merch_3mf", labelKo: "굿즈 3MF 출력" },
]);

const FIXED_DEMO_NOW_MS = Date.UTC(2026, 11, 2, 10, 0, 0);
const DEMO_GEOM_SHA = `sha256:${"a".repeat(64)}` as const;
const DEMO_C2PA_SHA = `sha256:${"c".repeat(64)}` as const;

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[Highlight]";
const TACTILE_MOTION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const BTN_SOLID = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-accent bg-accent px-3.5 py-2 text-xs font-semibold text-on-accent hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all] ${TACTILE_MOTION} ${FOCUS_RING}`;
const BTN_OUTLINE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg hover:border-line-strong hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all] ${TACTILE_MOTION} ${FOCUS_RING}`;

const DEMO_WORLDVIEW: BaseWorldview = Object.freeze<BaseWorldview>({
  worldviewId: "wv-chronicle-prime",
  orgId: "org-blue-atelier",
  nameKo: "청람 연대기 통합 세계관",
  baseRevision: 4,
  baseEraYear: 1924,
  defaultSeason: "spring",
  defaultDestructionState: "intact",
  defaultLocale: "ko-KR",
  sharedAssetIds: ["asset-imperial-palace"],
  canonRules: [
    {
      ruleId: "rule-magic-conservation",
      category: "physics_magic",
      statementKo: "마력 방출은 시전자의 수명과 등가 교환된다.",
      immutable: true,
    },
    {
      ruleId: "rule-weather-palette",
      category: "visual_tone",
      statementKo: "기본 계절 색온도는 봄철 온백광으로 유지한다.",
      immutable: false,
    },
  ],
  baselineCostumes: { "char-aria": "imperial-cadet-coat" },
});

const DEMO_TITLE_DELTAS: readonly TitleDeltaOverride[] = Object.freeze<readonly TitleDeltaOverride[]>([
  {
    titleId: "title-main-series",
    orgId: "org-blue-atelier",
    parentWorldviewId: "wv-chronicle-prime",
    titleNameKo: "본편: 시계탑의 연대기",
    pinnedBaseRevision: 4,
    eraOffsetYears: 0,
    seasonOverride: "winter",
    destructionStateOverride: "intact",
    pinnedAssetVersions: {},
    assetVariantBindings: { "asset-imperial-palace": "var-winter-night" },
    costumeOverrides: {},
    canonRuleOverrides: {},
    activeEpisodeCount: 24,
    totalCutCount: 72,
  },
  {
    titleId: "title-spin-off",
    orgId: "org-blue-atelier",
    parentWorldviewId: "wv-chronicle-prime",
    titleNameKo: "외전: 종탑 수습생의 밤",
    pinnedBaseRevision: 4,
    eraOffsetYears: -8,
    seasonOverride: "spring",
    destructionStateOverride: "intact",
    pinnedAssetVersions: { "asset-imperial-palace": "1.0.0" },
    assetVariantBindings: {},
    costumeOverrides: {},
    canonRuleOverrides: {},
    activeEpisodeCount: 10,
    totalCutCount: 28,
  },
]);

const DEMO_DUO_PARTNERS: readonly [DuoPartnerAssignment, DuoPartnerAssignment] = Object.freeze([
  {
    partnerId: "partner-writer",
    displayNameKo: "글작가",
    roleKind: "script_director",
    writeScopes: ["story_camera_beat", "bg3d_lighting_rig"],
  },
  {
    partnerId: "partner-artist",
    displayNameKo: "그림작가",
    roleKind: "main_artist",
    writeScopes: ["ink_paint_layer", "lettering_sfx"],
  },
] as const);

function resolveInitialTab(candidate: OrgWorldviewTabId | undefined): OrgWorldviewTabId {
  return TABS.some((tab) => tab.id === candidate) ? (candidate as OrgWorldviewTabId) : TABS[0].id;
}

export function StudioOrgWorldview3dPanel({
  initialTab,
  className = "",
}: StudioOrgWorldview3dPanelProps = {}): ReactElement {
  const uid = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [activeTab, setActiveTab] = useState<OrgWorldviewTabId>(() => resolveInitialTab(initialTab));
  const [statusMessage, setStatusMessage] = useState<string>(
    "조직 규모별 3D 라우팅과 다작품 세계관 파급 분석 엔진이 준비됐어요.",
  );

  // ① 조직 규모·3D 라우팅 상태
  const [selectedTier, setSelectedTier] = useState<OrganizationScaleTier>("small_studio");
  const [assetImportance, setAssetImportance] = useState<"background_prop" | "hero_key_asset">("hero_key_asset");
  const [localBlenderReady, setLocalBlenderReady] = useState<boolean>(true);
  const [byokGpuReady, setByokGpuReady] = useState<boolean>(false);

  const tierProfile = useMemo(() => getOrganizationTierProfile(selectedTier), [selectedTier]);
  const routingDecision = useMemo(
    () =>
      route3dAssetGenerationWorkflow({
        tier: selectedTier,
        assetImportance,
        localBlenderBridgeReady: localBlenderReady,
        byokGpuClusterReady: selectedTier === "enterprise" ? byokGpuReady : false,
        estimatedCloudCredits: assetImportance === "hero_key_asset" ? 50 : 20,
        monthlyCreditsUsed: Math.round(tierProfile.defaultMonthlyCreditCap * 0.65),
      }),
    [assetImportance, byokGpuReady, localBlenderReady, selectedTier, tierProfile.defaultMonthlyCreditCap],
  );

  // ② 공유 3D 원본 에셋 + 변형 브랜치 + 파급 범위 분석 상태
  const baseAsset = useMemo(
    () =>
      createShared3dAssetBase({
        assetId: "asset-imperial-palace",
        orgId: "org-blue-atelier",
        nameKo: "황궁 중앙 광장 3D 마스터",
        semanticVersion: "1.0.0",
        geometryChecksum: DEMO_GEOM_SHA,
        defaultSkinId: "skin-daylight-marble",
        compression: {
          triangleCount: 48_000,
          maxTrianglesAllowed: 80_000,
          textureMemoryMb: 24,
          maxTextureMemoryMb: 64,
          meshoptCompressed: true,
          ktx2TexturesEncoded: true,
          nonManifoldEdgeCount: 0,
          looseVertexCount: 0,
          geometryBytes: 4_200_000,
        },
        rightsBom: {
          rightsBomId: "bom-palace-master-01",
          licenseTier: "enterprise_multi_media",
          allowedIpScopes: ["webtoon", "anime", "game", "merch", "publishing", "ar_vr"],
          c2paStatus: "verified_signed",
          c2paManifestHash: DEMO_C2PA_SHA,
          aiTrainingOptOut: true,
          commercialCleared: true,
          licenseExpiresAtMs: FIXED_DEMO_NOW_MS + 86_400_000 * 365,
        },
        supportedLodLevels: [0, 1, 2],
        watertightWallThicknessMm: 2.2,
        createdAtMs: FIXED_DEMO_NOW_MS,
      }),
    [],
  );

  const [variants, setVariants] = useState<readonly Shared3dAssetVariantBranch[]>(() => [
    branchShared3dAssetVariant(baseAsset, [], {
      tier: "small_studio",
      variantId: "var-winter-night",
      variantVersion: "1.1.0",
      kind: "delit_skin",
      labelKo: "겨울 야간 설경 스킨",
      skinId: "skin-winter-night",
      season: "winter",
      destructionState: "intact",
      materialOverrideChecksum: `sha256:${"d".repeat(64)}`,
      createdAtMs: FIXED_DEMO_NOW_MS + 1_000,
    }),
  ]);
  const [selectedChangeKind, setSelectedChangeKind] = useState<SharedChangeKind>("asset_geometry_breaking");

  const blastReport = useMemo(
    () =>
      computeSharedAssetBlastRadius({
        baseWorldview: DEMO_WORLDVIEW,
        titleDeltas: DEMO_TITLE_DELTAS,
        changeKind: selectedChangeKind,
        targetId: selectedChangeKind === "canon_rule_changed" ? "rule-magic-conservation" : "asset-imperial-palace",
        targetVariantId: selectedChangeKind === "asset_material_skin_update" ? "var-winter-night" : undefined,
      }),
    [selectedChangeKind],
  );

  const handleBranchSkin = (): void => {
    const nextIdx = variants.length + 1;
    const hexDigit = (nextIdx % 16).toString(16);
    try {
      const nextBranch = branchShared3dAssetVariant(baseAsset, variants, {
        tier: "small_studio",
        variantId: `var-skin-branch-${nextIdx}`,
        variantVersion: `1.${nextIdx}.0`,
        kind: "delit_skin",
        labelKo: `우천 황혼 변형 스킨 #${nextIdx}`,
        skinId: `skin-rain-dusk-${nextIdx}`,
        season: "autumn",
        destructionState: "weathered",
        materialOverrideChecksum: `sha256:${hexDigit.repeat(64)}`,
        createdAtMs: FIXED_DEMO_NOW_MS + nextIdx * 1_000,
      });
      setVariants((prev) => [...prev, nextBranch]);
      setStatusMessage(`지오메트리 복제 없이 변형 스킨(${nextBranch.labelKo})을 분기했어요.`);
    } catch (caught: unknown) {
      setStatusMessage(
        caught instanceof Error ? caught.message : "현재 조직 티어의 스킨 분기 상한에 도달했어요.",
      );
    }
  };

  // ③ 듀오 협업 핸드셰이크 + 정산 + 멀티미디어 출고 게이트 상태
  const [selectedExportTarget, setSelectedExportTarget] = useState<MultiMediaExportTarget>("webtoon_npr");

  const duoHandshake = useMemo(
    () =>
      validateDuoSplitRoleHandshake({
        episodeId: "ep-14",
        cutId: "ep14-cut-07",
        actingPartnerId: "partner-writer",
        requestedWriteScope: "story_camera_beat",
        partners: DEMO_DUO_PARTNERS,
        activeLocks: [
          { scope: "ink_paint_layer", holderPartnerId: "partner-artist", expiresAtMs: FIXED_DEMO_NOW_MS + 60_000 },
        ],
        serverNowMs: FIXED_DEMO_NOW_MS,
        cameraPlacement: { cameraRigId: "cam-hero-low", focalLengthMm: 35, pinLayerX: 420, pinLayerY: 180 },
        scriptStageCanon: {
          timeOfDay: "night",
          weather: "rain",
          characterWardrobes: { "char-aria": "raincoat-dark" },
        },
        live3dStageState: {
          lightingTimeOfDay: "day",
          weatherPreset: "clear",
          characterCostumes: { "char-aria": "school-uniform" },
        },
      }),
    [],
  );

  const duoSettlement = useMemo(
    () =>
      settleDuoRevenueAndCreditLedger({
        titleId: "title-main-series",
        episodeId: "ep-14",
        grossRevenueKrw: 1_000_003,
        sharedCreditPool: 120,
        stakeholders: [
          { stakeholderId: "partner-artist", displayName: "그림작가", role: "original-creator", shareBps: 6_000 },
          { stakeholderId: "partner-writer", displayName: "글작가", role: "co-writer", shareBps: 4_000 },
        ],
        rightsBomIds: ["bom-palace-master-01"],
        settledAtMs: FIXED_DEMO_NOW_MS,
      }),
    [],
  );

  const exportGate = useMemo(
    () =>
      evaluateMultiMediaExportGate({
        tier: "enterprise",
        target: selectedExportTarget,
        asset: baseAsset,
        commercialExport: true,
        recipientKind: "internal_team",
        serverNowMs: FIXED_DEMO_NOW_MS,
      }),
    [baseAsset, selectedExportTarget],
  );

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let nextIndex: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % TABS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = TABS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextTab = TABS[nextIndex];
    if (nextTab) {
      setActiveTab(nextTab.id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <section
      aria-label="팀 3D 세계관 공유 및 거버넌스 작업대"
      data-testid="studio-org-worldview-3d-panel"
      className={`rounded-2xl border border-line bg-card p-4 shadow-sm sm:p-5 ${className}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
            Shared 3D Worldview Ecosystem
          </p>
          <h3 className="mt-1 font-display text-lg font-bold text-fg [text-wrap:balance] [word-break:keep-all]">
            팀 3D 세계관 공유 · 파급 범위 · 출고 거버넌스
          </h3>
          <p className="mt-1 text-xs leading-5 text-fg-3 [word-break:keep-all]">
            1인 작가부터 대형 스튜디오까지 하나의 3D 원본을 복제 없이 분기하고, 다작품 세계관 변경의 파급 범위와 권리 출고를 점검해요.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1 text-xs font-semibold text-fg-2 tabular-nums">
          <Building2 size={14} aria-hidden="true" />
          변형 스킨 {variants.length}/{tierProfile.maxDelitSkinsPerGeometry}
        </span>
      </header>

      <div
        role="status"
        aria-live="polite"
        className="mt-3 rounded-xl border border-line bg-panel/60 px-3 py-2 text-xs text-fg-2 [word-break:keep-all]"
      >
        {statusMessage}
      </div>

      <div
        role="tablist"
        aria-label="팀 3D 세계관 공유 기능 탭"
        className="mt-4 flex flex-wrap gap-2"
      >
        {TABS.map((tab, index) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => { tabRefs.current[index] = el; }}
              id={`${uid}-tab-${tab.id}`}
              role="tab"
              type="button"
              aria-selected={selected}
              aria-controls={`${uid}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={selected ? BTN_SOLID : BTN_OUTLINE}
            >
              {tab.labelKo}
            </button>
          );
        })}
      </div>

      <div
        id={`${uid}-panel-tier-routing`}
        role="tabpanel"
        aria-labelledby={`${uid}-tab-tier-routing`}
        hidden={activeTab !== "tier-routing"}
        className="mt-4 space-y-4"
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label="조직 규모 선택">
          {ORGANIZATION_SCALE_TIERS.map((tier) => (
            <button
              key={tier}
              type="button"
              aria-pressed={selectedTier === tier}
              onClick={() => {
                setSelectedTier(tier);
                setStatusMessage(`${ORGANIZATION_SCALE_LABELS_KO[tier]} 역량 프로필과 3D 라우팅 기준을 불러왔어요.`);
              }}
              className={selectedTier === tier ? BTN_SOLID : BTN_OUTLINE}
            >
              {ORGANIZATION_SCALE_LABELS_KO[tier]}
            </button>
          ))}
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-line bg-panel/50 p-4">
            <h4 className="flex items-center gap-1.5 text-sm font-bold text-fg">
              <Layers size={15} aria-hidden="true" />
              3D 작업 라우팅 조건
            </h4>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={assetImportance === "background_prop"}
                onClick={() => setAssetImportance("background_prop")}
                className={assetImportance === "background_prop" ? BTN_SOLID : BTN_OUTLINE}
              >
                배경 소품
              </button>
              <button
                type="button"
                aria-pressed={assetImportance === "hero_key_asset"}
                onClick={() => setAssetImportance("hero_key_asset")}
                className={assetImportance === "hero_key_asset" ? BTN_SOLID : BTN_OUTLINE}
              >
                히어로 핵심 에셋
              </button>
              <button
                type="button"
                aria-pressed={localBlenderReady}
                onClick={() => setLocalBlenderReady((prev) => !prev)}
                className={localBlenderReady ? BTN_SOLID : BTN_OUTLINE}
              >
                로컬 Blender {localBlenderReady ? "연결됨" : "미연결"}
              </button>
              {selectedTier === "enterprise" ? (
                <button
                  type="button"
                  aria-pressed={byokGpuReady}
                  onClick={() => setByokGpuReady((prev) => !prev)}
                  className={byokGpuReady ? BTN_SOLID : BTN_OUTLINE}
                >
                  사내 BYOK GPU {byokGpuReady ? "활성" : "비활성"}
                </button>
              ) : null}
            </div>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
              <dt className="font-semibold text-fg-3">선택 레인</dt>
              <dd className="font-bold text-fg" data-testid="org-worldview-routing-lane">
                {ROUTING_LANE_LABELS_KO[routingDecision.lane] ?? routingDecision.lane}
              </dd>
              <dt className="font-semibold text-fg-3">예상 크레딧</dt>
              <dd className="tabular-nums text-fg">{routingDecision.estimatedCreditCost} cr</dd>
              <dt className="font-semibold text-fg-3">판단 근거</dt>
              <dd className="text-fg-2 [word-break:keep-all]">{routingDecision.reasonKo}</dd>
            </dl>
          </div>

          <div className="rounded-xl border border-line bg-panel/50 p-4">
            <h4 className="flex items-center gap-1.5 text-sm font-bold text-fg">
              <Users size={15} aria-hidden="true" />
              {tierProfile.labelKo} 핵심 한도
            </h4>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs tabular-nums">
              <dt className="font-semibold text-fg-3">월 크레딧 안전 상한</dt>
              <dd className="text-fg">{tierProfile.defaultMonthlyCreditCap.toLocaleString("ko-KR")} cr</dd>
              <dt className="font-semibold text-fg-3">회차 동시 체크아웃 컷</dt>
              <dd className="text-fg">최대 {tierProfile.episodeCheckoutCutCapacity}컷</dd>
              <dt className="font-semibold text-fg-3">지오메트리당 스킨 분기</dt>
              <dd className="text-fg">최대 {tierProfile.maxDelitSkinsPerGeometry}종</dd>
              <dt className="font-semibold text-fg-3">다작품 세계관 계승</dt>
              <dd className="text-fg">{tierProfile.multiTitleWorldviewInheritance ? "지원" : "단일 작품"}</dd>
              <dt className="font-semibold text-fg-3">IP 허용 범위</dt>
              <dd className="text-fg-2">{tierProfile.fineGrainedRbacIpScopes.join(", ")}</dd>
            </dl>
          </div>
        </div>
      </div>

      <div
        id={`${uid}-panel-worldview-blast`}
        role="tabpanel"
        aria-labelledby={`${uid}-tab-worldview-blast`}
        hidden={activeTab !== "worldview-blast"}
        className="mt-4 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel/50 p-3.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-fg">{baseAsset.nameKo} ({baseAsset.semanticVersion})</p>
            <p className="mt-0.5 text-[11px] text-fg-3 tabular-nums">
              삼각형 {baseAsset.compression.triangleCount.toLocaleString("ko-KR")} · 텍스처 {baseAsset.compression.textureMemoryMb}MB · 비매니폴드 0 · Meshopt+KTX2 검증 완료
            </p>
          </div>
          <button type="button" onClick={handleBranchSkin} className={BTN_SOLID}>
            <GitBranch size={14} aria-hidden="true" />
            비복제 스킨 분기 추가
          </button>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="파급 분석 변경 유형">
          {CHANGE_KIND_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={selectedChangeKind === opt.id}
              onClick={() => setSelectedChangeKind(opt.id)}
              className={selectedChangeKind === opt.id ? BTN_SOLID : BTN_OUTLINE}
            >
              {opt.labelKo}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-line bg-panel/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-fg">{DEMO_WORLDVIEW.nameKo} 파급 범위 결과</h4>
            <span
              data-testid="org-worldview-blast-summary"
              className="rounded-full bg-raised px-2.5 py-1 text-xs font-bold text-fg tabular-nums"
            >
              직접 영향 {blastReport.totalImpactedTitles}작품 · 보호 {blastReport.totalShieldedTitles}작품 · 영향 컷 {blastReport.totalImpactedCuts}컷
            </span>
          </div>
          <ul className="mt-3 space-y-2">
            {blastReport.titleImpacts.map((impact) => (
              <li
                key={impact.titleId}
                className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-fg">{impact.titleNameKo}</p>
                  <p className="mt-0.5 text-fg-3 [word-break:keep-all]">{impact.recommendedActionKo}</p>
                </div>
                <span className="shrink-0 rounded-md bg-raised px-2 py-0.5 font-semibold text-fg-2 tabular-nums">
                  {impact.status === "direct_impact" ? `직접 영향 (${impact.impactedCutCount}컷)` : "버전 고정 보호"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div
        id={`${uid}-panel-duo-enterprise-gate`}
        role="tabpanel"
        aria-labelledby={`${uid}-tab-duo-enterprise-gate`}
        hidden={activeTab !== "duo-enterprise-gate"}
        className="mt-4 grid gap-3 lg:grid-cols-2"
      >
        <div className="rounded-xl border border-line bg-panel/50 p-4">
          <h4 className="flex items-center gap-1.5 text-sm font-bold text-fg">
            <AlertTriangle size={15} aria-hidden="true" />
            2인 듀오 분리 잠금 · 정산 검증
          </h4>
          <p className="mt-2 text-xs text-fg-2 [word-break:keep-all]">
            글작가 쓰기 영역 승인: <strong>{duoHandshake.allowed ? "허용" : "차단"}</strong> · 대본-3D 어긋남 경고{" "}
            <strong className="tabular-nums">{duoHandshake.canonDriftAlerts.length}건</strong>
          </p>
          <p className="mt-1.5 text-xs text-fg-3 tabular-nums">
            정수 정산 원장(1,000,003원 · 120cr):{" "}
            {duoSettlement.ok
              ? duoSettlement.krwAllocations
                  .map((line) => `${line.displayName} ${line.amountKrw.toLocaleString("ko-KR")}원`)
                  .join(" / ")
              : duoSettlement.messageKo}
          </p>
        </div>

        <div className="rounded-xl border border-line bg-panel/50 p-4">
          <h4 className="flex items-center gap-1.5 text-sm font-bold text-fg">
            <ShieldCheck size={15} aria-hidden="true" />
            멀티미디어 권리·C2PA 출고 게이트
          </h4>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {EXPORT_TARGETS.map((target) => (
              <button
                key={target.id}
                type="button"
                aria-pressed={selectedExportTarget === target.id}
                onClick={() => setSelectedExportTarget(target.id)}
                className={selectedExportTarget === target.id ? BTN_SOLID : BTN_OUTLINE}
              >
                {target.labelKo}
              </button>
            ))}
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
            <CheckCircle2 size={14} className="shrink-0 text-accent" aria-hidden="true" />
            {exportGate.allowed
              ? `출고 승인 완료 (${exportGate.requiredIpScope} 권리 · C2PA 서명 검증)`
              : exportGate.blockReasonsKo[0] ?? "권리·매니폴드 조건이 충족되지 않았어요."}
          </p>
        </div>
      </div>
    </section>
  );
}
