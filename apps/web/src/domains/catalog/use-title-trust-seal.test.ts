// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildReaderTrustSeal, verifyReaderTrustSealDigest } from "@/shared/lib/reader-trust-seal";

import {
  buildFallbackTitleTrustSeal,
  isExternalThirdPartyCatalogSlug,
  resetTitleTrustSealEndpointGuard,
  useTitleTrustSeal,
} from "./use-title-trust-seal";

const originalFetch = globalThis.fetch;

beforeEach(() => {
  resetTitleTrustSealEndpointGuard();
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("use-title-trust-seal", () => {
  it("builds a deterministic tamper-evident ReaderTrustSealPayload and active liveStatus for any title", () => {
    const result = buildFallbackTitleTrustSeal("empress-sword", "황녀의 검");
    expect(result.seal.seriesTitle).toBe("황녀의 검");
    expect(result.seal.level).toBe("verified-10-stage");
    expect(verifyReaderTrustSealDigest(result.seal)).toBe(true);
    expect(result.liveStatus.effectiveStatus).toBe("active");
    expect(result.liveStatus.effectiveLevel).toBe("verified-10-stage");
  });

  it.each(["os-H041999469", "nw-769209", "rd-505108000", "kw-12345", "nv-99999"])(
    "외부 플랫폼 카탈로그 작품(%s)은 trust-seal API를 호출하지 않고 결정론적 폴백을 유지한다",
    (slug) => {
      expect(isExternalThirdPartyCatalogSlug(slug)).toBe(true);
      const mockFetch = vi.fn<typeof fetch>();
      globalThis.fetch = mockFetch as unknown as typeof fetch;

      const { result } = renderHook(() => useTitleTrustSeal(slug, "외부 카탈로그 작품"));

      expect(result.current.seal.seriesTitle).toBe("외부 카탈로그 작품");
      expect(result.current.liveStatus.effectiveStatus).toBe("active");
      expect(mockFetch).not.toHaveBeenCalled();
    },
  );

  it("백엔드가 404를 반환하면 회로차단기를 열어 이후 작품에서 404 요청을 반복하지 않는다", async () => {
    const mockFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 404 }));
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const first = renderHook(() => useTitleTrustSeal("studio-original-1", "오리지널 1"));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    first.unmount();

    const second = renderHook(() => useTitleTrustSeal("studio-original-2", "오리지널 2"));
    await Promise.resolve();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(second.result.current.seal.seriesTitle).toBe("오리지널 2");
  });

  it("백엔드가 유효한 실시간 배지 응답을 반환하면 상태를 동기화한다", async () => {
    const liveSeal = buildReaderTrustSeal({
      seriesTitle: "오리지널 라이브",
      verifiedStagesCount: 10,
      totalStagesCount: 10,
      commercialAssetsCleared: true,
      aiTrainingOptOut: true,
      voiceConsentVerified: true,
      globalLocalesCount: 3,
      masterAuditHash: "live-audit-hash-01",
      issuedAtIso: "2026-12-01T00:00:00.000Z",
    });
    const mockFetch = vi.fn<typeof fetch>(async () => Response.json({
      seal: liveSeal,
      effectiveStatus: "active",
      effectiveLevel: liveSeal.level,
      summary: "라이브 검증 완료",
    }));
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const { result } = renderHook(() => useTitleTrustSeal("studio-live-1", "오리지널 라이브"));
    await waitFor(() => {
      expect(result.current.liveStatus.summary).toBe("라이브 검증 완료");
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
