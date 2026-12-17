import { describe, expect, it } from "vitest";

import { readBoundedResponseText } from "./creator-ecosystem.service";

function streamingResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
  );
}

describe("readBoundedResponseText", () => {
  it("상한 안의 본문은 그대로 읽는다", async () => {
    await expect(readBoundedResponseText(streamingResponse(["<a>", "본문", "</a>"]), 64))
      .resolves.toBe("<a>본문</a>");
  });

  it("선언 길이가 없어도 실제 본문이 상한을 넘으면 읽는 중에 끊는다", async () => {
    await expect(readBoundedResponseText(streamingResponse(["x".repeat(40), "y".repeat(40)]), 64))
      .rejects.toThrow(RangeError);
  });
});
