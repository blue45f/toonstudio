#![forbid(unsafe_code)]
//! SQLite/libSQL 방언 + `$1..$N`/`?` 바인딩 재귀 하강 파서.

use crate::record_codec::ColumnType;
use crate::sql_ast::{
    ColumnDef, ConflictAction, CreateIndexStmt, CreateTableStmt, DeleteStmt, InsertStmt,
    JoinClause, JoinKind, OnConflictClause, OrderByItem, SelectItem, SelectStmt, SqlExpr,
    SqlStatement, TableRef, UpdateStmt,
};
use crate::sql_tokenizer::{tokenize, Token};
use crate::storage_traits::ToonDbError;

pub(crate) struct Parser {
    pub(crate) tokens: Vec<Token>,
    pub(crate) pos: usize,
    pub(crate) next_positional: usize,
    pub(crate) expr_depth: usize,
}

pub fn parse_sql_script(sql: &str) -> Result<Vec<SqlStatement>, ToonDbError> {
    let tokens = tokenize(sql)?;
    let mut parser = Parser {
        tokens,
        pos: 0,
        next_positional: 1,
        expr_depth: 0,
    };
    let mut stmts = Vec::new();
    while !parser.at_eof() {
        while parser.consume_if(&Token::Semicolon) {}
        if parser.at_eof() {
            break;
        }
        stmts.push(parser.parse_statement()?);
    }
    Ok(stmts)
}

pub fn parse_sql_statement(sql: &str) -> Result<SqlStatement, ToonDbError> {
    let mut stmts = parse_sql_script(sql)?;
    if stmts.len() != 1 {
        return Err(ToonDbError::SqlSyntax(format!(
            "단일 SQL 문장이 필요합니다 (감지된 문장 수: {})",
            stmts.len()
        )));
    }
    Ok(stmts.remove(0))
}
impl Parser {
    pub(crate) fn at_eof(&self) -> bool {
        self.pos >= self.tokens.len()
    }

    pub(crate) fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.pos)
    }

    pub(crate) fn advance(&mut self) -> Option<Token> {
        let tok = self.tokens.get(self.pos).cloned();
        if tok.is_some() {
            self.pos += 1;
        }
        tok
    }

    pub(crate) fn consume_if(&mut self, expected: &Token) -> bool {
        if self.peek() == Some(expected) {
            self.pos += 1;
            true
        } else {
            false
        }
    }

    pub(crate) fn consume_keyword(&mut self, kw: &str) -> bool {
        if let Some(Token::Ident(s)) = self.peek() {
            if s.eq_ignore_ascii_case(kw) {
                self.pos += 1;
                return true;
            }
        }
        false
    }

    pub(crate) fn peek_keyword(&self, kw: &str) -> bool {
        matches!(self.peek(), Some(Token::Ident(s)) if s.eq_ignore_ascii_case(kw))
    }

    pub(crate) fn expect_keyword(&mut self, kw: &str) -> Result<(), ToonDbError> {
        if self.consume_keyword(kw) {
            Ok(())
        } else {
            Err(ToonDbError::SqlSyntax(format!(
                "키워드 '{kw}'가 필요합니다 (현재: {:?})",
                self.peek()
            )))
        }
    }

    pub(crate) fn expect_token(&mut self, expected: &Token) -> Result<(), ToonDbError> {
        if self.consume_if(expected) {
            Ok(())
        } else {
            Err(ToonDbError::SqlSyntax(format!(
                "토큰 {expected:?}가 필요합니다 (현재: {:?})",
                self.peek()
            )))
        }
    }

    pub(crate) fn expect_ident(&mut self) -> Result<String, ToonDbError> {
        match self.advance() {
            Some(Token::Ident(s)) => Ok(s),
            other => Err(ToonDbError::SqlSyntax(format!(
                "식별자가 필요합니다 (현재: {other:?})"
            ))),
        }
    }
}
impl Parser {
    fn parse_statement(&mut self) -> Result<SqlStatement, ToonDbError> {
        if self.consume_keyword("PRAGMA") {
            while let Some(tok) = self.peek() {
                if *tok == Token::Semicolon {
                    break;
                }
                self.advance();
            }
            return Ok(SqlStatement::Pragma);
        }
        if self.consume_keyword("BEGIN") {
            for kw in ["DEFERRED", "IMMEDIATE", "EXCLUSIVE", "TRANSACTION"] {
                let _ = self.consume_keyword(kw);
            }
            return Ok(SqlStatement::Begin);
        }
        if self.consume_keyword("COMMIT") || self.consume_keyword("END") {
            let _ = self.consume_keyword("TRANSACTION");
            return Ok(SqlStatement::Commit);
        }
        if self.consume_keyword("ROLLBACK") {
            let _ = self.consume_keyword("TRANSACTION");
            return Ok(SqlStatement::Rollback);
        }
        if self.consume_keyword("CREATE") {
            return self.parse_create();
        }
        if self.consume_keyword("INSERT") {
            return self.parse_insert().map(SqlStatement::Insert);
        }
        if self.consume_keyword("SELECT") {
            return self.parse_select().map(SqlStatement::Select);
        }
        if self.consume_keyword("UPDATE") {
            return self.parse_update().map(SqlStatement::Update);
        }
        if self.consume_keyword("DELETE") {
            return self.parse_delete().map(SqlStatement::Delete);
        }
        if self.consume_keyword("EXPLAIN") {
            if self.consume_keyword("QUERY") {
                self.expect_keyword("PLAN")?;
            }
            let inner = self.parse_statement()?;
            return Ok(SqlStatement::Explain(Box::new(inner)));
        }
        Err(ToonDbError::SqlSyntax(format!(
            "지원하지 않는 SQL 문장 시작: {:?}",
            self.peek()
        )))
    }
}
impl Parser {
    fn parse_create(&mut self) -> Result<SqlStatement, ToonDbError> {
        let unique = self.consume_keyword("UNIQUE");
        if self.consume_keyword("INDEX") {
            return self
                .parse_create_index(unique)
                .map(SqlStatement::CreateIndex);
        }
        if unique {
            return Err(ToonDbError::SqlSyntax(
                "CREATE UNIQUE 뒤에는 INDEX가 와야 합니다".into(),
            ));
        }
        self.expect_keyword("TABLE")?;
        let if_not_exists = self.consume_if_not_exists()?;
        let name = self.parse_table_name()?;
        self.expect_token(&Token::LParen)?;
        let mut columns = Vec::new();
        let mut primary_key = Vec::new();
        let mut unique_sets = Vec::new();
        let mut table_checks = Vec::new();

        loop {
            if self.consume_if(&Token::RParen) {
                break;
            }
            if self.is_table_constraint_start() {
                self.parse_table_constraint(&mut primary_key, &mut unique_sets, &mut table_checks)?;
            } else {
                let col = self.parse_column_def()?;
                if col.primary_key {
                    primary_key.push(col.name.clone());
                }
                if col.unique {
                    unique_sets.push(vec![col.name.clone()]);
                }
                columns.push(col);
            }
            if !self.consume_if(&Token::Comma) {
                self.expect_token(&Token::RParen)?;
                break;
            }
        }
        if self.consume_keyword("WITHOUT") {
            self.expect_keyword("ROWID")?;
        }
        Ok(SqlStatement::CreateTable(CreateTableStmt {
            if_not_exists,
            name,
            columns,
            primary_key,
            unique_sets,
            table_checks,
        }))
    }

    fn consume_if_not_exists(&mut self) -> Result<bool, ToonDbError> {
        if self.consume_keyword("IF") {
            self.expect_keyword("NOT")?;
            self.expect_keyword("EXISTS")?;
            Ok(true)
        } else {
            Ok(false)
        }
    }

    fn parse_table_name(&mut self) -> Result<String, ToonDbError> {
        let first = self.expect_ident()?;
        if self.consume_if(&Token::Dot) {
            self.expect_ident()
        } else {
            Ok(first)
        }
    }

    fn is_table_constraint_start(&self) -> bool {
        self.peek_keyword("CONSTRAINT")
            || self.peek_keyword("PRIMARY")
            || self.peek_keyword("UNIQUE")
            || self.peek_keyword("CHECK")
            || self.peek_keyword("FOREIGN")
    }

    fn parse_table_constraint(
        &mut self,
        primary_key: &mut Vec<String>,
        unique_sets: &mut Vec<Vec<String>>,
        table_checks: &mut Vec<(Option<String>, SqlExpr)>,
    ) -> Result<(), ToonDbError> {
        let constraint_name = if self.consume_keyword("CONSTRAINT") {
            Some(self.expect_ident()?)
        } else {
            None
        };
        if self.consume_keyword("PRIMARY") {
            self.expect_keyword("KEY")?;
            let cols = self.parse_paren_ident_list()?;
            *primary_key = cols;
            return Ok(());
        }
        if self.consume_keyword("UNIQUE") {
            let cols = self.parse_paren_ident_list()?;
            unique_sets.push(cols);
            return Ok(());
        }
        if self.consume_keyword("CHECK") {
            self.expect_token(&Token::LParen)?;
            let expr = self.parse_expr()?;
            self.expect_token(&Token::RParen)?;
            table_checks.push((constraint_name, expr));
            return Ok(());
        }
        if self.consume_keyword("FOREIGN") {
            self.expect_keyword("KEY")?;
            let _cols = self.parse_paren_ident_list()?;
            self.expect_keyword("REFERENCES")?;
            let _ref_tbl = self.parse_table_name()?;
            let _ref_cols = self.parse_paren_ident_list()?;
            self.skip_on_delete_action();
            return Ok(());
        }
        Err(ToonDbError::SqlSyntax("알 수 없는 테이블 제약 조건".into()))
    }
}
impl Parser {
    fn parse_column_def(&mut self) -> Result<ColumnDef, ToonDbError> {
        let name = self.expect_ident()?;
        let col_type = self.parse_column_type()?;
        let mut not_null = false;
        let mut primary_key = false;
        let mut unique = false;
        let mut default_expr = None;
        let mut check_exprs = Vec::new();

        loop {
            if self.consume_keyword("PRIMARY") {
                self.expect_keyword("KEY")?;
                let _ = self.consume_keyword("ASC") || self.consume_keyword("DESC");
                let _ = self.consume_keyword("AUTOINCREMENT");
                primary_key = true;
                not_null = true;
            } else if self.consume_keyword("NOT") {
                self.expect_keyword("NULL")?;
                not_null = true;
            } else if self.consume_keyword("NULL") {
                not_null = false;
            } else if self.consume_keyword("UNIQUE") {
                unique = true;
            } else if self.consume_keyword("DEFAULT") {
                default_expr = Some(self.parse_default_expr()?);
            } else if self.consume_keyword("CHECK") {
                self.expect_token(&Token::LParen)?;
                check_exprs.push(self.parse_expr()?);
                self.expect_token(&Token::RParen)?;
            } else if self.consume_keyword("REFERENCES") {
                let _tbl = self.parse_table_name()?;
                if self.consume_if(&Token::LParen) {
                    let _col = self.expect_ident()?;
                    self.expect_token(&Token::RParen)?;
                }
                self.skip_on_delete_action();
            } else {
                break;
            }
        }
        Ok(ColumnDef {
            name,
            col_type,
            not_null,
            primary_key,
            unique,
            default_expr,
            check_exprs,
        })
    }

    fn parse_default_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        if self.consume_if(&Token::LParen) {
            let expr = self.parse_expr()?;
            self.expect_token(&Token::RParen)?;
            Ok(expr)
        } else {
            self.parse_primary_expr()
        }
    }
}
impl Parser {
    fn parse_column_type(&mut self) -> Result<ColumnType, ToonDbError> {
        let ty = self.expect_ident()?;
        let upper = ty.to_ascii_uppercase();
        let dim = if self.consume_if(&Token::LParen) {
            let n = match self.advance() {
                Some(Token::IntLit(v)) if v > 0 => Some(v as usize),
                _ => None,
            };
            while !self.at_eof() && !self.consume_if(&Token::RParen) {
                self.advance();
            }
            n
        } else {
            None
        };
        if self.consume_keyword("WITH") {
            let _ = self.consume_keyword("TIME");
            let _ = self.consume_keyword("ZONE");
        }
        match upper.as_str() {
            "TEXT" | "VARCHAR" | "CHAR" | "JSON" | "JSONB" | "TIMESTAMPTZ" | "TIMESTAMP"
            | "DATE" | "TSVECTOR" => Ok(ColumnType::Text),
            "INT" | "INTEGER" | "BIGINT" | "SMALLINT" | "BOOLEAN" | "BOOL" => {
                Ok(ColumnType::Integer)
            }
            "REAL" | "FLOAT" | "DOUBLE" | "NUMERIC" | "DECIMAL" => Ok(ColumnType::Real),
            "BLOB" | "BYTEA" => Ok(ColumnType::Blob),
            "F32_BLOB" | "VECTOR" => Ok(ColumnType::F32Vec(dim)),
            _ => Ok(ColumnType::Text),
        }
    }

    fn skip_on_delete_action(&mut self) {
        while self.consume_keyword("ON") {
            let _ = self.consume_keyword("DELETE") || self.consume_keyword("UPDATE");
            if self.consume_keyword("SET") {
                let _ = self.consume_keyword("NULL") || self.consume_keyword("DEFAULT");
            } else {
                let _ = self.consume_keyword("CASCADE")
                    || self.consume_keyword("RESTRICT")
                    || self.consume_keyword("NO");
                let _ = self.consume_keyword("ACTION");
            }
        }
    }

    fn parse_paren_ident_list(&mut self) -> Result<Vec<String>, ToonDbError> {
        self.expect_token(&Token::LParen)?;
        let mut cols = Vec::new();
        loop {
            cols.push(self.expect_ident()?);
            let _ = self.consume_keyword("ASC") || self.consume_keyword("DESC");
            if !self.consume_if(&Token::Comma) {
                break;
            }
        }
        self.expect_token(&Token::RParen)?;
        Ok(cols)
    }

    fn parse_index_columns(&mut self) -> Result<(Vec<String>, Vec<bool>), ToonDbError> {
        self.expect_token(&Token::LParen)?;
        let mut cols = Vec::new();
        let mut desc = Vec::new();
        loop {
            cols.push(self.expect_ident()?);
            let is_desc = if self.consume_keyword("DESC") {
                true
            } else {
                let _ = self.consume_keyword("ASC");
                false
            };
            desc.push(is_desc);
            if !self.consume_if(&Token::Comma) {
                break;
            }
        }
        self.expect_token(&Token::RParen)?;
        Ok((cols, desc))
    }

    fn parse_create_index(&mut self, unique: bool) -> Result<CreateIndexStmt, ToonDbError> {
        let if_not_exists = self.consume_if_not_exists()?;
        let name = self.parse_table_name()?;
        self.expect_keyword("ON")?;
        let table = self.parse_table_name()?;
        let (columns, descending) = self.parse_index_columns()?;
        if self.consume_keyword("WHERE") {
            let _ = self.parse_expr()?;
        }
        Ok(CreateIndexStmt {
            unique,
            if_not_exists,
            name,
            table,
            columns,
            descending,
        })
    }
}
impl Parser {
    fn parse_insert(&mut self) -> Result<InsertStmt, ToonDbError> {
        let mut or_ignore = false;
        let mut or_replace = false;
        if self.consume_keyword("OR") {
            if self.consume_keyword("IGNORE") {
                or_ignore = true;
            } else if self.consume_keyword("REPLACE") {
                or_replace = true;
            } else {
                return Err(ToonDbError::SqlSyntax(
                    "INSERT OR 뒤에는 IGNORE 또는 REPLACE가 필요합니다".into(),
                ));
            }
        }
        self.expect_keyword("INTO")?;
        let table = self.parse_table_name()?;
        let columns = if self.consume_if(&Token::LParen) {
            let mut cols = Vec::new();
            loop {
                cols.push(self.expect_ident()?);
                if !self.consume_if(&Token::Comma) {
                    break;
                }
            }
            self.expect_token(&Token::RParen)?;
            Some(cols)
        } else {
            None
        };
        self.expect_keyword("VALUES")?;
        let mut values = Vec::new();
        loop {
            self.expect_token(&Token::LParen)?;
            let mut row = Vec::new();
            loop {
                row.push(self.parse_expr()?);
                if !self.consume_if(&Token::Comma) {
                    break;
                }
            }
            self.expect_token(&Token::RParen)?;
            values.push(row);
            if !self.consume_if(&Token::Comma) {
                break;
            }
        }
        let on_conflict = if self.consume_keyword("ON") {
            self.expect_keyword("CONFLICT")?;
            let target_columns = if self.peek() == Some(&Token::LParen) {
                self.parse_paren_ident_list()?
            } else {
                Vec::new()
            };
            self.expect_keyword("DO")?;
            let action = if self.consume_keyword("NOTHING") {
                ConflictAction::DoNothing
            } else {
                self.expect_keyword("UPDATE")?;
                self.expect_keyword("SET")?;
                let assignments = self.parse_assignments()?;
                let where_clause = if self.consume_keyword("WHERE") {
                    Some(self.parse_expr()?)
                } else {
                    None
                };
                ConflictAction::DoUpdate {
                    assignments,
                    where_clause,
                }
            };
            Some(OnConflictClause {
                target_columns,
                action,
            })
        } else {
            None
        };
        let returning = self.parse_opt_returning()?;
        Ok(InsertStmt {
            or_ignore,
            or_replace,
            table,
            columns,
            values,
            on_conflict,
            returning,
        })
    }
}
impl Parser {
    fn parse_select(&mut self) -> Result<SelectStmt, ToonDbError> {
        let distinct = self.consume_keyword("DISTINCT");
        let items = self.parse_select_items()?;
        let from = if self.consume_keyword("FROM") {
            Some(self.parse_table_ref()?)
        } else {
            None
        };
        let mut joins = Vec::new();
        while from.is_some() {
            let kind = if self.consume_keyword("INNER") {
                self.expect_keyword("JOIN")?;
                Some(JoinKind::Inner)
            } else if self.consume_keyword("LEFT") {
                let _ = self.consume_keyword("OUTER");
                self.expect_keyword("JOIN")?;
                Some(JoinKind::Left)
            } else if self.consume_keyword("JOIN") {
                Some(JoinKind::Inner)
            } else {
                None
            };
            let Some(join_kind) = kind else {
                break;
            };
            let table = self.parse_table_ref()?;
            self.expect_keyword("ON")?;
            let on_expr = self.parse_expr()?;
            joins.push(JoinClause {
                kind: join_kind,
                table,
                on_expr,
            });
        }
        let where_clause = if self.consume_keyword("WHERE") {
            Some(self.parse_expr()?)
        } else {
            None
        };
        let group_by = if self.consume_keyword("GROUP") {
            self.expect_keyword("BY")?;
            self.parse_expr_list()?
        } else {
            Vec::new()
        };
        let order_by = if self.consume_keyword("ORDER") {
            self.expect_keyword("BY")?;
            self.parse_order_by_list()?
        } else {
            Vec::new()
        };
        let limit = if self.consume_keyword("LIMIT") {
            Some(self.parse_expr()?)
        } else {
            None
        };
        let offset = if self.consume_keyword("OFFSET") {
            Some(self.parse_expr()?)
        } else {
            None
        };
        Ok(SelectStmt {
            distinct,
            items,
            from,
            joins,
            where_clause,
            group_by,
            order_by,
            limit,
            offset,
        })
    }

    fn parse_update(&mut self) -> Result<UpdateStmt, ToonDbError> {
        let table = self.parse_table_name()?;
        self.expect_keyword("SET")?;
        let assignments = self.parse_assignments()?;
        let where_clause = if self.consume_keyword("WHERE") {
            Some(self.parse_expr()?)
        } else {
            None
        };
        let returning = self.parse_opt_returning()?;
        Ok(UpdateStmt {
            table,
            assignments,
            where_clause,
            returning,
        })
    }

    fn parse_delete(&mut self) -> Result<DeleteStmt, ToonDbError> {
        self.expect_keyword("FROM")?;
        let table = self.parse_table_name()?;
        let where_clause = if self.consume_keyword("WHERE") {
            Some(self.parse_expr()?)
        } else {
            None
        };
        let returning = self.parse_opt_returning()?;
        Ok(DeleteStmt {
            table,
            where_clause,
            returning,
        })
    }

    fn parse_assignments(&mut self) -> Result<Vec<(String, SqlExpr)>, ToonDbError> {
        let mut items = Vec::new();
        loop {
            let col = self.expect_ident()?;
            self.expect_token(&Token::Eq)?;
            let val = self.parse_expr()?;
            items.push((col, val));
            if !self.consume_if(&Token::Comma) {
                break;
            }
        }
        Ok(items)
    }

    fn parse_opt_returning(&mut self) -> Result<Vec<SelectItem>, ToonDbError> {
        if self.consume_keyword("RETURNING") {
            self.parse_select_items()
        } else {
            Ok(Vec::new())
        }
    }

    fn parse_select_items(&mut self) -> Result<Vec<SelectItem>, ToonDbError> {
        let mut items = Vec::new();
        loop {
            if self.consume_if(&Token::Star) {
                items.push(SelectItem::Wildcard);
            } else {
                let expr = self.parse_expr()?;
                if let SqlExpr::Column {
                    table: Some(tbl),
                    name,
                } = &expr
                {
                    if name == "*" {
                        items.push(SelectItem::QualifiedWildcard(tbl.clone()));
                        if !self.consume_if(&Token::Comma) {
                            break;
                        }
                        continue;
                    }
                }
                let alias = if self.consume_keyword("AS") || self.is_implicit_alias_start() {
                    Some(self.expect_ident()?)
                } else {
                    None
                };
                items.push(SelectItem::Expr { expr, alias });
            }
            if !self.consume_if(&Token::Comma) {
                break;
            }
        }
        Ok(items)
    }

    fn is_implicit_alias_start(&self) -> bool {
        let Some(Token::Ident(kw)) = self.peek() else {
            return false;
        };
        !matches!(
            kw.to_ascii_uppercase().as_str(),
            "FROM"
                | "WHERE"
                | "GROUP"
                | "ORDER"
                | "LIMIT"
                | "OFFSET"
                | "JOIN"
                | "INNER"
                | "LEFT"
                | "ON"
        )
    }

    fn parse_table_ref(&mut self) -> Result<TableRef, ToonDbError> {
        let name = self.parse_table_name()?;
        let alias = if self.consume_keyword("AS") || self.is_implicit_alias_start() {
            Some(self.expect_ident()?)
        } else {
            None
        };
        Ok(TableRef { name, alias })
    }

    fn parse_expr_list(&mut self) -> Result<Vec<SqlExpr>, ToonDbError> {
        let mut list = Vec::new();
        loop {
            list.push(self.parse_expr()?);
            if !self.consume_if(&Token::Comma) {
                break;
            }
        }
        Ok(list)
    }

    fn parse_order_by_list(&mut self) -> Result<Vec<OrderByItem>, ToonDbError> {
        let mut items = Vec::new();
        loop {
            let expr = self.parse_expr()?;
            let descending = if self.consume_keyword("DESC") {
                true
            } else {
                let _ = self.consume_keyword("ASC");
                false
            };
            items.push(OrderByItem { expr, descending });
            if !self.consume_if(&Token::Comma) {
                break;
            }
        }
        Ok(items)
    }
}
