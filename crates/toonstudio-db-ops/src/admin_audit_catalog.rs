//! 관리자 보드 운영 읽기 전용 감사의 카탈로그·소유권·권한 집계 조회 (`admin_audit` 보조 모듈).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::atomic::AtomicBool;

use tokio_postgres::{Client, Row};

use super::admin_audit::run_select;
use super::admin_audit_schema::{
    canonical_columns, canonical_constraints, canonical_triggers, split_names, ALLOWED_COLUMN_TYPES,
    AuditColumnInfo, AuditConstraintRequired, AuditConstraints, AuditEffectivePrivileges,
    AuditInput, AuditOwnershipEntry, AuditRelationInfo, AuditReport, AuditTriggerRequired,
    AuditTriggers, MAX_CATALOG_ROWS,
};
use super::parse_safe_count;

pub(crate) async fn read_catalog(
    client: &Client,
    fault: &AtomicBool,
    input: &AuditInput,
    report: &mut AuditReport,
) -> Result<(), &'static str> {
    let relations = input.expected_relations.clone();
    let inventory = run_select(
        client,
        fault,
        "SELECT /*audit:relations*/ c.relname AS name, c.relkind::text AS kind, c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls, c.relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) AS owned, has_table_privilege(current_user,c.oid,'SELECT') AS can_select, has_table_privilege(current_user,c.oid,'INSERT') AS can_insert, has_table_privilege(current_user,c.oid,'UPDATE') AS can_update, has_table_privilege(current_user,c.oid,'DELETE') AS can_delete, has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate, (SELECT count(*)::text FROM aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AS public_grants, (SELECT count(*)::text FROM aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee NOT IN (0,c.relowner)) AS other_grants, (SELECT count(*)::text FROM pg_policy p WHERE p.polrelid=c.oid) AS policies, (SELECT count(*)::text FROM pg_policy p WHERE p.polrelid=c.oid AND 0=ANY(p.polroles)) AS public_policies FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY($1::text[]) ORDER BY c.relname LIMIT 2049",
        &[&relations],
    )
    .await?;

    let mut all_cols_set: HashSet<String> = HashSet::new();
    let mut known_constraints: Vec<String> = Vec::new();
    let mut known_triggers: Vec<String> = Vec::new();
    for name in &relations {
        for col in split_names(canonical_columns(name)) {
            all_cols_set.insert(col.to_string());
        }
        for c in split_names(canonical_constraints(name)) {
            known_constraints.push(c.to_string());
        }
        for t in split_names(canonical_triggers(name)) {
            known_triggers.push(t.to_string());
        }
    }
    let all_columns: Vec<String> = all_cols_set.into_iter().collect();

    let columns = run_select(
        client,
        fault,
        "SELECT /*audit:columns*/ c.relname AS relation, CASE WHEN a.attname=ANY($2::text[]) THEN a.attname ELSE NULL END AS name, format_type(a.atttypid,a.atttypmod) AS type, a.attnotnull AS not_null, a.atthasdef AS has_default, (SELECT count(*)::text FROM aclexplode(a.attacl) acl WHERE acl.grantee=0) AS public_grants, (SELECT count(*)::text FROM aclexplode(a.attacl) acl WHERE acl.grantee NOT IN (0,c.relowner)) AS other_grants FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY($1::text[]) AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum LIMIT 2049",
        &[&relations, &all_columns],
    )
    .await?;
    let constraints = run_select(
        client,
        fault,
        "SELECT /*audit:constraints*/ t.relname AS relation, CASE WHEN c.conname=ANY($2::text[]) THEN c.conname ELSE NULL END AS name, c.contype::text AS type, c.convalidated AS validated FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND t.relname=ANY($1::text[]) ORDER BY t.relname,c.conname LIMIT 2049",
        &[&relations, &known_constraints],
    )
    .await?;
    let triggers = run_select(
        client,
        fault,
        "SELECT /*audit:triggers*/ c.relname AS relation, CASE WHEN t.tgname=ANY($2::text[]) THEN t.tgname ELSE NULL END AS name, t.tgenabled::text AS enabled, t.tgfoid=CASE WHEN c.relname='admin_nestjs_quality_history' THEN to_regprocedure('public.admin_nestjs_quality_history_immutable()') ELSE to_regprocedure('public.admin_business_plan_immutable_guard()') END AS expected_function FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY($1::text[]) AND NOT t.tgisinternal ORDER BY c.relname,t.tgname LIMIT 2049",
        &[&relations, &known_triggers],
    )
    .await?;

    if [inventory.len(), columns.len(), constraints.len(), triggers.len()]
        .into_iter()
        .any(|len| len > MAX_CATALOG_ROWS)
    {
        return Err("CATALOG_BOUNDS_EXCEEDED");
    }

    let mut inv_map: HashMap<String, &Row> = HashMap::new();
    for row in &inventory {
        if let Ok(name) = row.try_get::<_, String>("name") {
            inv_map.insert(name, row);
        }
    }

    let mut catalog = Vec::with_capacity(relations.len());
    for rel_name in &relations {
        let Some(row) = inv_map.get(rel_name) else {
            catalog.push(absent_relation(rel_name));
            continue;
        };
        catalog.push(project_relation(
            rel_name,
            row,
            &columns,
            &constraints,
            &triggers,
        ));
    }
    report.catalog = Some(catalog);
    Ok(())
}

fn absent_relation(rel_name: &str) -> AuditRelationInfo {
    AuditRelationInfo {
        name: rel_name.to_string(),
        present: false,
        kind: None,
        rls: None,
        force_rls: None,
        owned_by_current_role: None,
        effective_privileges: None,
        public_grant_count: None,
        other_role_grant_count: None,
        policy_count: None,
        public_policy_count: None,
        columns: None,
        unknown_column_count: None,
        constraints: None,
        triggers: None,
    }
}

fn row_count_col(row: &Row, col: &str) -> Option<u64> {
    parse_safe_count(row.try_get::<_, Option<String>>(col).ok().flatten().as_deref())
}

fn filter_rel<'a>(rows: &'a [Row], rel_name: &str) -> Vec<&'a Row> {
    rows.iter()
        .filter(|r| r.try_get::<_, String>("relation").ok().as_deref() == Some(rel_name))
        .collect()
}

fn project_relation(
    rel_name: &str,
    row: &Row,
    columns: &[Row],
    constraints: &[Row],
    triggers: &[Row],
) -> AuditRelationInfo {
    let expected_cols = split_names(canonical_columns(rel_name));
    let expected_cons = split_names(canonical_constraints(rel_name));
    let expected_trigs = split_names(canonical_triggers(rel_name));

    let rel_cols = filter_rel(columns, rel_name);
    let rel_cons = filter_rel(constraints, rel_name);
    let rel_trigs = filter_rel(triggers, rel_name);

    let col_infos = expected_cols
        .iter()
        .map(|col_name| {
            let found = rel_cols.iter().find(|r| {
                r.try_get::<_, Option<String>>("name").ok().flatten().as_deref() == Some(*col_name)
            });
            match found {
                None => AuditColumnInfo {
                    name: (*col_name).to_string(),
                    present: false,
                    r#type: None,
                    not_null: None,
                    has_default: None,
                    public_grant_count: None,
                    other_role_grant_count: None,
                },
                Some(c) => {
                    let raw_type: Option<String> = c.try_get("type").ok().flatten();
                    let safe_type = raw_type
                        .as_deref()
                        .and_then(|t| ALLOWED_COLUMN_TYPES.iter().copied().find(|a| *a == t))
                        .unwrap_or("unknown");
                    AuditColumnInfo {
                        name: (*col_name).to_string(),
                        present: true,
                        r#type: Some(safe_type),
                        not_null: c.try_get("not_null").ok(),
                        has_default: c.try_get("has_default").ok(),
                        public_grant_count: row_count_col(c, "public_grants"),
                        other_role_grant_count: row_count_col(c, "other_grants"),
                    }
                }
            }
        })
        .collect();

    let count_unknown = |rows: &[&Row], expected: &[&str]| -> usize {
        rows.iter()
            .filter(|r| {
                let n = r.try_get::<_, Option<String>>("name").ok().flatten();
                !n.as_deref().is_some_and(|s| expected.contains(&s))
            })
            .count()
    };

    let mut type_counts: BTreeMap<&'static str, usize> = BTreeMap::new();
    for t in ["c", "p", "f", "u", "x"] {
        let cnt = rel_cons
            .iter()
            .filter(|r| r.try_get::<_, Option<String>>("type").ok().flatten().as_deref() == Some(t))
            .count();
        type_counts.insert(t, cnt);
    }
    let unvalidated_count = rel_cons
        .iter()
        .filter(|r| r.try_get::<_, Option<bool>>("validated").ok().flatten() != Some(true))
        .count();
    let req_cons = expected_cons
        .iter()
        .map(|c_name| {
            let found = rel_cons.iter().find(|r| {
                r.try_get::<_, Option<String>>("name").ok().flatten().as_deref() == Some(*c_name)
            });
            AuditConstraintRequired {
                name: (*c_name).to_string(),
                present: found.is_some(),
                validated: found
                    .and_then(|r| r.try_get::<_, Option<bool>>("validated").ok().flatten()),
            }
        })
        .collect();

    let req_trigs = expected_trigs
        .iter()
        .map(|t_name| {
            let found = rel_trigs.iter().find(|r| {
                r.try_get::<_, Option<String>>("name").ok().flatten().as_deref() == Some(*t_name)
            });
            let enabled = found.and_then(|r| {
                match r.try_get::<_, Option<String>>("enabled").ok().flatten().as_deref() {
                    Some("O") => Some("O"),
                    Some("D") => Some("D"),
                    Some("R") => Some("R"),
                    Some("A") => Some("A"),
                    _ => None,
                }
            });
            AuditTriggerRequired {
                name: (*t_name).to_string(),
                present: found.is_some(),
                enabled,
                expected_function: found
                    .and_then(|r| r.try_get::<_, Option<bool>>("expected_function").ok().flatten()),
            }
        })
        .collect();

    let kind = match row.try_get::<_, Option<String>>("kind").ok().flatten().as_deref() {
        Some("r") => "r",
        Some("p") => "p",
        _ => "unknown",
    };
    AuditRelationInfo {
        name: rel_name.to_string(),
        present: true,
        kind: Some(kind),
        rls: row.try_get("rls").ok(),
        force_rls: row.try_get("force_rls").ok(),
        owned_by_current_role: row.try_get("owned").ok(),
        effective_privileges: Some(AuditEffectivePrivileges {
            select: row.try_get("can_select").ok().flatten(),
            insert: row.try_get("can_insert").ok().flatten(),
            update: row.try_get("can_update").ok().flatten(),
            delete: row.try_get("can_delete").ok().flatten(),
            truncate: row.try_get("can_truncate").ok().flatten(),
        }),
        public_grant_count: row_count_col(row, "public_grants"),
        other_role_grant_count: row_count_col(row, "other_grants"),
        policy_count: row_count_col(row, "policies"),
        public_policy_count: row_count_col(row, "public_policies"),
        columns: Some(col_infos),
        unknown_column_count: Some(count_unknown(&rel_cols, &expected_cols)),
        constraints: Some(AuditConstraints {
            count: rel_cons.len(),
            unvalidated_count,
            type_counts,
            required: req_cons,
        }),
        triggers: Some(AuditTriggers {
            count: rel_trigs.len(),
            unknown_count: count_unknown(&rel_trigs, &expected_trigs),
            required: req_trigs,
        }),
    }
}

pub(crate) async fn read_ownership(
    client: &Client,
    fault: &AtomicBool,
    report: &mut AuditReport,
) -> Result<(), &'static str> {
    let catalog = report.catalog.clone().unwrap_or_default();
    let mut ownership = Vec::new();
    let plans = [
        (
            "admin_workspace",
            "business_owner_user_id",
            "SELECT /*audit:workspace-ownership*/ count(*)::text AS rows, count(*) FILTER (WHERE business_owner_user_id IS NOT NULL)::text AS owners, count(*) FILTER (WHERE payload IS NOT NULL)::text AS data_rows FROM public.admin_workspace",
            Some("SELECT /*audit:workspace-ownership-legacy*/ count(*)::text AS rows, NULL::text AS owners, count(*) FILTER (WHERE payload IS NOT NULL)::text AS data_rows FROM public.admin_workspace"),
        ),
        (
            "admin_business_plan",
            "owner_user_id",
            "SELECT /*audit:business-ownership*/ count(*)::text AS rows, count(*) FILTER (WHERE owner_user_id IS NOT NULL)::text AS owners, count(*) FILTER (WHERE payload IS NOT NULL)::text AS data_rows FROM public.admin_business_plan",
            Some("SELECT /*audit:business-ownership-legacy*/ count(*)::text AS rows, NULL::text AS owners, count(*) FILTER (WHERE payload IS NOT NULL)::text AS data_rows FROM public.admin_business_plan"),
        ),
        (
            "admin_cloud_workboard",
            "owner_user_id",
            "SELECT /*audit:cloud-ownership*/ count(*)::text AS rows, count(DISTINCT owner_user_id)::text AS owners, count(*) FILTER (WHERE revision>0)::text AS data_rows FROM public.admin_cloud_workboard",
            None,
        ),
    ];
    for (name, owner_col, sql, legacy_sql) in plans {
        let Some(table) = catalog.iter().find(|entry| entry.name == name && entry.present) else {
            ownership.push(AuditOwnershipEntry {
                name: name.to_string(),
                status: "unknown",
                row_count: None,
                owner_count: Some(None),
                data_row_count: Some(None),
                active_grant_count: None,
            });
            continue;
        };
        let owner_present = table
            .columns
            .as_ref()
            .is_some_and(|cols| cols.iter().any(|c| c.name == owner_col && c.present));
        let selected_sql = if owner_present {
            sql
        } else if let Some(fallback) = legacy_sql {
            fallback
        } else {
            ownership.push(AuditOwnershipEntry {
                name: name.to_string(),
                status: "unknown",
                row_count: None,
                owner_count: Some(None),
                data_row_count: Some(None),
                active_grant_count: None,
            });
            continue;
        };
        let rows = run_select(client, fault, selected_sql, &[]).await?;
        let row = rows.first();
        let row_count = row.and_then(|r| row_count_col(r, "rows"));
        let owner_count = row.and_then(|r| row_count_col(r, "owners"));
        let data_row_count = row.and_then(|r| row_count_col(r, "data_rows"));
        let status = if row_count.is_some() && owner_count.is_some() && data_row_count.is_some() {
            "observed"
        } else {
            "unknown"
        };
        ownership.push(AuditOwnershipEntry {
            name: name.to_string(),
            status,
            row_count,
            owner_count: Some(owner_count),
            data_row_count: Some(data_row_count),
            active_grant_count: None,
        });
    }

    for (name, sql) in [
        (
            "admin_workspace_business_grant",
            "SELECT /*audit:workspace-grants*/ count(*)::text AS rows, count(*) FILTER (WHERE revoked_at IS NULL)::text AS active FROM public.admin_workspace_business_grant",
        ),
        (
            "admin_business_plan_grant",
            "SELECT /*audit:business-grants*/ count(*)::text AS rows, count(*) FILTER (WHERE revoked_at IS NULL)::text AS active FROM public.admin_business_plan_grant",
        ),
    ] {
        let has_revoked_at = catalog.iter().find(|e| e.name == name).is_some_and(|t| {
            t.present
                && t.columns
                    .as_ref()
                    .is_some_and(|cols| cols.iter().any(|c| c.name == "revoked_at" && c.present))
        });
        if !has_revoked_at {
            continue;
        }
        let rows = run_select(client, fault, sql, &[]).await?;
        let row = rows.first();
        ownership.push(AuditOwnershipEntry {
            name: name.to_string(),
            status: "observed",
            row_count: row.and_then(|r| row_count_col(r, "rows")),
            owner_count: None,
            data_row_count: None,
            active_grant_count: Some(row.and_then(|r| row_count_col(r, "active"))),
        });
    }
    report.ownership = Some(ownership);
    Ok(())
}
