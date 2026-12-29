import { describe, expect, it, vi } from "vitest";

import * as standardBase64 from "@/shared/lib/standard-base64";

import {
  createStudioCrdtBinarySelectionRequest,
  createStudioCrdtBinarySyncRequest,
  createStudioCrdtBinaryUpdateRequest,
  parseStudioCrdtBinaryRemoteUpdate,
  parseStudioCrdtBinaryRemoteUpdateRaw,
  parseStudioCrdtBinarySelection,
  parseStudioCrdtBinarySyncResponse,
  parseStudioCrdtBinarySyncResponseRaw,
  parseStudioCrdtBinaryUpdateAck,
  parseStudioCrdtWireAdvertisement,
  STUDIO_CRDT_BINARY_WIRE_FORMAT,
  STUDIO_CRDT_BINARY_WIRE_VERSION,
} from "./studio-crdt-binary-wire";
import {
  decodeStudioCrdtStateVector,
  decodeStudioCrdtSyncChunks,
  decodeStudioCrdtUpdate,
  encodeStudioCrdtStateVector,
  encodeStudioCrdtUpdate,
  STUDIO_CRDT_PROTOCOL_VERSION,
  STUDIO_CRDT_SYNC_MAX_BYTES,
  STUDIO_CRDT_UPDATE_MAX_BYTES,
} from "./studio-crdt-protocol";

import {
  encodeStudioCrdtBinaryEnvelope,
  fragmentStudioCrdtBinarySyncEnvelope,
} from "@/shared/lib/studio-crdt-binary-envelope";

vi.mock("@/shared/lib/standard-base64", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/standard-base64")>();
  return {
    ...actual,
    encodeStandardBase64: vi.fn(actual.encodeStandardBase64),
    decodeStandardBase64: vi.fn(actual.decodeStandardBase64),
  };
});

const WORK_ID = "work-1";
const REQUEST_ID = "request-1";
const UPDATE_ID = "00000000-0000-4000-8000-000000000001";
const TRANSFER_ID = "00000000-0000-4000-8000-000000000002";
const EPOCH = "00000000-0000-4000-8000-000000000003";

describe("studio CRDT binary client wire", () => {
  it("accepts only the exact additive join advertisement", () => {
    expect(parseStudioCrdtWireAdvertisement({})).toBeNull();
    expect(parseStudioCrdtWireAdvertisement({
      crdtWireFormats: ["binary-v1", "base64-v4"],
      crdtWireSelectionEpoch: EPOCH,
    })).toEqual({
      formats: ["binary-v1", "base64-v4"],
      selectionEpoch: EPOCH,
    });

    for (const malformed of [
      { crdtWireFormats: ["base64-v4", "binary-v1"], crdtWireSelectionEpoch: EPOCH },
      { crdtWireFormats: ["binary-v1"], crdtWireSelectionEpoch: EPOCH },
      { crdtWireFormats: ["binary-v1", "base64-v4"] },
      { crdtWireSelectionEpoch: EPOCH },
      { crdtWireFormats: ["binary-v1", "base64-v4"], crdtWireSelectionEpoch: "stale" },
    ]) {
      expect(parseStudioCrdtWireAdvertisement(malformed)).toBe(false);
    }
  });

  it("correlates the select acknowledgement to the exact work and epoch", () => {
    expect(createStudioCrdtBinarySelectionRequest(WORK_ID, EPOCH)).toEqual({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId: WORK_ID,
      format: STUDIO_CRDT_BINARY_WIRE_FORMAT,
      selectionEpoch: EPOCH,
    });
    const selection = {
      ...createStudioCrdtBinarySelectionRequest(WORK_ID, EPOCH),
      selected: true,
    };
    expect(parseStudioCrdtBinarySelection(selection, {
      workId: WORK_ID,
      selectionEpoch: EPOCH,
    })).toEqual(selection);
    expect(parseStudioCrdtBinarySelection(
      { ...selection, selectionEpoch: UPDATE_ID },
      { workId: WORK_ID, selectionEpoch: EPOCH }
    )).toBeNull();
    expect(parseStudioCrdtBinarySelection(
      { ...selection, selected: false },
      { workId: WORK_ID, selectionEpoch: EPOCH }
    )).toBeNull();
  });

  it("encodes state vectors and updates into owned binary envelopes", () => {
    const stateVector = Uint8Array.of(1, 2, 3);
    const sync = createStudioCrdtBinarySyncRequest({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId: WORK_ID,
      requestId: REQUEST_ID,
      stateVector: encodeStudioCrdtStateVector(stateVector),
    });
    expect(sync).toMatchObject({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId: WORK_ID,
      requestId: REQUEST_ID,
    });
    expect(
      decodeStudioCrdtStateVector(
        encodeStudioCrdtStateVector(
          // The common envelope decoder is covered independently; the request must not be Base64.
          sync.stateVector.subarray(24)
        )
      )
    ).toEqual(stateVector);

    const update = Uint8Array.of(4, 5, 6);
    const publication = createStudioCrdtBinaryUpdateRequest({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId: WORK_ID,
      updateId: UPDATE_ID,
      clientSequence: 7,
      update: encodeStudioCrdtUpdate(update),
    });
    expect(publication).toMatchObject({
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      updateId: UPDATE_ID,
      clientSequence: 7,
    });
    expect(publication.update).toBeInstanceOf(Uint8Array);
    expect(publication.update.subarray(24)).toEqual(update);
  });

  it("reassembles a fragmented sync response and projects it onto the stable CRDT API", () => {
    const diff = new Uint8Array(90_000);
    diff[0] = 17;
    diff[diff.length - 1] = 91;
    const fragments = fragmentStudioCrdtBinarySyncEnvelope(
      encodeStudioCrdtBinaryEnvelope("sync-diff", diff)
    );
    const serverVector = Uint8Array.of(7, 8, 9);
    const response = parseStudioCrdtBinarySyncResponse({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId: WORK_ID,
      requestId: REQUEST_ID,
      transferId: TRANSFER_ID,
      fragments,
      fragmentCount: fragments.length,
      wireBytes: fragments.reduce((sum, fragment) => sum + fragment.byteLength, 0),
      totalBytes: diff.byteLength,
      serverStateVector: encodeStudioCrdtBinaryEnvelope("state-vector", serverVector),
      serverSequence: "42",
    }, { expectedWorkId: WORK_ID });

    expect(response).not.toBeNull();
    expect(decodeStudioCrdtSyncChunks(
      response?.chunks ?? [],
      response?.totalBytes
    )).toEqual(diff);
    expect(decodeStudioCrdtStateVector(response?.serverStateVector ?? "")).toEqual(
      serverVector
    );
  });

  it("fails closed on damaged, reordered, truncated, or inconsistent sync fragments", () => {
    const diff = new Uint8Array(82_000);
    diff[0] = 1;
    diff[diff.length - 1] = 2;
    const fragments = fragmentStudioCrdtBinarySyncEnvelope(
      encodeStudioCrdtBinaryEnvelope("sync-diff", diff)
    );
    const base = {
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId: WORK_ID,
      requestId: REQUEST_ID,
      transferId: TRANSFER_ID,
      fragments,
      fragmentCount: fragments.length,
      wireBytes: fragments.reduce((sum, fragment) => sum + fragment.byteLength, 0),
      totalBytes: diff.byteLength,
      serverStateVector: encodeStudioCrdtBinaryEnvelope(
        "state-vector",
        Uint8Array.of(1)
      ),
      serverSequence: "1",
    };

    expect(parseStudioCrdtBinarySyncResponse({
      ...base,
      fragments: [fragments[1], fragments[0], fragments[2]],
    }, { expectedWorkId: WORK_ID })).toBeNull();
    expect(parseStudioCrdtBinarySyncResponse({
      ...base,
      fragments: fragments.slice(1),
      fragmentCount: fragments.length - 1,
    }, { expectedWorkId: WORK_ID })).toBeNull();
    expect(parseStudioCrdtBinarySyncResponse({
      ...base,
      totalBytes: diff.byteLength - 1,
    }, { expectedWorkId: WORK_ID })).toBeNull();

    const corrupted = fragments.map((fragment) => fragment.slice());
    corrupted.at(-1)![corrupted.at(-1)!.length - 1] ^= 0xff;
    expect(parseStudioCrdtBinarySyncResponse({
      ...base,
      fragments: corrupted,
    }, { expectedWorkId: WORK_ID })).toBeNull();
  });

  it("projects binary ACKs and remotes without weakening legacy validation", () => {
    expect(parseStudioCrdtBinaryUpdateAck({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId: WORK_ID,
      updateId: UPDATE_ID,
      serverSequence: "9",
      duplicate: false,
    }, { expectedWorkId: WORK_ID })).toEqual({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId: WORK_ID,
      updateId: UPDATE_ID,
      serverSequence: "9",
      serverStateVector: null,
      duplicate: false,
    });

    const raw = Uint8Array.of(9, 8, 7);
    const remote = parseStudioCrdtBinaryRemoteUpdate({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId: WORK_ID,
      updateId: UPDATE_ID,
      serverSequence: "10",
      update: encodeStudioCrdtBinaryEnvelope("update", raw),
    }, { expectedWorkId: WORK_ID });
    expect(remote).not.toBeNull();
    expect(decodeStudioCrdtUpdate(remote?.update ?? "")).toEqual(raw);

    const corrupted = encodeStudioCrdtBinaryEnvelope("update", raw);
    corrupted[corrupted.length - 1] ^= 0xff;
    expect(parseStudioCrdtBinaryRemoteUpdate({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId: WORK_ID,
      updateId: UPDATE_ID,
      serverSequence: "10",
      update: corrupted,
    }, { expectedWorkId: WORK_ID })).toBeNull();
  });

  it("parses raw sync responses and remote updates with exact contract parity and zero base64 round-trips", () => {
    const diff = new Uint8Array(90_000);
    diff[0] = 23;
    diff[diff.length - 1] = 101;
    const fragments = fragmentStudioCrdtBinarySyncEnvelope(
      encodeStudioCrdtBinaryEnvelope("sync-diff", diff)
    );
    const serverVector = Uint8Array.of(11, 12, 13);
    const wireBytes = fragments.reduce((sum, fragment) => sum + fragment.byteLength, 0);
    const syncFrame = {
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId: WORK_ID,
      requestId: REQUEST_ID,
      transferId: TRANSFER_ID,
      fragments,
      fragmentCount: fragments.length,
      wireBytes,
      totalBytes: diff.byteLength,
      serverStateVector: encodeStudioCrdtBinaryEnvelope("state-vector", serverVector),
      serverSequence: "42",
      readerCapabilities: ["bg3d.six-pass"],
      requiredReaderCapabilities: ["bg3d.six-pass"],
      artifactScope: "work" as const,
    };
    const updateBytes = Uint8Array.of(41, 42, 43);
    const remoteFrame = {
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId: WORK_ID,
      updateId: UPDATE_ID,
      serverSequence: "10",
      update: encodeStudioCrdtBinaryEnvelope("update", updateBytes),
      requiredReaderCapabilities: ["bg3d.six-pass"],
    };

    const toBase64Mock = vi.mocked(standardBase64.encodeStandardBase64);
    const fromBase64Mock = vi.mocked(standardBase64.decodeStandardBase64);
    toBase64Mock.mockClear();
    fromBase64Mock.mockClear();

    const rawSync = parseStudioCrdtBinarySyncResponseRaw(syncFrame, { expectedWorkId: WORK_ID });
    const rawRemote = parseStudioCrdtBinaryRemoteUpdateRaw(remoteFrame, { expectedWorkId: WORK_ID });

    expect(toBase64Mock).not.toHaveBeenCalled();
    expect(fromBase64Mock).not.toHaveBeenCalled();
    expect(rawSync).not.toBeNull();
    expect(rawSync?.diff).toEqual(diff);
    expect(rawSync?.serverStateVector).toEqual(serverVector);
    expect(rawSync?.totalBytes).toBe(diff.byteLength);
    expect(rawSync?.readerCapabilities).toEqual(["bg3d.six-pass"]);
    expect(rawSync?.requiredReaderCapabilities).toEqual(["bg3d.six-pass"]);
    expect(rawSync?.artifactScope).toBe("work");
    expect(rawRemote).not.toBeNull();
    expect(rawRemote?.update).toEqual(updateBytes);
    expect(rawRemote?.requiredReaderCapabilities).toEqual(["bg3d.six-pass"]);

    const projectedSync = parseStudioCrdtBinarySyncResponse(syncFrame, { expectedWorkId: WORK_ID });
    expect(decodeStudioCrdtSyncChunks(projectedSync!.chunks, projectedSync!.totalBytes)).toEqual(diff);
    expect(decodeStudioCrdtStateVector(projectedSync!.serverStateVector)).toEqual(serverVector);

    const corruptedRemote = encodeStudioCrdtBinaryEnvelope("update", updateBytes);
    corruptedRemote[corruptedRemote.length - 1] ^= 0xff;
    const wrongKind = encodeStudioCrdtBinaryEnvelope("state-vector", updateBytes);
    const oversizedHeader = new Uint8Array(24 + STUDIO_CRDT_UPDATE_MAX_BYTES + 1);
    const invalidCases: Array<[unknown, boolean]> = [
      // sync: invalid framing, mismatched byte lengths, invalid reader metadata, oversized, unsafe ids
      [{ ...syncFrame, fragments: [fragments[1], fragments[0], fragments[2]] }, true],
      [{ ...syncFrame, wireBytes: wireBytes + 1 }, true],
      [{ ...syncFrame, totalBytes: diff.byteLength - 1 }, true],
      [{ ...syncFrame, totalBytes: 0 }, true],
      [{ ...syncFrame, totalBytes: STUDIO_CRDT_SYNC_MAX_BYTES + 1 }, true],
      [{ ...syncFrame, serverSequence: "01" }, true],
      [{ ...syncFrame, transferId: "not-a-uuid" }, true],
      [{ ...syncFrame, requestId: "bad id" }, true],
      [{ ...syncFrame, requiredReaderCapabilities: ["INVALID CAP"] }, true],
      [{ ...syncFrame, artifactScope: "global" }, true],
      [{ ...syncFrame, extraField: true }, true],
      [{ ...syncFrame, serverStateVector: encodeStudioCrdtBinaryEnvelope("update", serverVector) }, true],
      [{ ...syncFrame, workId: "bad work id" }, true],
      // remote: invalid framing, wrong kind, oversized, invalid reader metadata, invalid sequence/uuid
      [{ ...remoteFrame, update: corruptedRemote }, false],
      [{ ...remoteFrame, update: wrongKind }, false],
      [{ ...remoteFrame, update: oversizedHeader }, false],
      [{ ...remoteFrame, serverSequence: "01" }, false],
      [{ ...remoteFrame, updateId: "not-a-uuid" }, false],
      [{ ...remoteFrame, requiredReaderCapabilities: ["dup", "dup"] }, false],
      [{ ...remoteFrame, extraField: 1 }, false],
    ];
    for (const [candidate, isSync] of invalidCases) {
      const workId = isSync ? String((candidate as { workId?: unknown }).workId ?? WORK_ID) : WORK_ID;
      if (isSync) {
        expect(parseStudioCrdtBinarySyncResponseRaw(candidate, { expectedWorkId: workId })).toBeNull();
        expect(parseStudioCrdtBinarySyncResponse(candidate, { expectedWorkId: workId })).toBeNull();
      } else {
        expect(parseStudioCrdtBinaryRemoteUpdateRaw(candidate, { expectedWorkId: workId })).toBeNull();
        expect(parseStudioCrdtBinaryRemoteUpdate(candidate, { expectedWorkId: workId })).toBeNull();
      }
    }

    // getter가 검증 이후 다른 값을 돌려줘도 스냅샷된 단일 값만 사용한다.
    let seqReads = 0;
    const flippingSync = { ...syncFrame };
    Object.defineProperty(flippingSync, "serverSequence", {
      enumerable: true,
      get() {
        seqReads += 1;
        return seqReads === 1 ? "42" : "999";
      },
    });
    const snappedSync = parseStudioCrdtBinarySyncResponseRaw(flippingSync, { expectedWorkId: WORK_ID });
    expect(snappedSync?.serverSequence).toBe("42");
    expect(seqReads).toBe(1);

    let remoteCapReads = 0;
    const flippingRemote = { ...remoteFrame };
    Object.defineProperty(flippingRemote, "requiredReaderCapabilities", {
      enumerable: true,
      get() {
        remoteCapReads += 1;
        return remoteCapReads === 1 ? ["bg3d.six-pass"] : ["INVALID CAP"];
      },
    });
    const snappedRemote = parseStudioCrdtBinaryRemoteUpdateRaw(flippingRemote, { expectedWorkId: WORK_ID });
    expect(snappedRemote?.requiredReaderCapabilities).toEqual(["bg3d.six-pass"]);
    expect(remoteCapReads).toBe(1);
  });
});
