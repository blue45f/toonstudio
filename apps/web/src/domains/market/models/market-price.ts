/**
 * 마켓 카드 가격 표시 모델 (personal P-4, BLUEPRINT §6.3, S3-17).
 *
 * 목록에 catalog.priceKrw가 있으면 서버가 조회한 상품 가격을 우선한다.
 * 이 값은 상품별 가격과 운영 모드를 반영하므로 표준 가격 캡션을 붙이지 않는다.
 * 가격 정보가 없는 목록은 기존 공개 상거래 설정으로 표시한다:
 * - 무료 운영: 전부 무료 → "무료"
 * - 유료 운영 + 표준 가격 확정: 표준 가격을 "표준 가격" 캡션과 함께 표시
 *   (상품별 오버라이드 반영은 견적 단계 — 카드가 확정가로 단정하지 않는다)
 * - 유료 운영 + 가격 미확정(설정 로딩 전 등): 금액을 지어내지 않고 "유료"
 * 최종 청구액은 획득 시점의 견적(quote)이 정한다.
 */
export type MarketCardPrice =
  | { readonly kind: "free"; readonly label: string; readonly caption: string | null }
  | { readonly kind: "paid"; readonly label: string; readonly caption: string | null }
  | { readonly kind: "paid-unknown"; readonly label: string; readonly caption: string | null };

const KRW_FORMATTER = new Intl.NumberFormat("ko-KR");

/** 원화 금액 표기 — 카드의 numeral 관습에 맞춰 천 단위 구분 + "원". */
export function formatMarketPriceKrw(amount: number): string {
  return `${KRW_FORMATTER.format(amount)}원`;
}

export function resolveMarketCardPrice(input: {
  readonly isPaidMode: boolean;
  /** 서버 목록에 포함된 상품별 가격(KRW). 0은 무료이며 설정보다 우선한다. */
  readonly catalogPriceKrw?: number;
  /** 공개 상거래 설정의 표준 가격(KRW). 설정이 아직 없으면 null/undefined. */
  readonly defaultPriceKrw?: number | null;
}): MarketCardPrice {
  const catalogPrice = input.catalogPriceKrw;
  if (typeof catalogPrice === "number" && Number.isSafeInteger(catalogPrice) && catalogPrice >= 0) {
    return catalogPrice === 0
      ? { kind: "free", label: "무료", caption: null }
      : { kind: "paid", label: formatMarketPriceKrw(catalogPrice), caption: null };
  }
  if (!input.isPaidMode) {
    return { kind: "free", label: "무료", caption: null };
  }
  const price = input.defaultPriceKrw;
  if (typeof price === "number" && Number.isFinite(price) && Number.isInteger(price) && price > 0) {
    return { kind: "paid", label: formatMarketPriceKrw(price), caption: "표준 가격" };
  }
  return { kind: "paid-unknown", label: "유료", caption: null };
}

/**
 * 스튜디오 직행 링크(/studio?installMarketResource=...)를 구매 게이트 없이 열어도 되는지 판정한다.
 * 가격이 확인 중("pending")이거나 유료("paid" / "paid-unknown")인 미보유 소재는 fail-closed로 차단한다.
 */
export function canBypassMarketPurchaseForStudio(
  priceKind: MarketCardPrice["kind"] | "pending",
  acquired: boolean,
): boolean {
  return acquired || priceKind === "free";
}
