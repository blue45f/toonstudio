import {
  assertCompareAndRestoreRecordEntries,
  assertCompareAndRestoreSidecars,
} from "../../storage/studio-local-conditional-writes";
import {
  KV_DELETE_SQL,
  KV_GET_SQL,
  KV_SET_SQL,
} from "../../storage/studio-local-key-values";
import type {
  StudioBrushLibrarySqlCompareAndRestoreEntry,
  StudioBrushLibrarySqlPage,
  StudioBrushLibrarySqlQuery,
  StudioBrushLibrarySqlRecord,
  StudioDeletedBrushLibrarySqlRecord,
  StudioDeletedFilterLibrarySqlRecord,
  StudioFilterLibrarySqlCompareAndRestoreEntry,
  StudioFilterLibrarySqlPage,
  StudioFilterLibrarySqlQuery,
  StudioFilterLibrarySqlRecord,
  StudioKeyValueSqlCompareAndRestoreEntry,
  StudioSqlCompareAndRestoreResult,
  StudioSqliteBindValue,
} from "./contracts";
import {
  expectNullableNumber,
  expectNumber,
  expectString,
  sameSqlBindValues,
  type StudioSqliteExecutionPort,
} from "./row-codec";

const BRUSH_RECORD_COLUMNS = `id, name, brush_id, category, search_text, payload,
  pinned, activity_at, created_at, updated_at, last_used_at`;
const BRUSH_RECORD_GET_SQL = `SELECT ${BRUSH_RECORD_COLUMNS}
  FROM brush_library_records WHERE id = ?`;
const BRUSH_RECORD_PUT_SQL = `INSERT INTO brush_library_records
  (id, name, brush_id, category, search_text, payload, pinned, activity_at,
    created_at, updated_at, last_used_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (id) DO UPDATE SET
    name = excluded.name,
    brush_id = excluded.brush_id,
    category = excluded.category,
    search_text = excluded.search_text,
    payload = excluded.payload,
    pinned = excluded.pinned,
    activity_at = excluded.activity_at,
    created_at = excluded.created_at,
    updated_at = excluded.updated_at,
    last_used_at = excluded.last_used_at`;
const BRUSH_RECORD_INSERT_MISSING_SQL = `INSERT INTO brush_library_records
  (id, name, brush_id, category, search_text, payload, pinned, activity_at,
    created_at, updated_at, last_used_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (id) DO NOTHING`;
const BRUSH_RECORD_DELETE_SQL = "DELETE FROM brush_library_records WHERE id = ?";
const BRUSH_RECORD_NAMES_SQL = "SELECT name FROM brush_library_records ORDER BY name, id";
const BRUSH_RECORD_ORDER_SQL =
  "pinned DESC, activity_at DESC, created_at DESC, id ASC";

const FILTER_RECORD_COLUMNS = `id, name, package_id, entry_id, engine, category,
  search_text, payload, favorite, sort_order, created_at, updated_at`;
const FILTER_RECORD_GET_SQL = `SELECT ${FILTER_RECORD_COLUMNS}
  FROM filter_library_records WHERE id = ?`;
const FILTER_RECORD_PUT_SQL = `INSERT INTO filter_library_records
  (id, name, package_id, entry_id, engine, category, search_text, payload,
    favorite, sort_order, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (id) DO UPDATE SET
    name = excluded.name,
    package_id = excluded.package_id,
    entry_id = excluded.entry_id,
    engine = excluded.engine,
    category = excluded.category,
    search_text = excluded.search_text,
    payload = excluded.payload,
    favorite = excluded.favorite,
    sort_order = excluded.sort_order,
    created_at = excluded.created_at,
    updated_at = excluded.updated_at`;
const FILTER_RECORD_INSERT_MISSING_SQL = `INSERT INTO filter_library_records
  (id, name, package_id, entry_id, engine, category, search_text, payload,
    favorite, sort_order, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (id) DO NOTHING`;
const FILTER_RECORD_DELETE_SQL = "DELETE FROM filter_library_records WHERE id = ?";
const FILTER_RECORD_ORDER_SQL =
  "favorite DESC, sort_order ASC, updated_at DESC, id ASC";

function rowToBrushLibraryRecord(row: readonly unknown[]): StudioBrushLibrarySqlRecord {
  const pinned = expectNumber(row[6], "pinned");
  if (pinned !== 0 && pinned !== 1) {
    throw new Error(`studio local database: unexpected brush pinned value ${pinned}`);
  }
  return {
    id: expectString(row[0], "id"),
    name: expectString(row[1], "name"),
    brushId: expectString(row[2], "brush_id"),
    category: expectString(row[3], "category"),
    searchText: expectString(row[4], "search_text"),
    payload: expectString(row[5], "payload"),
    pinned: pinned === 1,
    activityAt: expectNumber(row[7], "activity_at"),
    createdAt: expectNumber(row[8], "created_at"),
    updatedAt: expectNumber(row[9], "updated_at"),
    lastUsedAt: expectNullableNumber(row[10], "last_used_at"),
  };
}

function rowToFilterLibraryRecord(row: readonly unknown[]): StudioFilterLibrarySqlRecord {
  const favorite = expectNumber(row[8], "favorite");
  if (favorite !== 0 && favorite !== 1) {
    throw new Error(`studio local database: unexpected filter favorite value ${favorite}`);
  }
  return {
    id: expectString(row[0], "id"),
    name: expectString(row[1], "name"),
    packageId: expectString(row[2], "package_id"),
    entryId: expectString(row[3], "entry_id"),
    engine: expectString(row[4], "engine"),
    category: expectString(row[5], "category"),
    searchText: expectString(row[6], "search_text"),
    payload: expectString(row[7], "payload"),
    favorite: favorite === 1,
    sortOrder: expectNumber(row[9], "sort_order"),
    createdAt: expectNumber(row[10], "created_at"),
    updatedAt: expectNumber(row[11], "updated_at"),
  };
}

function brushRecordBindValues(
  record: StudioBrushLibrarySqlRecord,
): readonly StudioSqliteBindValue[] {
  return [
    record.id,
    record.name,
    record.brushId,
    record.category,
    record.searchText,
    record.payload,
    record.pinned ? 1 : 0,
    record.activityAt,
    record.createdAt,
    record.updatedAt,
    record.lastUsedAt,
  ];
}

function filterRecordBindValues(
  record: StudioFilterLibrarySqlRecord,
): readonly StudioSqliteBindValue[] {
  return [
    record.id,
    record.name,
    record.packageId,
    record.entryId,
    record.engine,
    record.category,
    record.searchText,
    record.payload,
    record.favorite ? 1 : 0,
    record.sortOrder,
    record.createdAt,
    record.updatedAt,
  ];
}

function sameBrushLibraryRecord(
  left: StudioBrushLibrarySqlRecord,
  right: StudioBrushLibrarySqlRecord,
): boolean {
  return sameSqlBindValues(brushRecordBindValues(left), brushRecordBindValues(right));
}

function sameFilterLibraryRecord(
  left: StudioFilterLibrarySqlRecord,
  right: StudioFilterLibrarySqlRecord,
): boolean {
  return sameSqlBindValues(filterRecordBindValues(left), filterRecordBindValues(right));
}

export function queryBrushLibraryRecords(
  sql: StudioSqliteExecutionPort,
  query: StudioBrushLibrarySqlQuery,
): StudioBrushLibrarySqlPage {
  if (!Number.isSafeInteger(query.limit) || query.limit <= 0) {
    throw new Error(
      `studio local database: brush query limit must be a positive safe integer, got ${query.limit}`,
    );
  }
  const filters: string[] = [];
  const filterParams: StudioSqliteBindValue[] = [];
  if (query.category !== null) {
    filters.push("category = ?");
    filterParams.push(query.category);
  }
  if (query.pinned !== null) {
    filters.push("pinned = ?");
    filterParams.push(query.pinned ? 1 : 0);
  }
  if (query.search.length > 0) {
    filters.push("instr(search_text, ?) > 0");
    filterParams.push(query.search);
  }
  const filteredWhere = filters.length > 0 ? ` WHERE ${filters.join(" AND ")}` : "";
  const countRows = sql.selectRows(
    `SELECT COUNT(*) FROM brush_library_records${filteredWhere}`,
    filterParams,
    1,
  );
  const totalCount = expectNumber(countRows[0]?.[0], "COUNT(*)");

  const pageFilters = [...filters];
  const pageParams = [...filterParams];
  if (query.after !== null) {
    const pinned = query.after.pinned ? 1 : 0;
    pageFilters.push(`(
      pinned < ?
      OR (pinned = ? AND activity_at < ?)
      OR (pinned = ? AND activity_at = ? AND created_at < ?)
      OR (pinned = ? AND activity_at = ? AND created_at = ? AND id > ?)
    )`);
    pageParams.push(
      pinned,
      pinned,
      query.after.activityAt,
      pinned,
      query.after.activityAt,
      query.after.createdAt,
      pinned,
      query.after.activityAt,
      query.after.createdAt,
      query.after.id,
    );
  }
  const pageWhere = pageFilters.length > 0 ? ` WHERE ${pageFilters.join(" AND ")}` : "";
  const rows = sql.selectRows(
    `SELECT ${BRUSH_RECORD_COLUMNS} FROM brush_library_records${pageWhere}
      ORDER BY ${BRUSH_RECORD_ORDER_SQL} LIMIT ?`,
    [...pageParams, query.limit + 1],
    11,
  ).map(rowToBrushLibraryRecord);
  return {
    records: rows.slice(0, query.limit),
    hasMore: rows.length > query.limit,
    totalCount,
  };
}

export function getBrushLibraryRecord(
  sql: StudioSqliteExecutionPort,
  id: string,
): StudioBrushLibrarySqlRecord | null {
  const row = sql.selectRows(BRUSH_RECORD_GET_SQL, [id], 11)[0];
  return row === undefined ? null : rowToBrushLibraryRecord(row);
}

export function putBrushLibraryRecord(
  sql: StudioSqliteExecutionPort,
  record: StudioBrushLibrarySqlRecord,
): void {
  sql.run(BRUSH_RECORD_PUT_SQL, brushRecordBindValues(record));
}

export function putBrushLibraryRecords(
  sql: StudioSqliteExecutionPort,
  records: readonly StudioBrushLibrarySqlRecord[],
): void {
  sql.transaction(() => {
    for (const record of records) {
      sql.run(BRUSH_RECORD_PUT_SQL, brushRecordBindValues(record));
    }
  });
}

export function compareAndRestoreBrushLibraryRecords(
  sql: StudioSqliteExecutionPort,
  entries: readonly StudioBrushLibrarySqlCompareAndRestoreEntry[],
  sidecars: readonly StudioKeyValueSqlCompareAndRestoreEntry[] = [],
): StudioSqlCompareAndRestoreResult {
  assertCompareAndRestoreRecordEntries(entries, "brush-library");
  assertCompareAndRestoreSidecars(sidecars);
  const restoredIds: string[] = [];
  const conflictIds: string[] = [];
  sql.transaction(() => {
    const sidecarsToRestore: StudioKeyValueSqlCompareAndRestoreEntry[] = [];
    for (const sidecar of sidecars) {
      const identity = `${sidecar.namespace}\u0000${sidecar.key}`;
      const row = sql.selectRows(KV_GET_SQL, [sidecar.namespace, sidecar.key], 1)[0];
      const current = row === undefined ? null : expectString(row[0], "value");
      if (current === sidecar.restore) continue;
      if (current !== sidecar.expected) {
        // A newer package operation owns this sidecar. Do not restore any row from the stale
        // snapshot, even if an individual row still happens to equal its old install candidate.
        conflictIds.push(identity);
        return;
      }
      sidecarsToRestore.push(sidecar);
    }

    for (const entry of entries) {
      const row = sql.selectRows(BRUSH_RECORD_GET_SQL, [entry.id], 11)[0];
      const current = row === undefined ? null : rowToBrushLibraryRecord(row);
      const alreadyRestored = current === null
        ? entry.restore === null
        : entry.restore !== null && sameBrushLibraryRecord(current, entry.restore);
      if (alreadyRestored) continue;
      if (current === null || !sameBrushLibraryRecord(current, entry.expected)) {
        conflictIds.push(entry.id);
        continue;
      }
      if (entry.restore === null) sql.run(BRUSH_RECORD_DELETE_SQL, [entry.id]);
      else sql.run(BRUSH_RECORD_PUT_SQL, brushRecordBindValues(entry.restore));
      restoredIds.push(entry.id);
    }
    for (const sidecar of sidecarsToRestore) {
      const identity = `${sidecar.namespace}\u0000${sidecar.key}`;
      if (sidecar.restore === null) {
        sql.run(KV_DELETE_SQL, [sidecar.namespace, sidecar.key]);
      } else {
        sql.run(KV_SET_SQL, [
          sidecar.namespace,
          sidecar.key,
          sidecar.restore,
          sql.now(),
        ]);
      }
      restoredIds.push(identity);
    }
  });
  return { restoredIds, conflictIds };
}

export function insertMissingBrushLibraryRecords(
  sql: StudioSqliteExecutionPort,
  records: readonly StudioBrushLibrarySqlRecord[],
): number {
  let inserted = 0;
  sql.transaction(() => {
    for (const record of records) {
      sql.run(BRUSH_RECORD_INSERT_MISSING_SQL, brushRecordBindValues(record));
      inserted += sql.changes();
    }
  });
  return inserted;
}

export function deleteBrushLibraryRecord(
  sql: StudioSqliteExecutionPort,
  id: string,
): StudioDeletedBrushLibrarySqlRecord | null {
  let deleted: StudioDeletedBrushLibrarySqlRecord | null = null;
  sql.transaction(() => {
    const row = sql.selectRows(BRUSH_RECORD_GET_SQL, [id], 11)[0];
    if (row === undefined) return;
    const record = rowToBrushLibraryRecord(row);
    const pinned = record.pinned ? 1 : 0;
    const indexRows = sql.selectRows(
      `SELECT COUNT(*) FROM brush_library_records WHERE
        pinned > ?
        OR (pinned = ? AND activity_at > ?)
        OR (pinned = ? AND activity_at = ? AND created_at > ?)
        OR (pinned = ? AND activity_at = ? AND created_at = ? AND id < ?)`,
      [
        pinned,
        pinned,
        record.activityAt,
        pinned,
        record.activityAt,
        record.createdAt,
        pinned,
        record.activityAt,
        record.createdAt,
        record.id,
      ],
      1,
    );
    const index = expectNumber(indexRows[0]?.[0], "COUNT(*)");
    sql.run(BRUSH_RECORD_DELETE_SQL, [id]);
    deleted = { record, index };
  });
  return deleted;
}

export function listBrushLibraryNames(sql: StudioSqliteExecutionPort): string[] {
  return sql.selectRows(BRUSH_RECORD_NAMES_SQL, [], 1).map((row) =>
    expectString(row[0], "name"),
  );
}

export function queryFilterLibraryRecords(
  sql: StudioSqliteExecutionPort,
  query: StudioFilterLibrarySqlQuery,
): StudioFilterLibrarySqlPage {
  if (!Number.isSafeInteger(query.limit) || query.limit <= 0) {
    throw new Error(
      `studio local database: filter query limit must be a positive safe integer, got ${query.limit}`,
    );
  }
  const filters: string[] = [];
  const filterParams: StudioSqliteBindValue[] = [];
  if (query.category !== null) {
    filters.push("category = ?");
    filterParams.push(query.category);
  }
  if (query.engine !== null) {
    filters.push("engine = ?");
    filterParams.push(query.engine);
  }
  if (query.favorite !== null) {
    filters.push("favorite = ?");
    filterParams.push(query.favorite ? 1 : 0);
  }
  if (query.search.length > 0) {
    filters.push("instr(search_text, ?) > 0");
    filterParams.push(query.search);
  }
  const filteredWhere = filters.length > 0 ? ` WHERE ${filters.join(" AND ")}` : "";
  const countRows = sql.selectRows(
    `SELECT COUNT(*) FROM filter_library_records${filteredWhere}`,
    filterParams,
    1,
  );
  const totalCount = expectNumber(countRows[0]?.[0], "COUNT(*)");

  const pageFilters = [...filters];
  const pageParams = [...filterParams];
  if (query.after !== null) {
    const favorite = query.after.favorite ? 1 : 0;
    pageFilters.push(`(
      favorite < ?
      OR (favorite = ? AND sort_order > ?)
      OR (favorite = ? AND sort_order = ? AND updated_at < ?)
      OR (favorite = ? AND sort_order = ? AND updated_at = ? AND id > ?)
    )`);
    pageParams.push(
      favorite,
      favorite,
      query.after.sortOrder,
      favorite,
      query.after.sortOrder,
      query.after.updatedAt,
      favorite,
      query.after.sortOrder,
      query.after.updatedAt,
      query.after.id,
    );
  }
  const pageWhere = pageFilters.length > 0 ? ` WHERE ${pageFilters.join(" AND ")}` : "";
  const rows = sql.selectRows(
    `SELECT ${FILTER_RECORD_COLUMNS} FROM filter_library_records${pageWhere}
      ORDER BY ${FILTER_RECORD_ORDER_SQL} LIMIT ?`,
    [...pageParams, query.limit + 1],
    12,
  ).map(rowToFilterLibraryRecord);
  return {
    records: rows.slice(0, query.limit),
    hasMore: rows.length > query.limit,
    totalCount,
  };
}

export function getFilterLibraryRecord(
  sql: StudioSqliteExecutionPort,
  id: string,
): StudioFilterLibrarySqlRecord | null {
  const row = sql.selectRows(FILTER_RECORD_GET_SQL, [id], 12)[0];
  return row === undefined ? null : rowToFilterLibraryRecord(row);
}

export function putFilterLibraryRecord(
  sql: StudioSqliteExecutionPort,
  record: StudioFilterLibrarySqlRecord,
): void {
  sql.run(FILTER_RECORD_PUT_SQL, filterRecordBindValues(record));
}

export function putFilterLibraryRecords(
  sql: StudioSqliteExecutionPort,
  records: readonly StudioFilterLibrarySqlRecord[],
): void {
  sql.transaction(() => {
    for (const record of records) {
      sql.run(FILTER_RECORD_PUT_SQL, filterRecordBindValues(record));
    }
  });
}

export function compareAndRestoreFilterLibraryRecords(
  sql: StudioSqliteExecutionPort,
  entries: readonly StudioFilterLibrarySqlCompareAndRestoreEntry[],
): StudioSqlCompareAndRestoreResult {
  assertCompareAndRestoreRecordEntries(entries, "filter-library");
  const restoredIds: string[] = [];
  const conflictIds: string[] = [];
  sql.transaction(() => {
    for (const entry of entries) {
      const row = sql.selectRows(FILTER_RECORD_GET_SQL, [entry.id], 12)[0];
      const current = row === undefined ? null : rowToFilterLibraryRecord(row);
      const alreadyRestored = current === null
        ? entry.restore === null
        : entry.restore !== null && sameFilterLibraryRecord(current, entry.restore);
      if (alreadyRestored) continue;
      if (current === null || !sameFilterLibraryRecord(current, entry.expected)) {
        conflictIds.push(entry.id);
        continue;
      }
      if (entry.restore === null) sql.run(FILTER_RECORD_DELETE_SQL, [entry.id]);
      else sql.run(FILTER_RECORD_PUT_SQL, filterRecordBindValues(entry.restore));
      restoredIds.push(entry.id);
    }
  });
  return { restoredIds, conflictIds };
}

export function insertMissingFilterLibraryRecords(
  sql: StudioSqliteExecutionPort,
  records: readonly StudioFilterLibrarySqlRecord[],
): number {
  let inserted = 0;
  sql.transaction(() => {
    for (const record of records) {
      sql.run(FILTER_RECORD_INSERT_MISSING_SQL, filterRecordBindValues(record));
      inserted += sql.changes();
    }
  });
  return inserted;
}

export function deleteFilterLibraryRecord(
  sql: StudioSqliteExecutionPort,
  id: string,
): StudioDeletedFilterLibrarySqlRecord | null {
  let deleted: StudioDeletedFilterLibrarySqlRecord | null = null;
  sql.transaction(() => {
    const row = sql.selectRows(FILTER_RECORD_GET_SQL, [id], 12)[0];
    if (row === undefined) return;
    const record = rowToFilterLibraryRecord(row);
    const favorite = record.favorite ? 1 : 0;
    const indexRows = sql.selectRows(
      `SELECT COUNT(*) FROM filter_library_records WHERE
        favorite > ?
        OR (favorite = ? AND sort_order < ?)
        OR (favorite = ? AND sort_order = ? AND updated_at > ?)
        OR (favorite = ? AND sort_order = ? AND updated_at = ? AND id < ?)`,
      [
        favorite,
        favorite,
        record.sortOrder,
        favorite,
        record.sortOrder,
        record.updatedAt,
        favorite,
        record.sortOrder,
        record.updatedAt,
        record.id,
      ],
      1,
    );
    const index = expectNumber(indexRows[0]?.[0], "COUNT(*)");
    sql.run(FILTER_RECORD_DELETE_SQL, [id]);
    deleted = { record, index };
  });
  return deleted;
}

export function deleteFilterLibraryRecords(
  sql: StudioSqliteExecutionPort,
  ids: readonly string[],
): number {
  let deleted = 0;
  sql.transaction(() => {
    for (const id of new Set(ids)) {
      sql.run(FILTER_RECORD_DELETE_SQL, [id]);
      deleted += sql.changes();
    }
  });
  return deleted;
}
