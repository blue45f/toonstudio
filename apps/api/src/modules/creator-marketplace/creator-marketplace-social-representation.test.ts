import { describe, expect, it, vi } from "vitest";
import {
  CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE,
} from "@toonstudio/contracts/creator-marketplace-social-contract";

import { marketplaceSocialRepresentation } from "./creator-marketplace-social-representation";

const mediaType = CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE;

function response(previous?: string | readonly string[]) {
  return {
    getHeader: vi.fn((_name: string) => previous),
    setHeader: vi.fn((_name: string, _value: string) => undefined),
  };
}

describe("마켓 소셜 구매 인증 표현 협상", () => {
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
