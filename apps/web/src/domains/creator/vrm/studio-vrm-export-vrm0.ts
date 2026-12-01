/**
 * VRM 1.0 파일 → VRM 0.0 파일. VRM 1.0 을 읽지 못하는 앱(UniVRM 0.x 기반 앱 등)에 넘길 호환 파일을 만든다.
 *
 * 내보내기는 언제나 VRM 1.0 으로 만들고(검증·재적재 경로가 그쪽에 있다), 이 모듈이 GLB 를 다시 읽어
 * VRM 0.0 확장 하나로 옮겨 쓴다. three-vrm 3.5.5 의 VRM 0.0 가져오기 경로(REA 증거 원장: three-vrm-core
 * `ev_20b5d707…`, three-vrm-materials-v0compat `ev_030e829c…`, three-vrm-springbone `ev_0e30bb1d…`)를
 * 거꾸로 따랐다.
 *
 * VRM 0.0 에 자리가 없어 옮기지 못하는 것:
 *  - 표정의 override(눈 깜빡임·시선·입모양 막기)와 재질 색·텍스처 바인드.
 *  - 이용 조건 가운데 정치·종교, 반사회·혐오, 크레딧 표기, 개변, 저작권 표기. 재배포를 허용하지 않으면
 *    라이선스를 "Redistribution_Prohibited" 로, 허용하면 "Other"(VRM 퍼블릭 라이선스 링크)로 적는다.
 *  - 스프링 마디별 반경. VRM 0.0 은 묶음마다 반경 하나라, 정지한 가닥을 밀지 않는 범위에서 마디 반경의 평균을 쓴다.
 *  - 캡슐 콜라이더. 반경 1/4 간격의 구 사슬로 바꾼다 — 구는 캡슐 안에 있어 정지 헤어를 더 밀지 않는다.
 *
 * VRM 0.x 가 필수로 두는 chest·neck 이 없으면(생성 리그) 척추와 어깨선 가운데에 chest, 어깨선에서 머리 쪽 1/3 에 neck 을
 * 끼워 넣고, 위쪽 몸통의 spine 가중치를 chest 에 나눠 실으며, 척추에 붙은 몸통·목 콜라이더 구 가운데 피벗보다 위의 구는
 * chest·neck 으로 옮긴다 — 0.x 앱이 chest·neck 을 돌려도 팔·머리와 몸통 피부·콜라이더가 함께 움직인다.
 */

import { studioVrmExportError } from "./studio-vrm-export-error";
import { readStudioVrmExportGlb, writeStudioVrmExportGlb } from "./studio-vrm-export-glb-container";
import { buildStudioVrm0MaterialProperty } from "./studio-vrm-export-vrm0-materials";
import {
  insertStudioVrm0ChestAndNeck,
  moveStudioVrmSpringTipWeights,
  rotateStudioVrmGlbToVrm0Space,
  skinStudioVrm0Chest,
  studioVrm0ChestNeckReattach,
  studioVrm0RestWorldMatrices,
  studioVrm0TransformPoint,
  studioVrm0UnityVector,
  type StudioVrm0Reattach,
  type StudioVrm0Vec3,
} from "./studio-vrm-export-vrm0-geometry";

type Json = Record<string, unknown>;

export const STUDIO_VRM0_EXPORTER_VERSION = "ToonStudio Studio VRM Exporter (VRM 0.0)";

const VRM1_EXTENSIONS = ["VRMC_vrm", "VRMC_springBone", "VRMC_materials_mtoon", "VRMC_node_constraint", "VRMC_springBone_extended_collider"];

/** VRM 1.0 프리셋 → VRM 0.0 (presetName, 표시 이름). surprised 는 0.0 프리셋이 없어 이름으로만 남는다. */
const PRESETS: Readonly<Record<string, readonly [string, string]>> = {
  aa: ["a", "A"],
  ih: ["i", "I"],
  ou: ["u", "U"],
  ee: ["e", "E"],
  oh: ["o", "O"],
  blink: ["blink", "Blink"],
  blinkLeft: ["blink_l", "Blink_L"],
  blinkRight: ["blink_r", "Blink_R"],
  happy: ["joy", "Joy"],
  angry: ["angry", "Angry"],
  sad: ["sorrow", "Sorrow"],
  relaxed: ["fun", "Fun"],
  surprised: ["unknown", "Surprised"],
  lookUp: ["lookup", "LookUp"],
  lookDown: ["lookdown", "LookDown"],
  lookLeft: ["lookleft", "LookLeft"],
  lookRight: ["lookright", "LookRight"],
  neutral: ["neutral", "Neutral"],
};

/** VRM 1.0 엄지 → VRM 0.0 엄지(three-vrm 의 thumbBoneNameMap 을 거꾸로). */
const THUMBS: Readonly<Record<string, string>> = {
  leftThumbMetacarpal: "leftThumbProximal",
  leftThumbProximal: "leftThumbIntermediate",
  rightThumbMetacarpal: "rightThumbProximal",
  rightThumbProximal: "rightThumbIntermediate",
};

const FIRST_PERSON_FLAGS: Readonly<Record<string, string>> = {
  auto: "Auto",
  both: "Both",
  thirdPersonOnly: "ThirdPersonOnly",
  firstPersonOnly: "FirstPersonOnly",
};

const LINEAR_CURVE = [0, 0, 0, 1, 1, 1, 1, 0];

function asArray(value: unknown): Json[] {
  return Array.isArray(value) ? (value as Json[]) : [];
}

function asRecord(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function convertMeta(json: Json, meta: Json): Json {
  let texture = -1;
  if (typeof meta.thumbnailImage === "number") {
    const textures = (json.textures ??= []) as Json[];
    texture = textures.findIndex((entry) => entry.source === meta.thumbnailImage && entry.extensions === undefined);
    if (texture < 0) texture = textures.push({ source: meta.thumbnailImage }) - 1;
  }
  const allowedUser =
    meta.avatarPermission === "everyone"
      ? "Everyone"
      : meta.avatarPermission === "onlySeparatelyLicensedPerson"
        ? "ExplicitlyLicensedPerson"
        : "OnlyAuthor";
  const redistribution = meta.allowRedistribution === true;
  return {
    title: text(meta.name),
    version: text(meta.version),
    author: (Array.isArray(meta.authors) ? meta.authors : []).filter((entry) => typeof entry === "string").join(", "),
    contactInformation: text(meta.contactInformation),
    reference: (Array.isArray(meta.references) ? meta.references : []).filter((entry) => typeof entry === "string").join(", "),
    texture,
    allowedUserName: allowedUser,
    violentUssageName: meta.allowExcessivelyViolentUsage === true ? "Allow" : "Disallow",
    sexualUssageName: meta.allowExcessivelySexualUsage === true ? "Allow" : "Disallow",
    commercialUssageName: meta.commercialUsage === "personalProfit" || meta.commercialUsage === "corporation" ? "Allow" : "Disallow",
    otherPermissionUrl: text(meta.otherLicenseUrl),
    licenseName: redistribution ? "Other" : "Redistribution_Prohibited",
    otherLicenseUrl: redistribution ? text(meta.licenseUrl) : "",
  };
}

function humanBoneNodes(humanoid: Json): Record<string, number> {
  return Object.fromEntries(
    Object.entries(asRecord(humanoid.humanBones))
      .filter(([, bone]) => typeof asRecord(bone).node === "number")
      .map(([name, bone]) => [name, asRecord(bone).node as number]),
  );
}

function convertHumanoid(bones: Readonly<Record<string, number>>): Json {
  const humanBones = Object.entries(bones).map(([name, node]) => ({ bone: THUMBS[name] ?? name, node, useDefaultValues: true }));
  return {
    humanBones,
    armStretch: 0.05,
    legStretch: 0.05,
    upperArmTwist: 0.5,
    lowerArmTwist: 0.5,
    upperLegTwist: 0.5,
    lowerLegTwist: 0.5,
    feetSpacing: 0,
    hasTranslationDoF: false,
  };
}

function convertExpressions(json: Json, expressions: Json): Json {
  const nodes = asArray(json.nodes);
  const group = (presetName: string, name: string, expression: Json): Json => ({
    name,
    presetName,
    isBinary: expression.isBinary === true,
    binds: asArray(expression.morphTargetBinds)
      .map((bind) => ({ node: nodes[bind.node as number], index: bind.index, weight: bind.weight }))
      .filter((bind) => typeof bind.node?.mesh === "number" && typeof bind.index === "number")
      .map((bind) => ({ mesh: bind.node!.mesh as number, index: bind.index as number, weight: 100 * (typeof bind.weight === "number" ? bind.weight : 1) })),
    materialValues: [],
  });
  // 1.0 은 커스텀 이름이 1.0 프리셋 키와만 겹치지 않게 막아 "Joy"·"fun"·"A"·"Blink_L"·"BlendShape.Smile" 같은 이름이 들어온다.
  // UniVRM 0.x(VRMImporterContext.LoadBlendShapeBind)는 묶음 이름 앞의 "BlendShape." 를 모두 떼어 표정 이름·클립 파일 이름
  // ("BlendShape."+이름)을 만들고, presetName 이 unknown 이면 떼기 전 이름을 다시 프리셋으로 읽는다. 키(프리셋 이름 또는
  // "Unknown_"+뗀 이름)가 겹치면 BlendShapeMerger 의 ToDictionary 가 예외를 던져 그 파일의 표정이 모두 움직이지 않는다.
  // 그래서 프리셋이 제 이름을 먼저 차지하고, 커스텀은 프리셋으로 읽히거나 뗀 이름이 이미 쓰였을 때만 " custom" 꼬리표를
  // 붙인다. 꼬리표에 괄호를 쓰지 않는 까닭은 이 앱의 포저가 괄호 든 표정 이름을 저장하지 않기 때문이다.
  const taken = new Set<string>();
  const keep = (name: string): string => {
    taken.add(univrmClipName(name));
    return name;
  };
  const preset = Object.entries(asRecord(expressions.preset))
    .filter(([key]) => PRESETS[key])
    .map(([key, expression]) => group(PRESETS[key]![0], keep(PRESETS[key]![1]), asRecord(expression)));
  const usable = (name: string) => !studioVrm0ReadsAsUniVrmPreset(name) && !taken.has(univrmClipName(name));
  const entries = Object.entries(asRecord(expressions.custom));
  // 접두사 없는 이름이 먼저 차지한다 — "Smile" 과 "BlendShape.Smile" 이 함께 있으면 꼬리표는 접두사 쪽에 붙는다.
  const finals = new Map<string, string>();
  for (const [name] of [...entries].sort(([a], [b]) => Number(a.startsWith("BlendShape.")) - Number(b.startsWith("BlendShape.")))) {
    let final = name;
    for (let attempt = 1; !usable(final); attempt += 1) final = attempt === 1 ? `${name} custom` : `${name} custom ${attempt}`;
    finals.set(name, keep(final));
  }
  const custom = entries.map(([name, expression]) => group("unknown", finals.get(name)!, asRecord(expression)));
  return { blendShapeGroups: [...preset, ...custom] };
}

/**
 * UniVRM 이 묶음 이름으로 만드는 표정 이름(앞의 "BlendShape." 를 모두 뗀다, 대소문자 구분)을 소문자로 접은 값. 키는
 * 대소문자를 가리지만 클립 파일 이름은 대소문자를 가리지 않는 파일 시스템에서도 겹치면 안 되므로 접어서 비교한다.
 */
function univrmClipName(name: string): string {
  let stripped = name;
  while (stripped.startsWith("BlendShape.")) stripped = stripped.slice("BlendShape.".length);
  return stripped.toLowerCase();
}

/** UniVRM 0.x BlendShapePreset 의 이름(Unknown 제외). */
const UNIVRM_PRESET_NAMES = new Set(
  ["Neutral", "A", "I", "U", "E", "O", "Blink", "Joy", "Angry", "Sorrow", "Fun", "LookUp", "LookDown", "LookLeft", "LookRight", "Blink_L", "Blink_R"]
    .map((name) => name.toLowerCase()),
);

/**
 * UniVRM 이 이 묶음 이름(떼기 전)을 프리셋으로 읽을까. 이름은 대소문자를 가리지 않는다. v0.128.0 의 CachedEnum 은 열거형
 * 이름만 사전으로 찾지만, v0.99 까지는 Enum.TryParse 라 "8" 같은 숫자도 그 값의 프리셋(Joy)으로 읽으므로 0(Unknown)이
 * 아닌 정수도 막는다.
 */
export function studioVrm0ReadsAsUniVrmPreset(name: string): boolean {
  const folded = name.trim().toLowerCase();
  return UNIVRM_PRESET_NAMES.has(folded) || (/^[+-]?\d+$/u.test(folded) && Number(folded) !== 0);
}

function rangeMap(map: unknown, outputScale: number): Json {
  const source = asRecord(map);
  return {
    curve: [...LINEAR_CURVE],
    xRange: typeof source.inputMaxValue === "number" ? source.inputMaxValue : 90,
    yRange: typeof source.outputScale === "number" ? source.outputScale : outputScale,
  };
}

function convertFirstPerson(json: Json, vrm: Json): Json {
  const nodes = asArray(json.nodes);
  const lookAt = asRecord(vrm.lookAt);
  const head = asRecord(asRecord(asRecord(vrm.humanoid).humanBones).head).node;
  const blendShape = lookAt.type !== "bone";
  const offset = Array.isArray(lookAt.offsetFromHeadBone) ? (lookAt.offsetFromHeadBone as number[]) : undefined;
  return {
    firstPersonBone: typeof head === "number" ? head : -1,
    firstPersonBoneOffset: studioVrm0UnityVector(offset, [0, 0.06, 0]),
    meshAnnotations: asArray(asRecord(vrm.firstPerson).meshAnnotations)
      .filter((annotation) => typeof nodes[annotation.node as number]?.mesh === "number")
      .map((annotation) => ({
        mesh: nodes[annotation.node as number]!.mesh as number,
        firstPersonFlag: FIRST_PERSON_FLAGS[text(annotation.type)] ?? "Auto",
      })),
    lookAtTypeName: blendShape ? "BlendShape" : "Bone",
    lookAtHorizontalInner: rangeMap(lookAt.rangeMapHorizontalInner, blendShape ? 1 : 10),
    lookAtHorizontalOuter: rangeMap(lookAt.rangeMapHorizontalOuter, blendShape ? 1 : 10),
    lookAtVerticalDown: rangeMap(lookAt.rangeMapVerticalDown, blendShape ? 1 : 10),
    lookAtVerticalUp: rangeMap(lookAt.rangeMapVerticalUp, blendShape ? 1 : 10),
  };
}

type Sphere = { readonly offset: StudioVrm0Vec3; readonly radius: number };

/** 캡슐 → 반경 1/4 간격의 구 사슬(VRM 1.0 노드 로컬). 이웃 구 사이 골은 반경의 0.8% 이하다. */
export function studioVrm0SpheresForCollider(shape: Json): readonly Sphere[] {
  const sphere = asRecord(shape.sphere);
  if (typeof sphere.radius === "number") {
    const [x = 0, y = 0, z = 0] = Array.isArray(sphere.offset) ? (sphere.offset as number[]) : [];
    return [{ offset: [x, y, z], radius: sphere.radius }];
  }
  const capsule = asRecord(shape.capsule);
  if (typeof capsule.radius !== "number") throw studioVrmExportError("spring-bone-invalid");
  const [ax = 0, ay = 0, az = 0] = Array.isArray(capsule.offset) ? (capsule.offset as number[]) : [];
  const [bx = 0, by = 0, bz = 0] = Array.isArray(capsule.tail) ? (capsule.tail as number[]) : [];
  const length = Math.hypot(bx - ax, by - ay, bz - az);
  const radius = capsule.radius;
  const count = radius > 0 ? Math.max(2, Math.ceil(length / (radius / 4)) + 1) : 2;
  return Array.from({ length: count }, (_, k) => {
    const t = k / (count - 1);
    return { offset: [ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t] as const, radius };
  });
}

type ColliderPlan = {
  /** VRM 0.0 collider group 목록(노드 하나에 구 여럿). */
  readonly groups: Json[];
  /** VRM 1.0 collider group 인덱스 → VRM 0.0 group 인덱스들. */
  readonly groupMap: readonly (readonly number[])[];
  /** VRM 0.0 group 인덱스 → 정지 자세 월드 구(가닥 반경 고르기에 쓴다). */
  readonly worldSpheres: readonly (readonly Sphere[])[];
};

function planColliders(spring: Json, world: ReturnType<typeof studioVrm0RestWorldMatrices>, reattach: StudioVrm0Reattach): ColliderPlan {
  const colliders = asArray(spring.colliders);
  const groups: Json[] = [];
  const worldSpheres: Sphere[][] = [];
  const groupMap = asArray(spring.colliderGroups).map((group) => {
    const byNode = new Map<number, Sphere[]>();
    for (const index of Array.isArray(group.colliders) ? (group.colliders as unknown[]) : []) {
      const collider = colliders[index as number];
      if (!collider || typeof collider.node !== "number") throw studioVrmExportError("spring-bone-invalid");
      for (const sphere of studioVrm0SpheresForCollider(asRecord(collider.shape))) {
        const target = reattach(collider.node, sphere.offset);
        const list = byNode.get(target.node) ?? [];
        list.push({ offset: target.offset, radius: sphere.radius });
        byNode.set(target.node, list);
      }
    }
    return [...byNode.entries()].map(([node, spheres]) => {
      const matrix = world[node];
      if (!matrix) throw studioVrmExportError("spring-bone-invalid");
      // 노드 월드 스케일은 three-vrm 처럼 반경에 곱하지 않는다(콜라이더 반경은 그대로의 스칼라).
      worldSpheres.push(spheres.map((sphere) => ({ offset: studioVrm0TransformPoint(matrix, sphere.offset), radius: sphere.radius })));
      groups.push({
        node,
        colliders: spheres.map((sphere) => ({ offset: studioVrm0UnityVector(sphere.offset, [0, 0, 0]), radius: sphere.radius })),
      });
      return groups.length - 1;
    });
  });
  return { groups, groupMap, worldSpheres };
}

/**
 * 가닥 하나의 VRM 0.0 반경. VRM 0.0 은 묶음(boneGroup)마다 반경이 하나라, 끝으로 갈수록 가늘어지는 가닥의 마디
 * 반경을 그대로 담을 수 없다. 그래서 그 가닥이 쓰던 마디 반경의 평균을 쓴다 — 가장 굵은 마디 반경을 쓰면 처진
 * 끝이 콜라이더에 닿을 때 1.0 보다 크게 밀려(두신비 1.6 의 트윈테일이 2cm 넘게) 평균보다 1.0 에서 더 멀어졌다.
 * three-vrm 은 마디 i 의 꼬리(마디 i+1 위치)를 이 반경으로 판정하므로, 정지 꼬리가 콜라이더 구에 닿지 않는
 * 값까지만 쓰고 가닥 반경 범위 안에 둔다.
 */
function chainHitRadius(joints: readonly Json[], groups: readonly number[], plan: ColliderPlan, world: ReturnType<typeof studioVrm0RestWorldMatrices>): number {
  const used = joints.slice(0, -1).map((joint) => (typeof joint.hitRadius === "number" ? joint.hitRadius : 0));
  if (used.length === 0) return 0;
  const smallest = Math.min(...used);
  const mean = used.reduce((sum, radius) => sum + radius, 0) / used.length;
  let gap = Number.POSITIVE_INFINITY;
  for (const joint of joints.slice(1)) {
    const matrix = world[joint.node as number];
    if (!matrix) continue;
    const tail = studioVrm0TransformPoint(matrix, [0, 0, 0]);
    for (const group of groups) {
      for (const sphere of plan.worldSpheres[group] ?? []) {
        const distance = Math.hypot(tail[0] - sphere.offset[0], tail[1] - sphere.offset[1], tail[2] - sphere.offset[2]);
        gap = Math.min(gap, distance - sphere.radius);
      }
    }
  }
  return Math.max(smallest, Math.min(mean, gap));
}

function convertSprings(
  json: Json,
  spring: Json | null,
  world: ReturnType<typeof studioVrm0RestWorldMatrices>,
  reattach: StudioVrm0Reattach,
): { secondary: Json; tips: Map<number, number> } {
  const tips = new Map<number, number>();
  if (!spring) return { secondary: { boneGroups: [], colliderGroups: [] }, tips };
  const nodes = asArray(json.nodes);
  const plan = planColliders(spring, world, reattach);
  const boneGroups = asArray(spring.springs).map((entry) => {
    const joints = asArray(entry.joints);
    const first = joints[0];
    if (!first || joints.length < 2) throw studioVrmExportError("spring-bone-invalid");
    // VRM 0.0 은 루트 아래 모든 노드를 조인트로 만든다 — 체인 노드가 한 줄로 이어져야 같은 가닥이 된다.
    joints.forEach((joint, index) => {
      const children = nodes[joint.node as number]?.children;
      const next = joints[index + 1]?.node;
      const expected = next === undefined ? [] : [next];
      const actual = Array.isArray(children) ? children : [];
      if (actual.length !== expected.length || actual.some((child, k) => child !== expected[k])) {
        throw studioVrmExportError("spring-bone-invalid", { spring: text(entry.name) });
      }
    });
    tips.set(joints[joints.length - 1]!.node as number, joints[joints.length - 2]!.node as number);
    const groups = (Array.isArray(entry.colliderGroups) ? (entry.colliderGroups as number[]) : []).flatMap((index) => plan.groupMap[index] ?? []);
    return {
      comment: text(entry.name),
      stiffiness: typeof first.stiffness === "number" ? first.stiffness : 1,
      gravityPower: typeof first.gravityPower === "number" ? first.gravityPower : 0,
      gravityDir: studioVrm0UnityVector(Array.isArray(first.gravityDir) ? (first.gravityDir as number[]) : undefined, [0, -1, 0]),
      dragForce: typeof first.dragForce === "number" ? first.dragForce : 0.5,
      center: typeof entry.center === "number" ? entry.center : -1,
      hitRadius: chainHitRadius(joints, groups, plan, world),
      bones: [first.node],
      colliderGroups: groups,
    };
  });
  return { secondary: { comment: "", boneGroups, colliderGroups: plan.groups }, tips };
}

/** VRM 1.0 GLB 를 VRM 0.0 GLB 로 바꾼다. 입력은 이 저장소의 내보내기가 만든 파일을 가정한다. */
export function convertStudioVrmToVrm0(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const parsed = readStudioVrmExportGlb(bytes);
  const json = structuredClone(parsed.json) as Json;
  let binary = parsed.binary.slice();
  const extensions = asRecord(json.extensions);
  const vrm = asRecord(extensions.VRMC_vrm);
  if (!extensions.VRMC_vrm) throw studioVrmExportError("glb-vrm-extension-missing");

  const bones = humanBoneNodes(asRecord(vrm.humanoid));
  const added = insertStudioVrm0ChestAndNeck(json, bones);
  Object.assign(bones, added);
  // 반경 고르기·콜라이더는 VRM 1.0 좌표에서 잰다(거리는 회전으로 바뀌지 않는다). 끼운 노드는 월드 자세를 바꾸지 않는다.
  const world = studioVrm0RestWorldMatrices(json);
  const spring = extensions.VRMC_springBone ? asRecord(extensions.VRMC_springBone) : null;
  const { secondary, tips } = convertSprings(json, spring, world, studioVrm0ChestNeckReattach(json, bones.spine, added));
  moveStudioVrmSpringTipWeights(json, binary, tips);
  if (added.chest !== undefined && bones.spine !== undefined) binary = skinStudioVrm0Chest(json, binary, bones.spine, added.chest);
  rotateStudioVrmGlbToVrm0Space(json, binary);

  const materials = asArray(json.materials);
  const materialProperties = materials.map((material) => buildStudioVrm0MaterialProperty(material));
  for (const material of materials) {
    const own = asRecord(material.extensions);
    delete own.VRMC_materials_mtoon;
    if (Object.keys(own).length === 0) delete material.extensions;
  }
  // UniVRM 은 프리미티브의 targetNames 를, three.js 는 메시의 targetNames 를 읽는다.
  for (const mesh of asArray(json.meshes)) {
    const names = asRecord(mesh.extras).targetNames;
    if (!Array.isArray(names)) continue;
    for (const primitive of asArray(mesh.primitives)) {
      if (Array.isArray(primitive.targets)) primitive.extras = { ...asRecord(primitive.extras), targetNames: [...names] };
    }
  }

  const vrm0: Json = {
    exporterVersion: STUDIO_VRM0_EXPORTER_VERSION,
    specVersion: "0.0",
    meta: convertMeta(json, asRecord(vrm.meta)),
    humanoid: convertHumanoid(bones),
    firstPerson: convertFirstPerson(json, vrm),
    blendShapeMaster: convertExpressions(json, asRecord(vrm.expressions)),
    secondaryAnimation: secondary,
    materialProperties,
  };
  for (const name of VRM1_EXTENSIONS) delete extensions[name];
  json.extensions = { ...extensions, VRM: vrm0 };
  const keep = (list: unknown) => (Array.isArray(list) ? list.filter((name) => !VRM1_EXTENSIONS.includes(name as string)) : []);
  json.extensionsUsed = [...keep(json.extensionsUsed), "VRM"];
  const required = keep(json.extensionsRequired);
  if (required.length > 0) json.extensionsRequired = required;
  else delete json.extensionsRequired;

  const out = writeStudioVrmExportGlb({ json, binary });
  readStudioVrmExportGlb(out);
  return out;
}

/** 내려받기 이름. `캐릭터.vrm` → `캐릭터-vrm0.vrm`. */
export function studioVrm0FileName(fileName: string): string {
  return /\.vrm$/i.test(fileName) ? fileName.replace(/\.vrm$/i, "-vrm0.vrm") : `${fileName}-vrm0.vrm`;
}
