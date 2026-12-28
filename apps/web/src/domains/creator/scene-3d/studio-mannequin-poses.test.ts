import { describe, expect, it } from "vitest";

import {
  clampStudioMannequinFingerPose,
  clampStudioMannequinJointRotation,
  isStudioMannequinJointId,
  STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
  STUDIO_MANNEQUIN_PARAM_RANGES,
} from "./studio-mannequin-model";
import {
  STUDIO_MANNEQUIN_HAND_POSE_PRESETS,
  STUDIO_MANNEQUIN_POSE_CATEGORIES,
  STUDIO_MANNEQUIN_POSE_DOC_KIND,
  STUDIO_MANNEQUIN_POSE_DOC_VERSION,
  STUDIO_MANNEQUIN_POSE_PRESETS,
  STUDIO_MANNEQUIN_STATE_DOC_DUO_VERSION,
  STUDIO_MANNEQUIN_STATE_DOC_KIND,
  STUDIO_MANNEQUIN_STATE_DOC_RIG_VERSION,
  STUDIO_MANNEQUIN_STATE_DOC_VERSION,
  applyStudioMannequinHandPreset,
  canonicalizeStudioMannequinPartner,
  canonicalizeStudioMannequinRigState,
  countStudioMannequinPosePresetsByCategory,
  createStudioMannequinRestPose,
  encodeStudioMannequinShareHash,
  filterStudioMannequinPosePresets,
  findStudioMannequinPosePreset,
  mirrorStudioMannequinPose,
  normalizeStudioMannequinPose,
  parseStudioMannequinPose,
  parseStudioMannequinShareHash,
  parseStudioMannequinState,
  serializeStudioMannequinPose,
  serializeStudioMannequinState,
  type StudioMannequinPersistentState,
} from "./studio-mannequin-poses";
import {
  importStudioMannequinStateWithDiagnostics,
  parseStudioMannequinShareHashWithDiagnostics,
} from "./studio-mannequin-semantic-persistence";
import { isCanonicalMannequinInput } from "./studio-mannequin-sqlite-state-validation";

const LIMIT_EPSILON = 1e-5;

describe("studio-mannequin-poses 프리셋 라이브러리", () => {
  it("프리셋이 12개 이상이고 id 가 유일하며 한글 라벨을 가진다", () => {
    expect(STUDIO_MANNEQUIN_POSE_PRESETS.length).toBeGreaterThanOrEqual(12);
    const ids = STUDIO_MANNEQUIN_POSE_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const preset of STUDIO_MANNEQUIN_POSE_PRESETS) {
      expect(preset.label.length).toBeGreaterThan(0);
    }
  });

  it("모든 프리셋 각도는 관절 한계 안에서 저작되었다", () => {
    for (const preset of STUDIO_MANNEQUIN_POSE_PRESETS) {
      for (const [jointId, rotation] of Object.entries(preset.pose.joints)) {
        expect(isStudioMannequinJointId(jointId)).toBe(true);
        const clamped = clampStudioMannequinJointRotation(jointId, rotation);
        for (let axis = 0; axis < 3; axis += 1) {
          expect(
            Math.abs(clamped[axis] - rotation![axis]),
            `${preset.id}.${jointId}[${axis}] 이 한계를 벗어났습니다`,
          ).toBeLessThan(LIMIT_EPSILON);
        }
      }
    }
  });

  it("id 조회는 존재하는 프리셋만 반환한다", () => {
    expect(findStudioMannequinPosePreset("wave")?.label).toBe("손흔들기");
    expect(findStudioMannequinPosePreset("no-such-pose")).toBeNull();
    expect(findStudioMannequinPosePreset(42)).toBeNull();
  });
});

describe("studio-mannequin-poses 미러", () => {
  it("두 번 미러하면 원본 포즈로 돌아온다(involution)", () => {
    for (const preset of STUDIO_MANNEQUIN_POSE_PRESETS) {
      const normalized = normalizeStudioMannequinPose(preset.pose);
      const roundTrip = normalizeStudioMannequinPose(
        mirrorStudioMannequinPose(mirrorStudioMannequinPose(normalized)),
      );
      expect(roundTrip).toEqual(normalized);
    }
  });

  it("좌우 관절을 스왑하고 Y/Z 를 반전한다", () => {
    const punch = findStudioMannequinPosePreset("punch")!;
    const mirrored = mirrorStudioMannequinPose(punch.pose);
    const original = punch.pose.joints.rightUpperArm!;
    const swapped = mirrored.joints.leftUpperArm!;
    expect(swapped[0]).toBeCloseTo(original[0], 12);
    expect(swapped[1]).toBeCloseTo(-original[1], 12);
    expect(swapped[2]).toBeCloseTo(-original[2], 12);
  });

  it("골반 오프셋의 X 축을 반전한다", () => {
    const mirrored = mirrorStudioMannequinPose({
      joints: {},
      pelvisOffset: [0.3, -0.4, 0.1],
    });
    expect(mirrored.pelvisOffset).toEqual([-0.3, -0.4, 0.1]);
  });
});

describe("studio-mannequin-poses 직렬화", () => {
  it("serialize→parse 왕복은 정규화된 포즈와 동일하다", () => {
    for (const preset of STUDIO_MANNEQUIN_POSE_PRESETS) {
      const serialized = serializeStudioMannequinPose(preset.pose);
      const parsed = parseStudioMannequinPose(serialized);
      expect(parsed).toEqual(normalizeStudioMannequinPose(preset.pose));
    }
  });

  it("버전드 문서 계약을 강제한다", () => {
    const serialized = serializeStudioMannequinPose(createStudioMannequinRestPose());
    const document = JSON.parse(serialized) as Record<string, unknown>;
    expect(document.kind).toBe(STUDIO_MANNEQUIN_POSE_DOC_KIND);
    expect(document.version).toBe(STUDIO_MANNEQUIN_POSE_DOC_VERSION);

    expect(parseStudioMannequinPose(JSON.stringify({ ...document, kind: "other" }))).toBeNull();
    expect(parseStudioMannequinPose(JSON.stringify({ ...document, version: 99 }))).toBeNull();
  });

  it("깨진 입력·과대 입력·비 JSON 을 방어한다", () => {
    expect(parseStudioMannequinPose("not-json{")).toBeNull();
    expect(parseStudioMannequinPose(null)).toBeNull();
    expect(parseStudioMannequinPose(17)).toBeNull();
    expect(parseStudioMannequinPose(`{"a":"${"x".repeat(20_000)}"}`)).toBeNull();
  });

  it("알 수 없는 관절·비정상 각도·항등 회전을 정규화한다", () => {
    // __proto__ 를 실제 own key 로 담기 위해 원시 JSON 문자열을 쓴다(리터럴은 프로토타입 설정).
    const parsed = parseStudioMannequinPose(
      `{"kind":"${STUDIO_MANNEQUIN_POSE_DOC_KIND}","version":${STUDIO_MANNEQUIN_POSE_DOC_VERSION},`
        + '"joints":{"head":[0.1,0,0],"tail":[1,1,1],"__proto__":[1,1,1],"spine":[0,0,0],'
        + '"leftHand":[null,"x",99]},"pelvisOffset":[99,null,-99]}',
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.joints.head?.[0]).toBeCloseTo(0.1, 6);
    expect("tail" in parsed!.joints).toBe(false);
    // 항등 회전은 canonical 표현에서 생략된다.
    expect("spine" in parsed!.joints).toBe(false);
    // NaN→0, 접힌 각도는 한계로 클램프.
    const leftHand = parsed!.joints.leftHand;
    expect(leftHand?.[0]).toBe(0);
    expect(leftHand?.[1]).toBe(0);
    expect(Number.isFinite(leftHand?.[2])).toBe(true);
    // 골반 오프셋은 ±2m 로 클램프.
    expect(parsed!.pelvisOffset[0]).toBe(2);
    expect(parsed!.pelvisOffset[1]).toBe(0);
    expect(parsed!.pelvisOffset[2]).toBe(-2);
  });

  it("직렬화 출력은 결정적이다(같은 포즈 → 같은 문자열)", () => {
    const pose = findStudioMannequinPosePreset("run")!.pose;
    expect(serializeStudioMannequinPose(pose)).toBe(serializeStudioMannequinPose(pose));
    // 관절 키 순서가 달라도 canonical 순서로 직렬화된다.
    const reordered = {
      joints: Object.fromEntries(Object.entries(pose.joints).reverse()),
      pelvisOffset: pose.pelvisOffset,
    };
    expect(serializeStudioMannequinPose(reordered)).toBe(serializeStudioMannequinPose(pose));
  });
});

describe("studio-mannequin-poses 세션 상태 영속", () => {
  it("체형+포즈 상태 왕복에서 파라미터가 클램프된다", () => {
    const serialized = serializeStudioMannequinState({
      params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 500, build: -9 },
      pose: findStudioMannequinPosePreset("sit-chair")!.pose,
    });
    const parsed = parseStudioMannequinState(serialized);
    expect(parsed).not.toBeNull();
    expect(parsed!.params.heightCm).toBe(STUDIO_MANNEQUIN_PARAM_RANGES.heightCm[1]);
    expect(parsed!.params.build).toBe(STUDIO_MANNEQUIN_PARAM_RANGES.build[0]);
    expect(parsed!.pose).toEqual(
      normalizeStudioMannequinPose(findStudioMannequinPosePreset("sit-chair")!.pose),
    );
  });

  it("깨진 상태 문서는 null 을 반환한다(호출자가 기본값 사용)", () => {
    expect(parseStudioMannequinState(null)).toBeNull();
    expect(parseStudioMannequinState("garbage")).toBeNull();
    expect(parseStudioMannequinState(JSON.stringify({ kind: "studio-mannequin-state" }))).toBeNull();
  });
});

describe("주인공과 상대의 손 상태 저장", () => {
  const base = { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: createStudioMannequinRestPose() };
  const hands = {
    fingerPose: clampStudioMannequinFingerPose({ left: { index: [8, 17, 39] }, right: { ring: [90, 81, 72] } }),
    leftSplayDeg: { index: -9, thumb: 15 },
    rightSplayDeg: { ring: 12.5 },
  };
  const partner = canonicalizeStudioMannequinPartner({
    ...base, offset: [1, 0, 0], yawRad: 0, handPresetId: "hand-peace",
    hands: {
      fingerPose: clampStudioMannequinFingerPose({ right: { little: [100, 12, 0] } }),
      leftSplayDeg: { ring: -12 },
      rightSplayDeg: { little: 5 },
    },
  });

  it("주인공의 표정을 두 인물의 손·렌즈와 같은 문서와 공유 링크에서 복원한다", () => {
    for (const expression of ["smile", "sad", "angry", "surprise"] as const) {
      const authored = { ...base, hands, partner, rig: { expression, cameraFovDeg: 22 } };
      const json = serializeStudioMannequinState(authored);
      const hash = encodeStudioMannequinShareHash(authored);
      expect(parseStudioMannequinState(json)).toEqual(authored);
      expect(parseStudioMannequinShareHash(hash)).toEqual(authored);
      for (const restored of [importStudioMannequinStateWithDiagnostics(json), parseStudioMannequinShareHashWithDiagnostics(hash)]) {
        expect(restored).toEqual({ ok: true, state: authored, sourceFormat: "state-v3", warnings: [] });
      }
      expect(isCanonicalMannequinInput(authored, { ...authored, rig: { expression: "calm", cameraFovDeg: 22 } })).toBe(false);
    }
    expect(serializeStudioMannequinState({ ...base, rig: { expression: "calm" } })).toBe(serializeStudioMannequinState(base));
    const invalid = importStudioMannequinStateWithDiagnostics({
      ...base, hands, partner, version: STUDIO_MANNEQUIN_STATE_DOC_RIG_VERSION, kind: STUDIO_MANNEQUIN_STATE_DOC_KIND,
      rig: { expression: "unsupported", cameraFovDeg: 22 },
    });
    if (!invalid.ok) throw new Error("지원하지 않는 표정만 기본값으로 복원해야 합니다.");
    expect(invalid.state).toEqual({ ...base, hands, partner, rig: { cameraFovDeg: 22 } });
    expect(invalid.warnings.join(" ")).toContain("표정");
  });

  it("1인·2인·리그의 기존 바이트를 유지하고 JSON과 공유 링크에서 두 인형의 손을 구분한다", () => {
    const cases: readonly [number, StudioMannequinPersistentState][] = [
      [1, base],
      [2, { ...base, partner }],
      [3, { ...base, rig: { cameraFovDeg: 40 } }],
      [3, { ...base, partner, rig: { cameraFovDeg: 40 } }],
    ];
    for (const [version, state] of cases) {
      const previous = JSON.stringify({ kind: STUDIO_MANNEQUIN_STATE_DOC_KIND, version, ...state });
      expect(serializeStudioMannequinState(state)).toBe(previous);
      expect(encodeStudioMannequinShareHash(state)).toBe("#mannequin=" + encodeURIComponent(btoa(previous)));
      expect(parseStudioMannequinState(previous)).not.toHaveProperty("hands");

      const authored = { ...state, hands };
      const json = serializeStudioMannequinState(authored);
      const hash = encodeStudioMannequinShareHash(authored);
      const restored = parseStudioMannequinState(json);
      expect(restored).toEqual(authored);
      if (!restored) throw new Error("저장한 손을 불러오지 못했습니다.");
      expect(isCanonicalMannequinInput(authored, restored)).toBe(true);
      expect(serializeStudioMannequinState(restored)).toBe(json);
      expect(parseStudioMannequinShareHash(hash)).toEqual(authored);
      for (const entry of [importStudioMannequinStateWithDiagnostics(json), parseStudioMannequinShareHashWithDiagnostics(hash)]) {
        expect(entry).toMatchObject({ ok: true, sourceFormat: "state-v" + version, state: authored });
      }
    }
  });

  it("SQLite에서는 두 인형 모두 각도 보정이나 필드 유실이 필요한 손을 거부한다", () => {
    function accepts(state: StudioMannequinPersistentState) {
      const restored = parseStudioMannequinState(serializeStudioMannequinState(state));
      if (!restored) throw new Error("정규화한 문서를 읽지 못했습니다.");
      return isCanonicalMannequinInput(state, restored);
    }
    const { fingerPose } = hands;
    const invalid = [
      { ...hands, leftSplayDeg: { index: -91 } },
      { ...hands, rightSplayDeg: { ring: Number.NaN } },
      { ...hands, rightSplayDeg: { ring: 0, unknown: 10 } },
      { ...hands, fingerPose: { ...fingerPose, left: { ...fingerPose.left, index: [1, 101, 3] as const } } },
      { ...hands, fingerPose: { ...fingerPose, right: { ...fingerPose.right, other: [1, 2, 3] } } },
      { ...hands, futureField: true },
    ];
    for (const changed of invalid) {
      expect(accepts({ ...base, hands: changed })).toBe(false);
      expect(accepts({ ...base, partner: { ...partner, hands: changed } })).toBe(false);
    }
    // 손 패드에서 벌림이 0이면 음수 가중치가 있는 약지와 소지에 -0이 생긴다.
    expect(accepts({ ...base, hands: { ...hands, leftSplayDeg: { ring: -0, little: -0 } } })).toBe(true);
  });
});

describe("studio-mannequin-poses 2인 구도 상대 인형 영속(B-02)", () => {
  const leadPose = findStudioMannequinPosePreset("couple-hug-front")!.pose;
  const partner = {
    params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 158 },
    pose: mirrorStudioMannequinPose(leadPose),
    offset: [0, 0, 0.42] as const,
    yawRad: Math.PI,
  };

  it("상대가 없으면 구버전(v1) 문서와 바이트 단위로 같다", () => {
    const state = { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: leadPose };
    expect(serializeStudioMannequinState(state)).toBe(
      JSON.stringify({
        kind: STUDIO_MANNEQUIN_STATE_DOC_KIND,
        version: STUDIO_MANNEQUIN_STATE_DOC_VERSION,
        params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
        pose: normalizeStudioMannequinPose(leadPose),
      }),
    );
    const parsed = parseStudioMannequinState(serializeStudioMannequinState(state));
    expect(parsed).not.toBeNull();
    expect("partner" in parsed!).toBe(false);
  });

  it("상대가 있으면 v2 문서로 저장하고 왕복이 멱등하다(마주 보기 π 도 흔들리지 않는다)", () => {
    for (const yawRad of [Math.PI, -Math.PI, 3.1416, 0, Math.PI / 2]) {
      const raw = serializeStudioMannequinState({
        params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
        pose: leadPose,
        partner: { ...partner, yawRad },
      });
      const doc = JSON.parse(raw) as { version: number; partner: { yawRad: number } };
      expect(doc.version).toBe(STUDIO_MANNEQUIN_STATE_DOC_DUO_VERSION);
      const parsed = parseStudioMannequinState(raw);
      expect(parsed?.partner).toBeDefined();
      expect(serializeStudioMannequinState(parsed!)).toBe(raw);
      // 방향은 2π 주기로 같은 각이어야 한다(값 표현만 정본으로 바뀐다).
      const turn = Math.abs(Math.atan2(Math.sin(doc.partner.yawRad - yawRad), Math.cos(doc.partner.yawRad - yawRad)));
      expect(turn).toBeLessThan(1e-4);
    }
  });

  it("상대 체형·포즈·배치를 저장 계약대로 클램프·정규화하고 정본 함수와 일치한다", () => {
    const wild = {
      params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 999 },
      pose: { joints: { bogus: [1, 2, 3], leftLowerLeg: [9, 0, 0] }, pelvisOffset: [0, 0.1, 0] },
      offset: [99, Number.NaN, -0.5],
      yawRad: 7,
    };
    const parsed = parseStudioMannequinState(
      JSON.stringify({
        kind: STUDIO_MANNEQUIN_STATE_DOC_KIND,
        version: STUDIO_MANNEQUIN_STATE_DOC_DUO_VERSION,
        params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
        pose: leadPose,
        partner: wild,
      }),
    );
    expect(parsed?.partner?.params.heightCm).toBe(STUDIO_MANNEQUIN_PARAM_RANGES.heightCm[1]);
    expect(parsed?.partner?.offset).toEqual([5, 0, -0.5]);
    expect(Object.keys(parsed?.partner?.pose.joints ?? {})).toEqual(["leftLowerLeg"]);
    expect(parsed?.partner?.yawRad).toBeCloseTo(7 - 2 * Math.PI, 5);
    const canonical = canonicalizeStudioMannequinPartner(parsed!.partner!);
    expect(canonical).toEqual(parsed!.partner);
  });

  it("v2 문서의 상대가 객체가 아니면 상대 없이 읽고, 모르는 버전은 거부한다", () => {
    const base = {
      kind: STUDIO_MANNEQUIN_STATE_DOC_KIND,
      params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
      pose: leadPose,
    };
    const withoutPartner = parseStudioMannequinState(
      JSON.stringify({ ...base, version: STUDIO_MANNEQUIN_STATE_DOC_DUO_VERSION, partner: "x" }),
    );
    expect(withoutPartner).not.toBeNull();
    expect("partner" in withoutPartner!).toBe(false);
    expect(parseStudioMannequinState(JSON.stringify({ ...base, version: 3, partner }))).toBeNull();
  });

  it("공유 해시도 상대 인형을 담아 그대로 되살린다", () => {
    const state = { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: leadPose, partner };
    const restored = parseStudioMannequinShareHash(encodeStudioMannequinShareHash(state));
    expect(restored?.partner).toEqual(canonicalizeStudioMannequinPartner(partner));
    expect(restored?.pose).toEqual(normalizeStudioMannequinPose(leadPose));
  });
});

describe("studio-mannequin-poses 카테고리·검색·손 분리 확장", () => {
  it("대화·커플·앉기·손 전용 카테고리가 있고 카테고리마다 3개 이상이다", () => {
    const categoryIds = STUDIO_MANNEQUIN_POSE_CATEGORIES.map((meta) => meta.id);
    expect(categoryIds).toEqual(
      expect.arrayContaining(["dialogue", "couple", "sitting", "hand"]),
    );
    const counts = countStudioMannequinPosePresetsByCategory();
    for (const id of categoryIds) expect(counts[id]).toBeGreaterThanOrEqual(3);
    expect(STUDIO_MANNEQUIN_POSE_PRESETS.length).toBeGreaterThanOrEqual(50);
  });

  it("모든 프리셋이 검색용 태그와 설명을 가진다", () => {
    for (const preset of STUDIO_MANNEQUIN_POSE_PRESETS) {
      expect(preset.tags?.length ?? 0, preset.id).toBeGreaterThan(0);
      expect(preset.description?.length ?? 0, preset.id).toBeGreaterThan(0);
    }
  });

  it("커플 프리셋은 전부 2인 연출로 표시된다", () => {
    const couple = filterStudioMannequinPosePresets({ category: "couple" });
    expect(couple.length).toBeGreaterThanOrEqual(6);
    expect(couple.every((preset) => (preset.figures ?? 1) === 2)).toBe(true);
  });

  it("검색은 라벨뿐 아니라 태그·설명·카테고리 이름으로도 찾는다", () => {
    expect(
      filterStudioMannequinPosePresets({ query: "포옹" }).map((preset) => preset.id),
    ).toContain("couple-hug-front");
    expect(
      filterStudioMannequinPosePresets({ query: "귓속말" }).map((preset) => preset.id),
    ).toEqual(["dialogue-whisper"]);
    expect(
      filterStudioMannequinPosePresets({ category: "sitting", query: "계단" }).map(
        (preset) => preset.id,
      ),
    ).toEqual(["sit-stairs"]);
    expect(filterStudioMannequinPosePresets({ query: "없는검색어zzz" })).toEqual([]);
    expect(filterStudioMannequinPosePresets({})).toHaveLength(
      STUDIO_MANNEQUIN_POSE_PRESETS.length,
    );
  });

  it("감정 표현 카테고리(G8)와 장르 상황 포즈가 확장됐다", () => {
    const counts = countStudioMannequinPosePresetsByCategory();
    expect(counts.emotion).toBe(5);
    expect(STUDIO_MANNEQUIN_POSE_PRESETS.length).toBeGreaterThanOrEqual(64);
    expect(
      filterStudioMannequinPosePresets({ query: "마법" }).map((preset) => preset.id),
    ).toContain("action-spell-cast");
    expect(
      filterStudioMannequinPosePresets({ query: "조종석" }).map((preset) => preset.id),
    ).toEqual(["sit-mech-pilot"]);
    expect(
      filterStudioMannequinPosePresets({ category: "emotion", query: "수줍음" }).map(
        (preset) => preset.id,
      ),
    ).toEqual(["emotion-shy-face-cover"]);
  });

  it("손 전용 라이브러리는 전신과 분리되고 손 적용은 몸 포즈를 유지한다", () => {
    expect(STUDIO_MANNEQUIN_HAND_POSE_PRESETS.length).toBeGreaterThanOrEqual(12);
    expect(
      STUDIO_MANNEQUIN_HAND_POSE_PRESETS.every(
        (preset) => preset.category === "hand",
      ),
    ).toBe(true);
    expect(filterStudioMannequinPosePresets({ scope: "hand-only" })).toHaveLength(
      STUDIO_MANNEQUIN_HAND_POSE_PRESETS.length,
    );

    const walk = findStudioMannequinPosePreset("walk")!;
    const fist = findStudioMannequinPosePreset("hand-fist")!;
    const merged = applyStudioMannequinHandPreset(walk.pose, fist);
    expect(merged.joints.leftUpperLeg).toEqual(walk.pose.joints.leftUpperLeg);
    expect(merged.joints.leftHand).toEqual(fist.pose.joints.leftHand);
    expect(merged.pelvisOffset).toEqual(walk.pose.pelvisOffset);

    const leftOnly = applyStudioMannequinHandPreset(walk.pose, fist, "left");
    expect(leftOnly.joints.rightHand).toEqual(walk.pose.joints.rightHand);
  });
});

describe("studio-mannequin-poses v3 손 접촉·콘트라포스토·사면도 영속 및 안전 복구", () => {
  const samplePose = findStudioMannequinPosePreset("sit-chair")!.pose;

  it("기본 뷰·무접촉 상태는 rig 키를 생략해 기존 v1/v2 문서와 바이트 단위로 동일하다", () => {
    expect(canonicalizeStudioMannequinRigState({})).toBeUndefined();
    expect(
      canonicalizeStudioMannequinRigState({
        quadView: false,
        cameraFovDeg: 35,
        projection: "perspective",
      }),
    ).toBeUndefined();

    const soloDefault = serializeStudioMannequinState({
      params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
      pose: samplePose,
      rig: canonicalizeStudioMannequinRigState({ cameraFovDeg: 35 }),
    });
    expect((JSON.parse(soloDefault) as { version: number }).version).toBe(STUDIO_MANNEQUIN_STATE_DOC_VERSION);
  });

  it("비기본 손 접촉·콘트라포스토·사면도·화각·투영은 v3 정본으로 직렬화되고 공유 해시까지 무손실 왕복한다", () => {
    const raw = serializeStudioMannequinState({
      params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 176 },
      pose: samplePose,
      rig: {
        handContacts: { left: "hip", right: "chin" },
        contrapposto: "right",
        quadView: true,
        cameraFovDeg: 22,
        projection: "orthographic",
      },
    });
    const doc = JSON.parse(raw) as { version: number };
    expect(doc.version).toBe(STUDIO_MANNEQUIN_STATE_DOC_RIG_VERSION);
    const parsed = parseStudioMannequinState(raw);
    expect(parsed?.rig).toEqual({
      handContacts: { left: "hip", right: "chin" },
      contrapposto: "right",
      quadView: true,
      cameraFovDeg: 22,
      projection: "orthographic",
    });
    expect(serializeStudioMannequinState(parsed!)).toBe(raw);

    const shareHash = encodeStudioMannequinShareHash(parsed!);
    expect(parseStudioMannequinShareHash(shareHash)).toEqual(parsed);
  });

  it("구버전(pose-v1·비버전)과 부분 오염된 rig 문서는 기존 포즈 데이터를 보존하며 안전하게 복구하고, 손상/미지원 문서는 명확한 한글 사유를 반환한다", () => {
    const poseOnlyRaw = serializeStudioMannequinPose(samplePose);
    const recoveredPoseV1 = importStudioMannequinStateWithDiagnostics(poseOnlyRaw, {
      fallbackParams: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 181 },
    });
    expect(recoveredPoseV1.ok).toBe(true);
    if (recoveredPoseV1.ok) {
      expect(recoveredPoseV1.sourceFormat).toBe("pose-v1");
      expect(recoveredPoseV1.state.params.heightCm).toBe(181);
      expect(recoveredPoseV1.state.pose).toEqual(normalizeStudioMannequinPose(samplePose));
      expect(recoveredPoseV1.warnings.length).toBeGreaterThan(0);
    }

    const partialDirtyV3 = JSON.stringify({
      kind: STUDIO_MANNEQUIN_STATE_DOC_KIND,
      version: 3,
      params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 164 },
      pose: samplePose,
      rig: {
        handContacts: { left: "chin", right: "invalid-target" },
        contrapposto: "sideways",
        quadView: true,
        cameraFovDeg: 220,
      },
    });
    const recoveredDirty = importStudioMannequinStateWithDiagnostics(partialDirtyV3);
    expect(recoveredDirty.ok).toBe(true);
    if (recoveredDirty.ok) {
      expect(recoveredDirty.state.params.heightCm).toBe(164);
      expect(recoveredDirty.state.pose).toEqual(normalizeStudioMannequinPose(samplePose));
      expect(recoveredDirty.state.rig).toEqual({
        handContacts: { left: "chin" },
        quadView: true,
        cameraFovDeg: 85,
      });
      expect(recoveredDirty.warnings[0]).toContain("안전한 기본값으로 복구");
    }

    const corrupt = importStudioMannequinStateWithDiagnostics("{broken-json");
    expect(corrupt).toMatchObject({ ok: false, reason: "corrupt-json" });
    if (!corrupt.ok) expect(corrupt.messageKo).toContain("기존 포즈 데이터를 그대로 유지");

    const futureVer = importStudioMannequinStateWithDiagnostics(
      JSON.stringify({ kind: STUDIO_MANNEQUIN_STATE_DOC_KIND, version: 99, pose: samplePose }),
    );
    expect(futureVer).toMatchObject({ ok: false, reason: "unsupported-version" });

    const wrongKind = importStudioMannequinStateWithDiagnostics(
      JSON.stringify({ kind: "studio-bg3d-scene", version: 1 }),
    );
    expect(wrongKind).toMatchObject({ ok: false, reason: "invalid-kind" });

    const brokenHash = parseStudioMannequinShareHashWithDiagnostics("#mannequin=%%%bad%%%");
    expect(brokenHash).toMatchObject({ ok: false, reason: "corrupt-json" });
  });
});
