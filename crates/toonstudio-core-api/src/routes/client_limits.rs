use super::CoreState;
use crate::{
    crypto::unix_timestamp_ms,
    http_types::HttpRequest,
    security_middleware::{database_unavailable_503, ApiError},
};
use serde_json::json;
use std::{
    collections::{HashMap, HashSet},
    net::IpAddr,
    sync::Mutex,
};
#[derive(Default)]
pub(in crate::routes) struct ClientLimits(Mutex<HashMap<Option<IpAddr>, (u64, u8)>>);
fn ip(s: &str) -> Option<IpAddr> {
    s.trim()
        .parse::<IpAddr>()
        .ok()
        .map(|addr| addr.to_canonical())
}
// 에지 인증을 통과했거나 직접 연결한 프록시가 허용 목록에 있을 때만 전달 주소를 신뢰한다.
fn forwarded(req: &HttpRequest, state: &CoreState, peer: Option<IpAddr>) -> Option<IpAddr> {
    let env = |k| std::env::var(k).unwrap_or_default();
    if state.config.edge_origin_secret.is_some() && env("AUTH_EDGE_CLIENT_IP_ENABLED") == "true" {
        if let Some(addr) = req.single_header("x-toonstudio-client-ip").and_then(ip) {
            return Some(addr);
        }
    }
    if env("AUTH_TRUSTED_PROXY_ENABLED") != "true" {
        return None;
    }
    let trusted = env("AUTH_TRUSTED_PROXY_IPS")
        .split(',')
        .map(ip)
        .collect::<Option<HashSet<_>>>()?;
    if !trusted.contains(&peer?.to_canonical()) {
        return None;
    }
    let header = env("AUTH_TRUSTED_CLIENT_IP_HEADER");
    let raw = req.single_header(&header)?;
    match header.as_str() {
        "cf-connecting-ip" | "x-real-ip" => ip(raw),
        "x-forwarded-for" => {
            let limit = std::env::var("AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS")
                .unwrap_or_else(|_| "8".into())
                .parse::<usize>()
                .ok()?;
            if !(1..=32).contains(&limit) || raw.split(',').count() > limit {
                return None;
            }
            let hops = raw.split(',').map(ip).collect::<Option<Vec<_>>>()?;
            hops.iter()
                .rev()
                .find(|x| !trusted.contains(x))
                .or(hops.first())
                .copied()
        }
        _ => None,
    }
}

impl ClientLimits {
    pub(super) fn check(
        &self,
        req: &HttpRequest,
        state: &CoreState,
        peer: Option<IpAddr>,
        limit: u8,
        ms: u64,
    ) -> Result<(), ApiError> {
        let addr = forwarded(req, state, peer).or(peer);
        let now = unix_timestamp_ms();
        let mut limits = self
            .0
            .lock()
            .map_err(|_| database_unavailable_503("client.limit"))?;
        let reject = |retry: u64| {
            ApiError::new(
                429,
                json!({"code":"rate_limited","message":"요청이 너무 많아요. 잠시 후 다시 시도해 주세요.","retryAfterSeconds":retry}),
            )
        };
        if limits.len() >= 5000 {
            limits.retain(|_, (until, _)| *until > now);
            if limits.len() >= 5000 && !limits.contains_key(&addr) {
                return Err(reject(ms.div_ceil(1000)));
            }
        }
        let window = limits.entry(addr).or_default();
        if window.0 <= now {
            *window = (now + ms, 0)
        }
        if window.1 >= limit {
            return Err(reject((window.0 - now).div_ceil(1000)));
        }
        window.1 += 1;
        Ok(())
    }
}
