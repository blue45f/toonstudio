import { decodeStudioCrdtBinaryEnvelope,
  STUDIO_CRDT_BINARY_HEADER_BYTES,
  STUDIO_CRDT_BINARY_SYNC_MAX_BYTES,
  STUDIO_CRDT_BINARY_SYNC_MAX_FRAGMENTS,
  copyStudioCrdtBinaryBytes,
  reassembleStudioCrdtBinarySyncEnvelope } from "@toonstudio/contracts/studio-crdt-binary-envelope";
import type { ProjectSpaceIdentitySocketData } from "./studio-project-space-identity-adapter";
import { encodedBase64, decodedBinaryEnvelope } from "./studio-live-crdt-wire-schema";
import { StudioBg3dReaderCapabilitiesSchema } from "./studio-bg3d-reader-capability";
import { z } from "zod";
import { StudioScopedWriteContextSchema } from "@toonstudio/contracts/studio-scoped-write";
import { STUDIO_ACOUSTIC_RESOURCE_PREFIX } from "@toonstudio/studio-project-model/world-acoustic";

import {
  verifyStudioLiveAdmissionTicket,
  type VerifiedSessionToken,
} from "../../server/session";
import { isSessionAllowed } from "../../server/user-lifecycle";

import { STUDIO_CRDT_UPDATE_MAX_BYTES } from "./studio-crdt.repository";
import { STUDIO_CRDT_STATE_VECTOR_MAX_BYTES } from "./studio-crdt.service";
import { StudioLiveGesturePreviewPayloadSchema } from "./studio-live-gesture-preview";

import type { CreatorCollaborationViewerRole } from "./creator-collaboration.policy";
import type { Namespace, Socket } from "socket.io";

export const STUDIO_LIVE_INTER_SERVER_RELAY_EVENT = "studio:internal:peer-relay:v1";
export const STUDIO_LIVE_GESTURE_PREVIEW_SOCKET_EVENT = "studio:gesture:preview" as const;
const STUDIO_LIVE_SIGNAL_SDP_MAX_LENGTH = 48 * 1_024;
const STUDIO_LIVE_SIGNAL_CANDIDATE_MAX_LENGTH = 8 * 1_024;

const isControlCharacterCode = (codePoint: number): boolean =>
  codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f);

const noControlCharacters = (value: string): boolean => {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (isControlCharacterCode(codePoint)) return false;
  }
  return true;
};

const noControlCharactersExceptSdpLineEndings = (value: string): boolean => {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint === 0x0a || codePoint === 0x0d) continue;
    if (isControlCharacterCode(codePoint)) return false;
  }
  return true;
};

const isNonBlankString = (value: string): boolean => value.trim().length > 0;

const fitsSignalStringByteContract = (value: string, maximumBytes: number): boolean => {
  if (Buffer.byteLength(value, "utf8") > maximumBytes) return false;
  const serialized = JSON.stringify(value);
  return Buffer.byteLength(serialized, "utf8") - 2 <= maximumBytes;
};

const boundedIdentifier = (maximum: number) =>
  z
    .string()
    .min(1)
    .max(maximum)
    .refine((value) => value === value.trim(), "identifier must be canonical")
    .refine(noControlCharacters, "control characters are not allowed");

const WorkIdSchema = boundedIdentifier(160);
const ClientInstanceIdSchema = boundedIdentifier(80);
const PageIdSchema = boundedIdentifier(160);
const ResourceIdSchema = boundedIdentifier(200).refine((value) => !value.startsWith(STUDIO_ACOUSTIC_RESOURCE_PREFIX), "server-reserved acoustic resource");
const ConnectionIdSchema = boundedIdentifier(128);
const ScreenShareIdSchema = boundedIdentifier(160);
const ScreenShareLabelSchema = boundedIdentifier(80);
const VoiceCallIdSchema = boundedIdentifier(160);
export const StudioLiveLockRequestIdSchema = z.uuid();
export const STUDIO_LIVE_LOCK_PROTOCOL_VERSION = 2 as const;
export const STUDIO_LIVE_LOCK_REVISION_VERSION = 1 as const;

// v8부터 stroke v6 engine program을 받으며 이전 wire의 재료 획 누락을 거절한다. base64-v4 인코딩은 유지한다.
export const STUDIO_CRDT_PROTOCOL_VERSION = 8 as const;
export const STUDIO_CRDT_BINARY_WIRE_VERSION = 1 as const;
export const STUDIO_CRDT_BINARY_WIRE_FORMAT = "binary-v1" as const;
export const STUDIO_CRDT_LEGACY_WIRE_FORMAT = "base64-v4" as const;
export const STUDIO_CRDT_SUPPORTED_WIRE_FORMATS = [
  STUDIO_CRDT_BINARY_WIRE_FORMAT,
  STUDIO_CRDT_LEGACY_WIRE_FORMAT,
] as const;
export const STUDIO_LIVE_CRDT_WIRE_SELECT_EVENT = "studio:crdt:wire:select" as const;
export const STUDIO_LIVE_CRDT_BINARY_SYNC_EVENT = "studio:crdt:sync:binary:v1" as const;
export const STUDIO_LIVE_CRDT_BINARY_UPDATE_EVENT = "studio:crdt:update:binary:v1" as const;
export const STUDIO_LIVE_CRDT_BINARY_REMOTE_EVENT = "studio:crdt:remote:binary:v1" as const;
export const STUDIO_LIVE_OP_SUBMIT_EVENT = "studio:op:submit" as const;
export const STUDIO_LIVE_OP_BROADCAST_EVENT = "studio:op:broadcast" as const;
export const STUDIO_LIVE_OP_SYNC_EVENT = "studio:op:sync" as const;
const StudioCrdtProtocolVersionSchema = z.literal(STUDIO_CRDT_PROTOCOL_VERSION);
const StudioCrdtBinaryWireVersionSchema = z.literal(STUDIO_CRDT_BINARY_WIRE_VERSION);
const StudioCrdtBinaryWireFormatSchema = z.literal(STUDIO_CRDT_BINARY_WIRE_FORMAT);
const StudioCrdtRequestIdSchema = boundedIdentifier(160);
const StudioCrdtUpdateIdSchema = z.uuid();
export const StudioLiveCrdtWireSelectionEpochSchema = z.uuid();
export const StudioLiveJoinSchema = z
  .object({
    workId: WorkIdSchema, readerCapabilities: StudioBg3dReaderCapabilitiesSchema.optional(),
    clientInstanceId: ClientInstanceIdSchema,
  })
  .strict();

export const StudioLivePresenceSchema = z
  .object({
    workId: WorkIdSchema,
    state: z.enum(["active", "idle", "away"]),
    pageId: PageIdSchema.nullable().optional(),
    tool: boundedIdentifier(48).nullable().optional(),
  })
  .strict();

export const StudioLiveCursorSchema = z
  .object({
    workId: WorkIdSchema,
    pageId: PageIdSchema.nullable(),
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
    tool: boundedIdentifier(48).nullable().optional(),
    drawing: z.boolean().optional(),
    strokeColor: z.string().max(64).optional(),
    strokeWidth: z.number().finite().min(0).max(1000).optional(),
    strokeOpacity: z.number().finite().min(0).max(1).optional(),
    points: z.array(z.number().finite()).max(1024).optional(),
  })
  .strict();

export const StudioLiveGesturePreviewSchema = z
  .object({
    workId: WorkIdSchema,
    preview: StudioLiveGesturePreviewPayloadSchema,
  })
  .strict();

export const StudioLiveLockRequestSchema = z
  .object({
    workId: WorkIdSchema,
    resourceId: ResourceIdSchema,
    // Explicit opt-in keeps v1 clients on their stable-lease behavior while API nodes roll out.
    protocolVersion: z.literal(STUDIO_LIVE_LOCK_PROTOCOL_VERSION).optional(),
    // Optional during the rolling upgrade. New clients send a UUID and the server echoes the same
    // value from every acquired/denied/revoked decision; older clients receive a server UUID.
    requestId: StudioLiveLockRequestIdSchema.optional(),
    // v2 renewal fence. A delayed heartbeat may only rotate the exact lease it observed; it must
    // never recreate a lease that a newer release already removed.
    renewLeaseId: boundedIdentifier(80).optional(),
    leaseMs: z.number().int().min(5_000).max(30_000).default(15_000),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.renewLeaseId !== undefined &&
      value.protocolVersion !== STUDIO_LIVE_LOCK_PROTOCOL_VERSION
    ) {
      context.addIssue({
        code: "custom",
        path: ["protocolVersion"],
        message: "renewLeaseId requires lock protocol v2",
      });
    }
    if (
      value.protocolVersion === STUDIO_LIVE_LOCK_PROTOCOL_VERSION &&
      value.requestId === undefined
    ) {
      context.addIssue({
        code: "custom",
        path: ["requestId"],
        message: "lock protocol v2 requires request correlation",
      });
    }
  });

export const StudioLiveLockReleaseSchema = z
  .object({
    workId: WorkIdSchema,
    resourceId: ResourceIdSchema,
    leaseId: boundedIdentifier(80),
    // Optional for one rolling-deploy window. v2 clients send a UUID and v2 servers echo it from
    // success and failure ACKs; v1 clients continue to receive a server-generated correlation id.
    requestId: StudioLiveLockRequestIdSchema.optional(),
  })
  .strict();

export const StudioLiveScreenStateSchema = z
  .object({
    workId: WorkIdSchema,
    sharing: z.boolean(),
  })
  .strict();

export const StudioLiveScreenAccessSchema = z
  .object({
    workId: WorkIdSchema,
    targetConnectionId: ConnectionIdSchema,
    shareId: ScreenShareIdSchema,
    decision: z.enum(["approved", "rejected", "ended"]),
  })
  .strict();

export const StudioLiveScreenAnnounceSchema = z
  .object({
    workId: WorkIdSchema,
    shareId: ScreenShareIdSchema,
    label: ScreenShareLabelSchema,
  })
  .strict();

export const StudioLiveScreenRequestSchema = z
  .object({
    workId: WorkIdSchema,
    targetConnectionId: ConnectionIdSchema,
    shareId: ScreenShareIdSchema,
  })
  .strict();

export const StudioLiveScreenStopSchema = z
  .object({
    workId: WorkIdSchema,
    shareId: ScreenShareIdSchema,
  })
  .strict();

export const StudioLiveVoiceJoinSchema = z
  .object({
    workId: WorkIdSchema,
    callId: VoiceCallIdSchema,
    muted: z.boolean(),
  })
  .strict();

export const StudioLiveVoiceStateSchema = StudioLiveVoiceJoinSchema;

export const StudioLiveVoiceLeaveSchema = z
  .object({
    workId: WorkIdSchema,
    callId: VoiceCallIdSchema,
  })
  .strict();

// Mirrors STUDIO_LIVE_CHAT_TEXT_MAX_LENGTH in the browser protocol module.
const STUDIO_LIVE_CHAT_TEXT_MAX_LENGTH = 500;

export const StudioLiveChatSchema = z
  .object({
    workId: WorkIdSchema,
    messageId: boundedIdentifier(160),
    text: z
      .string()
      .trim()
      .min(1)
      .max(STUDIO_LIVE_CHAT_TEXT_MAX_LENGTH)
      .refine(noControlCharacters, "control characters are not allowed"),
  })
  .strict();

const StudioLiveSessionDescriptionSchema = z
  .object({
    type: z.enum(["offer", "answer"]),
    sdp: z
      .string()
      .min(1)
      .max(STUDIO_LIVE_SIGNAL_SDP_MAX_LENGTH)
      .refine(
        (value) => fitsSignalStringByteContract(value, STUDIO_LIVE_SIGNAL_SDP_MAX_LENGTH),
        "SDP exceeds the byte budget"
      )
      .refine(isNonBlankString, "SDP must not be blank")
      .refine(
        noControlCharactersExceptSdpLineEndings,
        "SDP control characters other than CR/LF are not allowed"
      ),
  })
  .strict();

const StudioLiveIceCandidateSchema = z
  .object({
    candidate: z
      .string()
      .min(1)
      .max(STUDIO_LIVE_SIGNAL_CANDIDATE_MAX_LENGTH)
      .refine(
        (value) => fitsSignalStringByteContract(value, STUDIO_LIVE_SIGNAL_CANDIDATE_MAX_LENGTH),
        "ICE candidate exceeds the byte budget"
      )
      .refine(isNonBlankString, "ICE candidate must not be blank")
      .refine(noControlCharacters, "ICE candidate control characters are not allowed"),
    sdpMid: z
      .string()
      .max(128)
      .refine(noControlCharacters, "ICE sdpMid control characters are not allowed")
      .nullable()
      .optional(),
    sdpMLineIndex: z.number().int().min(0).max(65_535).nullable().optional(),
    usernameFragment: z
      .string()
      .max(256)
      .refine(noControlCharacters, "ICE username fragment control characters are not allowed")
      .nullable()
      .optional(),
  })
  .strict();

export const StudioLiveSignalSchema = z.discriminatedUnion("kind", [
  z
    .object({
      workId: WorkIdSchema,
      targetConnectionId: ConnectionIdSchema,
      shareId: ScreenShareIdSchema,
      kind: z.literal("description"),
      description: StudioLiveSessionDescriptionSchema,
    })
    .strict(),
  z
    .object({
      workId: WorkIdSchema,
      targetConnectionId: ConnectionIdSchema,
      shareId: ScreenShareIdSchema,
      kind: z.literal("candidate"),
      candidate: StudioLiveIceCandidateSchema,
    })
    .strict(),
  z
    .object({
      workId: WorkIdSchema,
      targetConnectionId: ConnectionIdSchema,
      shareId: ScreenShareIdSchema,
      kind: z.literal("bye"),
    })
    .strict(),
]);

/** Wire tag of the web direct lane whose packets the direct relay carries verbatim. */
const STUDIO_LIVE_DIRECT_WIRE = "studio-direct-v1";
export const STUDIO_LIVE_DIRECT_PACKET_MAX_BYTES = 64 * 1024;

const StudioLiveDirectPacketSchema = z
  .string()
  .min(1)
  .max(STUDIO_LIVE_DIRECT_PACKET_MAX_BYTES)
  .refine(
    (value) => fitsSignalStringByteContract(value, STUDIO_LIVE_DIRECT_PACKET_MAX_BYTES),
    "Direct packet exceeds the byte budget"
  )
  .refine(noControlCharacters, "Direct packet control characters are not allowed")
  .refine((value) => {
    // The packet must be a well-formed studio-direct packet. The receiving
    // client re-validates it against its own work id before delivering it,
    // so this gateway check is shape-only defense in depth.
    try {
      const packet = JSON.parse(value) as unknown;
      if (typeof packet !== "object" || packet === null || Array.isArray(packet)) {
        return false;
      }
      const record = packet as Record<string, unknown>;
      return (
        record.wire === STUDIO_LIVE_DIRECT_WIRE &&
        typeof record.workId === "string" &&
        typeof record.payload === "string"
      );
    } catch {
      return false;
    }
  }, "Direct packet is not a studio-direct packet");

/**
 * Targeted relay for direct-lane packets whose sender's RTC mesh could not
 * reach the target (STUN-only ICE). The gateway never interprets the packet
 * beyond its envelope shape; membership authorization happens in the handler.
 */
export const StudioLiveDirectRelaySchema = z
  .object({
    workId: WorkIdSchema,
    targetConnectionId: ConnectionIdSchema,
    packet: StudioLiveDirectPacketSchema,
  })
  .strict()
  .superRefine((value, context) => {
    try {
      const packet = JSON.parse(value.packet) as Record<string, unknown>;
      if (packet.workId !== value.workId) {
        context.addIssue({
          code: "custom",
          path: ["packet"],
          message: "Direct packet work id does not match the relay work id",
        });
      }
    } catch {
      // Structural validity is already enforced by the packet schema.
    }
  });

export const StudioLiveVoiceSignalSchema = z.discriminatedUnion("kind", [
  z
    .object({
      workId: WorkIdSchema,
      targetConnectionId: ConnectionIdSchema,
      callId: VoiceCallIdSchema,
      kind: z.literal("description"),
      description: StudioLiveSessionDescriptionSchema,
    })
    .strict(),
  z
    .object({
      workId: WorkIdSchema,
      targetConnectionId: ConnectionIdSchema,
      callId: VoiceCallIdSchema,
      kind: z.literal("candidate"),
      candidate: StudioLiveIceCandidateSchema,
    })
    .strict(),
]);

export const StudioLiveVoiceMemberSchema = z
  .object({
    connectionId: ConnectionIdSchema,
    callId: VoiceCallIdSchema,
    muted: z.boolean(),
  })
  .strict();

/**
 * Adapter-visible metadata for one active screen-share lifecycle. The media stream and access
 * grants remain peer-to-peer and are never stored here; this record only lets a late joiner
 * discover the same bounded public announcement that existing room members already received.
 */
export const StudioLiveActiveScreenShareSchema = z
  .object({
    connectionId: ConnectionIdSchema,
    shareId: ScreenShareIdSchema,
    label: ScreenShareLabelSchema,
  })
  .strict();

export const StudioLivePublicParticipantSchema = z
  .object({
    connectionId: ConnectionIdSchema,
    clientInstanceId: ClientInstanceIdSchema,
    name: boundedIdentifier(80),
    role: z.enum(["owner", "admin", "editor", "commenter", "viewer"]),
    capabilities: z
      .object({
        view: z.literal(true),
        comment: z.boolean(),
        edit: z.boolean(),
        manageMembers: z.boolean(),
      })
      .strict(),
    state: z.enum(["active", "idle", "away"]),
    pageId: PageIdSchema.nullable(),
    tool: boundedIdentifier(48).nullable(),
    sharingScreen: z.boolean(),
    joinedAt: z.string().max(64).pipe(z.iso.datetime({ offset: true })),
    updatedAt: z.string().max(64).pipe(z.iso.datetime({ offset: true })),
  })
  .strict();

export const StudioLiveInterServerRelayEventSchema = z.union([
  z
    .object({
      type: z.literal("screen-request"),
      shareId: ScreenShareIdSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("screen-access"),
      shareId: ScreenShareIdSchema,
      decision: z.enum(["approved", "rejected", "ended"]),
    })
    .strict(),
  z
    .object({
      type: z.literal("signal"),
      signalId: z.uuid(),
      shareId: ScreenShareIdSchema,
      kind: z.literal("description"),
      description: StudioLiveSessionDescriptionSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("signal"),
      signalId: z.uuid(),
      shareId: ScreenShareIdSchema,
      kind: z.literal("candidate"),
      candidate: StudioLiveIceCandidateSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("signal"),
      signalId: z.uuid(),
      shareId: ScreenShareIdSchema,
      kind: z.literal("bye"),
    })
    .strict(),
  z
    .object({
      type: z.literal("voice-signal"),
      signalId: z.uuid(),
      callId: VoiceCallIdSchema,
      kind: z.literal("description"),
      description: StudioLiveSessionDescriptionSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("voice-signal"),
      signalId: z.uuid(),
      callId: VoiceCallIdSchema,
      kind: z.literal("candidate"),
      candidate: StudioLiveIceCandidateSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("direct-relay"),
      relayId: z.uuid(),
      packet: StudioLiveDirectPacketSchema,
    })
    .strict(),
]);

export const StudioLiveInterServerRelayRequestSchema = z
  .object({
    workId: WorkIdSchema,
    targetConnectionId: ConnectionIdSchema,
    deadlineAt: z.number().int().safe(),
    sender: StudioLivePublicParticipantSchema,
    relay: StudioLiveInterServerRelayEventSchema,
  })
  .strict();

export const StudioLiveInterServerRelayResponseSchema = z
  .object({ delivered: z.boolean() })
  .strict();

export const StudioLiveCrdtSyncSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    workId: WorkIdSchema, readerCapabilities: StudioBg3dReaderCapabilitiesSchema.optional(),
    requestId: StudioCrdtRequestIdSchema,
    stateVector: encodedBase64(STUDIO_CRDT_STATE_VECTOR_MAX_BYTES),
  })
  .strict();

export const StudioLiveCrdtUpdateSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    workId: WorkIdSchema, readerCapabilities: StudioBg3dReaderCapabilitiesSchema.optional(),
    updateId: StudioCrdtUpdateIdSchema,
    clientSequence: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    update: encodedBase64(STUDIO_CRDT_UPDATE_MAX_BYTES), writeContext: StudioScopedWriteContextSchema.optional(),
  })
  .strict();

const StudioCrdtServerSequenceSchema = z
  .string()
  .min(1)
  .max(32)
  .regex(/^(?:0|[1-9][0-9]*)$/u);

export const StudioLiveCrdtBinarySelectSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    wireVersion: StudioCrdtBinaryWireVersionSchema,
    workId: WorkIdSchema, readerCapabilities: StudioBg3dReaderCapabilitiesSchema.optional(),
    format: StudioCrdtBinaryWireFormatSchema,
    selectionEpoch: StudioLiveCrdtWireSelectionEpochSchema,
  })
  .strict();

export const StudioLiveCrdtBinarySelectionSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    wireVersion: StudioCrdtBinaryWireVersionSchema,
    workId: WorkIdSchema,
    format: StudioCrdtBinaryWireFormatSchema,
    selectionEpoch: StudioLiveCrdtWireSelectionEpochSchema,
    selected: z.literal(true),
  })
  .strict();

export const StudioLiveCrdtBinarySyncSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    wireVersion: StudioCrdtBinaryWireVersionSchema,
    workId: WorkIdSchema, readerCapabilities: StudioBg3dReaderCapabilitiesSchema.optional(),
    requestId: StudioCrdtRequestIdSchema,
    stateVector: decodedBinaryEnvelope("state-vector"),
  })
  .strict();

export const StudioLiveCrdtBinaryUpdateSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    wireVersion: StudioCrdtBinaryWireVersionSchema,
    workId: WorkIdSchema, readerCapabilities: StudioBg3dReaderCapabilitiesSchema.optional(),
    updateId: StudioCrdtUpdateIdSchema,
    clientSequence: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    update: decodedBinaryEnvelope("update"), writeContext: StudioScopedWriteContextSchema.optional(),
  })
  .strict();

export const StudioLiveCrdtBinarySyncResultSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    wireVersion: StudioCrdtBinaryWireVersionSchema,
    workId: WorkIdSchema,
    requestId: StudioCrdtRequestIdSchema,
    transferId: z.uuid(),
    fragments: z.array(z.unknown()).min(1).max(STUDIO_CRDT_BINARY_SYNC_MAX_FRAGMENTS),
    fragmentCount: z.number().int().min(1).max(STUDIO_CRDT_BINARY_SYNC_MAX_FRAGMENTS),
    wireBytes: z
      .number()
      .int()
      .min(STUDIO_CRDT_BINARY_HEADER_BYTES + 1)
      .max(STUDIO_CRDT_BINARY_SYNC_MAX_BYTES + STUDIO_CRDT_BINARY_HEADER_BYTES),
    totalBytes: z.number().int().min(1).max(STUDIO_CRDT_BINARY_SYNC_MAX_BYTES),
    serverStateVector: z.unknown(),
    serverSequence: StudioCrdtServerSequenceSchema,
    requiredReaderCapabilities: StudioBg3dReaderCapabilitiesSchema.optional(),
  })
  .strict()
  .transform((value, context) => {
    if (value.fragmentCount !== value.fragments.length) {
      context.addIssue({
        code: "custom",
        path: ["fragmentCount"],
        message: "CRDT sync fragment count does not match its outer metadata",
      });
      return z.NEVER;
    }

    let fragments: Uint8Array[];
    let diff: Uint8Array;
    try {
      fragments = value.fragments.map((fragment) =>
        copyStudioCrdtBinaryBytes(fragment)
      );
      const envelope = reassembleStudioCrdtBinarySyncEnvelope(
        fragments,
        value.wireBytes
      );
      diff = decodeStudioCrdtBinaryEnvelope(envelope, "sync-diff").bytes;
    } catch (error) {
      context.addIssue({
        code: "custom",
        path: ["fragments"],
        message:
          error instanceof Error
            ? error.message
            : "invalid fragmented CRDT sync envelope",
      });
      return z.NEVER;
    }
    if (diff.byteLength !== value.totalBytes) {
      context.addIssue({
        code: "custom",
        path: ["totalBytes"],
        message: "CRDT sync decoded bytes do not match their outer metadata",
      });
      return z.NEVER;
    }

    let serverStateVector: Uint8Array;
    try {
      serverStateVector = decodeStudioCrdtBinaryEnvelope(
        value.serverStateVector,
        "state-vector"
      ).bytes;
    } catch (error) {
      context.addIssue({
        code: "custom",
        path: ["serverStateVector"],
        message:
          error instanceof Error
            ? error.message
            : "invalid CRDT server state-vector envelope",
      });
      return z.NEVER;
    }

    return {
      ...value,
      fragments,
      diff,
      serverStateVector,
    };
  });

export const StudioLiveCrdtBinaryUpdateAckSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    wireVersion: StudioCrdtBinaryWireVersionSchema,
    workId: WorkIdSchema,
    updateId: StudioCrdtUpdateIdSchema,
    serverSequence: StudioCrdtServerSequenceSchema,
    requiredReaderCapabilities: StudioBg3dReaderCapabilitiesSchema.optional(),
    duplicate: z.boolean(),
  })
  .strict();

export const StudioLiveCrdtBinaryRemoteUpdateSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    wireVersion: StudioCrdtBinaryWireVersionSchema,
    workId: WorkIdSchema,
    updateId: StudioCrdtUpdateIdSchema,
    serverSequence: StudioCrdtServerSequenceSchema,
    requiredReaderCapabilities: StudioBg3dReaderCapabilitiesSchema.optional(),
    update: decodedBinaryEnvelope("update"),
  })
  .strict();

// ---------------------------------------------------------------------------
// op 채널 병행 계약 (HOST_INSERTION_SPEC 2절) — studio:op:submit / broadcast / sync.
// 와이어 형태는 웹 코어 stroke-merge-types.ts와 구조가 같고, 서버 강제 본체는
// studio-live-op.ts(방·FIFO·스냅샷 opId 계약)·게이트웨이 핸들러다.
// ---------------------------------------------------------------------------

const StudioLiveOpIdSchema = boundedIdentifier(200).refine(
  (value) => /^[^:]+:[1-9][0-9]*$/u.test(value),
  "opId must be `${actorId}:${counter}`"
);
const StudioLiveOpActorIdSchema = boundedIdentifier(120);
const StudioLiveOpStrokeIdSchema = boundedIdentifier(160);
const StudioLiveOpSeqSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const StudioLiveOpFiniteNumber = z.number().finite();

const StudioLiveOpTransformSchema = z
  .object({
    dx: StudioLiveOpFiniteNumber,
    dy: StudioLiveOpFiniteNumber,
    scale: StudioLiveOpFiniteNumber,
    rotation: StudioLiveOpFiniteNumber,
  })
  .strict();

const StudioLiveOpDrawPayloadSchema = z
  .object({
    version: z.literal(1),
    type: z.literal("draw"),
    kind: boundedIdentifier(80),
    mode: z.enum(["pen", "eraser"]),
    stroke: z.string().min(1).max(200),
    strokeWidth: StudioLiveOpFiniteNumber,
    opacity: StudioLiveOpFiniteNumber.optional(),
    blendMode: z.string().min(1).max(80).optional(),
    points: z.array(StudioLiveOpFiniteNumber).max(100_000),
    pressures: z.array(StudioLiveOpFiniteNumber).max(100_000).optional(),
    transform: StudioLiveOpTransformSchema.optional(),
  })
  .strict();

const StudioLiveOpPropsPatchSchema = z
  .object({
    // 값 타입은 코어 StrokePropsPatch(키→string|number)와 동일하게 둔다.
    // 키별 의미 타입(strokeWidth는 숫자 등)은 페이로드 해석이 강제하며,
    // 와이어 스키마가 더 좁으면 코어 타입과의 구조적 호환이 깨진다.
    set: z
      .object({
        stroke: z.union([z.string().min(1).max(200), StudioLiveOpFiniteNumber]).optional(),
        strokeWidth: z
          .union([z.string().min(1).max(200), StudioLiveOpFiniteNumber])
          .optional(),
        opacity: z.union([z.string().min(1).max(200), StudioLiveOpFiniteNumber]).optional(),
        blendMode: z.union([z.string().min(1).max(200), StudioLiveOpFiniteNumber]).optional(),
      })
      .strict(),
    unset: z
      .array(z.enum(["stroke", "strokeWidth", "opacity", "blendMode"]))
      .max(4),
  })
  .strict();

const StudioLiveOpBodySchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("add"),
      stroke: z
        .object({
          id: StudioLiveOpStrokeIdSchema,
          pageId: PageIdSchema,
          layerId: boundedIdentifier(160),
          payload: StudioLiveOpDrawPayloadSchema,
        })
        .strict(),
      beforeStrokeId: StudioLiveOpStrokeIdSchema.nullable().optional(),
    })
    .strict(),
  z.object({ kind: z.literal("remove"), strokeId: StudioLiveOpStrokeIdSchema }).strict(),
  z.object({ kind: z.literal("restore"), strokeId: StudioLiveOpStrokeIdSchema }).strict(),
  z
    .object({
      kind: z.literal("transform"),
      strokeId: StudioLiveOpStrokeIdSchema,
      transform: StudioLiveOpTransformSchema,
      prev: StudioLiveOpTransformSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("setProps"),
      strokeId: StudioLiveOpStrokeIdSchema,
      patch: StudioLiveOpPropsPatchSchema,
      prev: StudioLiveOpPropsPatchSchema,
    })
    .strict(),
]);

export const StudioLiveOpSchema = z
  .object({
    opId: StudioLiveOpIdSchema,
    actorId: StudioLiveOpActorIdSchema,
    lamport: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    baseSeq: StudioLiveOpSeqSchema,
    body: StudioLiveOpBodySchema,
  })
  .strict()
  .refine((value) => value.opId.startsWith(`${value.actorId}:`), {
    path: ["opId"],
    message: "opId prefix must equal actorId",
  });

export const StudioLiveOpSequencedSchema = StudioLiveOpSchema.and(
  z.object({ seq: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) })
);

export const StudioLiveOpSubmitSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    workId: WorkIdSchema,
    op: StudioLiveOpSchema, writeContext: StudioScopedWriteContextSchema.optional(),
  })
  .strict();

export const StudioLiveOpSyncSchema = z
  .object({
    protocolVersion: StudioCrdtProtocolVersionSchema,
    workId: WorkIdSchema,
    fromSeq: StudioLiveOpSeqSchema,
  })
  .strict();

export const StudioLiveOpSubmitAckSchema = z
  .object({
    workId: WorkIdSchema,
    opId: StudioLiveOpIdSchema,
    seq: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    duplicate: z.boolean(),
  })
  .strict();

export const StudioLiveOpBroadcastSchema = z
  .object({
    workId: WorkIdSchema,
    op: StudioLiveOpSequencedSchema,
  })
  .strict();

const StudioLiveOpSnapshotStateSchema = z
  .object({
    strokes: z
      .array(
        z
          .object({
            id: StudioLiveOpStrokeIdSchema,
            pageId: z.string().max(160),
            layerId: z.string().max(160),
            payload: StudioLiveOpDrawPayloadSchema,
            deleted: z.boolean(),
            placeholder: z.boolean(),
            createdBy: z.string().min(1).max(120),
          })
          .strict()
      )
      .max(100_000),
    order: z
      .array(z.tuple([z.string().max(400), z.array(StudioLiveOpStrokeIdSchema).max(100_000)]))
      .max(10_000),
  })
  .strict();

export const StudioLiveOpSnapshotSchema = z
  .object({
    seq: StudioLiveOpSeqSchema,
    state: StudioLiveOpSnapshotStateSchema,
    opIds: z.array(StudioLiveOpIdSchema).max(100_000),
    opIdDigest: z.string().regex(/^[0-9a-f]{8}$/u),
  })
  .strict()
  .refine((value) => value.opIds.length <= value.seq, {
    path: ["opIds"],
    message: "snapshot opIds cannot exceed snapshot seq",
  });

export const StudioLiveOpSyncResultSchema = z
  .object({
    workId: WorkIdSchema,
    fromSeq: StudioLiveOpSeqSchema,
    lastSeq: StudioLiveOpSeqSchema,
    snapshot: StudioLiveOpSnapshotSchema.optional(),
    ops: z.array(StudioLiveOpSequencedSchema).max(100_000),
  })
  .strict();

export type StudioLiveJoinInput = z.infer<typeof StudioLiveJoinSchema>;
export type StudioLivePresenceInput = z.infer<typeof StudioLivePresenceSchema>;
export type StudioLiveCursorInput = z.infer<typeof StudioLiveCursorSchema>;
export type StudioLiveGesturePreviewInput = z.infer<
  typeof StudioLiveGesturePreviewSchema
>;
export type StudioLiveLockRequestInput = z.infer<typeof StudioLiveLockRequestSchema>;
export type StudioLiveLockReleaseInput = z.infer<typeof StudioLiveLockReleaseSchema>;
export type StudioLiveScreenStateInput = z.infer<typeof StudioLiveScreenStateSchema>;
export type StudioLiveScreenAccessInput = z.infer<typeof StudioLiveScreenAccessSchema>;
export type StudioLiveScreenAnnounceInput = z.infer<typeof StudioLiveScreenAnnounceSchema>;
export type StudioLiveScreenRequestInput = z.infer<typeof StudioLiveScreenRequestSchema>;
export type StudioLiveScreenStopInput = z.infer<typeof StudioLiveScreenStopSchema>;
export type StudioLiveChatInput = z.infer<typeof StudioLiveChatSchema>;
export type StudioLiveSignalInput = z.infer<typeof StudioLiveSignalSchema>;
export type StudioLiveDirectRelayInput = z.infer<typeof StudioLiveDirectRelaySchema>;
export type StudioLiveVoiceJoinInput = z.infer<typeof StudioLiveVoiceJoinSchema>;
export type StudioLiveVoiceStateInput = z.infer<typeof StudioLiveVoiceStateSchema>;
export type StudioLiveVoiceLeaveInput = z.infer<typeof StudioLiveVoiceLeaveSchema>;
export type StudioLiveVoiceSignalInput = z.infer<typeof StudioLiveVoiceSignalSchema>;
export type StudioLiveActiveScreenShare = z.infer<
  typeof StudioLiveActiveScreenShareSchema
>;
export type StudioLiveInterServerRelayEvent = z.infer<
  typeof StudioLiveInterServerRelayEventSchema
>;
export type StudioLiveInterServerRelayRequest = z.infer<
  typeof StudioLiveInterServerRelayRequestSchema
>;
export type StudioLiveInterServerRelayResponse = z.infer<
  typeof StudioLiveInterServerRelayResponseSchema
>;
export type StudioLiveCrdtSyncInput = z.infer<typeof StudioLiveCrdtSyncSchema>;
export type StudioLiveCrdtUpdateInput = z.infer<typeof StudioLiveCrdtUpdateSchema>;
export type StudioLiveCrdtBinarySelectInput = z.infer<
  typeof StudioLiveCrdtBinarySelectSchema
>;
export type StudioLiveCrdtBinarySelection = z.infer<
  typeof StudioLiveCrdtBinarySelectionSchema
>;
export type StudioLiveCrdtBinarySyncInput = z.infer<
  typeof StudioLiveCrdtBinarySyncSchema
>;
export type StudioLiveCrdtBinaryUpdateInput = z.infer<
  typeof StudioLiveCrdtBinaryUpdateSchema
>;
export type StudioLiveCrdtBinarySyncResult = z.infer<
  typeof StudioLiveCrdtBinarySyncResultSchema
>;
export type StudioLiveCrdtBinaryUpdateAck = z.infer<
  typeof StudioLiveCrdtBinaryUpdateAckSchema
>;
export type StudioLiveCrdtBinaryRemoteUpdate = z.infer<
  typeof StudioLiveCrdtBinaryRemoteUpdateSchema
>;
export type StudioLiveOp = z.infer<typeof StudioLiveOpSchema>;
export type StudioLiveSequencedOp = z.infer<typeof StudioLiveOpSequencedSchema>;
export type StudioLiveOpSubmitInput = z.infer<typeof StudioLiveOpSubmitSchema>;
export type StudioLiveOpSyncInput = z.infer<typeof StudioLiveOpSyncSchema>;
export type StudioLiveOpSubmitAck = z.infer<typeof StudioLiveOpSubmitAckSchema>;
export type StudioLiveOpBroadcast = z.infer<typeof StudioLiveOpBroadcastSchema>;
export type StudioLiveOpSnapshot = z.infer<typeof StudioLiveOpSnapshotSchema>;
export type StudioLiveOpSyncResult = z.infer<typeof StudioLiveOpSyncResultSchema>;
export type StudioLiveCrdtWireFormat =
  (typeof STUDIO_CRDT_SUPPORTED_WIRE_FORMATS)[number];
export type StudioLiveCrdtWireSelectionEpoch = z.infer<
  typeof StudioLiveCrdtWireSelectionEpochSchema
>;

export interface StudioLiveCrdtSyncResult {
  protocolVersion: typeof STUDIO_CRDT_PROTOCOL_VERSION;
  workId: string;
  requestId: string;
  transferId: string;
  chunks: string[];
  chunkCount: number;
  totalBytes: number;
  serverStateVector: string;
  serverSequence: string;
  requiredReaderCapabilities?: readonly string[];
}

export interface StudioLiveCrdtUpdateAck {
  protocolVersion: typeof STUDIO_CRDT_PROTOCOL_VERSION;
  workId: string;
  updateId: string;
  serverSequence: string;
  requiredReaderCapabilities?: readonly string[];
  serverStateVector: string;
  duplicate: boolean;
}

export interface StudioLiveCrdtRemoteUpdate {
  protocolVersion: typeof STUDIO_CRDT_PROTOCOL_VERSION;
  workId: string;
  updateId: string;
  serverSequence: string;
  requiredReaderCapabilities?: readonly string[];
  update: string;
}

export interface StudioLiveParticipant {
  connectionId: string;
  clientInstanceId: string;
  name: string;
  role: CreatorCollaborationViewerRole;
  capabilities: {
    view: true;
    comment: boolean;
    edit: boolean;
    manageMembers: boolean;
  };
  state: "active" | "idle" | "away";
  pageId: string | null;
  tool: string | null;
  sharingScreen: boolean;
  joinedAt: string;
  updatedAt: string;
}

export interface StudioLiveLock {
  resourceId: string;
  leaseId: string;
  ownerConnectionId: string;
  ownerName: string;
  expiresAt: string;
  revision: string;
}

export interface StudioLiveVoiceMember {
  connectionId: string;
  callId: string;
  muted: boolean;
}

export type StudioLiveSuccess<T> = { ok: true; data: T };
export type StudioLiveFailureCode =
  | "unauthenticated"
  | "forbidden"
  | "invalid_payload"
  | "not_joined"
  | "rate_limited"
  | "lock_conflict"
  | "lock_stale"
  | "lock_limit"
  | "peer_unavailable"
  | "temporarily_unavailable"
  | "reader_upgrade_required"
  | "storage_corruption"
  | "internal_error";
export type StudioLiveFailure = {
  ok: false;
  code: StudioLiveFailureCode;
  requiredReaderCapabilities?: readonly string[];
  message: string;
};
export type StudioLiveAck<T> = StudioLiveSuccess<T> | StudioLiveFailure;
export type StudioLiveAckCallback<T> = (response: StudioLiveAck<T>) => void;

export interface StudioLiveLockAcquiredDecision {
  decision: "acquired";
  requestId: string;
  lock: StudioLiveLock;
}

export type StudioLiveLockRequestFailure = StudioLiveFailure & {
  decision: "denied" | "revoked";
  requestId: string;
  /** Present for a hierarchical or exact-resource conflict. */
  lock?: StudioLiveLock;
};

export type StudioLiveLockRequestAck =
  | StudioLiveSuccess<StudioLiveLockAcquiredDecision>
  | StudioLiveLockRequestFailure;

export interface StudioLiveLockReleaseDecision {
  requestId: string;
  resourceId: string;
  leaseId: string;
  released: boolean;
  /** Present when an exact release committed and advanced the per-work lock clock. */
  revision?: string;
}

export type StudioLiveLockReleaseFailure = StudioLiveFailure & {
  requestId: string;
};

export type StudioLiveLockReleaseAck =
  | StudioLiveSuccess<StudioLiveLockReleaseDecision>
  | StudioLiveLockReleaseFailure;

export type StudioLiveLockUpdate =
  | {
      action: "acquired";
      requestId: string;
      lock: StudioLiveLock;
      revision: string;
    }
  | {
      action: "released";
      requestId: string;
      /** Release-operation correlation is additive; requestId remains the acquisition correlation. */
      releaseRequestId?: string;
      resourceId: string;
      leaseId: string;
      revision: string;
    }
  | {
      action: "expired" | "revoked";
      requestId: string;
      resourceId: string;
      leaseId: string;
      revision: string;
    };

export interface StudioLiveJoinResult {
  requiredReaderCapabilities?: readonly string[];
  lockProtocolVersion: typeof STUDIO_LIVE_LOCK_PROTOCOL_VERSION;
  lockRevisionVersion: typeof STUDIO_LIVE_LOCK_REVISION_VERSION;
  lockSnapshotRevision: string;
  /** Additive transport capability; absent while an older API node completes a rolling deploy. */
  crdtWireFormats?: typeof STUDIO_CRDT_SUPPORTED_WIRE_FORMATS;
  /** Echoed by the client when selecting a wire format so stale reconnect selections fail closed. */
  crdtWireSelectionEpoch?: StudioLiveCrdtWireSelectionEpoch;
  self: StudioLiveParticipant;
  participants: StudioLiveParticipant[];
  locks: StudioLiveLock[];
  voiceMembers: StudioLiveVoiceMember[];
  screenShares: StudioLiveActiveScreenShare[];
}

export interface StudioLiveIdentityClaim {
  connectionId: string;
  workId: string;
  clientInstanceId: string;
  /** Domain-separated HMAC of the authenticated database principal. Comparison-only, never a session credential or raw user id. */
  principalFingerprint: string;
}

export interface StudioLiveSocketData extends ProjectSpaceIdentitySocketData {
  studioReaderCapabilities?: readonly string[];
  studioBg3dReaderRoom?: string;
  studioPreservedDrawReaderRooms?: readonly string[];
  /**
   * Shared Socket.IO adapters expose `socket.data` through `fetchSockets()`, so this discovery
   * surface contains only public presence plus a comparison-only HMAC identity claim. Never place
   * the internal user id, work authorization timestamps, session principal, or credential here.
   */
  studioParticipant?: StudioLiveParticipant;
  studioWorkId?: string;
  studioVoiceMember?: StudioLiveVoiceMember;
  studioScreenShare?: StudioLiveActiveScreenShare;
  studioIdentityClaim?: StudioLiveIdentityClaim;
  studioPendingIdentityClaim?: StudioLiveIdentityClaim;
}

export interface StudioLiveClientToServerEvents {
  [event: string]: (...args: unknown[]) => void;
}

export interface StudioLiveServerToClientEvents {
  [event: string]: (...args: unknown[]) => void;
}

export interface StudioLiveInterServerEvents {
  [STUDIO_LIVE_INTER_SERVER_RELAY_EVENT]: (
    request: StudioLiveInterServerRelayRequest,
    ack: (response: StudioLiveInterServerRelayResponse) => void
  ) => void;
}

export type StudioLiveSocket = Socket<
  StudioLiveClientToServerEvents,
  StudioLiveServerToClientEvents,
  StudioLiveInterServerEvents,
  StudioLiveSocketData
>;

export type StudioLiveNamespace = Namespace<
  StudioLiveClientToServerEvents,
  StudioLiveServerToClientEvents,
  StudioLiveInterServerEvents,
  StudioLiveSocketData
>;

export type StudioLiveAuthPrincipal = VerifiedSessionToken;
export type StudioLiveSessionAuthenticator = (
  token: string
) => Promise<StudioLiveAuthPrincipal | null>;
export type StudioLiveSessionRevalidator = (
  principal: StudioLiveAuthPrincipal
) => Promise<boolean>;

export const STUDIO_LIVE_SESSION_AUTHENTICATOR = Symbol("STUDIO_LIVE_SESSION_AUTHENTICATOR");
export const STUDIO_LIVE_SESSION_REVALIDATOR = Symbol("STUDIO_LIVE_SESSION_REVALIDATOR");

export const studioLiveSessionAuthenticatorProvider = {
  provide: STUDIO_LIVE_SESSION_AUTHENTICATOR,
  useValue: (async (token: string): Promise<StudioLiveAuthPrincipal | null> => {
    try {
      const session = verifyStudioLiveAdmissionTicket(token);
      if (!session) return null;
      return (await isSessionAllowed(session.userId, session.sessionVersion)) ? session : null;
    } catch {
      return null;
    }
  }) satisfies StudioLiveSessionAuthenticator,
};

export const studioLiveSessionRevalidatorProvider = {
  provide: STUDIO_LIVE_SESSION_REVALIDATOR,
  useValue: (async (principal: StudioLiveAuthPrincipal): Promise<boolean> => {
    if (principal.expiresAt <= Date.now()) return false;
    try {
      return await isSessionAllowed(principal.userId, principal.sessionVersion);
    } catch {
      return false;
    }
  }) satisfies StudioLiveSessionRevalidator,
};
