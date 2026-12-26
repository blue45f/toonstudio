#![forbid(unsafe_code)]
//! `StudioProjectPersistenceLedger` 원장, 역할 권한 판정, CAS 저장 및 멤버 상태 전이.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::sync::OnceLock;

use super::super::domain_store::Ledger;
use super::documents::{empty_document, DocumentKind};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};

const MAX_LEDGER_BYTES: usize = 32 * 1024 * 1024;
const MAX_MEMBERS_PER_PROJECT: usize = 200;
const MAX_SHARED_PROJECTS: usize = 200;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StudioProjectDocRecord {
    pub owner_id: String,
    pub project_id: String,
    pub revision: i64,
    pub document: Value,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StudioProjectMemberRecord {
    pub owner_id: String,
    pub project_id: String,
    pub user_id: String,
    pub role: String,
    pub status: String,
    pub invited_by: Option<String>,
    pub expires_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct StudioProjectPermissions {
    pub read: bool,
    pub write_documents: bool,
    pub comment: bool,
    pub decide_review: bool,
    pub manage_members: bool,
    pub create_share_link: bool,
}

const NO_PERMISSIONS: StudioProjectPermissions = StudioProjectPermissions {
    read: false,
    write_documents: false,
    comment: false,
    decide_review: false,
    manage_members: false,
    create_share_link: false,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct StudioProjectAccess {
    pub role: Option<&'static str>,
    pub permissions: StudioProjectPermissions,
}

pub(super) struct SaveMemberInput<'a> {
    pub owner_id: &'a str,
    pub project_id: &'a str,
    pub member_id: &'a str,
    pub invited_by: &'a str,
    pub role: &'a str,
    pub expires_at: Option<String>,
    pub now_ms: u64,
}

pub(super) fn permissions_for_role(role: &str) -> Option<(&'static str, StudioProjectPermissions)> {
    match role {
        "owner" => Some((
            "owner",
            StudioProjectPermissions {
                read: true,
                write_documents: true,
                comment: true,
                decide_review: true,
                manage_members: true,
                create_share_link: true,
            },
        )),
        "editor" => Some((
            "editor",
            StudioProjectPermissions {
                read: true,
                write_documents: true,
                comment: true,
                decide_review: false,
                manage_members: false,
                create_share_link: false,
            },
        )),
        "reviewer" => Some((
            "reviewer",
            StudioProjectPermissions {
                read: true,
                write_documents: false,
                comment: true,
                decide_review: true,
                manage_members: false,
                create_share_link: false,
            },
        )),
        "guest" => Some((
            "guest",
            StudioProjectPermissions {
                read: true,
                write_documents: false,
                comment: true,
                decide_review: true,
                manage_members: false,
                create_share_link: false,
            },
        )),
        _ => None,
    }
}

pub(super) fn resolve_access(
    actor_id: &str,
    owner_id: &str,
    membership: Option<&StudioProjectMemberRecord>,
    now_ms: u64,
) -> StudioProjectAccess {
    if actor_id.trim().is_empty() || owner_id.trim().is_empty() {
        return StudioProjectAccess {
            role: None,
            permissions: NO_PERMISSIONS,
        };
    }
    if actor_id == owner_id {
        let (role, permissions) = permissions_for_role("owner").expect("owner role");
        return StudioProjectAccess {
            role: Some(role),
            permissions,
        };
    }
    let Some(m) = membership else {
        return StudioProjectAccess {
            role: None,
            permissions: NO_PERMISSIONS,
        };
    };
    if m.user_id != actor_id || m.status != "active" {
        return StudioProjectAccess {
            role: None,
            permissions: NO_PERMISSIONS,
        };
    }
    if !matches!(m.role.as_str(), "editor" | "reviewer" | "guest") {
        return StudioProjectAccess {
            role: None,
            permissions: NO_PERMISSIONS,
        };
    }
    if let Some(exp_raw) = m.expires_at.as_deref() {
        let Some(exp_ms) = parse_iso8601_ms(exp_raw) else {
            return StudioProjectAccess {
                role: None,
                permissions: NO_PERMISSIONS,
            };
        };
        if exp_ms <= now_ms as i64 {
            return StudioProjectAccess {
                role: None,
                permissions: NO_PERMISSIONS,
            };
        }
    }
    let Some((role, permissions)) = permissions_for_role(&m.role) else {
        return StudioProjectAccess {
            role: None,
            permissions: NO_PERMISSIONS,
        };
    };
    StudioProjectAccess {
        role: Some(role),
        permissions,
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioProjectPersistenceLedger {
    /// kind -> ownerId -> projectId -> StudioProjectDocRecord
    #[serde(default)]
    pub documents: BTreeMap<String, BTreeMap<String, BTreeMap<String, StudioProjectDocRecord>>>,
    /// ownerId -> projectId -> userId -> StudioProjectMemberRecord
    #[serde(default)]
    pub members: BTreeMap<String, BTreeMap<String, BTreeMap<String, StudioProjectMemberRecord>>>,
    #[serde(skip)]
    shared_index_by_user: OnceLock<HashMap<String, Vec<(String, String)>>>,
}

impl StudioProjectPersistenceLedger {
    pub fn valid(&self) -> bool {
        for (kind, owners) in &self.documents {
            if DocumentKind::from_segment(kind).is_none() {
                return false;
            }
            for (owner_id, projects) in owners {
                for (project_id, rec) in projects {
                    if rec.owner_id != *owner_id
                        || rec.project_id != *project_id
                        || rec.revision <= 0
                    {
                        return false;
                    }
                }
            }
        }
        for (owner_id, projects) in &self.members {
            for (project_id, users) in projects {
                for (user_id, rec) in users {
                    if rec.owner_id != *owner_id
                        || rec.project_id != *project_id
                        || rec.user_id != *user_id
                        || rec.invited_by.as_deref().is_some_and(str::is_empty)
                        || !matches!(rec.role.as_str(), "editor" | "reviewer" | "guest")
                        || !matches!(
                            rec.status.as_str(),
                            "pending" | "active" | "declined" | "revoked"
                        )
                    {
                        return false;
                    }
                }
            }
        }
        crate::routes::json_size_limit::json_within_byte_limit(self, MAX_LEDGER_BYTES)
    }

    pub(super) fn get_member(
        &self,
        owner_id: &str,
        project_id: &str,
        user_id: &str,
    ) -> Option<&StudioProjectMemberRecord> {
        self.members
            .get(owner_id)
            .and_then(|p| p.get(project_id))
            .and_then(|u| u.get(user_id))
    }

    pub(super) fn access_for(
        &self,
        actor_id: &str,
        owner_id: &str,
        project_id: &str,
        now_ms: u64,
    ) -> StudioProjectAccess {
        if actor_id == owner_id {
            return resolve_access(actor_id, owner_id, None, now_ms);
        }
        let m = self.get_member(owner_id, project_id, actor_id);
        resolve_access(actor_id, owner_id, m, now_ms)
    }

    pub(super) fn snapshot_view(
        &self,
        kind: DocumentKind,
        owner_id: &str,
        project_id: &str,
        access: StudioProjectAccess,
    ) -> Value {
        if let Some(rec) = self
            .documents
            .get(kind.as_str())
            .and_then(|o| o.get(owner_id))
            .and_then(|p| p.get(project_id))
        {
            return json!({
                "ownerId": rec.owner_id,
                "projectId": rec.project_id,
                "revision": rec.revision,
                "document": rec.document,
                "updatedAt": rec.updated_at,
                "role": access.role.unwrap_or("guest"),
                "permissions": access.permissions,
            });
        }
        json!({
            "ownerId": owner_id,
            "projectId": project_id,
            "revision": 0,
            "document": empty_document(kind, project_id),
            "updatedAt": Value::Null,
            "role": access.role.unwrap_or("guest"),
            "permissions": access.permissions,
        })
    }

    pub(super) fn current_revision(
        &self,
        kind: DocumentKind,
        owner_id: &str,
        project_id: &str,
    ) -> i64 {
        self.documents
            .get(kind.as_str())
            .and_then(|o| o.get(owner_id))
            .and_then(|p| p.get(project_id))
            .map(|r| r.revision)
            .unwrap_or(0)
    }

    pub(super) fn current_document(
        &self,
        kind: DocumentKind,
        owner_id: &str,
        project_id: &str,
    ) -> Value {
        self.documents
            .get(kind.as_str())
            .and_then(|o| o.get(owner_id))
            .and_then(|p| p.get(project_id))
            .map(|r| r.document.clone())
            .unwrap_or_else(|| empty_document(kind, project_id))
    }

    pub(super) fn save_doc_cas(
        &mut self,
        kind: DocumentKind,
        owner_id: &str,
        project_id: &str,
        base_revision: i64,
        document: Value,
        now_ms: u64,
    ) -> Option<StudioProjectDocRecord> {
        let project_map = self
            .documents
            .entry(kind.as_str().to_string())
            .or_default()
            .entry(owner_id.to_string())
            .or_default();
        let current_rev = project_map.get(project_id).map(|r| r.revision).unwrap_or(0);
        if current_rev != base_revision {
            return None;
        }
        let next = StudioProjectDocRecord {
            owner_id: owner_id.to_string(),
            project_id: project_id.to_string(),
            revision: current_rev + 1,
            document,
            updated_at: format_iso8601_utc(now_ms),
        };
        project_map.insert(project_id.to_string(), next.clone());
        Some(next)
    }

    pub(super) fn list_members(
        &self,
        owner_id: &str,
        project_id: &str,
    ) -> Vec<StudioProjectMemberRecord> {
        let mut list: Vec<StudioProjectMemberRecord> = self
            .members
            .get(owner_id)
            .and_then(|p| p.get(project_id))
            .map(|u| u.values().cloned().collect())
            .unwrap_or_default();
        list.sort_by(|a, b| {
            a.created_at
                .cmp(&b.created_at)
                .then_with(|| a.user_id.cmp(&b.user_id))
        });
        list.truncate(MAX_MEMBERS_PER_PROJECT);
        list
    }

    pub(super) fn save_member(&mut self, input: SaveMemberInput<'_>) -> StudioProjectMemberRecord {
        let SaveMemberInput {
            owner_id,
            project_id,
            member_id,
            invited_by,
            role,
            expires_at,
            now_ms,
        } = input;
        let now_iso = format_iso8601_utc(now_ms);
        let eff_expiry = if role == "guest" { expires_at } else { None };
        let users = self
            .members
            .entry(owner_id.to_string())
            .or_default()
            .entry(project_id.to_string())
            .or_default();
        let updated = if let Some(existing) = users.get_mut(member_id) {
            existing.role = role.to_string();
            if matches!(existing.status.as_str(), "declined" | "revoked") {
                existing.status = "pending".to_string();
            }
            existing.invited_by = Some(invited_by.to_string());
            existing.expires_at = eff_expiry;
            existing.updated_at = now_iso;
            existing.clone()
        } else {
            let rec = StudioProjectMemberRecord {
                owner_id: owner_id.to_string(),
                project_id: project_id.to_string(),
                user_id: member_id.to_string(),
                role: role.to_string(),
                status: "pending".to_string(),
                invited_by: Some(invited_by.to_string()),
                expires_at: eff_expiry,
                created_at: now_iso.clone(),
                updated_at: now_iso,
            };
            users.insert(member_id.to_string(), rec.clone());
            rec
        };
        self.shared_index_by_user.take();
        updated
    }

    pub(super) fn revoke_member(
        &mut self,
        owner_id: &str,
        project_id: &str,
        member_id: &str,
        now_ms: u64,
    ) -> Option<StudioProjectMemberRecord> {
        let rec = self
            .members
            .get_mut(owner_id)?
            .get_mut(project_id)?
            .get_mut(member_id)?;
        if rec.status == "revoked" {
            return None;
        }
        rec.status = "revoked".to_string();
        rec.updated_at = format_iso8601_utc(now_ms);
        let out = rec.clone();
        self.shared_index_by_user.take();
        Some(out)
    }

    pub(super) fn respond_member_invite(
        &mut self,
        owner_id: &str,
        project_id: &str,
        user_id: &str,
        accept: bool,
        now_ms: u64,
    ) -> Option<StudioProjectMemberRecord> {
        let rec = self
            .members
            .get_mut(owner_id)?
            .get_mut(project_id)?
            .get_mut(user_id)?;
        if rec.status != "pending" {
            return None;
        }
        rec.status = if accept { "active" } else { "declined" }.to_string();
        rec.updated_at = format_iso8601_utc(now_ms);
        let out = rec.clone();
        self.shared_index_by_user.take();
        Some(out)
    }

    fn build_shared_index(&self) -> HashMap<String, Vec<(String, String)>> {
        let mut index: HashMap<String, Vec<(String, String)>> = HashMap::new();
        for (owner_id, projects) in &self.members {
            for (project_id, users) in projects {
                for (uid, rec) in users {
                    if matches!(rec.status.as_str(), "pending" | "active") {
                        index
                            .entry(uid.clone())
                            .or_default()
                            .push((owner_id.clone(), project_id.clone()));
                    }
                }
            }
        }
        index
    }

    pub(super) fn list_shared_projects(&self, user_id: &str) -> Vec<StudioProjectMemberRecord> {
        let index = self
            .shared_index_by_user
            .get_or_init(|| self.build_shared_index());
        let mut list = Vec::new();
        if let Some(coords) = index.get(user_id) {
            for (owner_id, project_id) in coords {
                if let Some(rec) = self.get_member(owner_id, project_id, user_id) {
                    if matches!(rec.status.as_str(), "pending" | "active") {
                        list.push(rec.clone());
                    }
                }
            }
        }
        list.sort_by(|a, b| {
            b.updated_at
                .cmp(&a.updated_at)
                .then_with(|| a.project_id.cmp(&b.project_id))
        });
        list.truncate(MAX_SHARED_PROJECTS);
        list
    }
}

impl Ledger for StudioProjectPersistenceLedger {
    const NAME: &'static str = "studio_project_persistence";

    fn valid(&self) -> bool {
        StudioProjectPersistenceLedger::valid(self)
    }
}
