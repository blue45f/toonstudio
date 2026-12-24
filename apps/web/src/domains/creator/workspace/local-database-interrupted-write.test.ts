/**
 * 저장하는 도중에 탭이 꺼진 뒤의 로컬 데이터베이스.
 *
 * 브라우저가 쓰는 SQLite 배포본과 파일 층을 그대로 돌리고, 저장 하나가 파일에 쓰는 순간마다 끊어 본다. SQLite 는 끊긴 저장을
 * 다음에 열 때 저널로 되돌린다. 배포본 3.53 의 파일 층은 그 저널을 못 본 척하게 해서 `patches/` 의 패치로 고쳐 쓴다.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioMemoryOriginFiles } from "../__fixtures__/studio-memory-origin-files.test-support";
import { FIRST, image, KEY, saved, SECOND } from "../storage/autosave-written-bytes.test-fixture";
import { createStudioAutosaveSqliteStore } from "../storage/autosave-sqlite-store";
import { openStudioLocalDatabase, type StudioLocalDatabase, type StudioSqliteApiHandle } from "./local-database";

import type { StudioAutosavePayload } from "../studio-autosave";

const PACKAGE = dirname(createRequire(import.meta.url).resolve("@sqlite.org/sqlite-wasm/package.json"));
const quiet = () => undefined;

/** 탭을 새로 열 때처럼 SQLite 를 처음부터 띄운다. */
async function loadSqlite(): Promise<StudioSqliteApiHandle> {
  const { default: initialize } = await import(/* @vite-ignore */ pathToFileURL(join(PACKAGE, "dist/index.mjs")).href) as { default: (options: object) => Promise<StudioSqliteApiHandle> };
  vi.stubGlobal("sqlite3ApiConfig", { disable: { vfs: { opfs: true, "opfs-vfs": true, "opfs-wl": true } }, wasmfsOpfsDir: false, log: quiet, warn: quiet, error: quiet, debug: quiet });
  return initialize({ wasmBinary: readFileSync(join(PACKAGE, "dist/sqlite3.wasm")), print: quiet, printErr: quiet });
}

const origin = createStudioMemoryOriginFiles();
beforeEach(() => { for (const [name, value] of Object.entries(origin.globals)) vi.stubGlobal(name, value); });
afterEach(() => { origin.keepWriting(); vi.unstubAllGlobals(); });

const openTab = (): Promise<StudioLocalDatabase> => openStudioLocalDatabase({ loadSqlite });
const [before, after] = [saved(1, [image("a", FIRST)]), saved(2, [image("a", FIRST), image("b", SECOND)])];
/** 저장 도중에 바뀌는 원고. 글의 길이가 같으면 파일의 크기도 그대로라 겉으로는 멀쩡해 보인다. */
const SAVES: Readonly<Record<string, StudioAutosavePayload>> = {
  "그림을 더한": after,
  "그림을 길이가 같은 다른 그림으로 바꾼": saved(1, [image("a", FIRST.replace(/A/gu, "B"))]),
};

describe.each(Object.entries(SAVES))("%s 저장을 쓰는 순간마다 끊어 보기", (_name, next) => {
  it("다시 열면 앞의 저장본이나 새 저장본이 온전히 있고, 다른 기록도 그대로다", async () => {
    origin.restore(new Map());
    const first = await openTab();
    await first.kvSet("다른 기록", "붓", "그대로");
    await createStudioAutosaveSqliteStore(first).write(KEY, saved(0, [image("a", SECOND)]));
    await createStudioAutosaveSqliteStore(first).write(KEY, before);
    first.close();
    const base = origin.snapshot();

    const found = new Set<string>();
    let isFinished = false;
    for (let writes = 0; !isFinished; writes += 1) {
      origin.restore(base);
      const interrupted = createStudioAutosaveSqliteStore(await openTab());
      origin.stopAfter(writes);
      isFinished = await interrupted.write(KEY, next).then(() => true, () => false);
      origin.keepWriting();

      const reopened = await openTab();
      expect(await reopened.kvGet("다른 기록", "붓"), `${writes}번째 쓰기`).toBe("그대로");
      const read = await createStudioAutosaveSqliteStore(reopened).read(KEY);
      const pages = JSON.stringify(read?.state === "snapshot" ? read.payload.pagesList : null);
      const kind = [before, next].findIndex(({ pagesList }) => JSON.stringify(pagesList) === pages);
      expect(kind, `${writes}번째 쓰기`).not.toBe(-1);
      found.add(["앞", "새"][kind] ?? "");
      reopened.close();
    }
    expect([...found]).toEqual(["앞", "새"]);
  }, 120_000);
});
