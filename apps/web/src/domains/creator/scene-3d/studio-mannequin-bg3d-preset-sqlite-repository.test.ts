import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EMPTY_STUDIO_BG3D_LT_USER_PRESET_PAYLOAD,
  createStudioBg3dLtUserPreset,
} from "../bg3d/studio-bg3d-lt-preset-library";
import {
  STUDIO_BG3D_LT_BUILT_IN_PRESETS,
  STUDIO_BG3D_LT_PRESET_MAX_BYTES,
  type StudioBg3dLtPresetPayload,
} from "../bg3d/studio-bg3d-lt-presets";
import { persistSession } from "@/platform/auth-session-bridge";
import { studioPoseRowKey } from "../workspace/studio-private-pose-row";
import { openStudioLocalDatabase } from "../workspace/local-database";

import {
  STUDIO_BG3D_LT_PRESET_SQLITE_KEY,
  STUDIO_BG3D_LT_PRESET_SQLITE_NAMESPACE,
  STUDIO_MANNEQUIN_STATE_SQLITE_KEY,
  STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE,
  createStudioBg3dLtPresetSqliteRepository,
  createStudioMannequinStateSqliteRepository,
  parseCanonicalStudioBg3dLtPresetSqlitePayload,
  parseCanonicalStudioMannequinSqliteState,
} from "./studio-mannequin-bg3d-preset-sqlite-repository";
import {
  STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
} from "./studio-mannequin-model";
import {
  STUDIO_MANNEQUIN_STATE_DOC_DUO_VERSION,
  STUDIO_MANNEQUIN_STATE_DOC_KIND,
  STUDIO_MANNEQUIN_STATE_DOC_MAX_BYTES,
  STUDIO_MANNEQUIN_STATE_DOC_VERSION,
  STUDIO_MANNEQUIN_POSE_PRESETS,
  canonicalizeStudioMannequinPartner,
  parseStudioMannequinState,
  serializeStudioMannequinState,
  type StudioMannequinPersistentState,
} from "./studio-mannequin-poses";

import type { StudioLocalDatabase } from "../workspace/local-database";

const databases: StudioLocalDatabase[] = [];

async function memoryDatabase(): Promise<StudioLocalDatabase> {
  const database = await openStudioLocalDatabase({ vfs: "memory" });
  databases.push(database);
  return database;
}

function mannequinState(heightCm = 168): StudioMannequinPersistentState {
  return {
    params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm },
    pose: STUDIO_MANNEQUIN_POSE_PRESETS.find((preset) => preset.id === "run")!.pose,
  };
}

/** 2인 구도 상대 인형이 있는 상태(B-02) — 상대는 저장 정본으로 만든다(훅과 같은 경로). */
function duoMannequinState(): StudioMannequinPersistentState {
  const base = mannequinState();
  return {
    ...base,
    partner: canonicalizeStudioMannequinPartner({
      params: { ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 158 },
      pose: base.pose,
      offset: [0, 0, 0.42],
      yawRad: Math.PI,
    }),
  };
}

function ltPayload(name = "웹툰 LT"): StudioBg3dLtPresetPayload {
  const source = STUDIO_BG3D_LT_BUILT_IN_PRESETS[0];
  const created = createStudioBg3dLtUserPreset(
    EMPTY_STUDIO_BG3D_LT_USER_PRESET_PAYLOAD,
    {
      id: "user.sqlite-lt",
      name,
      description: "SQLite 라운드트립 검증용 사용자 프리셋입니다.",
      line: source.line,
      tone: source.tone,
    },
  );
  if (!created.ok) throw new Error(created.reason);
  return created.payload;
}

afterEach(async () => {
  persistSession(null);
  await Promise.all(databases.splice(0).map((database) => database.close()));
});

describe("mannequin and BG3D LT shared SQLite repositories", () => {
  it("추출 포즈와 패널이 서로의 저장이나 다른 사용자의 인형을 덮어쓰지 않는다", async () => {
    const database = await memoryDatabase();
    const create = () => createStudioMannequinStateSqliteRepository({ acquireDatabase: async () => database });
    const legacy = serializeStudioMannequinState(mannequinState(152));
    await database.kvSet(STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE, STUDIO_MANNEQUIN_STATE_SQLITE_KEY, legacy);
    persistSession({ user: { id: "artist" } });
    const panel = create(), extraction = create();
    expect(await panel.load()).toBeNull();
    expect(await extraction.load()).toBeNull();
    const saved = await panel.save(mannequinState(172));
    await expect(extraction.save(mannequinState(185))).rejects.toMatchObject({ code: "conflict" });
    expect(await extraction.load()).toEqual(saved);
    persistSession({ user: { id: "guest" } });
    expect(await create().load()).toBeNull();
    await expect(panel.save(mannequinState(165))).rejects.toMatchObject({ name: "AbortError" });
    await create().save(mannequinState(159));
    persistSession({ user: { id: "artist" } });
    expect(await create().load()).toEqual(saved);
    expect(await database.kvGet(STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE, STUDIO_MANNEQUIN_STATE_SQLITE_KEY)).toBe(legacy);
  });

  it("round-trips both authorities through real sqlite-wasm without namespace overlap", async () => {
    const database = await memoryDatabase();
    const mannequin = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => database,
    });
    const bg3d = createStudioBg3dLtPresetSqliteRepository({
      acquireDatabase: async () => database,
    });
    const authoredMannequin = mannequinState();
    const authoredLt = ltPayload();

    await expect(mannequin.load()).resolves.toBeNull();
    await expect(bg3d.load()).resolves.toBe(EMPTY_STUDIO_BG3D_LT_USER_PRESET_PAYLOAD);
    const savedMannequin = await mannequin.save(authoredMannequin);
    await bg3d.save(authoredLt);

    const reopenedMannequin = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => database,
    });
    const reopenedBg3d = createStudioBg3dLtPresetSqliteRepository({
      acquireDatabase: async () => database,
    });
    await expect(reopenedMannequin.load()).resolves.toEqual(savedMannequin);
    await expect(reopenedBg3d.load()).resolves.toEqual(authoredLt);
    expect(STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE).not.toBe(
      STUDIO_BG3D_LT_PRESET_SQLITE_NAMESPACE,
    );
    expect(STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE).toContain("v12");
    expect(STUDIO_BG3D_LT_PRESET_SQLITE_NAMESPACE).toContain("v12");
  });

  it("stores only strict canonical bytes for each authority", async () => {
    const database = await memoryDatabase();
    const mannequin = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => database,
    });
    const bg3d = createStudioBg3dLtPresetSqliteRepository({
      acquireDatabase: async () => database,
    });
    const savedMannequin = await mannequin.save(mannequinState());
    const savedLt = await bg3d.save(ltPayload());

    const mannequinRaw = await database.kvGet(
      STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE,
      studioPoseRowKey(STUDIO_MANNEQUIN_STATE_SQLITE_KEY),
    );
    const ltRaw = await database.kvGet(
      STUDIO_BG3D_LT_PRESET_SQLITE_NAMESPACE,
      STUDIO_BG3D_LT_PRESET_SQLITE_KEY,
    );
    expect(parseCanonicalStudioMannequinSqliteState(mannequinRaw!)).toEqual(savedMannequin);
    expect(parseCanonicalStudioBg3dLtPresetSqlitePayload(ltRaw!)).toEqual(savedLt);
    expect(mannequinRaw).toBe(serializeStudioMannequinState(savedMannequin));
  });

  it("rejects corrupt, future, unknown-field, non-canonical, and oversized mannequin rows", async () => {
    const database = await memoryDatabase();
    const repository = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => database,
    });
    const canonical = serializeStudioMannequinState(mannequinState());
    const document = JSON.parse(canonical) as Record<string, unknown>;
    const invalidRows = [
      "{broken",
      JSON.stringify({ ...document, version: 99 }),
      JSON.stringify({ ...document, futureField: true }),
      JSON.stringify(document, null, 2),
      `{"kind":"${STUDIO_MANNEQUIN_STATE_DOC_KIND}","version":${STUDIO_MANNEQUIN_STATE_DOC_VERSION},"padding":"${"x".repeat(STUDIO_MANNEQUIN_STATE_DOC_MAX_BYTES)}"}`,
    ];

    for (const raw of invalidRows) {
      await database.kvSet(
        STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE,
        studioPoseRowKey(STUDIO_MANNEQUIN_STATE_SQLITE_KEY),
        raw,
      );
      await expect(repository.load()).rejects.toMatchObject({ code: "invalid" });
    }
  });

  it("rejects corrupt, future, unknown-field, non-canonical, and oversized LT rows", async () => {
    const database = await memoryDatabase();
    const repository = createStudioBg3dLtPresetSqliteRepository({
      acquireDatabase: async () => database,
    });
    const payload = ltPayload();
    const canonical = JSON.stringify(payload);
    const invalidRows = [
      "{broken",
      JSON.stringify({ ...payload, version: 99 }),
      JSON.stringify({ ...payload, futureField: true }),
      JSON.stringify(payload, null, 2),
      `{"padding":"${"x".repeat(STUDIO_BG3D_LT_PRESET_MAX_BYTES)}"}`,
    ];

    expect(canonical.length).toBeLessThan(STUDIO_BG3D_LT_PRESET_MAX_BYTES);
    for (const raw of invalidRows) {
      await database.kvSet(
        STUDIO_BG3D_LT_PRESET_SQLITE_NAMESPACE,
        STUDIO_BG3D_LT_PRESET_SQLITE_KEY,
        raw,
      );
      await expect(repository.load()).rejects.toMatchObject({ code: "invalid" });
    }
  });

  it("rejects typed mannequin values that would be silently clamped or stripped", async () => {
    const database = await memoryDatabase();
    const repository = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => database,
    });
    const outOfRange = {
      ...mannequinState(),
      params: { ...mannequinState().params, heightCm: 999 },
    };
    await expect(Promise.resolve().then(() => repository.save(outOfRange)))
      .rejects.toMatchObject({ code: "invalid" });

    const unknown = {
      ...mannequinState(),
      futureField: true,
    } as unknown as StudioMannequinPersistentState;
    await expect(Promise.resolve().then(() => repository.save(unknown)))
      .rejects.toMatchObject({ code: "invalid" });

    const malformed = { params: null, pose: null } as unknown as StudioMannequinPersistentState;
    await expect(Promise.resolve().then(() => repository.save(malformed)))
      .rejects.toMatchObject({ code: "invalid" });
  });

  it("2인 구도 상대 인형을 v2 정본 바이트로 저장·복원하고, 상대를 빼면 v1 바이트로 돌아간다", async () => {
    const database = await memoryDatabase();
    const repository = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => database,
    });
    const saved = await repository.save(duoMannequinState());
    const raw = await database.kvGet(
      STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE,
      studioPoseRowKey(STUDIO_MANNEQUIN_STATE_SQLITE_KEY),
    );
    expect((JSON.parse(raw!) as { version: number }).version).toBe(STUDIO_MANNEQUIN_STATE_DOC_DUO_VERSION);
    expect(raw).toBe(serializeStudioMannequinState(saved));
    expect(saved.partner?.params.heightCm).toBe(158);
    const reopened = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => database,
    });
    await expect(reopened.load()).resolves.toEqual(saved);

    const partner = saved.partner;
    if (!partner) throw new Error("저장할 상대 인형이 없습니다.");
    await repository.save({ ...saved, partner: { ...partner, handPresetId: "hand-peace" } });
    expect((await reopened.load())?.partner?.handPresetId).toBe("hand-peace");

    const solo = await repository.save(mannequinState());
    const soloRaw = await database.kvGet(
      STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE,
      studioPoseRowKey(STUDIO_MANNEQUIN_STATE_SQLITE_KEY),
    );
    expect((JSON.parse(soloRaw!) as { version: number }).version).toBe(STUDIO_MANNEQUIN_STATE_DOC_VERSION);
    expect("partner" in solo).toBe(false);
  });

  it("상대 인형도 조용한 클램프·필드 제거가 필요한 값은 저장을 거부한다", async () => {
    const database = await memoryDatabase();
    const repository = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => database,
    });
    const base = duoMannequinState();
    const partner = base.partner!;
    const rejected = [
      { ...base, partner: { ...partner, offset: [99, 0, 0.42] } },
      { ...base, partner: { ...partner, params: { ...partner.params, heightCm: 999 } } },
      { ...base, partner: { ...partner, futureField: true } },
      { ...base, partner: { ...partner, handPresetId: "run" } },
      { ...base, partner: "partner" },
    ] as unknown as StudioMannequinPersistentState[];
    for (const state of rejected) {
      await expect(Promise.resolve().then(() => repository.save(state)))
        .rejects.toMatchObject({ code: "invalid" });
    }
    // 값이 undefined 인 partner 키는 JSON 에 실리지 않으므로 상대 없음과 같다.
    const withUndefined = { ...mannequinState(), partner: undefined };
    await expect(repository.save(withUndefined)).resolves.toEqual(
      parseStudioMannequinState(serializeStudioMannequinState(mannequinState())),
    );

    // 상대 키가 빠진 v2 행은 정본이 아니다(저장 계약은 상대가 없으면 v1 이다).
    const document = JSON.parse(serializeStudioMannequinState(base)) as Record<string, unknown>;
    delete document.partner;
    await database.kvSet(
      STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE,
      studioPoseRowKey(STUDIO_MANNEQUIN_STATE_SQLITE_KEY),
      JSON.stringify(document),
    );
    await expect(repository.load()).rejects.toMatchObject({ code: "invalid" });
  });

  it("queues overlapping complete snapshots in invocation order", async () => {
    let firstWriteRelease!: () => void;
    const firstWriteGate = new Promise<void>((resolve) => {
      firstWriteRelease = resolve;
    });
    let mannequinWrites = 0;
    let mannequinLatest = "";
    const mannequinDatabase = {
      kvCompareAndSet: vi.fn(async (_namespace: string, _key: string, expected: string | null, raw: string) => {
        if (++mannequinWrites === 1) await firstWriteGate;
        expect(expected).toBe(mannequinLatest || null);
        mannequinLatest = raw;
        return true;
      }),
    } as unknown as StudioLocalDatabase;
    const mannequin = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => mannequinDatabase,
    });

    const first = mannequin.save(mannequinState(170));
    const second = mannequin.save(mannequinState(190));
    await vi.waitFor(() => expect(mannequinWrites).toBe(1));
    firstWriteRelease();
    await Promise.all([first, second]);
    expect(parseStudioMannequinState(mannequinLatest)?.params.heightCm).toBe(190);

    let ltWrites = 0;
    const ltOrder: string[] = [];
    const bg3d = createStudioBg3dLtPresetSqliteRepository({
      acquireDatabase: async () => ({
        kvSet: vi.fn(async (_namespace: string, _key: string, raw: string) => {
          ltWrites += 1;
          ltOrder.push(parseCanonicalStudioBg3dLtPresetSqlitePayload(raw).presets[0]!.name);
        }),
      } as unknown as StudioLocalDatabase),
    });
    await Promise.all([bg3d.save(ltPayload("첫 저장")), bg3d.save(ltPayload("마지막 저장"))]);
    expect(ltWrites).toBe(2);
    expect(ltOrder).toEqual(["첫 저장", "마지막 저장"]);
  });

  it("surfaces SQLite/OPFS failure without probing browser storage", async () => {
    const unavailable = async (): Promise<StudioLocalDatabase> => {
      throw new Error("SAH pool blocked");
    };
    const mannequin = createStudioMannequinStateSqliteRepository({
      acquireDatabase: unavailable,
    });
    const bg3d = createStudioBg3dLtPresetSqliteRepository({
      acquireDatabase: unavailable,
    });

    await expect(mannequin.load()).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringContaining("SAH pool blocked"),
    });
    await expect(bg3d.save(ltPayload())).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringContaining("SAH pool blocked"),
    });
  });

  it("손 접촉·콘트라포스토·사면도·화각 설정이 있는 v3 상태를 정본 바이트로 저장·복원하고 비정본 rig 값은 거부한다", async () => {
    const database = await memoryDatabase();
    const repository = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => database,
    });
    const authored: StudioMannequinPersistentState = {
      ...duoMannequinState(),
      rig: {
        expression: "smile",
        handContacts: { left: "hip", right: "chin" },
        contrapposto: "left",
        quadView: true,
        cameraFovDeg: 22,
        projection: "orthographic",
      },
    };
    const saved = await repository.save(authored);
    const raw = await database.kvGet(
      STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE,
      studioPoseRowKey(STUDIO_MANNEQUIN_STATE_SQLITE_KEY),
    );
    expect((JSON.parse(raw!) as { version: number }).version).toBe(3);
    expect(saved.rig?.expression).toBe("smile");
    expect(raw).toBe(serializeStudioMannequinState(saved));

    const reopened = createStudioMannequinStateSqliteRepository({
      acquireDatabase: async () => database,
    });
    await expect(reopened.load()).resolves.toEqual(saved);

    const invalidRigCandidates = [
      { ...mannequinState(), rig: { expression: "calm" } },
      { ...mannequinState(), rig: { expression: "missing", cameraFovDeg: 22 } },
      { ...mannequinState(), rig: {} },
      { ...mannequinState(), rig: { cameraFovDeg: 35 } },
      { ...mannequinState(), rig: { cameraFovDeg: 140 } },
      { ...mannequinState(), rig: { quadView: false } },
      { ...mannequinState(), rig: { handContacts: { left: "unknown" } } },
    ] as unknown as StudioMannequinPersistentState[];

    for (const candidate of invalidRigCandidates) {
      await expect(Promise.resolve().then(() => repository.save(candidate)))
        .rejects.toMatchObject({ code: "invalid" });
    }
  });
});
