//! 원자적 펜스 리스(Fenced Lease)·멱등 영수증·보수적 토큰 예약 정산 상태 머신.
//!
//! - `studio-ai.service.ts`의 사용자당 동시 1건 제한, `Idempotency-Key` 재전송 차단(`Admitted` /
//!   `Sent` / `Ambiguous` / `Succeeded`), 보수적 최대 토큰 선예약 후 실사용량 차액 환급 계약을
//!   락 경합 최소화된 인메모리 원자 구조로 수행한다.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReceiptState {
    Admitted,
    Sent,
    Ambiguous,
    Succeeded,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum AdmissionReject {
    UserBusyActiveLease,
    IdempotencyInFlight,
    IdempotencyPayloadMismatch,
    IdempotencyAmbiguousNoRetry,
    IdempotencyAlreadyCompleted,
    DailyTokenQuotaExhausted {
        remaining_tokens: u64,
        requested_reserve: u64,
    },
    InvalidFenceToken,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct FencedAdmissionTicket {
    pub fence: u64,
    pub reserved_tokens: u32,
}

#[derive(Debug, Clone)]
struct ReceiptRecord {
    request_hash: u64,
    state: ReceiptState,
}

#[derive(Debug)]
pub struct AtomicQuotaFenceGate {
    next_fence: u64,
    user_daily_token_limit: u64,
    global_daily_token_limit: u64,
    global_tokens_used: u64,
    active_leases: HashMap<String, u64>,
    user_tokens_used: HashMap<String, u64>,
    receipts: HashMap<String, HashMap<String, ReceiptRecord>>,
}

impl AtomicQuotaFenceGate {
    pub fn new(user_daily_token_limit: u64, global_daily_token_limit: u64) -> Self {
        Self {
            next_fence: 1,
            user_daily_token_limit,
            global_daily_token_limit,
            global_tokens_used: 0,
            active_leases: HashMap::new(),
            user_tokens_used: HashMap::new(),
            receipts: HashMap::new(),
        }
    }

    pub fn global_tokens_used(&self) -> u64 {
        self.global_tokens_used
    }

    pub fn user_tokens_used(&self, user_id: &str) -> u64 {
        self.user_tokens_used.get(user_id).copied().unwrap_or(0)
    }

    /// 1단계: 동시 실행 리스 + 멱등 영수증 검사 + 보수적 토큰 상한 선예약.
    pub fn acquire_and_reserve(
        &mut self,
        user_id: &str,
        idempotency_key: &str,
        request_hash: u64,
        reserved_tokens: u32,
    ) -> Result<FencedAdmissionTicket, AdmissionReject> {
        if let Some(existing) = self
            .receipts
            .get(user_id)
            .and_then(|user_map| user_map.get(idempotency_key))
        {
            if existing.request_hash != request_hash {
                return Err(AdmissionReject::IdempotencyPayloadMismatch);
            }
            return Err(match existing.state {
                ReceiptState::Admitted | ReceiptState::Sent => AdmissionReject::IdempotencyInFlight,
                ReceiptState::Ambiguous => AdmissionReject::IdempotencyAmbiguousNoRetry,
                ReceiptState::Succeeded => AdmissionReject::IdempotencyAlreadyCompleted,
            });
        }

        if self.active_leases.contains_key(user_id) {
            return Err(AdmissionReject::UserBusyActiveLease);
        }

        let reserve_u64 = u64::from(reserved_tokens);
        let user_used = self.user_tokens_used(user_id);
        let user_rem = self.user_daily_token_limit.saturating_sub(user_used);
        let global_rem = self
            .global_daily_token_limit
            .saturating_sub(self.global_tokens_used);
        let effective_rem = user_rem.min(global_rem);

        if reserve_u64 > effective_rem {
            return Err(AdmissionReject::DailyTokenQuotaExhausted {
                remaining_tokens: effective_rem,
                requested_reserve: reserve_u64,
            });
        }

        let fence = self.next_fence;
        self.next_fence += 1;

        self.global_tokens_used += reserve_u64;
        if let Some(used) = self.user_tokens_used.get_mut(user_id) {
            *used += reserve_u64;
        } else {
            self.user_tokens_used
                .insert(user_id.to_string(), reserve_u64);
        }
        self.active_leases.insert(user_id.to_string(), fence);
        let record = ReceiptRecord {
            request_hash,
            state: ReceiptState::Admitted,
        };
        if let Some(user_map) = self.receipts.get_mut(user_id) {
            user_map.insert(idempotency_key.to_string(), record);
        } else {
            let mut user_map = HashMap::with_capacity(4);
            user_map.insert(idempotency_key.to_string(), record);
            self.receipts.insert(user_id.to_string(), user_map);
        }

        Ok(FencedAdmissionTicket {
            fence,
            reserved_tokens,
        })
    }

    /// 2단계: 외부 공급자 소켓 송신 직전 `Sent` 상태로 승격.
    pub fn mark_sent(
        &mut self,
        user_id: &str,
        idempotency_key: &str,
        fence: u64,
    ) -> Result<(), AdmissionReject> {
        if self.active_leases.get(user_id).copied() != Some(fence) {
            return Err(AdmissionReject::InvalidFenceToken);
        }
        if let Some(rec) = self
            .receipts
            .get_mut(user_id)
            .and_then(|user_map| user_map.get_mut(idempotency_key))
        {
            rec.state = ReceiptState::Sent;
        }
        Ok(())
    }

    /// 3단계: 완료·추론 전 거절·모호한 네트워크 종료에 따라 예약 토큰을 정산하고 리스를 해제한다.
    pub fn settle_and_release(
        &mut self,
        user_id: &str,
        idempotency_key: &str,
        ticket: FencedAdmissionTicket,
        actual_tokens: Option<u32>,
        final_state: Option<ReceiptState>,
    ) -> Result<u64, AdmissionReject> {
        if self.active_leases.get(user_id).copied() != Some(ticket.fence) {
            return Err(AdmissionReject::InvalidFenceToken);
        }
        self.active_leases.remove(user_id);

        let reserved = u64::from(ticket.reserved_tokens);
        // `Ambiguous`(송신 후 응답 단절)는 과금 누수 방지를 위해 보수적 예약량을 그대로 유지한다.
        let charged = match final_state {
            None => 0,
            Some(ReceiptState::Ambiguous) => actual_tokens.map(u64::from).unwrap_or(reserved),
            Some(_) => u64::from(actual_tokens.unwrap_or(ticket.reserved_tokens)),
        };

        if charged < reserved {
            let refund = reserved - charged;
            self.global_tokens_used = self.global_tokens_used.saturating_sub(refund);
            if let Some(u) = self.user_tokens_used.get_mut(user_id) {
                *u = u.saturating_sub(refund);
            }
        } else if charged > reserved {
            let extra = charged - reserved;
            self.global_tokens_used = self.global_tokens_used.saturating_add(extra);
            *self
                .user_tokens_used
                .entry(user_id.to_string())
                .or_insert(0) += extra;
        }

        match final_state {
            Some(state) => {
                if let Some(rec) = self
                    .receipts
                    .get_mut(user_id)
                    .and_then(|user_map| user_map.get_mut(idempotency_key))
                {
                    rec.state = state;
                }
            }
            None => {
                // 추론 전 확정 거절(`safe_rejection`)은 재시도를 허용하도록 영수증을 회수한다.
                let mut remove_user = false;
                if let Some(user_map) = self.receipts.get_mut(user_id) {
                    user_map.remove(idempotency_key);
                    remove_user = user_map.is_empty();
                }
                if remove_user {
                    self.receipts.remove(user_id);
                }
            }
        }

        Ok(charged)
    }
}
