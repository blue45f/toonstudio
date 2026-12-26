import type {
  ProductionAuthorityField,
  ProductionHandoffStatus,
  ProductionHierarchyKind,
  ProductionRole,
} from "./studio-production-workspace-runtime";

export interface StudioProductionRoleCandidate {
  readonly memberId: string;
  readonly displayName: string;
  /** Access permission from Studio Team. It is displayed but never converted into a production role. */
  readonly accessRole: string | null;
  readonly isCurrentUser?: boolean;
  readonly recommendedRoles?: readonly ProductionRole[];
}

let fallbackId = 0;
export function createProductionOperationId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.().replaceAll("-", "").slice(0, 12);
  if (random) return `${prefix}-${random}`;
  fallbackId += 1;
  return `${prefix}-${Date.now().toString(36)}-${fallbackId.toString(36)}`;
}

export const ROLE_LABELS: Readonly<Record<ProductionRole, string>> = {
  story: "스토리",
  storyboard: "콘티",
  lineart: "선화",
  color: "채색",
  background: "배경",
  lettering: "레터링",
  reviewer: "검수",
  director: "디렉터",
  publisher: "게시",
};

export const MANUAL_MEMBER_SELECTION = "__manual__";

export const ACCESS_ROLE_LABELS: Readonly<Record<string, string>> = {
  owner: "소유자",
  admin: "관리자",
  editor: "편집",
  commenter: "댓글",
  viewer: "보기",
  local: "개인 작업",
};

export const HIERARCHY_LABELS: Readonly<Record<ProductionHierarchyKind, string>> = {
  episode: "에피소드",
  sequence: "시퀀스",
  scene: "장면",
  page: "페이지",
};

export const AUTHORITY_LABELS: Readonly<Record<ProductionAuthorityField, string>> = {
  dialogue: "대사",
  "balloon-layout": "말풍선 배치",
  "panel-layout": "컷 구성",
  "character-continuity": "캐릭터 연속성",
  background: "배경",
  publishing: "게시 정보",
};

export const HANDOFF_LABELS: Readonly<Record<ProductionHandoffStatus, string>> = {
  draft: "작성 중",
  ready: "인계 준비",
  accepted: "인수 완료",
  "changes-requested": "수정 요청",
};

export function parentKinds(kind: ProductionHierarchyKind): readonly ProductionHierarchyKind[] {
  switch (kind) {
    case "episode": return [];
    case "sequence": return ["episode"];
    case "scene": return ["sequence"];
    case "page": return ["scene"];
  }
}

export function splitHandoffLines(value: string): readonly string[] {
  return [...new Set(value
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean))]
    .slice(0, 128);
}
