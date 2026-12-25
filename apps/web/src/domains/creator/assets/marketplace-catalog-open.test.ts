import { beforeEach, describe, expect, it, vi } from "vitest";
import { openStudioMarketplaceCatalog, confirmStudioMarketplacePackSync } from "./marketplace-catalog-open";
import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";
import { createDefaultStudioBg3dSceneDocument } from "../bg3d/studio-bg3d-scene-document";

const mocks = vi.hoisted(() => ({ resolve: vi.fn(), prepare: vi.fn(), prepareProcedural: vi.fn() }));
vi.mock("../studio-creator-pack-runtime", () => ({ resolveStudioCreatorBundledCatalogTarget: mocks.resolve }));
vi.mock("./marketplace-cc0-model", () => ({ prepareStudioMarketplaceCc0ModelScene: mocks.prepare }));
vi.mock("../bg3d/studio-marketplace-procedural-scene", () => ({ prepareStudioMarketplaceProceduralScene: mocks.prepareProcedural }));
const pack = {} as StudioCreatorPackDefinition;
const actions = () => ({ isCurrent: () => true, canMutate: () => true,
  openTemplate: vi.fn(), openBackground3d: vi.fn(), setInitialScene: vi.fn() });
describe("market catalog opening", () => {
  beforeEach(() => vi.resetAllMocks());
  it("prepares the exact procedural selection once without marking the cut inserted", async () => {
    const runtimeRef = "market-procedural/scene/apartment-reading";
    mocks.resolve.mockReturnValue({ status: "supported", target: { kind: "bg3d-procedural-catalog", runtimeRef } });
    const prepared = createDefaultStudioBg3dSceneDocument();
    mocks.prepareProcedural.mockReturnValue(prepared);
    const ports = actions();
    const result = await openStudioMarketplaceCatalog(pack, ports);
    expect(result.status).toBe("opened");
    expect(result.message).toContain("구도를 확인하고 컷에 삽입");
    expect(mocks.prepareProcedural).toHaveBeenCalledExactlyOnceWith(runtimeRef, expect.objectContaining({ isCurrent: expect.any(Function) }));
    expect(ports.openBackground3d).toHaveBeenCalledOnce();
    expect(ports.setInitialScene).toHaveBeenCalledExactlyOnceWith(prepared);
    expect(ports.openTemplate).not.toHaveBeenCalled();
    expect(mocks.prepare).not.toHaveBeenCalled();
  });
  it("does not publish a prepared scene after the account or document generation changes", async () => {
    mocks.resolve.mockReturnValue({ status: "supported", target: { kind: "bg3d-procedural-catalog", runtimeRef: "market-procedural/pose/running" } });
    let current = true;
    mocks.prepareProcedural.mockImplementation(() => {
      current = false;
      return createDefaultStudioBg3dSceneDocument();
    });
    const ports = { ...actions(), isCurrent: () => current };
    expect((await openStudioMarketplaceCatalog(pack, ports)).status).toBe("unsupported");
    expect(ports.openBackground3d).not.toHaveBeenCalled();
    expect(ports.setInitialScene).not.toHaveBeenCalled();
  });
  it("does not prepare a procedural scene for a locked target", async () => {
    mocks.resolve.mockReturnValue({ status: "supported", target: { kind: "bg3d-procedural-catalog", runtimeRef: "market-procedural/pose/running" } });
    const ports = { ...actions(), canMutate: () => false };
    expect((await openStudioMarketplaceCatalog(pack, ports)).status).toBe("unsupported");
    expect(mocks.prepareProcedural).not.toHaveBeenCalled();
    expect(ports.openBackground3d).not.toHaveBeenCalled();
    expect(ports.setInitialScene).not.toHaveBeenCalled();
  });
  it("opens the exact prepared model scene", async () => {
    mocks.resolve.mockReturnValue({ status: "supported", target: { kind: "3d-asset-catalog", runtimeRef: "registered" } });
    const prepared = createDefaultStudioBg3dSceneDocument();
    mocks.prepare.mockResolvedValue(prepared);
    const ports = actions();
    expect((await openStudioMarketplaceCatalog(pack, ports)).status).toBe("opened");
    expect(ports.openBackground3d).toHaveBeenCalledOnce();
    expect(ports.setInitialScene).toHaveBeenCalledWith(prepared);
  });
  it("compensates a stale prepared model without opening the editor", async () => {
    mocks.resolve.mockReturnValue({ status: "supported", target: { kind: "3d-asset-catalog", runtimeRef: "registered" } });
    let current = true;
    mocks.prepare.mockImplementation(async () => {
      current = false;
      return createDefaultStudioBg3dSceneDocument();
    });
    const ports = { ...actions(), isCurrent: () => current };
    expect((await openStudioMarketplaceCatalog(pack, ports)).status).toBe("unsupported");
    expect(ports.openBackground3d).not.toHaveBeenCalled();
  });
  it("opens a real starter scene for STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID (bare and prefixed)", async () => {
    for (const runtimeRef of [
      "toonstudio-bg3d-procedural-starter-v1",
      "studio-bg3d-preset:toonstudio-bg3d-procedural-starter-v1",
    ]) {
      vi.resetAllMocks();
      mocks.resolve.mockReturnValue({
        status: "supported",
        target: { kind: "bg3d-procedural-catalog", runtimeRef },
      });
      const prepared = createDefaultStudioBg3dSceneDocument();
      mocks.prepareProcedural.mockReturnValue(prepared);
      const ports = actions();
      const result = await openStudioMarketplaceCatalog(pack, ports);
      expect(result.status).toBe("opened");
      expect(mocks.prepareProcedural).toHaveBeenCalledExactlyOnceWith(
        "toonstudio-bg3d-procedural-starter-v1",
        expect.objectContaining({ isCurrent: expect.any(Function) }),
      );
      expect(ports.openBackground3d).toHaveBeenCalledOnce();
      expect(ports.setInitialScene).toHaveBeenCalledExactlyOnceWith(prepared);
    }
  });
  it("forwards optional entryId to resolveStudioCreatorBundledCatalogTarget", async () => {
    mocks.resolve.mockReturnValue({
      status: "supported",
      target: { kind: "scene-template-catalog", templateId: "action-chase" },
    });
    const ports = actions();
    const result = await openStudioMarketplaceCatalog(pack, ports, "ts-template-action-chase");
    expect(result.status).toBe("opened");
    expect(mocks.resolve).toHaveBeenCalledWith(pack, "ts-template-action-chase");
    expect(ports.openTemplate).toHaveBeenCalledWith("action-chase");
  });
  it("preserves the exact template identity", async () => {
    mocks.resolve.mockReturnValue({ status: "supported", target: { kind: "scene-template-catalog", templateId: "confession" } });
    const ports = actions();
    expect((await openStudioMarketplaceCatalog(pack, ports)).status).toBe("opened");
    expect(ports.openTemplate).toHaveBeenCalledWith("confession"); expect(ports.openBackground3d).not.toHaveBeenCalled();
  });
  it("does not open a locked document", async () => {
    mocks.resolve.mockReturnValue({ status: "supported", target: { kind: "scene-template-catalog", templateId: "confession" } });
    const ports = { ...actions(), canMutate: () => false };
    expect((await openStudioMarketplaceCatalog(pack, ports)).status).toBe("unsupported");
    expect(ports.openTemplate).not.toHaveBeenCalled();
  });
  it("preserves retry feedback on account sync failure", async () => {
    const failure = new Error("network failed"); const onFailure = vi.fn(); const onSuccess = vi.fn();
    await expect(confirmStudioMarketplacePackSync(async () => { throw failure; },
      { isCurrent: () => true, assertCurrent: vi.fn() }, onSuccess, onFailure)).rejects.toBe(failure);
    expect(onFailure).toHaveBeenCalledWith("network failed"); expect(onSuccess).not.toHaveBeenCalled();
  });
  it("never confirms a stale account sync", async () => {
    const stale = new Error("stale"); const onSuccess = vi.fn(); const onFailure = vi.fn();
    const guard = { isCurrent: () => false, assertCurrent: () => { throw stale; } };
    const synchronize = vi.fn(async () => ({ message: "ok" }));
    await expect(confirmStudioMarketplacePackSync(synchronize, guard, onSuccess, onFailure)).rejects.toBe(stale);
    expect(synchronize).not.toHaveBeenCalled(); expect(onSuccess).not.toHaveBeenCalled(); expect(onFailure).not.toHaveBeenCalled();
  });
  it("P2-8: 설치된 CC-BY-4.0 3D 팩 재열기 시 marketplaceSource/metadata의 커스텀 attributionText를 publisherName보다 우선 보존한다", async () => {
    const runtimeRef = "market-procedural/scene/apartment-reading";
    mocks.resolve.mockReturnValue({
      status: "supported",
      target: { kind: "bg3d-procedural-catalog", runtimeRef },
    });
    const prepared = createDefaultStudioBg3dSceneDocument();
    mocks.prepareProcedural.mockReturnValue(prepared);

    const customPack = {
      metadata: {
        name: "학교 복도 3D",
        version: "1.4.0",
        creator: { id: "pub-1", name: "배급자닉네임", verified: false },
        license: { id: "cc-by-4.0", label: "CC BY 4.0" },
      },
      marketplaceSource: {
        schema: "creator-marketplace-resource-v1",
        releaseId: "rel-3d-ccby",
        publisherId: "pub-1",
        packageId: "community/3d-preset/school-hall",
        attributionText: "3D 공방 하나 (https://example.org/hana)",
      },
    } as unknown as StudioCreatorPackDefinition;

    const ports = actions();
    const result = await openStudioMarketplaceCatalog(customPack, ports);
    expect(result.status).toBe("opened");
    expect(mocks.prepareProcedural).toHaveBeenCalledWith(
      runtimeRef,
      expect.objectContaining({
        provenance: expect.objectContaining({
          license: "cc-by-4.0",
          attributionText: "3D 공방 하나 (https://example.org/hana)",
          publisherName: "배급자닉네임",
        }),
      }),
    );

    // marketplaceSource.attributionText가 없으면 metadata.license.attributionText를, 그것도 없으면 publisherName을 폴백한다.
    vi.resetAllMocks();
    mocks.resolve.mockReturnValue({
      status: "supported",
      target: { kind: "bg3d-procedural-catalog", runtimeRef },
    });
    mocks.prepareProcedural.mockReturnValue(prepared);
    const licenseMetaPack = {
      ...customPack,
      metadata: {
        ...customPack.metadata,
        license: { ...customPack.metadata.license, attributionText: "라이선스 메타 출처" },
      },
      marketplaceSource: {
        schema: "creator-marketplace-resource-v1",
        releaseId: "rel-3d-ccby",
        publisherId: "pub-1",
        packageId: "community/3d-preset/school-hall",
      },
    } as unknown as StudioCreatorPackDefinition;
    await openStudioMarketplaceCatalog(licenseMetaPack, actions());
    expect(mocks.prepareProcedural).toHaveBeenCalledWith(
      runtimeRef,
      expect.objectContaining({
        provenance: expect.objectContaining({
          attributionText: "라이선스 메타 출처",
        }),
      }),
    );

    vi.resetAllMocks();
    mocks.resolve.mockReturnValue({
      status: "supported",
      target: { kind: "bg3d-procedural-catalog", runtimeRef },
    });
    mocks.prepareProcedural.mockReturnValue(prepared);
    const fallbackPack = {
      ...customPack,
      marketplaceSource: {
        schema: "creator-marketplace-resource-v1",
        releaseId: "rel-3d-ccby",
        publisherId: "pub-1",
        packageId: "community/3d-preset/school-hall",
      },
    } as unknown as StudioCreatorPackDefinition;
    await openStudioMarketplaceCatalog(fallbackPack, actions());
    expect(mocks.prepareProcedural).toHaveBeenCalledWith(
      runtimeRef,
      expect.objectContaining({
        provenance: expect.objectContaining({
          attributionText: "배급자닉네임",
        }),
      }),
    );
  });
});
