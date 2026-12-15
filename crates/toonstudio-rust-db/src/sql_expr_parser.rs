#![forbid(unsafe_code)]
//! SQL 표현식 파싱 (`OR`/`AND`/비교/`IN`/`BETWEEN`/`LIKE`/산술/함수/리터럴).

use crate::sql_ast::{BinaryOp, LiteralValue, SqlExpr, UnaryOp};
use crate::sql_parser::Parser;
use crate::sql_tokenizer::Token;
use crate::storage_traits::ToonDbError;

const MAX_SQL_EXPR_DEPTH: usize = 64;

impl Parser {
    fn with_expr_depth<T>(
        &mut self,
        f: impl FnOnce(&mut Self) -> Result<T, ToonDbError>,
    ) -> Result<T, ToonDbError> {
        if self.expr_depth >= MAX_SQL_EXPR_DEPTH {
            return Err(ToonDbError::SqlSyntax(format!(
                "SQL 표현식 재귀 깊이 상한({MAX_SQL_EXPR_DEPTH})을 초과했습니다"
            )));
        }
        self.expr_depth += 1;
        let res = f(self);
        self.expr_depth -= 1;
        res
    }

    pub(crate) fn parse_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        self.with_expr_depth(Self::parse_or_expr)
    }

    fn parse_or_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        let mut left = self.parse_and_expr()?;
        while self.consume_keyword("OR") {
            let right = self.parse_and_expr()?;
            left = SqlExpr::Binary {
                left: Box::new(left),
                op: BinaryOp::Or,
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_and_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        let mut left = self.parse_not_expr()?;
        while self.consume_keyword("AND") {
            let right = self.parse_not_expr()?;
            left = SqlExpr::Binary {
                left: Box::new(left),
                op: BinaryOp::And,
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_not_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        if self.consume_keyword("NOT") {
            let inner = self.with_expr_depth(Self::parse_not_expr)?;
            return Ok(SqlExpr::Unary {
                op: UnaryOp::Not,
                expr: Box::new(inner),
            });
        }
        self.parse_cmp_expr()
    }
}
impl Parser {
    fn parse_cmp_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        let mut left = self.parse_concat_expr()?;
        loop {
            if self.consume_keyword("IS") {
                let negated = self.consume_keyword("NOT");
                if self.consume_keyword("NULL") {
                    left = SqlExpr::IsNull {
                        expr: Box::new(left),
                        negated,
                    };
                    continue;
                }
                return Err(ToonDbError::SqlSyntax(
                    "IS 뒤에는 NULL 또는 NOT NULL이 필요합니다".into(),
                ));
            }
            let negated = self.consume_keyword("NOT");
            if self.consume_keyword("IN") {
                self.expect_token(&Token::LParen)?;
                let mut list = Vec::new();
                if !self.consume_if(&Token::RParen) {
                    loop {
                        list.push(self.parse_expr()?);
                        if !self.consume_if(&Token::Comma) {
                            break;
                        }
                    }
                    self.expect_token(&Token::RParen)?;
                }
                left = SqlExpr::InList {
                    expr: Box::new(left),
                    list,
                    negated,
                };
                continue;
            }
            if self.consume_keyword("BETWEEN") {
                let low = self.parse_concat_expr()?;
                self.expect_keyword("AND")?;
                let high = self.parse_concat_expr()?;
                left = SqlExpr::Between {
                    expr: Box::new(left),
                    low: Box::new(low),
                    high: Box::new(high),
                    negated,
                };
                continue;
            }
            if self.consume_keyword("LIKE") {
                let pattern = self.parse_concat_expr()?;
                left = SqlExpr::Like {
                    expr: Box::new(left),
                    pattern: Box::new(pattern),
                    negated,
                    case_sensitive: false,
                };
                continue;
            }
            if self.consume_keyword("GLOB") {
                let pattern = self.parse_concat_expr()?;
                left = SqlExpr::Like {
                    expr: Box::new(left),
                    pattern: Box::new(pattern),
                    negated,
                    case_sensitive: true,
                };
                continue;
            }
            if negated {
                return Err(ToonDbError::SqlSyntax(
                    "예상치 못한 NOT 키워드입니다".into(),
                ));
            }
            let op = match self.peek() {
                Some(Token::Eq) => Some(BinaryOp::Eq),
                Some(Token::Ne) => Some(BinaryOp::Ne),
                Some(Token::Lt) => Some(BinaryOp::Lt),
                Some(Token::Le) => Some(BinaryOp::Le),
                Some(Token::Gt) => Some(BinaryOp::Gt),
                Some(Token::Ge) => Some(BinaryOp::Ge),
                _ => None,
            };
            let Some(cmp_op) = op else {
                break;
            };
            self.advance();
            let right = self.parse_concat_expr()?;
            left = SqlExpr::Binary {
                left: Box::new(left),
                op: cmp_op,
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_concat_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        let mut left = self.parse_add_expr()?;
        while self.consume_if(&Token::Concat) {
            let right = self.parse_add_expr()?;
            left = SqlExpr::Binary {
                left: Box::new(left),
                op: BinaryOp::Concat,
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_add_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        let mut left = self.parse_mul_expr()?;
        loop {
            let op = match self.peek() {
                Some(Token::Plus) => BinaryOp::Add,
                Some(Token::Minus) => BinaryOp::Sub,
                _ => break,
            };
            self.advance();
            let right = self.parse_mul_expr()?;
            left = SqlExpr::Binary {
                left: Box::new(left),
                op,
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_mul_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        let mut left = self.parse_unary_expr()?;
        loop {
            let op = match self.peek() {
                Some(Token::Star) => BinaryOp::Mul,
                Some(Token::Slash) => BinaryOp::Div,
                _ => break,
            };
            self.advance();
            let right = self.parse_unary_expr()?;
            left = SqlExpr::Binary {
                left: Box::new(left),
                op,
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_unary_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        if self.consume_if(&Token::Minus) {
            let inner = self.with_expr_depth(Self::parse_unary_expr)?;
            return Ok(SqlExpr::Unary {
                op: UnaryOp::Neg,
                expr: Box::new(inner),
            });
        }
        let _ = self.consume_if(&Token::Plus);
        let expr = self.parse_primary_expr()?;
        while self.consume_if(&Token::DoubleColon) {
            let _cast_ty = self.expect_ident()?;
        }
        Ok(expr)
    }

    pub(crate) fn parse_primary_expr(&mut self) -> Result<SqlExpr, ToonDbError> {
        let Some(tok) = self.advance() else {
            return Err(ToonDbError::SqlSyntax("예기치 않은 표현식 끝".into()));
        };
        match tok {
            Token::IntLit(v) => Ok(SqlExpr::Literal(LiteralValue::Int(v))),
            Token::FloatLit(v) => Ok(SqlExpr::Literal(LiteralValue::Float(v))),
            Token::StringLit(s) => Ok(SqlExpr::Literal(LiteralValue::Text(s))),
            Token::BlobLit(b) => Ok(SqlExpr::Literal(LiteralValue::Blob(b))),
            Token::Param(idx) => Ok(SqlExpr::Param(idx)),
            Token::PositionalParam => {
                let idx = self.next_positional;
                self.next_positional += 1;
                Ok(SqlExpr::Param(idx))
            }
            Token::LParen => {
                let inner = self.parse_expr()?;
                self.expect_token(&Token::RParen)?;
                Ok(inner)
            }
            Token::Ident(name) => self.parse_ident_or_call(name),
            other => Err(ToonDbError::SqlSyntax(format!(
                "예상치 않은 표현식 토큰: {other:?}"
            ))),
        }
    }

    fn parse_ident_or_call(&mut self, name: String) -> Result<SqlExpr, ToonDbError> {
        if name.eq_ignore_ascii_case("NULL") {
            return Ok(SqlExpr::Literal(LiteralValue::Null));
        }
        if name.eq_ignore_ascii_case("TRUE") {
            return Ok(SqlExpr::Literal(LiteralValue::Bool(true)));
        }
        if name.eq_ignore_ascii_case("FALSE") {
            return Ok(SqlExpr::Literal(LiteralValue::Bool(false)));
        }
        if name.eq_ignore_ascii_case("CURRENT_TIMESTAMP") {
            return Ok(SqlExpr::Literal(LiteralValue::CurrentTimestamp));
        }
        if name.eq_ignore_ascii_case("CAST") && self.consume_if(&Token::LParen) {
            let inner = self.parse_expr()?;
            self.expect_keyword("AS")?;
            let _ty = self.expect_ident()?;
            self.expect_token(&Token::RParen)?;
            return Ok(inner);
        }
        if self.consume_if(&Token::LParen) {
            let mut args = Vec::new();
            let mut star = false;
            if self.consume_if(&Token::Star) {
                star = true;
            } else if !self.consume_if(&Token::RParen) {
                loop {
                    args.push(self.parse_expr()?);
                    if !self.consume_if(&Token::Comma) {
                        break;
                    }
                }
                self.expect_token(&Token::RParen)?;
                return Ok(SqlExpr::Function { name, args, star });
            }
            self.expect_token(&Token::RParen)?;
            return Ok(SqlExpr::Function { name, args, star });
        }
        if self.consume_if(&Token::Dot) {
            let col = if self.consume_if(&Token::Star) {
                "*".to_string()
            } else {
                self.expect_ident()?
            };
            return Ok(SqlExpr::Column {
                table: Some(name),
                name: col,
            });
        }
        Ok(SqlExpr::Column { table: None, name })
    }
}
