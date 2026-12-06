import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildChunkMerkleTree,
  createSelfHealingAssetPackage,
  detectCorruptedChunks,
  encodeChunkBitmap,
  generateMerkleProof,
  hasChunkInBitmap,
  joinChunksToBytes,
  reconstructCorruptedChunk,
  runSelfHealingMerkleRepair,
  schedulePeerChunkRepairs,
  verifyMerkleProof,
  type P2pRepairPeerCandidate,
} from "./index";

function createDeterministicBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = ((i * 73 + 19) ^ (i >> 2)) & 0xff;
  }
  return bytes;
}

describe("4) P2P 자가 치유 머클 복구 프로토콜 (`p2p-self-healing-merkle-repair`)", () => {
  it("머클 트리 포함 증명을 생성·검증하고 1비트 변조를 즉시 적발한다", () => {
    const original = createDeterministicBytes(310); // 마지막 청크가 불균등 길이인 경계 케이스
    const pkg = createSelfHealingAssetPackage({
      assetId: "ep-042-canvas-layer",
      data: original,
      chunkSizeBytes: 32,
      stripeDataChunks: 4,
    });

    expect(pkg.manifest.chunkCount).toBe(10);
    expect(pkg.manifest.chunkLengths[9]).toBe(22);

    for (let i = 0; i < pkg.chunks.length; i += 1) {
      const proof = generateMerkleProof(pkg.tree.levels, i);
      expect(verifyMerkleProof(i, pkg.chunks[i], proof, pkg.manifest.merkleRootHex)).toBe(true);
    }

    const tampered = pkg.chunks[4].slice();
    tampered[7] = (tampered[7] ?? 0) ^ 0x01;
    const proof4 = generateMerkleProof(pkg.tree.levels, 4);
    expect(verifyMerkleProof(4, tampered, proof4, pkg.manifest.merkleRootHex)).toBe(false);

    const rebuilt = buildChunkMerkleTree(pkg.chunks, 32);
    expect(rebuilt.rootHex).toBe(pkg.manifest.merkleRootHex);
  });

  it("XOR 패리티 스트라이프로 단일 손상·누락 청크(마지막 짧은 청크 포함)를 외부 서버 없이 비트 단위 완벽 복구한다", () => {
    const original = createDeterministicBytes(310);
    const pkg = createSelfHealingAssetPackage({
      assetId: "ep-042-offline-sync",
      data: original,
      chunkSizeBytes: 32,
      stripeDataChunks: 4,
    });

    // 스트라이프 0의 1번 청크는 비트 변조, 스트라이프 1의 5번 청크는 누락, 스트라이프 2의 9번(마지막 짧은 청크)은 변조
    const localChunks: (Uint8Array | null)[] = pkg.chunks.map((c) => c.slice());
    if (localChunks[1] !== null) localChunks[1][12] ^= 0xaa;
    localChunks[5] = null;
    if (localChunks[9] !== null) localChunks[9][0] ^= 0xff;

    const detected = detectCorruptedChunks(localChunks, pkg.manifest);
    expect(detected.map((d) => d.chunkIndex)).toEqual([1, 5, 9]);

    const directXor = reconstructCorruptedChunk(
      9,
      localChunks,
      pkg.manifest.parityStripes[2],
      pkg.manifest.leafHashes,
    );
    expect(directXor.ok).toBe(true);
    expect(directXor.recoveredBytes).toEqual(pkg.chunks[9]);

    const report = runSelfHealingMerkleRepair({
      manifest: pkg.manifest,
      localChunks,
    });

    expect(report.status).toBe("repaired-locally");
    expect(report.repairedLocallyIndices).toEqual([1, 5, 9]);
    expect(report.repairedFromPeers).toHaveLength(0);
    expect(report.merkleRootVerified).toBe(true);
    expect(report.reverifiedMerkleRootHex).toBe(pkg.manifest.merkleRootHex);

    const restoredBytes = joinChunksToBytes(
      report.healedChunks.filter((c): c is Uint8Array => c !== null),
    );
    expect(restoredBytes).toEqual(original);
  });

  it("동일 스트라이프 다중 손상 시 평판·지연·비트맵 기반 피어 복구와 비잔틴 피어 자동 차단을 수행한다", () => {
    const original = createDeterministicBytes(256);
    const pkg = createSelfHealingAssetPackage({
      assetId: "ep-042-grid-asset",
      data: original,
      chunkSizeBytes: 32,
      stripeDataChunks: 4,
    });

    // 스트라이프 0에서 0번·1번 두 청크가 동시 손상되어 로컬 XOR 불가, 스트라이프 1은 6번 단일 손상
    const localChunks: (Uint8Array | null)[] = pkg.chunks.map((c) => c.slice());
    if (localChunks[0] !== null) localChunks[0][0] ^= 0x55;
    localChunks[1] = null;
    if (localChunks[6] !== null) localChunks[6][3] ^= 0x0f;

    const bitmapAll = encodeChunkBitmap(pkg.manifest.chunkCount, [0, 1, 2, 3, 4, 5, 6, 7]);
    const bitmapPartial = encodeChunkBitmap(pkg.manifest.chunkCount, [0, 2, 4, 6]);
    expect(hasChunkInBitmap(bitmapPartial, 0)).toBe(true);
    expect(hasChunkInBitmap(bitmapPartial, 1)).toBe(false);

    const peers: P2pRepairPeerCandidate[] = [
      { peerId: "peer-byzantine", reputationScore: 0.96, latencyMs: 12, availableChunkBitmap: bitmapAll },
      { peerId: "peer-honest-fast", reputationScore: 0.91, latencyMs: 28, availableChunkBitmap: bitmapAll },
      { peerId: "peer-low-rep", reputationScore: 0.05, latencyMs: 5, availableChunkBitmap: bitmapAll },
      { peerId: "peer-honest-slow", reputationScore: 0.85, latencyMs: 120, availableChunkBitmap: bitmapPartial },
    ];

    const plan = schedulePeerChunkRepairs([0, 1], 4, peers);
    // 평판 미달 peer-low-rep는 자동 배제되어야 함
    expect(plan[0]?.rankedPeers.some((p) => p.peerId === "peer-low-rep")).toBe(false);

    const report = runSelfHealingMerkleRepair({
      manifest: pkg.manifest,
      localChunks,
      peers,
      fetchChunkFromPeer: (peerId, chunkIndex) => {
        if (peerId === "peer-byzantine") {
          const poisoned = pkg.chunks[chunkIndex].slice();
          poisoned[0] ^= 0x99;
          return poisoned;
        }
        return pkg.chunks[chunkIndex];
      },
    });

    expect(report.status).toBe("repaired-with-peers");
    expect(report.bannedPeerIds).toEqual(["peer-byzantine"]);
    expect(report.rejectedPeerAttempts.some((a) => a.peerId === "peer-byzantine")).toBe(true);
    // 0번 청크를 정상 피어로 복구하면 즉시 같은 스트라이프의 1번 청크는 로컬 XOR 패리티로 연쇄 복구됨
    expect(report.repairedFromPeers.map((r) => r.chunkIndex)).toEqual([0]);
    expect([...report.repairedLocallyIndices].sort((a, b) => a - b)).toEqual([1, 6]);
    expect(report.repairedFromPeers.every((r) => r.verifiedByMerkleProof)).toBe(true);
    expect(report.merkleRootVerified).toBe(true);
    expect(report.reverifiedMerkleRootHex).toBe(pkg.manifest.merkleRootHex);

    const restored = joinChunksToBytes(
      report.healedChunks.filter((c): c is Uint8Array => c !== null),
    );
    expect(restored).toEqual(original);
  });

  it("패리티 자체가 손상되고 가용 피어도 없으면 unrecoverable로 안전하게 실패 보고한다", () => {
    const original = createDeterministicBytes(128);
    const pkg = createSelfHealingAssetPackage({
      assetId: "ep-042-corrupt-parity",
      data: original,
      chunkSizeBytes: 32,
      stripeDataChunks: 4,
    });
    const brokenParity = pkg.manifest.parityStripes[0].parityBytes.slice();
    brokenParity[0] ^= 0x80;
    const corruptedManifest = {
      ...pkg.manifest,
      parityStripes: [
        { ...pkg.manifest.parityStripes[0], parityBytes: brokenParity },
      ],
    };
    const localChunks: (Uint8Array | null)[] = pkg.chunks.map((c) => c.slice());
    localChunks[0] = null;

    const report = runSelfHealingMerkleRepair({
      manifest: corruptedManifest,
      localChunks,
      peers: [],
    });

    expect(report.status).toBe("unrecoverable");
    expect(report.merkleRootVerified).toBe(false);
    expect(report.unresolvedChunkIndices).toEqual([0]);
  });
});

describe("6) 실연결 AST 감사 CLI (`scripts/audit-wasm64-live-wiring.mjs`) 검증", () => {
  const repoRoot = process.cwd();
  const cliPath = path.join(repoRoot, "scripts/audit-wasm64-live-wiring.mjs");

  it("합성 픽스처 저장소에서 Tier A/B/C 분류 및 --min-tier-a 회귀 게이트를 정확히 판정한다", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "toonstudio-wave-audit-"));
    try {
      const write = (rel: string, content: string): void => {
        const abs = path.join(tmpRoot, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, content, "utf8");
      };

      write(
        "apps/web/src/app/main.tsx",
        [
          `import { runEditor } from "../domains/creator/editor-host";`,
          `export const boot = () => [runEditor(), import("../domains/creator/studio-supergap-runtime-hub")];`,
        ].join("\n"),
      );
      write(
        "apps/web/src/domains/creator/editor-host.ts",
        [
          `import type { TypeOnlyUnused } from "./wasm64-wave3-type-only";`,
          `export async function runEditor(): Promise<TypeOnlyUnused | unknown> {`,
          `  return import("./wasm64-wave1-direct");`,
          `}`,
        ].join("\n"),
      );
      write(
        "apps/web/src/domains/creator/studio-supergap-runtime-hub/index.ts",
        `export const loadHub = () => import("../wasm64-wave2-hub-only");\n`,
      );
      write("apps/web/src/domains/creator/wasm64-wave1-direct/index.ts", "export const w1 = 1;\n");
      write("apps/web/src/domains/creator/wasm64-wave2-hub-only/index.ts", "export const w2 = 2;\n");
      write("apps/web/src/domains/creator/wasm64-wave3-type-only/index.ts", "export type TypeOnlyUnused = string;\n");

      const stdout = execFileSync(
        process.execPath,
        [cliPath, "--root", tmpRoot, "--json", "--min-tier-a", "1"],
        { encoding: "utf8" },
      );
      const parsed = JSON.parse(stdout) as {
        summary: { totalWaves: number; tierA: number; tierB: number; tierC: number };
        tiers: { tierA: string[]; tierB: string[]; tierC: string[] };
        gate: { minTierA: number; passed: boolean };
      };

      expect(parsed.summary).toEqual({ totalWaves: 3, tierA: 1, tierB: 1, tierC: 1 });
      expect(parsed.tiers.tierA).toEqual(["wasm64-wave1-direct"]);
      expect(parsed.tiers.tierB).toEqual(["wasm64-wave2-hub-only"]);
      expect(parsed.tiers.tierC).toEqual(["wasm64-wave3-type-only"]);
      expect(parsed.gate).toEqual({ minTierA: 1, passed: true });

      // --min-tier-a 2 지정 시 종료 코드 1로 회귀 차단
      let failedStatus = 0;
      try {
        execFileSync(
          process.execPath,
          [cliPath, "--root", tmpRoot, "--json", "--min-tier-a", "2"],
          { encoding: "utf8", stdio: "pipe" },
        );
      } catch (err) {
        const execErr = err as { status?: number };
        failedStatus = execErr.status ?? 0;
      }
      expect(failedStatus).toBe(1);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("실제 저장소에서 `--json` 출력 스키마와 총 Wave 합계 일관성을 검증한다", () => {
    const stdout = execFileSync(process.execPath, [cliPath, "--json"], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    const parsed = JSON.parse(stdout) as {
      schema: string;
      entry: string;
      summary: { totalWaves: number; tierA: number; tierB: number; tierC: number };
      graphStats: { fullReachableModules: number; nonHubReachableModules: number };
    };

    expect(parsed.schema).toBe("toonstudio.wave-live-wiring-audit.v1");
    expect(parsed.entry).toBe("apps/web/src/app/main.tsx");
    expect(parsed.summary.totalWaves).toBeGreaterThan(100);
    expect(parsed.summary.tierA + parsed.summary.tierB + parsed.summary.tierC).toBe(
      parsed.summary.totalWaves,
    );
    expect(parsed.graphStats.fullReachableModules).toBeGreaterThan(
      parsed.graphStats.nonHubReachableModules,
    );
  });
});
