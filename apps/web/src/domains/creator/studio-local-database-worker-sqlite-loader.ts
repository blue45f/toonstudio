import type { StudioSqliteApiHandle } from "./studio-local-database";

interface StudioSqliteWasmModule {
  // 고정 버전 3.53.0-build1의 Emscripten 부트스트랩 계약이다.
  // locateFile은 안정적인 공개 API가 아니므로 패키지 업그레이드 때 다시 검증한다.
  default(options: { readonly locateFile: (filename: string) => string }): Promise<StudioSqliteApiHandle>;
}

interface StudioSqliteApiConfigGlobal {
  sqlite3ApiConfig?: unknown;
}

export interface StudioLocalDatabaseWorkerSqliteLoaderOptions {
  readonly globalObject?: StudioSqliteApiConfigGlobal;
  readonly loadModule?: () => Promise<StudioSqliteWasmModule>;
  readonly loadWasmUrl?: () => Promise<string>;
}

/**
 * Initializes sqlite-wasm for the single SAH-pool authority owned by our DedicatedWorker.
 *
 * sqlite-wasm otherwise attempts to install its separate `opfs` and `opfs-wl` VFSes, each of
 * which launches an additional async proxy Worker. ToonStudio never uses those VFSes and Vite
 * cannot infer their package-internal runtime URL from the prebundled module. Disable only those
 * optional installers while leaving `opfs-sahpool` enabled for openStudioLocalDatabase().
 */
export async function loadStudioLocalDatabaseWorkerSqlite(
  options: StudioLocalDatabaseWorkerSqliteLoaderOptions = {},
): Promise<StudioSqliteApiHandle> {
  const globalObject = options.globalObject ?? globalThis as StudioSqliteApiConfigGlobal;
  if (Object.hasOwn(globalObject, "sqlite3ApiConfig")) {
    throw new Error("sqlite3ApiConfig is already owned by another initializer in this Worker");
  }
  const config = Object.freeze({
    disable: Object.freeze({
      vfs: Object.freeze({
        opfs: true,
        "opfs-vfs": true,
        "opfs-wl": true,
      }),
    }),
    wasmfsOpfsDir: false,
  });
  globalObject.sqlite3ApiConfig = config;
  try {
    // 명시적 자산 import가 개발 서버의 허용 경로와 배포 번들의 해시 경로를 Vite에 등록한다.
    const wasmUrl = await (options.loadWasmUrl ?? (async () => {
      const asset = await import("@sqlite.org/sqlite-wasm/sqlite3.wasm?url");
      return asset.default;
    }))();
    const module = await (options.loadModule ?? (async () => {
      const loaded = await import("@sqlite.org/sqlite-wasm");
      return loaded as unknown as StudioSqliteWasmModule;
    }))();
    return await module.default({
      locateFile: (filename) => {
        if (filename !== "sqlite3.wasm") {
          throw new Error(`Unexpected sqlite-wasm bootstrap asset: ${filename}`);
        }
        return wasmUrl;
      },
    });
  } finally {
    // The upstream bootstrap normally deletes this itself. Also clean it on an early load failure.
    if (globalObject.sqlite3ApiConfig === config) delete globalObject.sqlite3ApiConfig;
  }
}
