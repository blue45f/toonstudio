//! Read roles and projections from the same authority used to check the session.
//! In particular, an unavailable Postgres user must not inherit a local role.
use super::CoreState;
use crate::pg_read_queries::fetch_auth_user;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use std::collections::{HashMap, HashSet};

pub(super) struct Actor {
    pub id: String,
    pub role: String,
}
impl Actor {
    pub fn staff(&self) -> bool {
        matches!(self.role.as_str(), "admin" | "operator")
    }
}
#[derive(Default)]
pub(super) struct Profile {
    pub name: Option<String>,
    pub email: Option<String>,
}
#[derive(Default)]
pub(super) struct Profiles(HashMap<String, Profile>);
impl Profiles {
    pub fn get(&self, id: &str) -> Option<&Profile> {
        self.0.get(id)
    }
}
impl CoreState {
    pub(super) fn domain_actor(&self, ctx: &RequestContext) -> Result<Option<Actor>, ApiError> {
        let Some(session) = ctx.auth_user.as_ref() else {
            return Ok(None);
        };
        let id = &session.user_id;
        let role = if let Some(pg) = &self.pg_read {
            fetch_auth_user(pg, id)
                .map_err(|_| database_unavailable_503("auth.session"))?
                .filter(|u| u.is_active() && u.session_version == session.session_version.max(1))
                .map(|u| u.role)
        } else {
            self.storage
                .find_user_by_id(id)
                .filter(|u| u.status == "active" && u.session_version == session.session_version)
                .map(|u| u.role)
        };
        let role = role.ok_or_else(|| ApiError::forbidden("유효한 로그인 세션이 필요해요."))?;
        Ok(Some(Actor {
            id: id.clone(),
            role,
        }))
    }
    // One lookup for a whole page/thread; only the review queue requires emails.
    pub(super) fn domain_profiles<'a>(
        &self,
        ids: impl IntoIterator<Item = &'a str>,
        include_email: bool,
    ) -> Result<Profiles, ApiError> {
        let ids: HashSet<_> = ids.into_iter().collect();
        let mut profiles = Profiles::default();
        if ids.is_empty() {
            return Ok(profiles);
        }
        if let Some(pg) = &self.pg_read {
            let ids: Vec<_> = ids.into_iter().collect();
            let unavailable = || database_unavailable_503("user.profiles");
            let rows = pg
                .query(
                    r#"SELECT id::text, name::text, CASE WHEN $2 THEN email::text END
                   FROM "user" WHERE id::text = ANY($1::text[])"#,
                    &[&ids, &include_email],
                )
                .map_err(|_| unavailable())?;
            for r in rows {
                let id: String = r.try_get(0).map_err(|_| unavailable())?;
                let name = r.try_get(1).map_err(|_| unavailable())?;
                let email = r.try_get(2).map_err(|_| unavailable())?;
                profiles.0.insert(id, Profile { name, email });
            }
        } else {
            for id in ids {
                if let Some(u) = self.storage.find_user_by_id(id) {
                    profiles.0.insert(
                        u.id,
                        Profile {
                            name: u.name,
                            email: include_email.then_some(u.email),
                        },
                    );
                }
            }
        }
        Ok(profiles)
    }
}
