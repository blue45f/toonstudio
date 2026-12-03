// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildReaderTrustSeal, type ReaderTrustSealPayload } from "@/shared/lib/reader-trust-seal";
import type { SealRevocationEntry } from "@/shared/lib/reader-trust-seal-revocation";

import {
  isExternalThirdPartyCatalogSlug,
  resetTitleTrustSealEndpointGuard,
  useTitleTrustSeal,
} from "./use-title-trust-seal";

const originalFetch = globalThis.fetch;

function issuedSeal(overrides: Partial<Parameters<typeof buildReaderTrustSeal>[0]> = {}): ReaderTrustSealPayload {
  return buildReaderTrustSeal({
    seriesTitle: "오리지널 라이브",
    verifiedStagesCount: 10,
    totalStagesCount: 10,
    commercialAssetsCleared: true,
    aiTrainingOptOut: true,
    voiceConsentVerified: true,
    globalLocalesCount: 3,
    masterAuditHash: "live-audit-hash-01",
    issuedAtIso: "2026-12-01T00:00:00.000Z",
    ...overrides,
  });
}

/** 본문 읽기까지 마이크로태스크로만 끝나는 응답. 실제 Response 스트림 타이밍에 기대지 않는다. */
function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function mockFetchWith(impl: () => Promise<Response>) {
  const mockFetch = vi.fn<typeof fetch>(impl);
  globalThis.fetch = mockFetch as unknown as typeof fetch;
  return mockFetch;
}

/** 조회가 끝나고 상태 반영까지 마칠 때까지 기다린다. */
async function settleFetches(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const NOT_ISSUED_BODY = {
  seal: null,
  effectiveStatus: "not-issued",
  effectiveLevel: "unverified",
  matchedRevocation: null,
  tdmReservation: null,
  summary: "발급된 인증이 없어요",
  supersededSealDigestHash: null,
};

beforeEach(() => {
  resetTitleTrustSealEndpointGuard();
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("useTitleTrustSeal", () => {
  it.each(["os-H041999469", "nw-769209", "rd-505108000", "kw-12345", "nv-99999"])(
    "외부 플랫폼 카탈로그 작품(%s)은 조회하지 않고 배지도 돌려주지 않는다",
    async (slug) => {
      expect(isExternalThirdPartyCatalogSlug(slug)).toBe(true);
      const mockFetch = mockFetchWith(async () => jsonResponse({ seal: issuedSeal(), effectiveStatus: "active" }));

      const { result } = renderHook(() => useTitleTrustSeal(slug));
      await settleFetches();

      expect(result.current).toBeNull();
      expect(mockFetch).not.toHaveBeenCalled();
    },
  );

  it("발급된 인증이 없다는 응답이면 null이고, 조회 주소에 작품 제목을 싣지 않는다", async () => {
    const mockFetch = mockFetchWith(async () => jsonResponse(NOT_ISSUED_BODY));

    const { result } = renderHook(() => useTitleTrustSeal("studio-original-1"));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    await settleFetches();

    expect(result.current).toBeNull();
    const [requestedUrl] = mockFetch.mock.calls[0] ?? [];
    expect(requestedUrl).toBe("/api/ip-governance/titles/studio-original-1/trust-seal");
  });

  it("백엔드가 404를 반환하면 null이고, 회로차단기를 열어 다음 작품에서 404 요청을 반복하지 않는다", async () => {
    const mockFetch = mockFetchWith(async () => jsonResponse(null, 404));

    const first = renderHook(() => useTitleTrustSeal("studio-original-1"));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    await settleFetches();
    expect(first.result.current).toBeNull();
    first.unmount();

    const second = renderHook(() => useTitleTrustSeal("studio-original-2"));
    await settleFetches();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(second.result.current).toBeNull();
  });

  it("네트워크 오류면 null이고 회로차단기는 열지 않는다", async () => {
    const mockFetch = mockFetchWith(async () => {
      throw new TypeError("Failed to fetch");
    });

    const first = renderHook(() => useTitleTrustSeal("studio-original-1"));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    await settleFetches();
    expect(first.result.current).toBeNull();
    first.unmount();

    renderHook(() => useTitleTrustSeal("studio-original-2"));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
  });

  it("서버 오류(500)면 null이고 회로차단기는 열지 않는다", async () => {
    const mockFetch = mockFetchWith(async () => jsonResponse({ message: "internal" }, 500));

    const first = renderHook(() => useTitleTrustSeal("studio-original-1"));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    await settleFetches();
    expect(first.result.current).toBeNull();
    first.unmount();

    renderHook(() => useTitleTrustSeal("studio-original-2"));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
  });

  it("서버가 발급했고 서명 해시가 맞는 인증만 돌려준다", async () => {
    const liveSeal = issuedSeal();
    mockFetchWith(async () => jsonResponse({
      seal: liveSeal,
      effectiveStatus: "active",
      effectiveLevel: liveSeal.level,
      matchedRevocation: null,
      summary: "클린 IP 10단계 실시간 유효",
    }));

    const { result } = renderHook(() => useTitleTrustSeal("studio-live-1"));
    await waitFor(() => expect(result.current).not.toBeNull());

    expect(result.current?.seal).toEqual(liveSeal);
    expect(result.current?.liveStatus).toMatchObject({
      effectiveStatus: "active",
      effectiveLevel: "verified-10-stage",
      digestValid: true,
      matchedRevocation: null,
      summary: "클린 IP 10단계 실시간 유효",
    });
  });

  it("서명 해시가 맞지 않는 인증은 지어내 보여주지 않고 null로 둔다", async () => {
    const tampered: ReaderTrustSealPayload = { ...issuedSeal(), seriesTitle: "바꿔치기한 작품" };
    const mockFetch = mockFetchWith(async () => jsonResponse({ seal: tampered, effectiveStatus: "active", summary: "유효" }));

    const { result } = renderHook(() => useTitleTrustSeal("studio-live-1"));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    await settleFetches();

    expect(result.current).toBeNull();
  });

  it("알 수 없는 상태 값이면 배지를 그리지 않는다", async () => {
    const mockFetch = mockFetchWith(async () => jsonResponse({ seal: issuedSeal(), summary: "상태 없음" }));

    const { result } = renderHook(() => useTitleTrustSeal("studio-live-1"));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    await settleFetches();

    expect(result.current).toBeNull();
  });

  it("AI 학습 거부 여부를 밝히지 않은(null) 서버 인증도 서버와 같은 해시로 검증해 그대로 돌려준다", async () => {
    // 서버가 제목·감사 해시만 받아 발급한 인증 그대로다. ip-governance.controller.test.ts가 같은 해시를 서버 쪽에서 고정한다.
    const undeclared = {
      sealSchemaVersion: 1,
      slug: "golden-title",
      seriesTitle: "골든 해시 작품",
      level: "unverified",
      verifiedStagesCount: 0,
      totalStagesCount: 10,
      commercialAssetsCleared: false,
      aiTrainingOptOut: null,
      voiceConsentVerified: false,
      globalLocalesCount: 0,
      masterAuditHash: "golden-audit-hash",
      issuedAtIso: "2026-12-03T00:00:00.000Z",
      sealDigestHash: "fnv1a-0fb397a6",
    };
    mockFetchWith(async () => jsonResponse({
      seal: undeclared,
      effectiveStatus: "active",
      effectiveLevel: "unverified",
      matchedRevocation: null,
      tdmReservation: null,
      summary: "저작권 인증 대기",
      supersededSealDigestHash: null,
    }));

    const { result } = renderHook(() => useTitleTrustSeal("golden-title"));
    await waitFor(() => expect(result.current).not.toBeNull());

    expect(result.current?.seal.aiTrainingOptOut).toBeNull();
    expect(result.current?.liveStatus.digestValid).toBe(true);
    expect(result.current?.liveStatus.effectiveLevel).toBe("unverified");
    expect(
      issuedSeal({
        seriesTitle: "골든 해시 작품",
        verifiedStagesCount: 0,
        commercialAssetsCleared: false,
        aiTrainingOptOut: null,
        voiceConsentVerified: false,
        globalLocalesCount: 0,
        masterAuditHash: "golden-audit-hash",
      }).sealDigestHash,
    ).toBe("fnv1a-0fb397a6");
  });

  it("철회된 인증은 철회·미인증 상태 그대로 돌려준다", async () => {
    const revokedSeal = issuedSeal();
    const matchedRevocation: SealRevocationEntry = {
      revocationId: "rev-studio-live-1",
      sealDigestHash: revokedSeal.sealDigestHash,
      reasonCode: "font-license-expired",
      reasonDetail: "폰트 라이선스 만료",
      revokedAtIso: "2026-12-02T00:00:00.000Z",
    };
    mockFetchWith(async () => jsonResponse({
      seal: revokedSeal,
      effectiveStatus: "revoked",
      effectiveLevel: "unverified",
      matchedRevocation,
      summary: "인증 철회됨: 폰트 라이선스 만료",
    }));

    const { result } = renderHook(() => useTitleTrustSeal("studio-live-1"));
    await waitFor(() => expect(result.current).not.toBeNull());

    expect(result.current?.liveStatus).toMatchObject({
      effectiveStatus: "revoked",
      effectiveLevel: "unverified",
      digestValid: true,
      matchedRevocation,
      summary: "인증 철회됨: 폰트 라이선스 만료",
    });
  });

  it("다른 작품으로 바뀌면 이전 작품의 배지를 이어서 보여주지 않는다", async () => {
    const liveSeal = issuedSeal();
    const mockFetch = vi.fn<typeof fetch>(async (input) =>
      String(input).includes("studio-live-1")
        ? jsonResponse({ seal: liveSeal, effectiveStatus: "active", summary: "유효" })
        : jsonResponse(NOT_ISSUED_BODY),
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const { result, rerender } = renderHook(({ slug }) => useTitleTrustSeal(slug), {
      initialProps: { slug: "studio-live-1" },
    });
    await waitFor(() => expect(result.current).not.toBeNull());

    rerender({ slug: "studio-original-2" });
    expect(result.current).toBeNull();
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    await settleFetches();
    expect(result.current).toBeNull();
  });
});
