import { isStudioCrewKey } from "../studio-virtual-space-crew-characters";
import type { StudioVirtualSpaceSnapshot } from "../studio-virtual-space-presence";
import { advanceOffice2dActor, createOffice2dActor, type Office2dActor } from "./office2d-actors";
import { resolveOffice2dPeerAppearance } from "./office2d-avatar-appearance";
import { OFFICE2D_CATEGORY, type Office2dPhysicsWorld } from "./office2d-physics";
import { office2dAccentFor, type Office2dCharacterKey } from "./office2d-sprite-catalog";
import { studioUserStatusLabel } from "./office2d-status";

const PEER_INTERPOLATION = 11;

/**
 * 원격 동료 프레즌스 스냅샷을 Office2d 물리 바디·보간 위치·외형 액세서리·말풍선·타이핑·리액션과 동기화한다.
 */
export function syncOffice2dRemotePeers(params: {
  readonly dt: number;
  readonly nowMs: number;
  readonly snapshot: StudioVirtualSpaceSnapshot;
  readonly language: "ko" | "en";
  readonly self: Office2dActor;
  readonly peers: Map<string, Office2dActor>;
  readonly seenReactions: Map<string, number>;
  readonly physics: Office2dPhysicsWorld;
  readonly avatarCharacter: (avatarIndex: number, identity: string) => Office2dCharacterKey;
  readonly showEmote: (actor: Office2dActor, kind: string, nowMs: number) => void;
}): void {
  const {
    dt,
    nowMs,
    snapshot,
    language,
    self,
    peers,
    seenReactions,
    physics,
    avatarCharacter,
    showEmote,
  } = params;
  const live = new Set<string>();
  for (const peer of snapshot.peers) {
    const sessionId = peer.participant.sessionId;
    live.add(sessionId);
    const defaultAccent = office2dAccentFor(sessionId);
    const peerLook = resolveOffice2dPeerAppearance(peer.state.appearance, defaultAccent);
    const resolvedCharacter: Office2dCharacterKey =
      peer.state.appearance?.skinKey && isStudioCrewKey(peer.state.appearance.skinKey)
        ? peer.state.appearance.skinKey
        : avatarCharacter(peer.state.avatarIndex, sessionId);

    let actor = peers.get(sessionId);
    if (!actor) {
      actor = createOffice2dActor({
        id: `peer:${sessionId}`,
        kind: "peer",
        character: resolvedCharacter,
        accent: peerLook.accent,
        name: peer.participant.displayName,
        x: peer.state.x,
        y: peer.state.y,
        facing: peer.state.facing,
        now: nowMs,
      });
      peers.set(sessionId, actor);
      if (!physics.getBody(actor.id)) {
        physics.addBody({
          id: actor.id,
          kind: "kinematic",
          shape: { type: "circle", radius: 11 },
          x: peer.state.x,
          y: peer.state.y,
          category: OFFICE2D_CATEGORY.actor,
        });
      }
    }
    actor.leavingAt = null;
    actor.name = peer.participant.displayName;
    actor.character = resolvedCharacter;
    actor.accent = peerLook.accent;
    actor.accessory = peerLook.accessory;
    const bubble = snapshot.chatBubbles.find((item) => item.sessionId === sessionId && item.expiresAt > nowMs);
    actor.bubble = bubble?.text ?? peer.state.bubble ?? null;
    actor.typing =
      peer.state.typing === true ||
      snapshot.peerTyping.some((item) => item.sessionId === sessionId && item.expiresAt > nowMs);
    actor.status = studioUserStatusLabel(peer.state.userStatus, peer.state.activity, language);
    const far = Math.hypot(peer.state.x - actor.x, peer.state.y - actor.y) > 320;
    const t = far ? 1 : 1 - Math.exp(-dt * PEER_INTERPOLATION);
    const nextX = actor.x + (peer.state.x - actor.x) * t;
    const nextY = actor.y + (peer.state.y - actor.y) * t;
    if (far) physics.teleport(actor.id, nextX, nextY);
    else physics.setKinematicTarget(actor.id, nextX, nextY);
    advanceOffice2dActor(actor, nextX, nextY, dt);
    if (!actor.moving) actor.facing = actor.seat ? actor.seat.facing : peer.state.facing;
    if (peer.state.emote && (!actor.emote || actor.emote.kind !== peer.state.emote)) {
      showEmote(actor, peer.state.emote, nowMs);
    }
  }
  for (const reaction of snapshot.peerReactions) {
    const key = `${reaction.sessionId}:${reaction.reaction}`;
    if (seenReactions.get(key) === reaction.expiresAt) continue;
    seenReactions.set(key, reaction.expiresAt);
    const actor = peers.get(reaction.sessionId);
    if (actor) showEmote(actor, reaction.reaction, nowMs);
  }
  for (const [sessionId, actor] of peers) {
    if (live.has(sessionId)) continue;
    if (actor.leavingAt === null) actor.leavingAt = nowMs;
    else if (nowMs - actor.leavingAt > 480) {
      peers.delete(sessionId);
      physics.removeBody(actor.id);
    }
  }
  for (const actor of [self, ...peers.values()]) {
    if (actor.emote && actor.emote.until <= nowMs) actor.emote = null;
    if (actor.gesture && (actor.gesture.until <= nowMs || actor.moving)) actor.gesture = null;
  }
}
