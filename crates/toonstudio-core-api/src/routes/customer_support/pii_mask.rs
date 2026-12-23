#![forbid(unsafe_code)]
//! 순수 Rust 고객센터 민감정보·비밀키 자동 마스킹(8종: API 키, Bearer, JWT, 주민번호, 카드번호, 이메일, 연락처, 비밀번호).

pub(super) struct MaskSensitiveResult {
    pub masked: String,
    pub pii_masked: bool,
    pub masked_kinds: Vec<String>,
}

fn is_ascii_word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn has_word_boundary_before(bytes: &[u8], idx: usize) -> bool {
    idx == 0 || !is_ascii_word(bytes[idx - 1])
}

fn has_word_boundary_after(bytes: &[u8], end: usize) -> bool {
    end >= bytes.len() || !is_ascii_word(bytes[end])
}

fn is_b64url(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
}

fn is_auth_tok_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'~' | b'+' | b'/' | b'-')
}

fn is_email_local(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'%' | b'+' | b'-')
}

fn is_email_domain(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-')
}

fn scan_replace<F>(input: &str, replacement: &str, mut matcher: F) -> (String, bool)
where
    F: FnMut(&str, usize) -> Option<usize>,
{
    let mut out = String::with_capacity(input.len());
    let mut changed = false;
    let mut i = 0;
    while i < input.len() {
        if let Some(end) = matcher(input, i) {
            out.push_str(replacement);
            changed = true;
            i = end;
        } else {
            let ch = input[i..].chars().next().unwrap_or('\0');
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    (out, changed)
}

fn match_api_key(s: &str, i: usize) -> Option<usize> {
    let b = s.as_bytes();
    if !has_word_boundary_before(b, i) {
        return None;
    }
    let rest = &s[i..];
    if let Some(after_sk) = rest.strip_prefix("sk-") {
        let mut off = i + 3;
        for p in ["proj-", "ant-", "live-", "test-"] {
            if after_sk.starts_with(p) {
                off += p.len();
                break;
            }
        }
        let mut end = off;
        while end < b.len() && is_b64url(b[end]) {
            end += 1;
        }
        while end > off && b[end - 1] == b'-' {
            end -= 1;
        }
        if end.saturating_sub(off) >= 12 && has_word_boundary_after(b, end) {
            return Some(end);
        }
    } else if rest.starts_with("AIza") {
        let off = i + 4;
        let mut end = off;
        while end < b.len() && is_b64url(b[end]) {
            end += 1;
        }
        while end > off && b[end - 1] == b'-' {
            end -= 1;
        }
        if end.saturating_sub(off) >= 20 && has_word_boundary_after(b, end) {
            return Some(end);
        }
    } else if b.len() >= i + 4
        && b[i] == b'g'
        && b[i + 1] == b'h'
        && matches!(b[i + 2], b'p' | b'o' | b'u' | b's' | b'r')
        && b[i + 3] == b'_'
    {
        let off = i + 4;
        let mut end = off;
        while end < b.len() && b[end].is_ascii_alphanumeric() {
            end += 1;
        }
        if end.saturating_sub(off) >= 16 && has_word_boundary_after(b, end) {
            return Some(end);
        }
    } else if b.len() >= i + 5
        && b[i] == b'x'
        && b[i + 1] == b'o'
        && b[i + 2] == b'x'
        && matches!(b[i + 3], b'b' | b'a' | b'p' | b'r' | b's')
        && b[i + 4] == b'-'
    {
        let off = i + 5;
        let mut end = off;
        while end < b.len() && (b[end].is_ascii_alphanumeric() || b[end] == b'-') {
            end += 1;
        }
        while end > off && b[end - 1] == b'-' {
            end -= 1;
        }
        if end.saturating_sub(off) >= 12 && has_word_boundary_after(b, end) {
            return Some(end);
        }
    } else if rest.starts_with("AKIA") && i + 20 <= b.len() {
        let end = i + 20;
        if b[i + 4..end]
            .iter()
            .all(|c| c.is_ascii_digit() || c.is_ascii_uppercase())
            && has_word_boundary_after(b, end)
        {
            return Some(end);
        }
    }
    None
}

fn match_auth_token(s: &str, i: usize) -> Option<usize> {
    let b = s.as_bytes();
    if !has_word_boundary_before(b, i) || i + 6 > b.len() {
        return None;
    }
    if !b[i..i + 6].eq_ignore_ascii_case(b"bearer") {
        return None;
    }
    let mut pos = i + 6;
    let ws_start = pos;
    while pos < s.len() {
        let ch = s[pos..].chars().next()?;
        if ch.is_whitespace() {
            pos += ch.len_utf8();
        } else {
            break;
        }
    }
    if pos == ws_start {
        return None;
    }
    let tok_start = pos;
    while pos < b.len() && is_auth_tok_byte(b[pos]) {
        pos += 1;
    }
    if pos.saturating_sub(tok_start) < 12 {
        return None;
    }
    while pos < b.len() && b[pos] == b'=' {
        pos += 1;
    }
    Some(pos)
}

fn match_jwt_token(s: &str, i: usize) -> Option<usize> {
    let b = s.as_bytes();
    if !has_word_boundary_before(b, i) || !s[i..].starts_with("eyJ") {
        return None;
    }
    let mut pos = i + 3;
    let s1 = pos;
    while pos < b.len() && is_b64url(b[pos]) {
        pos += 1;
    }
    if pos.saturating_sub(s1) < 8 || b.get(pos) != Some(&b'.') {
        return None;
    }
    pos += 1;
    let s2 = pos;
    while pos < b.len() && is_b64url(b[pos]) {
        pos += 1;
    }
    if pos.saturating_sub(s2) < 8 || b.get(pos) != Some(&b'.') {
        return None;
    }
    pos += 1;
    let s3 = pos;
    while pos < b.len() && is_b64url(b[pos]) {
        pos += 1;
    }
    while pos > s3 && b[pos - 1] == b'-' {
        pos -= 1;
    }
    if pos.saturating_sub(s3) >= 8 && has_word_boundary_after(b, pos) {
        return Some(pos);
    }
    None
}

fn match_resident_id(s: &str, i: usize) -> Option<usize> {
    let b = s.as_bytes();
    if !has_word_boundary_before(b, i) || i + 14 > b.len() {
        return None;
    }
    if b[i..i + 6].iter().all(u8::is_ascii_digit)
        && b[i + 6] == b'-'
        && matches!(b[i + 7], b'1'..=b'4')
        && b[i + 8..i + 14].iter().all(u8::is_ascii_digit)
        && has_word_boundary_after(b, i + 14)
    {
        return Some(i + 14);
    }
    None
}

fn match_card_number(s: &str, i: usize) -> Option<usize> {
    let b = s.as_bytes();
    if !has_word_boundary_before(b, i) {
        return None;
    }
    let mut pos = i;
    for group in 0..4 {
        if pos + 4 > b.len() || !b[pos..pos + 4].iter().all(u8::is_ascii_digit) {
            return None;
        }
        pos += 4;
        if group < 3 && pos < s.len() {
            let ch = s[pos..].chars().next()?;
            if ch == '-' || ch.is_whitespace() {
                pos += ch.len_utf8();
            }
        }
    }
    has_word_boundary_after(b, pos).then_some(pos)
}

fn match_email(s: &str, i: usize) -> Option<usize> {
    let b = s.as_bytes();
    if i >= b.len() || !is_email_local(b[i]) {
        return None;
    }
    let boundary_ok = if is_ascii_word(b[i]) {
        has_word_boundary_before(b, i)
    } else {
        i > 0 && is_ascii_word(b[i - 1])
    };
    if !boundary_ok {
        return None;
    }
    let mut pos = i;
    while pos < b.len() && is_email_local(b[pos]) {
        pos += 1;
    }
    if pos == i || b.get(pos) != Some(&b'@') {
        return None;
    }
    pos += 1;
    let domain_start = pos;
    while pos < b.len() && is_email_domain(b[pos]) {
        pos += 1;
    }
    while pos > domain_start && matches!(b[pos - 1], b'.' | b'-') {
        pos -= 1;
    }
    if pos <= domain_start {
        return None;
    }
    let domain = &b[domain_start..pos];
    let dot_rel = domain.iter().rposition(|&c| c == b'.')?;
    if dot_rel == 0 {
        return None;
    }
    let tld = &domain[dot_rel + 1..];
    if tld.len() < 2 || !tld.iter().all(u8::is_ascii_alphabetic) {
        return None;
    }
    has_word_boundary_after(b, pos).then_some(pos)
}

fn match_phone(s: &str, i: usize) -> Option<usize> {
    let b = s.as_bytes();
    if i > 0 && b[i - 1].is_ascii_digit() {
        return None;
    }
    let prefix_len = if i + 3 <= b.len()
        && b[i] == b'0'
        && b[i + 1] == b'1'
        && matches!(b[i + 2], b'0' | b'1' | b'6' | b'7' | b'8' | b'9')
    {
        3
    } else if i + 2 <= b.len() && b[i] == b'0' && b[i + 1] == b'2' {
        2
    } else if i + 3 <= b.len()
        && b[i] == b'0'
        && matches!(b[i + 1], b'3'..=b'6')
        && b[i + 2].is_ascii_digit()
    {
        3
    } else {
        return None;
    };
    let mut pos = i + prefix_len;
    if pos < s.len() {
        let ch = s[pos..].chars().next()?;
        if ch == '-' || ch.is_whitespace() {
            pos += ch.len_utf8();
        }
    }
    for mid_len in [4_usize, 3_usize] {
        if pos + mid_len <= b.len() && b[pos..pos + mid_len].iter().all(u8::is_ascii_digit) {
            let mut p2 = pos + mid_len;
            if p2 < s.len() {
                if let Some(ch) = s[p2..].chars().next() {
                    if ch == '-' || ch.is_whitespace() {
                        p2 += ch.len_utf8();
                    }
                }
            }
            if p2 + 4 <= b.len()
                && b[p2..p2 + 4].iter().all(u8::is_ascii_digit)
                && (p2 + 4 == b.len() || !b[p2 + 4].is_ascii_digit())
            {
                return Some(p2 + 4);
            }
        }
    }
    None
}

fn mask_passwords(input: &str) -> (String, bool) {
    let mut out = String::with_capacity(input.len());
    let mut changed = false;
    let mut i = 0;
    while i < input.len() {
        let rest = &input[i..];
        let kw_len = if rest.starts_with("비밀번호") {
            Some("비밀번호".len())
        } else if rest.starts_with("패스워드") {
            Some("패스워드".len())
        } else if rest.len() >= 8 && rest.as_bytes()[..8].eq_ignore_ascii_case(b"password") {
            Some(8)
        } else if rest.len() >= 6 && rest.as_bytes()[..6].eq_ignore_ascii_case(b"passwd") {
            Some(6)
        } else if rest.len() >= 2 && rest.as_bytes()[..2].eq_ignore_ascii_case(b"pw") {
            Some(2)
        } else {
            None
        };
        if let Some(klen) = kw_len {
            let mut pos = i + klen;
            while pos < input.len() {
                let ch = input[pos..].chars().next().unwrap_or('\0');
                if ch.is_whitespace() {
                    pos += ch.len_utf8();
                } else {
                    break;
                }
            }
            if matches!(input.as_bytes().get(pos), Some(b':' | b'=')) {
                pos += 1;
                while pos < input.len() {
                    let ch = input[pos..].chars().next().unwrap_or('\0');
                    if ch.is_whitespace() {
                        pos += ch.len_utf8();
                    } else {
                        break;
                    }
                }
                let val_start = pos;
                while pos < input.len() {
                    let ch = input[pos..].chars().next().unwrap_or('\0');
                    if ch.is_whitespace() {
                        break;
                    }
                    pos += ch.len_utf8();
                }
                if pos > val_start {
                    out.push_str(&input[i..val_start]);
                    out.push_str("[비밀번호 마스킹됨]");
                    changed = true;
                    i = pos;
                    continue;
                }
            }
        }
        let ch = rest.chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }
    (out, changed)
}

pub(super) fn mask_sensitive_support_text(input: &str) -> MaskSensitiveResult {
    let mut current = input.to_string();
    let mut detected = Vec::new();
    let mut apply = |kind: &str, replacement: &str, matcher: fn(&str, usize) -> Option<usize>| {
        let (next, changed) = scan_replace(&current, replacement, matcher);
        if changed {
            detected.push(kind.to_string());
            current = next;
        }
    };
    apply("api_key", "[비밀키 마스킹됨]", match_api_key);
    apply("auth_token", "Bearer [인증토큰 마스킹됨]", match_auth_token);
    apply("jwt_token", "[인증토큰 마스킹됨]", match_jwt_token);
    apply("resident_id", "[주민번호 마스킹됨]", match_resident_id);
    apply("card_number", "[카드번호 마스킹됨]", match_card_number);
    apply("email", "[이메일 마스킹됨]", match_email);
    apply("phone", "[연락처 마스킹됨]", match_phone);
    let (next, changed) = mask_passwords(&current);
    if changed {
        detected.push("password".to_string());
        current = next;
    }
    MaskSensitiveResult {
        masked: current,
        pii_masked: !detected.is_empty(),
        masked_kinds: detected,
    }
}
