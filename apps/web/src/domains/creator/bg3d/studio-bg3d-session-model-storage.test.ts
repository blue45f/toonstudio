import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioBg3dModelAttachment, prepareVerifiedBg3dModelRecord } from "./bg3d-model-library";
import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES } from "./studio-bg3d-glb-validation";
import { persistStudioBg3dVerifiedImportAiUse } from "./studio-bg3d-import-aigc-marker";
import { STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS } from "./studio-bg3d-meshopt";
import { admitStoredBg3dModelForRenderingV12, importVerifiedBg3dModelsAtomicallyV12 } from "./studio-bg3d-model-library-loader";
import {
  admitStudioModelSource, canCloseTemporaryStudioDraft, hasTemporaryStudioModels, persistTemporaryStudioModels, readSessionModelSource,
  confirmSessionModelStorage, forgetStudioModelStorage, rememberSessionModelAiUse, rememberSessionModelSource,
  retainSessionModelSource, sessionUsesStudioModelStorage, verifyStudioModelSourceReuse,
} from "./studio-bg3d-session-model-storage";

vi.mock("./studio-bg3d-model-library-loader", () => ({
  admitStoredBg3dModelForRenderingV12: vi.fn(),
  importVerifiedBg3dModelsAtomicallyV12: vi.fn(),
}));

vi.mock("./studio-bg3d-import-aigc-marker", () => ({ persistStudioBg3dVerifiedImportAiUse: vi.fn() }));
const writeAiUse = vi.mocked(persistStudioBg3dVerifiedImportAiUse);
const actorUse = { aiGenerated: "yes", aiTraining: "prohibited" } as const;

const policy = { profile: "mobile", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES } as const;
const validation = {
  ...policy, executionBackend: "direct", supportedRequiredExtensions: STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS,
} as const;
const write = vi.mocked(importVerifiedBg3dModelsAtomicallyV12);
const stored = vi.mocked(admitStoredBg3dModelForRenderingV12);

async function source(ingress?: { kind: "user-file" | "studio-generated"; modelFileExport: "allowed" | "unknown" }) {
  const path = join(dirname(fileURLToPath(import.meta.url)), "../../../../public/assets/3d/webtoon-scenes/mint-mobile.glb");
  const bytes = new Uint8Array(readFileSync(path));
  const file = { name: "mint.glb", type: "model/gltf-binary", size: bytes.byteLength, arrayBuffer: async () => bytes.slice().buffer };
  const record = await prepareVerifiedBg3dModelRecord({ file, ...(ingress ? { ingress } : {}), rights: { status: "licensed", licenseName: "보관함 복원 검증용", commercialUse: true } }, validation);
  const attachment = createStudioBg3dModelAttachment(record);
  const connections = new Map([[record.id, attachment]]);
  const models = [{ modelId: record.id }, { modelId: record.id }];
  return { record, attachment, models, connections };
}

beforeEach(() => vi.resetAllMocks());

describe("다른 작업 창이 보관함을 사용 중일 때 임시로 연 모델", () => {
  it("원본 검증 뒤에만 표기를 저장하고, 표기만 실패하면 영구 ID로 다시 시도한다", async () => {
    const { record, attachment, models, connections } = await source();
    const permanent = (await source()).record;
    rememberSessionModelSource(attachment, record, policy);
    rememberSessionModelAiUse(attachment, permanent, { aiGenerated: "no" });
    rememberSessionModelAiUse(attachment, record, actorUse);
    rememberSessionModelAiUse(attachment, record, { aiTraining: "allowed" });
    connections.set(record.id, retainSessionModelSource(attachment, { ...attachment, metricPolicy: "authored-metres" }));
    write.mockRejectedValueOnce(new Error("locked"))
      .mockResolvedValueOnce([{ ...permanent, rights: { ...permanent.rights, commercialUse: false } }])
      .mockResolvedValueOnce([permanent]);
    writeAiUse.mockResolvedValueOnce("failed").mockResolvedValueOnce("saved");
    const persist = () => persistTemporaryStudioModels(models, connections);
    expect(await persist()).toBe(false);
    expect(await persist()).toBe(false);
    expect(writeAiUse).not.toHaveBeenCalled();
    expect(await persist()).toBe(false);
    expect(hasTemporaryStudioModels(models, connections)).toBe(true);
    expect(sessionUsesStudioModelStorage(permanent.id, connections, models)).toBe(true);
    expect(await persist()).toBe(true);
    expect(hasTemporaryStudioModels(models, connections)).toBe(false);
    expect(await persist()).toBe(true);
    expect(write).toHaveBeenCalledTimes(3);
    expect(writeAiUse.mock.calls.map(([records, choice]) => [records, choice])).toEqual([
      [[permanent], actorUse], [[permanent], actorUse],
    ]);
  });

  it("같은 모델을 일반 가져오기로 저장할 때도 표기를 보존하고 기존 기록은 덮어쓰지 않는다", async () => {
    const { record, attachment, models, connections } = await source();
    const permanent = (await source()).record;
    rememberSessionModelSource(attachment, record, policy);
    rememberSessionModelAiUse(attachment, record, actorUse);
    writeAiUse.mockResolvedValueOnce("failed").mockResolvedValueOnce("existing");
    expect(await confirmSessionModelStorage(attachment, permanent)).toBe(true);
    expect(hasTemporaryStudioModels(models, connections)).toBe(true);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(true);
    expect(hasTemporaryStudioModels(models, connections)).toBe(false);
    expect(await confirmSessionModelStorage(attachment, permanent)).toBe(true);
    expect(write).not.toHaveBeenCalled();
    expect(writeAiUse).toHaveBeenCalledTimes(2);
    expect(writeAiUse).toHaveBeenLastCalledWith([permanent], actorUse, expect.anything(), expect.any(Function));
  });

  it("표기 저장이 중단되고 보관함에서 삭제되면 이전 영수증을 재사용하지 않는다", async () => {
    const { record, attachment, models, connections } = await source();
    const permanent = (await source()).record;
    const replacement = (await source()).record;
    rememberSessionModelSource(attachment, record, policy);
    rememberSessionModelAiUse(attachment, record, actorUse);
    const abort = new AbortController();
    write.mockResolvedValueOnce([permanent]).mockResolvedValueOnce([replacement]);
    writeAiUse.mockImplementationOnce(async () => {
      abort.abort();
      return "cancelled" as const;
    }).mockResolvedValueOnce("saved");
    expect(await persistTemporaryStudioModels(models, connections, abort.signal)).toBe(false);
    expect(writeAiUse.mock.calls[0]?.[2]).toBe(abort.signal);
    expect(writeAiUse.mock.calls[0]?.[3]()).toBe(false);
    expect(hasTemporaryStudioModels(models, connections)).toBe(true);
    forgetStudioModelStorage(permanent.id, connections);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(true);
    expect(writeAiUse.mock.calls.map(([records]) => records[0]?.id)).toEqual([permanent.id, replacement.id]);
  });

  it("직접 검증한 같은 파일의 새 ID를 허용하고 해시가 같아도 권리·출처·크기가 바뀐 저장 결과는 거절한다", async () => {
    const ingress = { kind: "user-file", modelFileExport: "allowed" } as const;
    const { record, attachment, models, connections } = await source(ingress);
    rememberSessionModelSource(attachment, record, policy);
    const permanent = (await source(ingress)).record;
    const generated = (await source({ ...ingress, kind: "studio-generated" })).record;
    expect(permanent.id).not.toBe(record.id);
    expect(permanent.rights.commercialUse).toBe(true);
    expect(await verifyStudioModelSourceReuse(record, permanent)).toBe(true);
    for (const changed of [generated, { ...permanent, byteSize: permanent.byteSize + 1 },
      { ...permanent, rights: { ...permanent.rights, commercialUse: false } }]) {
      write.mockResolvedValueOnce([changed]);
      expect(await persistTemporaryStudioModels(models, connections)).toBe(false);
      expect(hasTemporaryStudioModels(models, connections)).toBe(true);
    }
    write.mockResolvedValueOnce([permanent]);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(true);
    expect(sessionUsesStudioModelStorage(permanent.id, connections, [], [{ customModels: models }])).toBe(true);
    expect(sessionUsesStudioModelStorage(permanent.id, connections, models, [])).toBe(true);
    expect(sessionUsesStudioModelStorage(permanent.id, connections, [])).toBe(true);
    expect(sessionUsesStudioModelStorage(permanent.id, connections, [], [])).toBe(false);
    expect(sessionUsesStudioModelStorage(generated.id, connections, models)).toBe(false);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(true);
    expect(write).toHaveBeenCalledTimes(4);
  });

  it("검증한 임시 원본만 같은 정책으로 메모리에서 검사하고 복사한 레코드는 보관함에서 확인한다", async () => {
    const { record, attachment } = await source();
    rememberSessionModelSource(attachment, record, policy);
    expect(readSessionModelSource(attachment, record.id)).toBe(record);
    expect(readSessionModelSource(attachment, "other")).toBeUndefined();
    expect(readSessionModelSource({ ...attachment }, record.id)).toBeUndefined();
    const verified = await admitStudioModelSource(record, validation);
    expect(verified.verifiedSha256).toBe(record.contentHash);
    expect(stored).not.toHaveBeenCalled();
    stored.mockRejectedValueOnce(new Error("blocked"));
    await expect(admitStudioModelSource({ ...record }, validation)).rejects.toThrow("blocked");
    expect(stored).toHaveBeenCalledExactlyOnceWith(record.id, validation);
  });

  it("닫기 전에 임시 원본을 저장하고 실패 시 명시적으로 버리기를 선택해야 닫는다", async () => {
    const { record, attachment, models, connections } = await source();
    rememberSessionModelSource(attachment, record, policy);
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    write.mockRejectedValueOnce(new Error("locked")).mockRejectedValueOnce(new Error("locked"));
    const close = () => canCloseTemporaryStudioDraft(models, connections, () => true, confirm);
    expect(await close()).toBe(false);
    expect(await close()).toBe(true);
    expect(hasTemporaryStudioModels(models, connections)).toBe(true);
    write.mockResolvedValueOnce([record]);
    expect(await close()).toBe(true);
    expect(hasTemporaryStudioModels(models, connections)).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("기다리는 사이 교체된 편집기에는 닫기 요청을 전파하지 않는다", async () => {
    const { record, attachment, models, connections } = await source();
    rememberSessionModelSource(attachment, record, policy);
    const confirm = vi.fn();
    write.mockRejectedValueOnce(new Error("locked"));
    let active = true;
    const result = canCloseTemporaryStudioDraft(models, connections, () => active, confirm);
    active = false;
    expect(await result).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(await canCloseTemporaryStudioDraft(models, connections, () => true, () => {
      throw new Error("차단됨");
    })).toBe(false);
  });

  it.each(["studio-generated", "user-file"] as const)("보관함으로 옮긴 %s 원본은 출처와 반출 제한을 모두 유지한다", async (kind) => {
    const ingress = { kind, modelFileExport: "unknown" } as const;
    const { record, attachment, models, connections } = await source(ingress);
    rememberSessionModelSource(attachment, record, policy);
    const permanent = await source(ingress);
    write.mockResolvedValueOnce([permanent.record]);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(true);
    expect(write.mock.calls[0]?.[0]).toMatchObject([{ ingress, expectedSha256: record.contentHash }]);
  });

  it("출처를 모르는 임시 레코드를 저장할 때 기기 파일로 바꾸거나 반출을 허용하지 않는다", async () => {
    const { record, attachment, models, connections } = await source();
    rememberSessionModelSource(attachment, record, policy);
    write.mockResolvedValueOnce([(await source()).record]);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(true);
    expect(write.mock.calls[0]?.[0][0]).not.toHaveProperty("ingress");
  });

  it("분류를 바꾼 뒤 원본 저장이 실패해도 연결이 남고 성공하면 새 저장 ID로 중복 기록하지 않는다", async () => {
    const { record, attachment, models, connections } = await source({ kind: "user-file", modelFileExport: "allowed" });
    rememberSessionModelSource(attachment, record, policy);
    connections.set(record.id, retainSessionModelSource(attachment, { ...attachment, metricPolicy: "authored-metres" }));
    expect(hasTemporaryStudioModels(models, connections)).toBe(true);
    write.mockRejectedValueOnce(new Error("storage busy")).mockResolvedValueOnce([{ ...record, id: "durable" }]);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(false);
    expect(hasTemporaryStudioModels(models, connections)).toBe(true);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(true);
    expect(hasTemporaryStudioModels(models, connections)).toBe(false);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
    const [batch, options] = write.mock.calls[1]!;
    expect(options).toMatchObject({ ...policy, executionBackend: "worker" });
    expect(batch).toHaveLength(1);
    expect(batch[0]).toMatchObject({
      expectedSha256: record.contentHash, rights: record.rights,
      file: { size: record.byteSize, type: record.mime },
      ingress: { kind: "user-file", modelFileExport: "allowed" },
    });
    expect(readSessionModelSource(connections.get(record.id)!, record.id)).toBe(record);
  });

  it("사라진 모델·중단한 요청은 건너뛰고 다른 원본을 돌려주면 저장 성공으로 처리하지 않는다", async () => {
    const { record, attachment, models, connections } = await source();
    rememberSessionModelSource(attachment, record, policy);
    expect(await persistTemporaryStudioModels([], connections)).toBe(true);
    expect(await persistTemporaryStudioModels(models, connections, AbortSignal.abort())).toBe(false);
    expect(write).not.toHaveBeenCalled();
    write.mockResolvedValueOnce([{ ...record, contentHash: "sha256:incorrect" }]);
    expect(await persistTemporaryStudioModels(models, connections)).toBe(false);
    expect(hasTemporaryStudioModels(models, connections)).toBe(true);
  });
});
