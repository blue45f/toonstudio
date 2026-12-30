#![forbid(unsafe_code)]
//! 지갑 원장 핵심 회계 엔진 (계정·롯 우선순위 차감·예약/정산·만료·월 포함 크레딧·개요 계산).

use std::collections::BTreeMap;

use serde_json::{json, Map, Value};

use super::catalog_and_pricing::{
    automatic_creator_level, economy_policy_json, effective_plan_policy_json, estimate_credits,
    is_free_entry_generation_feature, plan_rank, FREE_ENTRY_GENERATION_COOLDOWN_SECS,
    PUBLIC_WALLET_ASSET,
};
use super::{
    account_map_key, add_utc_months_ms, bounded_str, kst_day_bounds, kst_month_bounds,
    source_priority, MemberLevelRecord, MembershipGrantRecord, MembershipWalletLedger,
    WalletAccountRecord, WalletLedgerEntryRecord, WalletLotRecord,
    WalletReservationAllocationRecord, WalletReservationRecord, RESERVATION_TTL_MS,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4};
use crate::security_middleware::ApiError;

pub(crate) struct GrantLotInput<'a> {
    pub user_id: &'a str,
    pub asset: &'a str,
    pub amount: u64,
    pub source: &'a str,
    pub source_key: &'a str,
    pub source_ref: Option<String>,
    pub expires_at_ms: Option<u64>,
    pub reason: &'a str,
    pub metadata: Value,
    pub entry_type: Option<&'static str>,
}

pub(crate) struct GrantLotResult {
    pub granted: bool,
    pub lot_id: Option<String>,
    pub account_id: String,
    pub amount: u64,
}

impl MembershipWalletLedger {
    pub(crate) fn ensure_account(&mut self, user_id: &str, asset: &str, now_ms: u64) -> String {
        let key = account_map_key(user_id, asset);
        self.accounts
            .entry(key)
            .or_insert_with(|| WalletAccountRecord {
                id: random_uuid_v4(),
                user_id: user_id.to_string(),
                asset: asset.to_string(),
                available_amount: 0,
                reserved_amount: 0,
                lifetime_granted: 0,
                lifetime_spent: 0,
                updated_at_ms: now_ms,
            })
            .id
            .clone()
    }

    #[allow(clippy::too_many_arguments)]
    fn record_ledger(
        &mut self,
        account_id: String,
        user_id: String,
        asset: String,
        lot_id: Option<String>,
        reservation_id: Option<String>,
        entry_type: &str,
        amount: u64,
        delta_available: i64,
        delta_reserved: i64,
        reason: String,
        reference_key: Option<String>,
        idempotency_key: String,
        metadata: Value,
        created_at_ms: u64,
    ) {
        if self.ledger_entries.iter().any(|e| e.account_id == account_id && e.idempotency_key == idempotency_key) {
            return;
        }
        self.ledger_entries.push(WalletLedgerEntryRecord {
            id: random_uuid_v4(),
            account_id,
            user_id,
            asset,
            lot_id,
            reservation_id,
            entry_type: entry_type.to_string(),
            amount,
            delta_available,
            delta_reserved,
            reason,
            reference_key,
            idempotency_key,
            metadata,
            created_at_ms,
        });
    }

    pub(crate) fn grant_lot(&mut self, input: GrantLotInput<'_>, now_ms: u64) -> GrantLotResult {
        let account_id = self.ensure_account(input.user_id, input.asset, now_ms);
        let bounded_key = bounded_str(input.source_key, 240);
        if let Some(existing) = self.lots.iter().find(|l| l.account_id == account_id && l.source_key == bounded_key) {
            return GrantLotResult { granted: false, lot_id: Some(existing.id.clone()), account_id, amount: 0 };
        }
        let lot_id = random_uuid_v4();
        self.lots.push(WalletLotRecord {
            id: lot_id.clone(),
            account_id: account_id.clone(),
            user_id: input.user_id.to_string(),
            asset: input.asset.to_string(),
            source: input.source.to_string(),
            source_key: bounded_key.clone(),
            source_ref: input.source_ref.clone(),
            granted_amount: input.amount,
            remaining_amount: input.amount,
            reserved_amount: 0,
            spend_priority: source_priority(input.source),
            expires_at_ms: input.expires_at_ms,
            created_at_ms: now_ms,
            metadata: input.metadata.clone(),
        });
        if let Some(acc) = self.accounts.get_mut(&account_map_key(input.user_id, input.asset)) {
            acc.available_amount = acc.available_amount.saturating_add(input.amount);
            acc.lifetime_granted = acc.lifetime_granted.saturating_add(input.amount);
            acc.updated_at_ms = now_ms;
        }
        let entry_type = input.entry_type.unwrap_or(if input.source == "purchase" { "purchase" } else { "grant" });
        self.record_ledger(
            account_id.clone(),
            input.user_id.to_string(),
            input.asset.to_string(),
            Some(lot_id.clone()),
            None,
            entry_type,
            input.amount,
            input.amount as i64,
            0,
            bounded_str(input.reason, 240),
            Some(input.source_ref.unwrap_or(bounded_key)),
            format!("grant:{}", bounded_str(input.source_key, 200)),
            input.metadata,
            now_ms,
        );
        GrantLotResult { granted: true, lot_id: Some(lot_id), account_id, amount: input.amount }
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn debit_asset(
        &mut self,
        user_id: &str,
        asset: &str,
        amount: u64,
        idempotency_key: &str,
        reason: &str,
        reference_key: Option<String>,
        metadata: Value,
        now_ms: u64,
    ) -> Result<Value, ApiError> {
        let idem = bounded_str(idempotency_key, 200);
        if idem.is_empty() {
            return Err(ApiError::bad_request("회수 요청 식별자가 필요해요."));
        }
        let account_id = self.ensure_account(user_id, asset, now_ms);
        if self.ledger_entries.iter().any(|e| e.account_id == account_id && e.idempotency_key == idem) {
            return Ok(json!({ "adjusted": false, "idempotent": true, "accountId": account_id, "amount": -(amount as i64) }));
        }
        let insufficient = || ApiError::conflict_message("회수 가능한 포인트 잔액이 부족해요.");
        let acc_key = account_map_key(user_id, asset);
        if self.accounts.get(&acc_key).map_or(0, |a| a.available_amount) < amount {
            return Err(insufficient());
        }
        let indices = self.sorted_spendable_lot_indices(&account_id, now_ms);
        if indices.iter().map(|&i| self.lots[i].remaining_amount).fold(0, u64::saturating_add) < amount {
            return Err(insufficient());
        }
        let mut remaining = amount;
        for idx in indices {
            if remaining == 0 {
                break;
            }
            let take = remaining.min(self.lots[idx].remaining_amount);
            self.lots[idx].remaining_amount -= take;
            remaining -= take;
        }
        if let Some(acc) = self.accounts.get_mut(&acc_key) {
            acc.available_amount -= amount;
            acc.updated_at_ms = now_ms;
        }
        self.record_ledger(
            account_id.clone(),
            user_id.to_string(),
            asset.to_string(),
            None,
            None,
            "adjustment",
            amount,
            -(amount as i64),
            0,
            bounded_str(reason, 240),
            reference_key,
            idem,
            metadata,
            now_ms,
        );
        Ok(json!({ "adjusted": true, "accountId": account_id, "amount": -(amount as i64) }))
    }

    fn sorted_spendable_lot_indices(&self, account_id: &str, min_expires_after_ms: u64) -> Vec<usize> {
        let mut indices: Vec<usize> = self
            .lots
            .iter()
            .enumerate()
            .filter(|(_, l)| {
                l.account_id == account_id
                    && l.remaining_amount > 0
                    && l.expires_at_ms.is_none_or(|e| e > min_expires_after_ms)
            })
            .map(|(i, _)| i)
            .collect();
        indices.sort_by_key(|&i| {
            let l = &self.lots[i];
            (l.spend_priority, l.expires_at_ms.unwrap_or(u64::MAX), l.created_at_ms)
        });
        indices
    }

    pub(crate) fn resolve_membership_plan(&self, user_id: &str, now_ms: u64) -> &'static str {
        let mut best = "free";
        for g in &self.membership_grants {
            if g.user_id == user_id
                && g.status == "active"
                && g.starts_at_ms <= now_ms
                && g.ends_at_ms.is_none_or(|e| e > now_ms)
                && plan_rank(&g.plan_id) > plan_rank(best)
            {
                best = match g.plan_id.as_str() {
                    "creator" => "creator",
                    "pro" => "pro",
                    "team" => "team",
                    _ => "free",
                };
            }
        }
        best
    }

    pub(crate) fn ensure_beta_founder_promotion(
        &mut self,
        user_id: &str,
        user_created_at_ms: Option<u64>,
        now_ms: u64,
    ) {
        if std::env::var("BETA_FOUNDER_AUTO_ENROLL").ok().as_deref() != Some("true") {
            return;
        }
        let Some(created_ms) = user_created_at_ms else {
            return;
        };
        let env_ms = |k: &str| {
            std::env::var(k)
                .ok()
                .and_then(|v| parse_iso8601_ms(v.trim()))
                .and_then(|v| u64::try_from(v).ok())
        };
        if env_ms("BETA_FOUNDER_START_AT").is_some_and(|s| created_ms < s)
            || env_ms("BETA_FOUNDER_END_AT").is_some_and(|e| created_ms >= e)
            || self.membership_grants.iter().any(|g| g.user_id == user_id && g.grant_key == "beta-founder-6m")
        {
            return;
        }
        self.membership_grants.push(MembershipGrantRecord {
            id: random_uuid_v4(),
            user_id: user_id.to_string(),
            plan_id: "pro".to_string(),
            source: "beta-founder".to_string(),
            grant_key: "beta-founder-6m".to_string(),
            source_ref: Some("beta-2026".to_string()),
            status: "active".to_string(),
            starts_at_ms: created_ms,
            ends_at_ms: Some(add_utc_months_ms(created_ms, 6)),
            auto_renew: false,
            created_by: None,
            updated_at_ms: now_ms,
        });
    }

    pub(crate) fn release_expired_reservations(&mut self, user_id: &str, now_ms: u64) {
        let mut expired: Vec<(u64, String)> = self
            .reservations
            .iter()
            .filter(|r| r.user_id == user_id && r.status == "reserved" && r.expires_at_ms <= now_ms)
            .map(|r| (r.expires_at_ms, r.id.clone()))
            .collect();
        expired.sort_by_key(|(ts, _)| *ts);
        for (_, id) in expired.into_iter().take(100) {
            let _ = self.settle_reservation(&id, Some(0), "released", now_ms);
        }
    }

    pub(crate) fn expire_available_lots(&mut self, user_id: &str, now_ms: u64) {
        let mut indices: Vec<usize> = self
            .lots
            .iter()
            .enumerate()
            .filter(|(_, l)| l.user_id == user_id && l.expires_at_ms.is_some_and(|e| e <= now_ms) && l.remaining_amount > 0)
            .map(|(i, _)| i)
            .collect();
        indices.sort_by_key(|&i| self.lots[i].expires_at_ms.unwrap_or(0));
        if indices.is_empty() {
            return;
        }
        let mut totals: BTreeMap<String, u64> = BTreeMap::new();
        for &i in &indices {
            let l = &self.lots[i];
            *totals.entry(account_map_key(&l.user_id, &l.asset)).or_default() += l.remaining_amount;
        }
        for (acc_key, sum) in totals {
            if let Some(acc) = self.accounts.get_mut(&acc_key) {
                acc.available_amount = acc.available_amount.saturating_sub(sum);
                acc.updated_at_ms = now_ms;
            }
        }
        for i in indices {
            let (lot_id, account_id, asset, expired_amount, source_key) = {
                let l = &mut self.lots[i];
                let amt = l.remaining_amount;
                l.remaining_amount = 0;
                (l.id.clone(), l.account_id.clone(), l.asset.clone(), amt, l.source_key.clone())
            };
            self.record_ledger(
                account_id,
                user_id.to_string(),
                asset,
                Some(lot_id.clone()),
                None,
                "expire",
                expired_amount,
                -(expired_amount as i64),
                0,
                "만료된 내부 지갑 항목 정리".to_string(),
                Some(source_key),
                format!("expire:{lot_id}"),
                crate::http_types::json_empty_object(),
                now_ms,
            );
        }
    }

    pub(crate) fn ensure_monthly_membership_credits(
        &mut self,
        user_id: &str,
        plan_id: &str,
        target_amount: u64,
        now_ms: u64,
    ) {
        if target_amount == 0 {
            return;
        }
        let (cycle_key, _, month_end_ms) = kst_month_bounds(now_ms);
        let granted: u64 = self
            .lots
            .iter()
            .filter(|l| l.user_id == user_id && l.asset == "studio_credit" && l.source == "membership" && l.source_ref.as_deref() == Some(cycle_key.as_str()))
            .map(|l| l.granted_amount)
            .fold(0, u64::saturating_add);
        let missing = target_amount.saturating_sub(granted);
        if missing == 0 {
            return;
        }
        let source_key = format!("membership-credit:{cycle_key}:target:{target_amount}");
        let reason = format!("{plan_id} monthly Studio Credit");
        self.grant_lot(
            GrantLotInput {
                user_id,
                asset: "studio_credit",
                amount: missing,
                source: "membership",
                source_key: &source_key,
                source_ref: Some(cycle_key.clone()),
                expires_at_ms: Some(month_end_ms),
                reason: &reason,
                metadata: json!({ "planId": plan_id, "cycleKey": cycle_key, "targetAmount": target_amount }),
                entry_type: None,
            },
            now_ms,
        );
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn reserve_studio_credits(
        &mut self,
        user_id: &str,
        user_created_at_ms: Option<u64>,
        feature: &str,
        units: u64,
        idempotency_key: &str,
        metadata: Value,
        now_ms: u64,
    ) -> Result<WalletReservationRecord, ApiError> {
        self.ensure_beta_founder_promotion(user_id, user_created_at_ms, now_ms);
        self.release_expired_reservations(user_id, now_ms);
        self.expire_available_lots(user_id, now_ms);
        let plan_id = self.resolve_membership_plan(user_id, now_ms);
        let plan = effective_plan_policy_json(plan_id, &self.policy_overrides);
        let monthly_included = plan["entitlements"]["credit.monthlyIncluded"].as_u64().unwrap_or(0);
        let daily_limit = plan["entitlements"]["credit.dailyLimit"].as_u64().unwrap_or(0);
        self.ensure_monthly_membership_credits(user_id, plan_id, monthly_included, now_ms);

        let (amount, _) = estimate_credits(feature, units, &self.policy_overrides)
            .ok_or_else(|| ApiError::bad_request("지원하지 않는 크레딧 기능이에요."))?;
        let idem = bounded_str(idempotency_key, 200);
        if idem.is_empty() {
            return Err(ApiError::bad_request("예약 요청 식별자가 필요해요."));
        }
        let account_id = self.ensure_account(user_id, "studio_credit", now_ms);
        if let Some(existing) = self.reservations.iter().find(|r| r.user_id == user_id && r.idempotency_key == idem) {
            return Ok(existing.clone());
        }

        if plan_id == "free" && is_free_entry_generation_feature(feature) {
            let cooldown_ms = FREE_ENTRY_GENERATION_COOLDOWN_SECS * 1_000;
            if let Some(last) = self
                .reservations
                .iter()
                .filter(|r| r.account_id == account_id && matches!(r.status.as_str(), "reserved" | "captured"))
                .map(|r| r.created_at_ms)
                .max()
            {
                if now_ms.saturating_sub(last) < cooldown_ms {
                    let retry = (cooldown_ms - now_ms.saturating_sub(last)).div_ceil(1_000).max(1);
                    return Err(ApiError::conflict(
                        "studio_credit_generation_cooldown",
                        "무료 생성은 짧은 간격을 두고 이어갈 수 있어요. 잠시 후 다시 시도해 주세요.",
                        Some(json!({ "cooldownSeconds": FREE_ENTRY_GENERATION_COOLDOWN_SECS, "retryAfterSeconds": retry })),
                    ));
                }
            }
        }

        if daily_limit > 0 {
            let (_, day_start, day_end) = kst_day_bounds(now_ms);
            let refunded_refs: std::collections::HashSet<&str> = self
                .ledger_entries
                .iter()
                .filter(|e| e.account_id == account_id && e.entry_type == "refund")
                .filter_map(|e| e.reference_key.as_deref())
                .collect();
            let used: u64 = self
                .reservations
                .iter()
                .filter(|r| {
                    r.account_id == account_id
                        && r.created_at_ms >= day_start
                        && r.created_at_ms < day_end
                        && !refunded_refs.contains(r.id.as_str())
                })
                .map(|r| match r.status.as_str() { "reserved" => r.requested_amount, "captured" => r.captured_amount, _ => 0 })
                .fold(0, u64::saturating_add);
            if used.saturating_add(amount) > daily_limit {
                return Err(ApiError::conflict(
                    "studio_credit_daily_limit_exceeded",
                    "오늘 사용할 수 있는 Studio Credit 한도를 초과했어요.",
                    Some(json!({
                        "dailyLimit": daily_limit, "used": used, "requested": amount,
                        "remaining": daily_limit.saturating_sub(used), "nextResetAt": format_iso8601_utc(day_end),
                    })),
                ));
            }
        }

        let res_expires_at = now_ms.saturating_add(RESERVATION_TTL_MS);
        let indices = self.sorted_spendable_lot_indices(&account_id, res_expires_at);
        let allocatable: u64 = indices.iter().map(|&i| self.lots[i].remaining_amount).fold(0, u64::saturating_add);
        let acc_key = account_map_key(user_id, "studio_credit");
        let acc_avail = self.accounts.get(&acc_key).map_or(0, |a| a.available_amount);
        if allocatable < amount || acc_avail < amount {
            return Err(ApiError::conflict(
                "wallet_balance_insufficient",
                "사용 가능한 잔액이 부족해요.",
                Some(json!({ "asset": "studio_credit", "required": amount, "available": allocatable.min(acc_avail) })),
            ));
        }

        let reservation_id = random_uuid_v4();
        let mut remaining = amount;
        let mut allocations = Vec::new();
        for idx in indices {
            if remaining == 0 {
                break;
            }
            let take = remaining.min(self.lots[idx].remaining_amount);
            self.lots[idx].remaining_amount -= take;
            self.lots[idx].reserved_amount = self.lots[idx].reserved_amount.saturating_add(take);
            allocations.push(WalletReservationAllocationRecord {
                id: random_uuid_v4(),
                lot_id: self.lots[idx].id.clone(),
                allocated_amount: take,
                captured_amount: 0,
            });
            remaining -= take;
        }
        if let Some(acc) = self.accounts.get_mut(&acc_key) {
            acc.available_amount -= amount;
            acc.reserved_amount = acc.reserved_amount.saturating_add(amount);
            acc.updated_at_ms = now_ms;
        }
        let record = WalletReservationRecord {
            id: reservation_id.clone(),
            account_id: account_id.clone(),
            user_id: user_id.to_string(),
            feature_key: Some(feature.to_string()),
            requested_amount: amount,
            captured_amount: 0,
            idempotency_key: idem.clone(),
            status: "reserved".to_string(),
            expires_at_ms: res_expires_at,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
            metadata: metadata.clone(),
            allocations,
        };
        self.reservations.push(record.clone());
        self.record_ledger(
            account_id,
            user_id.to_string(),
            "studio_credit".to_string(),
            None,
            Some(reservation_id),
            "reserve",
            amount,
            -(amount as i64),
            amount as i64,
            feature.to_string(),
            Some(feature.to_string()),
            format!("reserve:{idem}"),
            metadata,
            now_ms,
        );
        Ok(record)
    }

    pub(crate) fn settle_reservation(
        &mut self,
        reservation_id: &str,
        actual_amount: Option<u64>,
        intent: &str,
        now_ms: u64,
    ) -> Result<WalletReservationRecord, ApiError> {
        let rid = bounded_str(reservation_id, 120);
        if rid.is_empty() {
            return Err(ApiError::bad_request("예약 식별자가 필요해요."));
        }
        let Some(pos) = self.reservations.iter().position(|r| r.id == rid) else {
            return Err(ApiError::not_found("크레딧 예약을 찾을 수 없어요."));
        };
        if self.reservations[pos].status != "reserved" {
            return Ok(self.reservations[pos].clone());
        }
        let requested = self.reservations[pos].requested_amount;
        let actual = if intent == "released" { 0 } else { actual_amount.unwrap_or(requested) };
        if actual > requested {
            return Err(ApiError::bad_request("실제 사용 크레딧이 올바르지 않아요."));
        }
        let mut remaining_capture = actual;
        let mut lot_deltas = Vec::with_capacity(self.reservations[pos].allocations.len());
        for alloc in &mut self.reservations[pos].allocations {
            let captured = alloc.allocated_amount.min(remaining_capture);
            alloc.captured_amount = captured;
            lot_deltas.push((alloc.lot_id.clone(), alloc.allocated_amount, alloc.allocated_amount - captured));
            remaining_capture -= captured;
        }
        for (lot_id, allocated, released) in lot_deltas {
            if let Some(lot) = self.lots.iter_mut().find(|l| l.id == lot_id) {
                lot.reserved_amount = lot.reserved_amount.saturating_sub(allocated);
                lot.remaining_amount = lot.remaining_amount.saturating_add(released);
            }
        }
        let released = requested - actual;
        let (user_id, account_id, feature_key) = (
            self.reservations[pos].user_id.clone(),
            self.reservations[pos].account_id.clone(),
            self.reservations[pos].feature_key.clone(),
        );
        if let Some(acc) = self.accounts.get_mut(&account_map_key(&user_id, "studio_credit")) {
            acc.reserved_amount = acc.reserved_amount.saturating_sub(requested);
            acc.available_amount = acc.available_amount.saturating_add(released);
            acc.lifetime_spent = acc.lifetime_spent.saturating_add(actual);
            acc.updated_at_ms = now_ms;
        }
        self.reservations[pos].captured_amount = actual;
        self.reservations[pos].status = if actual > 0 { "captured" } else { "released" }.to_string();
        self.reservations[pos].updated_at_ms = now_ms;
        let settled = self.reservations[pos].clone();

        let reason = feature_key.clone().unwrap_or_else(|| "wallet-reservation".to_string());
        let ref_key = feature_key.unwrap_or_else(|| rid.clone());
        if actual > 0 && released > 0 {
            self.record_ledger(account_id.clone(), user_id.clone(), "studio_credit".into(), None, Some(rid.clone()), "capture", actual, 0, -(actual as i64), reason.clone(), Some(ref_key.clone()), format!("capture:{rid}"), crate::http_types::json_empty_object(), now_ms);
            self.record_ledger(account_id, user_id, "studio_credit".into(), None, Some(rid.clone()), "release", released, released as i64, -(released as i64), reason, Some(ref_key), format!("release:{rid}"), crate::http_types::json_empty_object(), now_ms);
        } else if actual > 0 {
            let idemp = format!("capture:{rid}");
            self.record_ledger(account_id, user_id, "studio_credit".into(), None, Some(rid), "capture", actual, 0, -(actual as i64), reason, Some(ref_key), idemp, crate::http_types::json_empty_object(), now_ms);
        } else if released > 0 {
            let idemp = format!("release:{rid}");
            self.record_ledger(account_id, user_id, "studio_credit".into(), None, Some(rid), "release", released, released as i64, -(released as i64), reason, Some(ref_key), idemp, crate::http_types::json_empty_object(), now_ms);
        }
        Ok(settled)
    }

    pub(crate) fn balance_json(&self, user_id: &str, asset: &str, now_ms: u64) -> Value {
        let acc = self.accounts.get(&account_map_key(user_id, asset));
        let mut by_source_map: BTreeMap<&str, u64> = BTreeMap::new();
        for lot in &self.lots {
            if lot.user_id == user_id && lot.asset == asset && lot.expires_at_ms.is_none_or(|e| e > now_ms) {
                *by_source_map.entry(lot.source.as_str()).or_default() += lot.remaining_amount;
            }
        }
        let by_source: Map<String, Value> = by_source_map.into_iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
        json!({
            "available": acc.map_or(0, |a| a.available_amount),
            "reserved": acc.map_or(0, |a| a.reserved_amount),
            "lifetimeGranted": acc.map_or(0, |a| a.lifetime_granted),
            "lifetimeSpent": acc.map_or(0, |a| a.lifetime_spent),
            "bySource": Value::Object(by_source),
        })
    }

    pub(crate) fn compute_overview(
        &mut self,
        user_id: &str,
        user_created_at_ms: Option<u64>,
        verified_creator: bool,
        published_works: u64,
        now_ms: u64,
    ) -> Value {
        self.ensure_beta_founder_promotion(user_id, user_created_at_ms, now_ms);
        let plan_id = self.resolve_membership_plan(user_id, now_ms);
        self.release_expired_reservations(user_id, now_ms);
        self.expire_available_lots(user_id, now_ms);
        let plan = effective_plan_policy_json(plan_id, &self.policy_overrides);
        let monthly_included = plan["entitlements"]["credit.monthlyIncluded"].as_u64().unwrap_or(0);
        let daily_limit = plan["entitlements"]["credit.dailyLimit"].as_u64().unwrap_or(0);
        self.ensure_monthly_membership_credits(user_id, plan_id, monthly_included, now_ms);

        self.member_levels
            .entry(user_id.to_string())
            .or_insert_with(|| MemberLevelRecord {
                user_id: user_id.to_string(),
                creator_level: "new".to_string(),
                trust_level: "new".to_string(),
                seller_level: "none".to_string(),
                trust_score: 0,
                updated_by: None,
                updated_at_ms: now_ms,
            });
        let level = &self.member_levels[user_id];

        let mut active_grants: Vec<&MembershipGrantRecord> = self
            .membership_grants
            .iter()
            .filter(|g| g.user_id == user_id && g.status == "active" && g.starts_at_ms <= now_ms && g.ends_at_ms.is_none_or(|e| e > now_ms))
            .collect();
        active_grants.sort_by_key(|g| std::cmp::Reverse(g.starts_at_ms));
        let grants_json: Vec<Value> = active_grants
            .into_iter()
            .map(|g| json!({
                "id": g.id, "planId": g.plan_id, "source": g.source, "grantKey": g.grant_key,
                "sourceRef": g.source_ref, "startsAt": format_iso8601_utc(g.starts_at_ms),
                "endsAt": g.ends_at_ms.map(format_iso8601_utc), "autoRenew": g.auto_renew,
            }))
            .collect();

        let (_, day_start, day_end) = kst_day_bounds(now_ms);
        let (_, _, month_end) = kst_month_bounds(now_ms);
        let credit_acc_id = self.accounts.get(&account_map_key(user_id, "studio_credit")).map(|a| a.id.as_str());
        let spent_today: u64 = credit_acc_id.map_or(0, |acc_id| {
            self.reservations
                .iter()
                .filter(|r| r.user_id == user_id && r.account_id == acc_id && r.created_at_ms >= day_start && r.created_at_ms < day_end)
                .map(|r| match r.status.as_str() { "reserved" => r.requested_amount, "captured" => r.captured_amount, _ => 0 })
                .fold(0, u64::saturating_add)
        });

        let activity_points: u64 = self
            .lots
            .iter()
            .filter(|l| l.user_id == user_id && l.asset == PUBLIC_WALLET_ASSET && l.source.starts_with("activity:"))
            .map(|l| l.granted_amount)
            .fold(0, u64::saturating_add);
        let auto_level = automatic_creator_level(verified_creator, published_works, activity_points);
        let manually_managed = level.updated_by.is_some() || level.creator_level == "partner";
        let effective_level = if manually_managed { level.creator_level.as_str() } else { auto_level };

        let mut ledger_idx: Vec<usize> = self.ledger_entries.iter().enumerate().filter(|(_, e)| e.user_id == user_id).map(|(i, _)| i).collect();
        ledger_idx.sort_by(|&a, &b| self.ledger_entries[b].created_at_ms.cmp(&self.ledger_entries[a].created_at_ms).then_with(|| b.cmp(&a)));
        let recent_ledger: Vec<Value> = ledger_idx
            .into_iter()
            .take(100)
            .map(|i| {
                let e = &self.ledger_entries[i];
                json!({
                    "asset": e.asset, "id": e.id, "entryType": e.entry_type, "amount": e.amount,
                    "deltaAvailable": e.delta_available, "deltaReserved": e.delta_reserved,
                    "reason": e.reason, "referenceKey": e.reference_key, "createdAt": format_iso8601_utc(e.created_at_ms),
                })
            })
            .collect();

        json!({
            "membership": { "planId": plan_id, "plan": plan, "grants": grants_json },
            "economy": economy_policy_json(),
            "wallet": {
                "points": self.balance_json(user_id, PUBLIC_WALLET_ASSET, now_ms),
                "studioCredits": self.balance_json(user_id, "studio_credit", now_ms),
            },
            "creditCycle": {
                "monthlyIncluded": monthly_included, "dailyLimit": daily_limit,
                "spentToday": spent_today, "remainingToday": daily_limit.saturating_sub(spent_today),
                "monthlyResetsAt": format_iso8601_utc(month_end), "dailyResetsAt": format_iso8601_utc(day_end),
            },
            "levels": {
                "creatorLevel": effective_level, "trustLevel": level.trust_level,
                "sellerLevel": level.seller_level, "trustScore": level.trust_score,
                "updatedBy": level.updated_by, "updatedAt": format_iso8601_utc(level.updated_at_ms),
            },
            "creatorProgress": {
                "metrics": { "verifiedCreator": verified_creator, "publishedWorks": published_works, "activityPoints": activity_points },
                "automaticLevel": auto_level, "effectiveLevel": effective_level, "manuallyManaged": manually_managed,
            },
            "recentLedger": recent_ledger,
        })
    }
}
