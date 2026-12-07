import {
  DynamicModule,
  Inject,
  Injectable,
  Module,
  Optional,
} from "@nestjs/common";

import type {
  FederatedDataPlaneRoutingPlan,
  FederatedDataPlaneRoutingRequest,
} from "./federated-data-plane.contract";
import {
  FederatedDataPlaneCircuitBreaker,
  FederatedDataPlaneFailoverCoordinator,
  type FederatedFailoverExecuteOptions,
  type FederatedFailoverExecutionResult,
  type FederatedReadExecutionContext,
} from "./federated-data-plane-failover";
import {
  FederatedDataPlaneRouter,
  resolveFederatedDataPlaneRouter,
} from "./federated-data-plane-routing";

export const FEDERATED_DATA_PLANE_ROUTER = Symbol(
  "FEDERATED_DATA_PLANE_ROUTER",
);

export const FEDERATED_DATA_PLANE_FAILOVER = Symbol(
  "FEDERATED_DATA_PLANE_FAILOVER",
);

@Injectable()
export class FederatedDataPlaneService {
  private readonly failoverCoordinator: FederatedDataPlaneFailoverCoordinator;

  constructor(
    @Inject(FEDERATED_DATA_PLANE_ROUTER)
    private readonly router: FederatedDataPlaneRouter | null,
    @Optional()
    @Inject(FEDERATED_DATA_PLANE_FAILOVER)
    circuitBreaker?: FederatedDataPlaneCircuitBreaker,
  ) {
    this.failoverCoordinator = new FederatedDataPlaneFailoverCoordinator({
      router,
      circuitBreaker,
    });
  }

  isEnabled(): boolean {
    return this.router !== null;
  }

  plan(
    request: FederatedDataPlaneRoutingRequest,
  ): Promise<FederatedDataPlaneRoutingPlan> | null {
    return this.router?.plan(request) ?? null;
  }

  executeWithFailover<T>(
    request: FederatedDataPlaneRoutingRequest,
    executeOnTarget: (
      target: NonNullable<
        Extract<FederatedDataPlaneRoutingPlan, { outcome: "selected" }>["primary"]
      >,
      context: FederatedReadExecutionContext,
    ) => Promise<T>,
    options: FederatedFailoverExecuteOptions<T> = {},
  ): Promise<FederatedFailoverExecutionResult<T>> {
    return this.failoverCoordinator.executeWithFailover(
      request,
      executeOnTarget,
      options,
    );
  }

  getCircuitBreaker(): FederatedDataPlaneCircuitBreaker {
    return this.failoverCoordinator.circuitBreaker;
  }
}

@Module({})
export class FederatedDataPlaneModule {}

export function createFederatedDataPlaneDynamicModule(
  environment: Readonly<Record<string, string | undefined>>,
  now: () => number = Date.now,
): DynamicModule {
  const router = resolveFederatedDataPlaneRouter(environment, now);
  return {
    module: FederatedDataPlaneModule,
    providers: [
      {
        provide: FEDERATED_DATA_PLANE_ROUTER,
        useValue: router,
      },
      {
        provide: FEDERATED_DATA_PLANE_FAILOVER,
        useFactory: () => new FederatedDataPlaneCircuitBreaker(),
      },
      FederatedDataPlaneService,
    ],
    exports: [FEDERATED_DATA_PLANE_FAILOVER, FederatedDataPlaneService],
  };
}
