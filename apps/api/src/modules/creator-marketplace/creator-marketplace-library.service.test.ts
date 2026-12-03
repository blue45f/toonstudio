import { HttpException, HttpStatus, Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { assertMarketplaceAcquisitionAllowed } from "../commerce/commerce-market-policy";
import type { CreatorMarketplaceCloudLibraryRepository } from "./creator-marketplace-library.repository-contract";
import { CreatorMarketplaceLibraryService } from "./creator-marketplace-library.service";

vi.mock("../commerce/commerce-market-policy", () => ({
  assertMarketplaceAcquisitionAllowed: vi.fn(),
}));

const buyerId = "buyer";
const releaseId = "123e4567-e89b-42d3-a456-426614174000";
const install = {
  schemaVersion: 1,
  logicalPackId: `community:${"a".repeat(64)}`,
  packageFingerprint: "b".repeat(64),
} as const;

function createLibrary() {
  const repository = {
    acquire: vi.fn(),
    confirmStudioInstall: vi.fn(),
    list: vi.fn(),
    resolveAcquisitionTarget: vi.fn(),
    setArchived: vi.fn(),
  } satisfies CreatorMarketplaceCloudLibraryRepository;
  return { library: new CreatorMarketplaceLibraryService(repository), repository };
}

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe("마켓 라이브러리 결제 조건", () => {
  it.each(["acquire", "confirmStudioInstall"] as const)(
    "%s에서 결제 필요 응답을 유지하고 저장소에 쓰지 않는다",
    async (operation) => {
      const { library, repository } = createLibrary();
      const paymentRequired = new HttpException({
        code: "commerce_payment_required",
        amount: 4900,
        currency: "KRW",
        resourceId: releaseId,
      }, HttpStatus.PAYMENT_REQUIRED);
      vi.mocked(assertMarketplaceAcquisitionAllowed).mockRejectedValueOnce(paymentRequired);
      vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});

      const request = operation === "acquire"
        ? library.acquire(buyerId, releaseId)
        : library.confirmStudioInstall(buyerId, releaseId, install);

      await expect(request).rejects.toBe(paymentRequired);
      expect(assertMarketplaceAcquisitionAllowed).toHaveBeenCalledExactlyOnceWith(buyerId, releaseId);
      expect(repository.acquire).not.toHaveBeenCalled();
      expect(repository.confirmStudioInstall).not.toHaveBeenCalled();
    },
  );

  it("저장소 장애는 여전히 서비스 이용 불가로 반환한다", async () => {
    const { library, repository } = createLibrary();
    vi.mocked(assertMarketplaceAcquisitionAllowed).mockResolvedValueOnce(undefined);
    repository.acquire.mockRejectedValueOnce(new Error("fixture unavailable"));
    vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});

    await expect(library.acquire(buyerId, releaseId)).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      response: { code: "creator_marketplace_library_unavailable" },
    });
    expect(repository.acquire).toHaveBeenCalledExactlyOnceWith(buyerId, releaseId);
  });
});
