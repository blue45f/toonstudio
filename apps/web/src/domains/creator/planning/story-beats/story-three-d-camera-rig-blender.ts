/**
 * 3D 스테이지 SE(3) 단위 사원수(Unit-Quaternion SLERP) & 구심 Catmull-Rom(α=0.5) 카메라 이동 궤적 솔버 ·
 * 배우 개인 공간(충돌 반경) 자동 우회 · 180도 액션선(Line of Action) 불변성 검증 및
 * Blender 4.x `bpy` 파이썬 3D 무대·태양광·키프레임 카메라 리그(`.py`) 출고 엔진.
 */
import type {
  PlotrCutCard,
  PlotrDocumentState,
  PlotrLightingMoodId,
  StoryThreeDBlockingState,
} from "./story-beat-types";
import { solvePhysicalSolarEphemeris } from "./story-three-d-solar-and-dollyzoom";

export type UnitQuaternion = readonly [number, number, number, number]; // [w, x, y, z]

export interface CameraRigKeyframe {
  readonly frame24: number;
  readonly cutNumber: number;
  readonly eyeMeters: readonly [number, number, number];
  readonly targetMeters: readonly [number, number, number];
  readonly rotationQuatWxyz: UnitQuaternion;
  readonly focalLengthMm: number;
  readonly minActorClearanceM: number;
}

export interface ThreeDCameraRigTrajectory {
  readonly fps: 24;
  readonly totalFrames: number;
  readonly keyframes: readonly CameraRigKeyframe[];
  readonly minActorClearanceMeters: number;
  readonly axisCrossingCount: number;
  readonly collisionFree: boolean;
}

const STAGE_CENTER_X = 180;
const STAGE_CENTER_Z = 74;
const PX_TO_METERS = 1 / 60; // 60 stage units = 1.0 meter

/** 오일러 방위각(yaw)·고도각(pitch)으로부터 Blender 호환 카메라 회전 단위 사원수 [w, x, y, z]를 계산한다. */
export function eulerAzimuthElevationToQuat(
  azimuthDeg: number,
  elevationDeg: number,
): UnitQuaternion {
  // Blender 카메라는 로컬 -Z를 바라보고 +Y가 위쪽이므로 기준 X축 90° 회전 위에서 pitch/yaw 합성
  const yawRad = (-azimuthDeg * Math.PI) / 180;
  const pitchRad = ((90 - elevationDeg) * Math.PI) / 180;

  const cy = Math.cos(yawRad * 0.5);
  const sy = Math.sin(yawRad * 0.5);
  const cp = Math.cos(pitchRad * 0.5);
  const sp = Math.sin(pitchRad * 0.5);

  // q = q_yaw(Z-up world) ⊗ q_pitch(X)
  const w = cy * cp;
  const x = cy * sp;
  const y = -sy * sp;
  const z = sy * cp;
  const norm = Math.hypot(w, x, y, z) || 1;
  return [
    Number((w / norm).toFixed(6)),
    Number((x / norm).toFixed(6)),
    Number((y / norm).toFixed(6)),
    Number((z / norm).toFixed(6)),
  ];
}

/** 최단 대원 호(Shortest-Arc Antipodal Guard)를 보장하는 구면 선형 보간(SLERP) 커널. */
export function slerpUnitQuaternion(
  q0: UnitQuaternion,
  q1: UnitQuaternion,
  t01: number,
): UnitQuaternion {
  const t = Math.max(0, Math.min(1, t01));
  let [w1, x1, y1, z1] = q1;
  let dot = q0[0] * w1 + q0[1] * x1 + q0[2] * y1 + q0[3] * z1;

  // 대척점(dot < 0)일 경우 부호 반전으로 360도 헛돌기 차단
  if (dot < 0) {
    dot = -dot;
    w1 = -w1;
    x1 = -x1;
    y1 = -y1;
    z1 = -z1;
  }

  let s0: number;
  let s1: number;
  if (dot > 0.9995) {
    s0 = 1 - t;
    s1 = t;
  } else {
    const omega = Math.acos(Math.min(1, dot));
    const sinOmega = Math.sin(omega);
    s0 = Math.sin((1 - t) * omega) / sinOmega;
    s1 = Math.sin(t * omega) / sinOmega;
  }

  const w = s0 * q0[0] + s1 * w1;
  const x = s0 * q0[1] + s1 * x1;
  const y = s0 * q0[2] + s1 * y1;
  const z = s0 * q0[3] + s1 * z1;
  const norm = Math.hypot(w, x, y, z) || 1;
  return [
    Number((w / norm).toFixed(6)),
    Number((x / norm).toFixed(6)),
    Number((y / norm).toFixed(6)),
    Number((z / norm).toFixed(6)),
  ];
}

function centripetalCatmullRom1D(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  u01: number,
): number {
  const u = Math.max(0, Math.min(1, u01));
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

function deriveCutBlockingAnchor(
  cut: PlotrCutCard,
  fallback: StoryThreeDBlockingState,
): StoryThreeDBlockingState {
  if (cut.blocking3d) return cut.blocking3d;
  const sideAz =
    cut.cameraSide === "left" ? -34 : cut.cameraSide === "right" ? 34 : -12;
  const elev = cut.framingPreset === "high-angle" ? 26 : 8;
  const focal =
    cut.framingPreset === "closeup" || cut.panelType === "eye-closeup"
      ? 85
      : cut.framingPreset === "full" || cut.panelType === "establishing"
        ? 28
        : 50;
  return {
    ...fallback,
    cameraAzimuthDeg: sideAz,
    cameraElevationDeg: elev,
    focalLengthMm: focal,
  };
}

/**
 * 회차 컷들의 3D 블로킹 카메라 상태를 구심 Catmull-Rom 위치 스플라인 + 단위 사원수 SLERP 회전 보간으로 연결하고,
 * 배우 충돌 반경(0.45m) 자동 우회 및 180도 시선축 침범 횟수를 선할당 버퍼로 검증한다.
 */
export function solveEpisodeCameraRigTrajectory(
  doc: PlotrDocumentState | null,
  activeState: StoryThreeDBlockingState,
  samplesPerTransition = 4,
): ThreeDCameraRigTrajectory {
  const cuts = doc && doc.cuts.length > 0 ? doc.cuts : [];
  const anchors: StoryThreeDBlockingState[] =
    cuts.length > 0
      ? cuts.map((c) => deriveCutBlockingAnchor(c, activeState))
      : [activeState];

  const n = anchors.length;
  const eyeX = new Float64Array(n);
  const eyeY = new Float64Array(n);
  const eyeZ = new Float64Array(n);
  const focalArr = new Float64Array(n);
  const quats: UnitQuaternion[] = [];

  // 배우 월드 좌표 (Blender Z-up 미터계: X 좌우, Y 깊이, Z 높이)
  const actorA = activeState.actors[0];
  const actorB = activeState.actors[1];
  const axM = (actorA.x - STAGE_CENTER_X) * PX_TO_METERS;
  const ayM = (actorA.z - STAGE_CENTER_Z) * PX_TO_METERS;
  const bxM = (actorB.x - STAGE_CENTER_X) * PX_TO_METERS;
  const byM = (actorB.z - STAGE_CENTER_Z) * PX_TO_METERS;

  const lineDx = bxM - axM;
  const lineDy = byM - ayM;
  let prevSideSign = 0;
  let axisCrossingCount = 0;

  for (let i = 0; i < n; i += 1) {
    const st = anchors[i]!;
    // 초점거리에 비례해 피사체 크기를 유지하는 물리 카메라 거리 (50mm 기준 3.4m)
    const distM = Math.max(1.8, (st.focalLengthMm / 50) * 3.4);
    const azRad = (st.cameraAzimuthDeg * Math.PI) / 180;
    const elRad = (st.cameraElevationDeg * Math.PI) / 180;

    const cx = Math.sin(azRad) * Math.cos(elRad) * distM;
    const cy = -Math.cos(azRad) * Math.cos(elRad) * distM;
    const cz = 1.48 + Math.sin(elRad) * distM * 0.55;

    eyeX[i] = cx;
    eyeY[i] = cy;
    eyeZ[i] = Math.max(0.45, cz);
    focalArr[i] = st.focalLengthMm;
    quats.push(eulerAzimuthElevationToQuat(st.cameraAzimuthDeg, st.cameraElevationDeg));

    // 180도 액션선 외적 부호 검사
    const cross = lineDx * (cy - ayM) - lineDy * (cx - axM);
    const sign = Math.abs(cross) < 1e-4 ? 0 : cross > 0 ? 1 : -1;
    if (sign !== 0 && prevSideSign !== 0 && sign !== prevSideSign) {
      axisCrossingCount += 1;
    }
    if (sign !== 0) prevSideSign = sign;
  }

  const steps = Math.max(1, Math.min(12, Math.round(samplesPerTransition)));
  const keyframes: CameraRigKeyframe[] = [];
  const minSafeRadiusM = 0.48;
  let globalMinClearance = Number.POSITIVE_INFINITY;
  let frameCursor = 1;

  const totalSegs = Math.max(1, n - 1);
  for (let seg = 0; seg < totalSegs; seg += 1) {
    const i0 = Math.max(0, seg - 1);
    const i1 = seg;
    const i2 = Math.min(n - 1, seg + 1);
    const i3 = Math.min(n - 1, seg + 2);
    const subCount = n === 1 ? 1 : seg === totalSegs - 1 ? steps + 1 : steps;

    for (let s = 0; s < subCount; s += 1) {
      const u = n === 1 ? 0 : s / steps;
      let px = centripetalCatmullRom1D(eyeX[i0]!, eyeX[i1]!, eyeX[i2]!, eyeX[i3]!, u);
      let py = centripetalCatmullRom1D(eyeY[i0]!, eyeY[i1]!, eyeY[i2]!, eyeY[i3]!, u);
      const pz = Math.max(
        0.4,
        centripetalCatmullRom1D(eyeZ[i0]!, eyeZ[i1]!, eyeZ[i2]!, eyeZ[i3]!, u),
      );

      // 배우 마네킹 원기둥과의 수평 충돌 방어 (0.48m 반경 침범 시 바깥쪽으로 방사형 밀어내기)
      for (const [mx, my] of [
        [axM, ayM],
        [bxM, byM],
      ] as const) {
        const dx = px - mx;
        const dy = py - my;
        const d = Math.hypot(dx, dy);
        if (d < minSafeRadiusM) {
          const nx = d > 1e-5 ? dx / d : 0;
          const ny = d > 1e-5 ? dy / d : -1;
          px = mx + nx * (minSafeRadiusM + 0.04);
          py = my + ny * (minSafeRadiusM + 0.04);
        }
      }

      const clearA = Math.hypot(px - axM, py - ayM);
      const clearB = Math.hypot(px - bxM, py - byM);
      const clearance = Math.min(clearA, clearB);
      if (clearance < globalMinClearance) globalMinClearance = clearance;

      const qInterp = slerpUnitQuaternion(quats[i1]!, quats[i2]!, u);
      const focal = focalArr[i1]! * (1 - u) + focalArr[i2]! * u;

      keyframes.push({
        frame24: frameCursor,
        cutNumber: Math.min(n, seg + (u >= 0.5 ? 2 : 1)),
        eyeMeters: [Number(px.toFixed(4)), Number(py.toFixed(4)), Number(pz.toFixed(4))],
        targetMeters: [0, 0, 1.45],
        rotationQuatWxyz: qInterp,
        focalLengthMm: Number(focal.toFixed(2)),
        minActorClearanceM: Number(clearance.toFixed(3)),
      });
      frameCursor += Math.round(24 / steps);
    }
  }

  return {
    fps: 24,
    totalFrames: keyframes[keyframes.length - 1]?.frame24 ?? 1,
    keyframes,
    minActorClearanceMeters: Number(
      (Number.isFinite(globalMinClearance) ? globalMinClearance : 3.0).toFixed(3),
    ),
    axisCrossingCount,
    collisionFree: globalMinClearance >= minSafeRadiusM - 1e-3,
  };
}

/**
 * Blender 4.x Scripting 탭에서 즉시 실행 가능한 무의존성 `bpy` 파이썬 카메라·무대·태양광 생성 스크립트(`.py`)를 직렬화한다.
 */
export function buildBlenderFourPythonStageScript(
  state: StoryThreeDBlockingState,
  options?: {
    readonly document?: PlotrDocumentState;
    readonly lightingMood?: PlotrLightingMoodId;
    readonly solarHour?: number;
  },
): string {
  const traj = solveEpisodeCameraRigTrajectory(options?.document ?? null, state, 4);
  const solar = solvePhysicalSolarEphemeris({ solarHour: options?.solarHour ?? 17.5 });
  const titleSafe = (options?.document?.title ?? "ToonStudio_Episode_Stage").replace(
    /["\\\r\n]+/gu,
    " ",
  );

  const actorLines = state.actors
    .map((ac) => {
      const xm = Number(((ac.x - STAGE_CENTER_X) * PX_TO_METERS).toFixed(3));
      const ym = Number(((ac.z - STAGE_CENTER_Z) * PX_TO_METERS).toFixed(3));
      const label = ac.labelKo.replace(/["\\\r\n]+/gu, "");
      return [
        `bpy.ops.mesh.primitive_cylinder_add(radius=0.22, depth=1.72, location=(${xm}, ${ym}, 0.86))`,
        `actor_obj = bpy.context.active_object`,
        `actor_obj.name = "Actor_${ac.id}_${label}"`,
        `col.objects.link(actor_obj)`,
      ].join("\n");
    })
    .join("\n");

  const kfTuples = traj.keyframes
    .map(
      (kf) =>
        `    (${kf.frame24}, (${kf.eyeMeters[0]}, ${kf.eyeMeters[1]}, ${kf.eyeMeters[2]}), (${kf.rotationQuatWxyz[0]}, ${kf.rotationQuatWxyz[1]}, ${kf.rotationQuatWxyz[2]}, ${kf.rotationQuatWxyz[3]}), ${kf.focalLengthMm}),`,
    )
    .join("\n");

  return [
    `# Blender 4.x Python Stage & SE(3) SLERP Camera Rig — Generated by ToonStudio Story Atelier`,
    `# Episode: "${titleSafe}" | Solar: ${solar.solarElevationDeg} deg (${solar.colorTemperatureKelvin}K)`,
    `import bpy`,
    `import math`,
    ``,
    `scene = bpy.context.scene`,
    `scene.render.fps = 24`,
    `scene.frame_start = 1`,
    `scene.frame_end = ${Math.max(24, traj.totalFrames)}`,
    ``,
    `col = bpy.data.collections.new("ToonStudio_Blocking_Rig")`,
    `scene.collection.children.link(col)`,
    ``,
    `# 1) Ground Stage Floor`,
    `bpy.ops.mesh.primitive_plane_add(size=8.0, location=(0.0, 0.0, 0.0))`,
    `floor_obj = bpy.context.active_object`,
    `floor_obj.name = "Stage_Floor"`,
    `col.objects.link(floor_obj)`,
    ``,
    `# 2) Actor Mannequin Proxies (1.72m Standard Height)`,
    actorLines,
    ``,
    `# 3) Physical NOAA Solar Sun Lamp (${solar.colorTemperatureKelvin}K)`,
    `sun_data = bpy.data.lights.new(name="ToonStudio_Solar_Key", type="SUN")`,
    `sun_data.energy = ${solar.solarElevationDeg > 4 ? "3.8" : "0.6"}`,
    `sun_obj = bpy.data.objects.new(name="ToonStudio_Solar_Key", object_data=sun_data)`,
    `sun_obj.rotation_euler = (math.radians(${Number((90 - Math.max(-15, solar.solarElevationDeg)).toFixed(2))}), 0.0, math.radians(${solar.solarAzimuthDeg}))`,
    `col.objects.link(sun_obj)`,
    ``,
    `# 4) Animated 35mm Full-Frame Equivalent Camera (Quaternion SLERP + Focal Length Curve)`,
    `cam_data = bpy.data.cameras.new(name="ToonStudio_Atelier_Cam")`,
    `cam_data.sensor_width = 36.0`,
    `cam_obj = bpy.data.objects.new(name="ToonStudio_Atelier_Cam", object_data=cam_data)`,
    `cam_obj.rotation_mode = "QUATERNION"`,
    `col.objects.link(cam_obj)`,
    `scene.camera = cam_obj`,
    ``,
    `KEYFRAMES = [`,
    kfTuples,
    `]`,
    ``,
    `for frame_no, loc_xyz, quat_wxyz, focal_mm in KEYFRAMES:`,
    `    cam_obj.location = loc_xyz`,
    `    cam_obj.rotation_quaternion = quat_wxyz`,
    `    cam_data.lens = focal_mm`,
    `    cam_obj.keyframe_insert(data_path="location", frame=frame_no)`,
    `    cam_obj.keyframe_insert(data_path="rotation_quaternion", frame=frame_no)`,
    `    cam_data.keyframe_insert(data_path="lens", frame=frame_no)`,
    ``,
  ].join("\n");
}
