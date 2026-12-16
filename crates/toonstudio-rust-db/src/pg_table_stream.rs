#![forbid(unsafe_code)]
//! PostgreSQL `REPEATABLE READ` 일관 스냅샷 기반 테이블 스트리밍 이관 (`pg-migrate` 피처).

use crate::foreign_key_enforce::validate_row_foreign_keys;
use crate::pg_schema_catalog::{
    build_toon_table_schema, introspect_public_tables, topo_sort_tables, PgTableDef,
};
use crate::record_codec::{encode_composite_key, ColumnType, DbValue};
use crate::sql_eval::coerce_value_for_column;
use crate::storage_traits::{PageDevice, ToonDbError, WalJournalStore};
use crate::ToonDb;
use std::collections::BTreeMap;
use tokio_postgres::{Client, Row};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TableMigrationResult {
    pub table: String,
    pub rows_migrated: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigrationReport {
    pub tables: Vec<TableMigrationResult>,
    pub total_rows: u64,
    pub checkpoint_seq: u64,
}

pub async fn migrate_pg_to_toondb<D: PageDevice, W: WalJournalStore>(
    pg: &Client,
    db: &mut ToonDb<D, W>,
    batch_rows: usize,
) -> Result<MigrationReport, ToonDbError> {
    let tables = introspect_public_tables(pg).await?;
    let order = topo_sort_tables(&tables)?;
    let by_name: BTreeMap<String, PgTableDef> =
        tables.into_iter().map(|t| (t.name.clone(), t)).collect();

    pg.batch_execute("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .await
        .map_err(|e| ToonDbError::Io(format!("PG REPEATABLE READ 스냅샷 시작 실패: {e}")))?;

    let stream_res = stream_all_ordered(pg, db, &order, &by_name, batch_rows.max(1)).await;
    let _ = pg.batch_execute("COMMIT").await;
    let table_results = stream_res?;
    let total_rows = table_results.iter().map(|r| r.rows_migrated).sum();
    let ckpt = db.checkpoint()?;
    Ok(MigrationReport {
        tables: table_results,
        total_rows,
        checkpoint_seq: ckpt.checkpoint_seq,
    })
}

async fn stream_all_ordered<D: PageDevice, W: WalJournalStore>(
    pg: &Client,
    db: &mut ToonDb<D, W>,
    order: &[String],
    by_name: &BTreeMap<String, PgTableDef>,
    batch_rows: usize,
) -> Result<Vec<TableMigrationResult>, ToonDbError> {
    let mut results = Vec::with_capacity(order.len());
    for tbl_name in order {
        let Some(pg_def) = by_name.get(tbl_name) else {
            continue;
        };
        let schema = build_toon_table_schema(pg_def);
        let setup_txn = db.begin()?;
        if db
            .storage_mut()
            .get_table(Some(setup_txn), &schema.name)
            .is_none()
        {
            db.storage_mut().put_table(setup_txn, schema.clone())?;
        }
        db.commit(setup_txn)?;

        let count = stream_single_table(pg, db, pg_def, &schema, batch_rows).await?;
        results.push(TableMigrationResult {
            table: schema.name,
            rows_migrated: count,
        });
    }
    Ok(results)
}

async fn stream_single_table<D: PageDevice, W: WalJournalStore>(
    pg: &Client,
    db: &mut ToonDb<D, W>,
    pg_def: &PgTableDef,
    schema: &crate::catalog_codec::TableSchema,
    batch_rows: usize,
) -> Result<u64, ToonDbError> {
    let select_list = pg_def
        .columns
        .iter()
        .map(|c| format!("{}::text", quote_pg_ident(&c.name)))
        .collect::<Vec<_>>()
        .join(", ");
    if select_list.is_empty() {
        return Ok(0);
    }
    let order_clause = if pg_def.primary_key.is_empty() {
        String::new()
    } else {
        let cols = pg_def
            .primary_key
            .iter()
            .map(|c| quote_pg_ident(c))
            .collect::<Vec<_>>()
            .join(", ");
        format!(" ORDER BY {cols}")
    };

    let mut offset: i64 = 0;
    let limit = batch_rows as i64;
    let mut total_rows = 0u64;
    let mut next_rowid: i64 = 1;

    loop {
        let sql = format!(
            "SELECT {select_list} FROM public.{}{order_clause} LIMIT $1 OFFSET $2",
            quote_pg_ident(&pg_def.name)
        );
        let rows = pg.query(&sql, &[&limit, &offset]).await.map_err(|e| {
            ToonDbError::Io(format!("PG 테이블({}) 스트리밍 실패: {e}", pg_def.name))
        })?;
        if rows.is_empty() {
            break;
        }
        let batch_len = rows.len() as i64;
        let txn_id = db.begin()?;
        let res: Result<(), ToonDbError> = (|| {
            for r in &rows {
                let decoded = decode_pg_row_into_values(r, &schema.columns)?;
                validate_row_foreign_keys(db.storage_mut(), txn_id, schema, &decoded)?;
                let pk_bytes = build_row_pk(schema, &decoded, &mut next_rowid)?;
                db.storage_mut()
                    .stage_row_write(txn_id, &schema.name, pk_bytes, decoded)?;
            }
            Ok(())
        })();
        if let Err(err) = res {
            let _ = db.rollback(txn_id);
            return Err(err);
        }
        db.commit(txn_id)?;
        total_rows += rows.len() as u64;
        offset += batch_len;
        if batch_len < limit {
            break;
        }
    }
    Ok(total_rows)
}

pub fn decode_pg_row_into_values(
    row: &Row,
    cols: &[crate::catalog_codec::TableColumnSchema],
) -> Result<Vec<DbValue>, ToonDbError> {
    let mut out = Vec::with_capacity(cols.len());
    for (idx, col) in cols.iter().enumerate() {
        let raw_opt: Option<String> = row.get(idx);
        let val = match raw_opt {
            None => DbValue::Null,
            Some(txt) => parse_text_for_col(&txt, &col.col_type)?,
        };
        out.push(val);
    }
    Ok(out)
}

pub fn parse_text_for_col(txt: &str, col_type: &ColumnType) -> Result<DbValue, ToonDbError> {
    match col_type {
        ColumnType::Integer => {
            let lower = txt.trim().to_ascii_lowercase();
            let raw = if lower == "t" || lower == "true" {
                DbValue::Int64(1)
            } else if lower == "f" || lower == "false" {
                DbValue::Int64(0)
            } else {
                DbValue::Text(txt.to_string())
            };
            coerce_value_for_column(raw, col_type)
        }
        ColumnType::Blob => {
            if let Some(hex_part) = txt.strip_prefix("\\x") {
                let bytes = decode_hex_bytes(hex_part)?;
                Ok(DbValue::Blob(bytes))
            } else {
                Ok(DbValue::Blob(txt.as_bytes().to_vec()))
            }
        }
        _ => coerce_value_for_column(DbValue::Text(txt.to_string()), col_type),
    }
}

fn build_row_pk(
    schema: &crate::catalog_codec::TableSchema,
    row: &[DbValue],
    next_rowid: &mut i64,
) -> Result<Vec<u8>, ToonDbError> {
    if schema.primary_key.is_empty() {
        let id = *next_rowid;
        *next_rowid += 1;
        return encode_composite_key(&[DbValue::Int64(id)]);
    }
    let mut vals = Vec::with_capacity(schema.primary_key.len());
    for pk in &schema.primary_key {
        let idx = schema
            .col_index(pk)
            .ok_or_else(|| ToonDbError::UnknownColumn(format!("{}.{}", schema.name, pk)))?;
        vals.push(row[idx].clone());
    }
    encode_composite_key(&vals)
}

pub fn quote_pg_ident(ident: &str) -> String {
    format!("\"{}\"", ident.replace('"', "\"\""))
}

fn decode_hex_bytes(hex: &str) -> Result<Vec<u8>, ToonDbError> {
    if !hex.len().is_multiple_of(2) {
        return Err(ToonDbError::Corrupted {
            context: "PG bytea hex 길이 홀수".into(),
        });
    }
    let mut out = Vec::with_capacity(hex.len() / 2);
    for chunk in hex.as_bytes().as_chunks::<2>().0 {
        let s = std::str::from_utf8(chunk).map_err(|_| ToonDbError::Corrupted {
            context: "bytea UTF-8 오류".into(),
        })?;
        let byte = u8::from_str_radix(s, 16).map_err(|_| ToonDbError::Corrupted {
            context: "bytea hex 오류".into(),
        })?;
        out.push(byte);
    }
    Ok(out)
}
