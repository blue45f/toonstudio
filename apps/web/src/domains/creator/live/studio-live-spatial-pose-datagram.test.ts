import { describe, expect, it } from "vitest";

import {
  decodeStudioSpatialPoseDatagram,
  encodeStudioSpatialPoseDatagram,
  getStudioSpatialPoseKindCode,
  isStudioSpatialPoseDatagram,
  packVrmJointPoseScalarParam,
  SpatialPoseSequenceWindow,
  STUDIO_SPATIAL_POSE_DATAGRAM_BYTES,
  STUDIO_SPATIAL_POSE_MAX_TRACKED_ACTORS,
  unpackVrmJointPoseScalarParam,
  type StudioSpatialPoseDatagram,
  type StudioSpatialPoseKind,
  type StudioSpatialPoseQuaternion,
} from "./studio-live-spatial-pose-datagram";

function createDeterministicRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b_79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function normalizeQuat(q: StudioSpatialPoseQuaternion): StudioSpatialPoseQuaternion {
  const norm = Math.hypot(q.x, q.y, q.z, q.w);
  return { x: q.x / norm, y: q.y / norm, z: q.z / norm, w: q.w / norm };
}

function angularErrorDeg(
  a: StudioSpatialPoseQuaternion,
  b: StudioSpatialPoseQuaternion,
): number {
  const na = normalizeQuat(a);
  const nb = normalizeQuat(b);
  const dot = Math.min(
    1,
    Math.abs(na.x * nb.x + na.y * nb.y + na.z * nb.z + na.w * nb.w),
  );
  return 2 * Math.acos(dot) * (180 / Math.PI);
}

function recomputeWireCrc16(bytes: Uint8Array): void {
  let crc = 0xffff;
  const feed = (byte: number) => {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  };
  for (let i = 0; i < 6; i += 1) feed(bytes[i]!);
  for (let i = 8; i < bytes.byteLength; i += 1) feed(bytes[i]!);
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint16(6, crc, false);
}

describe("36바이트 TSSP 바이너리 공간 포즈 데이터그램 코덱", () => {
  it("고정 36바이트 와이어 레이아웃(매직·kind·flags·CRC16·u32·float32·int16·u16)을 정확히 인코딩·디코딩한다", () => {
    const kinds: readonly StudioSpatialPoseKind[] = [
      "camera-orbit",
      "gizmo-transform",
      "light-rig",
      "vrm-joint-pose",
    ];
    for (const [index, kind] of kinds.entries()) {
      const input: StudioSpatialPoseDatagram = {
        kind,
        actorId: 0xfedc_ba90 + index,
        sequence: 0x8000_0001 + index,
        position: { x: -12.5 + index, y: 3.25, z: 48.75 },
        quaternion: { x: 0.1, y: -0.2, z: 0.3, w: 0.9273618495 },
        scalarParam: kind === "camera-orbit" ? 4_500 : 12_345 + index,
      };
      const bytes = encodeStudioSpatialPoseDatagram(input);
      expect(bytes.byteLength).toBe(STUDIO_SPATIAL_POSE_DATAGRAM_BYTES);
      expect(isStudioSpatialPoseDatagram(bytes)).toBe(true);
      expect(Array.from(bytes.subarray(0, 4))).toEqual([0x54, 0x53, 0x53, 0x50]);
      expect(bytes[4]).toBe(index);
      expect(bytes[5]! & 0xfc).toBe(0);

      const decoded = decodeStudioSpatialPoseDatagram(bytes);
      expect(decoded).not.toBeNull();
      expect(decoded!.kind).toBe(kind);
      expect(decoded!.actorId).toBe(input.actorId);
      expect(decoded!.sequence).toBe(input.sequence);
      expect(decoded!.position.x).toBeCloseTo(input.position.x, 5);
      expect(decoded!.position.y).toBeCloseTo(input.position.y, 5);
      expect(decoded!.position.z).toBeCloseTo(input.position.z, 5);
      expect(decoded!.scalarParam).toBe(input.scalarParam);
      expect(angularErrorDeg(input.quaternion, decoded!.quaternion)).toBeLessThan(0.002);
    }
  });

  it("out 재사용 버퍼와 subarray 오프셋에서 힙 할당 없이 제자리 인코딩한다", () => {
    const backing = new Uint8Array(64);
    const slice = backing.subarray(12, 12 + STUDIO_SPATIAL_POSE_DATAGRAM_BYTES);
    const pose: StudioSpatialPoseDatagram = {
      kind: "camera-orbit",
      actorId: 77,
      sequence: 9,
      position: { x: 1.5, y: 2.5, z: -3.5 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      scalarParam: 5_000,
    };
    const returned = encodeStudioSpatialPoseDatagram(pose, slice);
    expect(returned).toBe(slice);
    expect(decodeStudioSpatialPoseDatagram(slice)).toEqual({
      ...pose,
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
    });
    expect(() =>
      encodeStudioSpatialPoseDatagram(pose, new Uint8Array(35)),
    ).toThrow(RangeError);
  });

  it("1,000개 무작위 단위 쿼터니언과 4축·반대부호(-q) 왕복에서 정밀도·정규화·부호 정규화를 보장한다", () => {
    const nextRand = createDeterministicRng(2026_1223);
    const droppedAxesSeen = new Set<number>();
    let maxDeg = 0;
    let sumSqDeg = 0;

    // 4개 축 지배 쿼터니언 및 반대 부호(-q) 동일성 확인
    const axisCases: readonly StudioSpatialPoseQuaternion[] = [
      { x: 0.92, y: -0.2, z: 0.15, w: 0.3 },
      { x: -0.15, y: 0.91, z: 0.25, w: -0.28 },
      { x: 0.22, y: 0.18, z: -0.93, w: 0.23 },
      { x: -0.1, y: 0.25, z: -0.2, w: -0.94 },
    ];
    for (const q of axisCases) {
      const posBytes = encodeStudioSpatialPoseDatagram({
        kind: "gizmo-transform",
        actorId: 1,
        sequence: 1,
        position: { x: 0, y: 0, z: 0 },
        quaternion: q,
        scalarParam: 1_000,
      });
      const negBytes = encodeStudioSpatialPoseDatagram({
        kind: "gizmo-transform",
        actorId: 1,
        sequence: 1,
        position: { x: 0, y: 0, z: 0 },
        quaternion: { x: -q.x, y: -q.y, z: -q.z, w: -q.w },
        scalarParam: 1_000,
      });
      expect(Array.from(negBytes)).toEqual(Array.from(posBytes));
      droppedAxesSeen.add(posBytes[5]! & 0x03);
    }
    expect(droppedAxesSeen.size).toBe(4);

    // 1,000개 균일 분포 쿼터니언 정밀도 측정
    const scratch = new Uint8Array(STUDIO_SPATIAL_POSE_DATAGRAM_BYTES);
    for (let i = 0; i < 1_000; i += 1) {
      const rawQuat: StudioSpatialPoseQuaternion = {
        x: nextRand() * 2 - 1,
        y: nextRand() * 2 - 1,
        z: nextRand() * 2 - 1,
        w: nextRand() * 2 - 1,
      };
      encodeStudioSpatialPoseDatagram(
        {
          kind: "camera-orbit",
          actorId: 10,
          sequence: i + 1,
          position: { x: i * 0.01, y: -i * 0.02, z: 5 },
          quaternion: rawQuat,
          scalarParam: 4_500,
        },
        scratch,
      );
      const decoded = decodeStudioSpatialPoseDatagram(scratch);
      expect(decoded).not.toBeNull();
      const q = decoded!.quaternion;
      const norm = Math.hypot(q.x, q.y, q.z, q.w);
      expect(Math.abs(norm - 1)).toBeLessThan(1e-12);
      const err = angularErrorDeg(rawQuat, q);
      if (err > maxDeg) maxDeg = err;
      sumSqDeg += err * err;
    }
    const rmsDeg = Math.sqrt(sumSqDeg / 1_000);
    expect(rmsDeg).toBeLessThan(0.0015);
    expect(maxDeg).toBeLessThan(0.004);
  });

  it("36바이트 전 영역 단일 비트 변조와 규격 위반 패킷을 Fail-Closed(null)로 차단한다", () => {
    const valid = encodeStudioSpatialPoseDatagram({
      kind: "light-rig",
      actorId: 42,
      sequence: 100,
      position: { x: 4, y: 8, z: -2 },
      quaternion: { x: 0.2, y: 0.3, z: -0.4, w: 0.8426149773 },
      scalarParam: 32_000,
    });

    // 288비트 전수 단일 비트 반전 -> CRC16/매직 검증으로 100% 거부
    for (let byteIdx = 0; byteIdx < valid.byteLength; byteIdx += 1) {
      for (let bit = 0; bit < 8; bit += 1) {
        const corrupted = valid.slice();
        corrupted[byteIdx] = corrupted[byteIdx]! ^ (1 << bit);
        expect(decodeStudioSpatialPoseDatagram(corrupted)).toBeNull();
      }
    }

    // 잘못된 길이 / 다른 매직("TSCR") 거부
    expect(isStudioSpatialPoseDatagram(valid.subarray(0, 35))).toBe(false);
    expect(isStudioSpatialPoseDatagram(new Uint8Array(37))).toBe(false);
    const tscrLike = valid.slice();
    tscrLike[2] = 0x43;
    tscrLike[3] = 0x52;
    expect(isStudioSpatialPoseDatagram(tscrLike)).toBe(false);

    // 유효 CRC를 재계산해도 알 수 없는 kind·예약 flags·NaN 좌표·비단위 쿼터니언은 거부한다
    const badKind = valid.slice();
    badKind[4] = 9;
    recomputeWireCrc16(badKind);
    expect(decodeStudioSpatialPoseDatagram(badKind)).toBeNull();

    const badFlags = valid.slice();
    badFlags[5] = badFlags[5]! | 0x04;
    recomputeWireCrc16(badFlags);
    expect(decodeStudioSpatialPoseDatagram(badFlags)).toBeNull();

    const nanPos = valid.slice();
    new DataView(nanPos.buffer).setFloat32(16, Number.NaN, false);
    recomputeWireCrc16(nanPos);
    expect(decodeStudioSpatialPoseDatagram(nanPos)).toBeNull();

    const badQuatMin = valid.slice();
    new DataView(badQuatMin.buffer).setInt16(28, -32_768, false);
    recomputeWireCrc16(badQuatMin);
    expect(decodeStudioSpatialPoseDatagram(badQuatMin)).toBeNull();

    const badQuatNorm = valid.slice();
    const badView = new DataView(badQuatNorm.buffer);
    badView.setInt16(28, 32_767, false);
    badView.setInt16(30, 32_767, false);
    badView.setInt16(32, 32_767, false);
    recomputeWireCrc16(badQuatNorm);
    expect(decodeStudioSpatialPoseDatagram(badQuatNorm)).toBeNull();
  });

  it("유효하지 않은 입력은 인코딩 시 즉시 RangeError를 던진다", () => {
    const base: StudioSpatialPoseDatagram = {
      kind: "camera-orbit",
      actorId: 1,
      sequence: 1,
      position: { x: 0, y: 0, z: 0 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      scalarParam: 4_500,
    };
    expect(() =>
      encodeStudioSpatialPoseDatagram({ ...base, position: { x: Number.NaN, y: 0, z: 0 } }),
    ).toThrow(RangeError);
    expect(() =>
      encodeStudioSpatialPoseDatagram({ ...base, position: { x: 1e300, y: 0, z: 0 } }),
    ).toThrow(RangeError);
    expect(() =>
      encodeStudioSpatialPoseDatagram({ ...base, quaternion: { x: 0, y: 0, z: 0, w: 0 } }),
    ).toThrow(RangeError);
    expect(() =>
      encodeStudioSpatialPoseDatagram({ ...base, scalarParam: 70_000 }),
    ).toThrow(RangeError);
    expect(() =>
      encodeStudioSpatialPoseDatagram({ ...base, actorId: -1 }),
    ).toThrow(RangeError);
  });

  it("vrm-joint-pose(kind=3)와 10비트 아바타 태그·6비트 휴머노이드 본 인덱스 패킹/언패킹이 정확히 왕복한다", () => {
    expect(getStudioSpatialPoseKindCode("vrm-joint-pose")).toBe(3);
    expect(packVrmJointPoseScalarParam(0, 0)).toBe(0);
    expect(packVrmJointPoseScalarParam(1023, 63)).toBe(0xffff);
    expect(unpackVrmJointPoseScalarParam(0xffff)).toEqual({
      avatarTag: 1023,
      humanoidBoneIndex: 63,
    });
    // 범위 초과 비트는 10비트(0x3ff) / 6비트(0x3f)로 마스킹되고 비유한 값은 0으로 안전 처리된다.
    expect(packVrmJointPoseScalarParam(0x1405, 0xc9)).toBe(
      ((0x405 & 0x3ff) << 6) | (0xc9 & 0x3f),
    );
    expect(unpackVrmJointPoseScalarParam(packVrmJointPoseScalarParam(517, 42))).toEqual({
      avatarTag: 517,
      humanoidBoneIndex: 42,
    });
    expect(packVrmJointPoseScalarParam(Number.NaN, Number.POSITIVE_INFINITY)).toBe(0);

    const scalarParam = packVrmJointPoseScalarParam(777, 19);
    const wire = encodeStudioSpatialPoseDatagram({
      kind: "vrm-joint-pose",
      actorId: 0x0bad_f00d,
      sequence: 42,
      position: { x: 0.125, y: 1.45, z: -0.25 },
      quaternion: { x: 0.15, y: -0.35, z: 0.25, w: Math.sqrt(1 - 0.15 ** 2 - 0.35 ** 2 - 0.25 ** 2) },
      scalarParam,
    });
    expect(wire.byteLength).toBe(STUDIO_SPATIAL_POSE_DATAGRAM_BYTES);
    expect(wire[4]).toBe(3);

    const decoded = decodeStudioSpatialPoseDatagram(wire);
    expect(decoded).not.toBeNull();
    expect(decoded!.kind).toBe("vrm-joint-pose");
    expect(unpackVrmJointPoseScalarParam(decoded!.scalarParam)).toEqual({
      avatarTag: 777,
      humanoidBoneIndex: 19,
    });
  });
});

describe("SpatialPoseSequenceWindow: 순환 시퀀스 필터와 참여자 상한", () => {
  it("중복·역순 패킷을 드롭하고 u32 랩어라운드 경계를 정확히 통과시킨다", () => {
    const win = new SpatialPoseSequenceWindow();
    expect(win.accept(10, 1)).toBe(true);
    expect(win.accept(10, 1)).toBe(false); // 중복
    expect(win.accept(10, 0)).toBe(false); // 역순
    expect(win.accept(10, 5)).toBe(true);
    expect(win.accept(10, 4)).toBe(false);

    // u32 최대치 랩어라운드 검증
    expect(win.accept(20, 0xffff_fffe)).toBe(true);
    expect(win.accept(20, 0xffff_ffff)).toBe(true);
    expect(win.accept(20, 0)).toBe(true);
    expect(win.accept(20, 1)).toBe(true);
    expect(win.accept(20, 0xffff_ffff)).toBe(false); // 랩어라운드 이전 지연 패킷 거부
    expect(win.accept(20, 0x8000_0001)).toBe(false); // 정확히 절반 창 경계 거부
    expect(win.getLastSequence(20)).toBe(1);
  });

  it("추적 참여자 수를 최대 256명으로 제한하고 LRU 순서로 오래된 참여자를 축출한다", () => {
    const win = new SpatialPoseSequenceWindow(512); // 내부 상한 256 적용 확인
    for (let actor = 1; actor <= STUDIO_SPATIAL_POSE_MAX_TRACKED_ACTORS; actor += 1) {
      expect(win.accept(actor, 1)).toBe(true);
    }
    expect(win.size).toBe(STUDIO_SPATIAL_POSE_MAX_TRACKED_ACTORS);

    // actor 1을 갱신해 최근 활성 상태로 올린 뒤 신규 참여자 1명 추가 -> actor 2가 축출됨
    expect(win.accept(1, 2)).toBe(true);
    expect(win.accept(999, 1)).toBe(true);
    expect(win.size).toBe(STUDIO_SPATIAL_POSE_MAX_TRACKED_ACTORS);
    expect(win.getLastSequence(1)).toBe(2);
    expect(win.getLastSequence(2)).toBeUndefined();
    expect(win.getLastSequence(999)).toBe(1);

    win.reset(1);
    expect(win.getLastSequence(1)).toBeUndefined();
    win.reset();
    expect(win.size).toBe(0);
  });
});
