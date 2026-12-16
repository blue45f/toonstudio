//! 정산 시점의 주문 잔액을 동결한다. 이후의 환불은 관리자 상세에서 별도로 비교한다.
use super::*;
use crate::crypto::parse_iso8601_ms;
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
// 타이틀 구매와 마켓 리소스 주문은 별개이다. 내부 주문 ID와 외부 주문 번호도 구분한다.
fn source(
    state: &CoreState,
    seller: Option<&str>,
    period: Option<&str>,
) -> Result<Vec<Order>, ApiError> {
    let Some(pg) = &state.pg_read else {
        return state.journal.projection(state, "commerce_order");
    };
    let rows = pg.query(
        r#"SELECT to_jsonb(s) FROM (
    SELECT id,"orderId","userId","productType","productId","productName","resourceId","balanceAmount","providerStatus",
           to_char("approvedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "approvedAt"
      FROM commerce_order WHERE "productType"='market-resource' AND "providerStatus" IN ('DONE','PARTIAL_CANCELED')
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
    Ok(source(state, None, None)?
        .into_iter()
        .map(|o| (o.id, o.balance_amount))
        .collect())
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
        rows.sort_by(|a, b| a.approved_at.cmp(&b.approved_at))
    }
    Ok(groups)
}
