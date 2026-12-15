/**
 * ToonStudio P2P 엔진 v2 Tab 4 UI: MLS E2EE · 단기 HMAC-TURN(로컬 시뮬레이션) · 영지식 암호화 엣지 메일박스.
 * Tab 3(StudioP2pV2SwarmTab)을 함께 재공개한다.
 */

import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  MailCheck,
  Send,
  ShieldCheck,
  UserMinus,
} from "lucide-react";
import { useRef, useState } from "react";

import {
  DEFAULT_TURN_FALLBACK_URLS,
  EncryptedEdgeMailboxRelay,
  MAX_TURN_CREDENTIAL_TTL_SECONDS,
  P2P_V2_PROTOCOL_NOTICE,
  createClientMailboxReceiverState,
  createMlsSframeGroupSession,
  decodeUtf8Bytes,
  deriveEpochMailboxKeyForRecipient,
  encodeUtf8Bytes,
  generateEphemeralTurnSharedSecret,
  generateMailboxSymmetricKeyBytes,
  issueShortLivedTurnCredentials,
  openClientDeltaEnvelopeAndSignAck,
  openSframeMediaPacket,
  removeMemberAndAdvanceEpoch,
  sealClientDeltaEnvelope,
  sealSframeMediaPacket,
  verifyShortLivedTurnCredential,
  type ClientMailboxReceiverState,
  type MlsGroupCommitBundle,
  type ShortLivedTurnCredentialGrant,
} from "./p2p-mls-sframe-and-relay-mailbox";
import { StudioP2pV2SwarmTab, type StudioP2pV2SwarmTabProps } from "./StudioP2pMeshSwarmTab";

export { StudioP2pV2SwarmTab, type StudioP2pV2SwarmTabProps };

export interface StudioP2pV2SecurityTabProps {
  readonly reducedMotion: boolean;
}

const BUTTON_BASE_CLASS =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2 forced-colors:focus-visible:outline-[Highlight]";

export function StudioP2pV2SecurityTab({ reducedMotion }: StudioP2pV2SecurityTabProps) {
  const relayRef = useRef<EncryptedEdgeMailboxRelay | null>(null);
  const receiverStateRef = useRef<ClientMailboxReceiverState | null>(null);
  const mailboxKeyRef = useRef<Uint8Array | null>(null);
  const mailboxSeqRef = useRef<number>(0);
  const turnSecretRef = useRef<Uint8Array | null>(null);
  const mlsBusyRef = useRef(false);
  const turnBusyRef = useRef(false);
  const mailboxBusyRef = useRef(false);

  const [mlsBundle, setMlsBundle] = useState<MlsGroupCommitBundle | null>(null);
  const [mlsBusy, setMlsBusy] = useState(false);
  const [mlsReport, setMlsReport] = useState<string>(
    "그룹 초기화 후 외주 멤버를 제거하면 Epoch·최소허용 Epoch가 함께 상향되고 구 Epoch 송수신과 신규 복호화가 모두 차단됩니다.",
  );
  const [turnTtl, setTurnTtl] = useState<number>(300);
  const [turnBusy, setTurnBusy] = useState(false);
  const [turnGrant, setTurnGrant] = useState<ShortLivedTurnCredentialGrant | null>(null);
  const [turnVerifyText, setTurnVerifyText] = useState<string>(
    "미발급 (로컬 시뮬레이션 전용 — 실배포 TURN 자격증명은 서버에서만 발급합니다)",
  );
  const [mailboxBusy, setMailboxBusy] = useState(false);
  const [mailboxEnvelopeId, setMailboxEnvelopeId] = useState<string | null>(null);
  const [mailboxPendingCount, setMailboxPendingCount] = useState<number>(0);
  const [mailboxLog, setMailboxLog] = useState<string>(
    "클라이언트에서 AES-GCM-256 봉인 후 불투명 릴레이에 적재하며, 수신 복호화·서명 ACK 검증 직후 영구 삭제합니다.",
  );

  const ensureRelay = (): EncryptedEdgeMailboxRelay => {
    if (!relayRef.current) relayRef.current = new EncryptedEdgeMailboxRelay();
    return relayRef.current;
  };

  const ensureReceiverState = (): ClientMailboxReceiverState => {
    if (!receiverStateRef.current) receiverStateRef.current = createClientMailboxReceiverState();
    return receiverStateRef.current;
  };

  const handleInitMlsAndOffboard = async () => {
    if (mlsBusyRef.current) return;
    mlsBusyRef.current = true;
    setMlsBusy(true);
    try {
      const initial = await createMlsSframeGroupSession({
        roomId: "studio-ep04-room",
        initialMembers: [
          { memberId: "author-main", displayNameKo: "메인 작가", role: "owner" },
          { memberId: "assist-line", displayNameKo: "선화 어시스턴트", role: "assistant" },
          { memberId: "freelancer-color", displayNameKo: "외주 채색 담당", role: "freelancer" },
        ],
      });
      const freelancerBeforeEvict = initial.memberStates.get("freelancer-color");
      if (!freelancerBeforeEvict) return;

      const oldFreelancerPacket = await sealSframeMediaPacket({
        publicGroup: initial.publicGroup,
        localState: freelancerBeforeEvict,
        plaintext: encodeUtf8Bytes("추방 전 구 Epoch 1 주입 시도"),
      });

      const rotated = await removeMemberAndAdvanceEpoch(initial, "freelancer-color");
      const authorLocal = rotated.memberStates.get("author-main");
      const assistLocal = rotated.memberStates.get("assist-line");
      if (!authorLocal || !assistLocal) return;

      const newPacket = await sealSframeMediaPacket({
        publicGroup: rotated.publicGroup,
        localState: authorLocal,
        plaintext: encodeUtf8Bytes("4화 엔딩 컷 미공개 콘티 델타"),
      });
      const assistOpen = await openSframeMediaPacket({
        publicGroup: rotated.publicGroup,
        localState: assistLocal,
        packet: newPacket,
      });
      const oldInjectAttempt = await openSframeMediaPacket({
        publicGroup: rotated.publicGroup,
        localState: assistLocal,
        packet: oldFreelancerPacket,
      });

      setMlsBundle(rotated);
      setMlsReport(
        `Epoch ${rotated.publicGroup.epoch} 회전 완료(minAccepted=${rotated.publicGroup.minAcceptedEpoch}) — 잔류 어시스턴트 복호화: ${
          assistOpen.ok ? "성공" : "실패"
        } / 추방된 외주의 구 Epoch 패킷 주입: ${oldInjectAttempt.ok ? "오류" : "차단됨 (PCS 검증 완료)"}`,
      );
    } catch (error) {
      setMlsReport(
        error instanceof Error ? `MLS 검증 오류: ${error.message}` : "MLS 키 회전 검증 중 오류가 발생했습니다.",
      );
    } finally {
      mlsBusyRef.current = false;
      setMlsBusy(false);
    }
  };

  const handleIssueTurn = async () => {
    if (turnBusyRef.current) return;
    turnBusyRef.current = true;
    setTurnBusy(true);
    try {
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
          ? `[로컬 시뮬레이션] 상수시간 HMAC + URL grantMac 검증 통과 (만료 ${grant.ttlSeconds}초 · TCP/443 TLS)`
          : (check.reasonKo ?? "검증 실패"),
      );
    } catch (error) {
      setTurnVerifyText(
        error instanceof Error ? `TURN 발급 오류: ${error.message}` : "TURN 발급 검증 중 오류가 발생했습니다.",
      );
    } finally {
      turnBusyRef.current = false;
      setTurnBusy(false);
    }
  };

  const handleEnqueueMailbox = async () => {
    if (mailboxBusyRef.current) return;
    mailboxBusyRef.current = true;
    setMailboxBusy(true);
    try {
      const relay = ensureRelay();
      const authorLocal = mlsBundle?.memberStates.get("author-main");
      const activeEpoch = mlsBundle?.publicGroup.epoch ?? 1;
      const keyBytes = authorLocal
        ? await deriveEpochMailboxKeyForRecipient({
            localState: authorLocal,
            epoch: activeEpoch,
            recipientId: "assist-line",
          })
        : generateMailboxSymmetricKeyBytes();
      mailboxKeyRef.current = keyBytes;

      const seq = mailboxSeqRef.current;
      mailboxSeqRef.current += 1;
      const sealed = await sealClientDeltaEnvelope({
        roomId: "studio-ep04-room",
        senderId: "author-main",
        recipientId: "assist-line",
        epoch: activeEpoch,
        senderSeq: seq,
        plaintextDelta: encodeUtf8Bytes("컷#12 배경 명암 보정 델타(기밀)"),
        sharedKeyBytes: keyBytes,
        ttlSeconds: 1800,
      });
      const putResult = relay.putSealedEnvelope(sealed);
      if (!putResult.accepted) {
        setMailboxLog(putResult.reasonKo ?? "릴레이 적재에 실패했습니다.");
        return;
      }
      setMailboxEnvelopeId(sealed.envelopeId);
      setMailboxPendingCount(relay.inspectRelayStorageSnapshot().length);
      setMailboxLog(
        `봉투 ${sealed.envelopeId} 적재 완료 — 불투명 릴레이는 암호문(${sealed.ciphertextBase64.slice(0, 14)}…)만 보관하며 평문·키는 0바이트입니다.`,
      );
    } catch (error) {
      setMailboxLog(
        error instanceof Error ? `메일박스 봉인 오류: ${error.message}` : "메일박스 봉인 중 오류가 발생했습니다.",
      );
    } finally {
      mailboxBusyRef.current = false;
      setMailboxBusy(false);
    }
  };

  const handleReceiveAndPurgeMailbox = async () => {
    if (mailboxBusyRef.current || !mailboxEnvelopeId || !mailboxKeyRef.current) return;
    mailboxBusyRef.current = true;
    setMailboxBusy(true);
    try {
      const relay = ensureRelay();
      const checkout = relay.checkoutSealedEnvelope(mailboxEnvelopeId, "assist-line");
      if (!checkout.envelope) {
        setMailboxLog(checkout.reasonKo ?? "수신할 봉투가 없습니다.");
        return;
      }
      const opened = await openClientDeltaEnvelopeAndSignAck({
        envelope: checkout.envelope,
        expectedRecipientId: "assist-line",
        minAcceptedEpoch: mlsBundle?.publicGroup.minAcceptedEpoch ?? 1,
        sharedKeyBytes: mailboxKeyRef.current,
        receiverState: ensureReceiverState(),
      });
      if (!opened.ok || !opened.plaintextDelta || !opened.ackSignatureHex) {
        relay.releaseInFlightEnvelope(mailboxEnvelopeId, "assist-line");
        setMailboxLog(opened.reasonKo ?? "복호화 검증에 실패했습니다.");
        return;
      }
      const purge = await relay.acknowledgeAndPurge({
        envelopeId: mailboxEnvelopeId,
        recipientId: "assist-line",
        ackSignatureHex: opened.ackSignatureHex,
      });
      setMailboxPendingCount(relay.inspectRelayStorageSnapshot().length);
      if (purge.purged) {
        setMailboxEnvelopeId(null);
        setMailboxLog(
          `수신 복호화("${decodeUtf8Bytes(opened.plaintextDelta)}") 및 서명 ACK 검증 완료 — 릴레이에서 즉시 영구 파기(잔여 ${relay.inspectRelayStorageSnapshot().length}건).`,
        );
      } else {
        setMailboxLog(purge.reasonKo ?? "릴레이 파기에 실패했습니다.");
      }
    } catch (error) {
      setMailboxLog(
        error instanceof Error ? `메일박스 수신 오류: ${error.message}` : "메일박스 수신 중 오류가 발생했습니다.",
      );
    } finally {
      mailboxBusyRef.current = false;
      setMailboxBusy(false);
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
              MLS/SFrame 송신자별 독립 Nonce · 외주 계약 종료 즉시 회수
            </h3>
            <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
              송신자별 독립 키·ECDSA 서명·리플레이 윈도로 보호하며, 외주 제외 시 구 Epoch 키를 즉시 폐기해 과거·신규 패킷을 모두 차단합니다.
            </p>
          </div>
          <button
            type="button"
            disabled={mlsBusy}
            onClick={() => {
              void handleInitMlsAndOffboard();
            }}
            className={`${BUTTON_BASE_CLASS} border-accent bg-accent text-on-accent enabled:active:scale-[0.98] disabled:opacity-50`}
          >
            <UserMinus className="size-4" aria-hidden="true" />
            {mlsBusy ? "회전 검증 중..." : "외주 제외 · Epoch 회전 검증"}
          </button>
        </div>

        <p
          role="status"
          aria-live="polite"
          className="mt-3 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-xs text-fg [word-break:keep-all]"
        >
          {mlsReport}
        </p>

        {mlsBundle ? (
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-lg border border-line bg-panel px-2.5 py-1 font-semibold tabular-nums text-fg">
              현재 Epoch {mlsBundle.publicGroup.epoch} (최소 허용 {mlsBundle.publicGroup.minAcceptedEpoch})
            </span>
            <span className="rounded-lg border border-good bg-good-soft px-2.5 py-1 font-semibold text-good">
              활성 멤버 {mlsBundle.publicGroup.members.map((m) => m.displayNameKo).join(", ")}
            </span>
            <span className="rounded-lg border border-bad bg-bad-soft px-2.5 py-1 font-semibold text-bad">
              회수됨 {mlsBundle.publicGroup.revokedMemberIds.join(", ")}
            </span>
          </div>
        ) : null}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-line bg-card p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-fg [word-break:keep-all]">
            <KeyRound className="size-4 text-cool" aria-hidden="true" />
            단기 HMAC-TURN (TCP/443 폴백 · 로컬 시뮬레이션)
          </h3>
          <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
            실배포에서는 서버가 최대 {MAX_TURN_CREDENTIAL_TTL_SECONDS}초 임시 자격증명을 발급합니다(브라우저에 비밀키 미내장).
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
              disabled={turnBusy}
              onClick={() => {
                void handleIssueTurn();
              }}
              className={`${BUTTON_BASE_CLASS} border-line-strong bg-raised text-fg hover:border-accent disabled:opacity-50`}
            >
              <ShieldCheck className="size-4" aria-hidden="true" />
              {turnBusy ? "검증 중..." : "단기 TURN 발급·검증"}
            </button>
          </div>
          <p
            role="status"
            aria-live="polite"
            className="mt-3 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg-2 [word-break:keep-all]"
          >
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
              disabled={mailboxBusy}
              onClick={() => {
                void handleEnqueueMailbox();
              }}
              className={`${BUTTON_BASE_CLASS} border-line-strong bg-raised text-fg hover:border-accent disabled:opacity-50`}
            >
              <Send className="size-4" aria-hidden="true" />
              암호화 봉투 적재
            </button>
            <button
              type="button"
              disabled={mailboxBusy || !mailboxEnvelopeId}
              onClick={() => {
                void handleReceiveAndPurgeMailbox();
              }}
              className={`${BUTTON_BASE_CLASS} border-good bg-good-soft text-good disabled:opacity-50`}
            >
              <CheckCircle2 className="size-4" aria-hidden="true" />
              복호화·서명 ACK 파기
            </button>
          </div>
          <p
            role="status"
            aria-live="polite"
            className="mt-3 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg-2 tabular-nums [word-break:keep-all]"
          >
            릴레이 보관 중: {mailboxPendingCount}건 · {mailboxLog}
          </p>
        </section>
      </div>
    </div>
  );
}
