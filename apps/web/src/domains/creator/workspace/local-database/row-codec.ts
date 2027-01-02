import {
  StudioSqliteCorruptError,
  type StudioSqliteBindValue,
} from "./contracts";

/**
 * 내부 저장소 연산이 공유하는 SQL 실행 포트.
 * 각 도메인 저장소는 이 얇은 인터페이스를 통해 단일 statement 캐시와 트랜잭션을 공유한다.
 */
export interface StudioSqliteExecutionPort {
  selectRows(
    sql: string,
    params: readonly StudioSqliteBindValue[],
    columnCount: number,
  ): unknown[][];
  transaction(work: () => void): void;
  run(sql: string, params: readonly StudioSqliteBindValue[]): void;
  changes(): number;
  now(): number;
}

export function isStudioSqliteCorruption(error: unknown): boolean {
  if (error instanceof StudioSqliteCorruptError) return true;
  const message = error instanceof Error ? error.message : String(error);
  return /SQLITE_CORRUPT|database disk image is malformed|malformed database schema|SQLITE_NOTADB|file is not a database/iu.test(
    message,
  );
}

function errorName(error: unknown): string {
  if (typeof error === "object" && error !== null && "name" in error) {
    const name = (error as { name?: unknown }).name;
    if (typeof name === "string") return name;
  }
  return "";
}

export function isStudioOpfsModificationLocked(error: unknown): boolean {
  if (errorName(error) === "NoModificationAllowedError") return true;
  const message = error instanceof Error ? error.message : String(error);
  return /NoModificationAllowedError|modifications are not allowed/iu.test(message);
}

export function isStudioOpfsNotFound(error: unknown): boolean {
  return errorName(error) === "NotFoundError";
}

export function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function wrapStudioSqliteStepError(error: unknown): unknown {
  if (!isStudioSqliteCorruption(error)) return error;
  return error instanceof StudioSqliteCorruptError
    ? error
    : new StudioSqliteCorruptError(describeError(error), { cause: error });
}

export function expectString(value: unknown, column: string): string {
  if (typeof value !== "string") {
    throw new Error(`studio local database: column ${column} is not TEXT`);
  }
  return value;
}

export function expectNumber(value: unknown, column: string): number {
  if (typeof value !== "number") {
    throw new Error(`studio local database: column ${column} is not numeric`);
  }
  return value;
}

export function expectNullableNumber(value: unknown, column: string): number | null {
  if (value === null) return null;
  return expectNumber(value, column);
}

export function sameSqlBindValues(
  left: readonly StudioSqliteBindValue[],
  right: readonly StudioSqliteBindValue[],
): boolean {
  return left.length === right.length
    && left.every((value, index) => Object.is(value, right[index]));
}
