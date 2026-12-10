import {
  SECURITY_PERMISSION_LABELS,
  SECURITY_ROLE_CATALOG,
  type SecurityPermissionId,
  type SecurityRoleId,
  type SecurityScopeType,
} from "@toonstudio/contracts/studio-security-rbac";

export interface RbacBilingualLabel {
  readonly ko: string;
  readonly en: string;
}

// 계약(contracts)은 한국어 이름만 들고 있어 영어 이름은 화면 쪽에서 짝지어 둔다.
const ROLE_LABELS_EN: Readonly<Record<SecurityRoleId, string>> = {
  studio_owner: "Studio owner",
  executive_pd: "Executive producer",
  main_author: "Lead author",
  story_director: "Story & storyboard director",
  lead_artist: "Art director",
  line_assistant: "Line art assistant",
  color_assistant: "Flats & color assistant",
  bg3d_artist: "3D background & modeling",
  fx_post_artist: "Effects & post-processing",
  lettering_qc: "Lettering, localization & QC",
  ip_manager: "IP business manager",
  guest_reviewer: "Guest reviewer (read-only)",
};

const PERMISSION_LABELS_EN: Readonly<Record<SecurityPermissionId, string>> = {
  "manuscript:read": "View manuscript",
  "manuscript:write_all": "Edit all layers",
  "manuscript:write_assigned_layer": "Edit assigned layers only",
  "manuscript:export_raw": "Export source PSD / high-res",
  "asset3d:download_source": "Download source 3D models",
  "ip:view_contracts": "View IP contracts",
  "ip:manage_expansion": "Manage IP expansion",
  "billing:view": "View settlements",
  "billing:manage": "Approve settlements & payments",
  "rbac:manage_roles": "Manage roles & permissions",
  "cafe:moderate": "Moderate cafes & community",
  "plaza:post_recruitment": "Post recruiting listings",
  "mcp:execute_draw": "Run MCP/CLI auto-drawing",
  "audit:view_logs": "View security audit logs",
};

export const RBAC_SCOPE_LABELS: Readonly<Record<SecurityScopeType, RbacBilingualLabel>> = {
  studio: { ko: "스튜디오 전체", en: "Whole studio" },
  team: { ko: "팀", en: "Team" },
  work: { ko: "작품", en: "Work" },
  project: { ko: "프로젝트", en: "Project" },
};

export const RBAC_ROLE_LABELS: ReadonlyMap<SecurityRoleId, RbacBilingualLabel> = new Map(
  SECURITY_ROLE_CATALOG.map((role) => [role.id, { ko: role.labelKo, en: ROLE_LABELS_EN[role.id] }]),
);

export function rbacPermissionLabel(permission: SecurityPermissionId): RbacBilingualLabel {
  return { ko: SECURITY_PERMISSION_LABELS[permission], en: PERMISSION_LABELS_EN[permission] };
}

/** 기본으로 보여 주는 예시 멤버. 이름은 언어마다 따로 보여 주되 저장 값은 한국어 그대로 둔다. */
export const RBAC_SAMPLE_MEMBER_NAMES: ReadonlyMap<string, RbacBilingualLabel> = new Map([
  ["u-owner", { ko: "김대표 (스튜디오 오너)", en: "Kim (studio owner)" }],
  ["u-line", { ko: "루나 (선화 어시)", en: "Luna (line art assistant)" }],
  ["u-guest", { ko: "외부 편집자 (검수)", en: "Outside editor (review)" }],
]);
