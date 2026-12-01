/**
 * ToonStudio P2P 엔진 v2 UI 섹션 (Tab 3: Merkle-RS 스웜·배압 / Tab 4: MLS E2EE·TURN·암호화 메일박스).
 *
 * - Calm Atelier 시맨틱 토큰(@theme)과 명시적 속성 전환만 사용한다.
 * - 모든 버튼·입력은 최소 44px(min-h-11), 포커스·강제색상 모드, keep-all, tabular-nums를 따른다.
 */

import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  MailCheck,
  Network,
  RefreshCw,
  Send,
  ShieldCheck,
  UserMinus,
} from "lucide-react";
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
import {
  DEFAULT_TURN_FALLBACK_URLS,
  EncryptedEdgeMailboxRelay,
  MAX_TURN_CREDENTIAL_TTL_SECONDS,
  P2P_V2_PROTOCOL_NOTICE,
  createMlsSframeGroupSession,
  decodeUtf8Bytes,
  encodeUtf8Bytes,
  generateEphemeralTurnSharedSecret,
  generateMailboxSymmetricKeyBytes,
  issueShortLivedTurnCredentials,
  openSframeMediaPacket,
  removeMemberAndAdvanceEpoch,
  sealSframeMediaPacket,
  verifyShortLivedTurnCredential,
  type MlsSframeGroupSession,
  type ShortLivedTurnCredentialGrant,
} from "./p2p-mls-sframe-and-relay-mailbox";

export interface StudioP2pV2SwarmTabProps {
  readonly reducedMotion: boolean;
}

export interface StudioP2pV2SecurityTabProps {
  readonly reducedMotion: boolean;
}

const BUTTON_BASE_CLASS =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent forced-colors:outline forced-colors:outline-2";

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
  const [parityCount, setParityCount] = useState<number>(2);
  const [dropShard0, setDropShard0] = useState<boolean>(true);
  const [tamperShard2, setTamperShard2] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [bundle, setBundle] = useState<SwarmEncodedBundle | null>(null);
  const [recovery, setRecovery] = useState<SwarmReconstructionResult | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>(
    "64 KiB OPFS 청크 규격의 축소 데모(256B × 4데이터 + 패리티)로 손실·변조 복구를 즉시 검증할 수 있습니다.",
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
    } finally {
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
              Merkle-DAG · GF(2^8) Reed-Solomon 스웜 CDN 검증
            </h3>
            <p className="text-xs text-fg-2 [word-break:keep-all]">
              실제 배포 기준 64 KiB OPFS 청크로 분할해 변조 샤드를 즉시 격리하고 남은 패리티 샤드로 원본을 복구합니다.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void runSwarmSimulation();
            }}
            className={`${BUTTON_BASE_CLASS} border-accent bg-accent text-on-accent enabled:active:scale-[0.98]`}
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

export function StudioP2pV2SecurityTab({ reducedMotion }: StudioP2pV2SecurityTabProps) {
  const relayRef = useRef<EncryptedEdgeMailboxRelay | null>(null);
  const mailboxKeyRef = useRef<Uint8Array | null>(null);
  const turnSecretRef = useRef<Uint8Array | null>(null);

  const [mlsSession, setMlsSession] = useState<MlsSframeGroupSession | null>(null);
  const [mlsReport, setMlsReport] = useState<string>(
    "그룹 초기화 후 외주 멤버를 제거하면 Epoch가 회전되고 이전 키의 복호화가 암호학적으로 차단됩니다.",
  );
  const [turnTtl, setTurnTtl] = useState<number>(300);
  const [turnGrant, setTurnGrant] = useState<ShortLivedTurnCredentialGrant | null>(null);
  const [turnVerifyText, setTurnVerifyText] = useState<string>("미발급");
  const [mailboxEnvelopeId, setMailboxEnvelopeId] = useState<string | null>(null);
  const [mailboxPendingCount, setMailboxPendingCount] = useState<number>(0);
  const [mailboxLog, setMailboxLog] = useState<string>(
    "오프라인 델타를 AES-GCM-256으로 봉인해 적재하면 릴레이는 암호문만 보관하고, 서명 ACK 직후 영구 삭제합니다.",
  );

  const ensureRelay = (): EncryptedEdgeMailboxRelay => {
    if (!relayRef.current) {
      relayRef.current = new EncryptedEdgeMailboxRelay();
    }
    return relayRef.current;
  };

  const handleInitMlsAndOffboard = async () => {
    const initial = await createMlsSframeGroupSession({
      roomId: "studio-ep04-room",
      initialMembers: [
        { memberId: "author-main", displayNameKo: "메인 작가", role: "owner" },
        { memberId: "assist-line", displayNameKo: "선화 어시스턴트", role: "assistant" },
        { memberId: "freelancer-color", displayNameKo: "외주 채색 담당", role: "freelancer" },
      ],
    });
    const rotated = await removeMemberAndAdvanceEpoch(initial, "freelancer-color");
    const authorRing = rotated.memberKeyrings["author-main"];
    const assistRing = rotated.memberKeyrings["assist-line"];
    const revokedRing = rotated.memberKeyrings["freelancer-color"];

    if (!authorRing || !assistRing || !revokedRing) return;

    const sealed = await sealSframeMediaPacket({
      keyring: authorRing,
      epoch: rotated.epoch,
      frameCounter: 1,
      plaintext: encodeUtf8Bytes("4화 엔딩 컷 미공개 콘티 델타"),
    });
    const assistOpen = await openSframeMediaPacket({ keyring: assistRing, packet: sealed });
    const revokedOpen = await openSframeMediaPacket({
      keyring: revokedRing,
      packet: sealed,
      forceAttemptWithEpoch: 1,
    });

    setMlsSession(rotated);
    setMlsReport(
      `Epoch ${rotated.epoch} 회전 완료 — 잔류 어시스턴트 복호화: ${
        assistOpen.ok ? "성공" : "실패"
      } / 제외된 외주(구 Epoch 1 키 강제 시도): ${revokedOpen.ok ? "오류" : "차단됨 (PCS 검증 완료)"}`,
    );
  };

  const handleIssueTurn = async () => {
    if (!turnSecretRef.current) {
      turnSecretRef.current = generateEphemeralTurnSharedSecret();
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const grant = await issueShortLivedTurnCredentials({
      userId: "author-main",
      ttlSeconds: turnTtl,
      nowEpochSeconds: nowSec,
      sharedSecretBytes: turnSecretRef.current,
      fallbackUrls: DEFAULT_TURN_FALLBACK_URLS,
    });
    const check = await verifyShortLivedTurnCredential({
      grant,
      sharedSecretBytes: turnSecretRef.current,
      nowEpochSeconds: nowSec + 5,
    });
    setTurnGrant(grant);
    setTurnVerifyText(
      check.valid
        ? `상수시간 HMAC-SHA256 검증 통과 (만료 ${grant.ttlSeconds}초 · TCP/443 TLS 폴백)`
        : (check.reasonKo ?? "검증 실패"),
    );
  };

  const handleEnqueueMailbox = async () => {
    const relay = ensureRelay();
    if (!mailboxKeyRef.current) {
      mailboxKeyRef.current = generateMailboxSymmetricKeyBytes();
    }
    const envelope = await relay.enqueueEncryptedDeltaEnvelope({
      roomId: "studio-ep04-room",
      senderId: "author-main",
      recipientId: "assist-line",
      plaintextDelta: encodeUtf8Bytes("컷#12 배경 명암 보정 델타(기밀)"),
      sharedKeyBytes: mailboxKeyRef.current,
      ttlSeconds: 1800,
    });
    setMailboxEnvelopeId(envelope.envelopeId);
    setMailboxPendingCount(relay.inspectRelayStorageSnapshot().length);
    setMailboxLog(
      `봉투 ${envelope.envelopeId} 적재 완료 — 릴레이는 AES-GCM 암호문(${envelope.ciphertextBase64.slice(0, 14)}…)만 보관하며 평문은 0바이트입니다.`,
    );
  };

  const handleReceiveAndPurgeMailbox = async () => {
    const relay = ensureRelay();
    if (!mailboxEnvelopeId || !mailboxKeyRef.current) return;
    const result = await relay.receiveDecryptAndAcknowledgeEnvelope({
      envelopeId: mailboxEnvelopeId,
      recipientId: "assist-line",
      sharedKeyBytes: mailboxKeyRef.current,
    });
    setMailboxPendingCount(relay.inspectRelayStorageSnapshot().length);
    if (result.ok && result.plaintextDelta) {
      setMailboxEnvelopeId(null);
      setMailboxLog(
        `수신 복호화("${decodeUtf8Bytes(result.plaintextDelta)}") 및 서명 ACK 검증 완료 — 릴레이에서 즉시 영구 파기(잔여 ${relay.inspectRelayStorageSnapshot().length}건).`,
      );
    } else {
      setMailboxLog(result.reasonKo ?? "복호화 또는 파기에 실패했습니다.");
    }
  };

  return (
    <div className="space-y-4" data-reduced-motion={reducedMotion ? "true" : "false"}>
      <div className="rounded-2xl border border-warn bg-warning-soft p-3.5 text-xs text-fg [word-break:keep-all]">
        <p className="flex items-center gap-2 font-bold text-warn">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          프로토콜 범위 및 NAT 현실 고지
        </p>
        <p className="mt-1 text-fg-2">{P2P_V2_PROTOCOL_NOTICE.protocolScopeKo}</p>
        <p className="mt-1 text-fg-2">{P2P_V2_PROTOCOL_NOTICE.natRealityKo}</p>
      </div>

      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-fg [word-break:keep-all]">
              <Lock className="size-4 text-accent" aria-hidden="true" />
              MLS/SFrame 그룹 Epoch 키 회전 · 외주 계약 종료 즉시 회수
            </h3>
            <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
              외주 멤버를 제외하는 즉시 Epoch 번호와 키 트리를 회전해 과거 키로 새 원고를 열 수 없게 차단합니다.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void handleInitMlsAndOffboard();
            }}
            className={`${BUTTON_BASE_CLASS} border-accent bg-accent text-on-accent enabled:active:scale-[0.98]`}
          >
            <UserMinus className="size-4" aria-hidden="true" />
            외주 제외 · Epoch 회전 검증
          </button>
        </div>

        <p
          role="status"
          aria-live="polite"
          className="mt-3 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-xs text-fg [word-break:keep-all]"
        >
          {mlsReport}
        </p>

        {mlsSession ? (
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-lg border border-line bg-panel px-2.5 py-1 font-semibold tabular-nums text-fg">
              현재 Epoch {mlsSession.epoch}
            </span>
            <span className="rounded-lg border border-good bg-good-soft px-2.5 py-1 font-semibold text-good">
              활성 멤버 {mlsSession.members.map((m) => m.displayNameKo).join(", ")}
            </span>
            <span className="rounded-lg border border-bad bg-bad-soft px-2.5 py-1 font-semibold text-bad">
              회수됨 {mlsSession.revokedMemberIds.join(", ")}
            </span>
          </div>
        ) : null}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-line bg-card p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-fg [word-break:keep-all]">
            <KeyRound className="size-4 text-cool" aria-hidden="true" />
            단기 HMAC-TURN (TCP/443 폴백)
          </h3>
          <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
            CGNAT 10~20% 차단 구간에 대비해 최대 {MAX_TURN_CREDENTIAL_TTL_SECONDS}초 만료 임시 자격증명만 발급합니다.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-xs text-fg">
              <span>TTL</span>
              <select
                aria-label="TURN 만료 시간"
                value={turnTtl}
                onChange={(event) => {
                  setTurnTtl(Number(event.target.value));
                }}
                className="min-h-8 rounded-lg border border-line bg-card px-2 text-xs font-semibold tabular-nums text-fg"
              >
                <option value={120}>120초</option>
                <option value={300}>300초</option>
                <option value={600}>600초 (최대)</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                void handleIssueTurn();
              }}
              className={`${BUTTON_BASE_CLASS} border-line-strong bg-raised text-fg hover:border-accent`}
            >
              <ShieldCheck className="size-4" aria-hidden="true" />
              단기 TURN 발급·검증
            </button>
          </div>
          <p className="mt-3 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg-2 [word-break:keep-all]">
            {turnVerifyText}
            {turnGrant ? ` · ${turnGrant.urls[0] ?? ""}` : ""}
          </p>
        </section>

        <section className="rounded-2xl border border-line bg-card p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-fg [word-break:keep-all]">
            <MailCheck className="size-4 text-good" aria-hidden="true" />
            AES-GCM-256 암호화 엣지 메일박스
          </h3>
          <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
            {P2P_V2_PROTOCOL_NOTICE.zeroPlaintextMailboxKo}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                void handleEnqueueMailbox();
              }}
              className={`${BUTTON_BASE_CLASS} border-line-strong bg-raised text-fg hover:border-accent`}
            >
              <Send className="size-4" aria-hidden="true" />
              암호화 봉투 적재
            </button>
            <button
              type="button"
              disabled={!mailboxEnvelopeId}
              onClick={() => {
                void handleReceiveAndPurgeMailbox();
              }}
              className={`${BUTTON_BASE_CLASS} border-good bg-good-soft text-good disabled:opacity-50`}
            >
              <CheckCircle2 className="size-4" aria-hidden="true" />
              복호화·서명 ACK 파기
            </button>
          </div>
          <p className="mt-3 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg-2 tabular-nums [word-break:keep-all]">
            릴레이 보관 중: {mailboxPendingCount}건 · {mailboxLog}
          </p>
        </section>
      </div>
    </div>
  );
}
