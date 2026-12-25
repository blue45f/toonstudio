import { beforeEach, describe, expect, it, vi } from "vitest";

import { creatorMarketplaceStudioPackId } from "@/shared/lib/creator-marketplace-package-identity";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { STUDIO_CREATOR_PACK_CATALOG } from "../workspace/creator-pack-catalog";
import { validateStudioCreatorPack } from "../studio-creator-pack-runtime";
import {
  isPaidMarketplaceResourceRecord,
  loadStudioMarketplaceDeepLinkResource,
  selectBundledPackEntryForCatalog,
  settleStudioMarketplaceDeepLinkOutcome,
  verifyStudioMarketplaceDeepLinkEntitlement,
} from "./marketplace-deep-link-entitlement";

const mockApplyPackNow = vi.fn();
const mockProjectPack = vi.fn();

vi.mock("./marketplace-deep-link-auto-apply", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./marketplace-deep-link-auto-apply")>();
  return {
    ...actual,
    applyInstalledStudioCreatorPackNow: (...args: Parameters<typeof actual.applyInstalledStudioCreatorPackNow>) =>
      mockApplyPackNow(...args),
  };
});

vi.mock("../workspace/community-marketplace", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../workspace/community-marketplace")>();
  return {
    ...actual,
    projectCreatorMarketplaceRecordToStudioPack: (...args: Parameters<typeof actual.projectCreatorMarketplaceRecordToStudioPack>) =>
      mockProjectPack(...args),
  };
});

vi.mock("./marketplace-runtime-compatibility", () => ({
  getProductStudioMarketplaceRuntimeCompatibility: async () => ({
    currentStudioVersion: "1.4.3",
    supportedEngines: ["canvas2d"],
    unverifiedEngines: [],
  }),
}));

function makeRecord(overrides: Partial<CreatorMarketplaceResourceRecord> & {
  priceKrw?: number;
  operationMode?: "free" | "paid";
} = {}): CreatorMarketplaceResourceRecord {
  return {
    id: "11111111-2222-4333-8444-555555555555",
    packageId: "creator/ink-pack",
    name: "잉크 프로 브러시",
    kind: "brush",
    isOwner: false,
    publisher: { id: "publisher-1", name: "작가A" },
    catalog: { priceKrw: 0 },
    ...overrides,
  } as CreatorMarketplaceResourceRecord;
}

describe("marketplace-deep-link-entitlement", () => {
  beforeEach(() => {
    mockApplyPackNow.mockReset();
    mockProjectPack.mockReset();
  });

  it("allows free resources in free mode and owned paid resources without querying cloud library", async () => {
    const listCloudLibrary = vi.fn();
    const freeConfig = vi.fn(async () => ({ operationMode: "free" as const, defaultMarketPriceKrw: 0 }));
    const freeQuote = vi.fn(async () => ({
      operationMode: "free" as const,
      checkoutRequired: false,
      alreadyEntitled: false,
      amount: 0,
    }));

    expect(isPaidMarketplaceResourceRecord(makeRecord())).toBe(false);
    expect(
      await verifyStudioMarketplaceDeepLinkEntitlement(makeRecord(), {
        hasAuthenticatedSession: false,
        listCloudLibrary,
        getCommerceConfig: freeConfig,
        getMarketplaceQuote: freeQuote,
      }),
    ).toEqual({ allowed: true });

    const ownedPaid = makeRecord({ isOwner: true, catalog: { priceKrw: 4900 } });
    expect(isPaidMarketplaceResourceRecord(ownedPaid)).toBe(true);
    expect(
      await verifyStudioMarketplaceDeepLinkEntitlement(ownedPaid, {
        hasAuthenticatedSession: false,
        listCloudLibrary,
        getCommerceConfig: freeConfig,
        getMarketplaceQuote: freeQuote,
      }),
    ).toEqual({ allowed: true });
    expect(listCloudLibrary).not.toHaveBeenCalled();
  });

  it("enforces server-authoritative paid mode even when record omits catalog price", async () => {
    const recordWithoutCatalog = makeRecord({ catalog: undefined, access: "free" });
    const paidConfig = async () => ({ operationMode: "paid" as const, defaultMarketPriceKrw: 4900 });

    // (a) Paid server mode + no catalog field + unentitled quote -> BLOCKED
    const blockedGuest = await verifyStudioMarketplaceDeepLinkEntitlement(recordWithoutCatalog, {
      hasAuthenticatedSession: false,
      getCommerceConfig: paidConfig,
      getMarketplaceQuote: async () => ({
        operationMode: "paid",
        checkoutRequired: true,
        alreadyEntitled: false,
        amount: 4900,
      }),
    });
    expect(blockedGuest.allowed).toBe(false);
    if (!blockedGuest.allowed) {
      expect(blockedGuest.message).toContain("/market/resource/11111111-2222-4333-8444-555555555555");
      expect(blockedGuest.message).toContain("로그인");
    }

    const blockedAuthed = await verifyStudioMarketplaceDeepLinkEntitlement(recordWithoutCatalog, {
      hasAuthenticatedSession: true,
      getCommerceConfig: paidConfig,
      getMarketplaceQuote: async () => ({
        operationMode: "paid",
        checkoutRequired: true,
        alreadyEntitled: false,
        amount: 4900,
      }),
    });
    expect(blockedAuthed.allowed).toBe(false);
    if (!blockedAuthed.allowed) {
      expect(blockedAuthed.message).toContain("/market/resource/11111111-2222-4333-8444-555555555555");
      expect(blockedAuthed.message).toContain("구매·획득");
    }

    // (b) Paid server mode + quote.alreadyEntitled: true -> ALLOWED
    const entitledViaQuote = await verifyStudioMarketplaceDeepLinkEntitlement(recordWithoutCatalog, {
      hasAuthenticatedSession: true,
      getCommerceConfig: paidConfig,
      getMarketplaceQuote: async () => ({
        operationMode: "paid",
        checkoutRequired: false,
        alreadyEntitled: true,
        amount: 0,
      }),
    });
    expect(entitledViaQuote).toEqual({ allowed: true });

    // (c) Paid server mode + quote errors / guest 401 -> FAIL-CLOSED BLOCKED
    const guest401 = await verifyStudioMarketplaceDeepLinkEntitlement(recordWithoutCatalog, {
      hasAuthenticatedSession: false,
      getCommerceConfig: paidConfig,
      getMarketplaceQuote: async () => {
        const err = new Error("Unauthorized") as Error & { status?: number };
        err.status = 401;
        throw err;
      },
    });
    expect(guest401.allowed).toBe(false);
    if (!guest401.allowed) {
      expect(guest401.message).toContain("/market/resource/11111111-2222-4333-8444-555555555555");
      expect(guest401.message).toContain("로그인");
    }

    const paidQuoteNetworkFail = await verifyStudioMarketplaceDeepLinkEntitlement(recordWithoutCatalog, {
      hasAuthenticatedSession: true,
      getCommerceConfig: paidConfig,
      getMarketplaceQuote: async () => {
        throw new Error("network timeout");
      },
    });
    expect(paidQuoteNetworkFail.allowed).toBe(false);
    if (!paidQuoteNetworkFail.allowed) {
      expect(paidQuoteNetworkFail.message).toContain("/market/resource/11111111-2222-4333-8444-555555555555");
      expect(paidQuoteNetworkFail.message).toContain("보유 권한을 확인하지 못했어요");
    }

    // (d) Free server mode / amount: 0 -> ALLOWED
    const freeServerResult = await verifyStudioMarketplaceDeepLinkEntitlement(recordWithoutCatalog, {
      hasAuthenticatedSession: false,
      getCommerceConfig: async () => ({ operationMode: "free", defaultMarketPriceKrw: 0 }),
      getMarketplaceQuote: async () => ({
        operationMode: "free",
        checkoutRequired: false,
        alreadyEntitled: false,
        amount: 0,
      }),
    });
    expect(freeServerResult).toEqual({ allowed: true });
  });

  it("blocks paid unowned resources on guest, unentitled, 401/403, and network errors, and allows entitled accounts", async () => {
    const paid = makeRecord({ catalog: { priceKrw: 4900 } });
    const logicalPackId = creatorMarketplaceStudioPackId(paid);
    const unavailableConfig = async () => null;
    const unavailableQuote = async () => null;

    const guestResult = await verifyStudioMarketplaceDeepLinkEntitlement(paid, {
      hasAuthenticatedSession: false,
      getCommerceConfig: unavailableConfig,
      getMarketplaceQuote: unavailableQuote,
    });
    expect(guestResult.allowed).toBe(false);
    if (!guestResult.allowed) {
      expect(guestResult.message).toContain("/market/resource/11111111-2222-4333-8444-555555555555");
      expect(guestResult.message).toContain("로그인");
    }

    const unentitled = await verifyStudioMarketplaceDeepLinkEntitlement(paid, {
      hasAuthenticatedSession: true,
      getCommerceConfig: unavailableConfig,
      getMarketplaceQuote: unavailableQuote,
      listCloudLibrary: vi.fn(async () => ({ items: [] })),
    });
    expect(unentitled.allowed).toBe(false);
    if (!unentitled.allowed) {
      expect(unentitled.message).toContain("구매·획득");
    }

    const entitled = await verifyStudioMarketplaceDeepLinkEntitlement(paid, {
      hasAuthenticatedSession: true,
      getCommerceConfig: unavailableConfig,
      getMarketplaceQuote: unavailableQuote,
      listCloudLibrary: vi.fn(async () => ({
        items: [{ logicalPackId } as never],
      })),
    });
    expect(entitled).toEqual({ allowed: true });

    const authDenied = await verifyStudioMarketplaceDeepLinkEntitlement(
      makeRecord({ operationMode: "paid" }),
      {
        hasAuthenticatedSession: true,
        getCommerceConfig: unavailableConfig,
        getMarketplaceQuote: unavailableQuote,
        listCloudLibrary: vi.fn(async () => {
          const err = new Error("Forbidden") as Error & { status?: number };
          err.status = 403;
          throw err;
        }),
      },
    );
    expect(authDenied.allowed).toBe(false);
    if (!authDenied.allowed) expect(authDenied.message).toContain("로그인 상태를 확인");

    const networkFail = await verifyStudioMarketplaceDeepLinkEntitlement(paid, {
      hasAuthenticatedSession: true,
      getCommerceConfig: unavailableConfig,
      getMarketplaceQuote: unavailableQuote,
      listCloudLibrary: vi.fn(async () => {
        throw new Error("network timeout");
      }),
    });
    expect(networkFail.allowed).toBe(false);
    if (!networkFail.allowed) expect(networkFail.message).toContain("보유 권한을 확인하지 못했어요");
  });

  it("falls back to official starter catalog even on NotFoundError (404) while propagating unknown 404s", async () => {
    const notFound = new Error("not-found");
    notFound.name = "NotFoundError";

    const starterRecord = await loadStudioMarketplaceDeepLinkResource(
      "e0000003-0000-4000-8000-000000000001",
      async () => {
        throw notFound;
      },
    );
    expect(starterRecord).not.toBeNull();
    expect(starterRecord?.id).toBe("e0000003-0000-4000-8000-000000000001");

    await expect(
      loadStudioMarketplaceDeepLinkResource(
        "00000000-0000-4000-8000-999999999999",
        async () => {
          throw notFound;
        },
      ),
    ).rejects.toThrow("not-found");
  });

  it("narrows a multi-entry bundled pack to the requested entryId while preserving pack validity", () => {
    const templatePack = STUDIO_CREATOR_PACK_CATALOG.find((pack) => pack.metadata.kind === "template")!;
    const narrowed = selectBundledPackEntryForCatalog(templatePack, "ts-template-daily-talk");
    expect(narrowed.entries).toHaveLength(1);
    expect(narrowed.entries[0]?.id).toBe("ts-template-daily-talk");
    expect(validateStudioCreatorPack(narrowed).valid).toBe(true);
  });

  it("settleStudioMarketplaceDeepLinkOutcome closes only asset menu on applied/skipped and keeps menu open on missing/error", async () => {
    const rec = makeRecord();
    const pack = { metadata: { id: "pkg-1", name: "잉크" }, resourceKind: "filter", entries: [] };
    mockProjectPack.mockReturnValue({ status: "installable", pack, reason: null });

    const baseOutcome = {
      status: "success" as const,
      message: "설치 완료",
      resourceId: rec.id,
      record: rec,
      receipt: {
        kind: "package-installed" as const,
        resourceId: rec.id,
        resourceKind: "filter" as const,
        authority: "studio-local-library" as const,
        installStatus: "installed" as const,
      },
    };
    const makeUi = () => ({
      entryId: "e2",
      colorHex: "#58c8d8",
      isCurrent: () => true,
      actions: {
        applySavedBrush: vi.fn(),
        applyColor: vi.fn(),
        openStudioFilter: vi.fn(async () => false),
      },
      closeAssetMenuIfOpen: vi.fn(),
      setError: vi.fn(),
      setStatusNotice: vi.fn(),
      announceDrawingShortcut: vi.fn(),
    });

    // 1) applied -> closes asset menu if open, clears error, sets notice & announces
    mockApplyPackNow.mockResolvedValueOnce({ status: "applied", message: "적용 완료" });
    const uiApplied = makeUi();
    await settleStudioMarketplaceDeepLinkOutcome(baseOutcome, uiApplied);
    expect(mockApplyPackNow).toHaveBeenLastCalledWith(pack, uiApplied.actions, {
      entryId: "e2",
      colorHex: "#58c8d8",
    });
    expect(uiApplied.closeAssetMenuIfOpen).toHaveBeenCalledTimes(1);
    expect(uiApplied.setError).toHaveBeenCalledWith(null);
    expect(uiApplied.setStatusNotice).toHaveBeenCalledWith("적용 완료");
    expect(uiApplied.announceDrawingShortcut).toHaveBeenCalledWith("적용 완료");

    // 2) skipped (e.g. openStudioFilter returned false) -> closes asset menu if open, does NOT wipe filter error
    mockApplyPackNow.mockResolvedValueOnce({ status: "skipped", message: "" });
    const uiSkipped = makeUi();
    await settleStudioMarketplaceDeepLinkOutcome(baseOutcome, uiSkipped);
    expect(uiSkipped.closeAssetMenuIfOpen).toHaveBeenCalledTimes(1);
    expect(uiSkipped.setError).not.toHaveBeenCalled();
    expect(uiSkipped.setStatusNotice).not.toHaveBeenCalled();

    // 3) missing -> keeps menu open, clears statusNotice, reports error!
    mockApplyPackNow.mockResolvedValueOnce({ status: "missing", message: "기기 저장소에 없어요." });
    const uiMissing = makeUi();
    await settleStudioMarketplaceDeepLinkOutcome(baseOutcome, uiMissing);
    expect(uiMissing.closeAssetMenuIfOpen).not.toHaveBeenCalled();
    expect(uiMissing.setStatusNotice).toHaveBeenCalledWith(null);
    expect(uiMissing.setError).toHaveBeenCalledWith("기기 저장소에 없어요.");

    // 4) error -> keeps menu open, clears statusNotice, reports error!
    mockApplyPackNow.mockResolvedValueOnce({ status: "error", message: "저장소 읽기 오류" });
    const uiError = makeUi();
    await settleStudioMarketplaceDeepLinkOutcome(baseOutcome, uiError);
    expect(uiError.closeAssetMenuIfOpen).not.toHaveBeenCalled();
    expect(uiError.setStatusNotice).toHaveBeenCalledWith(null);
    expect(uiError.setError).toHaveBeenCalledWith("저장소 읽기 오류");
  });
});
