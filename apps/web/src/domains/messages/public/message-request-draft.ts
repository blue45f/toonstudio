const RESOURCE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function boundedLabel(value: string | null, maximum: number): string | null {
  const label = value?.trim() ?? "";
  const hasControlCharacter = [...label].some((character) => {
    const point = character.codePointAt(0) ?? 0;
    return point <= 31 || (point >= 127 && point <= 159);
  });
  return label && label.length <= maximum && !hasControlCharacter ? label : null;
}

/** 전체 줄이 허용된 소재 경로일 때만 UUID로 내부 링크를 다시 만든다. */
export function marketResourceMessageHref(line: string): string | null {
  const prefix = "/market/resource/";
  if (!line.startsWith(prefix)) return null;
  const id = line.slice(prefix.length);
  return RESOURCE_ID_PATTERN.test(id) ? `${prefix}${id.toLowerCase()}` : null;
}

export interface MarketMessageRequestDraft {
  readonly resourceId: string;
  readonly resourceName: string;
  readonly href: string;
}

/** 임의 본문·외부 URL을 받지 않고 마켓 UUID 경로만 초안 재료로 허용한다. */
export function readMarketMessageRequestDraft(params: URLSearchParams): MarketMessageRequestDraft | null {
  if (params.get("source") !== "market" || params.get("contextType") !== "general"
    || params.has("contextId") || !boundedLabel(params.get("to"), 160)) return null;
  const resourceId = params.get("marketResourceId") ?? "";
  const resourceName = boundedLabel(params.get("contextLabel"), 80);
  if (!RESOURCE_ID_PATTERN.test(resourceId) || !resourceName) return null;
  const id = resourceId.toLowerCase();
  return { resourceId: id, resourceName, href: `/market/resource/${id}` };
}

/** 수신자 계정을 확인한 호출자만 사용한다. 이 함수는 요청을 생성하거나 전송하지 않는다. */
export function createMarketMessageRequestHref(input: {
  readonly recipientId: string;
  readonly recipientName: string;
  readonly resourceId: string;
  readonly resourceName: string;
}): string | null {
  const recipientId = boundedLabel(input.recipientId, 160);
  const recipientName = boundedLabel(input.recipientName, 160);
  if (!recipientId || !recipientName) return null;
  const params = new URLSearchParams({
    to: recipientId,
    name: recipientName,
    category: "general",
    contextType: "general",
    contextLabel: input.resourceName,
    source: "market",
    marketResourceId: input.resourceId,
  });
  return readMarketMessageRequestDraft(params) ? `/messages/new?${params.toString()}` : null;
}
