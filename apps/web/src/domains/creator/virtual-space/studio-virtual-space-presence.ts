import type { StudioLiveParticipant } from "../live/studio-live-collaboration-protocol";
import type { StudioLiveDirectPort } from "../live/studio-live-direct-port";
import { parseStudioVirtualSpaceAppearance, type StudioVirtualSpaceAppearance } from "./studio-virtual-space-appearance";
import {
  appendStudioChatMessage,
  maskStudioChatProfanity,
  studioChatBubbleDurationMs,
  studioChatScopeAllows,
  studioChatTypingAlive,
  STUDIO_CHAT_TYPING_REFRESH_MS,
  STUDIO_CHAT_TYPING_TTL_MS,
  type StudioVirtualSpaceChatBubble,
  type StudioVirtualSpaceChatMessage,
  type StudioVirtualSpaceChatScope,
  type StudioVirtualSpaceChatTyping,
} from "./studio-virtual-space-chat";
import type { StudioEmoteKind } from "./studio-virtual-space-emotes";
import type { StudioInteractableStateKey } from "./studio-virtual-space-interactable-objects";
import { studioProximityGainForPreset } from "./studio-virtual-space-acoustics";
import { playStudioSfxSound } from "./studio-virtual-space-sound-engine";
import type { StudioUserStatus } from "./studio-virtual-space-user-status";
import {
  isStudioSpaceEmoteId,
  studioSpaceEmoteDurationMs,
} from "./studio-virtual-space-emote-catalog";
import {
  STUDIO_VIRTUAL_SPACE_MAX_PARTICIPANTS,
  STUDIO_VIRTUAL_SPACE_NEARBY_RADIUS,
  selectNearbyStudioVirtualPeers,
  type StudioVirtualSpaceActivity,
  type StudioVirtualSpaceFacing,
  type StudioVirtualSpacePeer,
  type StudioVirtualSpacePoint,
  type StudioVirtualSpacePresenceState,
  type StudioVirtualSpaceZoneId,
} from "./studio-virtual-space-model";
import type { StudioBuildPlacementRequest } from "./studio-virtual-space-build-mode";
import {
  studioFixtureWireItemsFromRequests,
  studioPlacedRequestsFromWireItems,
} from "./studio-virtual-space-peer-fixtures";
import {
  encodePacket,
  isStudioInteractableStateKey,
  isStudioVirtualSpaceObjectId,
  parseStudioPresenceEmote,
  parseStudioPresenceUserStatus,
  parseStudioVirtualSpacePacket,
  runtimePresenceState,
  sanitizeStudioPresenceBubble,
  STUDIO_PRESENCE_BUBBLE_TTL_MS,
  STUDIO_PRESENCE_TYPING_STALE_MS,
  STUDIO_VIRTUAL_SPACE_HEARTBEAT_MS,
  STUDIO_VIRTUAL_SPACE_IMPACT_MAX_SPEED,
  STUDIO_VIRTUAL_SPACE_IMPACT_THROTTLE_MS,
  STUDIO_VIRTUAL_SPACE_IMPACT_TTL_MS,
  STUDIO_VIRTUAL_SPACE_PRESENCE_INTERVAL_MS,
  STUDIO_VIRTUAL_SPACE_REACTION_THROTTLE_MS,
  STUDIO_VIRTUAL_SPACE_STALE_MS,
  STUDIO_VIRTUAL_SPACE_WIRE,
  type StudioVirtualSpacePresenceDependencies,
  type StudioVirtualSpaceFixtureWireItem,
  type StudioVirtualSpaceObjectState,
  type StudioVirtualSpacePeerImpact,
  type StudioVirtualSpaceReaction,
  type StudioVirtualSpaceReactionSnapshot,
  type StudioVirtualSpaceSnapshot,
} from "./studio-virtual-space-presence-protocol";

// 와이어 프로토콜(상수·타입·파싱)은 studio-virtual-space-presence-protocol.ts로
// 분리했고, 기존 사용처가 이 경로로 import하던 공개 표면은 그대로 다시 내보낸다.
export {
  STUDIO_PRESENCE_BUBBLE_MAX_LENGTH,
  STUDIO_PRESENCE_BUBBLE_TTL_MS,
  STUDIO_PRESENCE_TYPING_STALE_MS,
  STUDIO_VIRTUAL_SPACE_FIXTURES_MAX_ITEMS,
  STUDIO_VIRTUAL_SPACE_FIXTURES_PACKET_MAX_BYTES,
  STUDIO_VIRTUAL_SPACE_HEARTBEAT_MS,
  STUDIO_VIRTUAL_SPACE_IMPACT_THROTTLE_MS,
  STUDIO_VIRTUAL_SPACE_IMPACT_TTL_MS,
  STUDIO_VIRTUAL_SPACE_PACKET_MAX_BYTES,
  STUDIO_VIRTUAL_SPACE_PRESENCE_INTERVAL_MS,
  STUDIO_VIRTUAL_SPACE_REACTION_THROTTLE_MS,
  STUDIO_VIRTUAL_SPACE_REACTION_TTL_MS,
  STUDIO_VIRTUAL_SPACE_STALE_MS,
  STUDIO_VIRTUAL_SPACE_WIRE,
  parseStudioPresenceEmote,
  parseStudioPresenceTyping,
  parseStudioPresenceUserStatus,
  parseStudioVirtualSpacePacket,
  sanitizeStudioPresenceBubble,
} from "./studio-virtual-space-presence-protocol";
export type {
  StudioVirtualSpaceObjectState,
  StudioVirtualSpacePacket,
  StudioVirtualSpacePeerFixtures,
  StudioVirtualSpacePeerImpact,
  StudioVirtualSpacePresenceDependencies,
  StudioVirtualSpacePresenceExtras,
  StudioVirtualSpaceReaction,
  StudioVirtualSpaceReactionSnapshot,
  StudioVirtualSpaceSnapshot,
} from "./studio-virtual-space-presence-protocol";

const outboundSequenceBySessionId = new Map<string, number>();
const OUTBOUND_SEQUENCE_STORAGE_PREFIX = "toonspectrum:virtual-space-sequence:v1";

function outboundSequenceStorageKey(sessionId: string): string {
  return `${OUTBOUND_SEQUENCE_STORAGE_PREFIX}:${sessionId.length}:${sessionId}`;
}

function outboundSequenceStorage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function readStoredOutboundSequence(sessionId: string): number {
  try {
    const value = Number(outboundSequenceStorage()?.getItem(outboundSequenceStorageKey(sessionId)));
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  } catch {
    return 0;
  }
}

function writeStoredOutboundSequence(sessionId: string, sequence: number): void {
  try {
    outboundSequenceStorage()?.setItem(outboundSequenceStorageKey(sessionId), String(sequence));
  } catch {
    // Direct presence remains available when browser storage is privacy-restricted.
  }
}

function nextOutboundSequence(sessionId: string): number {
  const timeFloor = Date.now() * 1_000;
  const sequence = Math.max(
    outboundSequenceBySessionId.get(sessionId) ?? 0,
    readStoredOutboundSequence(sessionId),
    timeFloor,
  ) + 1;
  if (!Number.isSafeInteger(sequence)) {
    throw new Error("Virtual Studio presence sequence exhausted the safe integer range");
  }
  outboundSequenceBySessionId.set(sessionId, sequence);
  writeStoredOutboundSequence(sessionId, sequence);
  return sequence;
}

/** 피어 이벤트 소리의 거리 게인. acoustics 그룹 곡선을 그대로 쓴다(가까운 피어만 들린다). */
function studioPeerSoundGain(self: { x: number; y: number }, peer: { x: number; y: number }): number {
  return studioProximityGainForPreset(Math.hypot(peer.x - self.x, peer.y - self.y), "group");
}

/**
 * Ephemeral spatial presence over the already-authorized RTC direct port.
 *
 * Nothing here is persisted or relayed through the application server. The server only remains
 * responsible for room admission/peer discovery; movement packets go browser-to-browser and are
 * discarded when the session ends.
 */
export class StudioVirtualSpacePresenceController {
  private self: StudioVirtualSpacePresenceState;
  /** 피어별 타이핑 신호 만료 시각. 이 시각을 넘긴 typing은 스냅샷에서 거둔다. */
  private readonly peerTypingExpiresAt = new Map<string, number>();

  private readonly peers = new Map<string, StudioVirtualSpacePeer>();
  private readonly peerReactions = new Map<string, StudioVirtualSpaceReactionSnapshot>();
  private readonly reactionSequences = new Map<string, number>();
  /** impact 패킷 전용 순서 추적. presence 순서와 섞지 않는다. */
  private readonly impactSequences = new Map<string, number>();
  private readonly peerImpacts = new Map<string, StudioVirtualSpacePeerImpact>();
  private lastImpactSentAt = Number.NEGATIVE_INFINITY;
  /** object 패킷 전용 순서 추적과 오브젝트별 최신 전파 상태. */
  private readonly objectSequences = new Map<string, number>();
  private readonly objectStatesById = new Map<string, StudioVirtualSpaceObjectState>();
  /** fixtures 패킷 전용 순서 추적과 피어별 최신 배치 목록. */
  private readonly fixturesSequences = new Map<string, number>();
  private readonly peerFixturesBySession = new Map<string, readonly StudioBuildPlacementRequest[]>();
  /** 내 배치 목록의 와이어 형태와 전파 버전. 피어마다 보낸 버전을 기록해 늦게 합류한 피어에게도 닿게 한다. */
  private localFixtureItems: readonly StudioVirtualSpaceFixtureWireItem[] = Object.freeze([]);
  private localFixturesVersion = 0;
  private readonly fixturesSentVersions = new Map<string, number>();
  /** chat·typing 패킷 전용 순서 추적. presence 순서와 섞지 않는다. */
  private readonly chatSequences = new Map<string, number>();
  private chatMessages: readonly StudioVirtualSpaceChatMessage[] = Object.freeze([]);
  private readonly chatBubbles = new Map<string, StudioVirtualSpaceChatBubble>();
  private readonly peerTypingStates = new Map<string, StudioVirtualSpaceChatTyping>();
  private selfTyping: { readonly scope: StudioVirtualSpaceChatScope; readonly typing: boolean } = { scope: "nearby", typing: false };
  private lastTypingSentAt = Number.NEGATIVE_INFINITY;
  private selfReaction: StudioVirtualSpaceReactionSnapshot | null = null;
  private lastReactionSentAt = Number.NEGATIVE_INFINITY;
  private bubbleExpiresAt = 0;
  private readonly listeners = new Set<() => void>();
  private dirty = true;
  private lastSentAt = 0;
  private closed = false;
  private unsubscribe: (() => void) | null = null;
  private timer: unknown | null = null;

  constructor(
    private readonly participant: StudioLiveParticipant,
    private readonly port: StudioLiveDirectPort,
    initialPoint: StudioVirtualSpacePoint | StudioVirtualSpacePresenceState,
    private readonly dependencies: StudioVirtualSpacePresenceDependencies = {},
  ) {
    const initialState = "facing" in initialPoint
      ? runtimePresenceState(
        initialPoint, initialPoint.facing, initialPoint.activity, initialPoint.moving,
        initialPoint.avatarIndex, initialPoint.zoneId, undefined,
        { emote: initialPoint.emote, bubble: initialPoint.bubble, userStatus: initialPoint.userStatus, typing: initialPoint.typing },
      )
      : runtimePresenceState(initialPoint);
    const appearance = parseStudioVirtualSpaceAppearance(
      dependencies.appearanceForAvatarIndex?.(initialState.avatarIndex, participant.sessionId)
        ?? ("appearance" in initialPoint ? initialPoint.appearance : undefined),
    );
    this.self = Object.freeze({ ...initialState, ...(appearance ? { appearance } : {}) });
  }

  private now(): number {
    return this.dependencies.now?.() ?? Date.now();
  }

  private nextSequence(): number {
    return nextOutboundSequence(this.participant.sessionId);
  }

  private scheduleInterval(handler: () => void, delayMs: number): unknown {
    return this.dependencies.setInterval?.(handler, delayMs)
      ?? globalThis.setInterval(handler, delayMs);
  }

  private cancelInterval(handle: unknown): void {
    if (this.dependencies.clearInterval) {
      this.dependencies.clearInterval(handle);
      return;
    }
    globalThis.clearInterval(handle as ReturnType<typeof setInterval>);
  }

  snapshot(): StudioVirtualSpaceSnapshot {
    const now = this.now();
    const peers = [...this.peers.values()]
      .sort((left, right) =>
        left.participant.displayName.localeCompare(right.participant.displayName)
        || left.participant.sessionId.localeCompare(right.participant.sessionId)
      )
      .slice(0, STUDIO_VIRTUAL_SPACE_MAX_PARTICIPANTS - 1)
      .map((peer) => {
        // 타이핑 신선도가 지난 피어는 입력 중 표시를 거둔다(송신 측 비정상 종료 대비).
        const typingStale = peer.state.typing === true
          && (this.peerTypingExpiresAt.get(peer.participant.sessionId) ?? 0) <= now;
        const state = typingStale
          ? (() => { const { typing: _typing, ...rest } = peer.state; return rest; })()
          : peer.state;
        return Object.freeze({ ...peer, state: Object.freeze({ ...state }) });
      });
    const peerReactions = [...this.peerReactions.values()]
      .filter((reaction) => reaction.expiresAt > now)
      .sort((left, right) => left.sessionId.localeCompare(right.sessionId))
      .map((reaction) => Object.freeze({ ...reaction }));
    const selfBubble = this.chatBubbles.get(this.participant.sessionId);
    return Object.freeze({
      self: Object.freeze({ ...this.self }),
      peers: Object.freeze(peers),
      nearbyPeers: Object.freeze(
        [...selectNearbyStudioVirtualPeers(this.self, peers, STUDIO_VIRTUAL_SPACE_NEARBY_RADIUS)],
      ),
      selfReaction: this.selfReaction && this.selfReaction.expiresAt > now
        ? this.selfReaction.reaction
        : null,
      peerReactions: Object.freeze(peerReactions),
      chatMessages: this.chatMessages,
      chatBubbles: Object.freeze(
        [...this.chatBubbles.values()]
          .filter((bubble) => bubble.expiresAt > now && bubble.sessionId !== this.participant.sessionId)
          .sort((left, right) => left.sessionId.localeCompare(right.sessionId))
          .map((bubble) => Object.freeze({ ...bubble })),
      ),
      selfChatBubble: selfBubble && selfBubble.expiresAt > now ? Object.freeze({ ...selfBubble }) : null,
      peerTyping: Object.freeze(
        [...this.peerTypingStates.values()]
          .filter((typing) => {
            if (!studioChatTypingAlive(typing, now)) return false;
            const peer = this.peers.get(typing.sessionId);
            if (!peer) return false;
            if (typing.scope === "all") return true;
            return studioChatScopeAllows("nearby", Math.hypot(peer.state.x - this.self.x, peer.state.y - this.self.y));
          })
          .sort((left, right) => left.sessionId.localeCompare(right.sessionId))
          .map((typing) => Object.freeze({ ...typing })),
      ),
      peerImpacts: Object.freeze(
        [...this.peerImpacts.values()]
          .filter((impact) => now - impact.receivedAt <= STUDIO_VIRTUAL_SPACE_IMPACT_TTL_MS)
          .sort((left, right) => left.sessionId.localeCompare(right.sessionId))
          .map((impact) => Object.freeze({ ...impact })),
      ),
      objectStates: Object.freeze(
        [...this.objectStatesById.values()]
          .sort((left, right) => left.objectId.localeCompare(right.objectId))
          .map((state) => Object.freeze({ ...state })),
      ),
      peerFixtures: Object.freeze(
        [...this.peerFixturesBySession.entries()]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([sessionId, requests]) => Object.freeze({ sessionId, requests })),
      ),
      direct: true,
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.closed || this.unsubscribe) return;
    this.unsubscribe = this.port.subscribe((sender, raw) => this.receive(sender, raw));
    this.broadcast(true);
    this.timer = this.scheduleInterval(() => this.tick(), STUDIO_VIRTUAL_SPACE_PRESENCE_INTERVAL_MS);
    this.emit();
  }

  update(
    point: StudioVirtualSpacePoint,
    facing: StudioVirtualSpaceFacing = this.self.facing,
    activity: StudioVirtualSpaceActivity = this.self.activity,
    moving: boolean = this.self.moving,
    avatarIndex: number = this.self.avatarIndex,
    zoneId?: StudioVirtualSpaceZoneId,
  ): void {
    if (this.closed) return;
    const nextState = runtimePresenceState(point, facing, activity, moving, avatarIndex, zoneId, undefined, {
      emote: this.self.emote,
      bubble: this.self.bubble,
      userStatus: this.self.userStatus,
      typing: this.self.typing,
    });
    const appearance = nextState.avatarIndex === this.self.avatarIndex
      ? this.self.appearance
      : parseStudioVirtualSpaceAppearance(this.dependencies.appearanceForAvatarIndex?.(nextState.avatarIndex, this.participant.sessionId)) ?? undefined;
    const next = Object.freeze({ ...nextState, ...(appearance ? { appearance } : {}) });
    if (
      next.x === this.self.x
      && next.y === this.self.y
      && next.zoneId === this.self.zoneId
      && next.facing === this.self.facing
      && next.activity === this.self.activity
      && next.moving === this.self.moving
      && next.avatarIndex === this.self.avatarIndex
      && next.emote === this.self.emote
      && next.bubble === this.self.bubble
      && next.userStatus === this.self.userStatus
      && next.typing === this.self.typing
    ) {
      return;
    }
    this.self = next;
    this.dirty = true;
    this.emit();
  }

  setActivity(activity: StudioVirtualSpaceActivity): void {
    this.update(this.self, this.self.facing, activity, this.self.moving, this.self.avatarIndex, this.self.zoneId);
  }

  setMoving(moving: boolean): void {
    this.update(this.self, this.self.facing, this.self.activity, moving, this.self.avatarIndex, this.self.zoneId);
  }

  setAvatarIndex(avatarIndex: number): void {
    this.update(this.self, this.self.facing, this.self.activity, this.self.moving, avatarIndex, this.self.zoneId);
  }

  setAppearance(appearance: StudioVirtualSpaceAppearance): void {
    if (this.closed) return;
    const parsed = parseStudioVirtualSpaceAppearance(appearance);
    if (!parsed || JSON.stringify(parsed) === JSON.stringify(this.self.appearance)) return;
    this.self = Object.freeze({ ...this.self, appearance: parsed });
    this.dirty = true;
    this.emit();
  }

  /**
   * 실행 중인 이모트를 피어에게 브로드캐스트한다.
   * B 트랙(Phaser 캔버스)이 `snapshot().peers[].state.emote`를 읽어 렌더한다.
   * null이면 이모트를 종료한다.
   */
  setEmote(emote: StudioEmoteKind | null): void {
    if (this.closed) return;
    const parsed = emote === null ? undefined : parseStudioPresenceEmote(emote);
    if (parsed === this.self.emote) return;
    if (parsed) playStudioSfxSound("emote", 0.9);
    const next = { ...this.self };
    if (parsed) next.emote = parsed;
    else delete next.emote;
    this.self = Object.freeze(next);
    this.dirty = true;
    this.emit();
  }

  /**
   * 아바타 위 말풍선 텍스트를 피어에게 브로드캐스트한다.
   * TTL이 지나면 송신 측이 직접 지워 다시 브로드캐스트한다.
   */
  setBubbleText(text: string): void {
    if (this.closed) return;
    const bubble = sanitizeStudioPresenceBubble(text);
    if (bubble === undefined) {
      this.clearBubble();
      return;
    }
    if (bubble === this.self.bubble) return;
    this.self = Object.freeze({ ...this.self, bubble });
    this.bubbleExpiresAt = this.now() + STUDIO_PRESENCE_BUBBLE_TTL_MS;
    this.dirty = true;
    this.emit();
  }

  clearBubble(): void {
    if (this.closed || this.self.bubble === undefined) return;
    const next = { ...this.self };
    delete next.bubble;
    this.self = Object.freeze(next);
    this.bubbleExpiresAt = 0;
    this.dirty = true;
    this.emit();
  }

  /**
   * 채팅 입력 중 신호를 피어에게 브로드캐스트한다.
   * 입력 중일 때만 true를 실어 보내고, 멈추면 필드 자체를 지운다.
   * 같은 값을 다시 부르면 아무것도 하지 않는다(키 입력마다 패킷이 나가지 않게).
   * 수신 측은 하트비트로 신선도를 갱신하고, 끊기면 스스로 표시를 거둔다.
   */
  setTyping(typing: boolean): void {
    if (this.closed) return;
    if (typing) {
      if (this.self.typing === true) return;
      this.self = Object.freeze({ ...this.self, typing: true });
    } else {
      if (this.self.typing === undefined) return;
      const next = { ...this.self };
      delete next.typing;
      this.self = Object.freeze(next);
    }
    this.dirty = true;
    this.emit();
  }

  /**
   * 사용자 상태(회의 중/자리 비움/휴식 중)를 피어에게 브로드캐스트한다.
   * presence `activity`와 별도의 optional 필드로 실린다. null이면 필드를 지워 활동 표시로 돌아간다.
   */
  setUserStatus(status: StudioUserStatus | null): void {
    if (this.closed) return;
    if (status === null) {
      if (this.self.userStatus === undefined) return;
      this.self = Object.freeze({ ...this.self, userStatus: undefined });
      this.dirty = true;
      this.emit();
      return;
    }
    const parsed = parseStudioPresenceUserStatus(status);
    if (!parsed || parsed === this.self.userStatus) return;
    this.self = Object.freeze({ ...this.self, userStatus: parsed });
    this.dirty = true;
    this.emit();
  }

  sendReaction(reaction: StudioVirtualSpaceReaction): void {
    if (this.closed || !isStudioSpaceEmoteId(reaction)) return;
    const now = this.now();
    if (now - this.lastReactionSentAt < STUDIO_VIRTUAL_SPACE_REACTION_THROTTLE_MS) return;
    this.lastReactionSentAt = now;
    this.selfReaction = Object.freeze({
      sessionId: this.participant.sessionId,
      reaction,
      expiresAt: now + studioSpaceEmoteDurationMs(reaction),
    });
    const packet = encodePacket({
      wire: STUDIO_VIRTUAL_SPACE_WIRE,
      ...(this.dependencies.worldScope ? { worldScope: this.dependencies.worldScope } : {}),
      kind: "reaction",
      sequence: this.nextSequence(),
      at: now,
      reaction,
    });
    if (packet) {
      for (const peer of this.port.getPeers().slice(0, STUDIO_VIRTUAL_SPACE_MAX_PARTICIPANTS - 1)) {
        if (peer.sessionId !== this.participant.sessionId) {
          this.port.send(peer.sessionId, packet);
        }
      }
    }
    this.emit();
  }

  /**
   * 로컬 충돌 반발이 채택된 순간의 속도를 피어에게 전파한다.
   * 자기 스냅샷에는 넣지 않는다 — 로컬 반발은 캔버스가 이미 직접 렌더한다.
   * 0 벡터·비유한 값·상한 초과는 보내지 않고, 스로틀 안의 연타는 버린다.
   */
  sendImpact(vx: number, vy: number): void {
    if (this.closed) return;
    if (!Number.isFinite(vx) || !Number.isFinite(vy)) return;
    if (Math.abs(vx) > STUDIO_VIRTUAL_SPACE_IMPACT_MAX_SPEED || Math.abs(vy) > STUDIO_VIRTUAL_SPACE_IMPACT_MAX_SPEED) return;
    if (vx === 0 && vy === 0) return;
    const now = this.now();
    if (now - this.lastImpactSentAt < STUDIO_VIRTUAL_SPACE_IMPACT_THROTTLE_MS) return;
    this.lastImpactSentAt = now;
    const packet = encodePacket({
      wire: STUDIO_VIRTUAL_SPACE_WIRE,
      ...(this.dependencies.worldScope ? { worldScope: this.dependencies.worldScope } : {}),
      kind: "impact",
      sequence: this.nextSequence(),
      at: now,
      vx,
      vy,
    });
    if (packet) this.sendPacketToPeers(packet);
  }

  /**
   * 로컬 오브젝트 상태 전이를 피어에게 전파한다. stateChangedAt은 내 시계 기준이며,
   * 와이어에는 경과 시간만 실어 수신 측이 자기 시계로 복원하게 한다.
   * 잘못된 id·상태 키·시각이면 보내지 않고 false를 돌려준다.
   */
  sendObjectState(objectId: string, stateKey: StudioInteractableStateKey, stateChangedAt: number): boolean {
    if (this.closed) return false;
    if (!isStudioVirtualSpaceObjectId(objectId) || !isStudioInteractableStateKey(stateKey)) return false;
    if (!Number.isFinite(stateChangedAt)) return false;
    const now = this.now();
    const packet = encodePacket({
      wire: STUDIO_VIRTUAL_SPACE_WIRE,
      ...(this.dependencies.worldScope ? { worldScope: this.dependencies.worldScope } : {}),
      kind: "object",
      sequence: this.nextSequence(),
      at: now,
      objectId,
      stateKey,
      elapsedMs: Math.max(0, now - stateChangedAt),
    });
    if (!packet) return false;
    this.sendPacketToPeers(packet);
    return true;
  }

  /**
   * 내 배치 가구 목록을 피어에게 전파한다. 목록이 바뀔 때만 버전을 올려 보내고,
   * 그 뒤에 합류한 피어에게는 tick이 버전 차이를 보고 다시 보낸다. 목록 전체를
   * 실어 보내므로 마지막 패킷이 곧 최신 상태다.
   */
  setPlacedFixtures(requests: readonly StudioBuildPlacementRequest[]): void {
    if (this.closed) return;
    const items = studioFixtureWireItemsFromRequests(requests);
    if (JSON.stringify(items) === JSON.stringify(this.localFixtureItems)) return;
    this.localFixtureItems = items;
    this.localFixturesVersion += 1;
    for (const sessionId of this.availablePeerIds()) this.sendFixturesTo(sessionId);
  }

  private sendFixturesTo(sessionId: string): void {
    const packet = encodePacket({
      wire: STUDIO_VIRTUAL_SPACE_WIRE,
      ...(this.dependencies.worldScope ? { worldScope: this.dependencies.worldScope } : {}),
      kind: "fixtures",
      sequence: this.nextSequence(),
      at: this.now(),
      fixtures: this.localFixtureItems,
    });
    if (!packet) return;
    // 전송이 실제로 나갔을 때만 보낸 버전을 기록한다 — 채널이 아직 열리지 않은
    // 피어에게는 tick의 flush가 다시 보내야 하기 때문이다.
    if (this.port.send(sessionId, packet)) {
      this.fixturesSentVersions.set(sessionId, this.localFixturesVersion);
    }
  }

  /** 아직 내 배치 목록의 현재 버전을 받지 못한 피어에게 보낸다(늦은 합류·재연결 대응). */
  private flushFixtures(): void {
    if (this.localFixturesVersion === 0) return;
    for (const sessionId of this.availablePeerIds()) {
      if (this.fixturesSentVersions.get(sessionId) !== this.localFixturesVersion) {
        this.sendFixturesTo(sessionId);
      }
    }
  }

  private sendPacketToPeers(packet: string, requireReachablePeer = false): boolean {
    let accepted = false;
    for (const peer of this.port.getPeers().slice(0, STUDIO_VIRTUAL_SPACE_MAX_PARTICIPANTS - 1)) {
      if (peer.sessionId === this.participant.sessionId || (requireReachablePeer && !this.peers.has(peer.sessionId))) continue;
      if (this.port.send(peer.sessionId, packet)) accepted = true;
    }
    return accepted;
  }

  /** Shared chat only echoes once the transport accepts it for at least one same-world peer. */
  sendChat(scope: StudioVirtualSpaceChatScope, rawText: string, requireReachablePeer = false): boolean {
    if (this.closed) return false;
    const sanitized = sanitizeStudioPresenceBubble(rawText);
    if (!sanitized) return false;
    const text = maskStudioChatProfanity(sanitized);
    const now = this.now();
    const sequence = this.nextSequence();
    const packet = encodePacket({
      wire: STUDIO_VIRTUAL_SPACE_WIRE,
      ...(this.dependencies.worldScope ? { worldScope: this.dependencies.worldScope } : {}),
      kind: "chat",
      sequence,
      at: now,
      scope,
      text,
    });
    const accepted = packet !== null && this.sendPacketToPeers(packet, requireReachablePeer);
    if (requireReachablePeer && !accepted) return false;
    this.chatMessages = appendStudioChatMessage(this.chatMessages, {
      id: `${this.participant.sessionId}:${sequence}`,
      sessionId: this.participant.sessionId,
      displayName: this.participant.displayName,
      scope,
      text,
      at: now,
      self: true,
    });
    this.chatBubbles.set(this.participant.sessionId, {
      sessionId: this.participant.sessionId,
      text,
      expiresAt: now + studioChatBubbleDurationMs(text),
    });
    if (this.selfTyping.typing) this.setChatTyping(this.selfTyping.scope, false);
    this.emit();
    return true;
  }

  /**
   * 입력 중 상태를 알린다. 상태가 바뀔 때만 보내고, 입력이 이어지는 동안은
   * tick이 새로고침 간격마다 다시 보낸다. 수신 측은 TTL이 지나면 자동 종료로 본다.
   */
  setChatTyping(scope: StudioVirtualSpaceChatScope, typing: boolean): void {
    if (this.closed) return;
    const now = this.now();
    const changed = this.selfTyping.typing !== typing || this.selfTyping.scope !== scope;
    if (!changed && (!typing || now - this.lastTypingSentAt < STUDIO_CHAT_TYPING_REFRESH_MS)) return;
    this.selfTyping = { scope, typing };
    this.lastTypingSentAt = now;
    const packet = encodePacket({
      wire: STUDIO_VIRTUAL_SPACE_WIRE,
      ...(this.dependencies.worldScope ? { worldScope: this.dependencies.worldScope } : {}),
      kind: "typing",
      sequence: this.nextSequence(),
      at: now,
      scope,
      typing,
    });
    if (packet) this.sendPacketToPeers(packet);
  }

  refresh(): void {
    if (this.closed) return;
    this.prune();
    this.broadcast(true);
    this.emit();
  }

  private tick(): void {
    if (this.closed) return;
    const changed = this.prune();
    this.flushFixtures();
    const reactionsChanged = this.pruneReactions();
    const chatChanged = this.pruneChat();
    const bubbleExpired = this.expireBubble();
    if (this.selfTyping.typing) this.setChatTyping(this.selfTyping.scope, true);
    const dueHeartbeat = this.now() - this.lastSentAt >= STUDIO_VIRTUAL_SPACE_HEARTBEAT_MS;
    if (this.dirty || dueHeartbeat) this.broadcast(dueHeartbeat);
    if (changed || reactionsChanged || chatChanged || bubbleExpired) this.emit();
  }

  private availablePeerIds(): Set<string> {
    return new Set(
      this.port.getPeers()
        .filter((peer) => peer.sessionId !== this.participant.sessionId)
        .slice(0, STUDIO_VIRTUAL_SPACE_MAX_PARTICIPANTS - 1)
        .map((peer) => peer.sessionId),
    );
  }

  private prune(): boolean {
    const now = this.now();
    const available = this.availablePeerIds();
    let changed = false;
    for (const [sessionId, peer] of this.peers) {
      if (!available.has(sessionId) || now - peer.lastSeen > STUDIO_VIRTUAL_SPACE_STALE_MS) {
        playStudioSfxSound("peer-leave", studioPeerSoundGain(this.self, peer.state));
        this.peers.delete(sessionId);
        this.peerReactions.delete(sessionId);
        this.reactionSequences.delete(sessionId);
        this.chatSequences.delete(sessionId);
        this.chatBubbles.delete(sessionId);
        this.peerTypingStates.delete(sessionId);
        this.peerImpacts.delete(sessionId);
        this.impactSequences.delete(sessionId);
        this.peerFixturesBySession.delete(sessionId);
        this.fixturesSequences.delete(sessionId);
        changed = true;
      }
    }
    // presence 없이 배치 목록만 보낸 세션도 접속 집합에서 사라지면 함께 거둔다.
    for (const sessionId of [...this.peerFixturesBySession.keys()]) {
      if (available.has(sessionId)) continue;
      this.peerFixturesBySession.delete(sessionId);
      this.fixturesSequences.delete(sessionId);
      changed = true;
    }
    for (const sessionId of [...this.fixturesSentVersions.keys()]) {
      if (!available.has(sessionId)) this.fixturesSentVersions.delete(sessionId);
    }
    return changed;
  }

  private pruneReactions(): boolean {
    const now = this.now();
    let changed = false;
    if (this.selfReaction && this.selfReaction.expiresAt <= now) {
      this.selfReaction = null;
      changed = true;
    }
    for (const [sessionId, reaction] of this.peerReactions) {
      if (reaction.expiresAt <= now) {
        this.peerReactions.delete(sessionId);
        changed = true;
      }
    }
    return changed;
  }

  /** 만료된 채팅 말풍선·타이핑 상태를 정리한다. */
  private pruneChat(): boolean {
    const now = this.now();
    let changed = false;
    for (const [sessionId, bubble] of this.chatBubbles) {
      if (bubble.expiresAt <= now) {
        this.chatBubbles.delete(sessionId);
        changed = true;
      }
    }
    for (const [sessionId, typing] of this.peerTypingStates) {
      if (!studioChatTypingAlive(typing, now)) {
        this.peerTypingStates.delete(sessionId);
        changed = true;
      }
    }
    return changed;
  }

  /** 말풍선 TTL이 지나면 송신 측에서 직접 지우고 브로드캐스트한다. */
  private expireBubble(): boolean {
    if (this.self.bubble === undefined || this.bubbleExpiresAt <= 0) return false;
    if (this.now() < this.bubbleExpiresAt) return false;
    const next = { ...this.self };
    delete next.bubble;
    this.self = Object.freeze(next);
    this.bubbleExpiresAt = 0;
    this.dirty = true;
    return true;
  }

  private broadcast(force = false): void {
    if (this.closed || (!this.dirty && !force)) return;
    const now = this.now();
    const packet = encodePacket({
      wire: STUDIO_VIRTUAL_SPACE_WIRE,
      ...(this.dependencies.worldScope ? { worldScope: this.dependencies.worldScope } : {}),
      kind: "presence",
      sequence: this.nextSequence(),
      at: now,
      state: this.self,
    });
    if (!packet) return;
    for (const peer of this.port.getPeers().slice(0, STUDIO_VIRTUAL_SPACE_MAX_PARTICIPANTS - 1)) {
      if (peer.sessionId !== this.participant.sessionId) {
        this.port.send(peer.sessionId, packet);
      }
    }
    this.lastSentAt = now;
    this.dirty = false;
  }

  private receive(sender: StudioLiveParticipant, raw: string): void {
    if (this.closed || sender.sessionId === this.participant.sessionId) return;
    if (!this.availablePeerIds().has(sender.sessionId)) return;
    const packet = parseStudioVirtualSpacePacket(raw);
    if (!packet || packet.worldScope !== this.dependencies.worldScope) return;

    if (packet.kind === "reaction") {
      const previousReactionSequence = this.reactionSequences.get(sender.sessionId) ?? -1;
      if (packet.sequence <= previousReactionSequence) return;
      this.reactionSequences.set(sender.sessionId, packet.sequence);
      this.peerReactions.set(sender.sessionId, Object.freeze({
        sessionId: sender.sessionId,
        reaction: packet.reaction,
        expiresAt: this.now() + studioSpaceEmoteDurationMs(packet.reaction),
      }));
      this.emit();
      return;
    }

    if (packet.kind === "chat" || packet.kind === "typing") {
      const previousChatSequence = this.chatSequences.get(sender.sessionId) ?? -1;
      if (packet.sequence <= previousChatSequence) return;
      this.chatSequences.set(sender.sessionId, packet.sequence);
      if (packet.kind === "typing") {
        if (!packet.typing) {
          this.peerTypingStates.delete(sender.sessionId);
        } else {
          this.peerTypingStates.set(sender.sessionId, {
            sessionId: sender.sessionId,
            scope: packet.scope,
            expiresAt: this.now() + STUDIO_CHAT_TYPING_TTL_MS,
          });
        }
        this.emit();
        return;
      }
      // nearby 채팅은 발신자의 마지막 위치와 내 위치의 거리로 수신 측이 거른다.
      // 위치를 모르는 발신자의 nearby 채팅은 판정할 수 없어 버린다.
      if (packet.scope === "nearby") {
        const peer = this.peers.get(sender.sessionId);
        if (!peer) return;
        const distance = Math.hypot(peer.state.x - this.self.x, peer.state.y - this.self.y);
        if (!studioChatScopeAllows(packet.scope, distance)) return;
      }
      const receivedAt = this.now();
      this.chatMessages = appendStudioChatMessage(this.chatMessages, {
        id: `${sender.sessionId}:${packet.sequence}`,
        sessionId: sender.sessionId,
        displayName: sender.displayName,
        scope: packet.scope,
        text: packet.text,
        at: packet.at,
        self: false,
      });
      this.chatBubbles.set(sender.sessionId, {
        sessionId: sender.sessionId,
        text: packet.text,
        expiresAt: receivedAt + studioChatBubbleDurationMs(packet.text),
      });
      // 메시지를 보냈으면 입력 중 표시는 끝난 것으로 본다.
      this.peerTypingStates.delete(sender.sessionId);
      this.emit();
      return;
    }

    if (packet.kind === "impact") {
      const previousImpactSequence = this.impactSequences.get(sender.sessionId) ?? -1;
      if (packet.sequence <= previousImpactSequence) return;
      this.impactSequences.set(sender.sessionId, packet.sequence);
      this.peerImpacts.set(sender.sessionId, Object.freeze({
        sessionId: sender.sessionId,
        vx: packet.vx,
        vy: packet.vy,
        receivedAt: this.now(),
      }));
      this.emit();
      return;
    }

    if (packet.kind === "object") {
      const previousObjectSequence = this.objectSequences.get(sender.sessionId) ?? -1;
      if (packet.sequence <= previousObjectSequence) return;
      this.objectSequences.set(sender.sessionId, packet.sequence);
      // 오브젝트별 최신 전이만 유지한다(동시접속 2명 기준이라 발신자는 상대 한 명뿐이다).
      // stateChangedAt은 수신 측 시계로 복원한다 — 송신 측 시계와의 오프셋에 흔들리지 않는다.
      this.objectStatesById.set(packet.objectId, Object.freeze({
        objectId: packet.objectId,
        stateKey: packet.stateKey,
        stateChangedAt: this.now() - packet.elapsedMs,
        senderSessionId: sender.sessionId,
      }));
      this.emit();
      return;
    }

    if (packet.kind === "fixtures") {
      const previousFixturesSequence = this.fixturesSequences.get(sender.sessionId) ?? -1;
      if (packet.sequence <= previousFixturesSequence) return;
      this.fixturesSequences.set(sender.sessionId, packet.sequence);
      // 목록 전체가 최신 상태다. 카탈로그 대조 살균까지 끝낸 요청만 스냅샷에 싣는다.
      this.peerFixturesBySession.set(sender.sessionId, studioPlacedRequestsFromWireItems(packet.fixtures));
      this.emit();
      return;
    }

    const previous = this.peers.get(sender.sessionId);
    if (previous && packet.sequence <= previous.sequence) return;
    if (packet.kind === "leave") {
      if (previous || this.peerReactions.has(sender.sessionId) || this.chatBubbles.has(sender.sessionId) || this.peerTypingStates.has(sender.sessionId) || this.peerImpacts.has(sender.sessionId) || this.peerFixturesBySession.has(sender.sessionId)) {
        if (previous) playStudioSfxSound("peer-leave", studioPeerSoundGain(this.self, previous.state));
        this.peers.delete(sender.sessionId);
        this.peerReactions.delete(sender.sessionId);
        this.reactionSequences.delete(sender.sessionId);
        this.chatSequences.delete(sender.sessionId);
        this.chatBubbles.delete(sender.sessionId);
        this.peerTypingStates.delete(sender.sessionId);
        this.peerImpacts.delete(sender.sessionId);
        this.impactSequences.delete(sender.sessionId);
        this.peerFixturesBySession.delete(sender.sessionId);
        this.fixturesSequences.delete(sender.sessionId);
        this.emit();
      }
      return;
    }
    // 타이핑 신호는 받은 시각 기준으로 신선도를 기록한다. 입력이 이어지는 동안은
    // 하트비트 패킷이 계속 갱신하고, 송신이 끊기면 스냅샷이 표시를 거둔다.
    if (packet.state.typing === true) {
      this.peerTypingExpiresAt.set(sender.sessionId, this.now() + STUDIO_PRESENCE_TYPING_STALE_MS);
    } else {
      this.peerTypingExpiresAt.delete(sender.sessionId);
    }
    this.peers.set(sender.sessionId, {
      participant: sender,
      state: packet.state,
      lastSeen: this.now(),
      sequence: packet.sequence,
    });
    // 입장은 첫 상태 패킷에서 한 번, 이모트는 바뀐 순간에만 소리를 낸다.
    if (!previous) playStudioSfxSound("peer-join", studioPeerSoundGain(this.self, packet.state));
    else if (packet.state.emote && packet.state.emote !== previous.state.emote) {
      playStudioSfxSound("emote", studioPeerSoundGain(this.self, packet.state));
    }
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  close(): void {
    if (this.closed) return;
    const packet = encodePacket({
      wire: STUDIO_VIRTUAL_SPACE_WIRE,
      ...(this.dependencies.worldScope ? { worldScope: this.dependencies.worldScope } : {}),
      kind: "leave",
      sequence: this.nextSequence(),
      at: this.now(),
    });
    if (packet) {
      for (const peer of this.port.getPeers().slice(0, STUDIO_VIRTUAL_SPACE_MAX_PARTICIPANTS - 1)) {
        if (peer.sessionId !== this.participant.sessionId) {
          this.port.send(peer.sessionId, packet);
        }
      }
    }
    this.closed = true;
    if (this.timer !== null) this.cancelInterval(this.timer);
    this.timer = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.peers.clear();
    this.peerReactions.clear();
    this.reactionSequences.clear();
    this.chatSequences.clear();
    this.chatBubbles.clear();
    this.peerTypingStates.clear();
    this.peerImpacts.clear();
    this.impactSequences.clear();
    this.objectSequences.clear();
    this.objectStatesById.clear();
    this.fixturesSequences.clear();
    this.peerFixturesBySession.clear();
    this.fixturesSentVersions.clear();
    this.localFixtureItems = Object.freeze([]);
    this.localFixturesVersion = 0;
    this.chatMessages = Object.freeze([]);
    this.selfReaction = null;
    this.bubbleExpiresAt = 0;
    this.listeners.clear();
  }
}
