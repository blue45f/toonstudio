import { describe, expect, it } from "vitest";

import type { StudioSpatialPoseDatagram } from "./studio-live-spatial-pose-datagram";
import {
  computeStudioSpatialEntityTag16,
  STUDIO_SPATIAL_INTERPOLATOR_MAX_PREDICTION_HORIZON_MS,
  STUDIO_SPATIAL_INTERPOLATOR_POS_EPSILON,
  StudioSpatialPoseInterpolator,
} from "./studio-live-spatial-pose-interpolator";

function axisAngleQuat(
  ax: number,
  ay: number,
  az: number,
  angleDeg: number,
  flipSign = false,
) {
  const half = ((angleDeg * Math.PI) / 180) * 0.5;
  const s = Math.sin(half);
  const c = Math.cos(half);
  const len = Math.hypot(ax, ay, az) || 1;
  const sign = flipSign ? -1 : 1;
  return {
    x: (ax / len) * s * sign,
    y: (ay / len) * s * sign,
    z: (az / len) * s * sign,
    w: c * sign,
  };
}

function makePose(
  overrides: Partial<StudioSpatialPoseDatagram> = {},
): StudioSpatialPoseDatagram {
  return {
    kind: overrides.kind ?? "camera-orbit",
    actorId: overrides.actorId ?? 101,
    sequence: overrides.sequence ?? 1,
    position: overrides.position ?? { x: 0, y: 0, z: 0 },
    quaternion: overrides.quaternion ?? { x: 0, y: 0, z: 0, w: 1 },
    scalarParam: overrides.scalarParam ?? 4_800,
  };
}

describe("StudioSpatialPoseInterpolator", () => {
  it("최초 샘플·액터 변경·컷/텔레포트(>4.0m, >65°, |Δscalar|>1500)에서 즉시 스냅하고 이미 수렴 상태를 반환한다", () => {
    const interp = new StudioSpatialPoseInterpolator();
    expect(interp.hasSample()).toBe(false);
    expect(interp.isSettled()).toBe(true);
    expect(interp.step(0)).toBeNull();

    // 1) 최초 샘플 즉시 스냅
    expect(interp.pushSample(makePose({ position: { x: 1, y: 2, z: 3 }, scalarParam: 5_000 }), 0)).toBe("snapped");
    expect(interp.hasSample()).toBe(true);
    expect(interp.isSettled()).toBe(true);
    expect(interp.getCurrentPose()?.position).toEqual({ x: 1, y: 2, z: 3 });

    // 2) 경계값 이내(거리 3.9m, 각도 60°, 스칼라 1500)는 보간 모드로 진입
    expect(
      interp.pushSample(
        makePose({
          sequence: 2,
          position: { x: 4.9, y: 2, z: 3 },
          quaternion: axisAngleQuat(0, 1, 0, 60),
          scalarParam: 6_500,
        }),
        300,
      ),
    ).toBe("interpolating");
    expect(interp.isSettled()).toBe(false);

    // 3) 거리 > 4.0m 컷 즉시 스냅
    expect(
      interp.pushSample(
        makePose({
          sequence: 3,
          position: { x: 9.1, y: 2, z: 3 },
          quaternion: axisAngleQuat(0, 1, 0, 60),
          scalarParam: 6_500,
        }),
        333,
      ),
    ).toBe("snapped");
    expect(interp.isSettled()).toBe(true);
    expect(interp.getCurrentPose()?.position.x).toBeCloseTo(9.1, 6);

    // 4) 각도 > 65° 컷 즉시 스냅 (60° -> 130° = 70° 회전)
    expect(
      interp.pushSample(
        makePose({
          sequence: 4,
          position: { x: 9.1, y: 2, z: 3 },
          quaternion: axisAngleQuat(0, 1, 0, 130),
          scalarParam: 6_500,
        }),
        366,
      ),
    ).toBe("snapped");
    expect(interp.isSettled()).toBe(true);

    // 5) |Δscalar| > 1500 컷 즉시 스냅
    expect(
      interp.pushSample(
        makePose({
          sequence: 5,
          position: { x: 9.1, y: 2, z: 3 },
          quaternion: axisAngleQuat(0, 1, 0, 130),
          scalarParam: 8_001,
        }),
        400,
      ),
    ).toBe("snapped");
    expect(interp.isSettled()).toBe(true);
    expect(interp.getCurrentPose()?.scalarParam).toBe(8_001);

    // 6) 액터 변경 즉시 스냅
    expect(
      interp.pushSample(
        makePose({
          actorId: 202,
          sequence: 1,
          position: { x: 9.2, y: 2, z: 3 },
          quaternion: axisAngleQuat(0, 1, 0, 130),
          scalarParam: 8_001,
        }),
        433,
      ),
    ).toBe("snapped");
    expect(interp.isSettled()).toBe(true);
    expect(interp.getCurrentPose()?.actorId).toBe(202);
  });

  it("60Hz·120Hz·144Hz 프레임률에 독립적인 지수 감쇠와 최단 호 쿼터니언(dot<0 반전)을 유지한다", () => {
    const startPose = makePose({
      position: { x: 0, y: 0, z: 0 },
      quaternion: axisAngleQuat(0, 1, 0, 10),
      scalarParam: 4_800,
    });
    // 부호가 반전된 -q로 40° 회전을 전달해도 최단 호(30°)로 보간해야 한다
    const endPose = makePose({
      sequence: 2,
      position: { x: 2, y: -1, z: 1.5 },
      quaternion: axisAngleQuat(0, 1, 0, 40, true),
      scalarParam: 5_400,
    });

    const runAtHz = (hz: number, durationMs: number) => {
      const interp = new StudioSpatialPoseInterpolator();
      interp.pushSample(startPose, 0);
      // dt = 500ms(>200ms) -> 순수 지수 감쇠(속도 0) 검증
      interp.pushSample(endPose, 500);
      const stepMs = 1000 / hz;
      let out = interp.getCurrentPose()!;
      const steps = Math.round(durationMs / stepMs);
      for (let i = 1; i <= steps; i += 1) {
        out = interp.step(500 + i * stepMs)!;
      }
      return {
        x: out.position.x,
        y: out.position.y,
        z: out.position.z,
        q: { ...out.quaternion },
        scalar: out.scalarParam,
      };
    };

    // 1/12초(83.333...ms)는 60Hz(5프레임)·120Hz(10프레임)·144Hz(12프레임)의 정확 공배수다
    const exactDurationMs = 1000 / 12;
    const at60 = runAtHz(60, exactDurationMs);
    const at120 = runAtHz(120, exactDurationMs);
    const at144 = runAtHz(144, exactDurationMs);

    // 동일 경과 시점에서 세 주사율의 위치·스칼라·회전이 일치한다
    expect(at60.x).toBeGreaterThan(1.5);
    expect(at60.x).toBeLessThan(1.9);
    expect(at60.x).toBeCloseTo(at120.x, 5);
    expect(at120.x).toBeCloseTo(at144.x, 5);
    expect(at60.y).toBeCloseTo(at120.y, 5);
    expect(at60.z).toBeCloseTo(at144.z, 5);
    expect(at60.scalar).toBeCloseTo(at120.scalar, 0);
    expect(at120.scalar).toBeCloseTo(at144.scalar, 0);

    // 최단 호: 10° -> 40° 중간 각도는 10°와 40° 사이여야 하며 단위 쿼터니언이어야 한다
    const qNorm = Math.hypot(at60.q.x, at60.q.y, at60.q.z, at60.q.w);
    expect(qNorm).toBeCloseTo(1, 6);
    const startQ = startPose.quaternion;
    const endQ = axisAngleQuat(0, 1, 0, 40, false);
    const dotToStart = Math.abs(
      at60.q.x * startQ.x + at60.q.y * startQ.y + at60.q.z * startQ.z + at60.q.w * startQ.w,
    );
    const dotToEnd = Math.abs(
      at60.q.x * endQ.x + at60.q.y * endQ.y + at60.q.z * endQ.z + at60.q.w * endQ.w,
    );
    // 30° 회전의 양끝 코사인(cos 15° ≈ 0.9659)보다 두 끝점에 모두 가까워야 최단 호다
    expect(dotToStart).toBeGreaterThan(0.9659);
    expect(dotToEnd).toBeGreaterThan(0.99);
  });

  it("유계 선형 속도 데드레커닝(8..200ms, 최대 20m/s, 40ms 예측 지평) 후 패킷 중단 시 권위 목표로 부드럽게 수렴한다", () => {
    const interp = new StudioSpatialPoseInterpolator();
    interp.pushSample(makePose({ sequence: 1, position: { x: 0, y: 0, z: 0 } }), 1_000);
    // 33ms 동안 1.0m 이동 -> 원시 속도 30.3m/s -> 20m/s로 클램프
    expect(
      interp.pushSample(makePose({ sequence: 2, position: { x: 1.0, y: 0, z: 0 } }), 1_033),
    ).toBe("interpolating");

    // 1033 + 16ms: 예측 지평(40ms) 안에서 전방 리드 확인
    const p16 = interp.step(1_049)!;
    // 속도 0이었다면 1.0 * (1 - exp(-22 * 0.016)) ≈ 0.2967, 속도 20m/s 리드로 더 앞선다
    const noVelX = 1.0 * (1 - Math.exp(-22 * 0.016));
    expect(p16.position.x).toBeGreaterThan(noVelX + 0.05);
    // 20m/s 상한 클램프 검증: goalX = 1.0 + 20 * 0.016 = 1.32 -> 1.32 * alpha ≈ 0.3917
    expect(p16.position.x).toBeCloseTo(1.32 * (1 - Math.exp(-22 * 0.016)), 4);

    // 패킷이 끊긴 뒤 40ms 예측 지평을 지나 권위 목표(1.0)로 단조 수렴하고 유한 시간 안에 settle된다
    let now = 1_049;
    let settledAt = -1;
    let lastPose = p16;
    for (let i = 0; i < 60; i += 1) {
      now += 16;
      lastPose = interp.step(now)!;
      if (interp.isSettled()) {
        settledAt = now;
        break;
      }
    }
    expect(settledAt).toBeGreaterThanOrEqual(
      1_033 + STUDIO_SPATIAL_INTERPOLATOR_MAX_PREDICTION_HORIZON_MS,
    );
    expect(settledAt - 1_033).toBeLessThanOrEqual(450);
    expect(lastPose.position.x).toBe(1.0);
    expect(lastPose.position.y).toBe(0);
    expect(lastPose.position.z).toBe(0);
  });

  it("일반 30Hz 소폭 이동은 ~180ms 내에 정본으로 수렴하고, step()은 동일 스크래치 객체를 재사용(0 할당)한다", () => {
    const interp = new StudioSpatialPoseInterpolator();
    interp.pushSample(makePose({ sequence: 1, position: { x: 2, y: 1, z: -3 }, scalarParam: 4_800 }), 0);
    interp.pushSample(
      makePose({ sequence: 2, position: { x: 2.01, y: 1, z: -3 }, scalarParam: 4_810 }),
      500,
    );

    const firstOut = interp.step(516)!;
    // 40ms 지평 전에는 이미 가까워도 조기 settle하지 않는다
    expect(interp.isSettled()).toBe(false);

    let now = 516;
    let settledAt = -1;
    for (let i = 0; i < 20; i += 1) {
      now += 16;
      const out = interp.step(now)!;
      // 제로 할당: 매 프레임 동일한 출력·위치·쿼터니언 스크래치 참조 반환
      expect(out).toBe(firstOut);
      expect(out.position).toBe(firstOut.position);
      expect(out.quaternion).toBe(firstOut.quaternion);
      if (interp.isSettled()) {
        settledAt = now;
        break;
      }
    }

    expect(settledAt).toBeGreaterThanOrEqual(500 + STUDIO_SPATIAL_INTERPOLATOR_MAX_PREDICTION_HORIZON_MS);
    expect(settledAt - 500).toBeLessThanOrEqual(210);
    expect(Math.abs(firstOut.position.x - 2.01)).toBeLessThanOrEqual(
      STUDIO_SPATIAL_INTERPOLATOR_POS_EPSILON,
    );
    expect(firstOut.position.x).toBe(2.01);
    expect(firstOut.scalarParam).toBe(4_810);
  });

  it("비유한 입력(NaN·Infinity·영 쿼터니언·범위 초과 스칼라)은 기존 상태를 오염시키지 않고 거부한다", () => {
    const interp = new StudioSpatialPoseInterpolator();
    expect(interp.pushSample(makePose({ position: { x: 1, y: 2, z: 3 } }), 100)).toBe("snapped");

    expect(interp.pushSample(makePose({ position: { x: Number.NaN, y: 0, z: 0 } }), 133)).toBe("rejected");
    expect(interp.pushSample(makePose({ position: { x: Number.POSITIVE_INFINITY, y: 0, z: 0 } }), 133)).toBe("rejected");
    expect(interp.pushSample(makePose({ quaternion: { x: 0, y: 0, z: 0, w: 0 } }), 133)).toBe("rejected");
    expect(interp.pushSample(makePose({ scalarParam: -1 }), 133)).toBe("rejected");
    expect(interp.pushSample(makePose({ scalarParam: 70_000 }), 133)).toBe("rejected");
    expect(interp.pushSample(makePose(), Number.NaN)).toBe("rejected");

    expect(interp.isSettled()).toBe(true);
    expect(interp.getCurrentPose()?.position).toEqual({ x: 1, y: 2, z: 3 });

    // step()에 비유한 시각이 들어와도 기존 유한 상태 유지
    const out = interp.step(Number.NaN)!;
    expect(out.position).toEqual({ x: 1, y: 2, z: 3 });
  });

  it("computeStudioSpatialEntityTag16은 결정론적이고 1..=65535 범위의 비영 태그를 반환한다", () => {
    const tagA1 = computeStudioSpatialEntityTag16("shared-char-hero-01");
    const tagA2 = computeStudioSpatialEntityTag16("shared-char-hero-01");
    const tagB = computeStudioSpatialEntityTag16("shared-char-rival-02");
    expect(tagA1).toBe(tagA2);
    expect(tagA1).not.toBe(tagB);

    const samples = ["", "a", "lead", "char-1", "char-2", "캐릭터-주연", "stage:cut-1:actor-99"];
    for (const key of samples) {
      const tag = computeStudioSpatialEntityTag16(key);
      expect(Number.isInteger(tag)).toBe(true);
      expect(tag).toBeGreaterThanOrEqual(1);
      expect(tag).toBeLessThanOrEqual(65_535);
    }
  });

  it("vrm-joint-pose를 수용해 동일 아바타·본 태그는 120Hz 보간하고, 태그(scalarParam) 변경 시 교차 블렌딩 없이 즉시 스냅한다", () => {
    const interp = new StudioSpatialPoseInterpolator();
    const boneATag = (12 << 6) | 7;
    const boneBTag = (12 << 6) | 8; // delta = 1 (cutScalarDelta = 1500보다 훨씬 작음)

    const startQ = axisAngleQuat(0, 1, 0, 0, false);
    const nextQ = axisAngleQuat(0, 1, 0, 20, false);
    const boneBQ = axisAngleQuat(1, 0, 0, 45, false);

    expect(
      interp.pushSample(
        makePose({
          kind: "vrm-joint-pose",
          sequence: 1,
          position: { x: 0, y: 1, z: 0 },
          quaternion: startQ,
          scalarParam: boneATag,
        }),
        1_000,
      ),
    ).toBe("snapped");
    expect(interp.getCurrentPose()?.kind).toBe("vrm-joint-pose");
    expect(interp.getCurrentPose()?.scalarParam).toBe(boneATag);

    // 같은 아바타·본 태그의 연속 업데이트는 부드럽게 보간
    expect(
      interp.pushSample(
        makePose({
          kind: "vrm-joint-pose",
          sequence: 2,
          position: { x: 0.05, y: 1, z: 0 },
          quaternion: nextQ,
          scalarParam: boneATag,
        }),
        1_008,
      ),
    ).toBe("interpolating");
    const mid = interp.step(1_016)!;
    expect(mid.kind).toBe("vrm-joint-pose");
    expect(mid.scalarParam).toBe(boneATag);
    expect(mid.position.x).toBeGreaterThan(0);
    expect(mid.position.x).toBeLessThan(0.05);

    // 다른 본 태그(delta=1)로 바뀌면 교차 블렌딩 없이 즉시 스냅
    expect(
      interp.pushSample(
        makePose({
          kind: "vrm-joint-pose",
          sequence: 3,
          position: { x: 0.2, y: 1.1, z: -0.1 },
          quaternion: boneBQ,
          scalarParam: boneBTag,
        }),
        1_024,
      ),
    ).toBe("snapped");
    expect(interp.isSettled()).toBe(true);
    const snapped = interp.getCurrentPose()!;
    expect(snapped.kind).toBe("vrm-joint-pose");
    expect(snapped.scalarParam).toBe(boneBTag);
    expect(snapped.position).toEqual({ x: 0.2, y: 1.1, z: -0.1 });
    expect(snapped.quaternion.x).toBeCloseTo(boneBQ.x, 6);
    expect(snapped.quaternion.y).toBeCloseTo(boneBQ.y, 6);
    expect(snapped.quaternion.z).toBeCloseTo(boneBQ.z, 6);
    expect(snapped.quaternion.w).toBeCloseTo(boneBQ.w, 6);
  });
});
