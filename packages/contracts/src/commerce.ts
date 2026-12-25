import { z } from "zod";

export const COMMERCE_PAYMENT_METHODS = Object.freeze([
  "card",
  "apple_pay",
  "samsung_pay",
  "naver_pay",
  "kakao_pay",
  "toss_pay",
  "bank_transfer",
  "virtual_account",
  "mobile",
] as const);

export type CommercePaymentMethod = (typeof COMMERCE_PAYMENT_METHODS)[number];
export type CommerceOperationMode = "free" | "paid";
export const COMMERCE_PROVIDERS = Object.freeze(["toss", "mock", "studio_credit"] as const);
export type CommerceProvider = (typeof COMMERCE_PROVIDERS)[number];
export const COMMERCE_PROVIDER_MODES = Object.freeze(["test", "live", "mock"] as const);
export type CommerceProviderMode = (typeof COMMERCE_PROVIDER_MODES)[number];
export type CommerceProductType = "market-resource";

export const COMMERCE_ORDER_STATUSES = Object.freeze([
  "READY",
  "IN_PROGRESS",
  "WAITING_FOR_DEPOSIT",
  "DONE",
  "CANCELED",
  "PARTIAL_CANCELED",
  "ABORTED",
  "EXPIRED",
] as const);

export type CommerceOrderStatus = (typeof COMMERCE_ORDER_STATUSES)[number];

export const CommerceProviderSchema = z.enum(COMMERCE_PROVIDERS);
export const CommerceProviderModeSchema = z.enum(COMMERCE_PROVIDER_MODES);
export const CommerceOrderStatusSchema = z.enum(COMMERCE_ORDER_STATUSES);

export const DEFAULT_COMMERCE_FREE_POLICY_NOTICE =
  "현재 사이트는 무료 운영 모드예요. 서비스 이용료는 받지 않으며, 마켓 리소스의 GPL·CC·ToonStudio 등 개별 라이선스 조건은 각 리소스 표기를 따라요.";
export const DEFAULT_COMMERCE_PAID_POLICY_NOTICE =
  "현재 사이트는 유료 운영 모드예요. 유료 마켓 리소스는 결제 후 계정 이용 권한이 부여되며, 결제 여부와 별개로 각 리소스의 라이선스·출처 조건은 계속 적용돼요.";
export const DEFAULT_COMMERCE_TERMS_VERSION = "commerce-2026-09-18";
export const DEFAULT_MARKET_PRICE_KRW = 4_900;

export interface CommercePublicConfig {
  operationMode: CommerceOperationMode;
  provider: CommerceProvider;
  providerMode: CommerceProviderMode | null;
  checkoutEnabled: boolean;
  disabledReason: string | null;
  clientKey: string | null;
  currency: "KRW";
  paymentMethods: readonly CommercePaymentMethod[];
  defaultMarketPriceKrw: number;
  policyNotice: string;
  termsVersion: string;
}

export interface MarketplaceCommerceQuote {
  resourceId: string;
  productId: string;
  productType: "market-resource";
  productName: string;
  operationMode: CommerceOperationMode;
  checkoutRequired: boolean;
  alreadyEntitled: boolean;
  amount: number;
  currency: "KRW";
  provider: CommerceProvider;
  providerMode: CommerceProviderMode | null;
  checkoutEnabled: boolean;
  disabledReason: string | null;
  paymentMethods: readonly CommercePaymentMethod[];
  policyNotice: string;
}

export const CommerceOrderPublicEntrySchema = z.object({
  orderId: z.string().min(1),
  productType: z.literal("market-resource"),
  productId: z.string().min(1),
  resourceId: z.string().min(1).optional(),
  productName: z.string(),
  amount: z.number().int().min(0),
  balanceAmount: z.number().int().min(0),
  currency: z.literal("KRW"),
  provider: CommerceProviderSchema,
  providerMode: CommerceProviderModeSchema,
  status: CommerceOrderStatusSchema,
  method: z.string(),
  receiptUrl: z.string(),
  createdAt: z.string().optional(),
  approvedAt: z.string().nullable(),
  paidAt: z.string().nullable().optional(),
  canceledAt: z.string().nullable(),
  creditAmount: z.number().int().min(0).optional(),
  refundedCredits: z.number().int().min(0).optional(),
  cancelable: z.boolean().optional(),
});

export interface CommerceOrderPublicEntry {
  orderId: string;
  productType: CommerceProductType;
  productId: string;
  resourceId?: string;
  productName: string;
  amount: number;
  balanceAmount: number;
  currency: "KRW";
  provider: CommerceProvider;
  providerMode: CommerceProviderMode;
  status: CommerceOrderStatus;
  method: string;
  receiptUrl: string;
  createdAt?: string;
  approvedAt: string | null;
  paidAt?: string | null;
  canceledAt: string | null;
  creditAmount?: number;
  refundedCredits?: number;
  cancelable?: boolean;
}

export const CommerceOrderReceiptSchema = z.object({
  orderId: z.string().min(1),
  orderName: z.string().min(1),
  productType: z.literal("market-resource"),
  productId: z.string().min(1),
  resourceId: z.string().min(1).optional(),
  resourceTitle: z.string().min(1),
  provider: CommerceProviderSchema,
  providerMode: CommerceProviderModeSchema.optional(),
  status: CommerceOrderStatusSchema,
  method: z.string().optional(),
  currency: z.literal("KRW"),
  totalAmount: z.number().int().min(0),
  balanceAmount: z.number().int().min(0),
  creditAmount: z.number().int().min(0).optional(),
  refundedCredits: z.number().int().min(0).optional(),
  approvedAt: z.string().nullable(),
  canceledAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
  providerReceiptUrl: z.string().optional(),
  issuedAt: z.string().min(1),
});

export type CommerceOrderReceipt = z.infer<typeof CommerceOrderReceiptSchema>;

export function isCommerceOrderStatus(value: unknown): value is CommerceOrderStatus {
  return typeof value === "string"
    && (COMMERCE_ORDER_STATUSES as readonly string[]).includes(value);
}

export function normalizeCommercePaymentMethods(
  value: unknown,
): CommercePaymentMethod[] {
  if (!Array.isArray(value)) return [...COMMERCE_PAYMENT_METHODS];
  const allowed = new Set<string>(COMMERCE_PAYMENT_METHODS);
  return [...new Set(
    value.filter((entry): entry is CommercePaymentMethod =>
      typeof entry === "string" && allowed.has(entry),
    ),
  )];
}
