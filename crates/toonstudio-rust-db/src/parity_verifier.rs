#![forbid(unsafe_code)]
//! PostgreSQL <-> `ToonDb` 행 수 · 순서 독립 다이제스트 · FK 정합성 동등성 검증 (`pg-migrate` 피처).

use crate::checksum_crypto::sha256;
use crate::fk_constraint::{build_sorted_parent_keys, validate_sorted_references};
use crate::pg_schema_catalog::introspect_public_tables;
use crate::pg_table_stream::{decode_pg_row_into_values, quote_pg_ident};
use crate::record_codec::{encode_row, DbValue};
use crate::storage_traits::{PageDevice, ToonDbError, WalJournalStore};
use crate::ToonDb;
use serde::Serialize;
use tokio_postgres::Client;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableParityResult {
    pub table: String,
    pub pg_rows: u64,
    pub tsdb_rows: u64,
    pub pg_digest_hex: String,
    pub tsdb_digest_hex: String,
    pub fk_checked_rows: usize,
    pub fk_error: Option<String>,
    pub matched: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParityReport {
    pub tables: Vec<TableParityResult>,
    pub all_matched: bool,
}

pub async fn verify_pg_parity<D: PageDevice, W: WalJournalStore>(
    pg: &Client,
    db: &mut ToonDb<D, W>,
) -> Result<ParityReport, ToonDbError> {
    let pg_tables = introspect_public_tables(pg).await?;
    pg.batch_execute("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .await
        .map_err(|e| ToonDbError::Io(format!("PG 패리티 검증 스냅샷 시작 실패: {e}")))?;

    let res = verify_tables_inner(pg, db, &pg_tables).await;
    let _ = pg.batch_execute("COMMIT").await;
    let results = res?;
    let all_matched = results.iter().all(|r| r.matched);
    Ok(ParityReport {
        tables: results,
        all_matched,
    })
}

async fn verify_tables_inner<D: PageDevice, W: WalJournalStore>(
    pg: &Client,
    db: &mut ToonDb<D, W>,
    pg_tables: &[crate::pg_schema_catalog::PgTableDef],
) -> Result<Vec<TableParityResult>, ToonDbError> {
    let mut results = Vec::with_capacity(pg_tables.len());
    for pg_def in pg_tables {
        let Some(schema) = db.storage_mut().get_table(None, &pg_def.name).cloned() else {
            results.push(TableParityResult {
                table: pg_def.name.clone(),
                pg_rows: 0,
                tsdb_rows: 0,
                pg_digest_hex: String::new(),
                tsdb_digest_hex: String::new(),
                fk_checked_rows: 0,
                fk_error: Some(format!("ToonDb에 테이블이 없습니다: {}", pg_def.name)),
                matched: false,
            });
            continue;
        };

        let tsdb_rows = db.storage_mut().scan_table_rows(None, &schema.name)?;
        let tsdb_count = tsdb_rows.len() as u64;
        let tsdb_digest = compute_multiset_digest(tsdb_rows.iter().map(|(_, row)| row.as_slice()))?;

        let select_cols = pg_def
            .columns
            .iter()
            .map(|c| format!("{}::text", quote_pg_ident(&c.name)))
            .collect::<Vec<_>>()
            .join(", ");
        let mut pg_digests = [0u8; 32];
        let mut pg_count = 0u64;
        if !select_cols.is_empty() {
            let q = format!(
                "SELECT {select_cols} FROM public.{}",
                quote_pg_ident(&pg_def.name)
            );
            let rows = pg.query(&q, &[]).await.map_err(|e| {
                ToonDbError::Io(format!("PG 패리티 쿼리 실패({}): {e}", pg_def.name))
            })?;
            pg_count = rows.len() as u64;
            let mut decoded_rows = Vec::with_capacity(rows.len());
            for r in &rows {
                decoded_rows.push(decode_pg_row_into_values(r, &schema.columns)?);
            }
            pg_digests = compute_multiset_digest(decoded_rows.iter().map(Vec::as_slice))?;
        }

        let (fk_checked_rows, fk_error) = check_table_fks(db, &schema, &tsdb_rows);
        let pg_hex = crate::wal_shipper::hex_encode(&pg_digests);
        let tsdb_hex = crate::wal_shipper::hex_encode(&tsdb_digest);
        let matched = pg_count == tsdb_count && pg_hex == tsdb_hex && fk_error.is_none();

        results.push(TableParityResult {
            table: pg_def.name.clone(),
            pg_rows: pg_count,
            tsdb_rows: tsdb_count,
            pg_digest_hex: pg_hex,
            tsdb_digest_hex: tsdb_hex,
            fk_checked_rows,
            fk_error,
            matched,
        });
    }
    Ok(results)
}

fn check_table_fks<D: PageDevice, W: WalJournalStore>(
    db: &mut ToonDb<D, W>,
    schema: &crate::catalog_codec::TableSchema,
    child_rows: &[(Vec<u8>, Vec<DbValue>)],
) -> (usize, Option<String>) {
    let mut total_checked = 0usize;
    for fk in &schema.foreign_keys {
        let Some(parent_schema) = db.storage_mut().get_table(None, &fk.ref_table).cloned() else {
            return (
                total_checked,
                Some(format!("부모 테이블 누락: {}", fk.ref_table)),
            );
        };
        let parent_rows = match db.storage_mut().scan_table_rows(None, &parent_schema.name) {
            Ok(r) => r,
            Err(e) => return (total_checked, Some(e.to_string())),
        };
        let ref_cols = if fk.ref_columns.is_empty() {
            &parent_schema.primary_key
        } else {
            &fk.ref_columns
        };
        let p_idxs: Vec<usize> = ref_cols
            .iter()
            .filter_map(|c| parent_schema.col_index(c))
            .collect();
        let c_idxs: Vec<usize> = fk
            .columns
            .iter()
            .filter_map(|c| schema.col_index(c))
            .collect();
        if p_idxs.len() != ref_cols.len() || c_idxs.len() != fk.columns.len() {
            return (total_checked, Some("FK 컬럼 매핑 불일치".into()));
        }
        let sorted_parents = match build_sorted_parent_keys(&parent_rows, &p_idxs) {
            Ok(k) => k,
            Err(e) => return (total_checked, Some(e.to_string())),
        };
        let label = format!("{}.{}", schema.name, fk.ref_table);
        match validate_sorted_references(&sorted_parents, child_rows, &c_idxs, &label) {
            Ok(n) => total_checked += n,
            Err(e) => return (total_checked, Some(e.to_string())),
        }
    }
    (total_checked, None)
}

pub fn compute_multiset_digest<'a>(
    rows: impl Iterator<Item = &'a [DbValue]>,
) -> Result<[u8; 32], ToonDbError> {
    let mut acc = [0u64; 4];
    for row in rows {
        let encoded = encode_row(row)?;
        let h = sha256(&encoded);
        for (i, slot) in acc.iter_mut().enumerate() {
            let chunk = u64::from_le_bytes(h[i * 8..i * 8 + 8].try_into().unwrap_or([0u8; 8]));
            *slot = slot.wrapping_add(chunk);
        }
    }
    let mut out = [0u8; 32];
    for (i, slot) in acc.iter().enumerate() {
        out[i * 8..i * 8 + 8].copy_from_slice(&slot.to_le_bytes());
    }
    Ok(out)
}
