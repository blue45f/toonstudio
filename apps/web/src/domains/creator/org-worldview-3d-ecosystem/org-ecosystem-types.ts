/**
 * 4단계 조직 규모(1인 작가 · 2인 듀오 · 소규모 스튜디오 · 대규모 기업/IP 제작사)
 * 3D 에셋 공유·세계관 계승·협업·거버넌스 생태계의 순수 TypeScript 도메인 타입 계약.
 */

import {
  deepFreeze,
  type HmacSha256Digest,
  type Sha256Digest,
} from "../org-universe-and-asset-vault/org-ledger-crypto";

/** 조직 규모 4단계 식별자. */
export type OrganizationScaleTier = "solo" | "duo" | "small_studio" | "enterprise";

export const ORGANIZATION_SCALE_TIERS: readonly OrganizationScaleTier[] = deepFreeze([
  "solo",
  "duo",
  "small_studio",
  "enterprise",
] as const);

export const ORGANIZATION_SCALE_LABELS_KO: Readonly<Record<OrganizationScaleTier, string>> =
  deepFreeze({
    solo: "1인 작가",
    duo: "2인 듀오 (글·그림 / 메인·어시)",
    small_studio: "소규모 스튜디오 (3~15인)",
    enterprise: "대규모 기업·IP 제작사·플랫폼 (15~500+인)",
  });

/** 3D 생성·가공 워크플로 라우팅 경로. */
export type Workflow3dRoutingLane =
  | "local_blender_zero_cost"
  | "procedural_wasm_zero_cost"
  | "cloud_mcp_hero_escalation"
  | "byok_onprem_gpu_farm";

/** 기업·멀티라벨 IP 권리 범위. */
export type IpScopeLicense =
  | "webtoon"
  | "anime"
  | "game"
  | "merch"
  | "publishing"
  | "ar_vr";

export const IP_SCOPE_LICENSES: readonly IpScopeLicense[] = deepFreeze([
  "webtoon",
  "anime",
  "game",
  "merch",
  "publishing",
  "ar_vr",
] as const);

/** 크로스미디어 마스터 허브 출고 포맷. */
export type MultiMediaExportTarget =
  | "webtoon_npr"
  | "anime_vrma"
  | "game_glb_lod"
  | "ar_usdz"
  | "merch_3mf";

export const MULTI_MEDIA_TARGET_TO_IP_SCOPE: Readonly<
  Record<MultiMediaExportTarget, IpScopeLicense>
> = deepFreeze({
  webtoon_npr: "webtoon",
  anime_vrma: "anime",
  game_glb_lod: "game",
  ar_usdz: "ar_vr",
  merch_3mf: "merch",
});

/** 2인 듀오 비충돌 쓰기 권한 영역(4개 상호 배타 영역). */
export type DuoWriteScope =
  | "story_camera_beat"
  | "ink_paint_layer"
  | "bg3d_lighting_rig"
  | "lettering_sfx";

export const DUO_WRITE_SCOPES: readonly DuoWriteScope[] = deepFreeze([
  "story_camera_beat",
  "ink_paint_layer",
  "bg3d_lighting_rig",
  "lettering_sfx",
] as const);

/** 글로벌 8개 권역 로컬라이징 언어·지역 코드. */
export type GlobalLocalizationLocale =
  | "ko-KR"
  | "ja-JP"
  | "en-US"
  | "zh-TW"
  | "th-TH"
  | "id-ID"
  | "fr-FR"
  | "es-ES";

export const GLOBAL_8_LOCALES: readonly GlobalLocalizationLocale[] = deepFreeze([
  "ko-KR",
  "ja-JP",
  "en-US",
  "zh-TW",
  "th-TH",
  "id-ID",
  "fr-FR",
  "es-ES",
] as const);

export const GLOBAL_LOCALE_CURRENCY_CODES: Readonly<Record<GlobalLocalizationLocale, string>> =
  deepFreeze({
    "ko-KR": "KRW",
    "ja-JP": "JPY",
    "en-US": "USD",
    "zh-TW": "TWD",
    "th-TH": "THB",
    "id-ID": "IDR",
    "fr-FR": "EUR",
    "es-ES": "EUR",
  });

/** 연령 심의 등급. */
export type AgeRatingTier = "all" | "12+" | "15+" | "19+";

export const AGE_RATING_ORDER: Readonly<Record<AgeRatingTier, number>> = deepFreeze({
  all: 0,
  "12+": 1,
  "15+": 2,
  "19+": 3,
});

/** 에셋 상업 라이선스 등급. */
export type AssetLicenseTier =
  | "personal_non_commercial"
  | "solo_commercial"
  | "team_seat_pool"
  | "enterprise_multi_media"
  | "in_house_owned";

/** C2PA 출처 서명 상태. */
export type C2paProvenanceStatus =
  | "verified_signed"
  | "missing_manifest"
  | "signature_invalid"
  | "revoked";

/** 3D 에셋 파생 변형 종류(원본 지오메트리 비복제). */
export type AssetVariantKind =
  | "delit_skin"
  | "seasonal"
  | "destruction_state"
  | "localized_signage";

export type DestructionState = "intact" | "weathered" | "damaged" | "ruined";
export type SeasonKind = "spring" | "summer" | "autumn" | "winter";
export type TimeOfDayKind = "dawn" | "day" | "sunset" | "night";
export type WeatherKind = "clear" | "rain" | "snow" | "fog" | "storm";

/** KTX2 / Meshopt 3D 메쉬 경량화 예산 검사 정보. */
export interface MeshCompressionBudget {
  readonly triangleCount: number;
  readonly maxTrianglesAllowed: number;
  readonly textureMemoryMb: number;
  readonly maxTextureMemoryMb: number;
  readonly meshoptCompressed: boolean;
  readonly ktx2TexturesEncoded: boolean;
  readonly nonManifoldEdgeCount: number;
  readonly looseVertexCount: number;
  readonly geometryBytes: number;
}

/** 3D 에셋 Rights BOM · C2PA 컴플라이언스 메타데이터. */
export interface RightsBomComplianceRecord {
  readonly rightsBomId: string;
  readonly licenseTier: AssetLicenseTier;
  readonly allowedIpScopes: readonly IpScopeLicense[];
  readonly c2paStatus: C2paProvenanceStatus;
  readonly c2paManifestHash: Sha256Digest | null;
  readonly aiTrainingOptOut: boolean;
  readonly commercialCleared: boolean;
  readonly licenseExpiresAtMs: number | null;
}

/** 공유 3D 원본 에셋(지오메트리 단일 원본). */
export interface Shared3dAssetBase {
  readonly assetId: string;
  readonly orgId: string;
  readonly nameKo: string;
  readonly semanticVersion: string;
  readonly geometryChecksum: Sha256Digest;
  readonly defaultSkinId: string;
  readonly compression: MeshCompressionBudget;
  readonly rightsBom: RightsBomComplianceRecord;
  readonly supportedLodLevels: readonly number[];
  readonly watertightWallThicknessMm: number | null;
  readonly createdAtMs: number;
  readonly assetDigest: Sha256Digest;
}

/** 지오메트리 비복제 시맨틱 변형 브랜치(v1.0 → v1.1 등). */
export interface Shared3dAssetVariantBranch {
  readonly variantId: string;
  readonly parentAssetId: string;
  readonly parentVersion: string;
  readonly variantVersion: string;
  readonly kind: AssetVariantKind;
  readonly labelKo: string;
  readonly inheritedGeometryChecksum: Sha256Digest;
  readonly geometryDuplicated: false;
  readonly sharedGeometryBytesSaved: number;
  readonly skinId?: string;
  readonly season?: SeasonKind;
  readonly destructionState?: DestructionState;
  readonly locale?: GlobalLocalizationLocale;
  readonly materialOverrideChecksum: Sha256Digest;
  readonly createdAtMs: number;
  readonly branchDigest: Sha256Digest;
}

/** 에피소드 간 1인·팀 연속성 추적 항목(소품·의상·흉터 상태). */
export interface ContinuityStateRecord {
  readonly characterId: string;
  readonly episodeNumber: number;
  readonly costumeId: string;
  readonly activePropIds: readonly string[];
  readonly permanentScarIds: readonly string[];
}

/** 세계관 정본 규칙 항목. */
export interface WorldviewCanonRule {
  readonly ruleId: string;
  readonly category: "era" | "geography" | "physics_magic" | "character_state" | "visual_tone";
  readonly statementKo: string;
  readonly immutable: boolean;
}

/** 스튜디오·기업 상위 공통 세계관 정본. */
export interface BaseWorldview {
  readonly worldviewId: string;
  readonly orgId: string;
  readonly nameKo: string;
  readonly baseRevision: number;
  readonly baseEraYear: number;
  readonly defaultSeason: SeasonKind;
  readonly defaultDestructionState: DestructionState;
  readonly defaultLocale: GlobalLocalizationLocale;
  readonly sharedAssetIds: readonly string[];
  readonly canonRules: readonly WorldviewCanonRule[];
  readonly baselineCostumes: Readonly<Record<string, string>>;
}

/** 자식 타이틀별 델타 오버라이드("+10년 뒤 폐허", "겨울 눈", "일본 간판" 등). */
export interface TitleDeltaOverride {
  readonly titleId: string;
  readonly titleNameKo: string;
  readonly orgId: string;
  readonly parentWorldviewId: string;
  readonly pinnedBaseRevision: number;
  readonly activeEpisodeCount: number;
  readonly totalCutCount: number;
  readonly eraOffsetYears: number;
  readonly seasonOverride?: SeasonKind;
  readonly destructionStateOverride?: DestructionState;
  readonly localeSignageOverride?: GlobalLocalizationLocale;
  readonly assetVariantBindings: Readonly<Record<string, string>>;
  readonly pinnedAssetVersions: Readonly<Record<string, string>>;
  readonly costumeOverrides: Readonly<Record<string, string>>;
  readonly canonRuleOverrides: Readonly<Record<string, string>>;
  readonly enterpriseStewardOverrideApproved?: boolean;
}

/** 기업 RBAC 역할 및 행동 열거형. */
export type EnterpriseRbacRole =
  | "ip_executive_pd"
  | "worldview_steward"
  | "label_director"
  | "internal_3d_artist"
  | "localization_qa"
  | "external_vendor";

export type EnterpriseRbacAction =
  | "manage_federated_worldview"
  | "publish_shared_3d_master"
  | "export_cross_media_master"
  | "configure_byok_gpu_budget"
  | "run_locale_preflight"
  | "edit_assigned_cut_proxy"
  | "download_unwatermarked_master";

export const ENTERPRISE_RBAC_ROLES: readonly EnterpriseRbacRole[] = deepFreeze([
  "ip_executive_pd",
  "worldview_steward",
  "label_director",
  "internal_3d_artist",
  "localization_qa",
  "external_vendor",
] as const);

export const ENTERPRISE_RBAC_ACTIONS: readonly EnterpriseRbacAction[] = deepFreeze([
  "manage_federated_worldview",
  "publish_shared_3d_master",
  "export_cross_media_master",
  "configure_byok_gpu_budget",
  "run_locale_preflight",
  "edit_assigned_cut_proxy",
  "download_unwatermarked_master",
] as const);

/** 외주 3D 메쉬/렌더 포렌식 비가시 워터마크 바인딩 결과. */
export interface ForensicWatermarkBinding {
  readonly watermarkId: string;
  readonly vendorId: string;
  readonly titleId: string;
  readonly episodeId: string;
  readonly assetId: string;
  readonly assetChecksum: Sha256Digest;
  readonly channels: readonly ("mesh_vertex_quantization" | "npr_render_frequency")[];
  readonly payloadFingerprint: Sha256Digest;
  readonly signatureMac: HmacSha256Digest;
  readonly issuedAtMs: number;
}
