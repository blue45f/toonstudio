import { describe, expect, it, vi } from "vitest";
import { CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE } from "@toonstudio/contracts/creator-marketplace-review-curation-contract";
import { CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE } from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";
import {
  CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE,
} from "@toonstudio/contracts/creator-marketplace-social-contract";

import { marketplaceSocialRepresentation } from "./creator-marketplace-social-representation";

const mediaType = CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE;
const curationMediaType = CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE;

function response(previous?: string | readonly string[]) {
  return {
    getHeader: vi.fn((_name: string) => previous),
    setHeader: vi.fn((_name: string, _value: string) => undefined),
  };
}

describe("마켓 소셜 구매 인증 표현 협상", () => {
  it.each([undefined, "application/json", "*/*", `${curationMediaType};q=0`, `${curationMediaType};q=bad`])("%s는 운영자 배치 확장도 암시적으로 허용하지 않는다", (accept) => {
    expect(marketplaceSocialRepresentation(accept, response()).includeReviewCuration).toBeUndefined();
  });

  it("운영자 배치와 구매 인증을 개별 협상하며 기존 Vary를 유지한다", () => {
    const headers = response("Origin");
    expect(marketplaceSocialRepresentation(`${curationMediaType};q=0.7, application/json`, headers)).toEqual({ includePurchaseVerification: false, includeReviewCuration: true });
    expect(headers.setHeader).toHaveBeenCalledWith("Vary", "Origin, Accept");
    expect(marketplaceSocialRepresentation(`${curationMediaType};q=0, ${mediaType}`, response())).toEqual({ includePurchaseVerification: true });
  });
  it.each([undefined, "application/json", "*/*", "application/*", `${mediaType};q=0`, `${mediaType};q=0.000`, `${mediaType};q=bad`, `${mediaType};q=2`, `${mediaType};q=1;q=0`, `${mediaType}-other`])(
    "%s는 새 인증 필드를 명시적으로 허용하지 않는다", (accept) => {
      expect(marketplaceSocialRepresentation(accept, response())).toEqual({ includePurchaseVerification: false });
    },
  );

  it.each([mediaType, `${mediaType}, application/json`, `application/json, ${mediaType}; q=0.5`, `${mediaType.toUpperCase()};Q=1.000`])(
    "%s는 인증 표현을 허용한다", (accept) => {
      expect(marketplaceSocialRepresentation(accept, response())).toEqual({ includePurchaseVerification: true });
    },
  );

  it("구형 응답도 Accept에 따라 달라짐을 알리고 기존 Origin Vary를 보존한다", () => {
    const headers = response("Origin");
    marketplaceSocialRepresentation("application/json", headers);
    expect(headers.setHeader).toHaveBeenCalledExactlyOnceWith("Vary", "Origin, Accept");
    expect(headers.setHeader).not.toHaveBeenCalledWith("Cache-Control", expect.anything());
  });

  it("배열 형태 Vary를 병합하고 다른 토큰을 보존한다", () => {
    const headers = response(["Origin", "Accept-Encoding"]);
    marketplaceSocialRepresentation(mediaType, headers);
    expect(headers.setHeader).toHaveBeenCalledWith("Vary", "Origin, Accept-Encoding, Accept");
  });

  it.each(["Origin, aCcEpT", "*", "Origin, *"])("이미 %s이면 Vary를 덮어쓰지 않는다", (previous) => {
    const headers = response(previous);
    marketplaceSocialRepresentation(mediaType, headers);
    expect(headers.setHeader).not.toHaveBeenCalled();
  });
});


describe("사진 표현은 별도 opt-in으로만 확장한다", () => {
  const photoMediaType = CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE;

  it.each([undefined, "application/json", "*/*", `${photoMediaType};q=0`, `${photoMediaType};q=bad`, `${photoMediaType};q=1;q=0`])(
    "%s는 사진 필드를 추가하지 않는다", (accept) => {
      expect(marketplaceSocialRepresentation(accept, response())).toEqual({ includePurchaseVerification: false });
    },
  );

  it("사진 opt-in만 요청하면 구매 인증은 추가하지 않는다", () => {
    expect(marketplaceSocialRepresentation(`${photoMediaType}, application/json`, response())).toEqual({
      includePurchaseVerification: false, includeReviewPhotos: true,
    });
  });

  it("두 표현은 함께 요청할 수 있고 각각의 q=0을 존중한다", () => {
    expect(marketplaceSocialRepresentation(`${mediaType}, ${photoMediaType};q=0.5`, response())).toEqual({
      includePurchaseVerification: true, includeReviewPhotos: true,
    });
    expect(marketplaceSocialRepresentation(`${mediaType}, ${photoMediaType};q=0`, response())).toEqual({
      includePurchaseVerification: true,
    });
    expect(marketplaceSocialRepresentation(`${mediaType};q=0, ${photoMediaType}`, response())).toEqual({
      includePurchaseVerification: false, includeReviewPhotos: true,
    });
  });
});
