import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";

const MAX_RECORD_BYTES = 300_000;

export function digestLocalTextInput(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** 배타적 생성 기록은 프로세스가 종료돼도 모호한 요청의 재전송을 막는다. */
export function createLocalTextLedger(directory) {
  const recordPath = (operationId) => join(directory, digestLocalTextInput(operationId) + ".json");
  async function read(path) {
    const file = await open(path, "r");
    try {
      if ((await file.stat()).size > MAX_RECORD_BYTES) throw new Error("record-too-large");
      const value = JSON.parse(await readFile(file, "utf8"));
      if (value?.version !== 1 || typeof value.inputDigest !== "string"
        || !["started", "completed", "failed", "unknown"].includes(value.status)) throw new Error("invalid-record");
      return value;
    } finally { await file.close(); }
  }
  return {
    async reserve(operationId, inputDigest) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const path = recordPath(operationId);
      let file;
      try { file = await open(path, "wx", 0o600); }
      catch (error) {
        if (error?.code === "EEXIST") {
          try { return { fresh: false, record: await read(path) }; }
          catch { return { fresh: false, record: null }; }
        }
        throw error;
      }
      const record = { version: 1, inputDigest, status: "started", createdAt: new Date().toISOString() };
      try { await file.writeFile(JSON.stringify(record)); await file.sync(); }
      finally { await file.close(); }
      return { fresh: true, record };
    },
    async complete(operationId, inputDigest, response) {
      const path = recordPath(operationId);
      const pending = await read(path);
      if (pending.inputDigest !== inputDigest) throw new Error("operation-conflict");
      const next = { ...pending, status: response.execution.status, response, finishedAt: new Date().toISOString() };
      const serialized = JSON.stringify(next);
      if (Buffer.byteLength(serialized) > MAX_RECORD_BYTES) throw new Error("record-too-large");
      const temporary = path + "." + randomUUID();
      let created = false;
      try {
        const file = await open(temporary, "wx", 0o600);
        created = true;
        try { await file.writeFile(serialized); await file.sync(); }
        finally { await file.close(); }
        await rename(temporary, path);
      }
      catch (error) {
        try { if (created) await unlink(temporary); }
        catch (cleanupError) {
          if (cleanupError?.code !== "ENOENT") throw new AggregateError([error, cleanupError], "operation-record-write-failed", { cause: cleanupError });
        }
        throw error;
      }
    },
  };
}
