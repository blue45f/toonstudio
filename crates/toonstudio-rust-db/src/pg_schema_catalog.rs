#![forbid(unsafe_code)]
//! PostgreSQL `pg_catalog` 스키마 인트로스펙션 · 타입 매핑 · `"user"` 계층-0 DAG 위상 정렬 (`pg-migrate` 피처).

use crate::catalog_codec::{TableColumnSchema, TableIndexSchema, TableSchema};
use crate::fk_constraint::{ForeignKeyAction, ForeignKeyConstraint};
use crate::record_codec::ColumnType;
use crate::storage_traits::ToonDbError;
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use tokio_postgres::Client;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PgColumnDef {
    pub name: String,
    pub pg_type: String,
    pub not_null: bool,
    pub default_expr_sql: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PgIndexDef {
    pub name: String,
    pub unique: bool,
    pub columns: Vec<String>,
    pub descending: Vec<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PgTableDef {
    pub name: String,
    pub columns: Vec<PgColumnDef>,
    pub primary_key: Vec<String>,
    pub unique_sets: Vec<Vec<String>>,
    pub foreign_keys: Vec<ForeignKeyConstraint>,
    pub indexes: Vec<PgIndexDef>,
}

pub async fn introspect_public_tables(client: &Client) -> Result<Vec<PgTableDef>, ToonDbError> {
    let tbl_rows = client
        .query(
            "SELECT c.oid::bigint, c.relname \
             FROM pg_catalog.pg_class c \
             JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace \
             WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') \
             ORDER BY c.relname",
            &[],
        )
        .await
        .map_err(|e| ToonDbError::Io(format!("PG 테이블 목록 조회 실패: {e}")))?;

    let mut out = Vec::with_capacity(tbl_rows.len());
    for row in tbl_rows {
        let oid: i64 = row.get(0);
        let name: String = row.get(1);
        let columns = query_table_columns(client, oid).await?;
        let (primary_key, unique_sets, foreign_keys) = query_table_constraints(client, oid).await?;
        let indexes = query_table_indexes(client, oid).await?;
        out.push(PgTableDef {
            name,
            columns,
            primary_key,
            unique_sets,
            foreign_keys,
            indexes,
        });
    }
    Ok(out)
}

async fn query_table_columns(
    client: &Client,
    table_oid: i64,
) -> Result<Vec<PgColumnDef>, ToonDbError> {
    let rows = client
        .query(
            "SELECT a.attname, \
                    pg_catalog.format_type(a.atttypid, a.atttypmod), \
                    a.attnotnull, \
                    pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) \
             FROM pg_catalog.pg_attribute a \
             LEFT JOIN pg_catalog.pg_attrdef ad \
               ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum \
             WHERE a.attrelid = $1::oid AND a.attnum > 0 AND NOT a.attisdropped \
             ORDER BY a.attnum",
            &[&(table_oid as u32)],
        )
        .await
        .map_err(|e| ToonDbError::Io(format!("PG 컬럼 조회 실패: {e}")))?;

    Ok(rows
        .into_iter()
        .map(|r| PgColumnDef {
            name: r.get(0),
            pg_type: r.get(1),
            not_null: r.get(2),
            default_expr_sql: r.get(3),
        })
        .collect())
}

async fn query_table_constraints(
    client: &Client,
    table_oid: i64,
) -> Result<(Vec<String>, Vec<Vec<String>>, Vec<ForeignKeyConstraint>), ToonDbError> {
    let rows = client
        .query(
            "SELECT con.conname, \
                    con.contype::text, \
                    con.confdeltype::text, \
                    con.confupdtype::text, \
                    COALESCE(rc.relname, ''), \
                    ARRAY( \
                      SELECT a.attname FROM unnest(con.conkey) WITH ORDINALITY k(num, ord) \
                      JOIN pg_catalog.pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.num \
                      ORDER BY k.ord \
                    ), \
                    ARRAY( \
                      SELECT ra.attname FROM unnest(con.confkey) WITH ORDINALITY fk(num, ord) \
                      JOIN pg_catalog.pg_attribute ra ON ra.attrelid = con.confrelid AND ra.attnum = fk.num \
                      ORDER BY fk.ord \
                    ) \
             FROM pg_catalog.pg_constraint con \
             LEFT JOIN pg_catalog.pg_class rc ON rc.oid = con.confrelid \
             WHERE con.conrelid = $1::oid AND con.contype IN ('p', 'u', 'f') \
             ORDER BY con.contype, con.conname",
            &[&(table_oid as u32)],
        )
        .await
        .map_err(|e| ToonDbError::Io(format!("PG 제약 조건 조회 실패: {e}")))?;

    let mut pk = Vec::new();
    let mut uniques = Vec::new();
    let mut fks = Vec::new();
    for r in rows {
        let cname: String = r.get(0);
        let contype: String = r.get(1);
        let del_code: String = r.get(2);
        let upd_code: String = r.get(3);
        let ref_table: String = r.get(4);
        let cols: Vec<String> = r.get(5);
        let ref_cols: Vec<String> = r.get(6);
        match contype.as_str() {
            "p" => pk = cols,
            "u" => uniques.push(cols),
            "f" => fks.push(ForeignKeyConstraint {
                name: Some(cname),
                columns: cols,
                ref_table,
                ref_columns: ref_cols,
                on_delete: map_pg_fk_action(&del_code),
                on_update: map_pg_fk_action(&upd_code),
            }),
            _ => {}
        }
    }
    Ok((pk, uniques, fks))
}

async fn query_table_indexes(
    client: &Client,
    table_oid: i64,
) -> Result<Vec<PgIndexDef>, ToonDbError> {
    let rows = client
        .query(
            "SELECT ic.relname, \
                    ix.indisunique, \
                    ARRAY( \
                      SELECT a.attname FROM unnest(ix.indkey) WITH ORDINALITY k(num, ord) \
                      JOIN pg_catalog.pg_attribute a ON a.attrelid = ix.indrelid AND a.attnum = k.num \
                      WHERE k.num > 0 ORDER BY k.ord \
                    ) \
             FROM pg_catalog.pg_index ix \
             JOIN pg_catalog.pg_class ic ON ic.oid = ix.indexrelid \
             WHERE ix.indrelid = $1::oid AND NOT ix.indisprimary \
               AND ix.indpred IS NULL \
             ORDER BY ic.relname",
            &[&(table_oid as u32)],
        )
        .await
        .map_err(|e| ToonDbError::Io(format!("PG 인덱스 조회 실패: {e}")))?;

    Ok(rows
        .into_iter()
        .filter_map(|r| {
            let cols: Vec<String> = r.get(2);
            if cols.is_empty() {
                return None;
            }
            let descending = vec![false; cols.len()];
            Some(PgIndexDef {
                name: r.get(0),
                unique: r.get(1),
                columns: cols,
                descending,
            })
        })
        .collect())
}

pub fn map_pg_fk_action(code: &str) -> ForeignKeyAction {
    match code {
        "r" => ForeignKeyAction::Restrict,
        "c" => ForeignKeyAction::Cascade,
        "n" => ForeignKeyAction::SetNull,
        "d" => ForeignKeyAction::SetDefault,
        _ => ForeignKeyAction::NoAction,
    }
}

pub fn map_pg_type_to_column_type(pg_type: &str) -> ColumnType {
    let lower = pg_type.trim().to_ascii_lowercase();
    let base = lower.split('(').next().unwrap_or(&lower).trim();
    match base {
        "smallint" | "integer" | "bigint" | "boolean" | "int2" | "int4" | "int8" => {
            ColumnType::Integer
        }
        "real" | "double precision" | "float4" | "float8" => ColumnType::Real,
        "numeric" | "decimal" => ColumnType::Decimal(parse_pg_numeric_spec(&lower)),
        "json" | "jsonb" => ColumnType::Jsonb,
        "bytea" => ColumnType::Blob,
        "vector" => ColumnType::F32Vec(parse_pg_dim(&lower)),
        _ => ColumnType::Text,
    }
}

fn parse_pg_numeric_spec(lower: &str) -> Option<(u16, u16)> {
    let inner = lower.split('(').nth(1)?.split(')').next()?;
    let mut parts = inner.split(',').map(|p| p.trim().parse::<u16>().ok());
    let p = parts.next()??;
    let s = parts.next().flatten().unwrap_or(0);
    Some((p, s))
}

fn parse_pg_dim(lower: &str) -> Option<usize> {
    let inner = lower.split('(').nth(1)?.split(')').next()?;
    inner.trim().parse::<usize>().ok()
}

pub fn topo_sort_tables(tables: &[PgTableDef]) -> Result<Vec<String>, ToonDbError> {
    let mut names_by_lower: BTreeMap<String, String> = BTreeMap::new();
    for t in tables {
        names_by_lower.insert(t.name.to_ascii_lowercase(), t.name.clone());
    }
    let mut in_deg: BTreeMap<String, usize> = BTreeMap::new();
    let mut dependents: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for t in tables {
        let lower = t.name.to_ascii_lowercase();
        in_deg.entry(lower.clone()).or_insert(0);
        for fk in &t.foreign_keys {
            let parent_lower = fk.ref_table.to_ascii_lowercase();
            if parent_lower != lower
                && names_by_lower.contains_key(&parent_lower)
                && dependents
                    .entry(parent_lower)
                    .or_default()
                    .insert(lower.clone())
            {
                *in_deg.entry(lower.clone()).or_insert(0) += 1;
            }
        }
    }
    let mut zero: BTreeSet<String> = in_deg
        .iter()
        .filter(|&(_, &deg)| deg == 0)
        .map(|(k, _)| k.clone())
        .collect();
    let mut queue = VecDeque::new();
    if zero.remove("user") {
        queue.push_back("user".to_string());
    }
    for k in zero {
        queue.push_back(k);
    }

    let mut ordered = Vec::with_capacity(tables.len());
    while let Some(curr) = queue.pop_front() {
        if let Some(orig) = names_by_lower.get(&curr) {
            ordered.push(orig.clone());
        }
        if let Some(children) = dependents.get(&curr) {
            for ch in children {
                if let Some(deg) = in_deg.get_mut(ch) {
                    *deg = deg.saturating_sub(1);
                    if *deg == 0 {
                        queue.push_back(ch.clone());
                    }
                }
            }
        }
    }
    if ordered.len() != tables.len() {
        let remaining: Vec<String> = in_deg
            .into_iter()
            .filter(|(_, deg)| *deg > 0)
            .filter_map(|(k, _)| names_by_lower.get(&k).cloned())
            .collect();
        return Err(ToonDbError::ConstraintViolation(format!(
            "PG 스키마 FK DAG 순환 참조 감지(계층 정렬 불가): {}",
            remaining.join(", ")
        )));
    }
    Ok(ordered)
}

pub fn build_toon_table_schema(pg: &PgTableDef) -> TableSchema {
    let columns = pg
        .columns
        .iter()
        .map(|c| {
            let is_unique = pg
                .unique_sets
                .iter()
                .any(|u| u.len() == 1 && u[0].eq_ignore_ascii_case(&c.name));
            TableColumnSchema {
                name: c.name.clone(),
                col_type: map_pg_type_to_column_type(&c.pg_type),
                not_null: c.not_null,
                unique: is_unique,
                default_expr: None,
                check_exprs: Vec::new(),
            }
        })
        .collect();
    let indexes = pg
        .indexes
        .iter()
        .map(|ix| TableIndexSchema {
            name: ix.name.clone(),
            unique: ix.unique,
            columns: ix.columns.clone(),
            descending: ix.descending.clone(),
            root_page: 0,
            created_txn_id: 1,
        })
        .collect();
    TableSchema {
        name: pg.name.clone(),
        columns,
        primary_key: pg.primary_key.clone(),
        unique_sets: pg.unique_sets.clone(),
        table_checks: Vec::new(),
        foreign_keys: pg.foreign_keys.clone(),
        indexes,
        root_page: 0,
        next_rowid: 1,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tbl(name: &str, refs: &[&str]) -> PgTableDef {
        PgTableDef {
            name: name.into(),
            columns: vec![PgColumnDef {
                name: "id".into(),
                pg_type: "text".into(),
                not_null: true,
                default_expr_sql: None,
            }],
            primary_key: vec!["id".into()],
            unique_sets: Vec::new(),
            foreign_keys: refs
                .iter()
                .map(|r| ForeignKeyConstraint {
                    name: None,
                    columns: vec!["ref_id".into()],
                    ref_table: (*r).into(),
                    ref_columns: vec!["id".into()],
                    on_delete: ForeignKeyAction::NoAction,
                    on_update: ForeignKeyAction::NoAction,
                })
                .collect(),
            indexes: Vec::new(),
        }
    }

    #[test]
    fn topo_sort_places_user_at_layer_zero_and_breaks_cycles_fail_closed() {
        let tables = vec![
            tbl("commerce_order", &["user", "creator_work"]),
            tbl("creator_work", &["user"]),
            tbl("user", &["user"]),
        ];
        let ordered = topo_sort_tables(&tables).unwrap();
        assert_eq!(ordered, vec!["user", "creator_work", "commerce_order"]);

        let cyc = vec![tbl("a", &["b"]), tbl("b", &["a"])];
        assert!(topo_sort_tables(&cyc).is_err());
    }
}
