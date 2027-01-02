#![forbid(unsafe_code)]
//! 스튜디오 생태계 구인 광장(파티·메시지·프레즌스·이모트·캐시 헤더) 및 카페 단위 테스트.

use serde_json::{json, Value};

use super::super::handle;
use super::{body_json, header_val, make_ctx, make_harness, make_req};
use crate::http_types::HttpMethod;

#[test]
fn plaza_parties_messages_presence_lru_emotes_and_cafes() {
    let (state, ledger, runtime) = make_harness();

    // 파티 생성 및 슬롯 배정 (생성자만 허용, 정원 마감 400).
    let created = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/parties",
            vec![],
            Some(json!({
                "title": "로판 원꾸 긴급 파티",
                "studioName": "스튜디오 루미에르",
                "genre": "romance-fantasy",
                "roleCode": "001.019",
                "budgetPerCutKrw": 20000,
                "urgent": true,
                "collaborationPostId": "collab-99"
            })),
        ),
        &make_ctx(Some("creator-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(created.status, 201);
    let party_json = body_json(&created);
    let party_id = party_json["partyId"].as_str().expect("partyId").to_string();
    let slot_id = party_json["slots"][0]["slotId"]
        .as_str()
        .expect("slotId")
        .to_string();

    let slot_path = format!("/api/studio-ecosystem/plaza/parties/{party_id}/slots/{slot_id}/assign");
    let forbid_slot = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            &slot_path,
            vec![],
            Some(json!({ "avatarId": "av-1" })),
        ),
        &make_ctx(Some("other-user")),
    )
    .map(|_| ())
    .expect_err("non-creator forbidden");
    assert_eq!(forbid_slot.status, 403);

    let ok_slot = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            &slot_path,
            vec![],
            Some(json!({ "avatarId": "av-1" })),
        ),
        &make_ctx(Some("creator-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(ok_slot.status, 201);
    assert_eq!(body_json(&ok_slot)["brokerageFeeRate"], json!(0));

    let full_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            &slot_path,
            vec![],
            Some(json!({ "avatarId": "av-2" })),
        ),
        &make_ctx(Some("creator-1")),
    )
    .map(|_| ())
    .expect_err("slot full");
    assert_eq!(full_err.status, 400);

    // 메시지: actor 강제 + partyId 필터 + 공개 조회.
    let msg_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/messages",
            vec![],
            Some(json!({ "partyId": party_id, "senderId": "spoof", "text": "오늘 10컷 가능해요" })),
        ),
        &make_ctx(Some("author-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&msg_res)["senderId"], json!("author-1"));

    let list_msg = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Get,
            &format!("/api/studio-ecosystem/plaza/messages?partyId={party_id}"),
            vec![],
            None,
        ),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(
        body_json(&list_msg)["items"].as_array().map(Vec::len),
        Some(1)
    );

    // 프레즌스 LRU 200 상한.
    for i in 0..205 {
        let _ = handle(
            &state,
            &ledger,
            &runtime,
            &make_req(
                HttpMethod::Post,
                "/api/studio-ecosystem/plaza/presence",
                vec![],
                Some(json!({ "nickname": format!("유저{i}"), "floorX": 100, "facing": "right" })),
            ),
            &make_ctx(Some(&format!("u-{i}"))),
        )
        .expect("presence ok");
    }
    let pres_list = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/plaza/presence", vec![], None),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    let pres_items = body_json(&pres_list)["items"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert_eq!(pres_items.len(), 200);
    assert!(!pres_items.iter().any(|p| p["userId"] == json!("u-0")));
    assert!(pres_items.iter().any(|p| p["userId"] == json!("u-204")));

    // 이모트.
    let emote_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/emotes",
            vec![],
            Some(json!({ "emoteId": "coffee-cheers", "shoutoutText": "배경 3D 가능!" })),
        ),
        &make_ctx(Some("u-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(emote_res.status, 201);
    let emotes_list = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/plaza/emotes", vec![], None),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(
        body_json(&emotes_list)["items"].as_array().map(Vec::len),
        Some(1)
    );

    // 카페 글: 9장 첨부 400, 20M 누적 dataUrl 트림 검증.
    let too_many_atts: Vec<Value> = (0..9)
        .map(|_| {
            json!({
                "fileName": "a.png",
                "mimeType": "image/png",
                "sizeBytes": 16,
                "dataUrl": "data:image/png;base64,AA=="
            })
        })
        .collect();
    let att_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/cafes/cafe-1/posts",
            vec![],
            Some(json!({ "scope": "studio", "title": "제목", "body": "본문", "attachments": too_many_atts })),
        ),
        &make_ctx(Some("u-1")),
    )
    .map(|_| ())
    .expect_err("9 attachments blocked");
    assert_eq!(att_err.status, 400);

    let big_data = format!("data:image/png;base64,{}", "A".repeat(11_000_000));
    for idx in 0..2 {
        let r = handle(
            &state,
            &ledger,
            &runtime,
            &make_req(
                HttpMethod::Post,
                "/api/studio-ecosystem/cafes/cafe-1/posts",
                vec![],
                Some(json!({
                    "scope": "studio",
                    "title": format!("대용량 글 {idx}"),
                    "body": "참고",
                    "attachments": [{
                        "fileName": "big.png",
                        "mimeType": "image/png",
                        "sizeBytes": 8_000_000,
                        "dataUrl": big_data
                    }]
                })),
            ),
            &make_ctx(Some("u-1")),
        )
        .expect("post ok")
        .expect("res");
        assert_eq!(r.status, 201);
    }
    let cafe_list = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Get,
            "/api/studio-ecosystem/cafes/posts?scope=studio",
            vec![],
            None,
        ),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    let cafe_items = body_json(&cafe_list)["items"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert_eq!(cafe_items.len(), 2);
    assert!(!cafe_items[0]["attachments"][0]["dataUrl"]
        .as_str()
        .unwrap_or("")
        .is_empty());
    assert_eq!(cafe_items[1]["attachments"][0]["dataUrl"], json!(""));
    runtime.shutdown();
}

#[test]
fn plaza_parties_and_trust_badges_public_read_cache_headers() {
    let (state, ledger, runtime) = make_harness();
    let expected_pub =
        "public, max-age=15, s-maxage=60, stale-while-revalidate=300, stale-if-error=3600";

    for path in [
        "/api/studio-ecosystem/plaza/parties",
        "/api/studio-ecosystem/plaza/trust-badges",
    ] {
        for method in [HttpMethod::Get, HttpMethod::Head] {
            let res = handle(
                &state,
                &ledger,
                &runtime,
                &make_req(method, path, vec![], None),
                &make_ctx(None),
            )
            .expect("anon ok")
            .expect("handled");
            assert_eq!(res.status, 200);
            assert_eq!(header_val(&res, "cache-control"), Some(expected_pub));
            assert_eq!(header_val(&res, "vary"), Some("Authorization, Cookie, X-User-Id"));
        }

        for (hdr_k, hdr_v) in [
            ("authorization", "Bearer tok"),
            ("cookie", "sid=1"),
            ("x-user-id", "u-1"),
        ] {
            let res = handle(
                &state,
                &ledger,
                &runtime,
                &make_req(HttpMethod::Get, path, vec![(hdr_k, hdr_v)], None),
                &make_ctx(None),
            )
            .expect("hdr bypass ok")
            .expect("handled");
            assert_eq!(
                header_val(&res, "cache-control"),
                Some("private, no-store, max-age=0")
            );
            assert_eq!(header_val(&res, "vary"), Some("Authorization, Cookie, X-User-Id"));
        }
    }
    runtime.shutdown();
}
