#![forbid(unsafe_code)]
//! 툰스튜디오 전사 보안 역할(12종) 및 세분화 권한(14종) 정적 카탈로그와 평가 규칙.

use serde_json::{json, Value};

use super::types::RoleAssignmentRecord;

pub(crate) const ALL_PERMISSIONS: &[&str] = &[
    "manuscript:read",
    "manuscript:write_all",
    "manuscript:write_assigned_layer",
    "manuscript:export_raw",
    "asset3d:download_source",
    "ip:view_contracts",
    "ip:manage_expansion",
    "billing:view",
    "billing:manage",
    "rbac:manage_roles",
    "cafe:moderate",
    "plaza:post_recruitment",
    "mcp:execute_draw",
    "audit:view_logs",
];

pub(crate) const ROLE_IDS: &[&str] = &[
    "studio_owner",
    "executive_pd",
    "main_author",
    "story_director",
    "lead_artist",
    "line_assistant",
    "color_assistant",
    "bg3d_artist",
    "fx_post_artist",
    "lettering_qc",
    "ip_manager",
    "guest_reviewer",
];

#[derive(Debug, Clone, Copy)]
pub(crate) struct SecurityRoleDef {
    pub id: &'static str,
    pub label_ko: &'static str,
    pub hierarchy_rank: u32,
    pub default_permissions: &'static [&'static str],
    pub enforce_watermark: bool,
    pub block_raw_export: bool,
}

pub(crate) const SECURITY_ROLE_CATALOG: &[SecurityRoleDef] = &[
    SecurityRoleDef {
        id: "studio_owner",
        label_ko: "스튜디오 대표 (Owner)",
        hierarchy_rank: 100,
        default_permissions: ALL_PERMISSIONS,
        enforce_watermark: false,
        block_raw_export: false,
    },
    SecurityRoleDef {
        id: "executive_pd",
        label_ko: "총괄 PD",
        hierarchy_rank: 90,
        default_permissions: &[
            "manuscript:read",
            "manuscript:write_all",
            "manuscript:export_raw",
            "ip:view_contracts",
            "ip:manage_expansion",
            "billing:view",
            "rbac:manage_roles",
            "cafe:moderate",
            "plaza:post_recruitment",
            "mcp:execute_draw",
            "audit:view_logs",
        ],
        enforce_watermark: false,
        block_raw_export: false,
    },
    SecurityRoleDef {
        id: "main_author",
        label_ko: "메인 작가",
        hierarchy_rank: 85,
        default_permissions: &[
            "manuscript:read",
            "manuscript:write_all",
            "manuscript:export_raw",
            "asset3d:download_source",
            "ip:view_contracts",
            "ip:manage_expansion",
            "cafe:moderate",
            "plaza:post_recruitment",
            "mcp:execute_draw",
        ],
        enforce_watermark: false,
        block_raw_export: false,
    },
    SecurityRoleDef {
        id: "story_director",
        label_ko: "글·콘티 디렉터",
        hierarchy_rank: 75,
        default_permissions: &[
            "manuscript:read",
            "manuscript:write_assigned_layer",
            "ip:view_contracts",
            "cafe:moderate",
        ],
        enforce_watermark: false,
        block_raw_export: true,
    },
    SecurityRoleDef {
        id: "lead_artist",
        label_ko: "작화 총괄 (작감)",
        hierarchy_rank: 75,
        default_permissions: &[
            "manuscript:read",
            "manuscript:write_all",
            "asset3d:download_source",
            "mcp:execute_draw",
        ],
        enforce_watermark: false,
        block_raw_export: true,
    },
    SecurityRoleDef {
        id: "line_assistant",
        label_ko: "선화 어시스턴트",
        hierarchy_rank: 50,
        default_permissions: &[
            "manuscript:read",
            "manuscript:write_assigned_layer",
            "mcp:execute_draw",
        ],
        enforce_watermark: true,
        block_raw_export: true,
    },
    SecurityRoleDef {
        id: "color_assistant",
        label_ko: "밑색·채색 어시스턴트",
        hierarchy_rank: 50,
        default_permissions: &["manuscript:read", "manuscript:write_assigned_layer"],
        enforce_watermark: true,
        block_raw_export: true,
    },
    SecurityRoleDef {
        id: "bg3d_artist",
        label_ko: "3D 배경·모델링 담당",
        hierarchy_rank: 55,
        default_permissions: &[
            "manuscript:read",
            "manuscript:write_assigned_layer",
            "asset3d:download_source",
        ],
        enforce_watermark: true,
        block_raw_export: true,
    },
    SecurityRoleDef {
        id: "fx_post_artist",
        label_ko: "효과·후보정·원꾸 담당",
        hierarchy_rank: 55,
        default_permissions: &[
            "manuscript:read",
            "manuscript:write_assigned_layer",
            "mcp:execute_draw",
        ],
        enforce_watermark: true,
        block_raw_export: true,
    },
    SecurityRoleDef {
        id: "lettering_qc",
        label_ko: "식자·현지화·QC 담당",
        hierarchy_rank: 50,
        default_permissions: &["manuscript:read", "manuscript:write_assigned_layer"],
        enforce_watermark: true,
        block_raw_export: true,
    },
    SecurityRoleDef {
        id: "ip_manager",
        label_ko: "IP 사업 매니저",
        hierarchy_rank: 70,
        default_permissions: &[
            "manuscript:read",
            "ip:view_contracts",
            "ip:manage_expansion",
            "billing:view",
        ],
        enforce_watermark: true,
        block_raw_export: true,
    },
    SecurityRoleDef {
        id: "guest_reviewer",
        label_ko: "외부 검수·게스트 (읽기 전용)",
        hierarchy_rank: 10,
        default_permissions: &["manuscript:read"],
        enforce_watermark: true,
        block_raw_export: true,
    },
];

pub(crate) fn permission_label_ko(permission: &str) -> &'static str {
    match permission {
        "manuscript:read" => "원고 열람",
        "manuscript:write_all" => "전체 레이어 편집",
        "manuscript:write_assigned_layer" => "담당 레이어만 편집",
        "manuscript:export_raw" => "원본 PSD/고해상도 반출",
        "asset3d:download_source" => "3D 원본 모델 다운로드",
        "ip:view_contracts" => "IP 계약서 열람",
        "ip:manage_expansion" => "IP 확장 파이프라인 관리",
        "billing:view" => "정산 내역 조회",
        "billing:manage" => "정산/결제 승인",
        "rbac:manage_roles" => "역할·권한 관리",
        "cafe:moderate" => "카페·커뮤니티 운영",
        "plaza:post_recruitment" => "구인 광장 모집 등록",
        "mcp:execute_draw" => "MCP/CLI 자동 드로잉 실행",
        "audit:view_logs" => "보안 감사 로그 열람",
        _ => "알 수 없는 권한",
    }
}

pub(crate) fn get_security_role(role_id: &str) -> SecurityRoleDef {
    SECURITY_ROLE_CATALOG
        .iter()
        .copied()
        .find(|r| r.id == role_id)
        .unwrap_or(SECURITY_ROLE_CATALOG[SECURITY_ROLE_CATALOG.len() - 1])
}

pub(crate) fn roles_catalog_json() -> Value {
    let roles: Vec<Value> = SECURITY_ROLE_CATALOG
        .iter()
        .map(|r| {
            json!({
                "id": r.id,
                "labelKo": r.label_ko,
                "hierarchyRank": r.hierarchy_rank,
                "defaultPermissions": r.default_permissions,
                "enforceWatermark": r.enforce_watermark,
                "blockRawExport": r.block_raw_export,
            })
        })
        .collect();
    json!({ "roles": roles })
}

pub(crate) fn resolve_effective_permissions(assignment: &RoleAssignmentRecord) -> Vec<String> {
    let role = get_security_role(&assignment.role_id);
    let mut set: Vec<String> = role
        .default_permissions
        .iter()
        .map(|s| (*s).to_string())
        .collect();
    if let Some(extra) = &assignment.extra_granted {
        for perm in extra {
            if !set.contains(perm) {
                set.push(perm.clone());
            }
        }
    }
    if let Some(revoked) = &assignment.explicitly_revoked {
        set.retain(|p| !revoked.contains(p));
    }
    let explicitly_granted_raw = assignment
        .extra_granted
        .as_ref()
        .is_some_and(|extra| extra.iter().any(|p| p == "manuscript:export_raw"));
    if role.block_raw_export && !explicitly_granted_raw {
        set.retain(|p| p != "manuscript:export_raw");
    }
    set
}

pub(crate) fn can_assign_target_role(actor_role_id: &str, target_role_id: &str) -> bool {
    let actor = get_security_role(actor_role_id);
    let target = get_security_role(target_role_id);
    actor.default_permissions.contains(&"rbac:manage_roles")
        && actor.hierarchy_rank >= target.hierarchy_rank
}

pub(crate) fn evaluate_security_permission(
    assignment: &RoleAssignmentRecord,
    permission: &str,
) -> Value {
    let role = get_security_role(&assignment.role_id);
    let effective = resolve_effective_permissions(assignment);
    let allowed = effective.iter().any(|p| p == permission);
    let perm_label = permission_label_ko(permission);
    let reason_ko = if allowed {
        format!("{} 역할의 [{}] 권한이 승인됐어요.", role.label_ko, perm_label)
    } else {
        format!("{} 역할에는 [{}] 권한이 없어요.", role.label_ko, perm_label)
    };
    json!({
        "allowed": allowed,
        "roleId": assignment.role_id,
        "permission": permission,
        "enforceWatermark": role.enforce_watermark,
        "reasonKo": reason_ko,
    })
}
