import { createHash } from "node:crypto";

import { ServiceUnavailableException } from "@nestjs/common";

import { awaitingModelReceipt, projectJobDeadline, type Studio3dGenerationJobLedger, type Studio3dGenerationJobRecord } from "./studio-3d-generation-job-ledger";
import type { Studio3dGenerationArtifactStore, Studio3dGenerationStoredArtifact } from "./studio-3d-generation-postgres-store";
import { assertGlb, modelBinary } from "./studio-3d-provider-envelope";

function digest(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

// 같은 모델도 사용자와 작업별로 따로 보관한다. 응답이 끊겨도 작업 번호로 저장한 파일을 찾을 수 있다.
function revisionId(record: Studio3dGenerationJobRecord): string {
  return `3drev_${digest(`${record.id}\0${record.providerTaskId}`).slice(0, 24)}`;
}

function modelReceipt(record: Studio3dGenerationJobRecord, bytes: Uint8Array): Studio3dGenerationStoredArtifact {
  assertGlb(bytes);
  const hash = digest(bytes);
  return {
    revision: {
      id: revisionId(record), sourceJobId: record.id, contentHashSha256: hash,
      modelId: `model_${hash.slice(0, 24)}`, byteLength: bytes.byteLength,
      mimeType: "model/gltf-binary", objectKey: `studio-3d/${record.userId}/${record.id}/${hash}.glb`,
      validationVersion: "glb-v2-header-v1", createdAtMs: Date.now(),
    },
    bytes,
  };
}

export class Studio3dModelExport {
  readonly #pending = new Map<string, { receipt: Studio3dGenerationStoredArtifact; timer: NodeJS.Timeout }>();

  constructor(
    private readonly ledger: Studio3dGenerationJobLedger,
    private readonly store: Studio3dGenerationArtifactStore,
    private readonly onTerminal: (record: Studio3dGenerationJobRecord) => Promise<void>,
  ) {}

  /** 생성 중인 작업과 반출을 끝낸 작업을 구분해 사용자별 동시 생성 자리를 돌려준다. */
  async releaseOverdue(userId: string) {
    const records = await this.ledger.list(userId);
    const now = Date.now();
    if (records.some(record => projectJobDeadline(record, now) !== record)) {
      for (const job of await this.ledger.expireOverdueJobs(userId)) await this.onTerminal(job);
    }
    for (const record of records) {
      if (record.deadlineAtMs <= now && awaitingModelReceipt(record)) await this.resume(record);
    }
  }

  async read(userId: string, revisionId: string) {
    const stored = await this.store.getArtifact(revisionId);
    if (!stored) throw new Error("3D generation artifact was not found.");
    const job = await this.ledger.requireOwned(userId, stored.revision.sourceJobId);
    const revision = job.artifactRevision;
    if (job.state !== "ready" || revision?.id !== revisionId || stored.revision.id !== revisionId ||
      revision.sourceJobId !== job.id) throw new Error("3D generation artifact ownership mismatch.");
    if (revision.byteLength !== stored.bytes.byteLength || revision.contentHashSha256 !== digest(stored.bytes)) {
      throw new ServiceUnavailableException("저장된 3D 파일이 원장 정보와 일치하지 않아요.");
    }
    return { revision, bytes: stored.bytes };
  }

  async start(
    record: Studio3dGenerationJobRecord,
    signal: AbortSignal,
    download: (transfer: AbortSignal) => Promise<unknown>,
  ) {
    const claimed = await this.ledger.advanceModelExport(record, "downloading", { signal });
    if (!claimed) return this.ledger.require(record.id);
    if (claimed.state === "expired") {
      await this.onTerminal(claimed);
      return claimed;
    }
    if (signal.aborted) return this.ledger.releaseUnsentModelExport(record);
    const remaining = claimed.deadlineAtMs - Date.now();
    if (remaining <= 0) return this.resume(claimed);
    let receipt: Studio3dGenerationStoredArtifact;
    try {
      // 발송 뒤에는 탭이 닫혀도 차감된 모델을 보관한다. 공급자의 전송 제한과 원장 기한은 유지한다.
      const binary = modelBinary(await download(AbortSignal.timeout(remaining)));
      if (!binary) throw new TypeError("공급자가 모델 파일을 보내지 않았어요.");
      receipt = modelReceipt(claimed, binary.bytes);
    } catch (error) {
      // 원격 응답이 끊겨도 이미 한도가 차감됐을 수 있다. 다음 조회에서 내보내기를 반복하지 않는다.
      const failed = await this.ledger.advanceModelExport(claimed, "failed", {
        terminalReason: "모델 내보내기를 확인하지 못했어요. 중복 차감을 막기 위해 자동 재요청하지 않아요.",
      });
      if (failed) await this.onTerminal(failed);
      throw error;
    }
    return this.#save(claimed, receipt);
  }

  async resume(record: Studio3dGenerationJobRecord) {
    const pending = this.#pending.get(record.id);
    if (pending) {
      this.#pending.delete(record.id);
      clearTimeout(pending.timer);
      return this.#save(record, pending.receipt);
    }
    const receipt = await this.store.getArtifact(revisionId(record));
    if (!receipt) {
      // 생성 기한 직전에 시작한 파일 수신이 전송 제한 시간 안에 끝날 때까지 기다린다.
      if (Date.now() >= Math.max(record.deadlineAtMs, record.updatedAtMs + 60_000)) {
        const expired = await this.ledger.advanceModelExport(record, "expired", {
          terminalReason: "모델 보관을 확인하지 못했어요. 공급자 차감 여부를 확인할 수 없어 중복 차감을 막기 위해 자동 재요청하지 않아요. 공급자 작업 번호를 확인해 주세요.",
        });
        if (expired) await this.onTerminal(expired);
      }
      return this.ledger.require(record.id);
    }
    const expected = modelReceipt(record, receipt.bytes).revision;
    const { revision } = receipt;
    if (revision.sourceJobId !== record.id || revision.id !== expected.id ||
      revision.contentHashSha256 !== expected.contentHashSha256 || revision.byteLength !== expected.byteLength ||
      revision.objectKey !== expected.objectKey || revision.mimeType !== expected.mimeType ||
      revision.modelId !== expected.modelId || revision.validationVersion !== expected.validationVersion) {
      throw new ServiceUnavailableException("보관한 모델의 작업 정보와 파일이 일치하지 않아요.");
    }
    return this.#attach(record, receipt);
  }

  async #save(record: Studio3dGenerationJobRecord, receipt: Studio3dGenerationStoredArtifact) {
    try {
      // 원장 확정과 별도로 먼저 저장한다. ready 전에는 사용자에게 파일을 노출하지 않는다.
      await this.store.putArtifact(receipt);
    } catch {
      // 저장소 장애가 이어질 때에만 프로세스 안에 잠시 보관한다. 작업 기한과 모델 한 개 분량을 넘기지 않는다.
      const used = [...this.#pending.values()].reduce((sum, item) => sum + item.receipt.bytes.byteLength, 0);
      const remaining = record.deadlineAtMs - Date.now();
      if (remaining > 0 && used + receipt.bytes.byteLength <= 100 * 1024 * 1024) {
        const timer = setTimeout(() => this.#pending.delete(record.id), remaining);
        timer.unref();
        this.#pending.set(record.id, { receipt, timer });
      }
      throw new ServiceUnavailableException("모델 보관이 지연되고 있어요. 다시 생성하지 말고 기존 작업을 확인해 주세요.");
    }
    return this.#attach(record, receipt);
  }

  async #attach(record: Studio3dGenerationJobRecord, receipt: Studio3dGenerationStoredArtifact) {
    let current = record;
    if (current.state === "downloading") {
      const validating = await this.ledger.advanceModelExport(current, "validating");
      if (!validating) return this.ledger.require(record.id);
      current = validating;
    }
    if (current.state === "validating") {
      const importing = await this.ledger.advanceModelExport(current, "importing");
      if (!importing) return this.ledger.require(record.id);
      current = importing;
    }
    const ready = await this.ledger.attachModelExport(current, receipt.revision);
    if (ready.state === "ready") await this.onTerminal(ready);
    return ready;
  }
}
