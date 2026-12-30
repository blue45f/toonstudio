import { afterEach, describe, expect, it } from "vitest";

import { openStudioLocalDatabase } from "../../workspace/local-database";
import { studioPoseRowKey } from "../../workspace/studio-private-pose-row";
import { createStudioMannequinStateSqliteRepository, STUDIO_MANNEQUIN_STATE_SQLITE_KEY, STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE } from "../studio-mannequin-bg3d-preset-sqlite-repository";
import { clampStudioMannequinFingerPose, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, STUDIO_MANNEQUIN_JOINT_IDS, type StudioMannequinJointId } from "../studio-mannequin-model";
import { createStudioMannequinRestPose, parseStudioMannequinState, serializeStudioMannequinState, type StudioMannequinPersistentState } from "../studio-mannequin-poses";
import { parseStudioMannequinImportedActorState, type StudioMannequinImportedActorState } from "./studio-mannequin-imported-state";

type Database = Awaited<ReturnType<typeof openStudioLocalDatabase>>;
const databases: Database[] = [];
afterEach(async () => { await Promise.all(databases.splice(0).map(database => database.close())); });

function actor(role: "lead" | "partner"): StudioMannequinImportedActorState {
  const value = parseStudioMannequinImportedActorState({ version: 1, calibration: "canonical-rest-v1",
    model: { id: "model-" + role, name: role + "-owned-fixture.glb", mime: "model/gltf-binary", byteSize: 2000,
      hash: "sha256:" + (role === "lead" ? "a" : "b").repeat(64), source: "local-library",
      rights: { status: "unknown", commercialUse: false, attributionRequired: false } },
    joints: Object.fromEntries(STUDIO_MANNEQUIN_JOINT_IDS.map((id, index) => [id, "0/" + index])),
  });
  if (!value) throw new Error("The owned SQLite fixture descriptor is invalid.");
  return value;
}

function authoredState(duo = false, angle = Math.PI / 4): StudioMannequinPersistentState {
  const rest = createStudioMannequinRestPose();
  const partner: NonNullable<StudioMannequinPersistentState["partner"]> = {
    params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
    pose: { ...rest, joints: { ...rest.joints, rightUpperArm: [0, 0, -Math.PI / 4] } },
    offset: [1, 0, 0], yawRad: 0.2,
  };
  return { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
    pose: { ...rest, joints: { ...rest.joints, leftUpperArm: [0, 0, angle] }, pelvisOffset: [0.1, 0, 0] },
    rig: { cameraFovDeg: 40 }, ...(duo ? { partner } : {}),
    imported: { lead: actor("lead"), ...(duo ? { partner: actor("partner") } : {}) } };
}

function canonical(state: StudioMannequinPersistentState): StudioMannequinPersistentState {
  const value = parseStudioMannequinState(serializeStudioMannequinState(state));
  if (!value) throw new Error("The canonical v4 SQLite fixture did not parse.");
  return value;
}

async function setup() {
  const database = await openStudioLocalDatabase({ vfs: "memory" });
  databases.push(database);
  return { database, repository: createStudioMannequinStateSqliteRepository({ acquireDatabase: async () => database }) };
}

async function rawState(database: Database): Promise<string> {
  const value = await database.kvGet(STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE, studioPoseRowKey(STUDIO_MANNEQUIN_STATE_SQLITE_KEY));
  if (value === null) throw new Error("The real SQLite pose row is absent.");
  return value;
}

function expectRawState(raw: string, expected: StudioMannequinPersistentState) {
  const document: unknown = JSON.parse(raw);
  const canonicalDocument: unknown = JSON.parse(serializeStudioMannequinState(expected));
  expect(document).toEqual(canonicalDocument);
  expect(document).toMatchObject({ version: 4, imported: expected.imported });
}

function reorderedActor(value: StudioMannequinImportedActorState): StudioMannequinImportedActorState {
  const { id, name, mime, byteSize, hash, rights, source, ...modelExtras } = value.model;
  const { status, commercialUse, attributionRequired, ...rightsExtras } = rights;
  const joints: Partial<Record<StudioMannequinJointId, string>> = {};
  for (const joint of [...STUDIO_MANNEQUIN_JOINT_IDS].reverse()) {
    const path = value.joints[joint];
    if (path !== undefined) joints[joint] = path;
  }
  return { calibration: value.calibration, joints,
    model: { ...modelExtras, source, rights: { ...rightsExtras, attributionRequired, commercialUse, status },
      hash, byteSize, mime, name, id }, version: value.version };
}

describe("가져온 사람형 모델 문서의 실제 SQLite 저장 경계", () => {
  it("45도 포즈와 공개 모델 정보를 v4로 저장하고 후속 포즈 편집도 실제 행에 반영한다", async () => {
    const s = await setup(), authored = authoredState(), expected = canonical(authored);
    expect(authored.pose.joints.leftUpperArm?.[2]).toBe(Math.PI / 4);
    const saving = s.repository.save(authored);
    // load는 같은 저장소의 미완료 쓰기 뒤를 기다려야 한다.
    expect(await s.repository.load()).toEqual(expected);
    expect(await saving).toEqual(expected);
    expect(expected.imported).toEqual(authored.imported);
    const firstRaw = await rawState(s.database);
    expectRawState(firstRaw, expected);

    const edited = authoredState(false, Math.PI / 6), editedExpected = canonical(edited);
    const editing = s.repository.save(edited);
    expect(await s.repository.load()).toEqual(editedExpected);
    expect(await editing).toEqual(editedExpected);
    expect(editedExpected.imported).toEqual(expected.imported);
    expect(editedExpected.rig).toEqual(expected.rig);
    expect(editedExpected.pose).not.toEqual(expected.pose);
    const editedRaw = await rawState(s.database);
    expect(editedRaw).not.toBe(firstRaw);
    expectRawState(editedRaw, editedExpected);
  });

  it("양쪽 모델·rig를 보존하며 의미가 같은 metadata의 키 순서 차이를 거절하지 않는다", async () => {
    const s = await setup(), authored = authoredState(true), expected = canonical(authored);
    const lead = authored.imported?.lead, partner = authored.imported?.partner;
    if (!lead || !partner || !authored.partner) throw new Error("The two-figure SQLite fixture is incomplete.");
    const reordered: StudioMannequinPersistentState = { ...authored,
      imported: { partner: reorderedActor(partner), lead: reorderedActor(lead) } };
    expect(reordered.imported).toEqual(authored.imported);
    expect(JSON.stringify(reordered.imported)).not.toBe(JSON.stringify(authored.imported));
    expect(authored.partner.pose.joints.rightUpperArm?.[2]).toBe(-Math.PI / 4);
    expect(await s.repository.save(reordered)).toEqual(expected);
    const loaded = await s.repository.load();
    expect(loaded).toEqual(expected);
    expect(loaded?.imported).toEqual(authored.imported);
    expect(loaded?.partner).toEqual(expected.partner);
    expect(loaded?.rig).toEqual(expected.rig);
    expectRawState(await rawState(s.database), expected);
  });

  it("1인·2인·리그·모델에서 양손을 저장소 재개방 후에도 보존하고 잘못된 손이 기존 행을 덮지 않는다", async () => {
    const { database, repository } = await setup();
    const { params, pose, partner, rig, imported } = authoredState(true);
    if (!partner) throw new Error("상대 인형이 없습니다.");
    const hands = {
      fingerPose: clampStudioMannequinFingerPose({ left: { thumb: [19, 39, 59] }, right: { middle: [7, 8, 9] } }),
      leftSplayDeg: { thumb: -8 }, rightSplayDeg: { ring: 11 },
    };
    const solo = { params, pose, hands };
    const duo = {
      ...solo,
      partner: {
        ...partner, handPresetId: "hand-peace",
        hands: {
          fingerPose: clampStudioMannequinFingerPose({ right: { index: [14, 29, 5] } }),
          leftSplayDeg: { ring: -11 }, rightSplayDeg: { index: 24 },
        },
      },
    };
    for (const state of [solo, duo, { ...duo, rig }, { ...duo, rig, imported }]) {
      const saved = await repository.save(state);
      const reopened = createStudioMannequinStateSqliteRepository({ acquireDatabase: async () => database });
      const restored = await reopened.load();
      expect(restored).toEqual(saved);
      expect(restored?.hands).toEqual(hands);
      expect(restored?.partner?.hands).toEqual("partner" in state ? duo.partner.hands : undefined);
      expect(await rawState(database)).toBe(serializeStudioMannequinState(state));
    }
    const before = await rawState(database);
    const invalid = { ...hands, rightSplayDeg: { ring: 91 } };
    expect(() => repository.save({ ...duo, hands: invalid })).toThrow();
    expect(() => repository.save({ ...duo, partner: { ...duo.partner, hands: invalid } })).toThrow();
    expect(await rawState(database)).toBe(before);
  });

  it("중첩 unknown·private key와 정규화로 값이 달라지는 입력을 동기 거절하고 이전 행을 보존한다", async () => {
    const s = await setup(), valid = canonical(authoredState(true));
    await s.repository.save(valid);
    const before = await rawState(s.database), lead = valid.imported?.lead;
    if (!lead) throw new Error("The valid SQLite fixture has no lead model.");
    const invalidModels = [
      { ...lead.model, rights: { ...lead.model.rights, unexpectedPolicy: "discarded" } },
      { ...lead.model, storageId: "private-model-storage-key" },
      { ...lead.model, name: " " + lead.model.name + " " },
    ];
    for (const model of invalidModels) {
      const invalid = { ...valid, imported: { ...valid.imported, lead: { ...lead, model } } };
      expect(() => s.repository.save(invalid)).toThrow();
      expect(await rawState(s.database)).toBe(before);
      expect(await s.repository.load()).toEqual(valid);
    }
  });
});
