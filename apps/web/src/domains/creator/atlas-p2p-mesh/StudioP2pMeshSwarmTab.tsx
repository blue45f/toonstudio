/**
 * ToonStudio P2P 엔진 v2 Tab 3 UI: Merkle-DAG · 멀티스트라이프 GF(2^8) Reed-Solomon 스웜 CDN 및 배압 스케줄러.
 */

import { Network, RefreshCw } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import {
  DEFAULT_OPFS_SWARM_CHUNK_BYTES,
  encodeSwarmAssetWithMerkleRs,
  reconstructSwarmAssetFromShards,
  scheduleSwarmChunkTransfers,
  type SwarmEncodedBundle,
  type SwarmPeerChannelMetrics,
  type SwarmReconstructionResult,
} from "./p2p-merkle-rs-swarm-cdn";

export interface StudioP2pV2SwarmTabProps {
  readonly reducedMotion: boolean;
}

const BUTTON_BASE_CLASS =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2 forced-colors:focus-visible:outline-[Highlight]";

const SAMPLE_PEERS: readonly SwarmPeerChannelMetrics[] = Object.freeze([
  {
    peerId: "peer-author-seoul",
    channelState: "open",
    rttMs: 18,
    bufferedAmountBytes: 32_768,
    bufferedAmountLowThresholdBytes: 131_072,
    highWaterMarkBytes: 262_144,
    activeInFlightCount: 1,
    maxConcurrentChunks: 4,
    availableShardIndices: [0, 1, 2, 3, 4, 5],
  },
  {
    peerId: "peer-assistant-busan",
    channelState: "open",
    rttMs: 28,
    bufferedAmountBytes: 65_536,
    bufferedAmountLowThresholdBytes: 131_072,
    highWaterMarkBytes: 262_144,
    activeInFlightCount: 1,
    maxConcurrentChunks: 3,
    availableShardIndices: [0, 2, 4, 5],
  },
  {
    peerId: "peer-mobile-congested",
    channelState: "open",
    rttMs: 92,
    bufferedAmountBytes: 262_144,
    bufferedAmountLowThresholdBytes: 131_072,
    highWaterMarkBytes: 262_144,
    activeInFlightCount: 3,
    maxConcurrentChunks: 3,
    availableShardIndices: [0, 1, 2, 3],
  },
]);

function buildDemoEpisodePayload(): Uint8Array {
  const bytes = new Uint8Array(1024);
  for (let i = 0; i < bytes.byteLength; i += 1) {
    bytes[i] = (i * 37 + 19) & 0xff;
  }
  return bytes;
}

export function StudioP2pV2SwarmTab({ reducedMotion }: StudioP2pV2SwarmTabProps) {
  const busyRef = useRef(false);
  const [parityCount, setParityCount] = useState<number>(2);
  const [dropShard0, setDropShard0] = useState<boolean>(true);
  const [tamperShard2, setTamperShard2] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [bundle, setBundle] = useState<SwarmEncodedBundle | null>(null);
  const [recovery, setRecovery] = useState<SwarmReconstructionResult | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>(
    "64 KiB OPFS 청크 규격의 멀티스트라이프 축소 데모(256B × 4데이터 + 패리티)로 손실·변조 복구를 즉시 검증할 수 있습니다.",
  );

  const transferPlan = useMemo(
    () =>
      scheduleSwarmChunkTransfers({
        missingShardIndices: [0, 1, 2, 3, 4, 5],
        chunkBytes: DEFAULT_OPFS_SWARM_CHUNK_BYTES,
        peers: SAMPLE_PEERS,
      }),
    [],
  );

  const runSwarmSimulation = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const payload = buildDemoEpisodePayload();
      const encoded = await encodeSwarmAssetWithMerkleRs({
        assetId: "ep01-cut-pack-v2",
        assetBytes: payload,
        chunkBytes: 256,
        parityShards: parityCount,
      });

      const simulatedIncoming = encoded.shards
        .filter((shard) => !(dropShard0 && shard.shardIndex === 0))
        .map((shard) => {
          if (tamperShard2 && shard.shardIndex === 2) {
            const corrupted = new Uint8Array(shard.payload);
            corrupted[0] = (corrupted[0] ?? 0) ^ 0x01;
            return { ...shard, payload: corrupted };
          }
          return shard;
        });

      const result = await reconstructSwarmAssetFromShards(encoded.manifest, simulatedIncoming);
      setBundle(encoded);
      setRecovery(result);
      setStatusMessage(
        result.ok
          ? `복구 검증 성공 — 변조 샤드 ${result.quarantinedShardIndices.length}개 격리 후 GF(2^8) 패리티로 원본 ${result.assetBytes?.byteLength ?? 0}B를 100% 일치 복원했습니다.`
          : (result.failureReasonKo ?? "복구에 필요한 유효 샤드가 부족합니다."),
      );
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? `스웜 검증 오류: ${error.message}` : "스웜 검증 중 오류가 발생했습니다.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4" data-reduced-motion={reducedMotion ? "true" : "false"}>
      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-bold text-fg [word-break:keep-all]">
              <Network className="size-4 text-accent" aria-hidden="true" />
              Merkle-DAG · 멀티스트라이프 GF(2^8) Reed-Solomon 스웜 CDN 검증
            </h3>
            <p className="text-xs text-fg-2 [word-break:keep-all]">
              16 MiB 초과 대용량 원고도 스트라이프(32샤드) 단위로 분할해 변조 샤드를 즉시 격리하고 남은 패리티로 복구합니다.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void runSwarmSimulation();
            }}
            className={`${BUTTON_BASE_CLASS} border-accent bg-accent text-on-accent enabled:active:scale-[0.98] disabled:opacity-50`}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            {busy ? "검증 실행 중..." : "유실·변조 복구 검증 실행"}
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg">
            <span className="[word-break:keep-all]">패리티 샤드 수</span>
            <select
              aria-label="패리티 샤드 수"
              value={parityCount}
              onChange={(event) => {
                setParityCount(Number(event.target.value));
              }}
              className="min-h-8 rounded-lg border border-line bg-card px-2 text-xs font-semibold tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-accent"
            >
              <option value={1}>1개</option>
              <option value={2}>2개 (권장)</option>
              <option value={3}>3개</option>
            </select>
          </label>

          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg [word-break:keep-all]">
            <input
              type="checkbox"
              checked={dropShard0}
              onChange={(event) => {
                setDropShard0(event.target.checked);
              }}
              className="size-4 accent-current"
            />
            샤드 #0 유실 시뮬레이션
          </label>

          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg [word-break:keep-all]">
            <input
              type="checkbox"
              checked={tamperShard2}
              onChange={(event) => {
                setTamperShard2(event.target.checked);
              }}
              className="size-4 accent-current"
            />
            샤드 #2 1비트 변조 주입
          </label>
        </div>

        <div
          role="status"
          aria-live="polite"
          className="mt-3 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-xs text-fg [word-break:keep-all]"
        >
          {statusMessage}
        </div>

        {bundle && recovery ? (
          <dl className="mt-3 grid gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-line bg-panel p-3">
              <dt className="text-xs text-fg-3">Merkle 루트</dt>
              <dd className="mt-1 font-mono text-xs font-semibold text-fg">
                {bundle.manifest.merkleRootHex.slice(0, 14)}…
              </dd>
            </div>
            <div className="rounded-xl border border-line bg-panel p-3">
              <dt className="text-xs text-fg-3">유효 검증 샤드</dt>
              <dd className="mt-1 text-sm font-bold tabular-nums text-good">
                {recovery.verifiedShardIndices.length} / {bundle.manifest.totalShardCount}
              </dd>
            </div>
            <div className="rounded-xl border border-line bg-panel p-3">
              <dt className="text-xs text-fg-3">격리된 변조 샤드</dt>
              <dd className="mt-1 text-sm font-bold tabular-nums text-warn">
                {recovery.quarantinedShardIndices.length}건
              </dd>
            </div>
            <div className="rounded-xl border border-line bg-panel p-3">
              <dt className="text-xs text-fg-3">복구 판정</dt>
              <dd className="mt-1 text-xs font-bold text-fg">
                {recovery.ok ? "무손실 일치 (SHA-256 통과)" : "Fail-Closed 거부"}
              </dd>
            </div>
          </dl>
        ) : null}
      </section>

      <section className="rounded-2xl border border-line bg-card p-4">
        <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
          WebRTC DataChannel bufferedAmount 배압 · 희소 우선(Rarest-First) 스케줄
        </h3>
        <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
          버퍼 상한(highWaterMark)에 도달한 혼잡 피어는 자동 일시 중지하고, 여유가 있는 저지연 피어에 희소 청크부터 분배합니다.
        </p>

        <div className="mt-3 grid gap-2.5 md:grid-cols-3">
          {SAMPLE_PEERS.map((peer) => {
            const paused = transferPlan.backpressurePausedPeerIds.includes(peer.peerId);
            const assignedCount = transferPlan.assignments.filter(
              (item) => item.peerId === peer.peerId,
            ).length;
            const bufferPct = Math.round(
              (peer.bufferedAmountBytes / Math.max(1, peer.highWaterMarkBytes)) * 100,
            );
            return (
              <article
                key={peer.peerId}
                className="rounded-xl border border-line bg-panel p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-fg">{peer.peerId}</span>
                  <span
                    className={
                      paused
                        ? "rounded-full border border-warn bg-warning-soft px-2 py-0.5 font-semibold text-warn"
                        : "rounded-full border border-good bg-good-soft px-2 py-0.5 font-semibold text-good"
                    }
                  >
                    {paused ? "배압 중지" : `배정 ${assignedCount}청크`}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between text-fg-2 tabular-nums">
                  <span>RTT {peer.rttMs}ms</span>
                  <span>버퍼 {bufferPct}%</span>
                </div>
                <div
                  className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-raised"
                  aria-hidden="true"
                >
                  <div
                    className={paused ? "h-full bg-warn" : "h-full bg-accent"}
                    style={{ width: `${Math.min(100, bufferPct)}%` }}
                  />
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
