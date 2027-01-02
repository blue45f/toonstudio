import type {
  StudioLiveEnvelope,
  StudioLiveMessageKind,
  StudioLiveParticipant,
  StudioLivePayloadMap,
  StudioLiveVoiceDescriptionPayload,
  StudioLiveVoiceIcePayload,
  StudioLiveVoiceJoinPayload,
  StudioLiveVoiceLeavePayload,
  StudioLiveVoiceStatePayload,
} from "../studio-live-collaboration-protocol";
import { copyParticipant } from "../studio-live-room-values";
import {
  STUDIO_LIVE_VOICE_MAX_PARTICIPANTS,
  type StudioLiveVoiceEvent,
  type StudioLiveVoiceMember,
} from "./room-types";

export interface StudioLiveVoiceLaneHost {
  participant: StudioLiveParticipant;
  post: <K extends StudioLiveMessageKind>(
    kind: K,
    payload: StudioLivePayloadMap[K],
    targetSessionId?: string | null,
    sentAt?: number,
  ) => boolean;
}

export class StudioLiveVoiceLane {
  private readonly voiceListeners = new Set<(event: StudioLiveVoiceEvent) => void>();
  private readonly voiceMembers = new Map<string, StudioLiveVoiceMember>();

  constructor(private readonly host: StudioLiveVoiceLaneHost) {}

  subscribe(listener: (event: StudioLiveVoiceEvent) => void): () => void {
    this.voiceListeners.add(listener);
    return () => this.voiceListeners.delete(listener);
  }

  getMembers(): StudioLiveVoiceMember[] {
    return Array.from(this.voiceMembers.values(), (member) => ({
      ...member,
      participant: copyParticipant(member.participant),
    })).sort(
      (left, right) =>
        left.participant.displayName.localeCompare(right.participant.displayName, "ko-KR") ||
        left.participant.sessionId.localeCompare(right.participant.sessionId),
    );
  }

  join(payload: StudioLiveVoiceJoinPayload): boolean {
    if (this.host.participant.role === "viewer") return false;
    const current = this.voiceMembers.get(this.host.participant.sessionId);
    const alreadyJoined = current?.callId === payload.callId;
    const callSize = [...this.voiceMembers.values()].filter(
      (member) => member.callId === payload.callId,
    ).length;
    if (!alreadyJoined && callSize >= STUDIO_LIVE_VOICE_MAX_PARTICIPANTS) return false;
    this.voiceMembers.set(this.host.participant.sessionId, {
      participant: copyParticipant(this.host.participant),
      callId: payload.callId,
      muted: payload.muted,
    });
    this.emitPresence();
    // Install the optimistic local record before sending. A test transport or an in-process socket
    // adapter may invoke a rejection ACK synchronously; the control-plane rollback must be able to
    // find and remove this exact attempt. Server media signaling still remains gated by its ACK.
    if (!this.host.post("voice:join", payload)) {
      const optimistic = this.voiceMembers.get(this.host.participant.sessionId);
      if (optimistic?.callId === payload.callId) {
        if (current) this.voiceMembers.set(this.host.participant.sessionId, current);
        else this.voiceMembers.delete(this.host.participant.sessionId);
        this.emitPresence();
      }
      return false;
    }
    return this.voiceMembers.get(this.host.participant.sessionId)?.callId === payload.callId;
  }

  updateState(payload: StudioLiveVoiceStatePayload): boolean {
    if (this.host.participant.role === "viewer") return false;
    const current = this.voiceMembers.get(this.host.participant.sessionId);
    if (!current || current.callId !== payload.callId) return false;
    if (!this.host.post("voice:state", payload)) return false;
    this.voiceMembers.set(this.host.participant.sessionId, { ...current, muted: payload.muted });
    this.emitPresence();
    return true;
  }

  leave(payload: StudioLiveVoiceLeavePayload): boolean {
    const current = this.voiceMembers.get(this.host.participant.sessionId);
    if (!current || current.callId !== payload.callId) return false;
    if (!this.host.post("voice:leave", payload)) return false;
    this.voiceMembers.delete(this.host.participant.sessionId);
    this.emitPresence();
    return true;
  }

  sendDescription(targetSessionId: string, payload: StudioLiveVoiceDescriptionPayload): boolean {
    if (this.host.participant.role === "viewer") return false;
    if (targetSessionId === this.host.participant.sessionId) return false;
    const self = this.voiceMembers.get(this.host.participant.sessionId);
    const target = this.voiceMembers.get(targetSessionId);
    if (!self || !target || self.callId !== payload.callId || target.callId !== payload.callId) {
      return false;
    }
    return this.host.post("voice:description", payload, targetSessionId);
  }

  sendIce(targetSessionId: string, payload: StudioLiveVoiceIcePayload): boolean {
    if (this.host.participant.role === "viewer") return false;
    if (targetSessionId === this.host.participant.sessionId) return false;
    const self = this.voiceMembers.get(this.host.participant.sessionId);
    const target = this.voiceMembers.get(targetSessionId);
    if (!self || !target || self.callId !== payload.callId || target.callId !== payload.callId) {
      return false;
    }
    return this.host.post("voice:ice", payload, targetSessionId);
  }

  reannounceSelf(): void {
    const voice = this.voiceMembers.get(this.host.participant.sessionId);
    if (voice) this.host.post("voice:join", { callId: voice.callId, muted: voice.muted });
  }

  leaveSelfOnClose(): void {
    const voice = this.voiceMembers.get(this.host.participant.sessionId);
    if (voice) this.host.post("voice:leave", { callId: voice.callId });
  }

  handlePeerLeft(sessionId: string): void {
    const voiceMember = this.voiceMembers.get(sessionId);
    if (!voiceMember) return;
    this.voiceMembers.delete(sessionId);
    this.emit({
      type: "voice:left",
      participant: copyParticipant(voiceMember.participant),
      callId: voiceMember.callId,
    });
    this.emitPresence();
  }

  removeExpiredPeer(sessionId: string): void {
    const voiceMember = this.voiceMembers.get(sessionId);
    if (!voiceMember) return;
    this.voiceMembers.delete(sessionId);
    this.emit({
      type: "voice:left",
      participant: copyParticipant(voiceMember.participant),
      callId: voiceMember.callId,
    });
  }

  handleMessage(envelope: StudioLiveEnvelope): void {
    switch (envelope.kind) {
      case "voice:join": {
        if (envelope.sender.role === "viewer") return;
        const payload = envelope.payload as StudioLiveVoiceJoinPayload;
        const current = this.voiceMembers.get(envelope.sender.sessionId);
        const callSize = [...this.voiceMembers.values()].filter(
          (member) => member.callId === payload.callId,
        ).length;
        if (current?.callId !== payload.callId && callSize >= STUDIO_LIVE_VOICE_MAX_PARTICIPANTS) {
          return;
        }
        this.voiceMembers.set(envelope.sender.sessionId, {
          participant: copyParticipant(envelope.sender),
          callId: payload.callId,
          muted: payload.muted,
        });
        this.emit({
          type: "voice:joined",
          participant: copyParticipant(envelope.sender),
          callId: payload.callId,
          muted: payload.muted,
        });
        this.emitPresence();
        return;
      }
      case "voice:state": {
        if (envelope.sender.role === "viewer") return;
        const payload = envelope.payload as StudioLiveVoiceStatePayload;
        const current = this.voiceMembers.get(envelope.sender.sessionId);
        if (!current || current.callId !== payload.callId) return;
        this.voiceMembers.set(envelope.sender.sessionId, { ...current, muted: payload.muted });
        this.emit({
          type: "voice:state",
          participant: copyParticipant(envelope.sender),
          callId: payload.callId,
          muted: payload.muted,
        });
        this.emitPresence();
        return;
      }
      case "voice:leave": {
        const payload = envelope.payload as StudioLiveVoiceLeavePayload;
        const current = this.voiceMembers.get(envelope.sender.sessionId);
        if (!current || current.callId !== payload.callId) return;
        this.voiceMembers.delete(envelope.sender.sessionId);
        this.emit({
          type: "voice:left",
          participant: copyParticipant(envelope.sender),
          callId: payload.callId,
        });
        this.emitPresence();
        return;
      }
      case "voice:description": {
        if (envelope.sender.role === "viewer") return;
        const payload = envelope.payload as StudioLiveVoiceDescriptionPayload;
        const self = this.voiceMembers.get(this.host.participant.sessionId);
        const remote = this.voiceMembers.get(envelope.sender.sessionId);
        if (!self || !remote || self.callId !== payload.callId || remote.callId !== payload.callId) {
          return;
        }
        this.emit({
          type: "voice:description",
          participant: copyParticipant(envelope.sender),
          payload: { ...payload },
        });
        return;
      }
      case "voice:ice": {
        if (envelope.sender.role === "viewer") return;
        const payload = envelope.payload as StudioLiveVoiceIcePayload;
        const self = this.voiceMembers.get(this.host.participant.sessionId);
        const remote = this.voiceMembers.get(envelope.sender.sessionId);
        if (!self || !remote || self.callId !== payload.callId || remote.callId !== payload.callId) {
          return;
        }
        this.emit({
          type: "voice:ice",
          participant: copyParticipant(envelope.sender),
          payload: { ...payload },
        });
        return;
      }
      default:
        return;
    }
  }

  handleRemoved(callId: string, reason: "rejected" | "revoked" | "removed", message: string): void {
    const current = this.voiceMembers.get(this.host.participant.sessionId);
    if (!current || current.callId !== callId) return;
    this.voiceMembers.delete(this.host.participant.sessionId);
    this.emitPresence();
    this.emit({ type: "voice:self-left", callId, reason, message });
  }

  handleDisconnect(): void {
    let changed = false;
    for (const [sessionId, member] of this.voiceMembers) {
      if (sessionId === this.host.participant.sessionId) continue;
      this.voiceMembers.delete(sessionId);
      this.emit({
        type: "voice:left",
        participant: copyParticipant(member.participant),
        callId: member.callId,
      });
      changed = true;
    }
    if (changed) this.emitPresence();
  }

  handleRevoked(message?: string): void {
    this.voiceMembers.clear();
    this.emitPresence();
    this.emit({ type: "terminal", reason: "revoked", message });
  }

  closeTerminal(): void {
    this.emit({ type: "terminal", reason: "closed" });
    this.voiceMembers.clear();
    this.voiceListeners.clear();
  }

  emitPresence(): void {
    this.emit({ type: "presence", members: this.getMembers() });
  }

  private emit(event: StudioLiveVoiceEvent): void {
    for (const listener of this.voiceListeners) {
      try {
        listener(event);
      } catch {
        // One voice controller cannot interrupt room cleanup or other subscribers.
      }
    }
  }
}
