#!/usr/bin/env node
/**
 * Verification suite for Layer C: Greenfield PostgreSQL 18 (`pgvectorscale` StreamingDiskANN)
 * + Rust LanceDB / Apache Arrow Multimodal Lakehouse & `StudioHybridStorageRouter`.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  StudioHybridStorageRouter,
} from "../packages/studio-hybrid-db-router/src/studio-hybrid-storage-router.ts";

function makeBasisVector(dim, hotIndex, secondaryIndex = (hotIndex + 7) % dim) {
  const vec = new Float32Array(dim);
  vec[hotIndex % dim] = 0.92;
  vec[secondaryIndex % dim] = 0.39;
  return vec;
}

function main() {
  const root = process.cwd();
  const sqlPath = resolve(root, "deploy/hybrid-storage-architecture/postgres-authority-diskann.sql");
  const arrowPath = resolve(
    root,
    "deploy/hybrid-storage-architecture/lancedb-multimodal-catalog.schema.json",
  );

  const sqlText = readFileSync(sqlPath, "utf8");
  const requiredSqlTokens = [
    "CREATE EXTENSION IF NOT EXISTS vectorscale CASCADE",
    "studio_time_ordered_uuid()",
    "studio_korean_eojeol_bigram_tokens",
    "CREATE TABLE studio_memory_branches",
    "CREATE TABLE studio_role_write_policies",
    "USING diskann (semantic_embedding vector_cosine_ops)",
    "ENABLE ROW LEVEL SECURITY",
    "CREATE TABLE studio_rights_bom_entries",
    "chk_rights_bom_commercial_block",
    "CREATE TABLE studio_multimodal_outbox",
    "studio_query_hybrid_rrf",
  ];
  for (const token of requiredSqlTokens) {
    assert.ok(sqlText.includes(token), `Missing required PostgreSQL 18 DDL clause: ${token}`);
  }

  const arrowSchema = JSON.parse(readFileSync(arrowPath, "utf8"));
  assert.equal(arrowSchema.storageEngine, "lancedb-rust-arrow");
  assert.equal(arrowSchema.arrowAlignmentBytes, 64);
  assert.equal(arrowSchema.columns.length, 19);
  const colNames = new Set(arrowSchema.columns.map((c) => c.name));
  assert.ok(colNames.has("text_bge_m3_vec"));
  assert.ok(colNames.has("visual_siglip_vec"));
  assert.ok(colNames.has("lighting_sh27_vec"));
  assert.equal(arrowSchema.vectorIndices.length, 3);

  const router = new StudioHybridStorageRouter();
  const workId = "work-sword-horizon";
  const branchId = "branch-main";

  const workloads = [
    "acid-cut-mutation",
    "rights-bom-audit",
    "role-scope-policy-check",
    "short-text-lexical-rrf",
    "multimodal-cut-similarity",
    "time-travel-snapshot-diff",
    "arrow-zero-copy-batch-scan",
    "cow-branch-fork-merge",
  ];
  for (const w of workloads) {
    const decision = router.routeWorkload(w, false);
    if (
      w === "multimodal-cut-similarity" ||
      w === "time-travel-snapshot-diff" ||
      w === "arrow-zero-copy-batch-scan"
    ) {
      assert.equal(decision.targetEngine, "lancedb-lakehouse");
    } else {
      assert.equal(decision.targetEngine, "postgres-authority");
    }
  }

  router.registerRightsBomEntry(workId, {
    assetUri: "r2://brushes/ink-pen-cc0.ktx2",
    assetKind: "brush_stamp",
    spdxLicenseCode: "CC0-1.0",
    licenseFamily: "commercial_cleared",
    targetDistributionMode: "commercial_release",
    commercialClearanceVerified: true,
  });

  const blockedCandidates = [
    {
      assetUri: "r2://bg3d/palace-cc-by-nc.glb",
      assetKind: "bg3d_glb_mesh",
      spdxLicenseCode: "CC-BY-NC-4.0",
      licenseFamily: "non_commercial_nc",
      targetDistributionMode: "commercial_release",
      commercialClearanceVerified: false,
    },
    {
      assetUri: "r2://shaders/toon-outline-gpl.wgsl",
      assetKind: "shader_material",
      spdxLicenseCode: "GPL-3.0-only",
      licenseFamily: "copyleft_gpl",
      targetDistributionMode: "commercial_release",
      commercialClearanceVerified: false,
    },
    {
      assetUri: "r2://shaders/rig-solver-agpl.wasm",
      assetKind: "shader_material",
      spdxLicenseCode: "AGPL-3.0-or-later",
      licenseFamily: "copyleft_gpl",
      targetDistributionMode: "commercial_release",
      commercialClearanceVerified: false,
    },
    {
      assetUri: "r2://voices/unverified-sample.wav",
      assetKind: "audio_tts_voice",
      spdxLicenseCode: "LicenseRef-Custom",
      licenseFamily: "proprietary_unverified",
      targetDistributionMode: "commercial_release",
      commercialClearanceVerified: false,
    },
  ];

  for (const bad of blockedCandidates) {
    assert.throws(
      () => router.registerRightsBomEntry(workId, bad),
      /RIGHTS_BOM_COMMERCIAL_CONFLICT/,
    );
  }

  const draftWorkId = "work-draft-experiment";
  router.registerRightsBomEntry(draftWorkId, {
    assetUri: "r2://vrm/student-nc.vrm",
    assetKind: "vrm_character",
    spdxLicenseCode: "CC-BY-NC-4.0",
    licenseFamily: "non_commercial_nc",
    targetDistributionMode: "creator_draft",
    commercialClearanceVerified: false,
  });
  assert.throws(
    () => router.setWorkDistributionMode(draftWorkId, "commercial_release"),
    /WORK_COMMERCIAL_PROMOTION_BLOCKED:NC_COMMERCIAL_CONFLICT/,
  );

  router.registerLoreEdge({
    sourceEntityId: "char-hero-jin",
    targetEntityId: "artifact-crimson-blade",
    relationType: "wields_awakened_blade",
    weight: 2.4,
  });

  for (let idx = 1; idx <= 3; idx += 1) {
    router.commitAuthorityCutMutation({
      cutId: `cut-ep1-0${idx}`,
      workId,
      branchId,
      episodeNumber: 1,
      cutOrder: idx,
      commitSeq: idx,
      tombstone: false,
      dialogueKo: `초반 정적 복도 탐색 컷 ${idx}`,
      emotionTags: ["긴장"],
      raster4kTileUri: `r2://tiles/ep1-0${idx}.ktx2`,
      textEmbedding: makeBasisVector(1024, idx * 10),
      visualEmbedding: makeBasisVector(1152, idx * 10),
      lightingSh27: makeBasisVector(27, idx),
      entityIds: ["location-corridor"],
    });
  }
  assert.equal(router.syncOutboxToLakehouse(), 3);

  router.commitAuthorityCutMutation({
    cutId: "cut-ep1-02",
    workId,
    branchId,
    episodeNumber: 1,
    cutOrder: 2,
    commitSeq: 4,
    tombstone: true,
    dialogueKo: "",
    emotionTags: [],
    raster4kTileUri: "r2://tiles/ep1-02.ktx2",
    textEmbedding: makeBasisVector(1024, 20),
    visualEmbedding: makeBasisVector(1152, 20),
    lightingSh27: makeBasisVector(27, 2),
    entityIds: [],
  });

  router.commitAuthorityCutMutation({
    cutId: "cut-ep1-03",
    workId,
    branchId,
    episodeNumber: 1,
    cutOrder: 3,
    commitSeq: 5,
    tombstone: false,
    dialogueKo: "붉은 검기가 폭주하기 직전의 정적",
    emotionTags: ["각성", "전율"],
    raster4kTileUri: "r2://tiles/ep1-03-rev2.ktx2",
    textEmbedding: makeBasisVector(1024, 88),
    visualEmbedding: makeBasisVector(1152, 88),
    lightingSh27: makeBasisVector(27, 5),
    entityIds: ["char-hero-jin"],
  });

  router.commitAuthorityCutMutation({
    cutId: "cut-ep1-04-climax",
    workId,
    branchId,
    episodeNumber: 1,
    cutOrder: 4,
    commitSeq: 6,
    tombstone: false,
    dialogueKo: "홍련의 검기 각성 클라이맥스 일격",
    emotionTags: ["각성", "폭발"],
    raster4kTileUri: "r2://tiles/ep1-04-climax.ktx2",
    textEmbedding: makeBasisVector(1024, 99),
    visualEmbedding: makeBasisVector(1152, 99),
    lightingSh27: makeBasisVector(27, 7),
    entityIds: ["artifact-crimson-blade"],
  });

  assert.equal(
    router.routeWorkload("multimodal-cut-similarity").targetEngine,
    "hybrid-zero-stale-merge",
  );

  const queryPayload = {
    workId,
    branchId,
    queryText: "홍련의 검기 각성 클라이맥스",
    textVector: makeBasisVector(1024, 99),
    visualVector: makeBasisVector(1152, 99),
    seedEntityIds: ["char-hero-jin"],
    limit: 10,
  };

  const duringLag = router.queryZeroStaleMultimodalRrf(queryPayload);
  assert.equal(duringLag.committedOutboxSeq, 6);
  assert.equal(duringLag.lancedbIndexedSeq, 3);
  assert.equal(duringLag.overlayLagEventsApplied, 3);
  assert.equal(duringLag.overlayTombstonesEvicted, 1);
  assert.equal(duringLag.overlayUpsertsApplied, 2);
  assert.equal(duringLag.hits[0].cutId, "cut-ep1-04-climax");
  assert.equal(duringLag.hits[0].sourceOrigin, "postgres-outbox-overlay");
  assert.ok(!duringLag.hits.some((h) => h.cutId === "cut-ep1-02"), "Tombstoned cut must not leak");

  assert.equal(router.syncOutboxToLakehouse(), 3);
  assert.equal(
    router.routeWorkload("multimodal-cut-similarity").targetEngine,
    "lancedb-lakehouse",
  );

  const postCdc = router.queryZeroStaleMultimodalRrf(queryPayload);
  assert.equal(postCdc.overlayLagEventsApplied, 0);
  assert.equal(postCdc.hits.length, duringLag.hits.length);

  let maxScoreDrift = 0;
  for (let i = 0; i < duringLag.hits.length; i += 1) {
    assert.equal(postCdc.hits[i].cutId, duringLag.hits[i].cutId);
    maxScoreDrift = Math.max(
      maxScoreDrift,
      Math.abs(postCdc.hits[i].fusedScore - duringLag.hits[i].fusedScore),
    );
  }
  assert.equal(maxScoreDrift, 0);

  const diffs = router.diffTimeTravelSnapshots(workId, branchId, 3, 6);
  assert.equal(diffs.length, 3);

  const arrowSlab = router.projectZeroCopyArrowTextEmbeddingSlab(workId, branchId);
  assert.equal(arrowSlab.rowCount, 3);
  assert.equal(arrowSlab.byteLength % 64, 0);

  console.log(
    JSON.stringify({
      suite: "verify-studio-hybrid-storage",
      status: "passed",
      arrowColumnCount: arrowSchema.columns.length,
      workloadRoutesVerified: workloads.length,
      rightsBomBlockedCasesVerified: blockedCandidates.length + 1,
      zeroStaleLagEventsSimulated: duringLag.overlayLagEventsApplied,
      zeroStaleTombstonesEvicted: duringLag.overlayTombstonesEvicted,
      topHitCutId: duringLag.hits[0].cutId,
      topHitFusedScore: duringLag.hits[0].fusedScore,
      postCdcMaxScoreDrift: maxScoreDrift,
      timeTravelDiffEntries: diffs.length,
      arrowZeroCopyProjectedBytes: arrowSlab.byteLength,
    }),
  );
}

main();
