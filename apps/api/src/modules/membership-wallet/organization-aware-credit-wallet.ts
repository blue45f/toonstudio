import { estimateCreditCost, type CreditFeatureKey } from "./credit-pricing";

/**
 * 개인 지갑과 조직 풀을 같은 예약 인터페이스로 묶는다.
 *
 * organizationId가 지정되면 조직 풀에서만 차감하고 개인 지갑으로
 * 대체하지 않는다. 조직 예약 식별자에는 접두사를 붙여 정산 때
 * 어느 지갑인지 구분한다.
 */

export const ORGANIZATION_POOL_RESERVATION_PREFIX = "organization-pool:";

export interface OrganizationAwareReserveInput {
  readonly userId: string;
  readonly feature: CreditFeatureKey;
  readonly units?: number;
  readonly idempotencyKey: string;
  readonly metadata?: Record<string, unknown>;
  readonly maxCredits?: number;
  readonly organizationId?: string;
}

export interface OrganizationAwareReservation {
  readonly id: string;
  readonly status: string;
  readonly requestedAmount?: number;
  readonly capturedAmount?: number;
}

interface PersonalWallet {
  reserveStudioCredits(
    input: Omit<OrganizationAwareReserveInput, "organizationId">,
  ): Promise<OrganizationAwareReservation>;
  captureCreditReservation(
    reservationId: string,
    actualAmount?: number,
  ): Promise<unknown>;
  releaseCreditReservation(reservationId: string): Promise<unknown>;
}

interface OrganizationPool {
  reserve(input: {
    organizationId: unknown;
    userId: string | undefined;
    amount: unknown;
    featureKey?: unknown;
    idempotencyKey: unknown;
  }): Promise<{
    id: string;
    amount: number;
    capturedAmount: number;
    status: string;
  }>;
  capture(
    reservationId: unknown,
    now?: Date,
    actualAmount?: number,
  ): Promise<{ id: string; amount: number; capturedAmount: number; status: string }>;
  release(
    reservationId: unknown,
  ): Promise<{ id: string; amount: number; capturedAmount: number; status: string }>;
}

export class OrganizationAwareCreditWallet {
  constructor(
    private readonly personal: PersonalWallet,
    private readonly pool: OrganizationPool,
  ) {}

  async reserveStudioCredits(
    input: OrganizationAwareReserveInput,
  ): Promise<OrganizationAwareReservation> {
    const { organizationId, ...personalInput } = input;
    if (!organizationId) return this.personal.reserveStudioCredits(personalInput);
    const amount = estimateCreditCost(input.feature, input.units ?? 1);
    if (input.maxCredits !== undefined && amount > input.maxCredits) {
      throw new Error("organization_pool_credit_limit_exceeded");
    }
    const reservation = await this.pool.reserve({
      organizationId,
      userId: input.userId,
      amount,
      featureKey: input.feature,
      idempotencyKey: input.idempotencyKey,
    });
    return {
      id: `${ORGANIZATION_POOL_RESERVATION_PREFIX}${reservation.id}`,
      status: reservation.status,
      requestedAmount: reservation.amount,
      capturedAmount: reservation.capturedAmount,
    };
  }

  async captureCreditReservation(
    reservationId: string,
    actualAmount?: number,
  ): Promise<unknown> {
    if (!reservationId.startsWith(ORGANIZATION_POOL_RESERVATION_PREFIX)) {
      return this.personal.captureCreditReservation(reservationId, actualAmount);
    }
    const settled = await this.pool.capture(
      reservationId.slice(ORGANIZATION_POOL_RESERVATION_PREFIX.length),
      new Date(),
      actualAmount,
    );
    return {
      id: reservationId,
      status: settled.status,
      requestedAmount: settled.amount,
      capturedAmount: settled.capturedAmount,
    };
  }

  async releaseCreditReservation(reservationId: string): Promise<unknown> {
    if (!reservationId.startsWith(ORGANIZATION_POOL_RESERVATION_PREFIX)) {
      return this.personal.releaseCreditReservation(reservationId);
    }
    const settled = await this.pool.release(
      reservationId.slice(ORGANIZATION_POOL_RESERVATION_PREFIX.length),
    );
    return {
      id: reservationId,
      status: settled.status,
      requestedAmount: settled.amount,
      capturedAmount: settled.capturedAmount,
    };
  }
}
