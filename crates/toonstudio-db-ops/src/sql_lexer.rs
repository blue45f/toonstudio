//! 바이트 기반 PostgreSQL 렉서(lexer). 외부 정규식 크레이트 없이 UTF-8 안전하게
//! `E'...'`, `'...'`, `"..."`/`U&"..."`, `$tag$...$tag$`, 중첩 `/* */`, `--` 주석을 분리한다.

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SqlTokenKind {
    Word,
    QuotedIdent,
    StringLit,
    DollarQuote { body_start: usize, body_end: usize },
    Symbol(u8),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SqlToken {
    pub kind: SqlTokenKind,
    pub start: usize,
    pub end: usize,
}

impl SqlToken {
    pub fn slice<'a>(&self, src: &'a str) -> &'a str {
        &src[self.start..self.end]
    }

    pub fn is_kw(&self, src: &str, kw: &str) -> bool {
        self.kind == SqlTokenKind::Word && self.slice(src).eq_ignore_ascii_case(kw)
    }

    pub fn is_sym(&self, ch: u8) -> bool {
        self.kind == SqlTokenKind::Symbol(ch)
    }

    pub fn is_ident_like(&self) -> bool {
        matches!(self.kind, SqlTokenKind::Word | SqlTokenKind::QuotedIdent)
    }
}

fn is_ident_start(b: u8) -> bool {
    b.is_ascii_alphabetic() || b == b'_' || b >= 0x80
}

fn is_ident_cont(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'$' || b >= 0x80
}

fn is_dollar_tag_start(b: u8) -> bool {
    b.is_ascii_alphabetic() || b == b'_' || b >= 0x80
}

fn is_dollar_tag_cont(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b >= 0x80
}

fn match_dollar_tag(bytes: &[u8], pos: usize) -> Option<usize> {
    if bytes.get(pos) != Some(&b'$') {
        return None;
    }
    let next = bytes.get(pos + 1).copied()?;
    if next == b'$' {
        return Some(pos + 2);
    }
    if !is_dollar_tag_start(next) {
        return None;
    }
    let mut i = pos + 2;
    while i < bytes.len() && is_dollar_tag_cont(bytes[i]) {
        i += 1;
    }
    (bytes.get(i) == Some(&b'$')).then_some(i + 1)
}

fn skip_block_comment(bytes: &[u8], start: usize) -> Result<usize, String> {
    let mut i = start + 2;
    let mut depth = 1_usize;
    while i < bytes.len() && depth > 0 {
        if bytes[i] == b'/' && bytes.get(i + 1) == Some(&b'*') {
            depth += 1;
            i += 2;
        } else if bytes[i] == b'*' && bytes.get(i + 1) == Some(&b'/') {
            depth -= 1;
            i += 2;
        } else {
            i += 1;
        }
    }
    if depth != 0 {
        return Err("종료되지 않은 블록 주석 포함".to_string());
    }
    Ok(i)
}

fn scan_quoted_ident(bytes: &[u8], start: usize) -> Result<usize, String> {
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] == b'"' {
            if bytes.get(i + 1) == Some(&b'"') {
                i += 2;
                continue;
            }
            return Ok(i + 1);
        }
        i += 1;
    }
    Err("종료되지 않은 큰따옴표 식별자 포함".to_string())
}

fn scan_standard_string(bytes: &[u8], start: usize) -> Result<usize, String> {
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] == b'\'' {
            if bytes.get(i + 1) == Some(&b'\'') {
                i += 2;
                continue;
            }
            return Ok(i + 1);
        }
        i += 1;
    }
    Err("종료되지 않은 문자열 리터럴 포함".to_string())
}

fn scan_escape_string(bytes: &[u8], quote_pos: usize) -> Result<usize, String> {
    let mut i = quote_pos + 1;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            if i + 1 >= bytes.len() {
                return Err("종료되지 않은 E'...' 이스케이프 시퀀스 포함".to_string());
            }
            i += 2;
            continue;
        }
        if bytes[i] == b'\'' {
            if bytes.get(i + 1) == Some(&b'\'') {
                i += 2;
                continue;
            }
            return Ok(i + 1);
        }
        i += 1;
    }
    Err("종료되지 않은 E'...' 문자열 리터럴 포함".to_string())
}

/// PostgreSQL 구문을 토큰 목록으로 분리한다. 닫히지 않은 주석/문자열/식별자/dollar-quote는 fail-closed 차단한다.
pub fn lex_sql(src: &str) -> Result<Vec<SqlToken>, String> {
    let bytes = src.as_bytes();
    let mut tokens = Vec::new();
    let mut i = 0_usize;
    while i < bytes.len() {
        let b = bytes[i];
        if b.is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if b == b'-' && bytes.get(i + 1) == Some(&b'-') {
            i += 2;
            while i < bytes.len() && bytes[i] != b'\n' {
                i += 1;
            }
            continue;
        }
        if b == b'/' && bytes.get(i + 1) == Some(&b'*') {
            i = skip_block_comment(bytes, i)?;
            continue;
        }
        if b == b'"' {
            let end = scan_quoted_ident(bytes, i)?;
            tokens.push(SqlToken { kind: SqlTokenKind::QuotedIdent, start: i, end });
            i = end;
            continue;
        }
        if b == b'\'' {
            let end = scan_standard_string(bytes, i)?;
            tokens.push(SqlToken { kind: SqlTokenKind::StringLit, start: i, end });
            i = end;
            continue;
        }
        // E'...', e'...', U&'...', U&"...", B'...', X'...', N'...'
        if (b == b'E' || b == b'e') && bytes.get(i + 1) == Some(&b'\'') {
            let end = scan_escape_string(bytes, i + 1)?;
            tokens.push(SqlToken { kind: SqlTokenKind::StringLit, start: i, end });
            i = end;
            continue;
        }
        if (b == b'U' || b == b'u') && bytes.get(i + 1) == Some(&b'&') {
            if bytes.get(i + 2) == Some(&b'\'') {
                let end = scan_standard_string(bytes, i + 2)?;
                tokens.push(SqlToken { kind: SqlTokenKind::StringLit, start: i, end });
                i = end;
                continue;
            }
            if bytes.get(i + 2) == Some(&b'"') {
                let end = scan_quoted_ident(bytes, i + 2)?;
                tokens.push(SqlToken { kind: SqlTokenKind::QuotedIdent, start: i, end });
                i = end;
                continue;
            }
        }
        if matches!(b, b'B' | b'b' | b'X' | b'x' | b'N' | b'n') && bytes.get(i + 1) == Some(&b'\'') {
            let end = scan_standard_string(bytes, i + 1)?;
            tokens.push(SqlToken { kind: SqlTokenKind::StringLit, start: i, end });
            i = end;
            continue;
        }
        if b == b'$' {
            if let Some(tag_end) = match_dollar_tag(bytes, i) {
                let tag = &bytes[i..tag_end];
                let body_start = tag_end;
                let mut search = body_start;
                let mut found = None;
                while search + tag.len() <= bytes.len() {
                    if &bytes[search..search + tag.len()] == tag {
                        found = Some(search);
                        break;
                    }
                    search += 1;
                }
                let Some(body_end) = found else {
                    return Err("종료되지 않은 dollar-quoted 문자열 포함".to_string());
                };
                let end = body_end + tag.len();
                tokens.push(SqlToken {
                    kind: SqlTokenKind::DollarQuote { body_start, body_end },
                    start: i,
                    end,
                });
                i = end;
                continue;
            }
        }
        if is_ident_start(b) {
            let start = i;
            i += 1;
            while i < bytes.len() && is_ident_cont(bytes[i]) {
                i += 1;
            }
            tokens.push(SqlToken { kind: SqlTokenKind::Word, start, end: i });
            continue;
        }
        if b.is_ascii_digit() {
            let start = i;
            i += 1;
            while i < bytes.len() && (bytes[i].is_ascii_digit() || bytes[i] == b'_') {
                i += 1;
            }
            tokens.push(SqlToken { kind: SqlTokenKind::Word, start, end: i });
            continue;
        }
        tokens.push(SqlToken { kind: SqlTokenKind::Symbol(b), start: i, end: i + 1 });
        i += 1;
    }
    Ok(tokens)
}

pub fn split_top_level_statements(tokens: &[SqlToken]) -> Vec<&[SqlToken]> {
    let mut stmts = Vec::new();
    let mut start = 0_usize;
    let mut paren_depth = 0_usize;
    for (idx, tok) in tokens.iter().enumerate() {
        match tok.kind {
            SqlTokenKind::Symbol(b'(') => paren_depth += 1,
            SqlTokenKind::Symbol(b')') => paren_depth = paren_depth.saturating_sub(1),
            SqlTokenKind::Symbol(b';') if paren_depth == 0 => {
                if start < idx {
                    stmts.push(&tokens[start..idx]);
                }
                start = idx + 1;
            }
            _ => {}
        }
    }
    if start < tokens.len() {
        stmts.push(&tokens[start..]);
    }
    stmts
}

/// 큰따옴표 식별자를 비교용 소문자로 안전하게 정규화한다 (`"it's"` -> `it's`).
pub fn is_public_schema_prefix(tokens: &[SqlToken], idx: usize, src: &str) -> bool {
    let Some(schema) = tokens.get(idx) else {
        return false;
    };
    let Some(dot) = tokens.get(idx + 1) else {
        return false;
    };
    if !dot.is_sym(b'.') {
        return false;
    }
    match schema.kind {
        SqlTokenKind::Word => schema.slice(src).eq_ignore_ascii_case("public"),
        SqlTokenKind::QuotedIdent => {
            let raw = schema.slice(src);
            raw.strip_prefix('"')
                .and_then(|s| s.strip_suffix('"'))
                .is_some_and(|inner| inner.eq_ignore_ascii_case("public"))
        }
        _ => false,
    }
}

fn is_tx_control_stmt(stmt: &[SqlToken], src: &str) -> Option<&'static str> {
    let first = stmt.first()?;
    if first.is_kw(src, "BEGIN") {
        return Some("BEGIN");
    }
    if first.is_kw(src, "COMMIT") {
        return Some("COMMIT");
    }
    if first.is_kw(src, "END") {
        return Some("END");
    }
    if first.is_kw(src, "ROLLBACK") {
        return Some("ROLLBACK");
    }
    if first.is_kw(src, "ABORT") {
        return Some("ABORT");
    }
    if first.is_kw(src, "SAVEPOINT") {
        return Some("SAVEPOINT");
    }
    if first.is_kw(src, "RELEASE") {
        return Some("RELEASE");
    }
    if first.is_kw(src, "START") && stmt.get(1).is_some_and(|t| t.is_kw(src, "TRANSACTION")) {
        return Some("START TRANSACTION");
    }
    if first.is_kw(src, "PREPARE") && stmt.get(1).is_some_and(|t| t.is_kw(src, "TRANSACTION")) {
        return Some("PREPARE TRANSACTION");
    }
    None
}

/// 최상위 트랜잭션 경계를 엄격히 검증하고 Rust 실행기가 직접 `BEGIN`/`COMMIT`을 소유할 본문만 반환한다.
/// - 허용 1: 최상위 트랜잭션 제어문이 전혀 없는 SQL
/// - 허용 2: 첫 문장이 단독 `BEGIN;`이고 마지막 문장이 단독 `COMMIT;`이며 중간 제어문이 0건인 SQL
/// - 차단: 짝 없는 `BEGIN`, 중간 `COMMIT`/`ROLLBACK`/`END`/`SAVEPOINT`/`RELEASE`/`START TRANSACTION`/`ABORT`
pub fn unwrap_and_validate_transaction(sql_source: &str) -> Result<String, String> {
    let tokens = lex_sql(sql_source)?;
    let stmts = split_top_level_statements(&tokens);
    if stmts.is_empty() {
        return Err("SQL 본문이 비어 있습니다.".to_string());
    }
    let tx_positions: Vec<(usize, &'static str)> = stmts
        .iter()
        .enumerate()
        .filter_map(|(idx, stmt)| is_tx_control_stmt(stmt, sql_source).map(|kw| (idx, kw)))
        .collect();
    if tx_positions.is_empty() {
        return Ok(sql_source.to_string());
    }
    if stmts.len() >= 2
        && tx_positions.len() == 2
        && tx_positions[0] == (0, "BEGIN")
        && tx_positions[1] == (stmts.len() - 1, "COMMIT")
        && stmts[0].len() == 1
        && stmts[stmts.len() - 1].len() == 1
    {
        let begin_end = stmts[0][0].end;
        let bytes = sql_source.as_bytes();
        let mut inner_start = begin_end;
        while inner_start < bytes.len() && bytes[inner_start].is_ascii_whitespace() {
            inner_start += 1;
        }
        if bytes.get(inner_start) == Some(&b';') {
            inner_start += 1;
        }
        let inner_end = stmts[stmts.len() - 1][0].start;
        if inner_start <= inner_end && sql_source.is_char_boundary(inner_start) && sql_source.is_char_boundary(inner_end) {
            return Ok(sql_source[inner_start..inner_end].trim().to_string());
        }
    }
    Err(format!(
        "허용되지 않는 트랜잭션 제어 구문 포함 ({})",
        tx_positions
            .iter()
            .map(|(_, kw)| *kw)
            .collect::<Vec<_>>()
            .join(", ")
    ))
}

/// 렉서 기반 주석·리터럴 제거(식별자·`E'...'`·`$$...$$` 상태를 보존한다).
pub fn strip_sql_comments_and_literals(sql_source: &str) -> Result<String, String> {
    let tokens = lex_sql(sql_source)?;
    let mut out = String::with_capacity(sql_source.len());
    for tok in &tokens {
        if !out.is_empty() {
            out.push(' ');
        }
        match tok.kind {
            SqlTokenKind::StringLit => out.push_str("''"),
            SqlTokenKind::DollarQuote { .. } => out.push_str("$$...$$"),
            _ => out.push_str(tok.slice(sql_source)),
        }
    }
    Ok(out)
}
