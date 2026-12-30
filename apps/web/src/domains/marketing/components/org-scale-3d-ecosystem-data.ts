/**
 * 4단계 조직 규모별 3D 에셋·세계관 공유 생태계 & 멀티-툴 3D 파이프라인 정본 데이터.
 *
 * 작성 원칙:
 * - 현재 적용(current)과 단계 확장(roadmap)을 엄격히 분리하고, 미구현 기능이나 임의 지표를 꾸미지 않는다.
 * - 모든 current 근거 경로(evidencePath)는 실제 저장소 파일만 참조한다.
 * - 경쟁사·특정 외부 상표명 및 번역투·과장 표현을 배제한다.
 */

export type OrgScaleLocale = "ko" | "en";

export interface OrgScaleText {
  readonly ko: string;
  readonly en: string;
}

export type OrgTierId = "solo" | "duo" | "small-studio" | "enterprise-ip";
export type CapabilityMaturity = "current" | "roadmap";
export type PipelineStageId =
  | "concept-input"
  | "zero-cost-prep"
  | "topology-parts"
  | "blender-vrm"
  | "optimize-rights-gate";

export interface OrgTierCapability {
  readonly id: string;
  readonly category: OrgScaleText;
  readonly title: OrgScaleText;
  readonly detail: OrgScaleText;
  readonly maturity: CapabilityMaturity;
  readonly honestNote: OrgScaleText;
  readonly evidencePath?: string;
}

export interface OrgTierSpec {
  readonly id: OrgTierId;
  readonly label: OrgScaleText;
  readonly shortTabLabel: OrgScaleText;
  readonly headcountBadge: OrgScaleText;
  readonly summary: OrgScaleText;
  readonly assetSharingModel: OrgScaleText;
  readonly canonGovernanceModel: OrgScaleText;
  readonly activePipelineStageIds: readonly PipelineStageId[];
  readonly capabilities: readonly OrgTierCapability[];
}

export interface MultiToolPipelineStage {
  readonly id: PipelineStageId;
  readonly stepNumber: string;
  readonly shortLabel: OrgScaleText;
  readonly detail: OrgScaleText;
  readonly maturity: CapabilityMaturity;
  readonly evidencePath: string;
}

export interface CrossEngineRecipe {
  readonly id: string;
  readonly badge: OrgScaleText;
  readonly title: OrgScaleText;
  readonly summary: OrgScaleText;
  readonly outputFormats: readonly string[];
  readonly maturity: CapabilityMaturity;
  readonly honestScope: OrgScaleText;
  readonly recommendedTiers: readonly OrgTierId[];
  readonly evidencePath: string;
}

const bi = (ko: string, en: string): OrgScaleText => ({ ko, en });

export const MATURITY_LABELS: Readonly<Record<CapabilityMaturity, OrgScaleText>> = Object.freeze({
  current: bi("현재 적용", "Current"),
  roadmap: bi("단계 확장", "Roadmap"),
});

export const ORG_SCALE_TIERS: readonly OrgTierSpec[] = Object.freeze([
  {
    id: "solo",
    label: bi("1인 작가", "Solo Creator"),
    shortTabLabel: bi("1인 작가", "Solo"),
    headcountBadge: bi("1인 개인 작업실", "1 Creator"),
    summary: bi(
      "설치 없는 브라우저 로컬 저장소(OPFS SQLite)에 원고·캐릭터 시트·3D 배경을 직접 보관하고, 마감 전 상업 권리 점검까지 혼자 완결하는 구성입니다.",
      "Keeps episodes, character sheets and 3D sets inside local browser OPFS SQLite storage so one creator finishes drawing through pre-export rights checks alone.",
    ),
    assetSharingModel: bi(
      "개인 로컬 OPFS 보관함 + 기기 간 스냅샷 백업",
      "Local OPFS library + cross-device snapshot backup",
    ),
    canonGovernanceModel: bi(
      "단일 작품 캐릭터 Canon 시트 & 스토리바이블 직결",
      "Single-title character canon sheets linked to story bible",
    ),
    activePipelineStageIds: [
      "concept-input",
      "zero-cost-prep",
      "blender-vrm",
      "optimize-rights-gate",
    ],
    capabilities: [
      {
        id: "solo-local-opfs",
        category: bi("에셋 보관", "Asset Vault"),
        title: bi("로컬 OPFS SQLite 3D·원고 정본 저장", "Local OPFS SQLite 3D & Episode Authority"),
        detail: bi(
          "네트워크가 끊겨도 작업 중인 컷과 배치된 3D 씬을 로컬 저널링으로 보호하고 즉시 복구합니다.",
          "Protects active panels and placed 3D scenes with local journaling so drafts recover even offline.",
        ),
        maturity: "current",
        honestNote: bi(
          "브라우저 로컬 정본과 스냅샷 복구 동작. 대용량 원본 파일은 기기 저장 공간 한도 안에서 운용.",
          "Local authority and snapshot recovery are active within browser storage quota.",
        ),
        evidencePath: "apps/web/src/domains/creator/wasm64/core-runtime/studio-opfs-filesystem.ts",
      },
      {
        id: "solo-canon-sheet",
        category: bi("세계관 Canon", "Worldview Canon"),
        title: bi("캐릭터 Canon 시트 & 스토리바이블 교차 참조", "Character Canon Sheet & Story Bible Link"),
        detail: bi(
          "주연·조연의 외형 비율, 의상 팔레트, 소품 규칙을 작품 내부 바이블에 묶어 회차 간 작화 흔들림을 줄입니다.",
          "Binds character proportions, costume palettes and prop rules to the title bible to keep episodes consistent.",
        ),
        maturity: "current",
        honestNote: bi(
          "단일 작품 단위 캐릭터 시트·스토리바이블 교차 패널 현재 적용.",
          "Single-title character canon and story bible crosslink panels are live.",
        ),
        evidencePath: "apps/web/src/domains/creator/ai/canon/studio-character-canon.ts",
      },
      {
        id: "solo-rights-bom",
        category: bi("권리 검증", "Rights BOM"),
        title: bi("원고에 놓은 그림·3D 소재의 사용권 모아 보기", "License Table for Placed Images & 3D"),
        detail: bi(
          "페이지에 놓은 그림과 3D 소재의 출처·사용권을 표로 모으고, 확인하지 못한 것을 알려 줍니다. 내보내기를 막지는 않습니다.",
          "Collects the source and license of placed images and 3D assets into a table and flags unknowns. It does not block export.",
        ),
        maturity: "current",
        honestNote: bi(
          "글꼴·브러시와 메타데이터가 없는 외부 그림은 작가가 직접 확인해 적어야 합니다.",
          "Fonts, brushes and external images without provenance metadata have to be checked and written in by the creator.",
        ),
        evidencePath: "apps/web/src/domains/creator/assets/asset-rights-projection.ts",
      },
      {
        id: "solo-home-gpu",
        category: bi("연산 확장", "Compute Offload"),
        title: bi("개인 데스크톱 GPU E2EE 원격 3D 베이킹", "Personal Desktop GPU E2EE Remote Baking"),
        detail: bi(
          "태블릿·노트북에서 작업할 때 미공개 3D 씬을 제3자 서버 없이 본인 집 데스크톱 GPU로 암호화 전송해 연산합니다.",
          "Routes private 3D baking jobs from a tablet or laptop directly to the creator's own desktop GPU over E2EE.",
        ),
        maturity: "roadmap",
        honestNote: bi(
          "현재 기기 허브(/devices) 페어링 기반 마련 완료, P2P 홈 GPU 분산 베이킹은 단계 확장 예정.",
          "Device pairing foundation is live; P2P home GPU baking rollout is on the roadmap.",
        ),
      },
    ],
  },
  {
    id: "duo",
    label: bi("2인 듀오", "2-Person Duo"),
    shortTabLabel: bi("2인 듀오", "Duo"),
    headcountBadge: bi("글·그림 또는 메인·어시 2인", "2 Creators"),
    summary: bi(
      "글작가·그림작가 또는 메인·어시스턴트 2인이 같은 3D 배경과 캐릭터 시트를 덮어쓰기 사고 없이 나눠 쓰고, 비파괴 레드라인으로 검수를 끝내는 구성입니다.",
      "Lets writer-artist or lead-assistant pairs share 3D scenes and canon sheets without overwrite collisions while reviewing through non-destructive redlines.",
    ),
    assetSharingModel: bi(
      "바이너리 에셋 체크아웃 잠금 + 스냅샷 즉시 롤백",
      "Binary asset checkout lock + instant snapshot rollback",
    ),
    canonGovernanceModel: bi(
      "공유 스토리바이블 + 컷 단위 비파괴 레드라인 승인",
      "Shared story bible + cut-level non-destructive redline review",
    ),
    activePipelineStageIds: [
      "concept-input",
      "zero-cost-prep",
      "topology-parts",
      "blender-vrm",
      "optimize-rights-gate",
    ],
    capabilities: [
      {
        id: "duo-checkout-lock",
        category: bi("역할 분리·잠금", "Checkout & Lock"),
        title: bi("3D·원본 바이너리 체크아웃 잠금 & 레드라인 패치", "Binary Checkout Lock & Redline Patches"),
        detail: bi(
          "배경 파일과 VRM 에셋을 편집 중인 파트너에게 잠금 토큰을 부여하고, 수정 요청은 레이어 위 비파괴 패치로 제안합니다.",
          "Grants exclusive lock tokens during binary 3D edits and routes review notes as non-destructive patch proposals.",
        ),
        maturity: "current",
        honestNote: bi(
          "체크아웃 잠금·스냅샷 롤백·레드라인 승인 엔진 현재 적용.",
          "Checkout lock, snapshot rollback and redline approval engines are implemented.",
        ),
        evidencePath:
          "apps/web/src/domains/creator/asset-lock-rating-forensics/asset-checkout-lock-and-redline-patch.ts",
      },
      {
        id: "duo-seat-division",
        category: bi("레이어 분업", "Seat Division"),
        title: bi("선화·밑색·배경 역할별 레이어 좌석 분리", "Role-Based Layer Seat Division"),
        detail: bi(
          "메인 작가가 선화를 다듬는 동안 파트너가 밑색과 3D 배경 컷을 담당 레이어에서 동시에 진행합니다.",
          "Separates lineart, flatting and 3D background seats so two artists work concurrently without layer collisions.",
        ),
        maturity: "current",
        honestNote: bi(
          "라이브 좌석 분업 패널 현재 적용; 장시간 동시 접속 부하 검증은 지속 확대 중.",
          "Role-seat layer division bench is live; extended multi-hour stress validation continues.",
        ),
        evidencePath: "apps/web/src/domains/creator/live/StudioLiveLayerSeatDivisionBench.tsx",
      },
      {
        id: "duo-story-sync",
        category: bi("세계관 공유", "Shared Bible"),
        title: bi("대본·컷 브레이크다운 & 스토리바이블 연동", "Script Breakdown & Story Bible Crosslink"),
        detail: bi(
          "글작가가 입력한 대본에서 등장 인물·배경·소품 체크리스트를 자동 추출해 그림작가의 3D 씬 준비 시간을 줄입니다.",
          "Extracts characters, sets and props from scripts so the artist prepares 3D scenes straight from the bible.",
        ),
        maturity: "current",
        honestNote: bi(
          "스토리바이블 교차 패널과 6축 대본 브레이크다운 엔진 현재 적용.",
          "Story bible crosslink panel and script breakdown engine are implemented.",
        ),
        evidencePath: "apps/web/src/domains/creator/StoryBibleCrosslinkPanel.tsx",
      },
      {
        id: "duo-revenue-ledger",
        category: bi("권리·수익배분", "Rights & Split"),
        title: bi("2인 공동 창작 회차별 기여·수익 정산 원장", "Duo Episode Contribution & Split Ledger"),
        detail: bi(
          "글·그림·배경 기여 비율과 외부 에셋 구매 비용을 Rights BOM에 연결해 월간 정산 명세서로 자동 집계합니다.",
          "Links writing, drawing and asset purchase shares to Rights BOM records for monthly split statements.",
        ),
        maturity: "roadmap",
        honestNote: bi(
          "권리 크레딧 기본 모델(rights-credit.ts) 구현 완료; 자동 수익 정산 원장 출력은 단계 확장 예정.",
          "Base rights-credit model exists; automated split ledger generation is planned.",
        ),
      },
    ],
  },
  {
    id: "small-studio",
    label: bi("소규모 스튜디오 (3~15인)", "Small Studio (3–15)"),
    shortTabLabel: bi("소규모 스튜디오", "Studio 3–15"),
    headcountBadge: bi("3~15인 분업 팀", "3–15 Artists"),
    summary: bi(
      "PD·콘티·선화·채색·3D 배경·후보정 팀이 조직 소유 세계관과 공동 라이선스 에셋 풀을 공유하고, 10단계 웹툰 공정으로 매주 마감하는 구성입니다.",
      "Unites producers, lineart, coloring and 3D background artists around an organization-owned worldview, shared license pool and 10-stage weekly handoffs.",
    ),
    assetSharingModel: bi(
      "공동 라이선스 좌석 풀 + 만료 어시스트 자동 회수",
      "Shared commercial seat pool + automatic expiry revocation",
    ),
    canonGovernanceModel: bi(
      "조직 소유 세계관(읽기·편집·승인 3단 권한) + 변경 이력 감사",
      "Org-owned worldview (Read / Edit / Approve) + change audit log",
    ),
    activePipelineStageIds: [
      "zero-cost-prep",
      "topology-parts",
      "blender-vrm",
      "optimize-rights-gate",
    ],
    capabilities: [
      {
        id: "studio-org-worldview",
        category: bi("세계관 Canon 상속", "Org Worldview"),
        title: bi("조직 소유 세계관 서버 계약 & 작품별 3단 권한", "Org-Owned Worldview & 3-Tier Work Permissions"),
        detail: bi(
          "캐릭터 시트와 설정 정본을 조직이 소유하고, 연결된 작품마다 읽기·편집·승인 권한과 변경 승인을 서버에서 일관 강제합니다.",
          "Stores canonical sheets under the organization with server-enforced Read, Edit and Approve permissions per title.",
        ),
        maturity: "current",
        honestNote: bi(
          "무료 조직 기준 세계관 10개·캐릭터 100명·작품 연결 50건 서버 계약·패널 현재 적용.",
          "Server contract and panel are live (free tier: 10 worldviews, 100 characters, 50 work links).",
        ),
        evidencePath: "packages/contracts/src/org-worldview.ts",
      },
      {
        id: "studio-license-pool",
        category: bi("에셋 공유·좌석", "Asset Seat Pool"),
        title: bi("공동 구매 3D 에셋 좌석 배분 & 계약 만료 회수", "Shared 3D License Seat Pool & Expiry Revocation"),
        detail: bi(
          "개인용·공동용 라이선스 한도를 추적해 편집 좌석을 배분하고, 단기 어시스트 계약 종료 시 원본 접근을 즉시 회수합니다.",
          "Tracks personal vs co-use seat limits, assigns editable seats and revokes expired short-term assistant seats.",
        ),
        maturity: "current",
        honestNote: bi(
          "에셋 좌석 배분·EULA 준수 감사·만료 회수 스위트 현재 적용.",
          "Seat assignment, EULA audit and expiry revocation suite is live.",
        ),
        evidencePath:
          "apps/web/src/domains/creator/production-hub/ProductionAssetLicenseDistributionSuite.tsx",
      },
      {
        id: "studio-10stage-handoff",
        category: bi("공정 분업", "10-Stage Handoff"),
        title: bi("한국 웹툰 10단계 공정 핸드오프 & KTX2/Meshopt 최적화", "Korean 10-Stage Handoff & KTX2/Meshopt"),
        detail: bi(
          "3D 배경 담당이 KTX2·Meshopt으로 경량화한 씬을 넘기면 채색·후보정 팀이 브라우저에서 지연 없이 바로 컷을 합성합니다.",
          "Background artists hand off KTX2 and Meshopt optimized scenes so coloring and finishing teams composite cuts smoothly.",
        ),
        maturity: "current",
        honestNote: bi(
          "10단계 컷 핸드오프와 KTX2·Meshopt 런타임 현재 적용.",
          "10-stage handoff engine and KTX2/Meshopt runtimes are implemented.",
        ),
        evidencePath: "apps/web/src/domains/creator/pipeline-governance/korean-10stage-cut-handoff.ts",
      },
      {
        id: "studio-3d-delta-branch",
        category: bi("세계관 델타", "Scene Delta"),
        title: bi("외전·시즌2용 3D 배경 Canon 상속 & 델타(Delta) 오버라이드", "3D Set Canon Inheritance & Delta Overrides"),
        detail: bi(
          "원본 3D 건축 세트를 복제하지 않고 계절·파손·조명 변경분(Delta)만 얹어 시즌별·외전별 유지보수 비용을 낮춥니다.",
          "Applies season, damage or lighting deltas atop a canonical 3D architecture set without duplicating base meshes.",
        ),
        maturity: "roadmap",
        honestNote: bi(
          "현재 조직 세계관 변경 로그·5종 스킨 계획 엔진 구현 완료; 씬 그래프 델타 병합은 단계 확장 예정.",
          "Worldview change logs and 5-skin plans exist; scene-graph delta merging is on the roadmap.",
        ),
      },
    ],
  },
  {
    id: "enterprise-ip",
    label: bi("대규모 IP 기업 (15~500+인)", "Enterprise IP House (15–500+)"),
    shortTabLabel: bi("대규모 IP 기업", "Enterprise 15–500+"),
    headcountBadge: bi("15~500+인 멀티 IP 조직", "15–500+ Staff"),
    summary: bi(
      "다작·글로벌 동시 연재·외주 스튜디오가 얽힌 대형 IP 제작사가 SSO 보안, 다국어 식자 출고, 유출 채증, Rights BOM 감사를 통합 관리하는 구성입니다.",
      "Equips multi-title IP houses and outsourcing networks with OIDC SSO governance, multilingual lettering gates, leak forensics and Rights BOM enforcement.",
    ),
    assetSharingModel: bi(
      "전사 IP 에셋 카탈로그 + 외주사별 권한 격리 배포",
      "Enterprise IP catalog + isolated partner distribution",
    ),
    canonGovernanceModel: bi(
      "멀티 워크스페이스 롤업 + OIDC SSO + 승인자 감사 추적",
      "Multi-workspace rollup + OIDC SSO + approver audit trail",
    ),
    activePipelineStageIds: [
      "concept-input",
      "zero-cost-prep",
      "topology-parts",
      "blender-vrm",
      "optimize-rights-gate",
    ],
    capabilities: [
      {
        id: "ent-oidc-sso",
        category: bi("보안·인증", "Enterprise SSO"),
        title: bi("조직 OIDC SSO 로그인 & 멤버십 즉시 접근 회수", "Org OIDC SSO & Instant Membership Revocation"),
        detail: bi(
          "사내 계정 체계로 조직 표면을 통합 인증하고, 프로젝트 종료·퇴사 시 서버 멤버십 재조회로 세계관 접근을 즉시 회수합니다.",
          "Unifies org sign-in via OIDC SSO and revokes worldview access immediately upon membership removal.",
        ),
        maturity: "current",
        honestNote: bi(
          "조직 OIDC SSO 계약·API·설정 패널 및 조직 역할 매트릭스 현재 적용.",
          "OIDC SSO contracts, API endpoints and org role matrix are implemented.",
        ),
        evidencePath: "packages/contracts/src/organization-sso.ts",
      },
      {
        id: "ent-leak-forensics",
        category: bi("유출 채증·심의", "Leak Forensics"),
        title: bi("지각 해시(Perceptual Hash) 유출 채증 & 플랫폼 심의 게이트", "Perceptual Hash Leak Forensics & Rating Gate"),
        detail: bi(
          "크롭·재압축된 무단 유출본을 원본 컷 지문과 해밍 거리로 대조해 채증 영수증을 만들고, 연재 플랫폼 심의 기준을 사전 점검합니다.",
          "Matches cropped leaks against cut fingerprints via Hamming distance and runs platform age-rating preflight.",
        ),
        maturity: "current",
        honestNote: bi(
          "영역별 지각 해시 채증 영수증 및 플랫폼 심의 프리플라이트 현재 적용.",
          "Regional perceptual hash evidence receipts and platform rating preflight are live.",
        ),
        evidencePath:
          "apps/web/src/domains/creator/asset-lock-rating-forensics/platform-rating-and-leak-forensics.ts",
      },
      {
        id: "ent-global-localization",
        category: bi("글로벌 로컬라이징", "Localization"),
        title: bi("다국어 식자 자동 검증 & Rights BOM 출고 차단", "Multilingual Lettering Gate & Rights BOM Block"),
        detail: bi(
          "한·영·일 등 글로벌 언어별 말풍선 넘침과 플랫폼 세로 슬라이스 규격을 검사하고, 권리 미확인 3D 자산이 섞이면 출고를 차단합니다.",
          "Validates multilingual balloon overflow and vertical slice specs while blocking exports with unverified 3D assets.",
        ),
        maturity: "current",
        honestNote: bi(
          "다국어 식자·플랫폼 규격 게이트와 Fail-Closed Rights BOM 검증기 현재 적용.",
          "Multilingual lettering gate and fail-closed Rights BOM validator are live.",
        ),
        evidencePath:
          "apps/web/src/domains/creator/auto-qa-layout-spec/i18n-lettering-and-platform-gate.ts",
      },
      {
        id: "ent-forensic-watermark-royalty",
        category: bi("외주 워터마크·정산", "Watermark & Royalty"),
        title: bi("외주사별 비가시 포렌식 워터마크 자동 각인 & 멀티 IP 로열티 분배", "Partner Forensic Watermarking & Multi-IP Royalty Ledger"),
        detail: bi(
          "외주 스튜디오로 내려보내는 3D 씬·렌더 패스에 수신자 식별 워터마크를 자동 각인하고, 파생 굿즈·글로벌 판권 수익배분을 Rights BOM과 연결합니다.",
          "Stamps partner-scoped invisible forensic watermarks onto outbound 3D passes and ties merch/localization royalties to Rights BOM.",
        ),
        maturity: "roadmap",
        honestNote: bi(
          "지각 해시 대조와 Rights BOM 원천 데이터는 현재 적용; 외주 자동 각인·로열티 자동 분배는 단계 확장 예정.",
          "Perceptual hash matching and Rights BOM data are live; automated watermarking and royalty splits are planned.",
        ),
      },
    ],
  },
]);

export const MULTI_TOOL_PIPELINE_STAGES: readonly MultiToolPipelineStage[] = Object.freeze([
  {
    id: "concept-input",
    stepNumber: "01",
    shortLabel: bi("작가 원화·프롬프트", "Creator Art & Prompt"),
    detail: bi("단일 일러스트 · 설정 메모 입력", "Single illustration & brief"),
    maturity: "current",
    evidencePath: "apps/web/src/domains/creator/ai/canon/studio-character-canon.ts",
  },
  {
    id: "zero-cost-prep",
    stepNumber: "02",
    shortLabel: bi("0원 전처리 계획 (4면도·소품분해)", "Zero-Cost Prep Planner (4-View & Props)"),
    detail: bi("정·측·후면 정렬 · 소품 계층 분리 계획 커널", "4-view alignment & prop split planning kernel"),
    maturity: "current",
    evidencePath:
      "apps/web/src/domains/creator/scene-3d/modeling-npr-pipeline/multi-provider-3d-asset-pipeline.ts",
  },
  {
    id: "topology-parts",
    stepNumber: "03",
    shortLabel: bi("토폴로지 검증·매니폴드 검사 커널", "Topology & Manifold Validation Kernel"),
    detail: bi("매니폴드 무결성 검사·예산 규칙 검증 (UI 패널 연결 목표)", "Manifold checks & poly budget rules (UI mount target)"),
    maturity: "current",
    evidencePath:
      "apps/web/src/domains/creator/scene-3d/modeling-npr-pipeline/manifold-topology-validator.ts",
  },
  {
    id: "blender-vrm",
    stepNumber: "04",
    shortLabel: bi("Blender 5.3 컷어웨이·VRM 1.0/VRMA", "Blender 5.3 Cutaway · VRM 1.0/VRMA"),
    detail: bi("벽 컷어웨이 · 휴머노이드 리깅 · 모션", "Wall cutaway · humanoid rig · motion"),
    maturity: "current",
    evidencePath: "apps/web/src/domains/creator/bg3d/studio-bg3d-blender-bridge.ts",
  },
  {
    id: "optimize-rights-gate",
    stepNumber: "05",
    shortLabel: bi("KTX2+Meshopt+LOD + Rights BOM 게이트", "KTX2+Meshopt+LOD + Rights BOM Gate"),
    detail: bi("경량 압축 · LOD 예산 · 상업 권리 차단", "Compression · LOD cap · rights block"),
    maturity: "current",
    evidencePath: "apps/web/src/domains/creator/bg3d/studio-bg3d-ktx2-renderer-runtime.ts",
  },
]);

export const CROSS_ENGINE_3D_RECIPES: readonly CrossEngineRecipe[] = Object.freeze([
  {
    id: "one-sheet-to-30cut-vrm",
    badge: bi("레시피 01 · 캐릭터", "Recipe 01 · Character"),
    title: bi("1장 → 30컷 VRM 1.0", "1 Illustration → 30-Cut VRM 1.0"),
    summary: bi(
      "단일 캐릭터 설정화에서 4면도 전처리와 VRM 1.0 휴머노이드·MToon 셰이딩을 연결해 필수 30포즈와 멀티컷 패스(선화·셀톤·Depth·Normal·ID-Mask)를 일괄 추출합니다.",
      "Connects a single character sheet through 4-view prep into VRM 1.0 MToon shading to batch-extract 30 essential poses and multi-cut passes.",
    ),
    outputFormats: ["VRM 1.0", "MToon", "30 Poses", "EXR Depth/Normal"],
    maturity: "current",
    honestScope: bi(
      "30포즈 카탈로그·멀티컷 추출 매니페스트·VRM 씬 런타임 구현 완료. 외부 클라우드 리깅은 선택형 BYOK 연동.",
      "30-pose catalog, multi-cut manifest and VRM scene runtime are live; external cloud rigging is optional BYOK.",
    ),
    recommendedTiers: ["solo", "duo", "small-studio", "enterprise-ip"],
    evidencePath:
      "apps/web/src/domains/creator/scene-3d/modeling-npr-pipeline/mcp-3d-merch-retexture-vrm-workflows.ts",
  },
  {
    id: "modular-8node-korean-bg",
    badge: bi("레시피 02 · 배경 세트", "Recipe 02 · Background Set"),
    title: bi("모듈러 8-노드 한국 배경", "Modular 8-Node Korean Background"),
    summary: bi(
      "교실·자취방·카페·황궁 같은 반복 배경을 8-노드 모듈 계층과 자동 벽 컷어웨이로 조립해 카메라가 실내 벽에 가리지 않고 앵글을 재사용합니다.",
      "Assembles recurring Korean interiors as 8-node modular hierarchies with automatic wall cutaways so cameras stay unobstructed across cuts.",
    ),
    outputFormats: ["Modular GLB", "Wall Cutaway", "HLR Vector", "LOD 0–2"],
    maturity: "current",
    honestScope: bi(
      "벽 컷어웨이 컨트롤러·아웃라이너 계층 정리·HLR 벡터 선화 추출 현재 적용.",
      "Wall cutaway controller, outliner organization and HLR vector extraction are live.",
    ),
    recommendedTiers: ["solo", "duo", "small-studio", "enterprise-ip"],
    evidencePath: "apps/web/src/domains/creator/bg3d/StudioBg3dWallCutawayController.tsx",
  },
  {
    id: "glb-part-split-5season-skins",
    badge: bi("레시피 03 · 파츠·스킨", "Recipe 03 · Parts & Skins"),
    title: bi("통짜 GLB 파츠 분리 · 5계절 스킨", "Monolith GLB Part Split · 5-Season Skins"),
    summary: bi(
      "단일 통짜 메쉬에서 문짝·가구·의상 파츠를 분리해 열고 닫을 수 있게 만들고, 같은 지오메트리 위에 맑은 낮·노을·비 오는 밤·폐허·수채 5종 스킨을 갈아 끼웁니다.",
      "Splits monolithic meshes into interactive parts and swaps 5 mood/season skins (day, sunset, rainy night, weathered, watercolor) onto one shared base GLB.",
    ),
    outputFormats: ["Part-Split GLB", "5-Skin Pack", "2K–4K Albedo", "KTX2"],
    maturity: "current",
    honestScope: bi(
      "파츠 분리 커맨드·5종 리텍스처 스킨 계획 엔진 현재 적용; 자동 클라우드 리텍스처 실행은 선택형 어댑터로 분리.",
      "Part-split commands and 5-skin plan engine are implemented; cloud retexture runs via optional adapters.",
    ),
    recommendedTiers: ["duo", "small-studio", "enterprise-ip"],
    evidencePath: "apps/web/src/domains/creator/bg3d/studio-bg3d-generated-parts-command.ts",
  },
  {
    id: "uv-non-overlap-white-model",
    badge: bi("레시피 04 · 채색 준비", "Recipe 04 · Paint Prep"),
    title: bi("360° 비겹침 UV 화이트모델", "360° Non-Overlapping UV White Model"),
    summary: bi(
      "40,000 폴리곤 상한에 맞춰 쿼드 프리-리메쉬와 매니폴드 검증을 통과시킨 뒤, 섬 마진을 확보한 비겹침 UV 화이트모델로 360° 직접 채색을 준비합니다.",
      "Runs manifold validation and <=40k quad pre-remesh before non-overlapping UV unwrapping so artists paint directly across 360 degrees.",
    ),
    outputFormats: ["<=40k Quad", "Non-Overlap UV", "Matte Albedo", "Manifold 0-Err"],
    maturity: "current",
    honestScope: bi(
      "매니폴드 토폴로지 검증 커널과 40k UV 화이트모델 계획 엔진 구현 완료(브라우저 3D 뷰포트 직접 UI 편집·GLB 출력은 목표 단계).",
      "Manifold topology validator kernel and 40k UV white-model planner are implemented (interactive viewport CAD/GLB export remains a target).",
    ),
    recommendedTiers: ["solo", "duo", "small-studio"],
    evidencePath:
      "apps/web/src/domains/creator/scene-3d/modeling-npr-pipeline/manifold-topology-validator.ts",
  },
  {
    id: "vrma-motion-and-3mf-usdz-merch",
    badge: bi("레시피 05 · 모션·굿즈", "Recipe 05 · Motion & Merch"),
    title: bi("풀바디 .vrma 모션 + 3MF/USDZ 실물 굿즈", "Full-Body .vrma Motion + 3MF/USDZ Merch"),
    summary: bi(
      "캐릭터 3D 자산에 풀바디 .vrma 모션을 연결해 숏폼·애니매틱 컷을 뽑고, 벽 두께(>=1.2mm)·오버행(<=45°)을 검증한 3MF 실물 피규어와 AR USDZ 피치 킷으로 확장합니다.",
      "Drives short-form cuts via full-body .vrma motion while validating wall thickness (>=1.2 mm) and overhangs (<=45 deg) for 3MF figures and AR USDZ kits.",
    ),
    outputFormats: [".vrma Motion", "3MF Multi-Color", "AR USDZ", "Die-Cut SVG"],
    maturity: "roadmap",
    honestScope: bi(
      "굿즈 칼선 SVG·3MF 출력성 기준·AR USDZ 계획 엔진은 현재 구현; 풀바디 .vrma 라이브 리타게팅 일괄 출고는 단계 확장 예정.",
      "Die-cut SVG, 3MF printability specs and AR USDZ planner exist; full-body .vrma live retarget batch export is on the roadmap.",
    ),
    recommendedTiers: ["small-studio", "enterprise-ip"],
    evidencePath:
      "apps/web/src/domains/creator/asset-lock-rating-forensics/merch-diecut-and-cinematography-presets.ts",
  },
]);

export function getOrgTierById(tierId: OrgTierId): OrgTierSpec {
  return ORG_SCALE_TIERS.find((tier) => tier.id === tierId) ?? ORG_SCALE_TIERS[0]!;
}

export function resolveOrgTierId(candidate?: string): OrgTierId {
  return ORG_SCALE_TIERS.some((tier) => tier.id === candidate) ? (candidate as OrgTierId) : "solo";
}
