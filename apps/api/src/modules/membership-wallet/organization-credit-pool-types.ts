/**
 * organization-credit-pool-types.ts — 조직 풀 지갑 서비스의 행·주입 타입.
 */
import { BadRequestException, HttpException } from "@nestjs/common";

import type { OrganizationCreditReservationStatus } from "@toonstudio/contracts/organization-credit-pool";
import { boundedText } from "./membership-wallet-service-helpers";

export const ORGANIZATION_CREDIT_POOL_DB = Symbol("ORGANIZATION_CREDIT_POOL_DB");
export const ORGANIZATION_CREDIT_POOL_ADMIN_VERIFIER = Symbol(
  "ORGANIZATION_CREDIT_POOL_ADMIN_VERIFIER",
);

export type OrganizationRole = "owner" | "admin" | "manager" | "member" | "guest";

interface QueryResult<T> {
  readonly rows: T[];
  readonly rowCount: number | null;
}
export interface Queryable {
  query<T>(text: string, params?: readonly unknown[]): Promise<QueryResult<T>>;
}
export interface PoolLike extends Queryable {
  connect(): Promise<Queryable & { release(): void }>;
}

export interface AccountRow {
  available_amount: string | number;
  reserved_amount: string | number;
  lifetime_granted: string | number;
  lifetime_spent: string | number;
}
export interface ReservationRow {
  id: string;
  organization_id: string;
  user_id: string | null;
  amount: string | number;
  captured_amount: string | number;
  status: OrganizationCreditReservationStatus;
  feature_key: string;
  expires_at: Date | string;
}

export interface OrganizationCreditReservation {
  readonly id: string;
  readonly organizationId: string;
  readonly userId: string | null;
  readonly amount: number;
  readonly capturedAmount: number;
  readonly status: OrganizationCreditReservationStatus;
}

export function poolError(status: number, code: string, message: string): HttpException {
  return new HttpException({ code, message }, status);
}

export function requiredId(value: unknown, label: string): string {
  const id = boundedText(value, 200);
  if (!id) throw new BadRequestException(`${label} 값이 올바르지 않아요.`);
  return id;
}


export interface OrganizationCreditAccountState {
  available: number;
  reserved: number;
  lifetimeGranted: number;
  lifetimeSpent: number;
}
