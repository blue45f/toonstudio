/**
 * 외부 호스트 응답 본문을 상한 안에서만 읽는다.
 * content-length가 없거나 거짓이어도 스트리밍으로 세면서 상한을 넘으면 끊는다.
 */
export async function readBoundedResponseBytes(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array> {
  if (!response.body) throw new Error("bounded_response_body_missing");
  const parts: Uint8Array[] = [];
  let total = 0;
  for await (const part of response.body as AsyncIterable<Uint8Array>) {
    total += part.byteLength;
    if (total > maxBytes) {
      await response.body.cancel().catch(() => undefined);
      throw new Error("bounded_response_too_large");
    }
    parts.push(part);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}

export async function readBoundedResponseText(
  response: Response,
  maxBytes: number,
): Promise<string> {
  return new TextDecoder().decode(await readBoundedResponseBytes(response, maxBytes));
}

export async function readBoundedResponseJson(
  response: Response,
  maxBytes: number,
): Promise<unknown> {
  return JSON.parse(await readBoundedResponseText(response, maxBytes)) as unknown;
}
