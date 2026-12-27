import { scopeContains } from "./scope";

import type {
  ProductionProjectAggregate,
  ProductionRoleType,
  ProductionScopeKind,
  ProductionTask,
  ProductionTaskStatus,
  RoleAssignment,
} from "./types";

export const PRODUCTION_DEPARTMENT_KEYS = [
  "story",
  "storyboard",
  "line-art",
  "background",
  "color",
  "lettering",
  "localization",
  "editorial",
  "production",
  "rights",
] as const;

export type ProductionDepartmentKey = (typeof PRODUCTION_DEPARTMENT_KEYS)[number];

export interface ProductionDepartmentDefinition {
  readonly key: ProductionDepartmentKey;
  readonly label: string;
  readonly shortLabel: string;  readonly description: string;
  readonly order: number;
  readonly primaryRoleTypes: readonly ProductionRoleType[];
  readonly reviewerRoleTypes: readonly ProductionRoleType[];
  readonly processAliases: readonly string[];
  readonly defaultCompletionCriteria: readonly string[];
}

function defineDepartment(
  definition: ProductionDepartmentDefinition,
): ProductionDepartmentDefinition {
  return Object.freeze(definition);
}

export const PRODUCTION_ROLE_LABELS: Readonly<Record<ProductionRoleType, string>> = Object.freeze({
  "story-lead": "스토리 리드",
  writer: "글 작가",
  "adaptation-writer": "각색 작가",
  "associate-writer": "보조 글작가",
  "storyboard-artist": "콘티 작가",
  "associate-artist": "보조 그림작가",
  "art-lead": "작화 리드",
  "line-artist": "선화 작가",
  colorist: "채색 작가",
  "background-artist": "배경 작가",
  letterer: "식자 담당",
  localizer: "번역·현지화",
  editor: "편집자",
  producer: "프로듀서",
  "rights-reviewer": "권리 검수",
  assistant: "작화 어시스턴트",
  "line-assistant": "선화 어시스턴트",
  "flat-color-assistant": "밑색 어시스턴트",
  "shading-assistant": "명암·채색 어시스턴트",
  "background-assistant": "배경·3D 어시스턴트",
  "effect-assistant": "후보정·이펙트 어시스턴트",
  "lettering-assistant": "식자·효과음 어시스턴트",
  "layout-artist": "레이아웃 작가",
  "key-animator": "원화 작가",
  "inbetween-animator": "동화 작가",
  compositor: "촬영·합성 담당",
  vendor: "외부 파트너",
});

export const PRODUCTION_DEPARTMENTS: readonly ProductionDepartmentDefinition[] = Object.freeze([
  defineDepartment({
    key: "story",
    label: "스토리·각색",
    shortLabel: "스토리",
    description: "시놉시스, 회차 대본, 대사와 StoryLock 정본을 관리해요.",
    order: 10,
    primaryRoleTypes: ["story-lead", "writer", "adaptation-writer", "associate-writer"],
    reviewerRoleTypes: ["story-lead", "editor", "producer"],
    processAliases: ["story", "script", "scenario", "plot", "dialogue", "adaptation", "story-lock", "manuscript-intake"],
    defaultCompletionCriteria: ["회차 의도와 정보 공개 순서 반영", "대사·복선·연속성 자체 검수", "StoryLock 입력 revision 고정"],
  }),
  defineDepartment({
    key: "storyboard",
    label: "콘티·연출",
    shortLabel: "콘티",
    description: "컷 분할, 세로 리듬, 카메라와 감정 연출을 설계해요.",
    order: 20,
    primaryRoleTypes: ["storyboard-artist", "associate-artist", "art-lead", "layout-artist"],
    reviewerRoleTypes: ["art-lead", "story-lead", "editor", "producer"],
    processAliases: ["storyboard", "thumbnail", "conte", "layout", "scroll-rhythm"],
    defaultCompletionCriteria: ["전체 컷과 스크롤 리듬 배치", "대사 안전영역 확인", "핵심 정보 공개 순서 검수"],
  }),
  defineDepartment({
    key: "line-art",
    label: "캐릭터·선화",
    shortLabel: "선화",
    description: "캐릭터 작화, 펜선, 표정과 포즈의 정합성을 책임져요.",
    order: 30,
    primaryRoleTypes: ["line-artist", "art-lead", "associate-artist", "assistant", "line-assistant", "key-animator", "inbetween-animator"],
    reviewerRoleTypes: ["art-lead", "editor"],
    processAliases: ["line-art", "lineart", "inking", "pencil", "character-art", "character", "key-animation", "inbetween"],
    defaultCompletionCriteria: ["캐릭터 모델·의상 연속성 통과", "확대 기준 선 품질 확인", "배경·채색 인계 레이어 정리"],
  }),
  defineDepartment({
    key: "background",
    label: "배경·3D",
    shortLabel: "배경",
    description: "공간, 원근, 3D 블로킹과 광원 기준을 제작해요.",
    order: 40,
    primaryRoleTypes: ["background-artist", "background-assistant", "vendor", "assistant"],
    reviewerRoleTypes: ["art-lead", "editor", "rights-reviewer"],
    processAliases: ["background", "environment", "bg", "3d", "location", "set"],
    defaultCompletionCriteria: ["원근·광원 continuity 통과", "캐릭터와 분리된 레이어", "소재 라이선스와 출처 첨부"],
  }),
  defineDepartment({
    key: "color",
    label: "밑색·채색",
    shortLabel: "채색",
    description: "밑색, 명암, 이펙트와 회차 색채 기준을 완성해요.",
    order: 50,
    primaryRoleTypes: ["colorist", "art-lead", "assistant", "flat-color-assistant", "shading-assistant", "effect-assistant", "compositor"],
    reviewerRoleTypes: ["art-lead", "editor"],
    processAliases: ["color", "colour", "coloring", "lighting", "render", "effect", "paint-bg", "compositing", "composite"],
    defaultCompletionCriteria: ["캐릭터 팔레트와 조명 기준 일치", "컷 간 색 연결 검수", "플랫폼 색공간·명암 기준 확인"],
  }),
  defineDepartment({
    key: "lettering",
    label: "식자·효과음",
    shortLabel: "식자",
    description: "말풍선, 폰트, 효과음과 읽기 순서를 편집해요.",
    order: 60,
    primaryRoleTypes: ["letterer", "lettering-assistant"],
    reviewerRoleTypes: ["editor", "story-lead", "producer"],
    processAliases: ["lettering", "typeset", "typesetting", "sfx", "balloon", "speech"],
    defaultCompletionCriteria: ["대사 정본과 텍스트 일치", "모바일 가독성과 읽기 순서 확인", "폰트·효과음 라이선스 확인"],
  }),
  defineDepartment({
    key: "localization",
    label: "번역·현지화",
    shortLabel: "현지화",
    description: "번역, 문화권별 표현과 지역별 식자 정본을 관리해요.",
    order: 65,
    primaryRoleTypes: ["localizer", "letterer"],
    reviewerRoleTypes: ["localizer", "editor", "story-lead"],
    processAliases: ["localization", "localisation", "translation", "locale", "global"],
    defaultCompletionCriteria: ["용어집과 인물 말투 일치", "문화권별 금칙·등급 기준 확인", "역번역 또는 편집 검수 완료"],
  }),
  defineDepartment({
    key: "editorial",
    label: "편집·통합 검수",
    shortLabel: "편집",
    description: "통합 원고, 연속성, 플랫폼 규격과 공동 교정을 관리해요.",
    order: 70,
    primaryRoleTypes: ["editor", "producer"],
    reviewerRoleTypes: ["editor", "producer", "story-lead", "art-lead", "rights-reviewer"],
    processAliases: ["editorial", "proof", "proofread-polish", "continuity-check", "editorial-approval", "joint-proof", "quality", "qa", "integration", "review"],
    defaultCompletionCriteria: ["서사·시각·식자 통합본 비교", "플랫폼 규격과 접근성 확인", "필수 검수 lane 승인"],
  }),
  defineDepartment({
    key: "production",
    label: "제작·게시 운영",
    shortLabel: "제작",
    description: "일정, 용량, 납품, 게시 패키지와 대외 커뮤니케이션을 조정해요.",
    order: 80,
    primaryRoleTypes: ["producer", "vendor"],
    reviewerRoleTypes: ["producer", "editor", "rights-reviewer"],
    processAliases: ["production", "publish", "publication", "delivery", "upload", "schedule", "release"],
    defaultCompletionCriteria: ["게시 후보 revision 고정", "크레딧·권리 preflight 통과", "플랫폼 업로드 패키지 검증"],
  }),
  defineDepartment({
    key: "rights",
    label: "권리·크레딧",
    shortLabel: "권리",
    description: "저작권, 외부 소재, AI 사용, 크레딧, 계약 증빙을 검수해요.",
    order: 90,
    primaryRoleTypes: ["rights-reviewer", "producer"],
    reviewerRoleTypes: ["rights-reviewer", "producer", "editor"],
    processAliases: ["rights", "credit", "compliance", "license", "contract", "provenance"],
    defaultCompletionCriteria: ["기여·크레딧 정합성 확인", "라이선스·AI 사용 증빙 확인", "게시·2차 이용 권리 범위 확인"],
  }),
]);
const DEPARTMENT_BY_KEY = new Map(PRODUCTION_DEPARTMENTS.map((entry) => [entry.key, entry]));
const ROLE_DEPARTMENT: Readonly<Record<ProductionRoleType, ProductionDepartmentKey>> = Object.freeze({
  "story-lead": "story",
  writer: "story",
  "adaptation-writer": "story",
  "associate-writer": "story",
  "storyboard-artist": "storyboard",
  "associate-artist": "storyboard",
  "art-lead": "line-art",
  "line-artist": "line-art",
  colorist: "color",
  "background-artist": "background",
  letterer: "lettering",
  localizer: "localization",
  editor: "editorial",
  producer: "production",
  "rights-reviewer": "rights",
  assistant: "line-art",
  "line-assistant": "line-art",
  "flat-color-assistant": "color",
  "shading-assistant": "color",
  "background-assistant": "background",
  "effect-assistant": "color",
  "lettering-assistant": "lettering",
  "layout-artist": "storyboard",
  "key-animator": "line-art",
  "inbetween-animator": "line-art",
  compositor: "color",
  vendor: "production",
});

export type ProductionRoleCategory =
  | "lead"
  | "specialist"
  | "associate"
  | "assistant"
  | "management"
  | "external";

export type ProductionCanonWriteAccess = "full" | "propose-only" | "read-only";

export interface ProductionRolePermissionProfile {
  readonly roleType: ProductionRoleType;
  readonly category: ProductionRoleCategory;
  readonly recommendedScopeKind: ProductionScopeKind;
  readonly defaultCapabilities: readonly string[];
  readonly allowedLayerGroups: readonly string[];
  readonly canonWriteAccess: ProductionCanonWriteAccess;
  readonly requiresLeadReview: boolean;
  readonly canApproveDepartment: boolean;
  readonly summaryKo: string;
}

function definePermissionProfile(
  profile: ProductionRolePermissionProfile,
): ProductionRolePermissionProfile {
  return Object.freeze({
    ...profile,
    defaultCapabilities: Object.freeze([...profile.defaultCapabilities]),
    allowedLayerGroups: Object.freeze([...profile.allowedLayerGroups]),
  });
}

export const PRODUCTION_ROLE_PERMISSION_PROFILES: Readonly<
  Record<ProductionRoleType, ProductionRolePermissionProfile>
> = Object.freeze({
  "story-lead": definePermissionProfile({ roleType: "story-lead", category: "lead", recommendedScopeKind: "project", defaultCapabilities: ["story.write", "canon.write", "story-lock.approve", "handoff.publish", "review.approve"], allowedLayerGroups: ["story-notes", "dialogue-draft"], canonWriteAccess: "full", requiresLeadReview: false, canApproveDepartment: true, summaryKo: "작품 설정집·대본 정본(StoryLock) 확정 및 스토리 인계 승인 권한을 가져요." }),
  writer: definePermissionProfile({ roleType: "writer", category: "specialist", recommendedScopeKind: "episode", defaultCapabilities: ["story.write", "dialogue.write", "canon.propose", "handoff.prepare"], allowedLayerGroups: ["story-notes", "dialogue-draft"], canonWriteAccess: "propose-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "회차 시놉시스, 대본, 대사를 써요. 설정집 변경은 제안(Propose)으로 반영해요." }),
  "adaptation-writer": definePermissionProfile({ roleType: "adaptation-writer", category: "specialist", recommendedScopeKind: "episode", defaultCapabilities: ["story.adapt", "scene-beat.write", "dialogue.write", "pacing.adjust", "handoff.prepare"], allowedLayerGroups: ["story-notes", "dialogue-draft", "pacing-guide"], canonWriteAccess: "propose-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "원작 서사를 웹툰 씬·컷 비트와 세로 스크롤 호흡 대본으로 각색해요. 원작 정본은 읽기 전용으로 보호돼요." }),
  "associate-writer": definePermissionProfile({ roleType: "associate-writer", category: "associate", recommendedScopeKind: "episode", defaultCapabilities: ["research.write", "sub-episode.draft", "continuity.check", "canon.propose"], allowedLayerGroups: ["story-notes", "research-board"], canonWriteAccess: "propose-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "자료조사, 서브 에피소드 초안, 설정과 대사 연속성 대조를 맡아요. StoryLock을 직접 잠글 수는 없어요." }),
  "storyboard-artist": definePermissionProfile({ roleType: "storyboard-artist", category: "specialist", recommendedScopeKind: "episode", defaultCapabilities: ["storyboard.write", "panel-cut.edit", "camera.layout", "scroll-rhythm.edit"], allowedLayerGroups: ["storyboard", "panel-frame", "camera-guide", "dialogue-placement"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "컷 분할, 카메라 구도, 세로 스크롤 리듬과 말풍선 더미 배치를 설계해요." }),
  "associate-artist": definePermissionProfile({ roleType: "associate-artist", category: "associate", recommendedScopeKind: "scene", defaultCapabilities: ["rough-sketch.write", "anatomy-pose.draft", "sub-character.sketch", "prop.sketch"], allowedLayerGroups: ["rough-sketch", "pose-guide", "sub-character-draft"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "러프 데생, 인체·포즈 잡기, 서브 캐릭터·소품 스케치를 맡아요. 메인 펜선을 확정하기 전에 작화 리드 검수를 거쳐요." }),
  "art-lead": definePermissionProfile({ roleType: "art-lead", category: "lead", recommendedScopeKind: "project", defaultCapabilities: ["art.write", "style-guide.write", "thumbnail-lock.approve", "layer-lock.override", "review.approve"], allowedLayerGroups: ["all-visual-layers"], canonWriteAccess: "propose-only", requiresLeadReview: false, canApproveDepartment: true, summaryKo: "작화 스타일 정본, 콘티·선화·채색 최종 승인 및 어시스턴트 레이어 병합 권한을 가져요." }),
  "line-artist": definePermissionProfile({ roleType: "line-artist", category: "specialist", recommendedScopeKind: "episode", defaultCapabilities: ["lineart.write", "character-acting.draw", "ink.finalize"], allowedLayerGroups: ["main-lineart", "character-lineart", "expression-detail"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "주연 캐릭터 작화, 감정 연기, 메인 펜선 원화를 책임져요." }),
  colorist: definePermissionProfile({ roleType: "colorist", category: "specialist", recommendedScopeKind: "episode", defaultCapabilities: ["color.write", "palette.manage", "lighting.render", "mood.grade"], allowedLayerGroups: ["flat-color", "shading", "lighting-grade", "color-hold"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "회차 색채 설계, 캐릭터 팔레트 정합성, 명암·조명 연출을 총괄해요." }),
  "background-artist": definePermissionProfile({ roleType: "background-artist", category: "specialist", recommendedScopeKind: "episode", defaultCapabilities: ["background.write", "three-d.layout", "perspective.setup", "environment.light"], allowedLayerGroups: ["background-3d", "background-line", "background-paint", "environment-light"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "배경 아트워크, 3D 세트 배치, 투시 그리드와 공간 조명을 설계해요." }),
  letterer: definePermissionProfile({ roleType: "letterer", category: "specialist", recommendedScopeKind: "episode", defaultCapabilities: ["lettering.write", "balloon.edit", "sfx.design", "typography.style"], allowedLayerGroups: ["balloon", "dialogue-text", "sfx-typography"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "말풍선 조판, 대사 타이포그래피, 효과음(SFX) 디자인과 모바일 가독성을 책임져요." }),
  localizer: definePermissionProfile({ roleType: "localizer", category: "specialist", recommendedScopeKind: "episode", defaultCapabilities: ["translation.write", "glossary.propose", "locale-lettering.edit"], allowedLayerGroups: ["locale-dialogue-text", "locale-sfx"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "다국어 번역, 문화권별 대사 현지화 및 지역별 식자 레이어를 편집해요." }),
  editor: definePermissionProfile({ roleType: "editor", category: "management", recommendedScopeKind: "project", defaultCapabilities: ["review.approve", "proof.annotate", "continuity.audit", "handoff.mediate"], allowedLayerGroups: ["review-annotation", "proof-overlay"], canonWriteAccess: "propose-only", requiresLeadReview: false, canApproveDepartment: true, summaryKo: "회차 기획·대본·작화·식자 통합 교정 및 검수 승인, 수정 요청(Redline) 권한을 가져요." }),
  producer: definePermissionProfile({ roleType: "producer", category: "management", recommendedScopeKind: "project", defaultCapabilities: ["schedule.manage", "assignment.manage", "workflow.configure", "release.package", "review.approve"], allowedLayerGroups: ["review-annotation"], canonWriteAccess: "read-only", requiresLeadReview: false, canApproveDepartment: true, summaryKo: "일정·인력 배정, 공정 파이프라인 설정, 위험 관리 및 게시 패키지 출고를 총괄해요." }),
  "rights-reviewer": definePermissionProfile({ roleType: "rights-reviewer", category: "management", recommendedScopeKind: "project", defaultCapabilities: ["rights.audit", "credit.verify", "license.verify", "ai-provenance.audit", "review.approve"], allowedLayerGroups: ["review-annotation"], canonWriteAccess: "read-only", requiresLeadReview: false, canApproveDepartment: true, summaryKo: "저작권, 외부 소재와 폰트 라이선스, AI 이력, 크레딧이 맞는지 감사하고 승인해요." }),
  assistant: definePermissionProfile({ roleType: "assistant", category: "assistant", recommendedScopeKind: "cut", defaultCapabilities: ["assistant.layer-write", "cleanup.edit", "flat-color.fill"], allowedLayerGroups: ["assistant-line", "assistant-flat-color", "assistant-tone"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "배정된 컷·씬 범위 안에서 보조 레이어(선화 정리·밑색·톤)만 편집해요. 메인 원화 레이어는 잠겨 있어요." }),
  "line-assistant": definePermissionProfile({ roleType: "line-assistant", category: "assistant", recommendedScopeKind: "cut", defaultCapabilities: ["line-cleanup.write", "sub-ink.draw", "gap-close.edit"], allowedLayerGroups: ["assistant-line", "sub-character-ink", "prop-ink"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "선화 클린업, 잔선 제거, 끊긴 선 연결, 모브·소품 펜터치 레이어만 편집해요. 주연 원화 레이어는 보호돼요." }),
  "flat-color-assistant": definePermissionProfile({ roleType: "flat-color-assistant", category: "assistant", recommendedScopeKind: "cut", defaultCapabilities: ["flat-color.fill", "color-mask.separate", "palette.apply-locked"], allowedLayerGroups: ["flat-color", "color-mask"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "선화 참조 기반 밑색 채우기와 파츠별(피부·의상·머리카락) 색분할 마스크 레이어만 편집해요. 지정 팔레트는 임의로 바꿀 수 없어요." }),
  "shading-assistant": definePermissionProfile({ roleType: "shading-assistant", category: "assistant", recommendedScopeKind: "cut", defaultCapabilities: ["shading.write", "cell-shadow.paint", "rim-light.paint"], allowedLayerGroups: ["shading", "highlight", "ambient-occlusion"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "고정된 밑색 클리핑 마스크 위에서 셀 명암, 림라이트, 재질 하이라이트 레이어만 편집해요." }),
  "background-assistant": definePermissionProfile({ roleType: "background-assistant", category: "assistant", recommendedScopeKind: "scene", defaultCapabilities: ["three-d.blockout", "line-extract.run", "background-tone.apply", "prop-asset.place"], allowedLayerGroups: ["background-3d", "background-line", "background-tone"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "3D 소재 배치, 투시선 맞춤, LT 선화와 톤 추출, 원경 정리 레이어를 맡아요. 소재 라이선스는 자동으로 검증돼요." }),
  "effect-assistant": definePermissionProfile({ roleType: "effect-assistant", category: "assistant", recommendedScopeKind: "cut", defaultCapabilities: ["fx-layer.write", "speedline.draw", "color-grade.propose", "atmosphere.render"], allowedLayerGroups: ["fx-overlay", "speedline", "particles", "post-grade"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "집중선·스피드선, 광학 플레어·파티클, 비·안개 대기와 후보정 필터 레이어만 비파괴 방식으로 편집해요." }),
  "lettering-assistant": definePermissionProfile({ roleType: "lettering-assistant", category: "assistant", recommendedScopeKind: "episode", defaultCapabilities: ["balloon.place", "dialogue-text.flow", "sfx-brush.place"], allowedLayerGroups: ["balloon", "dialogue-text", "sfx-typography"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "StoryLock 대사 정본을 말풍선·더미 텍스트에 흘려 넣고 효과음 배치를 도와요. 대사 원문은 임의로 고칠 수 없어요." }),
  "layout-artist": definePermissionProfile({ roleType: "layout-artist", category: "specialist", recommendedScopeKind: "scene", defaultCapabilities: ["layout.write", "camera.layout", "bg-staging.draft", "panel-cut.edit"], allowedLayerGroups: ["layout", "camera-guide", "background-draft"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "카메라 구도, 캐릭터 동선과 배경 배치를 포함한 애니메이션 레이아웃을 설계해요." }),
  "key-animator": definePermissionProfile({ roleType: "key-animator", category: "specialist", recommendedScopeKind: "cut", defaultCapabilities: ["key-animation.write", "character-acting.draw", "timing-sheet.edit"], allowedLayerGroups: ["key-animation", "main-lineart", "timing-sheet"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "핵심 포즈와 연기 타이밍, 원화 및 레이아웃 수정을 담당해요." }),
  "inbetween-animator": definePermissionProfile({ roleType: "inbetween-animator", category: "specialist", recommendedScopeKind: "cut", defaultCapabilities: ["inbetween.write", "cleanup.edit", "trace.paint"], allowedLayerGroups: ["inbetween", "assistant-line", "cleanup"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "원화 사이의 동화 프레임 보간과 클린업 선 정리를 맡아요." }),
  compositor: definePermissionProfile({ roleType: "compositor", category: "specialist", recommendedScopeKind: "episode", defaultCapabilities: ["compositing.write", "camera.animate", "fx-layer.write", "lighting.render"], allowedLayerGroups: ["compositing", "fx-overlay", "post-grade", "camera-guide"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "채색 셀, 미술 배경, 카메라 워크와 광학 효과를 촬영·합성해 최종 영상을 만들어요." }),
  vendor: definePermissionProfile({ roleType: "vendor", category: "external", recommendedScopeKind: "episode", defaultCapabilities: ["deliverable.submit", "scope-package.read"], allowedLayerGroups: ["vendor-deliverable"], canonWriteAccess: "read-only", requiresLeadReview: true, canApproveDepartment: false, summaryKo: "계약된 발주 패키지(ScopePackage) 범위 안에서만 산출물을 제출하며 내부 설정집 접근이 격리돼요." }),
});

export function productionRolePermissionProfile(
  roleType: ProductionRoleType,
): ProductionRolePermissionProfile {
  return PRODUCTION_ROLE_PERMISSION_PROFILES[roleType];
}

export interface RoleAssignmentPermissionGuardrailEvaluation {
  readonly roleType: ProductionRoleType;
  readonly profile: ProductionRolePermissionProfile;
  readonly overPrivilegedScope: boolean;
  readonly leadFlagMismatch: boolean;
  readonly unrecommendedCapabilities: readonly string[];
  readonly missingDefaultCapabilities: readonly string[];
  readonly warnings: readonly string[];
}

export function evaluateRoleAssignmentPermissionGuardrails(
  assignment: Pick<RoleAssignment, "roleType" | "scope" | "capabilities" | "lead">,
): RoleAssignmentPermissionGuardrailEvaluation {
  const profile = productionRolePermissionProfile(assignment.roleType);
  const warnings: string[] = [];
  const isAssistantOrExternal =
    profile.category === "assistant" || profile.category === "external" || profile.category === "associate";
  const overPrivilegedScope =
    isAssistantOrExternal && (assignment.scope.kind === "project" || assignment.scope.kind === "season");
  if (overPrivilegedScope) {
    warnings.push(
      `${PRODUCTION_ROLE_LABELS[assignment.roleType]} 직군에 작품·시즌 전체 범위가 부여됐어요. 최소권한 원칙에 따라 '${profile.recommendedScopeKind}' 범위로 축소하는 것을 권장해요.`,
    );
  }
  const leadFlagMismatch =
    (profile.category === "assistant" || profile.category === "external") && assignment.lead;
  if (leadFlagMismatch) {
    warnings.push(
      `${PRODUCTION_ROLE_LABELS[assignment.roleType]} 직군은 리드 승인자가 될 수 없어요. 부서 리드 지정을 해제하세요.`,
    );
  }
  const defaultSet = new Set(profile.defaultCapabilities);
  const HIGH_PRIVILEGE_CAPABILITIES = new Set([
    "canon.write",
    "story-lock.approve",
    "thumbnail-lock.approve",
    "layer-lock.override",
    "review.approve",
    "assignment.manage",
    "workflow.configure",
  ]);
  const unrecommendedCapabilities = assignment.capabilities.filter(
    (capability) => !defaultSet.has(capability) && (isAssistantOrExternal || HIGH_PRIVILEGE_CAPABILITIES.has(capability)),
  );
  if (unrecommendedCapabilities.length > 0) {
    warnings.push(
      `직군 표준 범위를 벗어난 고위험 권한(${unrecommendedCapabilities.join(", ")})이 포함되어 있어요.`,
    );
  }
  const currentSet = new Set(assignment.capabilities);
  const missingDefaultCapabilities = profile.defaultCapabilities.filter(
    (capability) => !currentSet.has(capability),
  );
  return Object.freeze({
    roleType: assignment.roleType,
    profile,
    overPrivilegedScope,
    leadFlagMismatch,
    unrecommendedCapabilities: Object.freeze(unrecommendedCapabilities),
    missingDefaultCapabilities: Object.freeze(missingDefaultCapabilities),
    warnings: Object.freeze(warnings),
  });
}

export interface ProductionPipelineStageDefinition {
  readonly key: string;
  readonly label: string;
  readonly departmentKey: ProductionDepartmentKey;
  readonly dependsOnDepartmentKeys: readonly ProductionDepartmentKey[];
}

function definePipelineStage(
  definition: ProductionPipelineStageDefinition,
): ProductionPipelineStageDefinition {
  return Object.freeze(definition);
}

export const WEBTOON_PRODUCTION_PIPELINE: readonly ProductionPipelineStageDefinition[] = Object.freeze([
  definePipelineStage({ key: "story-lock", label: "대본 잠금", departmentKey: "story", dependsOnDepartmentKeys: [] }),
  definePipelineStage({ key: "storyboard", label: "콘티·연출", departmentKey: "storyboard", dependsOnDepartmentKeys: ["story"] }),
  definePipelineStage({ key: "line-art", label: "캐릭터·선화", departmentKey: "line-art", dependsOnDepartmentKeys: ["storyboard"] }),
  definePipelineStage({ key: "background", label: "배경·3D", departmentKey: "background", dependsOnDepartmentKeys: ["storyboard"] }),
  definePipelineStage({ key: "color", label: "채색·이펙트", departmentKey: "color", dependsOnDepartmentKeys: ["line-art", "background"] }),
  definePipelineStage({ key: "lettering", label: "식자·효과음", departmentKey: "lettering", dependsOnDepartmentKeys: ["color"] }),
  definePipelineStage({ key: "joint-proof", label: "통합 교정", departmentKey: "editorial", dependsOnDepartmentKeys: ["lettering"] }),
  definePipelineStage({ key: "publication", label: "게시 패키지", departmentKey: "production", dependsOnDepartmentKeys: ["editorial", "rights"] }),
]);

const CLOSED_TASK_STATUSES = new Set<ProductionTaskStatus>(["done", "cancelled", "out-of-scope"]);
const DEPENDENCY_COMPLETE_STATUSES = new Set<ProductionTaskStatus>(["approved", "done"]);
const REVIEW_TASK_STATUSES = new Set<ProductionTaskStatus>([
  "internal-review",
  "external-review",
  "conditionally-approved",
]);

function normalizeProcessKey(value: string): string {
  return value.trim().toLocaleLowerCase("en-US").replace(/[\s_]+/gu, "-");
}

export function productionDepartment(
  key: ProductionDepartmentKey,
): ProductionDepartmentDefinition {
  const definition = DEPARTMENT_BY_KEY.get(key);
  if (!definition) throw new Error(`Unknown production department: ${key}`);
  return definition;
}

export function departmentForRole(roleType: ProductionRoleType): ProductionDepartmentKey {
  return ROLE_DEPARTMENT[roleType];
}

export function inferProductionTaskDepartment(
  task: ProductionTask,
  assignments: readonly RoleAssignment[],
): ProductionDepartmentKey | null {
  const processKey = normalizeProcessKey(task.processKey);
  const exactMatch = PRODUCTION_DEPARTMENTS.find((department) =>
    department.processAliases.includes(processKey),
  );
  if (exactMatch) return exactMatch.key;
  const aliasMatch = PRODUCTION_DEPARTMENTS.find((department) =>
    department.processAliases.some((alias) =>
      processKey.includes(`${alias}-`)
      || processKey.includes(`-${alias}`)),
  );
  if (aliasMatch) return aliasMatch.key;

  const assignmentById = new Map(assignments.map((assignment) => [assignment.id, assignment]));
  const scores = new Map<ProductionDepartmentKey, number>();
  for (const assignmentId of [...task.assignmentIds, ...task.reviewerAssignmentIds]) {
    const assignment = assignmentById.get(assignmentId);
    if (!assignment) continue;
    const key = departmentForRole(assignment.roleType);
    scores.set(key, (scores.get(key) ?? 0) + (task.assignmentIds.includes(assignmentId) ? 2 : 1));
  }
  return [...scores.entries()]
    .sort((left, right) =>
      right[1] - left[1]
      || productionDepartment(left[0]).order - productionDepartment(right[0]).order)[0]?.[0]
    ?? null;
}

function assignmentAvailable(assignment: RoleAssignment, at: string): boolean {
  if (assignment.status !== "active" && assignment.status !== "onboarding") return false;
  const instant = Date.parse(at);
  const start = Date.parse(assignment.startsAt);
  const end = assignment.endsAt ? Date.parse(assignment.endsAt) : Number.POSITIVE_INFINITY;
  return Number.isFinite(instant)
    && Number.isFinite(start)
    && start <= instant
    && instant <= end;
}

function assignmentScheduled(assignment: RoleAssignment, at: string): boolean {
  if (assignment.status !== "active" && assignment.status !== "onboarding") return false;
  const instant = Date.parse(at);
  const start = Date.parse(assignment.startsAt);
  const end = assignment.endsAt ? Date.parse(assignment.endsAt) : Number.POSITIVE_INFINITY;
  return Number.isFinite(instant)
    && Number.isFinite(start)
    && instant < start
    && instant <= end;
}

export function eligibleAssignmentsForTask(input: {
  readonly task: ProductionTask;
  readonly assignments: readonly RoleAssignment[];
  readonly departmentKey?: ProductionDepartmentKey | null;
  readonly kind: "owner" | "reviewer";
  readonly at: string;
}): readonly RoleAssignment[] {
  const departmentKey = input.departmentKey
    ?? inferProductionTaskDepartment(input.task, input.assignments);
  if (!departmentKey) return Object.freeze([]);
  const department = productionDepartment(departmentKey);
  const allowedRoles = new Set(
    input.kind === "owner" ? department.primaryRoleTypes : department.reviewerRoleTypes,
  );
  return Object.freeze(input.assignments
    .filter((assignment) =>
      assignmentAvailable(assignment, input.at)
      && allowedRoles.has(assignment.roleType)
      && scopeContains(assignment.scope, input.task.scope))
    .sort((left, right) =>
      Number(right.lead) - Number(left.lead)
      || left.startsAt.localeCompare(right.startsAt)));
}

export interface ProductionTaskGate {
  readonly taskId: string;
  readonly departmentKey: ProductionDepartmentKey | null;
  readonly missingDependencyTaskIds: readonly string[];
  readonly missingInputRevision: boolean;
  readonly missingAssignee: boolean;
  readonly missingReviewer: boolean;
  readonly missingDeliverable: boolean;
  readonly overdue: boolean;
  readonly dueSoon: boolean;
  readonly blockers: readonly string[];
  readonly warnings: readonly string[];
  readonly canStart: boolean;
  readonly canRequestReview: boolean;
  readonly canApprove: boolean;
}

export function evaluateProductionTaskGate(input: {
  readonly task: ProductionTask;
  readonly tasks: readonly ProductionTask[];
  readonly assignments: readonly RoleAssignment[];
  readonly at: string;
  readonly dueSoonHours?: number;
}): ProductionTaskGate {
  const taskById = new Map(input.tasks.map((task) => [task.id, task]));
  const departmentKey = inferProductionTaskDepartment(input.task, input.assignments);
  const eligibleOwnerIds = new Set(eligibleAssignmentsForTask({
    task: input.task,
    assignments: input.assignments,
    departmentKey,
    kind: "owner",
    at: input.at,
  }).map((assignment) => assignment.id));
  const eligibleReviewerIds = new Set(eligibleAssignmentsForTask({
    task: input.task,
    assignments: input.assignments,
    departmentKey,
    kind: "reviewer",
    at: input.at,
  }).map((assignment) => assignment.id));
  const missingDependencyTaskIds = input.task.dependencyTaskIds.filter((taskId) => {
    const dependency = taskById.get(taskId);
    return !dependency || !DEPENDENCY_COMPLETE_STATUSES.has(dependency.status);
  });
  const missingInputRevision = input.task.inputRevisionRefs.length === 0;
  const missingAssignee = !input.task.assignmentIds.some((assignmentId) =>
    eligibleOwnerIds.has(assignmentId));
  const missingReviewer = !input.task.reviewerAssignmentIds.some((assignmentId) =>
    eligibleReviewerIds.has(assignmentId));
  const missingDeliverable = input.task.outputDeliverableIds.length === 0;
  const now = Date.parse(input.at);
  const due = input.task.dueAt ? Date.parse(input.task.dueAt) : Number.NaN;
  const dueSoonHours = input.dueSoonHours ?? 72;
  const dueSoonWindow = dueSoonHours * 60 * 60 * 1_000;
  const active = !CLOSED_TASK_STATUSES.has(input.task.status);
  const overdue = active && Number.isFinite(now) && Number.isFinite(due) && due < now;
  const dueSoon = active
    && Number.isFinite(now)
    && Number.isFinite(due)
    && due >= now
    && due <= now + dueSoonWindow;
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (missingDependencyTaskIds.length > 0) {
    blockers.push(`선행 작업 ${missingDependencyTaskIds.length}개가 완료되지 않았어요.`);
  }
  if (missingInputRevision) blockers.push("시작 입력 revision이 고정되지 않았어요.");
  if (missingAssignee) blockers.push("현재 작업 가능한 주 담당자가 배정되지 않았어요.");
  if (missingReviewer) warnings.push("현재 검수 가능한 담당자가 배정되지 않았어요.");
  if (missingDeliverable) warnings.push("완료 산출물이 연결되지 않았어요.");
  if (overdue) warnings.push("마감 기한이 지났어요.");
  else if (dueSoon) warnings.push(`${dueSoonHours}시간 안에 마감돼요.`);
  return Object.freeze({
    taskId: input.task.id,
    departmentKey,
    missingDependencyTaskIds: Object.freeze(missingDependencyTaskIds),
    missingInputRevision,
    missingAssignee,
    missingReviewer,
    missingDeliverable,
    overdue,
    dueSoon,
    blockers: Object.freeze(blockers),
    warnings: Object.freeze(warnings),
    canStart: blockers.length === 0 && input.task.status === "ready",
    canRequestReview:
      blockers.length === 0
      && input.task.status === "in-progress"
      && !missingReviewer
      && !missingDeliverable,
    canApprove:
      blockers.length === 0
      && REVIEW_TASK_STATUSES.has(input.task.status)
      && !missingReviewer
      && !missingDeliverable,
  });
}

export type ProductionWorkcellHealth = "healthy" | "attention" | "blocked" | "unfilled";
export type ProductionWorkcellCoverage = "covered" | "lead-missing" | "scheduled" | "unfilled";

export interface ProductionRoleWorkcell {
  readonly department: ProductionDepartmentDefinition;
  readonly assignmentIds: readonly string[];
  readonly scheduledAssignmentIds: readonly string[];
  readonly leadAssignmentIds: readonly string[];
  readonly taskIds: readonly string[];
  readonly openTaskCount: number;
  readonly activeTaskCount: number;  readonly reviewTaskCount: number;
  readonly blockedTaskCount: number;
  readonly completedTaskCount: number;
  readonly overdueTaskCount: number;
  readonly dueSoonTaskCount: number;
  readonly likelyHours: number;
  readonly coverage: ProductionWorkcellCoverage;
  readonly health: ProductionWorkcellHealth;
}

export interface ProductionRoleWorkcellBoard {
  readonly workcells: readonly ProductionRoleWorkcell[];
  readonly taskGates: Readonly<Record<string, ProductionTaskGate>>;
  readonly unclassifiedTaskIds: readonly string[];
  readonly coverageGapDepartmentKeys: readonly ProductionDepartmentKey[];
  readonly bottleneckDepartmentKeys: readonly ProductionDepartmentKey[];
  readonly totalLikelyHours: number;
}

export function buildProductionRoleWorkcellBoard(input: {
  readonly aggregate: ProductionProjectAggregate;
  readonly at: string;
}): ProductionRoleWorkcellBoard {
  const gates = Object.fromEntries(input.aggregate.tasks.map((task) => [
    task.id,
    evaluateProductionTaskGate({
      task,
      tasks: input.aggregate.tasks,
      assignments: input.aggregate.assignments,
      at: input.at,
    }),
  ]));
  const availableAssignments = input.aggregate.assignments.filter((assignment) =>
    assignmentAvailable(assignment, input.at));
  const scheduledAssignments = input.aggregate.assignments.filter((assignment) =>
    assignmentScheduled(assignment, input.at));
  const taskDepartment = new Map(input.aggregate.tasks.map((task) => [
    task.id,
    inferProductionTaskDepartment(task, input.aggregate.assignments),
  ]));
  const workcells = PRODUCTION_DEPARTMENTS.map((department): ProductionRoleWorkcell => {
    const assignments = availableAssignments.filter((assignment) =>
      department.primaryRoleTypes.includes(assignment.roleType));
    const scheduled = scheduledAssignments.filter((assignment) =>
      department.primaryRoleTypes.includes(assignment.roleType));
    const tasks = input.aggregate.tasks.filter((task) =>
      taskDepartment.get(task.id) === department.key);
    const openTasks = tasks.filter((task) => !CLOSED_TASK_STATUSES.has(task.status));
    const blockedTaskCount = openTasks.filter((task) =>
      task.status === "blocked" || (gates[task.id]?.blockers.length ?? 0) > 0).length;
    const reviewTaskCount = openTasks.filter((task) =>
      REVIEW_TASK_STATUSES.has(task.status)).length;
    const overdueTaskCount = openTasks.filter((task) => gates[task.id]?.overdue).length;
    const dueSoonTaskCount = openTasks.filter((task) => gates[task.id]?.dueSoon).length;
    const coverage: ProductionWorkcellCoverage = assignments.length === 0
      ? scheduled.length > 0
        ? "scheduled"
        : "unfilled"
      : assignments.some((assignment) => assignment.lead)
        ? "covered"
        : "lead-missing";
    const health: ProductionWorkcellHealth = openTasks.length > 0 && coverage === "unfilled"
      ? "unfilled"
      : blockedTaskCount > 0 || overdueTaskCount > 0
        ? "blocked"
        : reviewTaskCount > 0
          || dueSoonTaskCount > 0
          || coverage === "lead-missing"
          || coverage === "scheduled"
          ? "attention"
          : "healthy";
    return Object.freeze({
      department,
      assignmentIds: Object.freeze(assignments.map((assignment) => assignment.id)),
      scheduledAssignmentIds: Object.freeze(scheduled.map((assignment) => assignment.id)),
      leadAssignmentIds: Object.freeze(assignments
        .filter((assignment) => assignment.lead)
        .map((assignment) => assignment.id)),
      taskIds: Object.freeze(tasks.map((task) => task.id)),
      openTaskCount: openTasks.length,
      activeTaskCount: openTasks.filter((task) => task.status === "in-progress").length,
      reviewTaskCount,
      blockedTaskCount,
      completedTaskCount: tasks.filter((task) => task.status === "done").length,
      overdueTaskCount,
      dueSoonTaskCount,
      likelyHours: openTasks.reduce((sum, task) =>
        sum + (task.estimateHours?.likely ?? 0), 0),
      coverage,
      health,
    });
  });
  const coverageGapDepartmentKeys = workcells
    .filter((workcell) =>
      workcell.openTaskCount > 0 && workcell.coverage !== "covered")
    .map((workcell) => workcell.department.key);
  const bottleneckDepartmentKeys = [...workcells]
    .filter((workcell) => workcell.openTaskCount > 0)
    .sort((left, right) =>
      right.blockedTaskCount - left.blockedTaskCount
      || right.overdueTaskCount - left.overdueTaskCount
      || right.reviewTaskCount - left.reviewTaskCount
      || right.likelyHours - left.likelyHours)
    .slice(0, 3)
    .map((workcell) => workcell.department.key);
  return Object.freeze({
    workcells: Object.freeze(workcells),
    taskGates: Object.freeze(gates),
    unclassifiedTaskIds: Object.freeze(input.aggregate.tasks
      .filter((task) => taskDepartment.get(task.id) === null)
      .map((task) => task.id)),
    coverageGapDepartmentKeys: Object.freeze(coverageGapDepartmentKeys),
    bottleneckDepartmentKeys: Object.freeze(bottleneckDepartmentKeys),
    totalLikelyHours: workcells.reduce((sum, workcell) =>
      sum + workcell.likelyHours, 0),
  });
}
