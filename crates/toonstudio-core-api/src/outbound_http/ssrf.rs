//! URL 파싱 및 SSRF 방어 정책 (사설·루프백·링크로컬·CGNAT·NAT64 차단).

use super::OutboundError;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, ToSocketAddrs};
use url::{Host, Url};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TrustedOrigin {
    pub is_https: bool,
    pub host: String,
    pub port: u16,
}

#[derive(Debug, Clone, Default)]
pub(crate) struct SsrfPolicy {
    trusted_origins: Vec<TrustedOrigin>,
    #[cfg(test)]
    allow_loopback_for_tests: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct ParsedTarget {
    pub is_https: bool,
    pub host: String,
    pub host_header: String,
    pub port: u16,
    pub request_target: String,
    pub literal_ip: Option<IpAddr>,
}

impl SsrfPolicy {
    pub fn strict() -> Self {
        Self::default()
    }

    pub fn with_trusted_urls<'a>(urls: impl IntoIterator<Item = &'a str>) -> Self {
        let mut trusted_origins = Vec::new();
        for raw in urls {
            if let Ok(parsed) = parse_origin_only(raw) {
                if !trusted_origins.contains(&parsed) {
                    trusted_origins.push(parsed);
                }
            }
        }
        Self {
            trusted_origins,
            #[cfg(test)]
            allow_loopback_for_tests: false,
        }
    }

    #[cfg(test)]
    pub fn allow_loopback_for_tests() -> Self {
        Self {
            trusted_origins: Vec::new(),
            allow_loopback_for_tests: true,
        }
    }

    pub fn is_trusted(&self, target: &ParsedTarget) -> bool {
        #[cfg(test)]
        if self.allow_loopback_for_tests && target.is_loopback_target() {
            return true;
        }
        self.trusted_origins.iter().any(|o| {
            o.is_https == target.is_https
                && o.port == target.port
                && o.host.eq_ignore_ascii_case(&target.host)
        })
    }

    pub fn resolve_and_validate(
        &self,
        target: &ParsedTarget,
    ) -> Result<Vec<SocketAddr>, OutboundError> {
        let trusted = self.is_trusted(target);
        if !trusted && is_forbidden_hostname(&target.host) {
            return Err(OutboundError::InvalidUrl("forbidden internal hostname"));
        }
        if let Some(ip) = target.literal_ip {
            if !trusted && is_forbidden_ip(ip) {
                return Err(OutboundError::InvalidUrl("forbidden internal ip address"));
            }
            return Ok(vec![SocketAddr::new(ip, target.port)]);
        }

        let resolved: Vec<SocketAddr> = (target.host.as_str(), target.port)
            .to_socket_addrs()
            .map_err(|_| OutboundError::Network)?
            .collect();
        if resolved.is_empty() {
            return Err(OutboundError::Network);
        }
        if !trusted && resolved.iter().any(|addr| is_forbidden_ip(addr.ip())) {
            return Err(OutboundError::InvalidUrl(
                "dns resolved to forbidden internal ip",
            ));
        }
        Ok(resolved)
    }
}

impl ParsedTarget {
    #[cfg(test)]
    fn is_loopback_target(&self) -> bool {
        self.host.eq_ignore_ascii_case("localhost")
            || self.literal_ip.is_some_and(|ip| ip.is_loopback())
    }
}

pub(crate) fn has_ctl(s: &str) -> bool {
    s.bytes().any(|b| b < 0x20 || b == 0x7f)
}

pub(crate) fn validate_method(method: &str) -> Result<(), OutboundError> {
    if method.is_empty()
        || has_ctl(method)
        || !method
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err(OutboundError::InvalidUrl("invalid method"));
    }
    Ok(())
}

pub(crate) fn parse_and_validate_url(raw_url: &str) -> Result<ParsedTarget, OutboundError> {
    if has_ctl(raw_url) || raw_url.is_empty() {
        return Err(OutboundError::InvalidUrl("control character in request"));
    }
    let url = Url::parse(raw_url).map_err(|_| OutboundError::InvalidUrl("malformed url"))?;
    let (is_https, default_port) = match url.scheme() {
        "http" => (false, 80),
        "https" => (true, 443),
        _ => return Err(OutboundError::InvalidUrl("unsupported scheme")),
    };
    if !url.username().is_empty() || url.password().is_some() {
        return Err(OutboundError::InvalidUrl("userinfo not permitted"));
    }
    let Some(host_val) = url.host() else {
        return Err(OutboundError::InvalidUrl("missing host"));
    };
    let (host, literal_ip, authority_host) = match host_val {
        Host::Domain(dom) => {
            if dom.is_empty() || has_ctl(dom) {
                return Err(OutboundError::InvalidUrl("invalid host"));
            }
            let normalized = dom.trim_end_matches('.').to_ascii_lowercase();
            (normalized.clone(), None, normalized)
        }
        Host::Ipv4(ip) => (ip.to_string(), Some(IpAddr::V4(ip)), ip.to_string()),
        Host::Ipv6(ip) => {
            let s = ip.to_string();
            (s.clone(), Some(IpAddr::V6(ip)), format!("[{s}]"))
        }
    };
    let port = url
        .port_or_known_default()
        .ok_or(OutboundError::InvalidUrl("missing port"))?;
    let host_header = if url.port().is_some() && port != default_port {
        format!("{authority_host}:{port}")
    } else {
        authority_host
    };
    let request_target = match url.query() {
        Some(q) => format!("{}?{}", url.path(), q),
        None => url.path().to_string(),
    };
    if request_target.bytes().any(|b| b <= 0x20 || b == 0x7f) {
        return Err(OutboundError::InvalidUrl("invalid request target"));
    }
    Ok(ParsedTarget {
        is_https,
        host,
        host_header,
        port,
        request_target,
        literal_ip,
    })
}

fn parse_origin_only(raw_url: &str) -> Result<TrustedOrigin, OutboundError> {
    let parsed = parse_and_validate_url(raw_url)?;
    Ok(TrustedOrigin {
        is_https: parsed.is_https,
        host: parsed.host,
        port: parsed.port,
    })
}

pub(crate) fn is_forbidden_hostname(host: &str) -> bool {
    let lower = host.trim_end_matches('.').to_ascii_lowercase();
    lower == "localhost"
        || lower.ends_with(".localhost")
        || lower.ends_with(".local")
        || lower.ends_with(".internal")
        || lower.ends_with(".localdomain")
        || lower == "ip6-localhost"
        || lower == "ip6-loopback"
        || lower == "metadata.google.internal"
        || lower == "metadata.goog"
}

pub(crate) fn is_forbidden_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_forbidden_ipv4(v4),
        IpAddr::V6(v6) => is_forbidden_ipv6(v6),
    }
}

pub(crate) fn is_forbidden_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_unspecified()
        || ip.is_multicast()
        || o[0] == 0
        || (o[0] == 100 && (o[1] & 0b1100_0000) == 64)
        || (o[0] == 192 && o[1] == 0 && o[2] == 0)
        || (o[0] == 198 && (o[1] == 18 || o[1] == 19))
        || o[0] >= 240
}

pub(crate) fn is_forbidden_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        || ip.is_unique_local()
        || ip.is_unicast_link_local()
    {
        return true;
    }
    if let Some(v4) = ip.to_ipv4() {
        return is_forbidden_ipv4(v4);
    }
    let s = ip.segments();
    // NAT64 (64:ff9b::/96, 64:ff9b:1::/48)
    if s[0] == 0x0064 && s[1] == 0xff9b {
        return true;
    }
    // Discard 100::/64, Docs 2001:db8::/32, Teredo 2001::/32, Site-local deprecated fec0::/10
    if (s[0] == 0x0100 && s[1] == 0 && s[2] == 0 && s[3] == 0)
        || (s[0] == 0x2001 && (s[1] == 0x0db8 || s[1] == 0))
        || (s[0] & 0xffc0) == 0xfec0
    {
        return true;
    }
    // 6to4 2002::/16 carrying internal IPv4
    if s[0] == 0x2002 {
        let embedded = Ipv4Addr::new(
            (s[1] >> 8) as u8,
            (s[1] & 0xff) as u8,
            (s[2] >> 8) as u8,
            (s[2] & 0xff) as u8,
        );
        return is_forbidden_ipv4(embedded);
    }
    false
}
