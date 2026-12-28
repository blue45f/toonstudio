#![forbid(unsafe_code)]
//! 외부 참고 이미지 SSRF 차단, 엄격 URL 파싱, DNS 고정(TOCTOU 방지) HTTP/HTTPS 전송 계층 (`studio-remote-reference-image.network.ts` 동치).

use std::collections::HashSet;
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::{Arc, OnceLock};
use std::time::Instant;

use bytes::Bytes;
use rustls::ClientConfig;
use url::{Host, Url};

use crate::outbound_http::{
    build_default_tls_client_config, execute_pinned_get, has_ctl, is_forbidden_hostname,
    is_forbidden_ip, parse_and_validate_url, PinnedGetError,
};

pub const MAX_URL_LENGTH_UTF16: usize = 2_048;
pub const MAX_RESPONSE_HEADER_BYTES: usize = 16 * 1_024;
pub const MAX_DNS_ANSWERS: usize = 64;

const FORBIDDEN_HOSTNAME_SUFFIXES: &[&str] = &[
    ".internal",
    ".localhost",
    ".local",
    ".localdomain",
    ".home",
    ".lan",
    ".test",
    ".invalid",
    ".example",
];

const FORBIDDEN_METADATA_HOSTNAMES: &[&str] = &[
    "metadata.google.internal",
    "metadata.google",
    "metadata.azure.internal",
    "instance-data.ec2.internal",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NetworkPolicyError {
    InvalidUrl(&'static str),
    ForbiddenHostname,
    ForbiddenAddress,
    HttpsDowngrade,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NetworkFetchError {
    Policy(NetworkPolicyError),
    DnsFailed,
    DnsAnswerInvalid,
    Timeout,
    HeaderTooLarge,
    BodyTooLarge,
    RequestFailed,
    AmbiguousResponseHeader,
    InvalidContentLength,
    ContentLengthMismatch,
    EmptyResponse,
    RedirectLoop,
    TooManyRedirects,
    RedirectWithoutLocation,
    InvalidRedirect,
    UpstreamStatus,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReferenceHttpResponse {
    pub status_code: u16,
    pub headers: Vec<(String, String)>,
    pub body: Bytes,
}

pub trait ReferenceDnsResolver: Send + Sync {
    fn resolve(&self, hostname: &str) -> Result<Vec<IpAddr>, NetworkFetchError>;
}

pub type BodyReadCheck<'a> = dyn FnMut(u16, &[(String, String)]) -> bool + 'a;

pub trait ReferenceHttpRequester: Send + Sync {
    fn get_pinned(
        &self,
        url: &Url,
        pinned_ip: IpAddr,
        deadline: Instant,
        max_body_bytes: usize,
        should_read_body: &mut BodyReadCheck<'_>,
    ) -> Result<ReferenceHttpResponse, NetworkFetchError>;
}

fn unbracket_hostname(host: &str) -> &str {
    host.strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(host)
}

fn normalized_hostname(url: &Url) -> String {
    let raw = url.host_str().unwrap_or("");
    unbracket_hostname(raw).trim_end_matches('.').to_ascii_lowercase()
}

/// `outbound_http::ssrf::is_forbidden_ip`에 `studio-remote-reference-image.network.ts`의 추가 차단 대역을 합성한다.
pub fn is_public_reference_address(ip: IpAddr) -> bool {
    if is_forbidden_ip(ip) {
        return false;
    }
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            // 192.88.99.0/24 (6to4 relay anycast, RFC 7526)
            !(o[0] == 192 && o[1] == 88 && o[2] == 99)
        }
        IpAddr::V6(v6) => {
            let s = v6.segments();
            // ::/96 (unspecified/loopback/IPv4-compatible), ::ffff:0:0/96 (ALL IPv4-mapped)
            if s[0] == 0 && s[1] == 0 && s[2] == 0 && s[3] == 0 && s[4] == 0 {
                return false;
            }
            // NAT64: 64:ff9b::/96, 64:ff9b:1::/48
            if s[0] == 0x0064 && s[1] == 0xff9b {
                return false;
            }
            // IETF protocol assignments 2001::/23
            if s[0] == 0x2001 && (s[1] & 0xfe00) == 0 {
                return false;
            }
            // ALL 6to4 2002::/16 (strict parity with network.ts)
            if s[0] == 0x2002 {
                return false;
            }
            // RFC 9637 documentation space 3fff::/20
            if s[0] == 0x3fff && (s[1] & 0xf000) == 0 {
                return false;
            }
            true
        }
    }
}

pub fn parse_reference_url(raw: &str) -> Result<Url, NetworkPolicyError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.encode_utf16().count() > MAX_URL_LENGTH_UTF16 {
        return Err(NetworkPolicyError::InvalidUrl("invalid_url_length"));
    }
    if trimmed
        .chars()
        .any(|c| u32::from(c) <= 0x20 || u32::from(c) == 0x7f)
    {
        return Err(NetworkPolicyError::InvalidUrl("invalid_url_chars"));
    }
    if trimmed.contains('\\') {
        return Err(NetworkPolicyError::InvalidUrl("invalid_url_backslash"));
    }
    let parsed =
        Url::parse(trimmed).map_err(|_| NetworkPolicyError::InvalidUrl("invalid_url_syntax"))?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err(NetworkPolicyError::InvalidUrl("invalid_url_scheme")),
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(NetworkPolicyError::InvalidUrl("invalid_url_userinfo"));
    }
    if parsed.fragment().is_some() {
        return Err(NetworkPolicyError::InvalidUrl("invalid_url_fragment"));
    }
    // WHATWG URL 파서는 명시된 :80/:443을 None으로 정규화하므로 Some(_)은 모두 비표준 포트다.
    if parsed.port().is_some() {
        return Err(NetworkPolicyError::InvalidUrl("invalid_url_port"));
    }
    let host = normalized_hostname(&parsed);
    if host.is_empty() || host.len() > 253 || has_ctl(&host) {
        return Err(NetworkPolicyError::InvalidUrl("invalid_url_host"));
    }
    Ok(parsed)
}

fn is_forbidden_reference_hostname(host: &str) -> bool {
    is_forbidden_hostname(host)
        || FORBIDDEN_METADATA_HOSTNAMES.contains(&host)
        || FORBIDDEN_HOSTNAME_SUFFIXES.iter().any(|suf| host.ends_with(suf))
}

/// DNS 응답에 사설·예약 주소가 하나라도 섞여 있으면 전체 응답을 거부해 split-horizon/리바인딩을 차단한다.
pub fn resolve_reference_endpoint(
    url: &Url,
    resolver: &dyn ReferenceDnsResolver,
) -> Result<IpAddr, NetworkFetchError> {
    let host = normalized_hostname(url);
    if host.is_empty() || is_forbidden_reference_hostname(&host) {
        return Err(NetworkFetchError::Policy(NetworkPolicyError::ForbiddenHostname));
    }
    let answers = match url.host() {
        Some(Host::Ipv4(v4)) => vec![IpAddr::V4(v4)],
        Some(Host::Ipv6(v6)) => vec![IpAddr::V6(v6)],
        Some(Host::Domain(_)) => {
            if let Ok(ip) = host.parse::<IpAddr>() {
                vec![ip]
            } else {
                resolver.resolve(&host)?
            }
        }
        None => return Err(NetworkFetchError::Policy(NetworkPolicyError::ForbiddenHostname)),
    };
    if answers.is_empty() || answers.len() > MAX_DNS_ANSWERS {
        return Err(NetworkFetchError::DnsAnswerInvalid);
    }
    let mut seen = HashSet::with_capacity(answers.len());
    let mut first: Option<IpAddr> = None;
    for ip in answers {
        if !is_public_reference_address(ip) {
            return Err(NetworkFetchError::Policy(NetworkPolicyError::ForbiddenAddress));
        }
        if seen.insert(ip) && first.is_none() {
            first = Some(ip);
        }
    }
    first.ok_or(NetworkFetchError::DnsAnswerInvalid)
}

#[derive(Default)]
pub struct SystemReferenceDnsResolver;

impl ReferenceDnsResolver for SystemReferenceDnsResolver {
    fn resolve(&self, hostname: &str) -> Result<Vec<IpAddr>, NetworkFetchError> {
        let addrs = (hostname, 80u16)
            .to_socket_addrs()
            .map_err(|_| NetworkFetchError::DnsFailed)?;
        Ok(addrs.map(|addr| addr.ip()).collect())
    }
}

pub struct SystemReferenceHttpRequester {
    tls_config: OnceLock<Result<Arc<ClientConfig>, ()>>,
}

impl Default for SystemReferenceHttpRequester {
    fn default() -> Self {
        Self {
            tls_config: OnceLock::new(),
        }
    }
}

impl SystemReferenceHttpRequester {
    fn tls(&self) -> Result<&Arc<ClientConfig>, NetworkFetchError> {
        self.tls_config
            .get_or_init(|| build_default_tls_client_config().map_err(|_| ()))
            .as_ref()
            .map_err(|()| NetworkFetchError::RequestFailed)
    }
}

impl ReferenceHttpRequester for SystemReferenceHttpRequester {
    fn get_pinned(
        &self,
        url: &Url,
        pinned_ip: IpAddr,
        deadline: Instant,
        max_body_bytes: usize,
        should_read_body: &mut BodyReadCheck<'_>,
    ) -> Result<ReferenceHttpResponse, NetworkFetchError> {
        let target = parse_and_validate_url(url.as_str())
            .map_err(|_| NetworkFetchError::Policy(NetworkPolicyError::InvalidUrl("invalid_url")))?;
        let pinned_addr = SocketAddr::new(pinned_ip, target.port);
        let tls_config = self.tls()?;
        let headers = vec![
            (
                "Accept".to_string(),
                "image/png,image/jpeg,image/webp,image/gif;q=0.9".to_string(),
            ),
            ("Accept-Encoding".to_string(), "identity".to_string()),
            ("User-Agent".to_string(), "ToonStudio-RemoteReference/1.0".to_string()),
        ];
        let resp = execute_pinned_get(
            &target,
            pinned_addr,
            headers,
            deadline,
            MAX_RESPONSE_HEADER_BYTES,
            max_body_bytes,
            tls_config,
            |status, hdrs| should_read_body(status, hdrs),
        )
        .map_err(|err| match err {
            PinnedGetError::Timeout => NetworkFetchError::Timeout,
            PinnedGetError::HeaderTooLarge => NetworkFetchError::HeaderTooLarge,
            PinnedGetError::BodyTooLarge => NetworkFetchError::BodyTooLarge,
            PinnedGetError::InvalidUrl(_) => {
                NetworkFetchError::Policy(NetworkPolicyError::InvalidUrl("invalid_url"))
            }
            PinnedGetError::Network => NetworkFetchError::RequestFailed,
        })?;
        Ok(ReferenceHttpResponse {
            status_code: resp.status,
            headers: resp.headers,
            body: resp.body,
        })
    }
}
