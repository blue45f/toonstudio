import { describe, expect, it } from "vitest";

import {
  readBoundedResponseBytes,
  readBoundedResponseJson,
  readBoundedResponseText,
} from "./bounded-response";

function chunkedResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  }));
}

describe("외부 응답 본문 상한", () => {
  it("상한 안의 JSON·텍스트·바이트를 읽는다", async () => {
    await expect(readBoundedResponseJson(chunkedResponse(['{"ok":', "true}"]), 64))
      .resolves.toEqual({ ok: true });
    await expect(readBoundedResponseText(chunkedResponse(["안", "녕"]), 64)).resolves.toBe("안녕");
    await expect(readBoundedResponseBytes(chunkedResponse(["ab", "cd"]), 4))
      .resolves.toEqual(new TextEncoder().encode("abcd"));
  });

  it("상한을 넘는 본문은 다 쌓기 전에 거부한다", async () => {
    await expect(readBoundedResponseText(chunkedResponse(["12345", "67890"]), 8))
      .rejects.toThrow("bounded_response_too_large");
    await expect(readBoundedResponseJson(chunkedResponse(['{"data":"', "x".repeat(100), '"}']), 16))
      .rejects.toThrow("bounded_response_too_large");
  });
});
