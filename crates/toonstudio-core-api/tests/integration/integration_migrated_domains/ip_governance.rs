use super::{
    operations_and_creators::{call, with_restart},
    *,
};
const ROOT: &str = "/api/ip-governance/titles/MySeries";
const SEAL: &str = "/api/ip-governance/titles/MySeries/trust-seal";
const REVOKE: &str = "/api/ip-governance/titles/MySeries/revoke";
const REISSUE: &str = "/api/ip-governance/titles/MySeries/reissue";
const PAY: &str = "/api/ip-governance/titles/MySeries/escrow-settlement";
const ALERTS: &str = "/api/ip-governance/titles/MySeries/creator-alerts";
#[test]
fn seal_headers_revocation_replay_settlement_and_recovery() {
    with_restart(|c, db, admin, op, restart| {
        let issue = json!({"seriesTitle":"하늘 🌙","verifiedStagesCount":10,"commercialAssetsCleared":true,"voiceConsentVerified":true,"aiTrainingOptOut":false});
        let pay =
            json!({"grossRevenueKrw":1101,"unrecoupedAdvanceKrw":100,"creatorSplitPercent":50});
        let revoke = json!({"reasonCode":"font-license-expired","reasonDetail":"사용 기간 만료"});
        let mut fix = json!({"replacementAssetLabel":"대체 폰트","evidenceReferenceId":"E1"});
        let res = c.send("GET", SEAL, &[], &[]);
        assert_eq!(res.status, 200);
        assert_eq!(
            res.header("cache-control"),
            Some("public, max-age=60, s-maxage=300, stale-while-revalidate=600")
        );
        if restart {
            assert_eq!(res.json()["effectiveStatus"], "revoked");
            assert_eq!(res.header("tdm-reservation"), Some("0"));
            assert_eq!(
                call(c, admin, "POST", PAY, pay.clone(), 201)["action"],
                "hold"
            );
            assert_eq!(
                call(c, admin, "POST", SEAL, issue, 201)["effectiveStatus"],
                "revoked"
            );
            call(c, op, "POST", REISSUE, fix.clone(), 403);
            fix["voiceConsentVerified"] = json!(true);
            call(c, admin, "POST", REISSUE, fix.clone(), 400);
            fix.as_object_mut()
                .expect("요청")
                .remove("voiceConsentVerified");
            let held = call(c, admin, "POST", REISSUE, fix.clone(), 201);
            assert_eq!(held["effectiveLevel"], "unverified");
            assert_eq!(held["seal"]["commercialAssetsCleared"], false);
            assert_eq!(held["supersededSealDigestHash"], "fnv1a-99742058");
            assert_eq!(
                call(c, admin, "POST", PAY, pay.clone(), 201)["action"],
                "hold"
            );
            call(c, op, "POST", REVOKE, revoke, 201);
            fix["commercialAssetsCleared"] = json!(true);
            assert_eq!(
                call(c, admin, "POST", REISSUE, fix, 201)["effectiveLevel"],
                "verified-10-stage"
            );
            assert_eq!(call(c, "", "GET", ALERTS, Value::Null, 403)["statusCode"], 403);
            let alerts = call(c, op, "GET", ALERTS, Value::Null, 200);
            assert_eq!(alerts[0]["kind"], "reissuance-restored");
            assert_eq!(alerts[2]["kind"], "revocation-hold");
            assert_eq!(alerts[3]["reasonCode"], "font-license-expired");
            assert_eq!(call(c, admin, "POST", PAY, pay, 201)["action"], "release");
            return;
        }
        assert_eq!(res.json()["effectiveStatus"], "not-issued");
        assert!(
            res.header("tdm-reservation").is_none()
                && res.header("x-toonstudio-seal-digest").is_none()
        );
        assert_eq!(
            c.send(
                "POST",
                SEAL,
                &[
                    ("x-user-id", "admin"),
                    ("x-toonstudio-governance-role", "admin")
                ],
                b"{}"
            )
            .status,
            403
        );
        call(c, op, "POST", SEAL, issue.clone(), 403);
        call(c, op, "POST", PAY, pay.clone(), 403);
        assert_eq!(
            call(c, admin, "POST", PAY, pay.clone(), 201)["action"],
            "hold"
        );
        call(c, op, "POST", REVOKE, revoke.clone(), 404);
        for body in [
            json!({"verifiedStagesCount":11}),
            json!({"aiTrainingOptOut":"false"}),
            json!({"totalStagesCount":0}),
        ] {
            call(c, admin, "POST", SEAL, body, 400);
        }
        let empty = call(c, admin, "POST", SEAL, json!({}), 201);
        assert!(empty["tdmReservation"].is_null());
        assert_eq!(empty["effectiveLevel"], "unverified");
        call(c, admin, "POST", SEAL, issue, 201);
        let live = c.send("GET", SEAL, &[], &[]);
        assert_eq!(live.header("tdm-reservation"), Some("0"));
        assert_eq!(
            live.header("x-toonstudio-seal-digest"),
            Some("fnv1a-99742058")
        );
        assert_eq!(
            call(
                c,
                "",
                "GET",
                &format!("{}/trust-seal", ROOT.to_lowercase()),
                Value::Null,
                200
            )["effectiveStatus"],
            "not-issued"
        );
        let result = call(c, admin, "POST", PAY, pay, 201);
        assert_eq!(result["creatorPayoutKrw"], 501);
        assert_eq!(result["studioShareKrw"], 500);
        assert_eq!(result["settlementFinalityHash"], "fnv1a-9dbd8a94");
        call(c, admin, "POST", PAY, json!({"grossRevenueKrw":-1}), 400);
        db.set_fail_next_writes(1);
        call(c, op, "POST", REVOKE, revoke.clone(), 503);
        assert_eq!(call(c, "", "GET", ALERTS, Value::Null, 403)["statusCode"], 403);
        assert_eq!(call(c, op, "GET", ALERTS, Value::Null, 200), json!([]));
        assert_eq!(
            call(c, op, "POST", REVOKE, revoke, 201)["effectiveStatus"],
            "revoked"
        );
    });
}
