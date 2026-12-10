import { describe, expect, it } from "vitest";

import { parseStoredReview, serializeReview } from "./creator-marketplace-social-review-payload";

const resource = { resourceVersion: "2.0.0" };
const installed = { studioInstallVerified: true, lastConfirmedResourceVersion: "1.0.0" };

describe("저장된 마켓 리뷰의 하위 호환", () => {
  it("기존 리뷰의 작성 당시 버전과 설치 자격을 보존하고 결제 인증을 저장하지 않는다", () => {
    const serialized = serializeReview({
      rating: 5,
      title: "구매 뒤 제작에 활용했어요",
      content: "배경 컷에서 잘 작동합니다.",
      roleTag: "작가",
      tags: [],
    }, resource, { qualification: "studio", installedResourceVersion: "1.0.0" });
    expect(parseStoredReview(serialized, { resourceVersion: "3.0.0" }, undefined)).toEqual({
      schema: "toonstudio.market-review.v2",
      title: "구매 뒤 제작에 활용했어요",
      content: "배경 컷에서 잘 작동합니다.",
      roleTag: "작가",
      qualification: "studio",
      sourceResourceVersion: "2.0.0",
      installedResourceVersion: "1.0.0",
    });
    expect(serialized).not.toContain("verifiedPurchase");
  });

  it("이전 JSON 리뷰에는 서버의 소장·설치 증거만 보완한다", () => {
    const stored = JSON.stringify({ schema: "toonstudio.market-review.v1", title: "이전 리뷰", content: "기존 내용" });
    expect(parseStoredReview(stored, resource, installed)).toMatchObject({
      title: "이전 리뷰", content: "기존 내용", qualification: "studio", installedResourceVersion: "1.0.0",
    });
    expect(parseStoredReview(stored, resource, undefined)).toMatchObject({ qualification: "library", installedResourceVersion: null });
  });

  it.each(["예전 텍스트 리뷰", "{잘못된 JSON", "null", "[]", "42"])("%s도 기존 텍스트로 읽을 수 있다", (value) => {
    expect(parseStoredReview(value, resource, undefined)).toMatchObject({
      title: "Studio 활용 리뷰", content: value, qualification: "library", installedResourceVersion: null,
    });
  });

  it("저장 JSON에 임의로 넣은 구매 인증은 신뢰하거나 공개하지 않는다", () => {
    const stored = JSON.stringify({
      schema: "toonstudio.market-review.v2", title: "리뷰", content: "내용",
      qualification: "library", sourceResourceVersion: "1.0.0", verifiedPurchase: true,
    });
    expect(parseStoredReview(stored, resource, installed)).not.toHaveProperty("verifiedPurchase");
  });
});
