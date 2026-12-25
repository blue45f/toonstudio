//! 정산 시점의 주문 잔액을 동결한다. 이후의 환불은 관리자 상세에서 별도로 비교한다.
use super::*;
use crate::crypto::parse_iso8601_ms;
use crate::routes::commerce::{CommerceInner, CommerceOrderRecord, CommerceState};
use crate::routes::domain_store::DomainState;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Order {
    id: String,
    order_id: String,
    user_id: String,
    product_type: String,
    product_id: String,
    product_name: String,
    resource_id: String,
    balance_amount: u32,
    provider_status: String,
    #[serde(default)]
    provider: Option<String>,
    approved_at: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Line {
    pub id: String,
    pub order_id: String,
    order_public_id: String,
    product_id: String,
    product_name: String,
    resource_id: String,
    buyer_id: String,
    pub gross_amount_krw: u64,
    platform_fee_krw: u64,
    net_amount_krw: u64,
    approved_at: String,
}

impl Line {
    pub fn valid(&self, seller: &str) -> bool {
        !self.id.is_empty()
            && !self.order_id.is_empty()
            && self.product_id.split('/').next() == Some(seller)
            && self.gross_amount_krw <= u64::from(u32::MAX)
            && self.platform_fee_krw == self.gross_amount_krw / 5
            && self.net_amount_krw == self.gross_amount_krw - self.platform_fee_krw
    }
    pub fn live(&self) -> Value {
        let mut v = json!(self);
        if let Some(obj) = v.as_object_mut() {
            obj.remove("id");
        }
        v
    }
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct Totals {
    pub order_count: usize,
    gross_amount_krw: u64,
    platform_fee_krw: u64,
    pub net_amount_krw: u64,
}

impl Totals {
    pub fn new(items: &[Line]) -> Self {
        Self {
            order_count: items.len(),
            gross_amount_krw: items.iter().map(|l| l.gross_amount_krw).sum(),
            platform_fee_krw: items.iter().map(|l| l.platform_fee_krw).sum(),
            net_amount_krw: items.iter().map(|l| l.net_amount_krw).sum(),
        }
    }
    pub fn month(&self, period: &str) -> Value {
        let mut v = json!(self);
        v["period"] = json!(period);
        v
    }
}

fn order_from_commerce(o: CommerceOrderRecord) -> Result<Option<Order>, ApiError> {
    if o.provider == "studio_credit" {
        return Ok(None);
    }
    let Some(product_id) = o
        .product_id
        .filter(|p| p.contains('/'))
        .or_else(|| (o.resource_id.is_some() && o.title_id.contains('/')).then(|| o.title_id.clone()))
    else {
        return Ok(None);
    };
    let balance_u64 = if o.status == "CANCELED" {
        0
    } else {
        o.balance_amount.unwrap_or(o.amount)
    };
    let balance_amount = u32::try_from(balance_u64).map_err(|_| unavailable())?;
    Ok(Some(Order {
        order_id: o.id.clone(),
        id: o.id,
        user_id: o.user_id,
        product_type: "market-resource".into(),
        product_id,
        product_name: o.product_name.unwrap_or_else(|| o.title_id.clone()),
        resource_id: o.resource_id.unwrap_or(o.title_id),
        balance_amount,
        provider_status: o.status,
        provider: Some(o.provider),
        approved_at: o.approved_at,
    }))
}

fn load_wal_commerce_orders(state: &CoreState) -> Result<Vec<Order>, ApiError> {
    let raw_orders: Vec<CommerceOrderRecord> = if state.journal.has_store(state) {
        let snapshot: CommerceInner = state.journal.projection(state, CommerceState::NAME)?;
        snapshot.orders.into_values().collect()
    } else {
        let guard = state.commerce.inner.read().map_err(|_| unavailable())?;
        guard.orders.values().cloned().collect()
    };
    let mut orders = Vec::with_capacity(raw_orders.len());
    let mut commerce_ids = HashSet::with_capacity(raw_orders.len());
    let mut commerce_order_ids = HashSet::with_capacity(raw_orders.len());
    for rec in raw_orders {
        if let Some(order) = order_from_commerce(rec)? {
            commerce_ids.insert(order.id.clone());
            commerce_order_ids.insert(order.order_id.clone());
            orders.push(order);
        }
    }
    let imported: Vec<Order> = state.journal.projection(state, "commerce_order")?;
    for order in imported {
        if commerce_ids.contains(&order.id) || commerce_order_ids.contains(&order.order_id) {
            continue;
        }
        orders.push(order);
    }
    Ok(orders)
}

// 타이틀 구매와 마켓 리소스 주문은 별개이다. 내부 주문 ID와 외부 주문 번호도 구분한다.
fn source(
    state: &CoreState,
    seller: Option<&str>,
    period: Option<&str>,
) -> Result<Vec<Order>, ApiError> {
    let Some(pg) = &state.pg_read else {
        return load_wal_commerce_orders(state);
    };
    let rows = pg.query(
        r#"SELECT to_jsonb(s) FROM (
    SELECT id,"orderId","userId","productType","productId","productName","resourceId","balanceAmount","providerStatus",provider,
           to_char("approvedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "approvedAt"
      FROM commerce_order WHERE "productType"='market-resource' AND provider <> 'studio_credit'
       AND "providerStatus" IN ('DONE','PARTIAL_CANCELED')
       AND "balanceAmount">0 AND "approvedAt" IS NOT NULL
       AND ($1::text IS NULL OR split_part("productId",'/',1)=$1)
       AND ($2::text IS NULL OR to_char("approvedAt" AT TIME ZONE 'Asia/Seoul','YYYY-MM')=$2)
 ) s"#,
        &[&seller,&period],
    ).map_err(|_|unavailable())?;
    rows.into_iter()
        .map(|r| {
            serde_json::from_value(r.try_get(0).map_err(|_| unavailable())?)
                .map_err(|_| unavailable())
        })
        .collect()
}

pub(super) fn balances(
    state: &CoreState,
    items: &[Line],
) -> Result<BTreeMap<String, u32>, ApiError> {
    if let Some(pg) = &state.pg_read {
        let ids: Vec<_> = items.iter().map(|i| i.order_id.as_str()).collect();
        return pg
            .query(
                r#"SELECT id,"balanceAmount" FROM commerce_order WHERE id=ANY($1::text[])"#,
                &[&ids],
            )
            .map_err(|_| unavailable())?
            .into_iter()
            .map(|r| {
                let amount: i32 = r.try_get(1).map_err(|_| unavailable())?;
                Ok((
                    r.try_get(0).map_err(|_| unavailable())?,
                    u32::try_from(amount).map_err(|_| unavailable())?,
                ))
            })
            .collect();
    }
    let orders = source(state, None, None)?;
    let mut by_id = BTreeMap::new();
    let mut by_public_id = BTreeMap::new();
    for o in orders {
        by_public_id.entry(o.order_id).or_insert(o.balance_amount);
        by_id.entry(o.id).or_insert(o.balance_amount);
    }
    for line in items {
        if !by_id.contains_key(&line.order_id) {
            if let Some(&bal) = by_public_id.get(&line.order_public_id) {
                by_id.insert(line.order_id.clone(), bal);
            }
        }
    }
    Ok(by_id)
}
// 생성은 판매자별, 판매자 요약은 월별로 한 번만 묶는다. 수수료는 합산 전 주문별로 절사한다.
pub(super) fn groups(
    state: &CoreState,
    seller: Option<&str>,
    period: Option<&str>,
) -> Result<BTreeMap<String, Vec<Line>>, ApiError> {
    let mut groups: BTreeMap<String, Vec<Line>> = BTreeMap::new();
    let mut seen = HashSet::new();
    for o in source(state, seller, period)? {
        if o.product_type != "market-resource"
            || o.provider.as_deref() == Some("studio_credit")
            || !matches!(o.provider_status.as_str(), "DONE" | "PARTIAL_CANCELED")
            || o.balance_amount == 0
        {
            continue;
        }
        let Some(raw) = o.approved_at else { continue };
        let at = parse_iso8601_ms(&raw)
            .and_then(|t| u64::try_from(t).ok())
            .ok_or_else(unavailable)?;
        let month = kst(at);
        let owner = o.product_id.split('/').next().unwrap_or_default();
        if owner.is_empty()
            || seller.is_some_and(|s| s != owner)
            || period.is_some_and(|s| s != month)
        {
            continue;
        }
        if o.id.is_empty() || !seen.insert(o.id.clone()) {
            return Err(unavailable());
        }
        let key = if seller.is_some() {
            month
        } else {
            owner.into()
        };
        let gross = u64::from(o.balance_amount);
        let fee = gross * 20 / 100;
        groups.entry(key).or_default().push(Line {
            id: String::new(),
            order_id: o.id,
            order_public_id: o.order_id,
            product_id: o.product_id,
            product_name: o.product_name,
            resource_id: o.resource_id,
            buyer_id: o.user_id,
            gross_amount_krw: gross,
            platform_fee_krw: fee,
            net_amount_krw: gross - fee,
            approved_at: iso(at),
        });
    }
    for rows in groups.values_mut() {
        rows.sort_by(|a, b| {
            a.approved_at
                .cmp(&b.approved_at)
                .then_with(|| a.order_id.cmp(&b.order_id))
        })
    }
    Ok(groups)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, ResponseBody};
    use crate::routes::commerce::CommerceOrderRecord;
    use crate::rust_db_adapter::RustDbStorage;
    use crate::storage::CoreStorage;
    use crate::storage_types::UserRecord;
    use bytes::Bytes;
    use std::sync::Arc;

    fn seed_user(db: &RustDbStorage, id: &str, role: &str) {
        db.create_user(UserRecord {
            id: id.into(),
            email: format!("{id}@example.test"),
            name: Some(id.into()),
            image: None,
            avatar: String::new(),
            role: role.into(),
            status: "active".into(),
            password_hash: None,
            email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
            session_version: 1,
            linked_providers: Default::default(),
            created_at: "2026-01-01T00:00:00.000Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .expect("seed user");
    }

    fn make_req(method: HttpMethod, target: &str, body: Option<Value>) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![],
            body: body
                .map(|v| Bytes::from(serde_json::to_vec(&v).expect("json")))
                .unwrap_or_default(),
        }
    }

    fn ctx_for(id: &str) -> RequestContext {
        RequestContext {
            request_id: "req-settlement-wal".into(),
            auth_user: Some(VerifiedSession {
                user_id: id.into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        }
    }

    fn body_json(res: &HttpResponse) -> Value {
        let ResponseBody::Bytes(ref b) = res.body else {
            panic!("expected bytes body");
        };
        serde_json::from_slice(b).expect("json body")
    }

    #[test]
    fn wal_mode_settlement_reads_paid_orders_from_commerce_journal() {
        let db = Arc::new(RustDbStorage::open_in_memory().expect("wal db"));
        let seller_id = "11111111-1111-4111-8111-111111111111";
        let buyer_id = "22222222-2222-4222-8222-222222222222";
        let admin_id = "55555555-5555-4555-8555-555555555555";
        seed_user(&db, seller_id, "user");
        seed_user(&db, buyer_id, "user");
        seed_user(&db, admin_id, "admin");

        let state = CoreState::try_with_storage(
            ServerConfig::from_env_map(|_| None).expect("cfg"),
            db.clone(),
            db.backend_label(),
        )
        .expect("state");

        // Commit real commerce orders through the WAL journal under DomainState::NAME ("commerce").
        state
            .journal
            .run(&state, state.commerce.as_ref(), false, || {
                let mut guard = state.commerce.inner.write().expect("lock");
                guard.orders.insert(
                    "ord_wal_paid_1".into(),
                    CommerceOrderRecord {
                        id: "ord_wal_paid_1".into(),
                        user_id: buyer_id.into(),
                        title_id: "res-uuid-1".into(),
                        amount: 1_500,
                        currency: "KRW".into(),
                        provider: "toss".into(),
                        status: "DONE".into(),
                        payment_key: Some("pay_wal_1".into()),
                        idempotency_key: None,
                        created_at: "2024-01-31T14:59:00.000Z".into(),
                        updated_at: "2024-01-31T15:00:00.000Z".into(),
                        product_id: Some(format!("{seller_id}/ink-brush")),
                        resource_id: Some("res-uuid-1".into()),
                        product_name: Some("잉크 브러시".into()),
                        method: Some("card".into()),
                        approved_at: Some("2024-01-31T15:00:00.000Z".into()),
                        canceled_at: None,
                        provider_mode: Some("live".into()),
                        balance_amount: Some(1_500),
                        provider_verified: true,
                    },
                );
                // Non-market title order without slash product_id must be excluded.
                guard.orders.insert(
                    "ord_title_only".into(),
                    CommerceOrderRecord {
                        id: "ord_title_only".into(),
                        user_id: buyer_id.into(),
                        title_id: "webtoon-title-42".into(),
                        amount: 5_000,
                        currency: "KRW".into(),
                        provider: "toss".into(),
                        status: "DONE".into(),
                        payment_key: Some("pay_title_42".into()),
                        idempotency_key: None,
                        created_at: "2024-01-31T15:00:00.000Z".into(),
                        updated_at: "2024-01-31T15:00:00.000Z".into(),
                        product_id: None,
                        resource_id: None,
                        product_name: None,
                        method: Some("card".into()),
                        approved_at: Some("2024-01-31T15:00:00.000Z".into()),
                        canceled_at: None,
                        provider_mode: Some("live".into()),
                        balance_amount: Some(5_000),
                        provider_verified: true,
                    },
                );
                Ok(())
            })
            .expect("commit commerce journal");

        // Seller summary and sales for KST 2024-02 (UTC 2024-01-31T15:00:00Z = KST 2024-02-01T00:00:00).
        let summary_res = super::super::handle(
            &make_req(HttpMethod::Get, "/api/marketplace/settlements/me/summary", None),
            &ctx_for(seller_id),
            &state,
        )
        .expect("summary");
        let summary = body_json(&summary_res);
        assert_eq!(summary["awaitingSettlement"][0]["period"], json!("2024-02"));
        assert_eq!(summary["awaitingSettlement"][0]["orderCount"], json!(1));
        assert_eq!(summary["awaitingSettlement"][0]["grossAmountKrw"], json!(1500));
        assert_eq!(summary["awaitingSettlement"][0]["platformFeeKrw"], json!(300));
        assert_eq!(summary["awaitingSettlement"][0]["netAmountKrw"], json!(1200));

        // Admin generates settlement from the WAL commerce journal.
        let gen_res = super::super::handle(
            &make_req(
                HttpMethod::Post,
                "/api/admin/marketplace/settlements/generate",
                Some(json!({ "period": "2024-02" })),
            ),
            &ctx_for(admin_id),
            &state,
        )
        .expect("generate");
        assert_eq!(gen_res.status, 201);
        let gen_body = body_json(&gen_res);
        assert_eq!(gen_body["created"][0]["sellerId"], json!(seller_id));
        assert_eq!(gen_body["created"][0]["netAmountKrw"], json!(1200));
        let settlement_id = gen_body["created"][0]["id"]
            .as_str()
            .expect("settlement id")
            .to_string();

        // After canceling the order in the WAL commerce journal, admin detail detects the refund.
        state
            .journal
            .run(&state, state.commerce.as_ref(), false, || {
                let mut guard = state.commerce.inner.write().expect("lock");
                let order = guard.orders.get_mut("ord_wal_paid_1").expect("order");
                order.status = "CANCELED".into();
                order.balance_amount = Some(0);
                Ok(())
            })
            .expect("cancel commerce order");

        let detail_res = super::super::handle(
            &make_req(
                HttpMethod::Get,
                &format!("/api/admin/marketplace/settlements/{settlement_id}"),
                None,
            ),
            &ctx_for(admin_id),
            &state,
        )
        .expect("admin detail");
        let detail = body_json(&detail_res);
        assert_eq!(detail["refundDetected"], json!(true));
        assert_eq!(detail["items"][0]["currentBalanceAmountKrw"], json!(0));
    }

    #[test]
    fn wal_settlement_deduplicates_by_order_id_detects_refund_and_preserves_duplicate_id_fail_closed() {
        use crate::routes::domain_store::Snapshot;

        let db = Arc::new(RustDbStorage::open_in_memory().expect("wal db"));
        let seller_id = "11111111-1111-4111-8111-111111111111";
        let buyer_id = "22222222-2222-4222-8222-222222222222";
        let admin_id = "55555555-5555-4555-8555-555555555555";
        seed_user(&db, seller_id, "user");
        seed_user(&db, buyer_id, "user");
        seed_user(&db, admin_id, "admin");

        let state = CoreState::try_with_storage(
            ServerConfig::from_env_map(|_| None).expect("cfg"),
            db.clone(),
            db.backend_label(),
        )
        .expect("state");

        let domain_store = db.domain_store().expect("domain store");
        let imported_row = |internal_id: &str, ext_order_id: &str, amount: u32| {
            json!({
                "id": internal_id,
                "orderId": ext_order_id,
                "userId": buyer_id,
                "productType": "market-resource",
                "productId": format!("{seller_id}/ink-brush"),
                "productName": "잉크 브러시",
                "resourceId": "res-uuid-1",
                "balanceAmount": amount,
                "providerStatus": "DONE",
                "approvedAt": "2024-01-31T15:00:00.000Z",
            })
        };

        // 1) Seed same order in both "commerce" (DONE, id="ord_shared_1") and
        //    imported "commerce_order" (DONE, internal id="row-1", orderId="ord_shared_1"),
        //    plus a legacy imported-only order ("row-legacy", orderId="ord_legacy_1").
        domain_store
            .save(
                "commerce_order",
                &Snapshot {
                    revision: 1,
                    payload: json!([
                        imported_row("row-1", "ord_shared_1", 1_500),
                        imported_row("row-legacy", "ord_legacy_1", 2_000),
                    ]),
                },
            )
            .expect("seed commerce_order");

        state
            .journal
            .run(&state, state.commerce.as_ref(), false, || {
                let mut guard = state.commerce.inner.write().expect("lock");
                guard.orders.insert(
                    "ord_shared_1".into(),
                    CommerceOrderRecord {
                        id: "ord_shared_1".into(),
                        user_id: buyer_id.into(),
                        title_id: "res-uuid-1".into(),
                        amount: 1_500,
                        currency: "KRW".into(),
                        provider: "toss".into(),
                        status: "DONE".into(),
                        payment_key: Some("pay_shared_1".into()),
                        idempotency_key: None,
                        created_at: "2024-01-31T14:59:00.000Z".into(),
                        updated_at: "2024-01-31T15:00:00.000Z".into(),
                        product_id: Some(format!("{seller_id}/ink-brush")),
                        resource_id: Some("res-uuid-1".into()),
                        product_name: Some("잉크 브러시".into()),
                        method: Some("card".into()),
                        approved_at: Some("2024-01-31T15:00:00.000Z".into()),
                        canceled_at: None,
                        provider_mode: Some("live".into()),
                        balance_amount: Some(1_500),
                        provider_verified: true,
                    },
                );
                Ok(())
            })
            .expect("commit live commerce DONE");

        // Zero double-counting: 2 distinct orders (1500 + 2000 = 3500, net 2800), not 3.
        let summary_res = super::super::handle(
            &make_req(HttpMethod::Get, "/api/marketplace/settlements/me/summary", None),
            &ctx_for(seller_id),
            &state,
        )
        .expect("summary");
        let summary = body_json(&summary_res);
        assert_eq!(summary["awaitingSettlement"][0]["orderCount"], json!(2));
        assert_eq!(summary["awaitingSettlement"][0]["grossAmountKrw"], json!(3500));
        assert_eq!(summary["awaitingSettlement"][0]["netAmountKrw"], json!(2800));

        // Generate frozen settlement before cancellation.
        let gen_res = super::super::handle(
            &make_req(
                HttpMethod::Post,
                "/api/admin/marketplace/settlements/generate",
                Some(json!({ "period": "2024-02" })),
            ),
            &ctx_for(admin_id),
            &state,
        )
        .expect("generate");
        assert_eq!(gen_res.status, 201);
        let gen_body = body_json(&gen_res);
        assert_eq!(gen_body["created"][0]["orderCount"], json!(2));
        let settlement_id = gen_body["created"][0]["id"]
            .as_str()
            .expect("settlement id")
            .to_string();

        // 2) Cancel BOTH orders in live "commerce" while "commerce_order" still keeps stale DONE rows.
        state
            .journal
            .run(&state, state.commerce.as_ref(), false, || {
                let mut guard = state.commerce.inner.write().expect("lock");
                let shared = guard.orders.get_mut("ord_shared_1").expect("shared order");
                shared.status = "CANCELED".into();
                shared.balance_amount = Some(0);
                guard.orders.insert(
                    "ord_legacy_1".into(),
                    CommerceOrderRecord {
                        id: "ord_legacy_1".into(),
                        user_id: buyer_id.into(),
                        title_id: "res-uuid-1".into(),
                        amount: 2_000,
                        currency: "KRW".into(),
                        provider: "toss".into(),
                        status: "CANCELED".into(),
                        payment_key: Some("pay_legacy_1".into()),
                        idempotency_key: None,
                        created_at: "2024-01-31T14:59:00.000Z".into(),
                        updated_at: "2024-02-02T00:00:00.000Z".into(),
                        product_id: Some(format!("{seller_id}/ink-brush")),
                        resource_id: Some("res-uuid-1".into()),
                        product_name: Some("잉크 브러시".into()),
                        method: Some("card".into()),
                        approved_at: Some("2024-01-31T15:00:00.000Z".into()),
                        canceled_at: Some("2024-02-02T00:00:00.000Z".into()),
                        provider_mode: Some("live".into()),
                        balance_amount: Some(0),
                        provider_verified: true,
                    },
                );
                Ok(())
            })
            .expect("cancel orders in commerce");

        // Live sales for 2024-02 must now be empty because live CANCELED overrides stale DONE.
        let live_sales = body_json(
            &super::super::handle(
                &make_req(
                    HttpMethod::Get,
                    "/api/marketplace/settlements/me/sales?period=2024-02",
                    None,
                ),
                &ctx_for(seller_id),
                &state,
            )
            .expect("sales"),
        );
        assert_eq!(live_sales["totals"]["orderCount"], json!(0));
        assert_eq!(live_sales["totals"]["grossAmountKrw"], json!(0));

        // Admin settlement detail must detect refunds for BOTH orders (including legacy internal id "row-legacy").
        let detail = body_json(
            &super::super::handle(
                &make_req(
                    HttpMethod::Get,
                    &format!("/api/admin/marketplace/settlements/{settlement_id}"),
                    None,
                ),
                &ctx_for(admin_id),
                &state,
            )
            .expect("admin detail"),
        );
        assert_eq!(detail["refundDetected"], json!(true));
        let items = detail["items"].as_array().expect("items");
        assert_eq!(items.len(), 2);
        for item in items {
            assert_eq!(item["refundDetected"], json!(true));
            assert_eq!(item["currentBalanceAmountKrw"], json!(0));
        }

        // 3) Duplicate internal IDs inside "commerce_order" must still fail closed with 503 in groups().
        domain_store
            .save(
                "commerce_order",
                &Snapshot {
                    revision: 2,
                    payload: json!([
                        imported_row("dup-row-id", "ext-a", 1_000),
                        imported_row("dup-row-id", "ext-b", 1_000),
                    ]),
                },
            )
            .expect("seed duplicate commerce_order");
        let dup_err = match super::super::handle(
            &make_req(HttpMethod::Get, "/api/marketplace/settlements/me/summary", None),
            &ctx_for(seller_id),
            &state,
        ) {
            Ok(_) => panic!("duplicate internal id must fail closed with 503"),
            Err(err) => err,
        };
        assert_eq!(dup_err.status, 503);
    }

    #[test]
    fn settlement_excludes_studio_credit_orders_from_krw_sales() {
        let db = Arc::new(RustDbStorage::open_in_memory().expect("wal db"));
        let seller_id = "11111111-1111-4111-8111-111111111111";
        let buyer_id = "22222222-2222-4222-8222-222222222222";
        seed_user(&db, seller_id, "user");
        seed_user(&db, buyer_id, "user");
        let state = CoreState::try_with_storage(
            ServerConfig::from_env_map(|_| None).expect("cfg"),
            db.clone(),
            db.backend_label(),
        )
        .expect("state");
        state
            .journal
            .run(&state, state.commerce.as_ref(), false, || {
                let mut guard = state.commerce.inner.write().expect("lock");
                guard.orders.insert(
                    "ord_credit_excluded".into(),
                    CommerceOrderRecord {
                        id: "ord_credit_excluded".into(),
                        user_id: buyer_id.into(),
                        title_id: "res-credit-1".into(),
                        amount: 3_000,
                        currency: "KRW".into(),
                        provider: "studio_credit".into(),
                        status: "DONE".into(),
                        payment_key: None,
                        idempotency_key: None,
                        created_at: "2024-01-31T14:59:00.000Z".into(),
                        updated_at: "2024-01-31T15:00:00.000Z".into(),
                        product_id: Some(format!("{seller_id}/credit-brush")),
                        resource_id: Some("res-credit-1".into()),
                        product_name: Some("크레딧 브러시".into()),
                        method: Some("studio_credit".into()),
                        approved_at: Some("2024-01-31T15:00:00.000Z".into()),
                        canceled_at: None,
                        provider_mode: Some("live".into()),
                        balance_amount: Some(3_000),
                        provider_verified: false,
                    },
                );
                Ok(())
            })
            .expect("commit");
        let summary = body_json(
            &super::super::handle(
                &make_req(HttpMethod::Get, "/api/marketplace/settlements/me/summary", None),
                &ctx_for(seller_id),
                &state,
            )
            .expect("summary"),
        );
        assert!(summary["awaitingSettlement"].as_array().unwrap().is_empty());
    }
}
