#![forbid(unsafe_code)]
//! 창작자 채용 홀드 만료·자동화 정합성·지원 철회/공고 비공개/이력서 삭제 연쇄 정리 규칙.

use std::collections::{BTreeMap, HashSet};

use crate::routes::CoreState;
use crate::security_middleware::ApiError;

use super::model::{HiringWorkspace, InterviewApplicationRef};
use super::records::is_post_unavailable;

pub fn sync_interview_application(ws: &mut HiringWorkspace, app_id: &str) {
    let Some(app) = ws.collab_applications.get(app_id).cloned() else {
        return;
    };
    let Some(post) = ws.collab_posts.get(&app.post_id) else {
        return;
    };
    ws.interview_applications.insert(
        app.id.clone(),
        InterviewApplicationRef {
            application_id: app.id,
            post_id: app.post_id,
            post_owner_id: post.user_id.clone(),
            applicant_id: app.user_id,
            status: app.status,
            post_deleted: post.deleted_at_ms.is_some(),
        },
    );
}

pub fn revoke_application_rooms(ws: &mut HiringWorkspace, application_id: &str) {
    let mut target_rooms: Vec<(String, u32, String)> = Vec::new();
    for room in ws.rooms.values_mut() {
        if room.application_id.as_deref() == Some(application_id) {
            if room.status != "ended" {
                room.status = "ended".into();
                room.epoch = room.epoch.saturating_add(1);
            }
            target_rooms.push((room.id.clone(), room.epoch, room.host_id.clone()));
        }
    }
    if target_rooms.is_empty() {
        return;
    }
    let room_ids: HashSet<String> = target_rooms.iter().map(|(id, _, _)| id.clone()).collect();
    for (rid, epoch, host_id) in target_rooms {
        let keys: Vec<String> = ws
            .room_admissions
            .iter()
            .filter(|(_, a)| a.room_id == rid && a.user_id != host_id)
            .map(|(k, _)| k.clone())
            .collect();
        for key in keys {
            if let Some(adm) = ws.room_admissions.get_mut(&key) {
                adm.status = "removed".into();
                adm.epoch = epoch;
            }
        }
    }
    ws.room_messages.retain(|m| !room_ids.contains(&m.room_id));
}

pub fn invalidate_automation_for_post(ws: &mut HiringWorkspace, post_id: &str, now_ms: u64) {
    for job in ws.hiring_campaign_jobs.values_mut() {
        if job.post_id == post_id && matches!(job.status.as_str(), "queued" | "processing") {
            job.status = "stopped".into();
            job.terminal_reason = Some("post-changed".into());
            job.claim_token = None;
            job.lease_until_ms = None;
            job.updated_at_ms = now_ms;
        }
    }
}

pub fn invalidate_automation_for_slot(ws: &mut HiringWorkspace, slot_id: &str, now_ms: u64) {
    if let Some(job) = ws.hiring_campaign_jobs.get_mut(slot_id) {
        if matches!(job.status.as_str(), "queued" | "processing") {
            job.status = "stopped".into();
            job.terminal_reason = Some("terms-or-slot-changed".into());
            job.claim_token = None;
            job.lease_until_ms = None;
            job.updated_at_ms = now_ms;
        }
    }
    for inv in ws.hiring_invitations.values_mut() {
        if inv.slot_id == slot_id && matches!(inv.state.as_str(), "unread" | "read" | "interested")
        {
            inv.state = "cancelled".into();
        }
    }
}

pub fn invalidate_automation_for_campaign_stop(
    ws: &mut HiringWorkspace,
    slot_id: &str,
    now_ms: u64,
) {
    if let Some(job) = ws.hiring_campaign_jobs.get_mut(slot_id) {
        if matches!(job.status.as_str(), "queued" | "processing") {
            job.status = "stopped".into();
            job.terminal_reason = Some("campaign-stopped".into());
            job.claim_token = None;
            job.lease_until_ms = None;
            job.updated_at_ms = now_ms;
        }
    }
}

fn fail_outbox_for_commitments(ws: &mut HiringWorkspace, commitment_ids: &HashSet<String>) {
    if commitment_ids.is_empty() {
        return;
    }
    for entry in ws.hiring_outbox.values_mut() {
        if entry.event_type == "role-assignment-requested"
            && matches!(entry.state.as_str(), "pending" | "processing")
            && commitment_ids.contains(&entry.aggregate_id)
        {
            entry.state = "failed".into();
        }
    }
}

/// DB 트리거 `creator_hiring_post_unavailable`와 동일한 연쇄 정리.
pub fn apply_post_unavailable_cascade(ws: &mut HiringWorkspace, post_id: &str, now_ms: u64) {
    let slot_ids: HashSet<String> = ws
        .hiring_slots
        .values()
        .filter(|s| s.post_id == post_id)
        .map(|s| s.id.clone())
        .collect();
    if slot_ids.is_empty() {
        return;
    }
    let mut cancelled_commitments: HashSet<String> = HashSet::new();
    for comm in ws.hiring_commitments.values_mut() {
        if slot_ids.contains(&comm.slot_id) && comm.state == "reserved" {
            comm.state = "cancelled".into();
            cancelled_commitments.insert(comm.id.clone());
        }
    }
    for offer in ws.hiring_offers.values_mut() {
        if slot_ids.contains(&offer.slot_id) && matches!(offer.state.as_str(), "pending" | "accepted")
        {
            offer.state = "cancelled".into();
        }
    }
    for slot in ws.hiring_slots.values_mut() {
        if slot.post_id == post_id && matches!(slot.state.as_str(), "open" | "matching" | "reserved")
        {
            slot.state = "paused".into();
            slot.revision = slot.revision.saturating_add(1);
            slot.updated_at_ms = now_ms;
        }
    }
    for camp in ws.hiring_campaigns.values_mut() {
        if slot_ids.contains(&camp.slot_id) {
            camp.state = "stopped".into();
        }
    }
    for inv in ws.hiring_invitations.values_mut() {
        if slot_ids.contains(&inv.slot_id)
            && matches!(inv.state.as_str(), "unread" | "read" | "interested")
        {
            inv.state = "cancelled".into();
        }
    }
    fail_outbox_for_commitments(ws, &cancelled_commitments);
}

/// DB 트리거 `creator_hiring_redact_withdrawn_application` 및 면접 방 철회 반영.
pub fn apply_application_withdrawn_cascade(
    ws: &mut HiringWorkspace,
    application_id: &str,
    post_id: &str,
    candidate_id: &str,
    now_ms: u64,
) {
    for snap in ws.application_snapshots.values_mut() {
        if snap.application_id == application_id {
            snap.content = None;
            snap.redacted_at_ms.get_or_insert(now_ms);
            snap.redaction_reason
                .get_or_insert_with(|| "application-withdrawn".into());
        }
    }
    let slot_ids: HashSet<String> = ws
        .hiring_slots
        .values()
        .filter(|s| s.post_id == post_id)
        .map(|s| s.id.clone())
        .collect();
    let mut cancelled_commitments: HashSet<String> = HashSet::new();
    for comm in ws.hiring_commitments.values_mut() {
        if slot_ids.contains(&comm.slot_id)
            && comm.candidate_id == candidate_id
            && comm.state == "reserved"
        {
            comm.state = "cancelled".into();
            cancelled_commitments.insert(comm.id.clone());
        }
    }
    for offer in ws.hiring_offers.values_mut() {
        if slot_ids.contains(&offer.slot_id)
            && offer.candidate_id == candidate_id
            && matches!(offer.state.as_str(), "pending" | "accepted")
        {
            offer.state = "cancelled".into();
        }
    }
    let active_slots: HashSet<String> = ws
        .hiring_commitments
        .values()
        .filter(|c| matches!(c.state.as_str(), "reserved" | "active"))
        .map(|c| c.slot_id.clone())
        .collect();
    for slot in ws.hiring_slots.values_mut() {
        if slot.post_id == post_id && slot.state == "reserved" && !active_slots.contains(&slot.id) {
            slot.state = "open".into();
            slot.revision = slot.revision.saturating_add(1);
            slot.updated_at_ms = now_ms;
        }
    }
    fail_outbox_for_commitments(ws, &cancelled_commitments);
    revoke_application_rooms(ws, application_id);
    sync_interview_application(ws, application_id);
}

pub fn redact_deleted_resume_snapshots(ws: &mut HiringWorkspace, resume_id: &str, now_ms: u64) {
    let ver_ids: HashSet<String> = ws
        .resume_versions
        .iter()
        .filter(|v| v.resume_id == resume_id)
        .map(|v| v.id.clone())
        .collect();
    for snap in ws.application_snapshots.values_mut() {
        if snap
            .resume_version_id
            .as_deref()
            .is_some_and(|vid| ver_ids.contains(vid))
        {
            snap.content = None;
            snap.redacted_at_ms.get_or_insert(now_ms);
            snap.redaction_reason
                .get_or_insert_with(|| "resume-deleted".into());
            snap.resume_version_id = None;
        }
    }
}

pub fn redact_career_copy_snapshots(ws: &mut HiringWorkspace, career_id: &str, now_ms: u64) {
    let resume_ids: HashSet<String> = ws
        .resume_career_sources
        .values()
        .filter(|s| s.career_id == career_id)
        .map(|s| s.resume_id.clone())
        .collect();
    if resume_ids.is_empty() {
        return;
    }
    let ver_ids: HashSet<String> = ws
        .resume_versions
        .iter()
        .filter(|v| resume_ids.contains(&v.resume_id))
        .map(|v| v.id.clone())
        .collect();
    for snap in ws.application_snapshots.values_mut() {
        if snap
            .resume_version_id
            .as_deref()
            .is_some_and(|vid| ver_ids.contains(vid))
        {
            snap.content = None;
            snap.redacted_at_ms.get_or_insert(now_ms);
            snap.redaction_reason
                .get_or_insert_with(|| "career-rights-revoked".into());
        }
    }
}

/// NestJS `expireHiringHolds(c, postId)`와 동일한 9단계 만료·정리 함수.
pub fn expire_hiring_holds(ws: &mut HiringWorkspace, post_id: &str, now_ms: u64) {
    let Some(post) = ws.collab_posts.get(post_id).cloned() else {
        return;
    };
    let post_unavail = is_post_unavailable(&post, now_ms);
    let slot_meta: BTreeMap<String, u64> = ws
        .hiring_slots
        .values()
        .filter(|s| s.post_id == post_id)
        .map(|s| (s.id.clone(), s.due_at_ms))
        .collect();
    if slot_meta.is_empty() {
        return;
    }

    if post_unavail {
        for c in ws.hiring_commitments.values_mut() {
            if slot_meta.contains_key(&c.slot_id) && c.state == "reserved" {
                c.state = "cancelled".into();
            }
        }
    }
    let mut expired_offer_ids: HashSet<String> = HashSet::new();
    for c in ws.hiring_commitments.values_mut() {
        if slot_meta.contains_key(&c.slot_id)
            && c.state == "reserved"
            && (c.hold_expires_at_ms <= now_ms || c.ends_at_ms <= now_ms)
        {
            c.state = "expired".into();
        }
        if slot_meta.contains_key(&c.slot_id) && c.state == "expired" {
            expired_offer_ids.insert(c.offer_id.clone());
        }
    }
    for o in ws.hiring_offers.values_mut() {
        let Some(&due_at) = slot_meta.get(&o.slot_id) else {
            continue;
        };
        if (o.state == "pending" && (o.expires_at_ms <= now_ms || due_at <= now_ms))
            || (o.state == "accepted" && expired_offer_ids.contains(&o.id))
        {
            o.state = "expired".into();
        }
    }
    if post_unavail {
        for o in ws.hiring_offers.values_mut() {
            if slot_meta.contains_key(&o.slot_id)
                && matches!(o.state.as_str(), "pending" | "accepted")
            {
                o.state = "cancelled".into();
            }
        }
    }
    let mut paused_or_closed_slots: HashSet<String> = HashSet::new();
    let mut active_open_slots: HashSet<String> = HashSet::new();
    for s in ws.hiring_slots.values_mut() {
        if s.post_id != post_id {
            continue;
        }
        if matches!(s.state.as_str(), "open" | "matching" | "reserved")
            && (s.due_at_ms <= now_ms || post_unavail)
        {
            s.state = "paused".into();
            s.revision = s.revision.saturating_add(1);
            s.updated_at_ms = now_ms;
        }
        if matches!(s.state.as_str(), "paused" | "cancelled" | "filled") {
            paused_or_closed_slots.insert(s.id.clone());
        }
        if matches!(s.state.as_str(), "open" | "matching") {
            active_open_slots.insert(s.id.clone());
        }
    }
    for camp in ws.hiring_campaigns.values_mut() {
        if paused_or_closed_slots.contains(&camp.slot_id) && camp.state == "active" {
            camp.state = "stopped".into();
        }
    }
    for inv in ws.hiring_invitations.values_mut() {
        let Some(&due_at) = slot_meta.get(&inv.slot_id) else {
            continue;
        };
        if matches!(inv.state.as_str(), "unread" | "read" | "interested") {
            if inv.expires_at_ms <= now_ms || due_at <= now_ms {
                inv.state = "expired".into();
            } else if !active_open_slots.contains(&inv.slot_id) {
                inv.state = "cancelled".into();
            }
        }
    }
    let held_slots: HashSet<String> = ws
        .hiring_commitments
        .values()
        .filter(|c| {
            slot_meta.contains_key(&c.slot_id) && matches!(c.state.as_str(), "reserved" | "active")
        })
        .map(|c| c.slot_id.clone())
        .collect();
    for s in ws.hiring_slots.values_mut() {
        if s.post_id == post_id && s.state == "reserved" && !held_slots.contains(&s.id) {
            s.state = "open".into();
            s.updated_at_ms = now_ms;
        }
    }
    let dead_commitments: HashSet<String> = ws
        .hiring_commitments
        .values()
        .filter(|c| {
            slot_meta.contains_key(&c.slot_id)
                && matches!(c.state.as_str(), "expired" | "cancelled")
        })
        .map(|c| c.id.clone())
        .collect();
    fail_outbox_for_commitments(ws, &dead_commitments);
}

pub fn reconcile_campaign_jobs(
    state: &CoreState,
    ws: &mut HiringWorkspace,
    post_id: &str,
    now_ms: u64,
) -> Result<(), ApiError> {
    let Some(post) = ws.collab_posts.get(post_id).cloned() else {
        return Ok(());
    };
    let recruiter_ids: Vec<String> = ws
        .hiring_campaign_jobs
        .values()
        .filter(|j| j.post_id == post_id && matches!(j.status.as_str(), "queued" | "processing"))
        .map(|j| j.recruiter_id.clone())
        .collect();
    if recruiter_ids.is_empty() {
        return Ok(());
    }
    let profiles = state.domain_profiles(recruiter_ids.iter().map(String::as_str), false)?;
    for job in ws.hiring_campaign_jobs.values_mut() {
        if job.post_id != post_id || !matches!(job.status.as_str(), "queued" | "processing") {
            continue;
        }
        let (Some(slot), Some(camp)) = (
            ws.hiring_slots.get(&job.slot_id),
            ws.hiring_campaigns.get(&job.slot_id),
        ) else {
            continue;
        };
        let recruiter_active = profiles.get(&job.recruiter_id).is_some_and(|p| p.active);
        let expired =
            slot.due_at_ms <= now_ms || post.deadline_at_ms.is_some_and(|d| d <= now_ms);
        let invalidated = slot.revision != job.terms_revision
            || post.version != job.post_version
            || !matches!(slot.state.as_str(), "open" | "matching")
            || post.status != "open"
            || post.hidden
            || post.deleted_at_ms.is_some()
            || !recruiter_active
            || camp.state == "stopped"
            || expired;
        if invalidated {
            job.status = if expired { "expired" } else { "stopped" }.into();
            job.terminal_reason = Some("authority-changed".into());
            job.claim_token = None;
            job.lease_until_ms = None;
            job.updated_at_ms = now_ms;
        }
    }
    Ok(())
}
