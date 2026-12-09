import { describe, expect, expectTypeOf, it } from "vitest";

import {
  isStudioAiComicDirectorPayloadWithinLimit,
  STUDIO_AI_COMIC_DIRECTOR_MAX_PAYLOAD_BYTES,
  StudioAiVisualBiblePublicationSchema,
  type StudioAiVisualBiblePublicationRequest,
  type StudioAiVisualBiblePublicationResponse,
} from "./studio-ai-comic-director-publication";

describe("작품 기준 게시 공용 계약", () => {
  it("세션 버전과 원본 기준 내용을 함께 받고 상태 생략은 초안으로 처리한다", () => {
    const payload = { version: 1, entries: [{ id: "station", rightsStatus: "blocked" }], worldRules: ["원고 규칙"] };
    expect(StudioAiVisualBiblePublicationSchema.parse({ expectedSessionRevision: 7, payload }))
      .toEqual({ expectedSessionRevision: 7, status: "draft", payload });
  });

  it.each([undefined, null, 0, -1, 1.5, "3", Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648])(
    "CAS 버전 %s은 게시 요청으로 허용하지 않는다", (expectedSessionRevision) => {
      expect(StudioAiVisualBiblePublicationSchema.safeParse({ expectedSessionRevision, payload: {} }).success).toBe(false);
    },
  );

  it.each([undefined, null, [], "기준"])('객체가 아닌 payload %s을 거절한다', (payload) => {
    expect(StudioAiVisualBiblePublicationSchema.safeParse({ expectedSessionRevision: 1, payload }).success).toBe(false);
  });

  it("알 수 없는 상태·구형 버전 필드·사용자 사칭 필드를 거절한다", () => {
    for (const extra of [{ status: "active" }, { expectedRevision: 1 }, { userId: "other" }]) {
      expect(StudioAiVisualBiblePublicationSchema.safeParse({ expectedSessionRevision: 1, payload: {}, ...extra }).success).toBe(false);
    }
  });

  it("2 MiB 경계와 여러 바이트 문자를 동일하게 계산한다", () => {
    const maximum = STUDIO_AI_COMIC_DIRECTOR_MAX_PAYLOAD_BYTES;
    expect(isStudioAiComicDirectorPayloadWithinLimit({ text: "a".repeat(maximum - 11) })).toBe(true);
    expect(isStudioAiComicDirectorPayloadWithinLimit({ text: "a".repeat(maximum - 10) })).toBe(false);
    expect(StudioAiVisualBiblePublicationSchema.safeParse({ expectedSessionRevision: 1, payload: { text: "가".repeat(800_000) } }).success).toBe(false);
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(isStudioAiComicDirectorPayloadWithinLimit(cyclic)).toBe(false);
  });

  it("인덱스 시그니처가 없는 웹 문서와 API 세션 타입을 공유한다", () => {
    interface Bible { readonly entries: readonly { readonly id: string }[] }
    interface Session { readonly id: string; readonly revision: number }
    type Request = StudioAiVisualBiblePublicationRequest<Bible>;
    type Response = StudioAiVisualBiblePublicationResponse<Bible, Session>;
    expectTypeOf<Request["payload"]>().toEqualTypeOf<Bible>();
    expectTypeOf<Response["payload"]>().toEqualTypeOf<Bible>();
    expectTypeOf<Response["session"]>().toEqualTypeOf<Session>();
    expectTypeOf<Request["expectedSessionRevision"]>().toEqualTypeOf<number>();
  });
});
