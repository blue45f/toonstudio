//! 공개 작품 정보와 별도로 원본 획에 팀 권한을 적용한다.
use super::creator_studio_store::{can_edit_work, CreatorStudioState};
use crate::security_middleware::ApiError;

pub(crate) fn has_access_locked(
    guard: &super::creator_studio_store::CreatorStudioInner,
    user_id: &str,
    work_id: &str,
    write: bool,
) -> bool {
    let Some(work) = guard.works.get(work_id) else {
        return false;
    };
    can_edit_work(guard, work, user_id)
        || (!write
            && guard.team_members.get(work_id).is_some_and(|members| {
                members
                    .iter()
                    .any(|member| member.user_id == user_id && member.status == "accepted")
            }))
}

pub(crate) fn require_access(
    state: &CreatorStudioState,
    user_id: &str,
    work_id: &str,
    write: bool,
) -> Result<(), ApiError> {
    let denied = || ApiError::forbidden("이 작품의 스트로크에 접근할 권한이 없어요.");
    let guard = state.inner.read().map_err(|_| denied())?;
    if has_access_locked(&guard, user_id, work_id, write) {
        Ok(())
    } else {
        Err(denied())
    }
}

#[cfg(test)]
pub(crate) fn seed_work(state: &CreatorStudioState, work_id: &str, reader: &str) {
    use super::creator_studio_store::{TeamMemberRecord, WorkRecord};
    let owner = "demo-artist-01";
    let mut guard = state.inner.write().unwrap();
    guard.works.insert(
        work_id.into(),
        WorkRecord {
            id: work_id.into(),
            author_id: owner.into(),
            series_id: None,
            title: "검증용 원고".into(),
            synopsis: String::new(),
            format: "webtoon".into(),
            status: "published".into(),
            visibility: "public".into(),
            tags: vec![],
            content: serde_json::json!({}),
            likes: Default::default(),
            bookmarks: Default::default(),
            current_revision: 0,
            scheduled_publish_at: None,
            created_at: String::new(),
            updated_at: String::new(),
        },
    );
    guard.team_members.insert(
        work_id.into(),
        vec![TeamMemberRecord {
            work_id: work_id.into(),
            user_id: reader.into(),
            role: "viewer".into(),
            status: "accepted".into(),
            invited_by: owner.into(),
            invited_at: String::new(),
            responded_at: None,
        }],
    );
}

#[cfg(test)]
#[test]
fn raw_strokes_use_private_team_roles_even_when_work_is_public() {
    let state = CreatorStudioState::new();
    seed_work(&state, "work", "reader");
    assert!(require_access(&state, "demo-artist-01", "work", true).is_ok());
    assert!(require_access(&state, "reader", "work", false).is_ok());
    assert!(require_access(&state, "reader", "work", true).is_err());
    assert!(require_access(&state, "nonmember", "work", false).is_err());
    assert!(require_access(&state, "demo-artist-01", "unknown", true).is_err());
}
