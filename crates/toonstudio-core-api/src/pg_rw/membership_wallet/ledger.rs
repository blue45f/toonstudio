#![forbid(unsafe_code)]
//! `membership_wallet` PostgreSQL 17 핵심 회계 엔진 (계정·롯 FIFO·예약/정산·만료·환불·개요).
//! `wallet_ledger_entry`는 append-only(`SELECT`/`INSERT`), `reward_point` 회수 정산은 `0077` 트리거에 위임한다.

use std::collections::BTreeMap;

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tokio_postgres::{types::ToSql, Row};

use super::sql;
use super::{
    decode_err, kst_day_bounds, kst_month_bounds, lock_wallet_reservation_pair_tx, map_pg_error,
    source_priority, GrantOutcome, WalletBalance, WalletOverview, WalletReservationRecord,
    ACTIVITY_CREDIT_EXPIRY_DAYS, DAY_MS, INVALID_INPUT_MSG, POINT_EXPIRY_DAYS, RESERVATION_TTL_MS,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwError, PgRwPool};

const MB: u64 = 1_000_000;
const GB: u64 = 1_000 * MB;
const PUBLIC_ASSET: &str = "reward_point";
const CREDIT_ASSET: &str = "studio_credit";
const EXPIRE_REASON: &str = "만료된 내부 지갑 항목 정리";
const MAX_SAFE_INT: f64 = 9_007_199_254_740_991.0;
pub(crate) const MAX_GRANT_SOURCE_KEY_CHARS: usize = 194; // "grant:"(6) + 194 = 200자 상한

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AccountRow {
    pub id: String, pub user_id: String, pub asset: String,
    pub available_amount: i64, pub reserved_amount: i64, pub lifetime_granted: i64, pub lifetime_spent: i64,
}
pub(crate) struct GrantLotInput<'a> {
    pub user_id: &'a str, pub asset: &'a str, pub amount: u64, pub source: &'a str,
    pub source_key: &'a str, pub source_ref: Option<&'a str>, pub expires_at: Option<&'a str>,
    pub reason: &'a str, pub metadata: &'a Value, pub entry_type: Option<&'static str>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DebitOutcome {
    pub adjusted: bool, pub idempotent: bool, pub account_id: String, pub amount: i64,
}
struct SettlementPlan {
    alloc_ids: Vec<String>, lot_ids: Vec<String>,
    allocated_amounts: Vec<i64>, released_amounts: Vec<i64>, captured_amounts: Vec<i64>,
}
type PlanTuple = (&'static str, &'static str, &'static str, [u64; 15], [bool; 6]);
const PLAN_SPECS: [PlanTuple; 4] = [
    ("free", "Free", "기본 창작·커뮤니티 기능과 개인 작업을 위한 시작 등급", [10*GB, 250*MB, 2*GB, 3, 10_000, 1, 30, 30, 3, 20, 4, 10, 100, 500, 150], [false; 6]),
    ("creator", "Creator", "꾸준히 작품을 제작·공개하는 개인 창작자를 위한 운영 등급", [100*GB, GB, 10*GB, 5, 50_000, 2, 90, 30, 8, 100, 6, 25, 2_000, 2_000, 500], [true, false, true, true, true, true]),
    ("pro", "Pro", "고용량 제작·배포와 고급 협업을 위한 전문 창작자 등급", [500*GB, 2*GB, 30*GB, 10, 200_000, 4, 365, 30, 20, 500, 10, 50, 10_000, 5_000, 1_500], [true; 6]),
    ("team", "Team", "스튜디오·팀 단위 장기 제작과 다인 협업을 위한 최상위 운영 등급", [1_000*GB, 5*GB, 100*GB, 20, 1_000_000, 8, 730, 60, 100, 2_000, 12, 100, 50_000, 20_000, 5_000], [true; 6]),
];
const NUM_KEYS: [&str; 15] = [
    "storage.bytes", "upload.file.maxBytes", "upload.daily.maxBytes", "upload.concurrent", "canvas.maxHeightPx",
    "render.concurrent", "retention.versionsDays", "retention.trashDays", "collaboration.members", "collaboration.viewers",
    "collaboration.videoPeers", "collaboration.canvasPeers", "ai.monthlyTokens", "credit.monthlyIncluded", "credit.dailyLimit",
];
const FLAG_KEYS: [&str; 6] = [
    "market.sell", "market.bulkUpload", "export.highResolution", "feature.webgpuExport", "feature.cmykSoftProof", "feature.customPlugins",
];

fn bounded(raw: &str, max: usize) -> String { raw.trim().chars().take(max).collect() }
fn cs(r: &Row, i: usize) -> Result<String, PgRwError> { r.try_get(i).map_err(decode_err) }
fn cos(r: &Row, i: usize) -> Result<Option<String>, PgRwError> { r.try_get(i).map_err(decode_err) }
fn ci(r: &Row, i: usize) -> Result<i64, PgRwError> { r.try_get(i).map_err(decode_err) }
fn cu(r: &Row, i: usize) -> Result<u64, PgRwError> { Ok(ci(r, i)?.max(0) as u64) }
fn conflict(code: Option<&str>, msg: &str, details: Option<Value>) -> PgRwError {
    PgRwError::Conflict { code: code.map(str::to_string), message: msg.into(), details }
}
async fn exec(tx: &Transaction<'_>, q: &str, p: &[&(dyn ToSql + Sync)]) -> Result<u64, PgRwError> { tx.execute(q, p).await.map_err(map_pg_error) }
async fn qry(tx: &Transaction<'_>, q: &str, p: &[&(dyn ToSql + Sync)]) -> Result<Vec<Row>, PgRwError> { tx.query(q, p).await.map_err(map_pg_error) }
async fn qopt(tx: &Transaction<'_>, q: &str, p: &[&(dyn ToSql + Sync)]) -> Result<Option<Row>, PgRwError> { tx.query_opt(q, p).await.map_err(map_pg_error) }
async fn qone(tx: &Transaction<'_>, q: &str, p: &[&(dyn ToSql + Sync)]) -> Result<Row, PgRwError> { tx.query_one(q, p).await.map_err(map_pg_error) }
fn require_user(user_id: &str) -> Result<String, PgRwError> {
    let t = user_id.trim();
    if t.is_empty() || user_id.contains('\0') { Err(PgRwError::Forbidden("로그인이 필요해요.".into())) } else { Ok(t.into()) }
}
fn pos_i64(amount: u64, label: &str) -> Result<i64, PgRwError> {
    i64::try_from(amount).ok().filter(|&v| v > 0).ok_or_else(|| PgRwError::BadRequest(format!("{label} 값이 올바르지 않아요.")))
}
fn plan_rank(id: &str) -> u8 { match id { "creator" => 1, "pro" => 2, "team" => 3, _ => 0 } }
fn highest_plan_id<'a>(plans: impl IntoIterator<Item = &'a str>) -> &'static str {
    plans.into_iter().fold("free", |best, p| match (plan_rank(p) > plan_rank(best), p) {
        (true, "creator") => "creator", (true, "pro") => "pro", (true, "team") => "team", _ => best,
    })
}
pub(crate) fn is_free_entry_generation_feature(feature: &str) -> bool {
    !matches!(feature, "ai.text.generate" | "ai.translation" | "market.purchase")
}
fn automatic_creator_level(verified: bool, works: u64, pts: u64) -> &'static str {
    if !verified { "new" }
    else if works >= 20 && pts >= 5_000 { "professional" }
    else if works >= 5 && pts >= 1_500 { "trusted" }
    else if works >= 1 && pts >= 300 { "active" }
    else { "verified" }
}
fn days_in_month(y: i64, m: u32) -> u32 {
    match m { 1 | 3 | 5 | 7 | 8 | 10 | 12 => 31, 2 if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 => 29, 2 => 28, _ => 30 }
}
pub(crate) fn add_utc_months_ms(ms: u64, months: u32) -> u64 {
    let iso = format_iso8601_utc(ms);
    let (y, m, d): (i64, u32, u32) = (iso[0..4].parse().unwrap_or(2026), iso[5..7].parse().unwrap_or(1), iso[8..10].parse().unwrap_or(1));
    let total = y * 12 + i64::from(m - 1) + i64::from(months);
    let (ny, nm) = (total.div_euclid(12), (total.rem_euclid(12) + 1) as u32);
    parse_iso8601_ms(&format!("{ny:04}-{nm:02}-{:02}{}", d.min(days_in_month(ny, nm)), &iso[10..]))
        .and_then(|v| u64::try_from(v).ok()).unwrap_or_else(|| ms.saturating_add(u64::from(months) * 30 * DAY_MS))
}
fn beta_founder_window_eligible(created_ms: u64, start_ms: Option<u64>, end_ms: Option<u64>) -> bool {
    !start_ms.is_some_and(|s| created_ms < s) && !end_ms.is_some_and(|e| created_ms >= e)
}
fn env_iso_ms(key: &str) -> Option<u64> {
    std::env::var(key).ok().and_then(|v| parse_iso8601_ms(v.trim())).and_then(|v| u64::try_from(v).ok())
}
fn plan_fifo_takes(lots: &[(String, u64)], amount: u64) -> Option<(Vec<String>, Vec<i64>)> {
    let (mut rem, mut ids, mut takes) = (amount, Vec::new(), Vec::new());
    for (id, avail) in lots {
        if rem == 0 { break; }
        let take = rem.min(*avail);
        if take == 0 { continue; }
        ids.push(id.clone()); takes.push(i64::try_from(take).ok()?); rem -= take;
    }
    (rem == 0).then_some((ids, takes))
}
fn plan_settlement_splits(allocations: &[(String, String, u64)], capture: u64) -> Option<SettlementPlan> {
    let (mut rem, n) = (capture, allocations.len());
    let mut p = SettlementPlan {
        alloc_ids: Vec::with_capacity(n), lot_ids: Vec::with_capacity(n),
        allocated_amounts: Vec::with_capacity(n), released_amounts: Vec::with_capacity(n), captured_amounts: Vec::with_capacity(n),
    };
    for (aid, lid, alloc) in allocations {
        let cap = (*alloc).min(rem);
        p.alloc_ids.push(aid.clone()); p.lot_ids.push(lid.clone());
        p.allocated_amounts.push(i64::try_from(*alloc).ok()?);
        p.released_amounts.push(i64::try_from(alloc.checked_sub(cap)?).ok()?);
        p.captured_amounts.push(i64::try_from(cap).ok()?); rem -= cap;
    }
    (rem == 0).then_some(p)
}
fn compute_refund_expiry_iso(lot_expiries: &[Option<String>], now_ms: u64) -> Option<String> {
    if lot_expiries.is_empty() || lot_expiries.iter().any(Option::is_none) { return None; }
    let latest = lot_expiries.iter().filter_map(|v| v.as_deref().and_then(parse_iso8601_ms)).filter_map(|v| u64::try_from(v).ok()).max()?;
    Some(format_iso8601_utc(if latest > now_ms { latest } else { now_ms.saturating_add(ACTIVITY_CREDIT_EXPIRY_DAYS * DAY_MS) }))
}
fn effective_plan_policy_json(plan_id: &str, overrides: &BTreeMap<String, Value>) -> Value {
    let (id, label, desc, nums, flags) = PLAN_SPECS.iter().copied().find(|p| p.0 == plan_id).unwrap_or(PLAN_SPECS[0]);
    let mut ent = Map::new();
    for (k, v) in NUM_KEYS.iter().zip(nums) { ent.insert((*k).into(), json!(v)); }
    ent.insert("storage.warningRatio".into(), json!(0.8));
    for (k, v) in FLAG_KEYS.iter().zip(flags) { ent.insert((*k).into(), json!(v)); }
    if let Some(raw) = overrides.get(&format!("plan:{id}")).and_then(|v| v.get("entitlements")).and_then(Value::as_object) {
        for (k, v) in raw {
            let Some(exp) = ent.get(k) else { continue };
            if exp.is_boolean() {
                if let Some(b) = v.as_bool() { ent.insert(k.clone(), json!(b)); }
            } else if let Some(n) = v.as_f64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())).filter(|n| n.is_finite() && *n >= 0.0) {
                let is_credit = k == "credit.monthlyIncluded" || k == "credit.dailyLimit";
                if k == "credit.dailyLimit" && n < 1.0 { continue; }
                let is_whole_credit = is_credit && n.fract() == 0.0 && n <= 10_000_000.0;
                let is_whole_other = !is_credit && n.fract() == 0.0 && n <= MAX_SAFE_INT && k != "storage.warningRatio";
                if is_whole_credit || is_whole_other { ent.insert(k.clone(), json!(n as u64)); }
                else if !is_credit { ent.insert(k.clone(), json!(n)); }
            }
        }
    }
    json!({ "id": id, "label": label, "description": desc, "entitlements": Value::Object(ent) })
}
fn economy_policy_json() -> Value {
    json!({
        "mode": "dual-wallet-beta", "paymentsEnabled": false, "studioCreditsEnabled": true,
        "membershipCreditsEnabled": true, "creditPurchasesEnabled": false, "publicAsset": PUBLIC_ASSET,
        "pointExpiryDays": POINT_EXPIRY_DAYS, "purchasedCreditExpiryDays": Value::Null, "fairUseLimitsApplyDuringBeta": true,
    })
}
fn read_lot_rows(rows: &[Row]) -> Result<Vec<(String, u64)>, PgRwError> {
    rows.iter().map(|r| Ok((cs(r, 0)?, cu(r, 1)?))).collect()
}
fn res_from_row(r: &Row) -> Result<WalletReservationRecord, PgRwError> {
    Ok(WalletReservationRecord {
        id: cs(r, 0)?, account_id: cs(r, 1)?, user_id: cs(r, 2)?, feature_key: cos(r, 3)?,
        requested_amount: cu(r, 4)?, captured_amount: cu(r, 5)?, idempotency_key: cs(r, 6)?,
        status: cs(r, 7)?, expires_at: cs(r, 8)?,
    })
}
#[allow(clippy::too_many_arguments)]
async fn insert_ledger_tx(
    tx: &Transaction<'_>, account_id: &str, user_id: &str, lot_id: Option<&str>, reservation_id: Option<&str>,
    entry_type: &str, amount: i64, delta_avail: i64, delta_res: i64, reason: &str,
    reference_key: Option<&str>, idempotency_key: &str, metadata: &Value,
) -> Result<(), PgRwError> {
    let (id, reason_b) = (random_uuid_v4(), bounded(reason, 240));
    exec(tx, sql::INSERT_WALLET_LEDGER_ENTRY_SQL, &[
        &id, &account_id, &user_id, &lot_id, &reservation_id, &entry_type, &amount,
        &delta_avail, &delta_res, &reason_b, &reference_key, &idempotency_key, metadata,
    ]).await?;
    Ok(())
}

pub(crate) fn validate_grant_source_key(raw: &str) -> Result<String, PgRwError> {
    let t = raw.trim();
    if t.is_empty() || t.contains('\0') || t.chars().count() > MAX_GRANT_SOURCE_KEY_CHARS {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    Ok(t.into())
}
fn sort_lot_pairs<T>(ids: Vec<String>, vals: Vec<T>) -> (Vec<String>, Vec<T>) {
    let mut pairs: Vec<(String, T)> = ids.into_iter().zip(vals).collect();
    pairs.sort_by(|a, b| a.0.cmp(&b.0));
    pairs.into_iter().unzip()
}
fn sort_settle_lot_ops(plan: &SettlementPlan) -> (Vec<String>, Vec<i64>, Vec<i64>) {
    let mut ops: Vec<(String, i64, i64)> = plan.lot_ids.iter().cloned()
        .zip(plan.allocated_amounts.iter().copied()).zip(plan.released_amounts.iter().copied())
        .map(|((id, a), r)| (id, a, r)).collect();
    ops.sort_by(|x, y| x.0.cmp(&y.0));
    let (mut ids, mut allocs, mut rels) = (Vec::with_capacity(ops.len()), Vec::with_capacity(ops.len()), Vec::with_capacity(ops.len()));
    for (id, a, r) in ops { ids.push(id); allocs.push(a); rels.push(r); }
    (ids, allocs, rels)
}
async fn lock_wallet_scope_tx(tx: &Transaction<'_>, user_id: &str, asset: &str) -> Result<(), PgRwError> {
    if asset.is_empty() {
        lock_wallet_reservation_pair_tx(tx, (user_id, PUBLIC_ASSET), (user_id, CREDIT_ASSET)).await?;
    } else {
        exec(tx, sql::ADVISORY_LOCK_WALLET_RESERVATION_SQL, &[&user_id, &asset]).await?;
    }
    let (both, one) = ([PUBLIC_ASSET, CREDIT_ASSET], [asset]);
    for &a in if asset.is_empty() { &both[..] } else { &one[..] } {
        qopt(tx, sql::LOCK_WALLET_ACCOUNT_SQL, &[&user_id, &a]).await?;
    }
    Ok(())
}
pub(crate) async fn ensure_account_tx(tx: &Transaction<'_>, user_id: &str, asset: &str) -> Result<AccountRow, PgRwError> {
    if !matches!(asset, PUBLIC_ASSET | CREDIT_ASSET) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into())); }
    let id = random_uuid_v4();
    exec(tx, sql::INSERT_WALLET_ACCOUNT_SQL, &[&id, &user_id, &asset]).await?;
    let r = qopt(tx, sql::LOCK_WALLET_ACCOUNT_SQL, &[&user_id, &asset]).await?
        .ok_or_else(|| PgRwError::Unavailable("wallet_account_unavailable".into()))?;
    Ok(AccountRow {
        id: cs(&r, 0)?, user_id: cs(&r, 1)?, asset: cs(&r, 2)?,
        available_amount: ci(&r, 3)?, reserved_amount: ci(&r, 4)?,
        lifetime_granted: ci(&r, 5)?, lifetime_spent: ci(&r, 6)?,
    })
}

pub(crate) async fn grant_lot_tx(tx: &Transaction<'_>, input: GrantLotInput<'_>) -> Result<GrantOutcome, PgRwError> {
    let amount_i64 = pos_i64(input.amount, "지급량")?;
    let entry_type = input.entry_type.unwrap_or(if input.source == "purchase" { "purchase" } else { "grant" });
    if !matches!(entry_type, "grant" | "purchase" | "refund" | "adjustment") {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let source_key = validate_grant_source_key(input.source_key)?;
    let account = ensure_account_tx(tx, input.user_id, input.asset).await?;
    let (lot_id, priority) = (random_uuid_v4(), source_priority(input.source));
    let inserted = qopt(tx, sql::INSERT_WALLET_LOT_SQL, &[
        &lot_id, &account.id, &input.user_id, &input.asset, &input.source, &source_key,
        &input.source_ref, &amount_i64, &priority, &input.expires_at, input.metadata,
    ]).await?;
    if inserted.is_none() {
        let existing_id = qopt(tx, sql::SELECT_WALLET_LOT_ID_BY_KEY_SQL, &[&account.id, &source_key]).await?
            .map(|r| cs(&r, 0)).transpose()?;
        return Ok(GrantOutcome { granted: false, lot_id: existing_id, account_id: account.id, amount: 0 });
    }
    exec(tx, sql::UPDATE_WALLET_ACCOUNT_GRANT_SQL, &[&account.id, &amount_i64]).await?;
    // 계정 잔액 증가 직후 원장을 INSERT해 `0077` `wallet_pending_reward_recovery` 트리거가 작동하도록 한다.
    let (ref_key, idem_key) = (input.source_ref.unwrap_or(&source_key), format!("grant:{source_key}"));
    insert_ledger_tx(tx, &account.id, input.user_id, Some(&lot_id), None, entry_type, amount_i64, amount_i64, 0, input.reason, Some(ref_key), &idem_key, input.metadata).await?;
    Ok(GrantOutcome { granted: true, lot_id: Some(lot_id), account_id: account.id, amount: input.amount })
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn debit_asset_tx(
    tx: &Transaction<'_>, user_id: &str, asset: &str, amount: u64,
    reason: &str, reference_key: Option<&str>, idempotency_key: &str, metadata: &Value,
) -> Result<DebitOutcome, PgRwError> {
    let (amount_i64, idem) = (pos_i64(amount, "회수량")?, bounded(idempotency_key, 200));
    if idem.is_empty() { return Err(PgRwError::BadRequest("회수 요청 식별자가 필요해요.".into())); }
    exec(tx, sql::ADVISORY_LOCK_WALLET_RESERVATION_SQL, &[&user_id, &asset]).await?;
    let account = ensure_account_tx(tx, user_id, asset).await?;
    if qopt(tx, sql::SELECT_LEDGER_ENTRY_BY_KEY_SQL, &[&account.id, &idem]).await?.is_some() {
        return Ok(DebitOutcome { adjusted: false, idempotent: true, account_id: account.id, amount: -amount_i64 });
    }
    if account.available_amount < amount_i64 { return Err(conflict(None, "회수 가능한 포인트 잔액이 부족해요.", None)); }
    let lots = read_lot_rows(&qry(tx, sql::LOCK_FIFO_LOTS_FOR_DEBIT_SQL, &[&account.id]).await?)?;
    let (lot_ids, takes) = plan_fifo_takes(&lots, amount).ok_or_else(|| PgRwError::Unavailable("wallet_adjustment_lot_invariant_failed".into()))?;
    let (lot_ids, takes) = sort_lot_pairs(lot_ids, takes);
    if !lot_ids.is_empty() && exec(tx, sql::UPDATE_LOTS_DEBIT_BATCH_SQL, &[&lot_ids, &takes]).await? != lot_ids.len() as u64 {
        return Err(PgRwError::Unavailable("wallet_adjustment_lot_invariant_failed".into()));
    }
    if qopt(tx, sql::UPDATE_WALLET_ACCOUNT_DEBIT_SQL, &[&account.id, &amount_i64]).await?.is_none() {
        return Err(PgRwError::Unavailable("wallet_adjustment_balance_invariant_failed".into()));
    }
    insert_ledger_tx(tx, &account.id, user_id, None, None, "adjustment", amount_i64, -amount_i64, 0, reason, reference_key, &idem, metadata).await?;
    Ok(DebitOutcome { adjusted: true, idempotent: false, account_id: account.id, amount: -amount_i64 })
}

pub(crate) async fn expire_available_lots_tx(
    tx: &Transaction<'_>, account_id: &str, user_id: &str, asset: &str, _now_iso: &str,
) -> Result<i64, PgRwError> {
    lock_wallet_scope_tx(tx, user_id, asset).await?;
    let rows = qry(tx, sql::LOCK_EXPIRED_LOTS_SQL, &[&user_id, &asset]).await?;
    let (mut totals, mut total_expired) = (BTreeMap::<String, i64>::new(), 0_i64);
    let (mut ledger_ids, mut lot_acc_ids, mut lot_ids) = (Vec::new(), Vec::new(), Vec::new());
    let (mut lot_amounts, mut source_keys, mut idem_keys) = (Vec::new(), Vec::new(), Vec::new());
    for row in &rows {
        let (row_acc_id, expired) = (cs(row, 1)?, ci(row, 2)?);
        if (!account_id.is_empty() && row_acc_id != account_id) || expired <= 0 { continue; }
        let lot_id = cs(row, 0)?;
        *totals.entry(row_acc_id.clone()).or_default() += expired;
        total_expired = total_expired.saturating_add(expired);
        ledger_ids.push(random_uuid_v4()); lot_acc_ids.push(row_acc_id); idem_keys.push(format!("expire:{lot_id}"));
        lot_ids.push(lot_id); lot_amounts.push(expired); source_keys.push(cs(row, 3)?);
    }
    if lot_ids.is_empty() { return Ok(0); }
    let (acc_ids, acc_sums): (Vec<String>, Vec<i64>) = totals.into_iter().unzip();
    if qry(tx, sql::UPDATE_WALLET_ACCOUNT_EXPIRE_BATCH_SQL, &[&acc_ids, &acc_sums]).await?.len() != acc_ids.len() {
        return Err(PgRwError::Unavailable("wallet_expiration_balance_invariant_failed".into()));
    }
    let mut sorted_lot_ids = lot_ids.clone();
    sorted_lot_ids.sort();
    exec(tx, sql::UPDATE_LOTS_EXPIRE_BATCH_SQL, &[&sorted_lot_ids]).await?;
    exec(tx, sql::INSERT_EXPIRED_LEDGER_BATCH_SQL, &[&ledger_ids, &user_id, &EXPIRE_REASON, &lot_acc_ids, &lot_ids, &lot_amounts, &source_keys, &idem_keys]).await?;
    Ok(total_expired)
}

pub(crate) async fn release_expired_reservations_tx(
    tx: &Transaction<'_>, account_id: &str, user_id: &str, _now_iso: &str,
) -> Result<usize, PgRwError> {
    lock_wallet_scope_tx(tx, user_id, CREDIT_ASSET).await?;
    let (rows, empty_meta, mut count) = (qry(tx, sql::LIST_EXPIRED_RESERVATION_IDS_SQL, &[&user_id]).await?, crate::http_types::json_empty_object(), 0_usize);
    for row in &rows {
        let rid = cs(row, 0)?;
        let Some(locked) = qopt(tx, sql::LOCK_RESERVATION_BY_ID_SQL, &[&rid]).await? else { continue };
        let res = res_from_row(&locked)?;
        if res.status != "reserved" || (!account_id.is_empty() && res.account_id != account_id) { continue; }
        settle_locked_reservation_tx(tx, res, 0, "", &empty_meta).await?;
        count += 1;
    }
    Ok(count)
}

pub(crate) async fn ensure_beta_founder_tx(tx: &Transaction<'_>, user_id: &str, _now_ms: u64) -> Result<(), PgRwError> {
    if std::env::var("BETA_FOUNDER_AUTO_ENROLL").ok().as_deref() != Some("true") { return Ok(()); }
    let Some(row) = qopt(tx, sql::SELECT_USER_CREATED_AT_SQL, &[&user_id]).await? else { return Ok(()) };
    let Some(created_iso) = cos(&row, 0)? else { return Ok(()) };
    let Some(created_ms) = parse_iso8601_ms(&created_iso).and_then(|v| u64::try_from(v).ok()) else { return Ok(()) };
    if !beta_founder_window_eligible(created_ms, env_iso_ms("BETA_FOUNDER_START_AT"), env_iso_ms("BETA_FOUNDER_END_AT")) { return Ok(()); }
    let (id, ends_iso, no_creator) = (random_uuid_v4(), format_iso8601_utc(add_utc_months_ms(created_ms, 6)), None::<&str>);
    qopt(tx, sql::INSERT_MEMBERSHIP_GRANT_SQL, &[&id, &user_id, &"pro", &"beta-founder", &"beta-founder-6m", &"beta-2026", &created_iso, &ends_iso, &no_creator]).await?;
    Ok(())
}

pub(crate) async fn ensure_monthly_membership_credits_tx(
    tx: &Transaction<'_>, user_id: &str, plan_id: &str, monthly_target: u64, now_ms: u64,
) -> Result<Option<GrantOutcome>, PgRwError> {
    if monthly_target == 0 { return Ok(None); }
    let (cycle_key, _, month_end_ms) = kst_month_bounds(now_ms);
    exec(tx, sql::ADVISORY_LOCK_MEMBERSHIP_CREDIT_SQL, &[&user_id, &cycle_key]).await?;
    let granted = cu(&qone(tx, sql::SUM_MEMBERSHIP_CYCLE_GRANTED_SQL, &[&user_id, &cycle_key]).await?, 0)?;
    let missing = monthly_target.saturating_sub(granted);
    if missing == 0 { return Ok(None); }
    let (source_key, expires_at) = (format!("membership-credit:{cycle_key}:target:{monthly_target}"), format_iso8601_utc(month_end_ms));
    let (reason, meta) = (format!("{plan_id} monthly Studio Credit"), json!({ "planId": plan_id, "cycleKey": cycle_key, "targetAmount": monthly_target }));
    grant_lot_tx(tx, GrantLotInput {
        user_id, asset: CREDIT_ASSET, amount: missing, source: "membership", source_key: &source_key,
        source_ref: Some(&cycle_key), expires_at: Some(&expires_at), reason: &reason, metadata: &meta, entry_type: None,
    }).await.map(Some)
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn reserve_studio_credits_tx(
    tx: &Transaction<'_>, user_id: &str, feature_key: &str, _units: u64, amount: u64,
    idempotency_key: &str, free_cooldown_secs: u64, daily_limit: u64, now_ms: u64, metadata: &Value,
) -> Result<WalletReservationRecord, PgRwError> {
    let (amount_i64, idem) = (pos_i64(amount, "예약량")?, bounded(idempotency_key, 200));
    if idem.is_empty() { return Err(PgRwError::BadRequest("예약 요청 식별자가 필요해요.".into())); }
    exec(tx, sql::ADVISORY_LOCK_WALLET_RESERVATION_SQL, &[&user_id, &CREDIT_ASSET]).await?;
    let account = ensure_account_tx(tx, user_id, CREDIT_ASSET).await?;
    if let Some(existing) = qopt(tx, sql::LOCK_RESERVATION_BY_IDEMPOTENCY_SQL, &[&user_id, &idem]).await? { return res_from_row(&existing); }
    if free_cooldown_secs > 0 && is_free_entry_generation_feature(feature_key) {
        if let Some(row) = qopt(tx, sql::SELECT_LATEST_ACTIVE_RESERVATION_TS_SQL, &[&account.id]).await? {
            let cooldown_ms = free_cooldown_secs.saturating_mul(1_000);
            if let Some(last_ms) = parse_iso8601_ms(&cs(&row, 0)?).and_then(|v| u64::try_from(v).ok()) {
                let elapsed = now_ms.saturating_sub(last_ms);
                if elapsed < cooldown_ms {
                    let retry = (cooldown_ms - elapsed).div_ceil(1_000).max(1);
                    return Err(conflict(Some("studio_credit_generation_cooldown"), "무료 생성은 짧은 간격을 두고 이어갈 수 있어요. 잠시 후 다시 시도해 주세요.", Some(json!({ "cooldownSeconds": free_cooldown_secs, "retryAfterSeconds": retry }))));
                }
            }
        }
    }
    if daily_limit > 0 {
        let (_, day_start, day_end) = kst_day_bounds(now_ms);
        let (start_iso, end_iso) = (format_iso8601_utc(day_start), format_iso8601_utc(day_end));
        let used = cu(&qone(tx, sql::SUM_DAILY_CREDIT_USAGE_SQL, &[&user_id, &start_iso, &end_iso]).await?, 0)?;
        if used.saturating_add(amount) > daily_limit {
            return Err(conflict(Some("studio_credit_daily_limit_exceeded"), "오늘 사용할 수 있는 Studio Credit 한도를 초과했어요.", Some(json!({ "dailyLimit": daily_limit, "used": used, "requested": amount, "remaining": daily_limit.saturating_sub(used), "nextResetAt": end_iso }))));
        }
    }
    let expires_iso = format_iso8601_utc(now_ms.saturating_add(RESERVATION_TTL_MS));
    let allocatable = cu(&qone(tx, sql::SUM_ALLOCATABLE_LOTS_SQL, &[&account.id, &expires_iso]).await?, 0)?;
    if allocatable < amount {
        return Err(conflict(Some("wallet_balance_insufficient"), "사용 가능한 잔액이 부족해요.", Some(json!({ "asset": CREDIT_ASSET, "required": amount, "available": allocatable }))));
    }
    if qopt(tx, sql::UPDATE_WALLET_ACCOUNT_RESERVE_SQL, &[&account.id, &amount_i64]).await?.is_none() {
        return Err(conflict(Some("wallet_balance_insufficient"), "사용 가능한 잔액이 부족해요.", Some(json!({ "asset": CREDIT_ASSET, "required": amount, "available": account.available_amount.max(0) }))));
    }
    let (reservation_id, feat_trim) = (random_uuid_v4(), feature_key.trim());
    let feat_opt = (!feat_trim.is_empty()).then_some(feat_trim);
    exec(tx, sql::INSERT_WALLET_RESERVATION_SQL, &[&reservation_id, &account.id, &user_id, &feat_opt, &amount_i64, &idem, &expires_iso, metadata]).await?;
    let lots = read_lot_rows(&qry(tx, sql::LOCK_FIFO_LOTS_FOR_RESERVE_SQL, &[&account.id, &expires_iso]).await?)?;
    let (lot_ids, allocated) = plan_fifo_takes(&lots, amount).ok_or_else(|| PgRwError::Unavailable("wallet_lot_balance_invariant_failed".into()))?;
    let (lot_ids, allocated) = sort_lot_pairs(lot_ids, allocated);
    if !lot_ids.is_empty() {
        let alloc_ids: Vec<String> = (0..lot_ids.len()).map(|_| random_uuid_v4()).collect();
        if exec(tx, sql::UPDATE_LOTS_RESERVE_BATCH_SQL, &[&lot_ids, &allocated]).await? != lot_ids.len() as u64 {
            return Err(PgRwError::Unavailable("wallet_lot_balance_invariant_failed".into()));
        }
        exec(tx, sql::INSERT_RESERVATION_ALLOCATIONS_BATCH_SQL, &[&alloc_ids, &reservation_id, &lot_ids, &allocated]).await?;
    }
    let (reason, ref_key, reserve_idem) = (feat_opt.unwrap_or("wallet-reservation"), feat_opt.unwrap_or(CREDIT_ASSET), format!("reserve:{idem}"));
    insert_ledger_tx(tx, &account.id, user_id, None, Some(&reservation_id), "reserve", amount_i64, -amount_i64, amount_i64, reason, Some(ref_key), &reserve_idem, metadata).await?;
    Ok(WalletReservationRecord {
        id: reservation_id, account_id: account.id, user_id: user_id.into(),
        feature_key: feat_opt.map(str::to_string), requested_amount: amount,
        captured_amount: 0, idempotency_key: idem, status: "reserved".into(), expires_at: expires_iso,
    })
}

async fn settle_locked_reservation_tx(
    tx: &Transaction<'_>, res: WalletReservationRecord, capture: u64, reason: &str, metadata: &Value,
) -> Result<WalletReservationRecord, PgRwError> {
    if res.status != "reserved" { return Ok(res); }
    if capture > res.requested_amount { return Err(PgRwError::BadRequest("실제 사용 크레딧이 올바르지 않아요.".into())); }
    let allocs: Vec<(String, String, u64)> = qry(tx, sql::LOCK_RESERVATION_ALLOCATIONS_SQL, &[&res.id]).await?
        .iter().map(|r| Ok((cs(r, 0)?, cs(r, 1)?, cu(r, 2)?))).collect::<Result<_, PgRwError>>()?;
    let plan = plan_settlement_splits(&allocs, capture).ok_or_else(|| PgRwError::Unavailable("wallet_reservation_allocation_invariant_failed".into()))?;
    if !plan.alloc_ids.is_empty() {
        let (s_ids, s_alloc, s_rel) = sort_settle_lot_ops(&plan);
        if exec(tx, sql::UPDATE_LOTS_SETTLE_BATCH_SQL, &[&s_ids, &s_alloc, &s_rel]).await? != s_ids.len() as u64 {
            return Err(PgRwError::Unavailable("wallet_reservation_allocation_invariant_failed".into()));
        }
        exec(tx, sql::UPDATE_RESERVATION_ALLOCATIONS_BATCH_SQL, &[&plan.alloc_ids, &plan.captured_amounts]).await?;
    }
    let released = res.requested_amount - capture;
    let (req_i, rel_i, cap_i) = (res.requested_amount as i64, released as i64, capture as i64);
    if exec(tx, sql::UPDATE_WALLET_ACCOUNT_SETTLE_SQL, &[&res.account_id, &req_i, &rel_i, &cap_i]).await? != 1 {
        return Err(PgRwError::Unavailable("wallet_reservation_settlement_failed".into()));
    }
    let final_status = if capture > 0 { "captured" } else { "released" };
    let updated = qopt(tx, sql::UPDATE_WALLET_RESERVATION_SETTLE_SQL, &[&res.id, &cap_i, &final_status]).await?
        .ok_or_else(|| PgRwError::Unavailable("wallet_reservation_settlement_failed".into()))?;
    let entry_reason = if reason.trim().is_empty() { res.feature_key.as_deref().unwrap_or("wallet-reservation") } else { reason };
    let ref_key = res.feature_key.as_deref().unwrap_or(&res.id);
    if capture > 0 {
        insert_ledger_tx(tx, &res.account_id, &res.user_id, None, Some(&res.id), "capture", cap_i, 0, -cap_i, entry_reason, Some(ref_key), &format!("capture:{}", res.id), metadata).await?;
    }
    if released > 0 {
        insert_ledger_tx(tx, &res.account_id, &res.user_id, None, Some(&res.id), "release", rel_i, rel_i, -rel_i, entry_reason, Some(ref_key), &format!("release:{}", res.id), metadata).await?;
    }
    res_from_row(&updated)
}

pub(crate) async fn settle_reservation_tx(
    tx: &Transaction<'_>, user_id: &str, reservation_id: &str, capture_amount: u64, reason: &str, metadata: &Value,
) -> Result<WalletReservationRecord, PgRwError> {
    let rid = bounded(reservation_id, 120);
    if rid.is_empty() { return Err(PgRwError::BadRequest("예약 식별자가 필요해요.".into())); }
    let owner = qopt(tx, sql::SELECT_RESERVATION_OWNER_BY_ID_SQL, &[&rid]).await?.ok_or_else(|| PgRwError::NotFound("크레딧 예약을 찾을 수 없어요.".into()))?;
    let (owner_uid, owner_asset) = (cs(&owner, 0)?, cs(&owner, 1)?);
    if !user_id.is_empty() && owner_uid != user_id { return Err(PgRwError::NotFound("크레딧 예약을 찾을 수 없어요.".into())); }
    lock_wallet_scope_tx(tx, &owner_uid, &owner_asset).await?;
    let row = qopt(tx, sql::LOCK_RESERVATION_BY_ID_SQL, &[&rid]).await?.ok_or_else(|| PgRwError::NotFound("크레딧 예약을 찾을 수 없어요.".into()))?;
    let res = res_from_row(&row)?;
    if !user_id.is_empty() && res.user_id != user_id { return Err(PgRwError::NotFound("크레딧 예약을 찾을 수 없어요.".into())); }
    settle_locked_reservation_tx(tx, res, capture_amount, reason, metadata).await
}

pub fn refund_captured_ai_credit(
    pool: &PgRwPool, user_id: &str, reservation_id: &str, reason: &str, metadata: Value,
) -> Result<GrantOutcome, PgRwError> {
    let (uid, rid, reason_owned, now_ms) = (require_user(user_id)?, bounded(reservation_id, 120), bounded(reason, 240), unix_timestamp_ms());
    if rid.is_empty() { return Err(PgRwError::BadRequest("예약 식별자가 필요해요.".into())); }
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let owner = qopt(tx, sql::SELECT_RESERVATION_OWNER_BY_ID_SQL, &[&rid]).await?.ok_or_else(|| PgRwError::NotFound("크레딧 예약을 찾을 수 없어요.".into()))?;
        let (owner_uid, owner_asset) = (cs(&owner, 0)?, cs(&owner, 1)?);
        if owner_uid != uid { return Err(PgRwError::NotFound("크레딧 예약을 찾을 수 없어요.".into())); }
        lock_wallet_scope_tx(tx, &owner_uid, &owner_asset).await?;
        let row = qopt(tx, sql::LOCK_RESERVATION_BY_ID_SQL, &[&rid]).await?.ok_or_else(|| PgRwError::NotFound("크레딧 예약을 찾을 수 없어요.".into()))?;
        let res = res_from_row(&row)?;
        if res.user_id != uid { return Err(PgRwError::NotFound("크레딧 예약을 찾을 수 없어요.".into())); }
        let Some(feat) = res.feature_key.as_deref().filter(|k| k.starts_with("ai.")) else {
            return Err(conflict(Some("not_ai_feature"), "AI 생성 기능만 자동 환불할 수 있어요.", None));
        };
        if res.status != "captured" || res.captured_amount == 0 {
            return Err(conflict(Some("not_captured"), "확정된 크레딧 예약만 환불할 수 있어요.", None));
        }
        let expiries: Vec<Option<String>> = qry(tx, sql::SELECT_RESERVATION_LOT_EXPIRIES_SQL, &[&res.id]).await?.iter().map(|r| cos(r, 0)).collect::<Result<_, _>>()?;
        let expires_at = compute_refund_expiry_iso(&expiries, now_ms);
        let mut merged = match metadata { Value::Object(m) => m, _ => Map::new() };
        merged.insert("refundedReservationId".into(), json!(res.id)); merged.insert("refundedFeatureKey".into(), json!(feat));
        let (merged_val, source_key) = (Value::Object(merged), format!("refund:{}", res.id));
        grant_lot_tx(tx, GrantLotInput {
            user_id: &res.user_id, asset: CREDIT_ASSET, amount: res.captured_amount,
            source: "refund", source_key: &source_key, source_ref: Some(&res.id),
            expires_at: expires_at.as_deref(), reason: &reason_owned, metadata: &merged_val, entry_type: Some("refund"),
        }).await
    }))
}

async fn load_overrides_tx(tx: &Transaction<'_>) -> Result<BTreeMap<String, Value>, PgRwError> {
    qry(tx, sql::SELECT_ACTIVE_POLICY_OVERRIDES_SQL, &[]).await?.iter()
        .map(|r| Ok((cs(r, 0)?, r.try_get::<_, Value>(1).map_err(decode_err)?))).collect()
}

async fn load_active_grants_tx(tx: &Transaction<'_>, user_id: &str) -> Result<(&'static str, Vec<Value>), PgRwError> {
    let rows = qry(tx, sql::LIST_ACTIVE_MEMBERSHIP_GRANTS_SQL, &[&user_id]).await?;
    let (mut plan_ids, mut grants) = (Vec::with_capacity(rows.len()), Vec::with_capacity(rows.len()));
    for r in &rows {
        let plan_id = cs(r, 1)?;
        plan_ids.push(plan_id.clone());
        grants.push(json!({
            "id": cs(r, 0)?, "planId": plan_id, "source": cs(r, 2)?, "grantKey": cs(r, 3)?,
            "sourceRef": cos(r, 4)?, "startsAt": cs(r, 5)?, "endsAt": cos(r, 6)?, "autoRenew": r.try_get::<_, bool>(7).map_err(decode_err)?,
        }));
    }
    Ok((highest_plan_id(plan_ids.iter().map(String::as_str)), grants))
}

pub fn get_overview(pool: &PgRwPool, user_id: &str) -> Result<WalletOverview, PgRwError> {
    let (uid, now_ms) = (require_user(user_id)?, unix_timestamp_ms());
    let now_iso = format_iso8601_utc(now_ms);
    pool.with_rw_tx(move |tx| Box::pin(async move {
        ensure_beta_founder_tx(tx, &uid, now_ms).await?;
        let (plan_id, grants) = load_active_grants_tx(tx, &uid).await?;
        let (cycle_key, _, _) = kst_month_bounds(now_ms);
        exec(tx, sql::ADVISORY_LOCK_MEMBERSHIP_CREDIT_SQL, &[&uid, &cycle_key]).await?;
        lock_wallet_scope_tx(tx, &uid, "").await?;
        release_expired_reservations_tx(tx, "", &uid, &now_iso).await?;
        expire_available_lots_tx(tx, "", &uid, "", &now_iso).await?;
        let plan = effective_plan_policy_json(plan_id, &load_overrides_tx(tx).await?);
        let (monthly_included, daily_limit) = (plan["entitlements"]["credit.monthlyIncluded"].as_u64().unwrap_or(0), plan["entitlements"]["credit.dailyLimit"].as_u64().unwrap_or(0));
        ensure_monthly_membership_credits_tx(tx, &uid, plan_id, monthly_included, now_ms).await?;
        exec(tx, sql::ENSURE_MEMBER_LEVEL_SQL, &[&uid]).await?;
        let (mut points, mut studio_credits) = (WalletBalance::default(), WalletBalance::default());
        for r in &qry(tx, sql::SELECT_WALLET_ACCOUNTS_SQL, &[&uid]).await? {
            let asset = cs(r, 0)?;
            let target = match asset.as_str() { PUBLIC_ASSET => &mut points, CREDIT_ASSET => &mut studio_credits, _ => continue };
            (target.available, target.reserved, target.lifetime_granted, target.lifetime_spent) = (cu(r, 1)?, cu(r, 2)?, cu(r, 3)?, cu(r, 4)?);
        }
        for r in &qry(tx, sql::SUM_WALLET_LOTS_BY_SOURCE_SQL, &[&uid]).await? {
            let (asset, src, rem) = (cs(r, 0)?, cs(r, 1)?, cu(r, 2)?);
            if asset == PUBLIC_ASSET { points.by_source.insert(src, rem); } else if asset == CREDIT_ASSET { studio_credits.by_source.insert(src, rem); }
        }
        let (_, day_start, day_end) = kst_day_bounds(now_ms);
        let (day_start_iso, day_end_iso, (_, _, month_end)) = (format_iso8601_utc(day_start), format_iso8601_utc(day_end), kst_month_bounds(now_ms));
        let spent_today = cu(&qone(tx, sql::SUM_DAILY_CREDIT_USAGE_SQL, &[&uid, &day_start_iso, &day_end_iso]).await?, 0)?;
        let sig = qone(tx, sql::SELECT_CREATOR_LEVEL_SIGNALS_SQL, &[&uid]).await?;
        let (verified, works, act_pts) = (sig.try_get::<_, bool>(0).map_err(decode_err)?, cu(&sig, 1)?, cu(&sig, 2)?);
        let auto_level = automatic_creator_level(verified, works, act_pts);
        let (mut creator_lv, mut trust_lv, mut seller_lv, mut trust_score, mut updated_by, mut updated_at) = ("new".into(), "new".into(), "none".into(), 0_i32, None::<String>, Value::Null);
        if let Some(lv) = qopt(tx, sql::SELECT_MEMBER_LEVEL_SQL, &[&uid]).await? {
            (creator_lv, trust_lv, seller_lv) = (cs(&lv, 0)?, cs(&lv, 1)?, cs(&lv, 2)?);
            (trust_score, updated_by, updated_at) = (lv.try_get(3).map_err(decode_err)?, cos(&lv, 4)?, json!(cs(&lv, 5)?));
        }
        let manually_managed = updated_by.is_some() || creator_lv == "partner";
        let effective_level = if manually_managed { creator_lv.as_str() } else { auto_level };
        let recent_ledger: Vec<Value> = qry(tx, sql::LIST_RECENT_LEDGER_SQL, &[&uid]).await?.iter().map(|r| Ok(json!({
            "asset": cs(r, 0)?, "id": cs(r, 1)?, "entryType": cs(r, 2)?, "amount": cu(r, 3)?, "deltaAvailable": ci(r, 4)?,
            "deltaReserved": ci(r, 5)?, "reason": cs(r, 6)?, "referenceKey": cos(r, 7)?, "createdAt": cs(r, 8)?,
        }))).collect::<Result<_, PgRwError>>()?;
        Ok(WalletOverview {
            membership: json!({ "planId": plan_id, "plan": plan, "grants": grants }),
            economy: economy_policy_json(), points, studio_credits,
            credit_cycle: json!({
                "monthlyIncluded": monthly_included, "dailyLimit": daily_limit, "spentToday": spent_today,
                "remainingToday": daily_limit.saturating_sub(spent_today), "monthlyResetsAt": format_iso8601_utc(month_end), "dailyResetsAt": day_end_iso,
            }),
            levels: json!({ "creatorLevel": effective_level, "trustLevel": trust_lv, "sellerLevel": seller_lv, "trustScore": trust_score, "updatedBy": updated_by, "updatedAt": updated_at }),
            creator_progress: json!({ "metrics": { "verifiedCreator": verified, "publishedWorks": works, "activityPoints": act_pts }, "automaticLevel": auto_level, "effectiveLevel": effective_level, "manuallyManaged": manually_managed }),
            recent_ledger,
        })
    }))
}

pub fn get_entitlements(pool: &PgRwPool, user_id: &str) -> Result<Value, PgRwError> {
    let (uid, now_ms) = (require_user(user_id)?, unix_timestamp_ms());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        ensure_beta_founder_tx(tx, &uid, now_ms).await?;
        let (plan_id, _) = load_active_grants_tx(tx, &uid).await?;
        Ok(json!({ "planId": plan_id, "entitlements": effective_plan_policy_json(plan_id, &load_overrides_tx(tx).await?)["entitlements"] }))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fifo_allocation_and_excess_settlement_math() {
        let lots = vec![("l1".into(), 30), ("l2".into(), 50), ("l3".into(), 40)];
        assert_eq!(plan_fifo_takes(&lots, 65), Some((vec!["l1".into(), "l2".into()], vec![30, 35])));
        assert_eq!(plan_fifo_takes(&lots, 121), None);
        let allocs = vec![("a1".into(), "l1".into(), 30), ("a2".into(), "l2".into(), 35)];
        let partial = plan_settlement_splits(&allocs, 45).unwrap();
        assert_eq!((partial.captured_amounts, partial.released_amounts), (vec![30, 15], vec![0, 20]));
        let full_release = plan_settlement_splits(&allocs, 0).unwrap();
        assert_eq!((full_release.captured_amounts, full_release.released_amounts), (vec![0, 0], vec![30, 35]));
        assert!(plan_settlement_splits(&allocs, 66).is_none());
    }

    #[test]
    fn expiry_calculation_and_refund_expiry_inheritance() {
        let aug31 = parse_iso8601_ms("2026-08-31T12:00:00.000Z").unwrap() as u64;
        assert_eq!(format_iso8601_utc(add_utc_months_ms(aug31, 6)), "2027-02-28T12:00:00.000Z");
        let aug31_leap = parse_iso8601_ms("2027-08-31T12:00:00.000Z").unwrap() as u64;
        assert_eq!(format_iso8601_utc(add_utc_months_ms(aug31_leap, 6)), "2028-02-29T12:00:00.000Z");
        let now = parse_iso8601_ms("2026-12-27T09:00:00.000Z").unwrap() as u64;
        assert_eq!(compute_refund_expiry_iso(&[], now), None);
        assert_eq!(compute_refund_expiry_iso(&[Some("2027-01-10T00:00:00.000Z".into()), None], now), None);
        assert_eq!(compute_refund_expiry_iso(&[Some("2027-01-10T00:00:00.000Z".into()), Some("2027-02-01T00:00:00.000Z".into())], now).as_deref(), Some("2027-02-01T00:00:00.000Z"));
        assert_eq!(compute_refund_expiry_iso(&[Some("2026-12-01T00:00:00.000Z".into())], now).as_deref(), Some(format_iso8601_utc(now + 90 * DAY_MS).as_str()));
    }

    #[test]
    fn beta_window_and_free_cooldown_feature_guards() {
        let start = parse_iso8601_ms("2026-01-01T00:00:00.000Z").unwrap() as u64;
        let end = parse_iso8601_ms("2026-07-01T00:00:00.000Z").unwrap() as u64;
        assert!(beta_founder_window_eligible(start, Some(start), Some(end)));
        assert!(!beta_founder_window_eligible(start - 1, Some(start), Some(end)));
        assert!(!beta_founder_window_eligible(end, Some(start), Some(end)));
        assert!(!is_free_entry_generation_feature("ai.text.generate"));
        assert!(!is_free_entry_generation_feature("ai.translation"));
        assert!(!is_free_entry_generation_feature("market.purchase"));
        assert!(is_free_entry_generation_feature("ai.image.generate"));
        assert_eq!(validate_grant_source_key(&"k".repeat(194)).unwrap().len(), 194);
        assert!(matches!(validate_grant_source_key(&"k".repeat(195)), Err(PgRwError::BadRequest(_))));
        assert!(matches!(validate_grant_source_key(" "), Err(PgRwError::BadRequest(_))));
        assert!(matches!(validate_grant_source_key("a\0b"), Err(PgRwError::BadRequest(_))));
        assert_eq!(sort_lot_pairs(vec!["l3".into(), "l1".into()], vec![30_i64, 10]), (vec!["l1".into(), "l3".into()], vec![10, 30]));
        let p = plan_settlement_splits(&[("a1".into(), "l9".into(), 20), ("a2".into(), "l2".into(), 30)], 25).unwrap();
        assert_eq!(sort_settle_lot_ops(&p), (vec!["l2".into(), "l9".into()], vec![30, 20], vec![25, 0]));
    }
}
