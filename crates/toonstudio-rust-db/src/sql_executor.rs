#![forbid(unsafe_code)]
//! SQLite/libSQL 방언 실행기 (DDL, CRUD, ON CONFLICT, JOIN, 집계, 트랜잭션, RAG 훅).

use crate::catalog_codec::{TableColumnSchema, TableIndexSchema, TableSchema};
use crate::mvcc_txn::MvccStorageEngine;
use crate::record_codec::{ColumnType, DbValue};
use crate::sql_ast::{
    ConflictAction, CreateIndexStmt, CreateTableStmt, InsertStmt, SqlExpr, SqlStatement,
};
use crate::sql_eval::{coerce_value_for_column, eval_expr, is_db_truthy, ColMeta, EvalScope};
use crate::sql_parser::parse_sql_script;
pub(crate) use crate::sql_pk_lookup::check_unique_excluding;
use crate::sql_pk_lookup::{
    check_unique_tuple_slice, compute_pk_bytes, find_conflict_row, has_non_pk_unique,
    recompute_pk_if_modified,
};
use crate::sql_join_group::{project_returning_row, returning_column_names};
use crate::storage_traits::{
    ExecuteOutput, HybridIndexSink, KnowledgeChunkEvent, MemoryFactEvent, PageDevice, ToonDbError,
    TxnId, WalJournalStore,
};

/// `MvccStorageEngine` 위에서 SQLite/libSQL 방언을 실행하는 SQL 엔진.
pub struct SqlExecutor<D: PageDevice, W: WalJournalStore> {
    pub(crate) storage: MvccStorageEngine<D, W>,
    pub(crate) active_sql_txn: Option<TxnId>,
    pub(crate) last_insert_rowid: Option<i64>,
}
impl<D: PageDevice, W: WalJournalStore> SqlExecutor<D, W> {
    pub fn new(storage: MvccStorageEngine<D, W>) -> Self {
        Self {
            storage,
            active_sql_txn: None,
            last_insert_rowid: None,
        }
    }

    pub fn storage(&self) -> &MvccStorageEngine<D, W> {
        &self.storage
    }

    pub fn storage_mut(&mut self) -> &mut MvccStorageEngine<D, W> {
        &mut self.storage
    }

    pub fn into_inner(self) -> MvccStorageEngine<D, W> {
        self.storage
    }

    pub fn execute_with_sink(
        &mut self,
        sql: &str,
        params: &[DbValue],
        mut sink: Option<&mut dyn HybridIndexSink>,
    ) -> Result<ExecuteOutput, ToonDbError> {
        let stmts = parse_sql_script(sql)?;
        let mut last = ExecuteOutput::empty();
        for stmt in stmts {
            last = self.execute_statement(stmt, params, &mut sink)?;
        }
        Ok(last)
    }

    pub fn execute_batch_with_sink(
        &mut self,
        sql_script: &str,
        mut sink: Option<&mut dyn HybridIndexSink>,
    ) -> Result<Vec<ExecuteOutput>, ToonDbError> {
        let stmts = parse_sql_script(sql_script)?;
        let mut outputs = Vec::with_capacity(stmts.len());
        for stmt in stmts {
            outputs.push(self.execute_statement(stmt, &[], &mut sink)?);
        }
        Ok(outputs)
    }
}
impl<D: PageDevice, W: WalJournalStore> SqlExecutor<D, W> {
    fn execute_statement(
        &mut self,
        stmt: SqlStatement,
        params: &[DbValue],
        sink: &mut Option<&mut dyn HybridIndexSink>,
    ) -> Result<ExecuteOutput, ToonDbError> {
        match stmt {
            SqlStatement::Pragma => Ok(ExecuteOutput::empty()),
            SqlStatement::Begin => {
                if self.active_sql_txn.is_some() {
                    return Err(ToonDbError::TransactionAlreadyActive);
                }
                let tid = self.storage.begin_txn()?;
                self.active_sql_txn = Some(tid);
                Ok(ExecuteOutput::empty())
            }
            SqlStatement::Commit => {
                let tid = self
                    .active_sql_txn
                    .take()
                    .ok_or(ToonDbError::NoActiveTransaction)?;
                self.storage.commit_txn(tid)?;
                if let Some(s) = sink.as_deref_mut() {
                    s.on_transaction_committed(tid)?;
                }
                Ok(ExecuteOutput::empty())
            }
            SqlStatement::Rollback => {
                let tid = self
                    .active_sql_txn
                    .take()
                    .ok_or(ToonDbError::NoActiveTransaction)?;
                self.storage.rollback_txn(tid)?;
                if let Some(s) = sink.as_deref_mut() {
                    s.on_transaction_rolled_back(tid)?;
                }
                Ok(ExecuteOutput::empty())
            }
            other => {
                if let Some(tid) = self.active_sql_txn {
                    self.execute_dml_or_ddl(tid, other, params, sink)
                } else if matches!(other, SqlStatement::Select(_) | SqlStatement::Explain(_)) {
                    match other {
                        SqlStatement::Select(sel) => self.exec_select(None, sel, params),
                        SqlStatement::Explain(inner) => self.exec_explain(None, *inner, params),
                        _ => unreachable!(),
                    }
                } else {
                    let tid = self.storage.begin_txn()?;
                    let res = self.execute_dml_or_ddl(tid, other, params, sink);
                    match res {
                        Ok(out) => {
                            self.storage.commit_txn(tid)?;
                            if let Some(s) = sink.as_deref_mut() {
                                s.on_transaction_committed(tid)?;
                            }
                            Ok(out)
                        }
                        Err(err) => {
                            let _ = self.storage.rollback_txn(tid);
                            if let Some(s) = sink.as_deref_mut() {
                                let _ = s.on_transaction_rolled_back(tid);
                            }
                            Err(err)
                        }
                    }
                }
            }
        }
    }
}
impl<D: PageDevice, W: WalJournalStore> SqlExecutor<D, W> {
    pub fn execute_in_txn(
        &mut self,
        txn_id: TxnId,
        sql: &str,
        params: &[DbValue],
        mut sink: Option<&mut dyn HybridIndexSink>,
    ) -> Result<ExecuteOutput, ToonDbError> {
        let stmts = parse_sql_script(sql)?;
        let mut last = ExecuteOutput::empty();
        for stmt in stmts {
            last = self.execute_dml_or_ddl(txn_id, stmt, params, &mut sink)?;
        }
        Ok(last)
    }

    fn execute_dml_or_ddl(
        &mut self,
        txn_id: TxnId,
        stmt: SqlStatement,
        params: &[DbValue],
        sink: &mut Option<&mut dyn HybridIndexSink>,
    ) -> Result<ExecuteOutput, ToonDbError> {
        match stmt {
            SqlStatement::CreateTable(ct) => self.exec_create_table(txn_id, ct),
            SqlStatement::CreateIndex(ci) => self.exec_create_index(txn_id, ci),
            SqlStatement::Insert(ins) => self.exec_insert(txn_id, ins, params, sink),
            SqlStatement::Select(sel) => self.exec_select(Some(txn_id), sel, params),
            SqlStatement::Update(upd) => self.exec_update(txn_id, upd, params, sink),
            SqlStatement::Delete(del) => self.exec_delete(txn_id, del, params, sink),
            SqlStatement::Explain(inner) => self.exec_explain(Some(txn_id), *inner, params),
            SqlStatement::Pragma => Ok(ExecuteOutput::empty()),
            SqlStatement::Begin => Err(ToonDbError::TransactionAlreadyActive),
            SqlStatement::Commit | SqlStatement::Rollback => Err(ToonDbError::SqlSyntax(
                "명시적 트랜잭션 내에서는 바깥에서 COMMIT/ROLLBACK 해야 합니다".into(),
            )),
        }
    }

    fn exec_create_table(
        &mut self,
        txn_id: TxnId,
        ct: CreateTableStmt,
    ) -> Result<ExecuteOutput, ToonDbError> {
        if self.storage.get_table(Some(txn_id), &ct.name).is_some() {
            if ct.if_not_exists {
                return Ok(ExecuteOutput::empty());
            }
            return Err(ToonDbError::ConstraintViolation(format!(
                "이미 존재하는 테이블입니다: {}",
                ct.name
            )));
        }
        let columns = ct
            .columns
            .into_iter()
            .map(|c| TableColumnSchema {
                name: c.name,
                col_type: c.col_type,
                not_null: c.not_null,
                unique: c.unique,
                default_expr: c.default_expr,
                check_exprs: c.check_exprs,
            })
            .collect();
        let schema = TableSchema {
            name: ct.name,
            columns,
            primary_key: ct.primary_key,
            unique_sets: ct.unique_sets,
            table_checks: ct.table_checks,
            foreign_keys: ct.foreign_keys,
            indexes: Vec::new(),
            root_page: 0,
            next_rowid: 1,
        };
        self.storage.put_table(txn_id, schema)?;
        Ok(ExecuteOutput::empty())
    }

    fn exec_create_index(
        &mut self,
        txn_id: TxnId,
        ci: CreateIndexStmt,
    ) -> Result<ExecuteOutput, ToonDbError> {
        let mut schema = self
            .storage
            .get_table(Some(txn_id), &ci.table)
            .cloned()
            .ok_or_else(|| ToonDbError::UnknownTable(ci.table.clone()))?;
        if schema
            .indexes
            .iter()
            .any(|idx| idx.name.eq_ignore_ascii_case(&ci.name))
        {
            if ci.if_not_exists {
                return Ok(ExecuteOutput::empty());
            }
            return Err(ToonDbError::ConstraintViolation(format!(
                "이미 존재하는 인덱스입니다: {}",
                ci.name
            )));
        }
        for col in &ci.columns {
            if schema.col_index(col).is_none() {
                return Err(ToonDbError::UnknownColumn(format!(
                    "{}.{}",
                    schema.name, col
                )));
            }
        }
        if ci.unique {
            let rows = self.storage.scan_table_rows(Some(txn_id), &schema.name)?;
            check_unique_tuple_slice(&schema, &ci.columns, &rows)?;
        }
        schema.indexes.push(TableIndexSchema {
            name: ci.name,
            unique: ci.unique,
            columns: ci.columns,
            descending: ci.descending,
            root_page: 0,
            created_txn_id: txn_id,
        });
        self.storage.put_table(txn_id, schema)?;
        Ok(ExecuteOutput::empty())
    }
}
impl<D: PageDevice, W: WalJournalStore> SqlExecutor<D, W> {
    fn exec_insert(
        &mut self,
        txn_id: TxnId,
        ins: InsertStmt,
        params: &[DbValue],
        sink: &mut Option<&mut dyn HybridIndexSink>,
    ) -> Result<ExecuteOutput, ToonDbError> {
        let mut schema = self
            .storage
            .get_table(Some(txn_id), &ins.table)
            .cloned()
            .ok_or_else(|| ToonDbError::UnknownTable(ins.table.clone()))?;
        let col_positions = resolve_insert_columns(&schema, ins.columns.as_deref())?;
        let use_pk_point_lookup = !has_non_pk_unique(&schema);
        let mut existing = if use_pk_point_lookup {
            Vec::new()
        } else {
            self.storage.scan_table_rows(Some(txn_id), &schema.name)?
        };
        let txn_ts_ms = self.storage.txn_begin_ts_ms(Some(txn_id));
        let mut affected = 0u64;
        let mut returning_rows = Vec::new();

        let orig_root_page = schema.root_page;
        let orig_next_rowid = schema.next_rowid;
        for expr_row in &ins.values {
            if expr_row.len() != col_positions.len() {
                return Err(ToonDbError::SqlSyntax(format!(
                    "INSERT 컬럼 수({})와 값 수({})가 다릅니다",
                    col_positions.len(),
                    expr_row.len()
                )));
            }
            let new_row =
                build_insert_row(&mut schema, &col_positions, expr_row, params, txn_ts_ms)?;
            validate_row_constraints(&schema, &new_row, params, txn_ts_ms)?;
            crate::foreign_key_enforce::validate_row_foreign_keys(
                &mut self.storage,
                txn_id,
                &schema,
                &new_row,
            )?;
            let pk_bytes = compute_pk_bytes(&mut schema, &new_row)?;
            let (conflict_idx_opt, conflict_pk_opt, conflict_old_row) = if use_pk_point_lookup {
                match self.storage.get_row(Some(txn_id), &schema.name, &pk_bytes)? {
                    Some(old_row) => (None, Some(pk_bytes.clone()), Some(old_row)),
                    None => (None, None, None),
                }
            } else {
                match find_conflict_row(&schema, &existing, &pk_bytes, &new_row)? {
                    Some((cidx, cpk)) => (Some(cidx), Some(cpk), Some(existing[cidx].1.clone())),
                    None => (None, None, None),
                }
            };

            if let Some(conflict_pk) = conflict_pk_opt {
                if ins.or_ignore {
                    continue;
                }
                if ins.or_replace {
                    if conflict_pk != pk_bytes {
                        self.storage
                            .stage_row_delete(txn_id, &schema.name, conflict_pk)?;
                    }
                    if let Some(conflict_idx) = conflict_idx_opt {
                        existing.remove(conflict_idx);
                    }
                    if use_pk_point_lookup && sink.is_none() && ins.returning.is_empty() {
                        self.storage
                            .stage_row_write(txn_id, &schema.name, pk_bytes, new_row)?;
                    } else {
                        self.storage.stage_row_write(
                            txn_id,
                            &schema.name,
                            pk_bytes.clone(),
                            new_row.clone(),
                        )?;
                        emit_rag_hook_for_row(txn_id, &schema, &new_row, false, sink)?;
                        if !use_pk_point_lookup {
                            existing.push((pk_bytes, new_row.clone()));
                        }
                        if !ins.returning.is_empty() {
                            returning_rows.push(project_returning_row(
                                &schema,
                                &new_row,
                                &ins.returning,
                                params,
                                txn_ts_ms,
                            )?);
                        }
                    }
                    affected += 1;
                    continue;
                }
                match &ins.on_conflict {
                    Some(oc) => {
                        match &oc.action {
                            ConflictAction::DoNothing => continue,
                            ConflictAction::DoUpdate {
                                assignments,
                                where_clause,
                            } => {
                                let old_row = conflict_old_row.unwrap_or_default();
                                let updated = apply_conflict_update(
                                    &schema,
                                    &old_row,
                                    &new_row,
                                    assignments,
                                    where_clause.as_ref(),
                                    params,
                                    txn_ts_ms,
                                )?;
                                let Some(updated_row) = updated else {
                                    continue;
                                };
                                validate_row_constraints(&schema, &updated_row, params, txn_ts_ms)?;
                                if let Some(conflict_idx) = conflict_idx_opt {
                                    check_unique_excluding(
                                        &schema,
                                        &existing,
                                        conflict_idx,
                                        &updated_row,
                                    )?;
                                }
                                crate::foreign_key_enforce::validate_row_foreign_keys(
                                    &mut self.storage,
                                    txn_id,
                                    &schema,
                                    &updated_row,
                                )?;
                                let new_pk =
                                    recompute_pk_if_modified(&schema, assignments, &updated_row)?
                                        .unwrap_or_else(|| conflict_pk.clone());
                                let pk_changed = new_pk != conflict_pk;
                                if pk_changed
                                    && self
                                        .storage
                                        .get_row(Some(txn_id), &schema.name, &new_pk)?
                                        .is_some()
                                {
                                    return Err(ToonDbError::ConstraintViolation(format!(
                                        "테이블 '{}' 기본 키 충돌",
                                        schema.name
                                    )));
                                }
                                if pk_changed {
                                    self.storage.stage_row_delete(
                                        txn_id,
                                        &schema.name,
                                        conflict_pk,
                                    )?;
                                }
                                self.storage.stage_row_write(
                                    txn_id,
                                    &schema.name,
                                    new_pk.clone(),
                                    updated_row.clone(),
                                )?;
                                crate::foreign_key_enforce::enforce_parent_update(
                                    &mut self.storage,
                                    txn_id,
                                    &schema,
                                    &new_pk,
                                    &old_row,
                                    &updated_row,
                                    sink,
                                    txn_ts_ms,
                                    params,
                                )?;
                                emit_rag_hook_for_row(txn_id, &schema, &updated_row, false, sink)?;
                                if let Some(conflict_idx) = conflict_idx_opt {
                                    existing[conflict_idx] = (new_pk, updated_row.clone());
                                }
                                affected += 1;
                                if !ins.returning.is_empty() {
                                    returning_rows.push(project_returning_row(
                                        &schema,
                                        &updated_row,
                                        &ins.returning,
                                        params,
                                        txn_ts_ms,
                                    )?);
                                }
                            }
                        }
                        continue;
                    }
                    None => {
                        return Err(ToonDbError::ConstraintViolation(format!(
                            "테이블 '{}' 기본 키 또는 UNIQUE 제약 조건 충돌",
                            schema.name
                        )));
                    }
                }
            } else {
                if use_pk_point_lookup && sink.is_none() && ins.returning.is_empty() {
                    let rowid = new_row.first().and_then(DbValue::as_i64);
                    self.storage
                        .stage_row_write(txn_id, &schema.name, pk_bytes, new_row)?;
                    if let Some(id_val) = rowid {
                        self.last_insert_rowid = Some(id_val);
                    }
                    affected += 1;
                } else {
                    self.storage.stage_row_write(
                        txn_id,
                        &schema.name,
                        pk_bytes.clone(),
                        new_row.clone(),
                    )?;
                    emit_rag_hook_for_row(txn_id, &schema, &new_row, false, sink)?;
                    if !use_pk_point_lookup {
                        existing.push((pk_bytes, new_row.clone()));
                    }
                    affected += 1;
                    if let Some(id_val) = new_row.first().and_then(DbValue::as_i64) {
                        self.last_insert_rowid = Some(id_val);
                    }
                    if !ins.returning.is_empty() {
                        returning_rows.push(project_returning_row(
                            &schema,
                            &new_row,
                            &ins.returning,
                            params,
                            txn_ts_ms,
                        )?);
                    }
                }
            }
        }
        if schema.next_rowid != orig_next_rowid || (orig_root_page == 0 && affected > 0) {
            self.storage.put_table(txn_id, schema.clone())?;
        }
        if ins.returning.is_empty() {
            Ok(ExecuteOutput::mutation(affected, self.last_insert_rowid))
        } else {
            let cols = returning_column_names(&schema, &ins.returning);
            Ok(ExecuteOutput {
                columns: cols,
                rows: returning_rows,
                rows_affected: affected,
                last_insert_rowid: self.last_insert_rowid,
            })
        }
    }
}
fn resolve_insert_columns(
    schema: &TableSchema,
    cols: Option<&[String]>,
) -> Result<Vec<usize>, ToonDbError> {
    let Some(list) = cols else {
        return Ok((0..schema.columns.len()).collect());
    };
    let mut positions = Vec::with_capacity(list.len());
    for name in list {
        let idx = schema
            .col_index(name)
            .ok_or_else(|| ToonDbError::UnknownColumn(format!("{}.{}", schema.name, name)))?;
        positions.push(idx);
    }
    Ok(positions)
}

fn build_insert_row(
    schema: &mut TableSchema,
    col_positions: &[usize],
    exprs: &[SqlExpr],
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<Vec<DbValue>, ToonDbError> {
    let mut row = vec![DbValue::Null; schema.columns.len()];
    let empty_scope = EvalScope::empty(txn_ts_ms);
    let mut provided = vec![false; schema.columns.len()];
    for (&col_idx, expr) in col_positions.iter().zip(exprs.iter()) {
        let val = eval_expr(expr, &empty_scope, params)?;
        row[col_idx] = coerce_value_for_column(val, &schema.columns[col_idx].col_type)?;
        provided[col_idx] = true;
    }
    for (idx, col) in schema.columns.iter().enumerate() {
        if !provided[idx] {
            if let Some(def) = &col.default_expr {
                let def_val = eval_expr(def, &empty_scope, params)?;
                row[idx] = coerce_value_for_column(def_val, &col.col_type)?;
            }
        }
        if schema.primary_key.len() == 1
            && schema.primary_key[0].eq_ignore_ascii_case(&col.name)
            && col.col_type == ColumnType::Integer
        {
            if row[idx].is_null() {
                let id = schema.next_rowid;
                schema.next_rowid += 1;
                row[idx] = DbValue::Int64(id);
            } else if let Some(v) = row[idx].as_i64() {
                schema.next_rowid = schema.next_rowid.max(v.saturating_add(1));
            }
        }
    }
    Ok(row)
}

pub(crate) fn validate_row_constraints(
    schema: &TableSchema,
    row: &[DbValue],
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<(), ToonDbError> {
    let has_checks = !schema.table_checks.is_empty()
        || schema.columns.iter().any(|c| !c.check_exprs.is_empty());
    if !has_checks {
        for (col, val) in schema.columns.iter().zip(row.iter()) {
            if col.not_null && val.is_null() {
                return Err(ToonDbError::ConstraintViolation(format!(
                    "NOT NULL 위반: {}.{}",
                    schema.name, col.name
                )));
            }
        }
        return Ok(());
    }
    let meta: Vec<ColMeta<'_>> = schema
        .columns
        .iter()
        .map(|c| ColMeta {
            table: Some(schema.name.as_str()),
            name: c.name.as_str(),
        })
        .collect();
    let scope = EvalScope::new(&meta, row, txn_ts_ms);
    for (col, val) in schema.columns.iter().zip(row.iter()) {
        if col.not_null && val.is_null() {
            return Err(ToonDbError::ConstraintViolation(format!(
                "NOT NULL 위반: {}.{}",
                schema.name, col.name
            )));
        }
        for chk in &col.check_exprs {
            let res = eval_expr(chk, &scope, params)?;
            if !res.is_null() && !is_db_truthy(&res) {
                return Err(ToonDbError::ConstraintViolation(format!(
                    "CHECK 제약 조건 위반: {}.{}",
                    schema.name, col.name
                )));
            }
        }
    }
    for (cname, chk) in &schema.table_checks {
        let res = eval_expr(chk, &scope, params)?;
        if !res.is_null() && !is_db_truthy(&res) {
            let label = cname.as_deref().unwrap_or("check");
            return Err(ToonDbError::ConstraintViolation(format!(
                "테이블 CHECK 제약 조건('{label}') 위반: {}",
                schema.name
            )));
        }
    }
    Ok(())
}

fn apply_conflict_update(
    schema: &TableSchema,
    old_row: &[DbValue],
    excluded_row: &[DbValue],
    assignments: &[(String, SqlExpr)],
    where_clause: Option<&SqlExpr>,
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<Option<Vec<DbValue>>, ToonDbError> {
    let meta: Vec<ColMeta<'_>> = schema
        .columns
        .iter()
        .map(|c| ColMeta {
            table: Some(schema.name.as_str()),
            name: c.name.as_str(),
        })
        .collect();
    let scope = EvalScope {
        meta: &meta,
        values: old_row,
        excluded_meta: Some(&meta),
        excluded_values: Some(excluded_row),
        txn_ts_ms,
    };
    if let Some(cond) = where_clause {
        if !is_db_truthy(&eval_expr(cond, &scope, params)?) {
            return Ok(None);
        }
    }
    let mut updated = old_row.to_vec();
    for (col_name, expr) in assignments {
        let cidx = schema
            .col_index(col_name)
            .ok_or_else(|| ToonDbError::UnknownColumn(format!("{}.{}", schema.name, col_name)))?;
        let val = eval_expr(expr, &scope, params)?;
        updated[cidx] = coerce_value_for_column(val, &schema.columns[cidx].col_type)?;
    }
    Ok(Some(updated))
}

pub(crate) fn emit_rag_hook_for_row(
    txn_id: TxnId,
    schema: &TableSchema,
    row: &[DbValue],
    deleted: bool,
    sink: &mut Option<&mut dyn HybridIndexSink>,
) -> Result<(), ToonDbError> {
    let Some(s) = sink.as_deref_mut() else {
        return Ok(());
    };
    let lower = schema.name.to_ascii_lowercase();
    let field = |name: &str| schema.col_index(name).and_then(|idx| row.get(idx));
    let txt = |name: &str| {
        field(name)
            .and_then(DbValue::as_str)
            .unwrap_or("")
            .to_string()
    };
    let opt_txt = |name: &str| field(name).and_then(DbValue::as_str).map(str::to_string);
    if lower == "studio_llm_knowledge_chunks" {
        let chunk_id = field("chunk_id")
            .and_then(DbValue::as_i64)
            .unwrap_or(0)
            .max(0) as u64;
        let estimated_tokens = field("estimated_tokens")
            .and_then(DbValue::as_i64)
            .unwrap_or(0)
            .max(0) as u32;
        let embedding = field("embedding")
            .and_then(DbValue::as_f32_vec)
            .map(<[f32]>::to_vec)
            .unwrap_or_default();
        s.stage_knowledge_chunk(
            txn_id,
            KnowledgeChunkEvent {
                chunk_id,
                tenant_id: txt("tenant_id"),
                project_id: txt("project_id"),
                entity_kind: txt("entity_kind"),
                title: txt("title"),
                content_text: txt("content_text"),
                estimated_tokens,
                embedding,
                deleted,
            },
        )?;
    } else if lower == "agent_memory_branches" {
        let branch_name = txt("branch_name");
        if !branch_name.is_empty() {
            s.stage_memory_fact(
                txn_id,
                MemoryFactEvent {
                    branch_name,
                    parent_branch: opt_txt("parent_branch"),
                    fact_key: None,
                    payload_json: None,
                    tombstone: deleted,
                },
            )?;
        }
    } else if lower == "agent_memory_facts" {
        let branch_name = txt("branch_name");
        let tomb = field("tombstone").and_then(DbValue::as_i64).unwrap_or(0) != 0;
        if !branch_name.is_empty() {
            s.stage_memory_fact(
                txn_id,
                MemoryFactEvent {
                    branch_name,
                    parent_branch: None,
                    fact_key: opt_txt("fact_key"),
                    payload_json: opt_txt("payload_json"),
                    tombstone: deleted || tomb,
                },
            )?;
        }
    }
    Ok(())
}
