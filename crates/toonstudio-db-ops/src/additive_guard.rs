//! 추가형(additive) SQL 정적 검증기 (`scripts/onpod-additive-migrations.mjs` + 보안 강화).
//! 바이트 안전 PostgreSQL 렉서(`sql_lexer`)를 기반으로 최상위 SQL과 모든 `DO $tag$ ... $tag$` /
//! 함수 dollar-quote 본문을 재귀 검사해 우회·동적 `EXECUTE`·파괴적 DDL을 fail-closed 차단한다.

use super::sql_lexer::{
    is_public_schema_prefix, lex_sql, split_top_level_statements, strip_sql_comments_and_literals,
    unwrap_and_validate_transaction, SqlToken, SqlTokenKind,
};

const MAX_DOLLAR_NEST_DEPTH: usize = 4;

const FORBIDDEN_SYSTEM_FUNCTIONS: [&str; 5] = [
    "pg_read_file",
    "pg_read_binary_file",
    "pg_ls_dir",
    "lo_import",
    "pg_execute_server_program",
];

pub fn strip_sql_comments_and_literals_lossless(sql_source: &str) -> Result<String, String> {
    strip_sql_comments_and_literals(sql_source)
}

pub fn wrap_migration_transaction(sql_source: &str) -> Result<String, String> {
    unwrap_and_validate_transaction(sql_source)
}

pub fn verify_additive_migration_sql(id: &str, sql_source: &str) -> Result<(), String> {
    if sql_source.trim().is_empty() {
        return Err(format!("{id}: SQL 본문이 비어 있습니다."));
    }
    let mut violations = Vec::new();
    let tokens = lex_sql(sql_source).map_err(|err| format!("{id}: {err}"))?;
    scan_token_stream(&tokens, sql_source, 0, &mut violations)?;
    if let Err(tx_err) = unwrap_and_validate_transaction(sql_source) {
        violations.push(tx_err);
    }
    if violations.is_empty() {
        Ok(())
    } else {
        violations.dedup();
        Err(format!(
            "{id}은(는) 상시 승인된 추가형 마이그레이션 경계를 벗어납니다: {}",
            violations.join("; ")
        ))
    }
}

fn scan_token_stream(
    tokens: &[SqlToken],
    src: &str,
    depth: usize,
    violations: &mut Vec<String>,
) -> Result<(), String> {
    if depth > MAX_DOLLAR_NEST_DEPTH {
        return Err("중첩 dollar-quoted 본문 깊이 상한 초과".to_string());
    }
    let is_inside_body = depth > 0;
    let mut saw_pg_catalog_search_path = false;
    let mut saw_unqualified_create_fn = false;

    for stmt in split_top_level_statements(tokens) {
        if stmt.is_empty() {
            continue;
        }
        check_statement(
            stmt,
            src,
            is_inside_body,
            &mut saw_pg_catalog_search_path,
            &mut saw_unqualified_create_fn,
            violations,
        );
        for tok in stmt {
            if let SqlTokenKind::DollarQuote { body_start, body_end } = tok.kind {
                let body = &src[body_start..body_end];
                if let Ok(inner_tokens) = lex_sql(body) {
                    scan_token_stream(&inner_tokens, body, depth + 1, violations)?;
                } else {
                    // dollar-quoted 본문이 SQL이 아닌 일반 텍스트/오류 메시지일 수도 있으나,
                    // 파괴적 구문 우회를 막기 위해 렉싱 실패 시 안전하게 차단한다.
                    violations.push("파싱 불가능한 dollar-quoted 본문 포함".to_string());
                }
            }
        }
    }
    if saw_pg_catalog_search_path && saw_unqualified_create_fn {
        violations.push("pg_catalog 우선 search_path 아래 비한정 CREATE FUNCTION/PROCEDURE 포함".to_string());
    }
    Ok(())
}

fn check_statement(
    stmt: &[SqlToken],
    src: &str,
    is_inside_body: bool,
    saw_pg_catalog_search_path: &mut bool,
    saw_unqualified_create_fn: &mut bool,
    violations: &mut Vec<String>,
) {
    let _ = is_inside_body;
    let is_alter_table = stmt.len() >= 2 && stmt[0].is_kw(src, "ALTER") && stmt[1].is_kw(src, "TABLE");
    let is_copy_stmt = stmt[0].is_kw(src, "COPY");

    for (idx, tok) in stmt.iter().enumerate() {
        if tok.is_kw(src, "GRANT") {
            violations.push("단일 소유자 DB와 비호환되는 GRANT 구문 포함".to_string());
        }
        if tok.is_kw(src, "TRUNCATE") {
            let allowed = idx > 0
                && (stmt[idx - 1].is_kw(src, "BEFORE")
                    || stmt[idx - 1].is_kw(src, "AFTER")
                    || stmt[idx - 1].is_kw(src, "OR"));
            if !allowed {
                violations.push("단독 TRUNCATE 구문 포함".to_string());
            }
        }
        if tok.is_kw(src, "DROP") {
            check_drop_token(stmt, idx, src, is_alter_table, violations);
        }
        if tok.is_kw(src, "RENAME") {
            if let Some(next) = stmt.get(idx + 1) {
                if next.is_kw(src, "TO")
                    || next.is_kw(src, "COLUMN")
                    || next.is_kw(src, "CONSTRAINT")
                    || is_alter_table
                {
                    violations.push("RENAME 구문 포함".to_string());
                }
            }
        }
        if tok.is_kw(src, "EXECUTE") {
            let next_is_fn = stmt
                .get(idx + 1)
                .is_some_and(|n| n.is_kw(src, "FUNCTION") || n.is_kw(src, "PROCEDURE"));
            let is_trigger_exec = next_is_fn && is_in_create_trigger_clause(stmt, idx, src);
            if !is_trigger_exec {
                violations.push("동적 EXECUTE 구문 포함".to_string());
            }
        }
        if is_copy_stmt && tok.is_kw(src, "PROGRAM") {
            violations.push("COPY PROGRAM 구문 포함".to_string());
        }
        if let Some(ident) = unquoted_ident_lower(tok, src) {
            if FORBIDDEN_SYSTEM_FUNCTIONS.contains(&ident.as_str()) {
                violations.push(format!("고위험 서버 함수 호출 포함 ({ident})"));
            }
            if ident == "set_config" && stmt.get(idx + 1).is_some_and(|t| t.is_sym(b'(')) {
                violations.push("set_config 호출은 자동 추가형 마이그레이션에서 허용되지 않음".to_string());
            }
        } else if is_unicode_quoted_ident(tok, src)
            && stmt.get(idx + 1).is_some_and(|t| t.is_sym(b'('))
        {
            violations.push("유니코드 이스케이프 함수 식별자(U&\"...\") 호출 차단".to_string());
        }
        if tok.is_kw(src, "SET") && check_search_path_set(stmt, idx, src) {
            *saw_pg_catalog_search_path = true;
        }
        if tok.is_kw(src, "CREATE") && check_unqualified_create_routine(stmt, idx, src) {
            *saw_unqualified_create_fn = true;
        }
    }
    if is_alter_table {
        check_alter_table_actions(stmt, src, violations);
    }
}

fn is_in_create_trigger_clause(stmt: &[SqlToken], idx: usize, src: &str) -> bool {
    let has_for_each = idx >= 3
        && stmt[idx - 3].is_kw(src, "FOR")
        && stmt[idx - 2].is_kw(src, "EACH")
        && (stmt[idx - 1].is_kw(src, "ROW") || stmt[idx - 1].is_kw(src, "STATEMENT"));
    if !has_for_each {
        return false;
    }
    (0..idx).any(|i| {
        stmt[i].is_kw(src, "CREATE")
            && (stmt.get(i + 1).is_some_and(|t| t.is_kw(src, "TRIGGER"))
                || (stmt.get(i + 1).is_some_and(|t| t.is_kw(src, "CONSTRAINT"))
                    && stmt.get(i + 2).is_some_and(|t| t.is_kw(src, "TRIGGER")))
                || (stmt.get(i + 1).is_some_and(|t| t.is_kw(src, "OR"))
                    && stmt.get(i + 2).is_some_and(|t| t.is_kw(src, "REPLACE"))
                    && stmt.get(i + 3).is_some_and(|t| t.is_kw(src, "TRIGGER"))))
    })
}

fn check_drop_token(
    stmt: &[SqlToken],
    idx: usize,
    src: &str,
    is_alter_table: bool,
    violations: &mut Vec<String>,
) {
    let Some(next) = stmt.get(idx + 1) else {
        return;
    };
    if next.is_kw(src, "TABLE")
        || next.is_kw(src, "COLUMN")
        || next.is_kw(src, "SCHEMA")
        || next.is_kw(src, "DATABASE")
        || next.is_kw(src, "TYPE")
        || next.is_kw(src, "EXTENSION")
        || next.is_kw(src, "INDEX")
        || next.is_kw(src, "VIEW")
        || next.is_kw(src, "SEQUENCE")
        || (next.is_kw(src, "MATERIALIZED") && stmt.get(idx + 2).is_some_and(|t| t.is_kw(src, "VIEW")))
    {
        violations.push(format!("파괴적 DROP 구문 포함 (DROP {})", next.slice(src).to_ascii_uppercase()));
        return;
    }
    if is_alter_table && !next.is_kw(src, "CONSTRAINT") {
        let is_alter_col_relax = ((idx >= 2 && stmt[idx - 2].is_kw(src, "ALTER"))
            || (idx >= 3 && stmt[idx - 3].is_kw(src, "ALTER") && stmt[idx - 2].is_kw(src, "COLUMN")))
            && stmt[idx - 1].is_ident_like()
            && ((next.is_kw(src, "NOT") && stmt.get(idx + 2).is_some_and(|t| t.is_kw(src, "NULL")))
                || next.is_kw(src, "DEFAULT"));
        if !is_alter_col_relax {
            // PostgreSQL `ALTER TABLE t DROP [IF EXISTS] col` omits optional COLUMN keyword.
            violations.push("파괴적 ALTER TABLE DROP 구문 포함".to_string());
        }
    }
}

fn check_alter_table_actions(stmt: &[SqlToken], src: &str, violations: &mut Vec<String>) {
    // Skip leading `ALTER TABLE` (indices 0, 1); inspect every subsequent `ALTER [COLUMN] <col> ...`.
    let mut i = 2_usize;
    while i < stmt.len() {
        if stmt[i].is_kw(src, "ALTER") {
            let mut j = i + 1;
            if stmt.get(j).is_some_and(|t| t.is_kw(src, "COLUMN")) {
                j += 1;
            }
            if stmt.get(j).is_some_and(SqlToken::is_ident_like) {
                j += 1;
                while j < stmt.len() && !stmt[j].is_sym(b',') {
                    if stmt[j].is_kw(src, "TYPE")
                        || (stmt[j].is_kw(src, "SET")
                            && ((stmt.get(j + 1).is_some_and(|t| t.is_kw(src, "NOT"))
                                && stmt.get(j + 2).is_some_and(|t| t.is_kw(src, "NULL")))
                                || (stmt.get(j + 1).is_some_and(|t| t.is_kw(src, "DATA"))
                                    && stmt.get(j + 2).is_some_and(|t| t.is_kw(src, "TYPE")))))
                    {
                        violations.push("비추가형 ALTER COLUMN(TYPE/SET NOT NULL) 구문 포함".to_string());
                        break;
                    }
                    j += 1;
                }
            }
        }
        i += 1;
    }
}

fn unquoted_ident_lower(tok: &SqlToken, src: &str) -> Option<String> {
    match tok.kind {
        SqlTokenKind::Word => Some(tok.slice(src).to_ascii_lowercase()),
        SqlTokenKind::QuotedIdent => {
            let raw = tok.slice(src);
            if raw.starts_with('"') && raw.ends_with('"') && raw.len() >= 2 {
                Some(raw[1..raw.len() - 1].replace("\"\"", "\"").to_ascii_lowercase())
            } else {
                None
            }
        }
        _ => None,
    }
}

fn is_unicode_quoted_ident(tok: &SqlToken, src: &str) -> bool {
    if tok.kind != SqlTokenKind::QuotedIdent {
        return false;
    }
    let raw = tok.slice(src);
    raw.starts_with("U&\"") || raw.starts_with("u&\"")
}

fn check_search_path_set(stmt: &[SqlToken], idx: usize, src: &str) -> bool {
    let mut cur = idx + 1;
    if stmt.get(cur).is_some_and(|t| t.is_kw(src, "LOCAL") || t.is_kw(src, "SESSION")) {
        cur += 1;
    }
    if !stmt.get(cur).is_some_and(|t| t.is_kw(src, "search_path")) {
        return false;
    }
    cur += 1;
    if !stmt.get(cur).is_some_and(|t| t.is_sym(b'=') || t.is_kw(src, "TO")) {
        return false;
    }
    stmt.get(cur + 1).is_some_and(|t| {
        unquoted_ident_lower(t, src).is_some_and(|id| id == "pg_catalog")
            || is_unicode_quoted_ident(t, src)
    })
}

fn check_unqualified_create_routine(stmt: &[SqlToken], idx: usize, src: &str) -> bool {
    let mut cur = idx + 1;
    if stmt.get(cur).is_some_and(|t| t.is_kw(src, "TEMP") || t.is_kw(src, "TEMPORARY")) {
        cur += 1;
    }
    if stmt.get(cur).is_some_and(|t| t.is_kw(src, "OR"))
        && stmt.get(cur + 1).is_some_and(|t| t.is_kw(src, "REPLACE"))
    {
        cur += 2;
    }
    if !stmt
        .get(cur)
        .is_some_and(|t| t.is_kw(src, "FUNCTION") || t.is_kw(src, "PROCEDURE"))
    {
        return false;
    }
    cur += 1;
    if !stmt.get(cur).is_some_and(SqlToken::is_ident_like) {
        return false;
    }
    !is_public_schema_prefix(stmt, cur, src)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_safe_additive_sql_and_ignores_comments_and_literals() {
        let safe = r#"
            -- 롤백: DROP TABLE "example_table"; TRUNCATE TABLE "example_table";
            /* outer /* nested DROP COLUMN "legacy" */ */
            BEGIN;
            CREATE TABLE IF NOT EXISTS "example_table" ("id" text PRIMARY KEY, "note" text DEFAULT 'DROP TABLE foo');
            CREATE TRIGGER example_truncate_guard BEFORE TRUNCATE ON public.example_table FOR EACH STATEMENT EXECUTE FUNCTION public.guard();
            SET LOCAL search_path = pg_catalog, public;
            CREATE OR REPLACE FUNCTION public.safe_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
            COMMIT;
        "#;
        assert!(verify_additive_migration_sql("9999_safe", safe).is_ok());
        assert!(!strip_sql_comments_and_literals_lossless(safe).unwrap().contains("DROP COLUMN"));
    }

    #[test]
    fn blocks_all_lexer_bypass_and_destructive_ddl_vectors() {
        let cases = [
            ("E-string escape bypass", r#"SELECT E'\''; DROP TABLE "user"; SELECT 'done';"#),
            ("dollar-quote single-quote bypass", r#"SELECT $$ ' $$; DROP TABLE "user"; SELECT $$ ' $$;"#),
            ("dollar-quote comment bypass", r#"SELECT $$ /* $$; DROP TABLE "user"; SELECT $$ */ $$;"#),
            ("double-quoted ident apostrophe bypass", r#"CREATE TABLE "it's" (id text); DROP TABLE "user"; CREATE TABLE "a'b" (id text);"#),
            ("DO block dynamic EXECUTE", r#"BEGIN; DO $$ BEGIN EXECUTE 'DROP TABLE "user"'; END $$; COMMIT;"#),
            ("DO block EXECUTE FUNCTION outside trigger", r#"BEGIN; DO $$ BEGIN EXECUTE FUNCTION evil(); END $$; COMMIT;"#),
            ("DROP TABLE", r#"BEGIN; DROP TABLE IF EXISTS "user"; COMMIT;"#),
            ("DROP without COLUMN keyword", r#"BEGIN; ALTER TABLE "user" DROP "bio"; COMMIT;"#),
            ("DROP column named default", r#"BEGIN; ALTER TABLE "user" DROP "default"; COMMIT;"#),
            ("DROP IF EXISTS without COLUMN", r#"BEGIN; ALTER TABLE "user" DROP IF EXISTS "bio"; COMMIT;"#),
            ("RENAME without COLUMN keyword", r#"BEGIN; ALTER TABLE "user" RENAME "bio" TO "summary"; COMMIT;"#),
            ("ALTER without COLUMN SET NOT NULL", r#"BEGIN; ALTER TABLE "user" ALTER "bio" SET NOT NULL; COMMIT;"#),
            ("ALTER without COLUMN TYPE", r#"BEGIN; ALTER TABLE "user" ALTER "bio" TYPE text; COMMIT;"#),
            ("standalone TRUNCATE", r#"BEGIN; TRUNCATE TABLE "user"; COMMIT;"#),
            ("GRANT", r#"BEGIN; GRANT SELECT ON TABLE "user" TO toonspectrum_app; COMMIT;"#),
            ("set_config search_path", r#"SELECT set_config('search_path', 'pg_catalog', true);"#),
            ("SET search_path TO + CREATE TEMPORARY PROCEDURE", "SET search_path TO pg_catalog; CREATE TEMPORARY PROCEDURE bad_p() LANGUAGE sql AS $$ SELECT 1; $$;"),
            ("COPY PROGRAM", r#"COPY "user" TO PROGRAM 'id';"#),
            ("pg_read_file", r#"SELECT pg_read_file('/etc/passwd');"#),
            ("quoted pg_read_file", r#"SELECT "pg_read_file"('/etc/passwd');"#),
            ("unicode quoted func", r#"SELECT U&"pg_\0072ead_file"('/etc/passwd');"#),
            ("quoted set_config", r#"SELECT "set_config"('search_path', 'pg_catalog', true);"#),
            ("set_config concat", r#"SELECT set_config('search_' || 'path', 'pg_catalog', true);"#),
            ("set_config escape", r#"SELECT set_config(E'search_\x70ath', 'pg_catalog', true);"#),
            ("set_config unicode", r#"SELECT set_config(U&'search_\0070ath', 'pg_catalog', true);"#),
            (
                "quoted pg_catalog search_path",
                r#"SET LOCAL search_path = "pg_catalog", public; CREATE OR REPLACE FUNCTION bad_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;"#,
            ),
            (
                "utf8 dollar tag single quote",
                r#"SELECT $한$ ' $한$; DROP TABLE "user"; SELECT $한$ ' $한$;"#,
            ),
            (
                "utf8 dollar tag block comment",
                r#"SELECT $한$ /* $한$; DROP TABLE "user"; SELECT $한$ */ $한$;"#,
            ),
            ("unclosed dollar quote", r#"SELECT $$ unclosed"#),
            ("unclosed block comment", r#"/* unclosed"#),
        ];
        for (label, sql) in cases {
            assert!(
                verify_additive_migration_sql("9999_bad", sql).is_err(),
                "{label} must be rejected: {sql}"
            );
        }
    }

    #[test]
    fn enforces_transaction_boundaries_and_utf8_safety() {
        assert!(wrap_migration_transaction("SELECT 1;").is_ok());
        assert_eq!(
            wrap_migration_transaction("BEGIN;\nSELECT 1;\nCOMMIT;").unwrap(),
            "SELECT 1;"
        );
        for bad_tx in [
            "BEGIN; SELECT 1;",
            "SELECT 1; COMMIT;",
            "BEGIN; SELECT 1; COMMIT; SELECT 2;",
            "BEGIN; SELECT 1; ROLLBACK; BEGIN; SELECT 2; COMMIT;",
            "START TRANSACTION; SELECT 1; COMMIT;",
            "SAVEPOINT sp1;",
        ] {
            assert!(
                wrap_migration_transaction(bad_tx).is_err(),
                "must reject tx control: {bad_tx}"
            );
        }
        // Korean multi-byte UTF-8 right around offset 40 and inside identifiers
        let utf8_sql = "SELECT '가나다라마바사아자차카타파하거너더러머버서어저처커터퍼허'; CREATE TABLE IF NOT EXISTS ab한글 (id text);";
        assert!(verify_additive_migration_sql("9999_utf8", utf8_sql).is_ok());
    }

    #[test]
    fn verifies_all_recent_repository_migrations_pass_additive_guard() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../apps/api/src/platform/database/migrations");
        let mut entries: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|e| e == "sql"))
            .collect();
        entries.sort();
        assert!(entries.len() >= 174);
        let mut passed_recent = 0_usize;
        for path in entries {
            let name = path.file_stem().unwrap().to_string_lossy().to_string();
            let seq: usize = name[..4].parse().unwrap();
            let sql = std::fs::read_to_string(&path).unwrap();
            if seq >= 133 {
                verify_additive_migration_sql(&name, &sql)
                    .unwrap_or_else(|err| panic!("recent migration failed: {err}"));
                passed_recent += 1;
            }
        }
        assert!(passed_recent >= 42);
    }
}
