// 법인 견적서 장부(/api/organizations/:id/quotations) 전용 타입 + ky 헬퍼.
// 인증은 공유 클라이언트의 HttpOnly 세션 쿠키만 사용하므로 호출부는
// x-user-id나 브라우저 저장 토큰을 별도로 전달하지 않는다.
import { api } from "@/platform/api";

export type CorporateQuotationStatus =
  | "draft"
  | "issued"
  | "accepted"
  | "cancelled";

export type CorporateQuotationEffectiveStatus =
  | CorporateQuotationStatus
  | "expired";

export type CorporateQuotationItemKind =
  | "team_subscription"
  | "studio_service"
  | "institution_license"
  | "other";

export type CorporateQuotationConversionTargetType =
  | "team_subscription_charge"
  | "corporate_payment";

export interface CorporateQuotationItem {
  readonly id: string;
  readonly kind: CorporateQuotationItemKind;
  readonly kindLabel: string;
  readonly description: string;
  readonly quantity: number;
  readonly unitPriceKrw: number;
  readonly amountKrw: number;
  readonly sortOrder: number;
}

export interface CorporateQuotation {
  readonly id: string;
  readonly organizationId: string;
  readonly documentNumber: string;
  readonly status: CorporateQuotationStatus;
  readonly effectiveStatus: CorporateQuotationEffectiveStatus;
  readonly statusLabel: string;
  readonly isExpired: boolean;
  readonly totalAmountKrw: number;
  readonly supplyAmountKrw: number;
  readonly vatAmountKrw: number;
  readonly currency: string;
  readonly companyName: string;
  /** 마스킹된 사업자등록번호 (`123-45-*****`). */
  readonly businessNumberMasked: string;
  readonly representativeName: string;
  readonly address: string;
  readonly businessType: string;
  readonly businessCategory: string;
  readonly memo: string;
  readonly validUntil: string;
  readonly issuedBy: string | null;
  readonly issuedAt: string | null;
  readonly acceptedBy: string | null;
  readonly acceptedAt: string | null;
  readonly convertedToType: CorporateQuotationConversionTargetType | null;
  readonly convertedToTypeLabel: string | null;
  readonly convertedToId: string | null;
  readonly convertedBy: string | null;
  readonly convertedAt: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string;
  readonly reviewedBy: string | null;
  readonly items: readonly CorporateQuotationItem[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function formatCorporateQuotationKrw(amountKrw: number): string {
  return `${amountKrw.toLocaleString("ko-KR")}원`;
}

export function corporateQuotationStatusTone(
  status: CorporateQuotationEffectiveStatus,
): string {
  if (status === "accepted") return "border-success/30 bg-success-soft/15 text-success";
  if (status === "issued") return "border-accent/30 bg-accent-soft/15 text-accent";
  if (status === "cancelled" || status === "expired") return "border-line bg-raised text-fg-3";
  return "border-warning/35 bg-warning-soft/15 text-warning";
}

export interface CorporateQuotationItemInput {
  readonly kind: CorporateQuotationItemKind;
  readonly description: string;
  readonly quantity: number;
  readonly unitPriceKrw: number;
}

export interface CreateCorporateQuotationInput {
  readonly companyName: string;
  readonly businessNumber: string;
  readonly representativeName: string;
  readonly address: string;
  readonly businessType?: string;
  readonly businessCategory?: string;
  readonly memo?: string;
  readonly validUntil: string;
  readonly items: readonly CorporateQuotationItemInput[];
}

export type UpdateCorporateQuotationInput = CreateCorporateQuotationInput;

export interface ConvertCorporateQuotationInput {
  readonly targetType: CorporateQuotationConversionTargetType;
  readonly targetId: string;
}

function orgPath(organizationId: string, suffix: string): string {
  return `/organizations/${encodeURIComponent(organizationId)}/quotations${suffix}`;
}

export async function fetchCorporateQuotations(
  organizationId: string,
  params?: { status?: CorporateQuotationEffectiveStatus },
): Promise<{ items: readonly CorporateQuotation[] }> {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return api.get<{ items: readonly CorporateQuotation[] }>(
    orgPath(organizationId, suffix),
  );
}

export async function createCorporateQuotation(
  organizationId: string,
  input: CreateCorporateQuotationInput,
): Promise<{ quotation: CorporateQuotation }> {
  return api.post<{ quotation: CorporateQuotation }>(
    orgPath(organizationId, ""),
    input,
  );
}

export async function updateCorporateQuotation(
  organizationId: string,
  quotationId: string,
  input: UpdateCorporateQuotationInput,
): Promise<{ quotation: CorporateQuotation }> {
  return api.post<{ quotation: CorporateQuotation }>(
    orgPath(organizationId, `/${encodeURIComponent(quotationId)}/update`),
    input,
  );
}

export async function issueCorporateQuotation(
  organizationId: string,
  quotationId: string,
): Promise<{ quotation: CorporateQuotation }> {
  return api.post<{ quotation: CorporateQuotation }>(
    orgPath(organizationId, `/${encodeURIComponent(quotationId)}/issue`),
    {},
  );
}

export async function acceptCorporateQuotation(
  organizationId: string,
  quotationId: string,
): Promise<{ quotation: CorporateQuotation }> {
  return api.post<{ quotation: CorporateQuotation }>(
    orgPath(organizationId, `/${encodeURIComponent(quotationId)}/accept`),
    {},
  );
}

export async function cancelCorporateQuotation(
  organizationId: string,
  quotationId: string,
  reason: string,
): Promise<{ quotation: CorporateQuotation }> {
  return api.post<{ quotation: CorporateQuotation }>(
    orgPath(organizationId, `/${encodeURIComponent(quotationId)}/cancel`),
    { reason },
  );
}

export async function convertCorporateQuotation(
  organizationId: string,
  quotationId: string,
  input: ConvertCorporateQuotationInput,
): Promise<{ quotation: CorporateQuotation; conversionNote?: string }> {
  return api.post<{ quotation: CorporateQuotation; conversionNote?: string }>(
    orgPath(organizationId, `/${encodeURIComponent(quotationId)}/convert`),
    input,
  );
}
