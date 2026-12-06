/**
 * Verlet/감쇠 스프링 머리카락·망토·스커트 물리 엔진,
 * 3점 컷 조명 동기화 및 해부학 근육·관절 가이드 계산 모듈.
 */

import {
  DEFAULT_SPRING_PARAMS,
  LIGHTING_MOOD_SPECS,
  clampNumber,
  degToRad,
  round3,
  type ActorAnatomyGuide,
  type ActorLightingSyncEntry,
  type CutLightingSyncResult,
  type GltfVrmSpringBoneGroup,
  type LightingMoodId,
  type MultiActorStageState,
  type SimulatedSpringChain,
  type SpringChainKind,
  type SpringNode3D,
  type SpringPhysicsParams,
  type SpringSimulationResult,
  type StageActor,
  type StageLightingAtmosphere,
  type ThreePointLightChannel,
  type TorsoCapsule3D,
  type Vec3,
} from "./multi-actor-stage-types";

const EPS = 1e-6;

export function projectPointOutsideCapsule(
  point: Vec3,
  capsule: TorsoCapsule3D,
  marginM = 0.02,
): { readonly position: Vec3; readonly collided: boolean } {
  const [ax, ay, az] = capsule.centerBottom;
  const [bx, by, bz] = capsule.centerTop;
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  const apx = point[0] - ax;
  const apy = point[1] - ay;
  const apz = point[2] - az;
  const t = abLenSq > EPS ? clampNumber((apx * abx + apy * aby + apz * abz) / abLenSq, 0, 1) : 0;
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;

  const dx = point[0] - cx;
  const dy = point[1] - cy;
  const dz = point[2] - cz;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const minDist = capsule.radiusM + marginM;

  if (dist >= minDist) return { position: point, collided: false };
  if (dist <= EPS) return { position: [cx + minDist, cy, cz], collided: true };
  const scale = minDist / dist;
  return { position: [cx + dx * scale, cy + dy * scale, cz + dz * scale], collided: true };
}

function simulateSingleChain(
  kind: SpringChainKind,
  actor: StageActor,
  windVec: Vec3,
  gravityMs2: number,
  stiffness: number,
  damping: number,
  steps: number,
): SimulatedSpringChain {
  const heightM = actor.halfExtents[1] * 2;
  const [ax, , az] = actor.position;
  const r = actor.torsoCapsule.radiusM;
  const nodeCount = 6;
  const dtSq = (1 / 60) * (1 / 60);

  const metaByKind = {
    hair: {
      labelKo: "머리카락 체인",
      labelEn: "Hair Strands",
      anchor: [round3(ax - r * 0.42), round3(heightM * 0.91), round3(az - 0.04)] as Vec3,
      segLen: round3(clampNumber(heightM * 0.062, 0.075, 0.125)),
      windScale: 1.35,
      restDir: [-0.22, -0.96, -0.15] as Vec3,
    },
    cape: {
      labelKo: "망토·코트 자락",
      labelEn: "Cape / Coat Tail",
      anchor: [round3(ax - r * 0.85), round3(heightM * 0.78), round3(az - r * 0.45)] as Vec3,
      segLen: round3(clampNumber(heightM * 0.105, 0.13, 0.21)),
      windScale: 1.15,
      restDir: [-0.28, -0.94, -0.2] as Vec3,
    },
    skirt: {
      labelKo: "스커트 자락",
      labelEn: "Skirt Hem",
      anchor: [round3(ax + r * 0.95), round3(heightM * 0.52), round3(az + 0.02)] as Vec3,
      segLen: round3(clampNumber(heightM * 0.068, 0.08, 0.14)),
      windScale: 0.92,
      restDir: [0.32, -0.94, 0.08] as Vec3,
    },
  } as const;

  const meta = metaByKind[kind];
  const restLen = Math.hypot(meta.restDir[0], meta.restDir[1], meta.restDir[2]);
  const restUnit: Vec3 = [meta.restDir[0] / restLen, meta.restDir[1] / restLen, meta.restDir[2] / restLen];

  const pos: [number, number, number][] = [];
  const prev: [number, number, number][] = [];
  const restPos: Vec3[] = [];
  for (let i = 0; i < nodeCount; i += 1) {
    const p: [number, number, number] = [
      meta.anchor[0] + restUnit[0] * meta.segLen * i,
      Math.max(0.03, meta.anchor[1] + restUnit[1] * meta.segLen * i),
      meta.anchor[2] + restUnit[2] * meta.segLen * i,
    ];
    pos.push([...p]);
    prev.push([...p]);
    restPos.push([p[0], p[1], p[2]]);
  }

  const velRetention = clampNumber(1 - damping * 0.28, 0.65, 0.985);
  const stiffnessAccel = 18 + stiffness * 78;
  const windHorizMag = Math.hypot(windVec[0], windVec[2]);

  for (let step = 0; step < steps; step += 1) {
    for (let i = 1; i < nodeCount; i += 1) {
      const cur = pos[i];
      const old = prev[i];
      const target = restPos[i];
      if (!cur || !old || !target) continue;
      const vx = (cur[0] - old[0]) * velRetention;
      const vy = (cur[1] - old[1]) * velRetention;
      const vz = (cur[2] - old[2]) * velRetention;
      const tipFactor = 0.45 + (i / (nodeCount - 1)) * 0.85;
      const flutter = Math.sin(step * 0.22 + i * 0.85) * 0.08 * windHorizMag;

      const axForce = windVec[0] * meta.windScale * tipFactor + (target[0] - cur[0]) * stiffnessAccel;
      const ayForce = -gravityMs2 + Math.abs(flutter) * 0.25 + (target[1] - cur[1]) * stiffnessAccel * 0.65;
      const azForce = (windVec[2] + flutter) * meta.windScale * tipFactor + (target[2] - cur[2]) * stiffnessAccel;

      prev[i] = [cur[0], cur[1], cur[2]];
      pos[i] = [
        cur[0] + vx + axForce * dtSq,
        Math.max(0.02, cur[1] + vy + ayForce * dtSq),
        cur[2] + vz + azForce * dtSq,
      ];
    }

    for (let iter = 0; iter < 3; iter += 1) {
      pos[0] = [meta.anchor[0], meta.anchor[1], meta.anchor[2]];
      for (let i = 1; i < nodeCount; i += 1) {
        const p0 = pos[i - 1];
        const p1 = pos[i];
        if (!p0 || !p1) continue;
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const dz = p1[2] - p0[2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist > EPS) {
          const ratio = meta.segLen / dist;
          p1[0] = p0[0] + dx * ratio;
          p1[1] = Math.max(0.02, p0[1] + dy * ratio);
          p1[2] = p0[2] + dz * ratio;
        }
        const projected = projectPointOutsideCapsule(p1, actor.torsoCapsule, 0.02);
        p1[0] = projected.position[0];
        p1[1] = Math.max(0.02, projected.position[1]);
        p1[2] = projected.position[2];
      }
    }
  }

  let capsuleViolations = 0;
  const nodes: SpringNode3D[] = pos.map((p, idx) => {
    if (idx > 0 && projectPointOutsideCapsule(p, actor.torsoCapsule, 0.015).collided) {
      capsuleViolations += 1;
    }
    const prevNode = idx > 0 ? (pos[idx - 1] ?? p) : p;
    const segDist = idx > 0 ? Math.hypot(p[0] - prevNode[0], p[1] - prevNode[1], p[2] - prevNode[2]) : meta.segLen;
    return {
      index: idx,
      x: round3(p[0]),
      y: round3(p[1]),
      z: round3(p[2]),
      tension: idx > 0 ? round3(Math.abs(segDist - meta.segLen) / meta.segLen) : 0,
    };
  });

  const restTip = restPos[nodeCount - 1] ?? meta.anchor;
  const solvedTip = nodes[nodeCount - 1] ?? { index: 0, x: meta.anchor[0], y: meta.anchor[1], z: meta.anchor[2], tension: 0 };

  return {
    id: `${actor.id}-${kind}`,
    kind,
    labelKo: meta.labelKo,
    labelEn: meta.labelEn,
    anchor: meta.anchor,
    segmentLengthM: meta.segLen,
    nodes,
    tipDisplacementM: round3(Math.hypot(solvedTip.x - restTip[0], solvedTip.y - restTip[1], solvedTip.z - restTip[2])),
    capsuleViolations,
  };
}

export function simulateSpringClothHair(
  actor: StageActor,
  input: Partial<SpringPhysicsParams> = {},
): SpringSimulationResult {
  const windAngleDeg = round3(clampNumber(input.windAngleDeg ?? DEFAULT_SPRING_PARAMS.windAngleDeg, -180, 180));
  const windSpeedMs = round3(clampNumber(input.windSpeedMs ?? DEFAULT_SPRING_PARAMS.windSpeedMs, 0, 18));
  const gravityMs2 = round3(clampNumber(input.gravityMs2 ?? DEFAULT_SPRING_PARAMS.gravityMs2, 1.0, 20.0));
  const stiffness = round3(clampNumber(input.stiffness ?? DEFAULT_SPRING_PARAMS.stiffness, 0.05, 1.0));
  const damping = round3(clampNumber(input.damping ?? DEFAULT_SPRING_PARAMS.damping, 0.05, 0.95));
  const steps = Math.round(clampNumber(input.steps ?? DEFAULT_SPRING_PARAMS.steps, 1, 120));
  const enabledChains: readonly SpringChainKind[] =
    input.enabledChains && input.enabledChains.length > 0
      ? input.enabledChains
      : DEFAULT_SPRING_PARAMS.enabledChains;

  const windRad = degToRad(windAngleDeg);
  const windForceScale = windSpeedMs * 1.45;
  const windVector: Vec3 = [
    round3(Math.cos(windRad) * windForceScale),
    round3(windSpeedMs * 0.08),
    round3(Math.sin(windRad) * windForceScale),
  ];

  const chains = enabledChains.map((kind) =>
    simulateSingleChain(kind, actor, windVector, gravityMs2, stiffness, damping, steps),
  );
  const totalCapsuleViolations = chains.reduce((acc, item) => acc + item.capsuleViolations, 0);

  const jointGroups: readonly GltfVrmSpringBoneGroup[] = chains.map((chain) => ({
    name: chain.id,
    kind: chain.kind,
    stiffnessForce: round3(stiffness * (chain.kind === "hair" ? 1.15 : chain.kind === "skirt" ? 0.95 : 0.78)),
    gravityPower: round3(gravityMs2 / 9.81),
    gravityDir: [0, -1, 0],
    dragForce: round3(damping),
    hitRadius: chain.kind === "cape" ? 0.035 : 0.02,
    jointCount: chain.nodes.length,
  }));

  return {
    params: { windAngleDeg, windSpeedMs, gravityMs2, stiffness, damping, steps, enabledChains },
    windVector,
    chains,
    totalCapsuleViolations,
    springBoneExport: {
      schema: "gltf-vrm-springbone/1.0",
      windVector,
      colliderCapsule: actor.torsoCapsule,
      jointGroups,
    },
  };
}

export function kelvinToHex(kelvin: number): string {
  const temp = clampNumber(kelvin, 1800, 12000) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }
  const toByte = (v: number) => Math.round(clampNumber(v, 0, 255)).toString(16).padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function sphericalToDirection(azimuthDeg: number, elevationDeg: number): Vec3 {
  const az = degToRad(azimuthDeg);
  const el = degToRad(elevationDeg);
  const cosEl = Math.cos(el);
  return [round3(Math.sin(az) * cosEl), round3(Math.sin(el)), round3(Math.cos(az) * cosEl)];
}

const STAGE_ATMOSPHERE_BY_MOOD: Readonly<Record<LightingMoodId, StageLightingAtmosphere>> = {
  "morning-sun": {
    skyTopHex: "#87C2E8",
    horizonHex: "#F7DC94",
    groundHex: "#C7AF88",
    keyBeamHex: "#FFE7AD",
    keyBeamOpacity: 0.34,
    fillWashHex: "#B8DCF4",
    rimGlowHex: "#FFF4C8",
    shadowColorHex: "#2E3A46",
    shadowOpacity: 0.32,
  },
  "sunset-backlight": {
    skyTopHex: "#D66542",
    horizonHex: "#F5A25D",
    groundHex: "#69392E",
    keyBeamHex: "#FF9F54",
    keyBeamOpacity: 0.42,
    fillWashHex: "#E88B61",
    rimGlowHex: "#FFC573",
    shadowColorHex: "#261614",
    shadowOpacity: 0.44,
  },
  "night-neon": {
    skyTopHex: "#102438",
    horizonHex: "#1E667D",
    groundHex: "#0E1D2B",
    keyBeamHex: "#5BC8F2",
    keyBeamOpacity: 0.38,
    fillWashHex: "#EA885B",
    rimGlowHex: "#7EE4FF",
    shadowColorHex: "#08121B",
    shadowOpacity: 0.48,
  },
  "indoor-fluorescent": {
    skyTopHex: "#C4D3DD",
    horizonHex: "#DFE6EB",
    groundHex: "#95A1AA",
    keyBeamHex: "#EBF5FC",
    keyBeamOpacity: 0.28,
    fillWashHex: "#D5E1E8",
    rimGlowHex: "#D4EBF9",
    shadowColorHex: "#364047",
    shadowOpacity: 0.26,
  },
};

export function buildCutLightingSync(
  stage: MultiActorStageState,
  moodId: LightingMoodId,
): CutLightingSyncResult {
  const spec = LIGHTING_MOOD_SPECS[moodId];
  const atmosphere = STAGE_ATMOSPHERE_BY_MOOD[moodId];
  const count = Math.max(1, stage.actors.length);
  const stageCentroid: Vec3 = [
    round3(stage.actors.reduce((sum, a) => sum + a.position[0], 0) / count),
    round3(stage.actors.reduce((sum, a) => sum + a.halfExtents[1], 0) / count),
    round3(stage.actors.reduce((sum, a) => sum + a.position[2], 0) / count),
  ];

  const keyLight: ThreePointLightChannel = {
    role: "key",
    labelKo: "주광 (Key)",
    labelEn: "Key Light",
    ...spec.key,
    directionVec3: sphericalToDirection(spec.key.azimuthDeg, spec.key.elevationDeg),
    colorHex: kelvinToHex(spec.key.kelvin),
  };
  const fillLight: ThreePointLightChannel = {
    role: "fill",
    labelKo: "보조광 (Fill)",
    labelEn: "Fill Light",
    ...spec.fill,
    directionVec3: sphericalToDirection(spec.fill.azimuthDeg, spec.fill.elevationDeg),
    colorHex: kelvinToHex(spec.fill.kelvin),
  };
  const rimLight: ThreePointLightChannel = {
    role: "rim",
    labelKo: "역광 테두리 (Rim)",
    labelEn: "Rim Light",
    ...spec.rim,
    directionVec3: sphericalToDirection(spec.rim.azimuthDeg, spec.rim.elevationDeg),
    colorHex: kelvinToHex(spec.rim.kelvin),
  };

  const shadowAzimuthDeg = ((keyLight.azimuthDeg + 180 + 540) % 360) - 180;
  const shadowLengthRatio = round3(clampNumber(1 / Math.tan(degToRad(Math.max(14, keyLight.elevationDeg))), 0.35, 2.8));
  const shadowRad = degToRad(shadowAzimuthDeg);
  const shadowOffsetXRatio = round3(Math.sin(shadowRad) * shadowLengthRatio);
  const shadowOffsetZRatio = round3(Math.cos(shadowRad) * shadowLengthRatio);
  const rimSin = Math.sin(degToRad(rimLight.azimuthDeg));
  const rimSide: "left" | "right" | "center" = Math.abs(rimSin) < 0.14 ? "center" : rimSin > 0 ? "right" : "left";

  const actorSync: readonly ActorLightingSyncEntry[] = stage.actors.map((actor) => {
    const relAz = ((keyLight.azimuthDeg - actor.yawDeg + 540) % 360) - 180;
    const keyHighlightSide = Math.abs(relAz) < 18 ? "center" : relAz > 0 ? "right" : "left";
    return {
      actorId: actor.id,
      shadowAzimuthDeg: round3(shadowAzimuthDeg),
      shadowLengthRatio,
      shadowOffsetXRatio,
      shadowOffsetZRatio,
      keyHighlightSide,
      rimSide,
      rimIntensity: rimLight.intensity,
    };
  });

  return {
    moodId,
    labelKo: spec.labelKo,
    labelEn: spec.labelEn,
    stageCentroid,
    lights: [keyLight, fillLight, rimLight],
    actorSync,
    atmosphere,
  };
}

export function buildActorAnatomyGuide(actor: StageActor): ActorAnatomyGuide {
  const heightM = actor.halfExtents[1] * 2;
  const headUnit = heightM / actor.proportion.headCount;
  return {
    headRadiusM: round3(headUnit * 0.48),
    headCenterY: round3(heightM - headUnit * 0.5),
    clavicleY: round3(heightM - headUnit * 1.32),
    shoulderHalfWidthM: round3(actor.halfExtents[0] * 0.94),
    ribcageTopY: round3(heightM - headUnit * 1.42),
    ribcageBottomY: round3(heightM * 0.57),
    pelvisY: round3(heightM * 0.49),
    pelvisHalfWidthM: round3(actor.halfExtents[0] * 0.64),
    kneeY: round3(heightM * 0.25 * (0.94 + 0.06 * actor.proportion.limbRatio)),
    elbowY: round3(heightM * 0.61),
  };
}
