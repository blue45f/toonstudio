/**
 * 3D 전용 서비스 간 상호 비교 벤치마크 핵심 스키마·비교 축·프리셋·내재화 인사이트 정본.
 *
 * 작성 원칙 (기준일 2026-12-01):
 * - 특정 제품 홍보용 비교가 아니라 웹툰·창작 3D 보조 도구 19종 간의 객관적 상호 비교를 중심에 둔다.
 * - 모든 0~5 점수는 공개 기능 스펙을 바탕으로 정리한 자체 편집 평가이며 미실측 FPS나 설문 수치가 아니다.
 * - Tripo Studio / Meshy MCP·CLI는 사용자 런타임 실시간 호출이 아니라 내부 3D 에셋 공장·오프라인 배치 용도임을 명시한다.
 * - ToonStudio 항목은 현재 구현(Current)과 고도화 목표(Target)를 엄격히 분리한다.
 */

export const THREE_D_BENCHMARK_SNAPSHOT_DATE = "2026-12-01" as const;
export const THREE_D_MIN_COMPARE_SLOTS = 2;
export const THREE_D_MAX_COMPARE_SLOTS = 4;

export type ThreeDBenchmarkLocale = "ko" | "en";

export interface ThreeDBilingualText {
  readonly ko: string;
  readonly en: string;
}

export type ThreeDServiceCategoryId =
  | "all"
  | "webtoon-assist"
  | "character-posing"
  | "ai-3d-factory"
  | "dcc-cad-reference";

export type ThreeDServiceCategory = Exclude<ThreeDServiceCategoryId, "all">;

export type ThreeDServiceTier =
  | "webtoon-core"
  | "ai-factory"
  | "dcc-reference"
  | "self-reference";

export type ThreeDBenchmarkAxisId =
  | "bgSkp"
  | "characterVrm"
  | "posingMotion"
  | "ltLineart"
  | "hairBodySculpt"
  | "cameraForeshortening"
  | "lightingNpr"
  | "ai3dGen"
  | "webLightweight"
  | "teamWorldRights";

export type ThreeDScoreLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface ThreeDAxisAssessment {
  readonly score: ThreeDScoreLevel;
  readonly note: ThreeDBilingualText;
}

export interface ThreeDCurrentVsTargetSpec {
  readonly current: readonly ThreeDBilingualText[];
  readonly target: readonly ThreeDBilingualText[];
  readonly internalFactoryPrinciple: ThreeDBilingualText;
  readonly evidencePaths: readonly string[];
}

export interface ThreeDServiceProfile {
  readonly id: string;
  readonly name: string;
  readonly koSubtitle: string;
  readonly shortName: string;
  readonly category: ThreeDServiceCategory;
  readonly tier: ThreeDServiceTier;
  readonly role: ThreeDBilingualText;
  readonly platforms: ThreeDBilingualText;
  readonly pricingModel: ThreeDBilingualText;
  readonly officialUrl: string;
  readonly officialDomain: string;
  readonly keyStrengths: ThreeDBilingualText;
  readonly honestTradeoffs: ThreeDBilingualText;
  readonly bestPairedWith: ThreeDBilingualText;
  readonly axes: Readonly<Record<ThreeDBenchmarkAxisId, ThreeDAxisAssessment>>;
  readonly currentVsTarget?: ThreeDCurrentVsTargetSpec;
}

export interface ThreeDServiceCategoryMeta {
  readonly id: ThreeDServiceCategoryId;
  readonly label: ThreeDBilingualText;
  readonly description: ThreeDBilingualText;
}

export interface ThreeDBenchmarkAxisMeta {
  readonly id: ThreeDBenchmarkAxisId;
  readonly shortLabel: ThreeDBilingualText;
  readonly label: ThreeDBilingualText;
  readonly description: ThreeDBilingualText;
}

export interface ThreeDComparePreset {
  readonly id: string;
  readonly label: ThreeDBilingualText;
  readonly subtitle: ThreeDBilingualText;
  readonly serviceIds: readonly string[];
}

export interface ThreeDInternalizationTakeaway {
  readonly id: string;
  readonly rank: 1 | 2 | 3 | 4 | 5 | 6;
  readonly sourcePeers: string;
  readonly title: ThreeDBilingualText;
  readonly peerMechanism: ThreeDBilingualText;
  readonly currentStatus: ThreeDBilingualText;
  readonly targetUpgrade: ThreeDBilingualText;
  readonly evidencePaths: readonly string[];
}

export interface ThreeDBenchmarkHubNavItem {
  readonly id: string;
  readonly href: string;
  readonly label: ThreeDBilingualText;
  readonly badge: ThreeDBilingualText;
}

export interface ThreeDSlotStyle {
  readonly slotIndex: 0 | 1 | 2 | 3;
  readonly colorVar: string;
  readonly softVar: string;
  readonly badgeClass: string;
  readonly glyph: "●" | "■" | "◆" | "▲";
}

export const THREE_D_SLOT_STYLES: readonly ThreeDSlotStyle[] = [
  { slotIndex: 0, colorVar: "var(--tdb-forest)", softVar: "var(--tdb-forest-soft)", badgeClass: "tdb-slot-0", glyph: "●" },
  { slotIndex: 1, colorVar: "var(--tdb-terracotta)", softVar: "var(--tdb-terracotta-soft)", badgeClass: "tdb-slot-1", glyph: "■" },
  { slotIndex: 2, colorVar: "var(--tdb-slate)", softVar: "var(--tdb-slate-soft)", badgeClass: "tdb-slot-2", glyph: "◆" },
  { slotIndex: 3, colorVar: "var(--tdb-amber)", softVar: "var(--tdb-amber-soft)", badgeClass: "tdb-slot-3", glyph: "▲" },
] as const;

export const THREE_D_TIER_LABELS: Readonly<
  Record<ThreeDServiceTier, { readonly label: ThreeDBilingualText; readonly badgeClass: string }>
> = {
  "webtoon-core": {
    label: { ko: "웹툰 3D 보조 핵심", en: "Webtoon 3D Assist Core" },
    badgeClass: "tdb-badge tdb-badge-forest",
  },
  "ai-factory": {
    label: { ko: "AI 3D 에셋 공장군", en: "AI 3D Factory Peer" },
    badgeClass: "tdb-badge tdb-badge-slate",
  },
  "dcc-reference": {
    label: { ko: "전문 DCC·CAD 참고군", en: "Reference DCC / CAD" },
    badgeClass: "tdb-badge tdb-badge-neutral",
  },
  "self-reference": {
    label: { ko: "자체 포지션 · 선택 비교", en: "Self Position (Optional)" },
    badgeClass: "tdb-badge tdb-badge-amber",
  },
};

export const THREE_D_SCORE_META: Readonly<
  Record<ThreeDScoreLevel, { readonly label: ThreeDBilingualText; readonly badgeClass: string }>
> = {
  5: { label: { ko: "5 · 업계 기준", en: "5 · Benchmark" }, badgeClass: "tdb-badge tdb-badge-forest" },
  4: { label: { ko: "4 · 전문 강점", en: "4 · Strong" }, badgeClass: "tdb-badge tdb-badge-forest" },
  3: { label: { ko: "3 · 실무 지원", en: "3 · Solid" }, badgeClass: "tdb-badge tdb-badge-slate" },
  2: { label: { ko: "2 · 기본/연동", en: "2 · Basic" }, badgeClass: "tdb-badge tdb-badge-amber" },
  1: { label: { ko: "1 · 제한적", en: "1 · Limited" }, badgeClass: "tdb-badge tdb-badge-terracotta" },
  0: { label: { ko: "0 · 미지원", en: "0 · None" }, badgeClass: "tdb-badge tdb-badge-neutral" },
};

export const THREE_D_SERVICE_CATEGORIES: readonly ThreeDServiceCategoryMeta[] = [
  {
    id: "all",
    label: { ko: "전체 19종", en: "All 19 Services" },
    description: {
      ko: "웹툰 3D 보조 핵심 11종을 전면에 두고, 실사 캐릭터·AI 3D 팩토리·전문 DCC/CAD 참고군과 ToonStudio를 한눈에 비교합니다.",
      en: "Leads with 11 webtoon 3D assist tools, followed by photoreal character suites, AI 3D factories, reference DCC/CAD and ToonStudio.",
    },
  },
  {
    id: "webtoon-assist",
    label: { ko: "웹툰 3D 통합·배경 연출", en: "Webtoon 3D & Staging" },
    description: {
      ko: "Tooning Plus, CSP 3D(4.x), ABLER, Snaptoon, Toonit 등 웹툰 컷·배경·LT 선화 보조 특화 서비스군입니다.",
      en: "Webtoon-focused 3D staging, panel integration and line/tone extractors including Tooning Plus, CSP 3D, ABLER, Snaptoon and Toonit.",
    },
  },
  {
    id: "character-posing",
    label: { ko: "3D 캐릭터 조형·포징", en: "Character & Posing" },
    description: {
      ko: "3D Shaper, VRoid Studio, Magic Poser, EasyPoser, Poseit, DesignDoll, DAZ 3D/Character Creator 등 인체·체형·헤어·포즈 전문군입니다.",
      en: "Character customization and human posing tools: 3D Shaper, VRoid Studio, Magic Poser, EasyPoser, Poseit, DesignDoll and DAZ/CC.",
    },
  },
  {
    id: "ai-3d-factory",
    label: { ko: "AI 3D 생성·에셋 공장", en: "AI 3D & Asset Factory" },
    description: {
      ko: "Tripo Studio, Meshy, Hyper3D Rodin/Spline 등 텍스트·이미지 기반 3D 메시 생성과 토폴로지·리텍스처·리깅 팩토리군입니다.",
      en: "AI-driven 3D mesh generation, quad retopology, de-lit retexturing and auto-rigging tools including Tripo, Meshy and Rodin/Spline.",
    },
  },
  {
    id: "dcc-cad-reference",
    label: { ko: "전문 DCC·CAD 참고군", en: "Reference DCC & CAD" },
    description: {
      ko: "웹툰 보조 전용 툴의 상한선을 가늠하기 위해 함께 두는 Blender 5.x(GP3), SketchUp+ACON3D, Shapr3D 비교 참고군입니다.",
      en: "Reference full-scale DCC and CAD suites (Blender 5.x GP3, SketchUp+ACON3D, Shapr3D) included to benchmark architectural ceilings.",
    },
  },
];

export const THREE_D_BENCHMARK_AXES: readonly ThreeDBenchmarkAxisMeta[] = [
  {
    id: "bgSkp",
    shortLabel: { ko: "3D 배경·SKP", en: "3D Sets & SKP" },
    label: { ko: "3D 배경 · SKP 호환", en: "3D Backgrounds & SKP Support" },
    description: { ko: "`.skp`·`.glb` 배경 불러오기, 씬 탭 복원, 건축·실내 컷 배치 편의성", en: "`.skp`/`.glb` background intake, saved scene cameras and set staging" },
  },
  {
    id: "characterVrm",
    shortLabel: { ko: "캐릭터·VRM", en: "Char & VRM" },
    label: { ko: "3D 캐릭터 · VRM 지원", en: "3D Characters & VRM Support" },
    description: { ko: "VRM 1.0/0.x 캐릭터 운용, 다인 배치, 웹툰풍 두상·인체 호환성", en: "VRM avatar handling, multi-character staging and stylized head/body support" },
  },
  {
    id: "posingMotion",
    shortLabel: { ko: "포징·모션", en: "Posing & Motion" },
    label: { ko: "포징 · 손 관절 · 모션", en: "Posing, Hands & Motion" },
    description: { ko: "IK 관절 조작, 원탭 액션·커플 포즈, 손 포즈, BVH/`.vrma` 모션 반영", en: "IK manipulation, 1-tap action/couple poses, articulated hands and BVH/`.vrma` motion" },
  },
  {
    id: "ltLineart",
    shortLabel: { ko: "LT 선화·톤", en: "LT & Lineart" },
    label: { ko: "LT 선화 · 스크린톤 변환", en: "LT Lineart & Screentone" },
    description: { ko: "3D 메시에서 만화용 외곽선·내부선·톤·멀티패스 PSD/벡터 추출 품질", en: "Extracting clean manga outlines, creases, halftones and multi-pass PSD/vector layers" },
  },
  {
    id: "hairBodySculpt",
    shortLabel: { ko: "헤어·체형 조형", en: "Hair & Sculpt" },
    label: { ko: "헤어 · 체형 커스터마이징", en: "Hair & Body Customization" },
    description: { ko: "가닥 헤어 브러시, 얼굴·체형 슬라이더, 의상·소품 직접 조형 깊이", en: "Strand hair brushes, face/body proportion sliders and direct prop/costume shaping" },
  },
  {
    id: "cameraForeshortening",
    shortLabel: { ko: "카메라·강원근", en: "Camera & Lens" },
    label: { ko: "카메라 · 극단 강원근", en: "Camera & Comic Foreshortening" },
    description: { ko: "광각/망원·어안 과장 원근, 컷 북마크, 2D 투시자 연동 여부", en: "Dramatic perspective/fisheye exaggeration, cut bookmarks and 2D perspective sync" },
  },
  {
    id: "lightingNpr",
    shortLabel: { ko: "조명·NPR", en: "Light & NPR" },
    label: { ko: "조명 · 그림자 · NPR 셰이딩", en: "Lighting, Shadows & NPR" },
    description: { ko: "셀/툰 셰이딩, 상호 그림자, 시간대·날씨 프리셋, 3D 표면 채색", en: "Toon shading, inter-object shadows, weather/time-of-day presets and surface painting" },
  },
  {
    id: "ai3dGen",
    shortLabel: { ko: "AI 3D 생성", en: "AI 3D Gen" },
    label: { ko: "AI 3D 생성 · 리토폴로지", en: "AI 3D Generation & Retopo" },
    description: { ko: "텍스트·이미지→3D 생성, 파츠 자동 분할, De-lit 리텍스처, 자동 리깅", en: "Text/image-to-3D generation, auto part segmentation, de-lit retexture and auto-rig" },
  },
  {
    id: "webLightweight",
    shortLabel: { ko: "웹·경량성", en: "Web & Light" },
    label: { ko: "웹 무설치 · 저사양 경량성", en: "Zero-Install Web & Light Footprint" },
    description: { ko: "별도 설치·고사양 GPU 없이 브라우저나 모바일에서 바로 여는 접근성", en: "Instant browser or lightweight mobile access without heavy desktop installs" },
  },
  {
    id: "teamWorldRights",
    shortLabel: { ko: "팀·세계관·권리", en: "Team & Rights" },
    label: { ko: "팀 공유 · 세계관 · 권리 관리", en: "Team Sharing, Lore & Rights BOM" },
    description: { ko: "에피소드·조직 단위 3D 에셋 공유, 버전 이력, 상업 라이선스 출처 추적", en: "Shared series/team 3D library, versioning and commercial license provenance tracking" },
  },
];

export const THREE_D_COMPARE_PRESETS: readonly ThreeDComparePreset[] = [
  {
    id: "webtoon-core-four",
    label: { ko: "1. 웹툰 3D 보조 핵심 4종 (기본)", en: "1. Webtoon 3D Assist Core 4 (Default)" },
    subtitle: {
      ko: "Tooning Plus · CSP 3D (4.x) · 3D Shaper · VRoid Studio — 웹툰 캐릭터·3D 보조 워크플로 4강 비교",
      en: "Tooning Plus · CSP 3D (4.x) · 3D Shaper · VRoid Studio — Core webtoon 3D character & assist workflows",
    },
    serviceIds: ["tooning-plus", "csp-3d", "character-sculpt-app", "vroid-studio"],
  },
  {
    id: "bg-render-lt-four",
    label: { ko: "2. 3D 배경 렌더·변환 4종", en: "2. 3D Set Render & LT 4" },
    subtitle: {
      ko: "ABLER · Snaptoon · Toonit · CSP 3D (4.x) — `.skp` 배경 렌더, 날씨 연출, 웹 변환, LT 선화 대조",
      en: "ABLER · Snaptoon · Toonit · CSP 3D (4.x) — `.skp` staging, live weather lighting, web stylizer and LT lineart",
    },
    serviceIds: ["abler", "snaptoon", "toonit", "csp-3d"],
  },
  {
    id: "posing-mannequin-four",
    label: { ko: "3. 포징·강원근 마네킹 4종", en: "3. Posing & Foreshortening 4" },
    subtitle: {
      ko: "Magic Poser · EasyPoser · Poseit · DesignDoll — 물리 드래그, 1탭 커플/액션, 극단 어안 원근 비교",
      en: "Magic Poser · EasyPoser · Poseit · DesignDoll — Physics drag, 1-tap action/couple presets and comic foreshortening",
    },
    serviceIds: ["magic-poser", "easy-poser", "poseit", "designdoll"],
  },
  {
    id: "ai-factory-dcc-four",
    label: { ko: "4. AI 3D 공장 · 오픈 DCC 4종", en: "4. AI 3D Factory & Open DCC 4" },
    subtitle: {
      ko: "Tripo Studio · Meshy · Hyper3D Rodin/Spline · Blender 5.x — 오프라인 3D 에셋 공장 후보와 원천 DCC 대조",
      en: "Tripo Studio · Meshy · Hyper3D Rodin/Spline · Blender 5.x — Asset factory candidates vs full open DCC",
    },
    serviceIds: ["tripo-studio", "meshy", "rodin-spline", "blender-gp3"],
  },
  {
    id: "pipeline-vs-toonstudio",
    label: { ko: "5. 대표 3D 조합 vs ToonStudio", en: "5. Multi-App Stack vs ToonStudio" },
    subtitle: {
      ko: "CSP 3D (4.x) · ABLER · VRoid Studio · ToonStudio — 3개 앱 왕복 조합과 브라우저 통합 구조의 정직 비교",
      en: "CSP 3D (4.x) · ABLER · VRoid Studio · ToonStudio — Honest comparison against a 3-app round-trip stack",
    },
    serviceIds: ["csp-3d", "abler", "vroid-studio", "toonstudio"],
  },
];

export const THREE_D_INTERNALIZATION_TAKEAWAYS: readonly ThreeDInternalizationTakeaway[] = [
  {
    id: "clean-crease-weather",
    rank: 1,
    sourcePeers: "ABLER · Snaptoon",
    title: {
      ko: "깨끗한 크리즈(Crease) 선화 분리와 원클릭 시간대·날씨 프리셋",
      en: "Clean Crease Lineart Separation & 1-Click Weather/Time Presets",
    },
    peerMechanism: {
      ko: "ABLER의 씬 탭 기반 멀티패스(선화·음영·재질) PSD 분리와 Snaptoon의 실시간 낮/노을/비/안개 프리셋이 배경 마감 시간을 크게 줄입니다.",
      en: "ABLER's scene-tab multi-pass PSD export and Snaptoon's live noon/dusk/rain/fog presets remove tedious post-processing.",
    },
    currentStatus: {
      ko: "현재 구현: OpenSKP `.skp` 로컬 변환, 6패스 툰/선화/음영 씬 일괄 렌더, 3D↔2D 광원·색온도 동기화.",
      en: "Current: Local OpenSKP `.skp` conversion, batch 6-pass toon/line/shadow export and 3D-to-2D light/Kelvin sync.",
    },
    targetUpgrade: {
      ko: "고도화 목표: 건축 엣지 각도별 크리즈 가중치 자동 정제와 웹툰 장르별(로판·현대·무협) 1클릭 대기·날씨 번들 확장.",
      en: "Target: Angle-weighted architectural crease filtering and genre-tuned 1-click atmospheric weather presets.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/bg3d/studio-bg3d-skp-converter.ts",
      "apps/web/src/domains/creator/bg3d/StudioBg3dProductionMultiPassExporterPanel.tsx",
      "apps/web/src/domains/creator/scene-3d/studio-3d-webtoon-multipass-exporter.ts",
      "apps/web/src/domains/creator/bg3d/studio-bg3d-2d-character-light-sync.ts",
    ],
  },
  {
    id: "vector-lt-surface-paint",
    rank: 2,
    sourcePeers: "Clip Studio Paint EX 4.x",
    title: {
      ko: "편집 가능한 벡터 LT 선화, 3D 표면 직접 채색, 손 포즈 연동",
      en: "Editable Vector LT Lineart, 3D Surface Paint & Hand Pose Workflows",
    },
    peerMechanism: {
      ko: "CSP EX 4.x는 3D 오브젝트 위 직접 페인팅, 상호 그림자, 벡터 LT 선화, 웹캠 손/포즈 스캐너로 3D→2D 작화 이질감을 최소화합니다.",
      en: "CSP EX 4.x bridges 3D and 2D with direct painting onto 3D surfaces, inter-model shadows, vector LT paths and webcam hand scanning.",
    },
    currentStatus: {
      ko: "현재 구현: 브라우저 로컬 HLR 벡터 SVG 선화, 24종 관절 손 스탬프, Shared 3D Stage 컷 동기화.",
      en: "Current: Local browser HLR vector SVG lineart, 24 articulated hand pose stamps and Shared 3D Stage cut sync.",
    },
    targetUpgrade: {
      ko: "고도화 목표: 벡터 LT 필압·테이퍼링 보정 강화, 3D 프록시 표면 직접 가이드 드로잉과 상호 그림자 패스 정밀화.",
      en: "Target: Pressure-tapered vector LT refinement, direct 3D proxy paint-over guides and inter-object contact shadow passes.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/scene-3d/vector-lineart/studio-3d-vector-lineart-hlr.ts",
      "apps/web/src/domains/creator/reference-stamps/hand-pose-stamps-catalog.ts",
      "apps/web/src/domains/creator/workspace/shared-3d-stage-document.ts",
    ],
  },
  {
    id: "strand-hair-springbone",
    rank: 3,
    sourcePeers: "VRoid Studio · 3D Shaper",
    title: {
      ko: "가닥(Strand) 기반 헤어 조형과 체형·얼굴 일관 커스터마이징",
      en: "Strand-Based Hair Sculpting & Consistent Character Proportion Editing",
    },
    peerMechanism: {
      ko: "VRoid Studio의 가닥 헤어 브러시·SpringBone 물리와 3D Shaper 계열의 직관적 웹툰 얼굴·체형 슬라이더가 작화 시트 통일성을 높입니다.",
      en: "VRoid's strand hair brush and SpringBone physics paired with stylized webtoon face/body sliders lock down character consistency.",
    },
    currentStatus: {
      ko: "현재 구현: VRM 1.0/0.x 불러오기, 가닥 헤어 실루엣/흔들림 프리셋, 파라메트릭 CAD GLB 직접 출력, 등신 체형 슬라이더.",
      en: "Current: VRM 1.0/0.x intake, strand hair silhouette/sway presets, direct parametric CAD GLB export and head-unit sliders.",
    },
    targetUpgrade: {
      ko: "고도화 목표: 10만 폴리곤 쿼드 스컬핑 브러시·의상 천 물리 시뮬레이션·STEP/IGES OpenCASCADE 교환.",
      en: "Target: 100k-poly quad sculpting brushes, cloth simulation and OpenCASCADE STEP/IGES round-trip.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/vrm/studio-vrm-full-body-ik.ts",
      "apps/web/src/domains/creator/vrm/StudioVrmAvatarForgePanel.tsx",
      "apps/web/src/domains/creator/parametric-cad-glb/parametric-cad-glb.ts",
    ],
  },
  {
    id: "comic-foreshortening",
    rank: 4,
    sourcePeers: "DesignDoll",
    title: {
      ko: "만화식 극단 어안·강원근(Foreshortening)과 과장 실루엣 렌즈",
      en: "Comic Foreshortening Lens & Exaggerated Silhouette Proportions",
    },
    peerMechanism: {
      ko: "DesignDoll은 일반 물리 카메라가 담아내지 못하는 주먹 돌출·로우앵글 극단 원근과 부위별 과장 스케일로 액션 컷 구도를 빠르게 잡습니다.",
      en: "DesignDoll unlocks dramatic punch-toward-lens foreshortening and localized limb scaling that standard physical cameras flatten.",
    },
    currentStatus: {
      ko: "현재 구현: 웹툰 시그니처 카메라 앵글 14종, 2점 투시 렌즈 시프트, 1클릭 3D 카메라→2D 투시 자 동기화.",
      en: "Current: 14 signature webtoon camera angles, 2-point lens shift and 1-click 3D-to-2D perspective ruler sync.",
    },
    targetUpgrade: {
      ko: "고도화 목표: 부위별 강원근 과장 슬라이더와 5점 어안 2D 투시 자 상시 양방향 드래그 연동.",
      en: "Target: Per-limb foreshortening distortion sliders and live bidirectional 5-point fisheye ruler sync.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/camera-angle-bookmarks/webtoon-camera-angles.ts",
      "apps/web/src/domains/creator/bg3d/StudioBg3dPerspectiveSyncControl.tsx",
    ],
  },
  {
    id: "one-tap-action-couple-poses",
    rank: 5,
    sourcePeers: "EasyPoser · Poseit · Magic Poser",
    title: {
      ko: "1탭 커플·액션 포즈 프리셋과 직관적 물리 드래그 조작감",
      en: "1-Tap Couple/Action Pose Presets & Effortless Physics Drag Posing",
    },
    peerMechanism: {
      ko: "EasyPoser·Poseit의 웹툰 빈출 1탭 포즈 팩과 Magic Poser의 다인 드래그 조작·다중 조명 스테이지는 모바일과 데스크톱 모두에서 진입 장벽을 없앱니다.",
      en: "EasyPoser/Poseit's instant action and couple pose libraries plus Magic Poser's intuitive drag-to-pose keep setup friction near zero.",
    },
    currentStatus: {
      ko: "현재 구현: VRM 전신 IK 포저, 2인 구도/손 접촉 스냅 프리셋, 내장 `.vrma` 6종 리타게팅/미러, 24종 손 스탬프.",
      en: "Current: VRM full-body IK, 2-person duo/contact snaps, 6 built-in `.vrma` retarget/mirror clips and 24 hand stamps.",
    },
    targetUpgrade: {
      ko: "고도화 목표: 외부 풀바디 `.vrma` 40종 확장 모션 번들, 실시간 물리 드래그 천 시뮬레이션.",
      en: "Target: 40+ external full-body `.vrma` motion packs and live cloth physics drag.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/vrm/studio-vrm-full-body-ik.ts",
      "apps/web/src/domains/creator/vrm/StudioVrmMotionClipSection.tsx",
      "apps/web/src/domains/creator/scene-3d/StudioMannequinDuoPartnerCard.tsx",
      "apps/web/src/domains/creator/workspace/shared-3d-stage-document.ts",
    ],
  },
  {
    id: "offline-3d-asset-factory",
    rank: 6,
    sourcePeers: "Blender 5.x · Tripo Studio · Meshy",
    title: {
      ko: "오프라인 내부 3D 에셋 공장, KTX2/Meshopt 압축, Rights BOM 검증",
      en: "Offline Internal 3D Asset Factory, KTX2/Meshopt & Rights BOM Gate",
    },
    peerMechanism: {
      ko: "Tripo의 P2 쿼드/128파츠 분할, Meshy의 smart-topology·De-lit 리텍스처·T-Pose 리깅, Blender 5.x GP3의 정밀 마감은 모두 무거운 DCC/AI 연산을 필요로 합니다.",
      en: "Tripo's quad/128-part segmentation, Meshy's de-lit retexturing/T-pose rigging and Blender 5.x cleanup belong in an offline asset pipeline.",
    },
    currentStatus: {
      ko: "현재 구현: 오프라인 Meshy·Tripo MCP 배치 공장 계획기, `glbforge`/매니폴드 검수, Fail-Closed Rights BOM 출고 차단. OpenAPI 지갑 ₩0 상태에서는 로컬 배치·오프라인 검증을 우선합니다.",
      en: "Current: Offline Meshy/Tripo MCP batch factory planner, `glbforge`/manifold audit and fail-closed Rights BOM gate — prioritizing local offline validation when OpenAPI wallet credits are 0.",
    },
    targetUpgrade: {
      ko: "고도화 목표: 사전 검수된 카탈로그 전체의 KTX2 텍스처 + Meshopt 지오메트리 일괄 전환으로 웹 로딩 경량화와 상업 권리 추적 자동화.",
      en: "Target: Automated KTX2 + Meshopt compression across the pre-audited catalog for lighter browser loads and guaranteed commercial rights.",
    },
    evidencePaths: [
      "scripts/3d-factory/build-mcp-3d-catalog-pack.mjs",
      "apps/web/src/domains/creator/bg3d/StudioBg3dAssetRightsInfo.tsx",
    ],
  },
];

export const THREE_D_BENCHMARK_HUB_LINKS: readonly ThreeDBenchmarkHubNavItem[] = [
  {
    id: "hub-benchmarks",
    href: "/about/technology/benchmarks",
    label: { ko: "5대 기술 벤치마크 허브", en: "5-Domain Tech Benchmarks" },
    badge: { ko: "종합 허브", en: "Hub" },
  },
  {
    id: "hub-3d-peers",
    href: "/about/technology/3d-benchmarks",
    label: { ko: "3D 보조 서비스 상호 비교", en: "3D Assist Peer Benchmarks" },
    badge: { ko: "19종 상호 비교", en: "19 Peers" },
  },
  {
    id: "hub-3d-code",
    href: "/about/technology/benchmarks/3d-studio",
    label: { ko: "3D·CAD 코드 15항목 실측", en: "3D/CAD 15-Item Code Audit" },
    badge: { ko: "코드 근거", en: "Code Audit" },
  },
  {
    id: "hub-exclusive",
    href: "/about/technology/exclusive-capabilities",
    label: { ko: "독자 기술 · 신기능", en: "Exclusive Capabilities" },
    badge: { ko: "5계층 구조", en: "5 Layers" },
  },
  {
    id: "hub-drawing",
    href: "/about/technology/drawing-compare",
    label: { ko: "드로잉 툴 8종 비교", en: "8-Tool Drawing Matrix" },
    badge: { ko: "드로잉 37항목", en: "37 Criteria" },
  },
];

export function pickThreeDText(text: ThreeDBilingualText, locale: ThreeDBenchmarkLocale): string {
  return locale === "en" ? text.en : text.ko;
}

export function deriveOfficialHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, "");
  } catch {
    return "";
  }
}

export function filterThreeDServices(
  services: readonly ThreeDServiceProfile[],
  category: ThreeDServiceCategoryId,
  query: string,
): readonly ThreeDServiceProfile[] {
  const normalized = query.trim().toLowerCase();
  return services.filter((service) => {
    if (category !== "all" && service.category !== category) {
      return false;
    }
    if (!normalized) return true;
    const haystack = [
      service.name,
      service.koSubtitle,
      service.shortName,
      service.officialDomain,
      service.role.ko,
      service.role.en,
      service.keyStrengths.ko,
      service.keyStrengths.en,
      service.honestTradeoffs.ko,
      service.honestTradeoffs.en,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function computeServiceAverageScore(service: ThreeDServiceProfile): number {
  const values = THREE_D_BENCHMARK_AXES.map((axis) => service.axes[axis.id].score);
  const sum = values.reduce<number>((acc, value) => acc + value, 0);
  return Math.round((sum / values.length) * 10) / 10;
}

export function computePeerAxisLeaders(
  selectedServices: readonly ThreeDServiceProfile[],
): Readonly<Record<ThreeDBenchmarkAxisId, readonly string[]>> {
  const result = {} as Record<ThreeDBenchmarkAxisId, readonly string[]>;
  for (const axis of THREE_D_BENCHMARK_AXES) {
    let maxScore = -1;
    for (const service of selectedServices) {
      const score = service.axes[axis.id].score;
      if (score > maxScore) maxScore = score;
    }
    result[axis.id] =
      maxScore <= 0
        ? []
        : selectedServices
            .filter((service) => service.axes[axis.id].score === maxScore)
            .map((service) => service.id);
  }
  return result;
}

export interface ThreeDSelectionUpdateResult {
  readonly nextIds: readonly string[];
  readonly event: "added" | "removed" | "replaced-oldest" | "min-locked";
  readonly replacedId?: string;
}

export function toggleServiceSelection(
  currentIds: readonly string[],
  targetId: string,
  validIds: ReadonlySet<string>,
): ThreeDSelectionUpdateResult {
  if (!validIds.has(targetId)) {
    return { nextIds: currentIds, event: "min-locked" };
  }
  if (currentIds.includes(targetId)) {
    if (currentIds.length <= THREE_D_MIN_COMPARE_SLOTS) {
      return { nextIds: currentIds, event: "min-locked" };
    }
    return {
      nextIds: currentIds.filter((id) => id !== targetId),
      event: "removed",
    };
  }
  if (currentIds.length >= THREE_D_MAX_COMPARE_SLOTS) {
    const [oldest, ...rest] = currentIds;
    return {
      nextIds: [...rest, targetId],
      event: "replaced-oldest",
      replacedId: oldest,
    };
  }
  return {
    nextIds: [...currentIds, targetId],
    event: "added",
  };
}
