#![forbid(unsafe_code)]
//! 커뮤니티 보안·권한 경계 단위 테스트(비공개 카페 삭제 비오라클, 운영진 삭제 포인트 회수 귀속).

use std::net::IpAddr;
use std::sync::Mutex;

use serde_json::json;

use super::handle;
use super::tests::{ctx_for, make_state, req_json, resp_json};
use super::types::{CommunityAttachmentRuntime, CommunityLedger};
use crate::http_types::HttpMethod;

#[test]
fn private_cafe_delete_is_non_oracle_and_moderator_delete_reverses_author_points() {
    let state = make_state();
    let ledger = Mutex::new(CommunityLedger::default());
    let runtime = CommunityAttachmentRuntime::default();
    let peer: Option<IpAddr> = Some("198.51.100.77".parse().expect("ip"));

    let _ = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes",
            &[],
            Some(json!({
                "name": "비밀 작업반",
                "slug": "secret-room",
                "description": "비공개 스터디",
                "visibility": "private",
                "joinPolicy": "invite"
            })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("create private cafe");
    let inv = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes/secret-room/invites",
            &[],
            Some(json!({ "maxUses": 3, "expiresInDays": 7 })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("invite")
    .expect("matched");
    let code = resp_json(&inv)["code"].as_str().expect("code").to_string();
    for uid in ["u-mod", "u-member"] {
        let _ = handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                "/api/community/cafes/secret-room/membership",
                &[],
                Some(json!({ "inviteCode": code })),
            ),
            &ctx_for(Some(uid)),
            peer,
        )
        .expect("join");
    }
    let _ = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Patch,
            "/api/community/cafes/secret-room/members/u-mod",
            &[],
            Some(json!({ "role": "moderator" })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("promote mod");

    let post = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/posts",
            &[],
            Some(json!({
                "scope": "cafe",
                "targetId": "secret-room",
                "targetLabel": "비밀 작업반",
                "title": "비공개 안건",
                "text": "비공개 카페 내부 토론 글입니다."
            })),
        ),
        &ctx_for(Some("u-member")),
        peer,
    )
    .expect("create post")
    .expect("matched");
    let post_id = resp_json(&post)["id"].as_str().expect("post_id").to_string();

    let r_member = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            &format!("/api/community/posts/{post_id}/replies"),
            &[],
            Some(json!({ "text": "회원 댓글" })),
        ),
        &ctx_for(Some("u-member")),
        peer,
    )
    .expect("member reply")
    .expect("matched");
    let member_reply_id = resp_json(&r_member)["id"].as_str().expect("rid").to_string();

    let r_owner = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            &format!("/api/community/posts/{post_id}/replies"),
            &[],
            Some(json!({ "text": "방장 댓글" })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("owner reply")
    .expect("matched");
    let owner_reply_id = resp_json(&r_owner)["id"].as_str().expect("rid").to_string();

    // 비공개 카페 비회원(u-outsider)의 DELETE는 403 오라클 대신 존재하지 않는 ID와 동일한 200 응답.
    let outsider_del_post = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(HttpMethod::Delete, &format!("/api/community/posts/{post_id}"), &[], None),
        &ctx_for(Some("u-outsider")),
        peer,
    )
    .expect("non-oracle post delete")
    .expect("matched");
    assert_eq!(outsider_del_post.status, 200);
    assert_eq!(resp_json(&outsider_del_post), json!({ "deleted": false }));

    let outsider_del_reply = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Delete,
            &format!("/api/community/posts/{post_id}/replies/{member_reply_id}"),
            &[],
            None,
        ),
        &ctx_for(Some("u-outsider")),
        peer,
    )
    .expect("non-oracle reply delete")
    .expect("matched");
    assert_eq!(outsider_del_reply.status, 200);
    assert_eq!(
        resp_json(&outsider_del_reply),
        json!({ "deleted": false, "soft": false })
    );

    // 비공개 카페 일반 회원은 타인 댓글 삭제 시 여전히 403.
    let member_forbid = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Delete,
            &format!("/api/community/posts/{post_id}/replies/{owner_reply_id}"),
            &[],
            None,
        ),
        &ctx_for(Some("u-member")),
        peer,
    )
    .map(|_| ())
    .expect_err("regular member cannot delete owner reply");
    assert_eq!(member_forbid.status, 403);

    // 운영자(u-mod)가 u-member 댓글 삭제 -> u-member 포인트 회수 (u-mod 아님).
    let mod_del_reply = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Delete,
            &format!("/api/community/posts/{post_id}/replies/{member_reply_id}"),
            &[],
            None,
        ),
        &ctx_for(Some("u-mod")),
        peer,
    )
    .expect("mod delete reply")
    .expect("matched");
    assert_eq!(resp_json(&mod_del_reply)["deleted"], true);

    // 운영자(u-mod)가 u-member 게시글 삭제 -> 게시글(u-member) 및 연쇄 댓글(u-owner) 작성자 포인트 회수.
    let mod_del_post = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(HttpMethod::Delete, &format!("/api/community/posts/{post_id}"), &[], None),
        &ctx_for(Some("u-mod")),
        peer,
    )
    .expect("mod delete post")
    .expect("matched");
    assert_eq!(resp_json(&mod_del_post), json!({ "deleted": true }));

    let guard = ledger.lock().expect("lock");
    let reverses: Vec<(&str, &str, &str)> = guard
        .reward_events
        .iter()
        .filter(|e| e.direction == "reverse")
        .map(|e| (e.activity.as_str(), e.user_id.as_str(), e.source_ref.as_str()))
        .collect();
    assert!(reverses.contains(&("community.comment.created", "u-member", member_reply_id.as_str())));
    assert!(reverses.contains(&("community.post.created", "u-member", post_id.as_str())));
    assert!(reverses.contains(&("community.comment.created", "u-owner", owner_reply_id.as_str())));
    assert!(!reverses.iter().any(|(_, uid, _)| *uid == "u-mod"));
}
