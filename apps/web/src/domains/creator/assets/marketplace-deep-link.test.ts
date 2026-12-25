import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { readStudioPageCompositionSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";
import { isStudioEditorMutationContinuationAllowed } from "../workspace/editor-scope";
import {
  beginStudioMarketplaceDeepLinkOperation,
  consumeStudioMarketplaceInstallLocation,
  consumeStudioMarketplaceInstallSearch,
  createStudioMarketplaceDeepLinkLifecycleState,
  executeStudioMarketplaceDeepLinkOperation,
  isStudioMarketplaceDeepLinkOperationCurrent,
  normalizeStudioMarketplaceInstallColor,
  readStudioMarketplaceInstallColor,
  readStudioMarketplaceInstallEntry,
  readStudioMarketplaceReturnHref,
  releaseStudioMarketplaceDeepLinkLifecycleSoon,
  retainStudioMarketplaceDeepLinkLifecycle,
} from "./marketplace-deep-link";
import {
  applyStudioMarketplaceDeepLinkOperation as applyStudioMarketplaceDeepLink,
} from "./marketplace-deep-link-operation";

import type { StudioMarketplaceInstallGuard } from "./marketplace-deep-link";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";


const studioPageSource = readStudioPageCompositionSource();
const studioChromeSource = readFileSync(
  new URL("../studio-cuttoon-editor/StudioCuttoonEditorChrome.tsx", import.meta.url),
  "utf8",
);
const deepLinkSource = readFileSync(
  new URL("./marketplace-deep-link.ts", import.meta.url),
  "utf8",
);
const deepLinkOperationSource = readFileSync(
  new URL("./marketplace-deep-link-operation.ts", import.meta.url),
  "utf8",
);
// 포커스 복원 로직은 파일 크기 래칫 해소로 전용 훅 모듈로 분리됐다.
// 계약 단언은 코드가 실제로 사는 모듈을 향한다.
const studioCloudSyncFocusSource = readFileSync(
  new URL(
    "../studio-cuttoon-editor/studio-marketplace-cloud-sync-focus.ts",
    import.meta.url,
  ),
  "utf8",
);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function record(
  kind: CreatorMarketplaceResourceRecord["kind"] = "brush",
): CreatorMarketplaceResourceRecord {
  return {
    id: "resource-1",
    kind,
    name: kind === "asset" ? "골목 소품" : "수채 브러시",
  } as CreatorMarketplaceResourceRecord;
}

function dependencies(options: {
  kind?: CreatorMarketplaceResourceRecord["kind"];
  load?: CreatorMarketplaceResourceRecord | null;
  projection?: "installable" | "unsupported";
  projectionReason?: string;
  installStatus?: "installed" | "already-installed" | "bundled" | "conflict" | "storage-error";
  bundledCatalogStatus?: "opened" | "unsupported";
  accountSync?: "synchronized" | "skipped" | "failure";
  assets?: readonly string[];
  inserted?: boolean;
} = {}) {
  const loaded = options.load === undefined
    ? record(options.kind)
    : options.load;
  const accountSync = options.accountSync;
  return {
    loadResource: vi.fn(async () => loaded),
    projectPack: vi.fn(() => options.projection === "unsupported"
      ? {
          status: "unsupported" as const,
          pack: null,
          reason: options.projectionReason ?? "호환되지 않는 엔진입니다.",
        }
      : { status: "installable" as const, pack: "pack-1", reason: null }),
    installPack: vi.fn(async (
      _pack: string,
      _guard: StudioMarketplaceInstallGuard,
    ) => ({
      status: options.installStatus ?? "installed",
      message: options.installStatus === "conflict"
        ? "같은 버전에 다른 내용이 있습니다."
        : "1개 항목을 로컬 SQL 카탈로그에 설치했습니다.",
    })),
    ...(accountSync ? {
      synchronizeInstalledPack: vi.fn(async () => {
        if (accountSync === "failure") {
          throw new Error("계정 라이브러리 API 연결이 끊겼습니다.");
        }
        const result: Readonly<{
          status: "synchronized" | "skipped";
          message: string;
        }> = {
          status: accountSync,
          message: accountSync === "synchronized"
            ? "이 계정에 실제 Studio 설치를 확인했습니다."
            : "로그인하지 않아 계정 라이브러리에는 기록하지 않았습니다.",
        };
        return result;
      }),
    } : {}),
    openBundledPackCatalog: vi.fn(async () => options.bundledCatalogStatus === "unsupported"
      ? {
          status: "unsupported" as const,
          message: "지원하는 단일 내장 참조가 아닙니다.",
        }
      : {
          status: "opened" as const,
          message: "장면 템플릿 카탈로그를 열었어요. 카드를 눌러 적용하세요.",
        }),
    projectAssets: vi.fn(() => ({
      assets: options.assets ?? [],
      reason: "검증된 절차형 에셋이 없습니다.",
    })),
    insertAsset: vi.fn(() => options.inserted ?? true),
  };
}

describe("Studio marketplace deep link", () => {
  it("keeps strict cloud schemas behind the lazy synchronizer boundary", async () => {
    expect(deepLinkSource).not.toContain(
      'from "@/shared/lib/creator-marketplace-cloud-library-contract"',
    );
    const deps = dependencies({ kind: "template", accountSync: "synchronized" });
    const synchronizeInstalledPack = deps.synchronizeInstalledPack;
    if (!synchronizeInstalledPack) {
      throw new Error("expected account sync test dependency");
    }

    const result = await applyStudioMarketplaceDeepLink("template-1", deps);

    expect(result.status).toBe("success");
    expect(result.accountSync).toBeUndefined();
    expect(synchronizeInstalledPack).not.toHaveBeenCalled();
  });

  it("captures the editor scope before loading and rejects a stale asset before render-local insertion", () => {
    const start = studioPageSource.indexOf(
      "const openAssetMarketDeepLink = useEffectEvent(async () => {",
    );
    const end = studioPageSource.indexOf("// 마운트 직후가 아니라", start);
    const handler = studioPageSource.slice(start, end);
    const captureIndex = handler.indexOf("const mutationTicket = acrossStudioStrokes(captureStudioMutationTicket());");
    const executeIndex = handler.indexOf("await executeStudioMarketplaceDeepLinkOperation(");
    const guardIndex = handler.indexOf("const isInsertCurrent = () => isCurrentOperation() && isStudioPasteScopeCurrent({", executeIndex);
    const insertIndex = handler.indexOf("insertStudioAssetWithBundleCredit(asset, addRenderedImage)", guardIndex);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(captureIndex).toBeGreaterThan(handler.indexOf("if (!installResourceId) return;"));
    expect(captureIndex).toBeLessThan(executeIndex);
    expect(handler).toContain("const targetPageId = activePage.id;");
    expect(handler).toContain("const targetMasterEditMode = masterEditMode;");
    expect(guardIndex).toBeGreaterThan(executeIndex);
    expect(handler).toContain("mutationAllowed: canApplyStudioMutation(mutationTicket)");
    expect(handler).toContain("reviewLocked: activeSurfaceReviewLockedRef.current");
    expect(handler).toContain("currentPageId: currentPageIdRef.current");
    expect(handler).toContain("currentMasterEditMode: masterEditModeRef.current");
    expect(insertIndex).toBeGreaterThan(guardIndex);
    const downloadIndex = handler.indexOf("await createStudioMarketplaceImageRecord(projectedAsset", guardIndex);
    expect(downloadIndex).toBeGreaterThan(guardIndex);
    expect(handler.slice(guardIndex, downloadIndex)).toContain("if (!isInsertCurrent()) return false;");
    expect(handler.slice(downloadIndex, insertIndex)).toContain("if (!isInsertCurrent()) return false;");
  });

  it("wires authenticated post-install account sync and an explicit local-safe retry surface", () => {
    const handlerStart = studioPageSource.indexOf(
      "const openAssetMarketDeepLink = useEffectEvent(async () => {",
    );
    const handlerEnd = studioPageSource.indexOf("// 마운트 직후가 아니라", handlerStart);
    const handler = studioPageSource.slice(handlerStart, handlerEnd);

    expect(handler).toContain("synchronizeStudioCommunityMarketplaceInstalledPack");
    expect(handler).toContain("if (!studioHasAuthenticatedSession)");
    expect(handler.indexOf("installPack:")).toBeLessThan(
      handler.indexOf("synchronizeInstalledPack:"),
    );
    expect(handler).toContain("setStudioMarketplaceCloudSyncRetry({ record, pack, issue })");
    expect(handler).toContain("reportProgress: (progress) =>");
    expect(handler).toContain("setStatusNotice(progress.message)");
    expect(studioPageSource).toContain("const retryStudioMarketplaceCloudSync = async () =>");
    expect(studioPageSource).toContain("retryStudioMarketplaceCloudSyncOperation(");
    expect(deepLinkOperationSource).toContain("inspectStudioCreatorPackInstallStateProduct(");
    expect(deepLinkOperationSource).toContain('if (localState !== "installed")');
    expect(deepLinkOperationSource).toContain("signal.throwIfAborted()");
    expect(studioChromeSource).toContain("계정 설치 확인 다시 시도");
    expect(studioChromeSource).toContain("studioMarketplaceCloudSyncRetryPending");
    expect(studioChromeSource).toContain('role="alert"');
    expect(studioChromeSource).toContain("min-h-11");
    expect(studioChromeSource).toContain("marketplaceCloudSyncFocusRestoreRef");
    expect(studioChromeSource).toContain("marketplaceCloudSyncRetryButtonRef");
    expect(studioChromeSource).toContain("marketplaceCloudSyncStatusRef");
    const retryButtonStart = studioChromeSource.indexOf(
      "ref={marketplaceCloudSyncRetryButtonRef}",
    );
    const retryButtonEnd = studioChromeSource.indexOf(
      "계정 설치 확인 다시 시도",
      retryButtonStart,
    );
    expect(retryButtonStart).toBeGreaterThan(-1);
    expect(retryButtonEnd).toBeGreaterThan(retryButtonStart);
    const statusDismissStart = studioChromeSource.lastIndexOf(
      "<button",
      studioChromeSource.indexOf("data-studio-status-notice-dismiss"),
    );
    const statusDismissEnd = studioChromeSource.indexOf(
      "</button>",
      statusDismissStart,
    );
    expect(
      studioChromeSource.slice(statusDismissStart, statusDismissEnd),
    ).not.toContain("marketplaceCloudSyncRetryButtonRef");
    expect(studioChromeSource).toContain("useStudioMarketplaceCloudSyncFocus");
    expect(studioCloudSyncFocusSource).toContain("active === request.origin");
    expect(studioCloudSyncFocusSource).toContain("input.retry\n      ? retryButtonRef.current\n      : statusRef.current");
    expect(studioChromeSource).toContain("tabIndex={-1}");
  });

  it("does not reach render-local insertion when the document changes during resource loading", async () => {
    const pendingRecord = deferred<CreatorMarketplaceResourceRecord | null>();
    const deps = dependencies({ kind: "asset", assets: ["asset-record"] });
    const mutationTicket = {
      authScopeKey: "account-a",
      workId: "work-a",
      accessGeneration: 3,
      documentGeneration: 7,
    };
    let documentGeneration = mutationTicket.documentGeneration;
    const renderLocalInsert = vi.fn(() => true);
    deps.loadResource.mockImplementationOnce(() => pendingRecord.promise);
    deps.insertAsset.mockImplementationOnce(() => {
      if (!isStudioEditorMutationContinuationAllowed(mutationTicket, {
        ...mutationTicket,
        documentGeneration,
        mounted: true,
        aborted: false,
        locked: false,
      })) return false;
      return renderLocalInsert();
    });

    const execution = applyStudioMarketplaceDeepLink("asset-1", deps);
    await vi.waitFor(() => {
      expect(deps.loadResource).toHaveBeenCalledOnce();
    });
    documentGeneration += 1;
    pendingRecord.resolve(record("asset"));

    await expect(execution).resolves.toMatchObject({ status: "error" });
    expect(deps.insertAsset).toHaveBeenCalledOnce();
    expect(renderLocalInsert).not.toHaveBeenCalled();
  });

  it("reports a durable pack installation and keeps the result inspectable", async () => {
    const deps = dependencies();
    const result = await applyStudioMarketplaceDeepLink("resource-1", deps);

    expect(result.status).toBe("success");
    expect(result.message).toContain("로컬 SQL 카탈로그");
    expect(result.message).toContain("커뮤니티 목록");
    expect(deps.installPack).toHaveBeenCalledWith(
      "pack-1",
      expect.objectContaining({
        isCurrent: expect.any(Function),
        assertCurrent: expect.any(Function),
      }),
    );
    expect(deps.openBundledPackCatalog).not.toHaveBeenCalled();
  });

  it("reports download, validation, durable install, and account sync in execution order", async () => {
    const deps = dependencies({ accountSync: "synchronized" });
    const phases: string[] = [];

    const result = await applyStudioMarketplaceDeepLink("resource-1", deps, {
      reportProgress: (progress) => phases.push(progress.phase),
    });

    expect(result.status).toBe("success");
    expect(phases).toEqual([
      "downloading",
      "validating",
      "installing",
      "synchronizing",
    ]);
  });

  it("synchronizes the account library only after a durable local install", async () => {
    const deps = dependencies({ accountSync: "synchronized" });
    const synchronizeInstalledPack = deps.synchronizeInstalledPack;
    if (!synchronizeInstalledPack) {
      throw new Error("expected account synchronization dependency");
    }
    const result = await applyStudioMarketplaceDeepLink("resource-1", deps);

    expect(result).toMatchObject({
      status: "success",
      receipt: {
        kind: "package-installed",
        resourceId: "resource-1",
        resourceKind: "brush",
        authority: "studio-local-library",
        installStatus: "installed",
      },
      accountSync: { status: "synchronized" },
    });
    expect(result.message).toContain("실제 Studio 설치를 확인");
    expect(synchronizeInstalledPack).toHaveBeenCalledWith(
      expect.objectContaining({ id: "resource-1", kind: "brush" }),
      "pack-1",
      expect.objectContaining({ assertCurrent: expect.any(Function) }),
    );
    expect(deps.installPack.mock.invocationCallOrder[0])
      .toBeLessThan(synchronizeInstalledPack.mock.invocationCallOrder[0]!);
  });

  it("keeps the committed local install and exposes retry-required when cloud sync fails", async () => {
    const deps = dependencies({ accountSync: "failure" });
    const result = await applyStudioMarketplaceDeepLink("resource-1", deps);

    expect(result).toMatchObject({
      status: "success",
      accountSync: {
        status: "retry-required",
        message: "계정 라이브러리 API 연결이 끊겼습니다.",
      },
    });
    expect(result.message).toContain("로컬 설치는 유지");
    expect(result.message).toContain("재시도");
    expect(deps.installPack).toHaveBeenCalledOnce();
  });

  it("does not publish a late cloud result after the deep-link operation becomes stale", async () => {
    const pendingSync = deferred<{
      status: "synchronized";
      message: string;
    }>();
    const deps = dependencies({ accountSync: "synchronized" });
    const synchronizeInstalledPack = deps.synchronizeInstalledPack;
    if (!synchronizeInstalledPack) {
      throw new Error("expected account synchronization dependency");
    }
    synchronizeInstalledPack.mockImplementationOnce(() => pendingSync.promise);
    let current = true;

    const execution = applyStudioMarketplaceDeepLink("resource-1", deps, {
      isCurrent: () => current,
    });
    await vi.waitFor(() => {
      expect(synchronizeInstalledPack).toHaveBeenCalledOnce();
    });
    current = false;
    pendingSync.resolve({
      status: "synchronized",
      message: "이 계정에 실제 Studio 설치를 확인했습니다.",
    });

    await expect(execution).resolves.toMatchObject({ status: "stale" });
  });

  it.each(["unmount", "new-operation"] as const)(
    "does not leave a durable pack write when %s makes repository initialization stale",
    async (staleCause) => {
      const pendingRepository = deferred<void>();
      const deps = dependencies();
      const durablePackIds = new Set<string>();
      const repositoryMutation = vi.fn((packId: string) => {
        durablePackIds.add(packId);
      });
      deps.installPack.mockImplementationOnce(async (pack, guard) => {
        await pendingRepository.promise;
        guard.assertCurrent();
        repositoryMutation(pack);
        return {
          status: "installed",
          message: "1개 항목을 로컬 SQL 카탈로그에 설치했습니다.",
        };
      });
      const lifecycle = createStudioMarketplaceDeepLinkLifecycleState();
      const lifecycleGeneration = retainStudioMarketplaceDeepLinkLifecycle(lifecycle);
      const operationGeneration = beginStudioMarketplaceDeepLinkOperation(lifecycle);

      const execution = executeStudioMarketplaceDeepLinkOperation("resource-1", {
        consumeInstallQuery: vi.fn(),
        isCurrent: () => isStudioMarketplaceDeepLinkOperationCurrent(
          lifecycle,
          operationGeneration,
        ),
        loadDependencies: async () => deps,
      });
      await vi.waitFor(() => {
        expect(deps.installPack).toHaveBeenCalledOnce();
      });

      if (staleCause === "unmount") {
        releaseStudioMarketplaceDeepLinkLifecycleSoon(lifecycle, lifecycleGeneration);
        await Promise.resolve();
      } else {
        beginStudioMarketplaceDeepLinkOperation(lifecycle);
      }
      pendingRepository.resolve();

      await expect(execution).resolves.toMatchObject({ status: "stale" });
      expect(repositoryMutation).not.toHaveBeenCalled();
      expect(durablePackIds).toEqual(new Set());
    },
  );

  it("opens a validated bundled pack catalog through the injected callback", async () => {
    const deps = dependencies({ kind: "template", installStatus: "bundled" });

    const result = await applyStudioMarketplaceDeepLink("resource-1", deps);

    expect(result).toMatchObject({
      status: "success",
      receipt: {
        kind: "catalog-opened",
        resourceId: "resource-1",
        resourceKind: "template",
        authority: "studio-catalog",
      },
    });
    expect(result.message).toContain("장면 템플릿 카탈로그");
    expect(deps.openBundledPackCatalog).toHaveBeenCalledWith(
      "pack-1",
      expect.objectContaining({ kind: "template" }),
    );
  });

  it("fails closed when a bundled pack has no supported catalog target", async () => {
    const deps = dependencies({
      kind: "template",
      installStatus: "bundled",
      bundledCatalogStatus: "unsupported",
    });

    const result = await applyStudioMarketplaceDeepLink("resource-1", deps);

    expect(result).toMatchObject({ status: "error" });
    expect(result.message).toContain("단일 내장 참조");
    expect(deps.openBundledPackCatalog).toHaveBeenCalledOnce();
  });

  it("surfaces an operational bundled catalog callback failure", async () => {
    const deps = dependencies({ kind: "3d-preset", installStatus: "bundled" });
    deps.openBundledPackCatalog.mockRejectedValueOnce(
      new Error("3D 카탈로그 전환에 실패했습니다."),
    );

    const result = await applyStudioMarketplaceDeepLink("resource-1", deps);

    expect(result).toMatchObject({ status: "error" });
    expect(result.message).toContain("3D 카탈로그 전환에 실패");
  });

  it("discards a bundled callback result that becomes stale while opening", async () => {
    const pendingOpen = deferred<{
      status: "opened";
      message: string;
    }>();
    const deps = dependencies({ kind: "template", installStatus: "bundled" });
    deps.openBundledPackCatalog.mockImplementationOnce(() => pendingOpen.promise);
    let current = true;

    const execution = applyStudioMarketplaceDeepLink("resource-1", deps, {
      isCurrent: () => current,
    });
    await vi.waitFor(() => {
      expect(deps.openBundledPackCatalog).toHaveBeenCalledOnce();
    });
    current = false;
    pendingOpen.resolve({
      status: "opened",
      message: "장면 템플릿 카탈로그를 열었어요.",
    });

    await expect(execution).resolves.toMatchObject({ status: "stale" });
  });

  it("surfaces unsupported and conflicting packs as errors", async () => {
    const unsupported = await applyStudioMarketplaceDeepLink(
      "resource-1",
      dependencies({ projection: "unsupported" }),
    );
    const conflict = await applyStudioMarketplaceDeepLink(
      "resource-1",
      dependencies({ installStatus: "conflict" }),
    );

    expect(unsupported).toMatchObject({ status: "error" });
    expect(unsupported.message).toContain("호환되지 않는 엔진");
    expect(conflict).toMatchObject({ status: "error" });
    expect(conflict.message).toContain("같은 버전에 다른 내용");
  });

  it("preserves the compatibility evaluator recovery reason without invoking the installer", async () => {
    const deps = dependencies({
      projection: "unsupported",
      projectionReason:
        "이 리소스는 Studio 2.0.0 이상이 필요합니다. 현재 버전은 1.4.3입니다. Studio를 업데이트한 뒤 다시 시도해 주세요.",
    });

    const result = await applyStudioMarketplaceDeepLink("future-resource", deps);

    expect(result).toMatchObject({ status: "error" });
    expect(result.message).toContain("Studio 2.0.0 이상");
    expect(result.message).toContain("현재 버전은 1.4.3");
    expect(result.message).toContain("업데이트한 뒤 다시 시도");
    expect(deps.installPack).not.toHaveBeenCalled();
  });

  it("inserts a verified asset and rejects empty or locked projections", async () => {
    const inserted = await applyStudioMarketplaceDeepLink(
      "asset-1",
      dependencies({ kind: "asset", assets: ["asset-record"] }),
    );
    const unsupported = await applyStudioMarketplaceDeepLink(
      "asset-1",
      dependencies({ kind: "asset" }),
    );
    const locked = await applyStudioMarketplaceDeepLink(
      "asset-1",
      dependencies({ kind: "asset", assets: ["asset-record"], inserted: false }),
    );

    expect(inserted).toMatchObject({
      status: "success",
      receipt: {
        kind: "asset-inserted",
        resourceId: "asset-1",
        resourceKind: "asset",
        authority: "studio-canvas",
      },
    });
    expect(unsupported.receipt).toBeUndefined();
    expect(locked.receipt).toBeUndefined();
    expect(unsupported.message).toContain("검증된 절차형 에셋");
    expect(locked.message).toContain("캔버스 잠금");
  });

  it("reports missing and network-failed resources", async () => {
    const missing = await applyStudioMarketplaceDeepLink(
      "resource-1",
      dependencies({ load: null }),
    );
    const deps = dependencies();
    deps.loadResource.mockRejectedValueOnce(new Error("API 연결이 끊겼습니다."));
    const failed = await applyStudioMarketplaceDeepLink("resource-1", deps);

    expect(missing.message).toContain("찾지 못했어요");
    expect(failed.message).toContain("API 연결이 끊겼습니다");
  });

  it("turns the network client's not-found sentinel into recovery copy", async () => {
    const deps = dependencies();
    const notFound = new Error("not-found");
    notFound.name = "NotFoundError";
    deps.loadResource.mockRejectedValueOnce(notFound);

    const result = await applyStudioMarketplaceDeepLink("missing-1", deps);

    expect(result.status).toBe("error");
    expect(result.message).toContain("삭제됐거나 공개가 끝났을");
    expect(result.message).not.toContain("not-found");
  });

  it("accepts only a canonical public marketplace return path", () => {
    expect(readStudioMarketplaceReturnHref(
      "?marketReturn=%2Fmarket%2Fresource%2Fresource-1",
    )).toBe("/market/resource/resource-1");
    expect(readStudioMarketplaceReturnHref(
      "?marketReturn=%2Fmarket%2Fresource%2Frelease%2520one",
    )).toBe("/market/resource/release%20one");

    for (const search of [
      "?marketReturn=https%3A%2F%2Fevil.test%2Fmarket%2Fresource%2Fx",
      "?marketReturn=%2Fmarket%2Fresource%2Fx%3Ftoken%3Dsecret",
      "?marketReturn=%2Fmarket%2Fresource%2F..",
      "?marketReturn=%2Ffortune",
    ]) {
      expect(readStudioMarketplaceReturnHref(search)).toBeNull();
    }
  });

  it("consumes only the one-shot install query", () => {
    expect(
      consumeStudioMarketplaceInstallSearch(
        "?installMarketResource=resource-1&installMarketEntry=entry-2&installMarketColor=%2358c8d8&assetMarket=community&room=live-1",
      ),
    ).toBe("?assetMarket=community&room=live-1");
    expect(consumeStudioMarketplaceInstallSearch("?installMarketResource=resource-1")).toBe("");
    expect(
      consumeStudioMarketplaceInstallSearch("?installMarketResource=r1&installMarketEntry=e1&installMarketColor=%23abc"),
    ).toBe("");

    expect(readStudioMarketplaceInstallEntry("?installMarketEntry=ts-brush-2")).toBe("ts-brush-2");
    expect(readStudioMarketplaceInstallEntry("?installMarketEntry=%20%20")).toBeUndefined();
    expect(readStudioMarketplaceInstallColor("?installMarketColor=%2358C8D8")).toBe("#58c8d8");
    expect(readStudioMarketplaceInstallColor("?installMarketColor=%23f0a")).toBe("#ff00aa");
    expect(readStudioMarketplaceInstallColor("?installMarketColor=not-hex")).toBeUndefined();
    expect(normalizeStudioMarketplaceInstallColor("#AbC")).toBe("#aabbcc");

    const routeState = { returnTo: "/market/resource/resource-1" };
    expect(consumeStudioMarketplaceInstallLocation({
      pathname: "/studio/draft/editor",
      search: "?installMarketResource=resource-1&assetMarket=community&room=live-1",
      hash: "#canvas",
      state: routeState,
    })).toEqual({
      pathname: "/studio/draft/editor",
      search: "?assetMarket=community&room=live-1",
      hash: "#canvas",
      state: routeState,
    });
  });

  it("reports preparation before lazy dependencies and then the real asset pipeline", async () => {
    const deps = dependencies({ kind: "asset", assets: ["asset-record"] });
    const phases: string[] = [];
    const lifecycle = createStudioMarketplaceDeepLinkLifecycleState();
    retainStudioMarketplaceDeepLinkLifecycle(lifecycle);
    const operationGeneration = beginStudioMarketplaceDeepLinkOperation(lifecycle);

    await expect(executeStudioMarketplaceDeepLinkOperation("asset-1", {
      consumeInstallQuery: vi.fn(),
      isCurrent: () => isStudioMarketplaceDeepLinkOperationCurrent(
        lifecycle,
        operationGeneration,
      ),
      reportProgress: (progress) => phases.push(progress.phase),
      loadDependencies: async () => deps,
    })).resolves.toMatchObject({ status: "success" });

    expect(phases).toEqual([
      "preparing",
      "downloading",
      "validating",
      "applying",
    ]);
  });

  it("consumes the URL before a deferred resource load and inserts an asset exactly once", async () => {
    const pendingRecord = deferred<CreatorMarketplaceResourceRecord | null>();
    const deps = dependencies({ kind: "asset", assets: ["asset-record"] });
    deps.loadResource.mockImplementationOnce(() => pendingRecord.promise);
    const lifecycle = createStudioMarketplaceDeepLinkLifecycleState();
    retainStudioMarketplaceDeepLinkLifecycle(lifecycle);
    const operationGeneration = beginStudioMarketplaceDeepLinkOperation(lifecycle);
    const routeState = { returnTo: "/market/resource/asset-1" };
    let currentLocation = {
      pathname: "/studio/draft/editor",
      search: "?installMarketResource=asset-1&assetMarket=community&room=live-1",
      hash: "#canvas",
      state: routeState,
    };
    const consumeInstallQuery = vi.fn(() => {
      currentLocation = consumeStudioMarketplaceInstallLocation(currentLocation);
    });

    const execution = executeStudioMarketplaceDeepLinkOperation("asset-1", {
      consumeInstallQuery,
      isCurrent: () => isStudioMarketplaceDeepLinkOperationCurrent(
        lifecycle,
        operationGeneration,
      ),
      loadDependencies: async () => deps,
    });

    expect(consumeInstallQuery).toHaveBeenCalledOnce();
    expect(currentLocation).toEqual({
      pathname: "/studio/draft/editor",
      search: "?assetMarket=community&room=live-1",
      hash: "#canvas",
      state: routeState,
    });
    expect(deps.insertAsset).not.toHaveBeenCalled();

    pendingRecord.resolve(record("asset"));
    await expect(execution).resolves.toMatchObject({ status: "success" });
    expect(deps.insertAsset).toHaveBeenCalledOnce();
  });

  it("does not insert or navigate back after unmount, then lets one fresh remount insert", async () => {
    const pendingRecord = deferred<CreatorMarketplaceResourceRecord | null>();
    const deps = dependencies({ kind: "asset", assets: ["asset-record"] });
    deps.loadResource.mockImplementationOnce(() => pendingRecord.promise);
    const lifecycle = createStudioMarketplaceDeepLinkLifecycleState();
    const lifecycleGeneration = retainStudioMarketplaceDeepLinkLifecycle(lifecycle);
    const operationGeneration = beginStudioMarketplaceDeepLinkOperation(lifecycle);
    let currentHref: string | undefined;
    const navigate = vi.fn(() => {
      currentHref = "/studio/draft/editor?assetMarket=community";
    });
    const execution = executeStudioMarketplaceDeepLinkOperation("asset-1", {
      consumeInstallQuery: navigate,
      isCurrent: () => isStudioMarketplaceDeepLinkOperationCurrent(
        lifecycle,
        operationGeneration,
      ),
      loadDependencies: async () => deps,
    });
    expect(currentHref).toBe("/studio/draft/editor?assetMarket=community");
    await vi.waitFor(() => {
      expect(deps.loadResource).toHaveBeenCalledOnce();
    });

    releaseStudioMarketplaceDeepLinkLifecycleSoon(lifecycle, lifecycleGeneration);
    currentHref = "/market/resource/asset-1";
    await Promise.resolve();
    pendingRecord.resolve(record("asset"));

    await expect(execution).resolves.toMatchObject({ status: "stale" });
    expect(deps.insertAsset).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledOnce();
    expect(currentHref).toBe("/market/resource/asset-1");

    const remountedLifecycle = createStudioMarketplaceDeepLinkLifecycleState();
    retainStudioMarketplaceDeepLinkLifecycle(remountedLifecycle);
    const remountedOperation = beginStudioMarketplaceDeepLinkOperation(remountedLifecycle);
    await expect(executeStudioMarketplaceDeepLinkOperation("asset-1", {
      consumeInstallQuery: vi.fn(),
      isCurrent: () => isStudioMarketplaceDeepLinkOperationCurrent(
        remountedLifecycle,
        remountedOperation,
      ),
      loadDependencies: async () => deps,
    })).resolves.toMatchObject({ status: "success" });
    expect(deps.insertAsset).toHaveBeenCalledOnce();
  });

  it("keeps an in-flight operation current across StrictMode cleanup/setup replay", async () => {
    const lifecycle = createStudioMarketplaceDeepLinkLifecycleState();
    const firstLifecycleGeneration = retainStudioMarketplaceDeepLinkLifecycle(lifecycle);
    const operationGeneration = beginStudioMarketplaceDeepLinkOperation(lifecycle);

    releaseStudioMarketplaceDeepLinkLifecycleSoon(lifecycle, firstLifecycleGeneration);
    const replayedLifecycleGeneration = retainStudioMarketplaceDeepLinkLifecycle(lifecycle);
    await Promise.resolve();

    expect(isStudioMarketplaceDeepLinkOperationCurrent(
      lifecycle,
      operationGeneration,
    )).toBe(true);

    releaseStudioMarketplaceDeepLinkLifecycleSoon(lifecycle, replayedLifecycleGeneration);
    await Promise.resolve();
    expect(isStudioMarketplaceDeepLinkOperationCurrent(
      lifecycle,
      operationGeneration,
    )).toBe(false);
  });
});

describe("asynchronous marketplace image insertion", () => {
  it("waits for actual insertion instead of treating a Promise as success", async () => {
    const pending = deferred<boolean>();
    const deps = { ...dependencies({ kind: "asset", assets: ["background"] }), insertAsset: vi.fn(() => pending.promise) };
    const operation = applyStudioMarketplaceDeepLink("asset-1", deps);
    await vi.waitFor(() => expect(deps.insertAsset).toHaveBeenCalledOnce());
    pending.resolve(false);
    expect((await operation).status).toBe("error");
  });
  it("discards the result of an image operation superseded during download", async () => {
    const pending = deferred<boolean>();
    let current = true;
    const deps = { ...dependencies({ kind: "asset", assets: ["background"] }), insertAsset: vi.fn(() => pending.promise) };
    const operation = applyStudioMarketplaceDeepLink("asset-1", deps, { isCurrent: () => current });
    await vi.waitFor(() => expect(deps.insertAsset).toHaveBeenCalledOnce());
    current = false;
    pending.resolve(true);
    expect((await operation).status).toBe("stale");
  });
  it("waits for auth session hydration and matching autosaveKey before running the deep-link", () => {
    const bootStart = studioPageSource.indexOf("const handledDeepLinkKeyRef = useRef<string | null>(null);");
    const bootEnd = studioPageSource.indexOf("void openAssetMarketDeepLink();", bootStart);
    const bootGate = studioPageSource.slice(bootStart, bootEnd);
    expect(bootStart).toBeGreaterThan(-1);
    expect(bootEnd).toBeGreaterThan(bootStart);
    expect(bootGate).toContain("!studioAuthReady");
    expect(bootGate).toContain("autosaveCheckedDocumentKey !== autosaveKey");
    expect(bootGate).toContain("hasAutosave && !autosaveRestoreBlockedReason");
    expect(bootGate).toContain("${studioAuthUserId ?? \"guest\"}");
  });

  it("selects the requested entryId for multi-entry 2D assets and bundled packs and returns record", async () => {
    const multiAssetRecord = {
      id: "asset-pack-1",
      kind: "asset",
      name: "골목 소품 팩",
      isOwner: false,
      entries: [
        { id: "entry-1", kind: "asset", name: "벤치", delivery: { mode: "builtin-ref", runtimeRef: "studio-asset:bench-id" } },
        { id: "entry-2", kind: "asset", name: "가로등", delivery: { mode: "builtin-ref", runtimeRef: "studio-asset:lamp-id" } },
      ],
    } as unknown as CreatorMarketplaceResourceRecord;
    const deps = dependencies({
      kind: "asset",
      load: multiAssetRecord,
      assets: [
        { id: "bench-id", name: "벤치" } as unknown as string,
        { id: "lamp-id", name: "가로등" } as unknown as string,
      ],
    });
    const assetResult = await applyStudioMarketplaceDeepLink("asset-pack-1", deps, {
      entryId: "entry-2",
    });
    expect(assetResult.status).toBe("success");
    expect(assetResult.record).toBe(multiAssetRecord);
    expect(deps.insertAsset).toHaveBeenCalledWith(
      { id: "lamp-id", name: "가로등" },
      multiAssetRecord,
    );

    const bundledDeps = dependencies({ kind: "template", installStatus: "bundled" });
    const bundledResult = await applyStudioMarketplaceDeepLink("tpl-pack-1", bundledDeps, {
      entryId: "ts-template-daily-talk",
    });
    expect(bundledResult.status).toBe("success");
    expect(bundledResult.record).toBeDefined();
    expect(bundledDeps.openBundledPackCatalog).toHaveBeenCalledWith(
      "pack-1",
      expect.objectContaining({ kind: "template" }),
      "ts-template-daily-talk",
    );
  });

  it("blocks paid unowned resources before install or insertion when entitlement fails or is absent", async () => {
    const paidRecord = {
      id: "paid-brush-1",
      kind: "brush",
      name: "프리미엄 잉크 브러시",
      isOwner: false,
      catalog: { priceKrw: 4900 },
    } as unknown as CreatorMarketplaceResourceRecord;
    const depsNoVerifier = dependencies({ kind: "brush", load: paidRecord });
    const blockedDefault = await applyStudioMarketplaceDeepLink("paid-brush-1", depsNoVerifier);
    expect(blockedDefault.status).toBe("error");
    expect(blockedDefault.message).toContain("/market/resource/paid-brush-1");
    expect(depsNoVerifier.installPack).not.toHaveBeenCalled();

    const deniedDeps = {
      ...dependencies({ kind: "brush", load: paidRecord }),
      verifyEntitlement: vi.fn(async () => ({
        allowed: false as const,
        message: "유료 리소스예요. 마켓 상세에서 구매해 주세요.",
      })),
    };
    const blockedByVerifier = await applyStudioMarketplaceDeepLink("paid-brush-1", deniedDeps);
    expect(blockedByVerifier.status).toBe("error");
    expect(blockedByVerifier.message).toContain("유료 리소스");
    expect(deniedDeps.installPack).not.toHaveBeenCalled();

    const ownerPaidRecord = { ...paidRecord, isOwner: true } as CreatorMarketplaceResourceRecord;
    const ownerDeps = dependencies({ kind: "brush", load: ownerPaidRecord });
    const ownerResult = await applyStudioMarketplaceDeepLink("paid-brush-1", ownerDeps);
    expect(ownerResult.status).toBe("success");
    expect(ownerDeps.installPack).toHaveBeenCalledOnce();
  });
});
