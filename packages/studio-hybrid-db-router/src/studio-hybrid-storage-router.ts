/**
 * ToonStudio Greenfield Hybrid Storage Router (`StudioHybridStorageRouter`).
 */

export type StudioStorageEngineTarget =
  | "postgres-authority"
  | "lancedb-lakehouse"
  | "hybrid-zero-stale-merge";

export type StudioDistributionMode =
  | "internal_preview"
  | "creator_draft"
  | "commercial_release";

export type StudioLicenseFamily =
  | "permissive"
  | "commercial_cleared"
  | "non_commercial_nc"
  | "copyleft_gpl"
  | "proprietary_unverified";

export type StudioWorkloadKind =
  | "acid-cut-mutation"
  | "rights-bom-audit"
  | "role-scope-policy-check"
  | "short-text-lexical-rrf"
  | "multimodal-cut-similarity"
  | "time-travel-snapshot-diff"
  | "arrow-zero-copy-batch-scan"
  | "cow-branch-fork-merge";

export interface StudioWorkloadRoutingDecision {
  readonly workload: StudioWorkloadKind;
  readonly targetEngine: StudioStorageEngineTarget;
  readonly requiresZeroStaleOutboxOverlay: boolean;
  readonly rationale: string;
}

export interface StudioRightsBomCandidate {
  readonly assetUri: string;
  readonly assetKind:
    | "brush_stamp"
    | "font_typeface"
    | "bg3d_glb_mesh"
    | "vrm_character"
    | "audio_tts_voice"
    | "shader_material"
    | "reference_texture";
  readonly spdxLicenseCode: string;
  readonly licenseFamily: StudioLicenseFamily;
  readonly targetDistributionMode: StudioDistributionMode;
  readonly commercialClearanceVerified: boolean;
}

export interface StudioRightsBomCheckResult {
  readonly allowed: boolean;
  readonly violationCode:
    | null
    | "NC_COMMERCIAL_CONFLICT"
    | "GPL_COPYLEFT_COMMERCIAL_CONFLICT"
    | "UNVERIFIED_COMMERCIAL_CLEARANCE";
  readonly message: string;
}

export interface StudioMultimodalCutRecord {
  readonly cutId: string;
  readonly workId: string;
  readonly branchId: string;
  readonly episodeNumber: number;
  readonly cutOrder: number;
  readonly commitSeq: number;
  readonly outboxSeq: number;
  readonly tombstone: boolean;
  readonly dialogueKo: string;
  readonly emotionTags: readonly string[];
  readonly raster4kTileUri: string;
  readonly textEmbedding: Float32Array;
  readonly visualEmbedding: Float32Array;
  readonly lightingSh27: Float32Array;
  readonly entityIds: readonly string[];
}

export interface StudioOutboxDeltaEvent {
  readonly outboxSeq: number;
  readonly workId: string;
  readonly branchId: string;
  readonly operationKind: "upsert_cut" | "tombstone_cut";
  readonly record: StudioMultimodalCutRecord;
}

export interface StudioLoreGraphEdge {
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly relationType: string;
  readonly weight: number;
}

export interface StudioHybridMultimodalQuery {
  readonly workId: string;
  readonly branchId: string;
  readonly queryText: string;
  readonly textVector: Float32Array;
  readonly visualVector?: Float32Array;
  readonly lightingSh27Vector?: Float32Array;
  readonly seedEntityIds?: readonly string[];
  readonly rrfK?: number;
  readonly graphBoostWeight?: number;
  readonly limit?: number;
}

export interface StudioHybridScoredCutHit {
  readonly cutId: string;
  readonly episodeNumber: number;
  readonly cutOrder: number;
  readonly commitSeq: number;
  readonly dialogueKo: string;
  readonly raster4kTileUri: string;
  readonly fusedScore: number;
  readonly textRrfScore: number;
  readonly visualRrfScore: number;
  readonly lexicalRrfScore: number;
  readonly graphBoostScore: number;
  readonly sourceOrigin: "lancedb-indexed" | "postgres-outbox-overlay";
}

export interface StudioHybridQueryResponse {
  readonly hits: readonly StudioHybridScoredCutHit[];
  readonly committedOutboxSeq: number;
  readonly lancedbIndexedSeq: number;
  readonly overlayLagEventsApplied: number;
  readonly overlayTombstonesEvicted: number;
  readonly overlayUpsertsApplied: number;
}

export interface StudioTimeTravelDiffEntry {
  readonly cutSlotKey: string;
  readonly cutId: string;
  readonly changeKind: "added" | "modified" | "deleted";
  readonly fromCommitSeq: number | null;
  readonly toCommitSeq: number;
}

const NC_LICENSE_PATTERN = /(^|[-_])NC([-_]|$)/i;
const GPL_LICENSE_PATTERN = /(^|[-_])(A?GPL)([-_]|$)/i;

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-12 ? dot / denom : 0;
}

export function tokenizeKoreanEojeolBigrams(input: string): readonly string[] {
  const cleaned = input
    .toLowerCase()
    .replace(/[^0-9a-z가-힣\s]+/g, " ")
    .trim();
  if (cleaned.length === 0) return [];
  const tokens = new Set<string>();
  for (const word of cleaned.split(/\s+/)) {
    if (!word) continue;
    tokens.add(word);
    for (let i = 0; i + 1 < word.length; i += 1) {
      tokens.add(word.slice(i, i + 2));
    }
  }
  return Array.from(tokens);
}

export class StudioHybridStorageRouter {
  private committedOutboxSeq = 0;
  private lancedbIndexedSeq = 0;
  private readonly postgresAuthorityCuts = new Map<string, StudioMultimodalCutRecord>();
  private readonly outboxLedger: StudioOutboxDeltaEvent[] = [];
  private readonly lancedbLakehouseCuts = new Map<string, StudioMultimodalCutRecord>();
  private readonly commitHistory: StudioMultimodalCutRecord[] = [];
  private readonly loreEdges: StudioLoreGraphEdge[] = [];
  private readonly workDistributionModes = new Map<string, StudioDistributionMode>();
  private readonly rightsBomEntries: StudioRightsBomCandidate[] = [];

  routeWorkload(
    workload: StudioWorkloadKind,
    hasPendingOutboxLag = this.committedOutboxSeq > this.lancedbIndexedSeq,
  ): StudioWorkloadRoutingDecision {
    switch (workload) {
      case "acid-cut-mutation":
      case "rights-bom-audit":
      case "role-scope-policy-check":
      case "cow-branch-fork-merge":
        return {
          workload,
          targetEngine: "postgres-authority",
          requiresZeroStaleOutboxOverlay: false,
          rationale: "ACID 트랜잭션·권리 BOM·직군별 RLS 및 CoW 브랜치 권위는 PostgreSQL 18이 단독 보유합니다.",
        };
      case "short-text-lexical-rrf":
        return {
          workload,
          targetEngine: "postgres-authority",
          requiresZeroStaleOutboxOverlay: false,
          rationale: "단문 한국어 어절·바이그램 + pgvectorscale StreamingDiskANN 단일 RRF는 Postgres에서 즉시 처리합니다.",
        };
      case "multimodal-cut-similarity":
      case "time-travel-snapshot-diff":
      case "arrow-zero-copy-batch-scan":
        return {
          workload,
          targetEngine: hasPendingOutboxLag ? "hybrid-zero-stale-merge" : "lancedb-lakehouse",
          requiresZeroStaleOutboxOverlay: hasPendingOutboxLag,
          rationale: hasPendingOutboxLag
            ? "CDC 지연 구간(committed > indexed) 감지 시 LanceDB 결과에 Postgres Outbox 증분을 Zero-Stale 오버레이합니다."
            : "워터마크가 동기화되어 LanceDB 멀티모달 컬럼형 인덱스를 단독 스캔합니다.",
        };
    }
  }

  setWorkDistributionMode(workId: string, mode: StudioDistributionMode): void {
    if (mode === "commercial_release") {
      for (const entry of this.rightsBomEntries) {
        const check = this.validateRightsBomCandidate({
          ...entry,
          targetDistributionMode: "commercial_release",
        });
        if (!check.allowed) {
          throw new Error(`WORK_COMMERCIAL_PROMOTION_BLOCKED:${check.violationCode}:${entry.assetUri}`);
        }
      }
    }
    this.workDistributionModes.set(workId, mode);
  }

  validateRightsBomCandidate(
    candidate: StudioRightsBomCandidate,
    parentWorkMode?: StudioDistributionMode,
  ): StudioRightsBomCheckResult {
    const effectiveCommercial =
      candidate.targetDistributionMode === "commercial_release" ||
      parentWorkMode === "commercial_release";

    const isNc =
      candidate.licenseFamily === "non_commercial_nc" ||
      NC_LICENSE_PATTERN.test(candidate.spdxLicenseCode);
    const isGpl =
      candidate.licenseFamily === "copyleft_gpl" ||
      GPL_LICENSE_PATTERN.test(candidate.spdxLicenseCode);

    if (effectiveCommercial && isNc) {
      return {
        allowed: false,
        violationCode: "NC_COMMERCIAL_CONFLICT",
        message: `비상업(NC) 라이선스 에셋(${candidate.spdxLicenseCode})은 상업 배포 작품에 포함할 수 없습니다.`,
      };
    }
    if (effectiveCommercial && isGpl) {
      return {
        allowed: false,
        violationCode: "GPL_COPYLEFT_COMMERCIAL_CONFLICT",
        message: `카피레프트(GPL/AGPL) 에셋(${candidate.spdxLicenseCode})은 상업 배포 번들에 포함할 수 없습니다.`,
      };
    }
    if (
      effectiveCommercial &&
      (candidate.licenseFamily === "proprietary_unverified" ||
        !candidate.commercialClearanceVerified)
    ) {
      return {
        allowed: false,
        violationCode: "UNVERIFIED_COMMERCIAL_CLEARANCE",
        message: `상업 권리 검증이 완료되지 않은 에셋(${candidate.assetUri})은 상업 배포할 수 없습니다.`,
      };
    }

    return {
      allowed: true,
      violationCode: null,
      message: "권리 BOM 검증을 통과했습니다.",
    };
  }

  registerRightsBomEntry(workId: string, candidate: StudioRightsBomCandidate): void {
    const workMode = this.workDistributionModes.get(workId) ?? "creator_draft";
    const verdict = this.validateRightsBomCandidate(candidate, workMode);
    if (!verdict.allowed) {
      throw new Error(`RIGHTS_BOM_COMMERCIAL_CONFLICT:${verdict.violationCode}:${candidate.assetUri}`);
    }
    this.rightsBomEntries.push(candidate);
  }

  registerLoreEdge(edge: StudioLoreGraphEdge): void {
    this.loreEdges.push(edge);
  }

  commitAuthorityCutMutation(
    input: Omit<StudioMultimodalCutRecord, "outboxSeq">,
  ): StudioOutboxDeltaEvent {
    this.committedOutboxSeq += 1;
    const record: StudioMultimodalCutRecord = {
      ...input,
      outboxSeq: this.committedOutboxSeq,
    };
    const key = `${record.workId}::${record.branchId}::${record.cutId}`;
    if (record.tombstone) {
      this.postgresAuthorityCuts.delete(key);
    } else {
      this.postgresAuthorityCuts.set(key, record);
    }
    this.commitHistory.push(record);

    const event: StudioOutboxDeltaEvent = {
      outboxSeq: this.committedOutboxSeq,
      workId: record.workId,
      branchId: record.branchId,
      operationKind: record.tombstone ? "tombstone_cut" : "upsert_cut",
      record,
    };
    this.outboxLedger.push(event);
    return event;
  }

  syncOutboxToLakehouse(upToOutboxSeq = this.committedOutboxSeq): number {
    let applied = 0;
    for (const ev of this.outboxLedger) {
      if (ev.outboxSeq <= this.lancedbIndexedSeq || ev.outboxSeq > upToOutboxSeq) {
        continue;
      }
      const key = `${ev.workId}::${ev.branchId}::${ev.record.cutId}`;
      if (ev.operationKind === "tombstone_cut") {
        this.lancedbLakehouseCuts.delete(key);
      } else {
        this.lancedbLakehouseCuts.set(key, ev.record);
      }
      this.lancedbIndexedSeq = ev.outboxSeq;
      applied += 1;
    }
    return applied;
  }

  queryZeroStaleMultimodalRrf(
    query: StudioHybridMultimodalQuery,
  ): StudioHybridQueryResponse {
    const rrfK = query.rrfK ?? 60;
    const graphBoostWeight = query.graphBoostWeight ?? 0.18;
    const limit = query.limit ?? 20;

    const mergedCandidates = new Map<
      string,
      {
        readonly record: StudioMultimodalCutRecord;
        readonly origin: "lancedb-indexed" | "postgres-outbox-overlay";
      }
    >();

    for (const rec of this.lancedbLakehouseCuts.values()) {
      if (rec.workId === query.workId && rec.branchId === query.branchId && !rec.tombstone) {
        mergedCandidates.set(rec.cutId, {
          record: rec,
          origin: "lancedb-indexed",
        });
      }
    }

    let overlayLagEventsApplied = 0;
    let overlayTombstonesEvicted = 0;
    let overlayUpsertsApplied = 0;

    if (this.committedOutboxSeq > this.lancedbIndexedSeq) {
      for (const ev of this.outboxLedger) {
        if (
          ev.outboxSeq <= this.lancedbIndexedSeq ||
          ev.workId !== query.workId ||
          ev.branchId !== query.branchId
        ) {
          continue;
        }
        overlayLagEventsApplied += 1;
        if (ev.operationKind === "tombstone_cut") {
          mergedCandidates.delete(ev.record.cutId);
          overlayTombstonesEvicted += 1;
        } else {
          mergedCandidates.set(ev.record.cutId, {
            record: ev.record,
            origin: "postgres-outbox-overlay",
          });
          overlayUpsertsApplied += 1;
        }
      }
    }

    const entries = Array.from(mergedCandidates.values());
    const queryTokens = tokenizeKoreanEojeolBigrams(query.queryText);

    const textScored = entries
      .map((item) => ({
        cutId: item.record.cutId,
        sim: cosineSimilarity(item.record.textEmbedding, query.textVector),
      }))
      .sort((a, b) => b.sim - a.sim || a.cutId.localeCompare(b.cutId));
    const textRank = new Map<string, number>();
    textScored.forEach((row, idx) => textRank.set(row.cutId, idx + 1));

    const visualRank = new Map<string, number>();
    if (query.visualVector) {
      const vVec = query.visualVector;
      const visScored = entries
        .map((item) => ({
          cutId: item.record.cutId,
          sim: cosineSimilarity(item.record.visualEmbedding, vVec),
        }))
        .sort((a, b) => b.sim - a.sim || a.cutId.localeCompare(b.cutId));
      visScored.forEach((row, idx) => visualRank.set(row.cutId, idx + 1));
    }

    const lexicalRank = new Map<string, number>();
    if (queryTokens.length > 0) {
      const lexScored = entries
        .map((item) => {
          const docTokens = new Set(
            tokenizeKoreanEojeolBigrams(
              `${item.record.dialogueKo} ${item.record.emotionTags.join(" ")}`,
            ),
          );
          let overlap = 0;
          for (const tok of queryTokens) {
            if (docTokens.has(tok)) overlap += 1;
          }
          return { cutId: item.record.cutId, overlap };
        })
        .filter((row) => row.overlap > 0)
        .sort((a, b) => b.overlap - a.overlap || a.cutId.localeCompare(b.cutId));
      lexScored.forEach((row, idx) => lexicalRank.set(row.cutId, idx + 1));
    }

    const seedSet = new Set(query.seedEntityIds ?? []);
    const oneHopWeightByEntity = new Map<string, number>();
    for (const seed of seedSet) {
      oneHopWeightByEntity.set(seed, 1.5);
    }
    for (const edge of this.loreEdges) {
      if (seedSet.has(edge.sourceEntityId)) {
        const prev = oneHopWeightByEntity.get(edge.targetEntityId) ?? 0;
        oneHopWeightByEntity.set(edge.targetEntityId, Math.max(prev, edge.weight));
      }
      if (seedSet.has(edge.targetEntityId)) {
        const prev = oneHopWeightByEntity.get(edge.sourceEntityId) ?? 0;
        oneHopWeightByEntity.set(edge.sourceEntityId, Math.max(prev, edge.weight));
      }
    }

    const hits: StudioHybridScoredCutHit[] = entries
      .map(({ record, origin }) => {
        const tRank = textRank.get(record.cutId);
        const vRank = visualRank.get(record.cutId);
        const lRank = lexicalRank.get(record.cutId);

        const textRrfScore = tRank ? 1 / (rrfK + tRank) : 0;
        const visualRrfScore = vRank ? 1 / (rrfK + vRank) : 0;
        const lexicalRrfScore = lRank ? 1 / (rrfK + lRank) : 0;

        let rawGraph = 0;
        for (const entityId of record.entityIds) {
          rawGraph += oneHopWeightByEntity.get(entityId) ?? 0;
        }
        const graphBoostScore =
          rawGraph > 0 ? graphBoostWeight * Math.min(1, rawGraph / 3) : 0;

        const fusedScore = Number(
          (textRrfScore + visualRrfScore + lexicalRrfScore + graphBoostScore).toFixed(8),
        );

        return {
          cutId: record.cutId,
          episodeNumber: record.episodeNumber,
          cutOrder: record.cutOrder,
          commitSeq: record.commitSeq,
          dialogueKo: record.dialogueKo,
          raster4kTileUri: record.raster4kTileUri,
          fusedScore,
          textRrfScore,
          visualRrfScore,
          lexicalRrfScore,
          graphBoostScore,
          sourceOrigin: origin,
        };
      })
      .sort((a, b) => b.fusedScore - a.fusedScore || a.cutOrder - b.cutOrder)
      .slice(0, limit);

    return {
      hits,
      committedOutboxSeq: this.committedOutboxSeq,
      lancedbIndexedSeq: this.lancedbIndexedSeq,
      overlayLagEventsApplied,
      overlayTombstonesEvicted,
      overlayUpsertsApplied,
    };
  }

  diffTimeTravelSnapshots(
    workId: string,
    branchId: string,
    fromCommitSeq: number,
    toCommitSeq: number,
  ): readonly StudioTimeTravelDiffEntry[] {
    const resolveAt = (ceilingSeq: number): Map<string, StudioMultimodalCutRecord> => {
      const map = new Map<string, StudioMultimodalCutRecord>();
      for (const rec of this.commitHistory) {
        if (rec.workId !== workId || rec.branchId !== branchId || rec.commitSeq > ceilingSeq) {
          continue;
        }
        const slotKey = `ep${rec.episodeNumber}:cut${rec.cutOrder}`;
        map.set(slotKey, rec);
      }
      return map;
    };

    const before = resolveAt(fromCommitSeq);
    const after = resolveAt(toCommitSeq);
    const allSlots = new Set([...before.keys(), ...after.keys()]);
    const diffs: StudioTimeTravelDiffEntry[] = [];

    for (const slotKey of Array.from(allSlots).sort()) {
      const prev = before.get(slotKey);
      const next = after.get(slotKey);
      if ((!prev || prev.tombstone) && next && !next.tombstone) {
        diffs.push({
          cutSlotKey: slotKey,
          cutId: next.cutId,
          changeKind: "added",
          fromCommitSeq: prev?.commitSeq ?? null,
          toCommitSeq: next.commitSeq,
        });
      } else if (prev && !prev.tombstone && next && next.tombstone) {
        diffs.push({
          cutSlotKey: slotKey,
          cutId: next.cutId,
          changeKind: "deleted",
          fromCommitSeq: prev.commitSeq,
          toCommitSeq: next.commitSeq,
        });
      } else if (
        prev &&
        !prev.tombstone &&
        next &&
        !next.tombstone &&
        prev.commitSeq !== next.commitSeq
      ) {
        diffs.push({
          cutSlotKey: slotKey,
          cutId: next.cutId,
          changeKind: "modified",
          fromCommitSeq: prev.commitSeq,
          toCommitSeq: next.commitSeq,
        });
      }
    }
    return diffs;
  }

  projectZeroCopyArrowTextEmbeddingSlab(
    workId: string,
    branchId: string,
  ): { readonly rowCount: number; readonly byteLength: number; readonly alignedBuffer: ArrayBuffer } {
    const queryRes = this.queryZeroStaleMultimodalRrf({
      workId,
      branchId,
      queryText: "",
      textVector: new Float32Array(1024),
      limit: 10_000,
    });
    const rowCount = queryRes.hits.length;
    const rawFloats = rowCount * 1024;
    const rawBytes = rawFloats * 4;
    const alignedBytes = Math.ceil(rawBytes / 64) * 64;
    const alignedBuffer = new ArrayBuffer(alignedBytes);
    const out = new Float32Array(alignedBuffer, 0, rawFloats);

    let rowIdx = 0;
    for (const hit of queryRes.hits) {
      const key = `${workId}::${branchId}::${hit.cutId}`;
      const rec =
        this.postgresAuthorityCuts.get(key) ?? this.lancedbLakehouseCuts.get(key);
      if (rec) {
        out.set(rec.textEmbedding.subarray(0, 1024), rowIdx * 1024);
      }
      rowIdx += 1;
    }

    return {
      rowCount,
      byteLength: alignedBytes,
      alignedBuffer,
    };
  }
}
