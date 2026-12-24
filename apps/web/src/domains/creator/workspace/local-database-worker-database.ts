import type {
  StudioAtomicKeyValueDatabase, StudioCopyingKeyValueDatabase, StudioEnumerableKeyValueDatabase,
} from "../storage/studio-local-conditional-writes";
import type {
  StudioBrushLibraryDatabase,
  StudioCrdtOutboxDatabase,
  StudioCrdtRecoveryDatabase,
  StudioFilterLibraryDatabase,
} from "./local-database";
import type { StudioLocalDatabaseMaintenanceDatabase } from "./local-database-maintenance";
import type { StudioLocalDatabaseWorkerMethod } from "./local-database-worker-protocol";

/** The concrete SQLite implementation's complete public async capability surface. */
export type StudioLocalDatabaseWorkerDatabase = StudioAtomicKeyValueDatabase &
  StudioCopyingKeyValueDatabase &
  StudioEnumerableKeyValueDatabase &
  StudioBrushLibraryDatabase &
  StudioFilterLibraryDatabase &
  StudioCrdtOutboxDatabase &
  StudioCrdtRecoveryDatabase &
  StudioLocalDatabaseMaintenanceDatabase;

type AsyncMethodName<T> = {
  [Key in keyof T]: T[Key] extends (...args: never[]) => Promise<unknown> ? Key : never;
}[keyof T];

type DatabaseRpcMethod = Exclude<
  Extract<AsyncMethodName<StudioLocalDatabaseWorkerDatabase>, string>,
  "close"
>;
type MissingProtocolMethod = Exclude<DatabaseRpcMethod, StudioLocalDatabaseWorkerMethod>;
type UnknownProtocolMethod = Exclude<StudioLocalDatabaseWorkerMethod, DatabaseRpcMethod>;

/** Compile-time drift tripwire: protocol and concrete async DB surface must remain identical. */
export const STUDIO_LOCAL_DATABASE_WORKER_METHOD_SURFACE_IS_COMPLETE: [
  MissingProtocolMethod,
  UnknownProtocolMethod,
] extends [never, never]
  ? true
  : never = true;
