import { Module } from "@nestjs/common";
import { MotionProductionController, MOTION_PROVIDER_CLIENT } from "./motion-production.controller";
import { MotionProviderClient } from "./motion-provider-client";
import { CreatorInferenceController, CreatorInferenceGateway } from "./creator-inference.controller";

import { dbPool } from "../../platform/database";
import { getAppConfig } from "../../server/app-config";
import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { Studio3dGenerationController } from "./studio-3d-generation.controller";
import { Studio3dGenerationService } from "./studio-3d-generation.service";
import { StudioMediaInferenceController } from "./studio-media-inference.controller";
import { StudioMediaInferenceService } from "./studio-media-inference.service";
import { studioAiAdmissionSchemaPreflightProvider } from "./studio-ai-admission-schema-preflight";
import { studioAiAdmissionRepositoryProvider } from "./studio-ai-admission.repository";
import { StudioAiComicDirectorController } from "./studio-ai-comic-director.controller";
import {
  STUDIO_AI_COMIC_DIRECTOR_REPOSITORY,
  PostgresStudioAiComicDirectorRepository,
} from "./studio-ai-comic-director.repository";
import { studioAiComicDirectorSchemaPreflightProvider } from "./studio-ai-comic-director-schema-preflight";
import { StudioAiComicDirectorService } from "./studio-ai-comic-director.service";
import { studioAiIdempotencySchemaPreflightProvider } from "./studio-ai-idempotency-schema-preflight";
import { StudioAiMonthlyCreditsController } from "./studio-ai-monthly-credits.controller";
import {
  STUDIO_AI_MONTHLY_CREDITS_BILLING_MODE_READER,
  StudioAiMonthlyCreditsService,
} from "./studio-ai-monthly-credits.service";
import {
  InMemoryStudioAiMonthlyCreditsStore,
  PostgresStudioAiMonthlyCreditsStore,
  ResilientStudioAiMonthlyCreditsStore,
  STUDIO_AI_MONTHLY_CREDITS_STORE,
  type StudioAiMonthlyCreditsSqlPool,
} from "./studio-ai-monthly-credits.store";
import { STUDIO_AI_USAGE_STORE } from "./studio-ai-usage";
import { PostgresStudioAiUsageStore } from "./studio-ai-usage.repository";
import { STUDIO_AI_PREMIUM_BUDGET_STORE } from "./studio-ai-premium-budget";
import { PostgresStudioAiPremiumBudgetStore } from "./studio-ai-premium-budget.repository";
import { MembershipWalletModule } from "../membership-wallet/membership-wallet.module";
import { MembershipWalletService } from "../membership-wallet/membership-wallet.service";
import { OrganizationAwareCreditWallet } from "../membership-wallet/organization-aware-credit-wallet";
import { OrganizationCreditPoolService } from "../membership-wallet/organization-credit-pool.service";
import { STUDIO_3D_CREDIT_REFUNDER, STUDIO_3D_CREDIT_WALLET } from "./studio-3d-credit-charge";
import { StudioCreditRefundService } from "../membership-wallet/studio-credit-refund.service";
import { STUDIO_AI_CREDIT_WALLET } from "./studio-ai-credit-charge";
import { STUDIO_AI_IMAGE_BUDGET_STORE } from "./studio-ai-image-budget";
import { PostgresStudioAiImageBudgetStore } from "./studio-ai-image-budget.repository";
import { StudioAiImageService } from "./studio-ai-image.service";
import { StudioAiController } from "./studio-ai.controller";
import {
  InMemoryStudioAiCostLedger,
  STUDIO_AI_COST_LEDGER,
} from "./studio-ai-cost-ledger";
import { StudioAiService } from "./studio-ai.service";
import { StudioAiTextFacade } from "./studio-ai-text.facade";
import { StudioCreditCascadeRouter } from "./studio-credit-cascade-router";
import { StudioCrossModelOptimizer } from "./studio-cross-model-optimizer";
import {
  StudioFreeAiResponseCache,
  StudioFreeAiWeightedScheduler,
} from "./openai-assist/studio-free-ai-weighted-scheduler";
import { StudioFreeAiZeroBillRouter } from "./studio-free-ai-zero-bill-router";
import {
  STUDIO_LORA_GPU_GUARD_CONFIG,
  StudioLoraGpuQuotaGuard,
  resolveLoraGpuGuardConfigFromEnv,
} from "./studio-lora-gpu-quota-guard";
import {
  StudioFreeAiController,
  StudioOpenAiCreativeAssistController,
} from "./studio-openai-creative-assist.controller";
import { StudioOpenAiAssistIdempotency } from "./openai-assist/studio-openai-assist-idempotency";
import { StudioOpenAiCreativeAssistService } from "./studio-openai-creative-assist.service";
import { StudioLayeredStageController } from "./studio-layered-stage.controller";
import { StudioScenarioNodeController } from "./studio-scenario-node.controller";
import { PostgresScenarioProjectRepository, STUDIO_SCENARIO_PROJECTS, type ScenarioSqlPool } from "./studio-scenario-project.repository";
import { StudioScenarioNodeService } from "./studio-scenario-node.service";
import { StudioScenarioRuntimeGateway } from "./studio-scenario-runtime-gateway";
import { StudioLayeredStageLedgerService } from "./studio-layered-stage-ledger.service";
import { PostgresLayeredStageJobRepository, STUDIO_LAYERED_STAGE_JOBS, type LayeredStageSqlPool } from "./studio-layered-stage-job.repository";
import {
  createDefaultStudioRustSidecarRuntime,
  STUDIO_RUST_SIDECAR_RUNTIME,
} from "./studio-rust-stream-sidecar-client";

@Module({
  imports: [MembershipWalletModule],
  controllers: [
    MotionProductionController,
    CreatorInferenceController,
    StudioAiController,
    StudioAiComicDirectorController,
    StudioAiMonthlyCreditsController,
    Studio3dGenerationController,
    StudioMediaInferenceController,
    StudioOpenAiCreativeAssistController,
    StudioFreeAiController,
    StudioLayeredStageController,
    StudioScenarioNodeController,
  ],
  providers: [
    { provide: MOTION_PROVIDER_CLIENT, useFactory: () => new MotionProviderClient() },
    CreatorInferenceGateway,
    {
      provide: STUDIO_AI_CREDIT_WALLET,
      useFactory: (
        personal: MembershipWalletService,
        pool: OrganizationCreditPoolService,
      ) => new OrganizationAwareCreditWallet(personal, pool),
      inject: [MembershipWalletService, OrganizationCreditPoolService],
    },
    {
      provide: STUDIO_3D_CREDIT_WALLET,
      useFactory: (
        personal: MembershipWalletService,
        pool: OrganizationCreditPoolService,
      ) => new OrganizationAwareCreditWallet(personal, pool),
      inject: [MembershipWalletService, OrganizationCreditPoolService],
    },
    {
      provide: STUDIO_3D_CREDIT_REFUNDER,
      useExisting: StudioCreditRefundService,
    },
    studioAiAdmissionRepositoryProvider,
    studioAiAdmissionSchemaPreflightProvider,
    studioAiIdempotencySchemaPreflightProvider,
    studioAiComicDirectorSchemaPreflightProvider,
    StudioAiService,
    StudioAiTextFacade,
    StudioAiImageService,
    StudioAiComicDirectorService,
    StudioAiMonthlyCreditsService,
    Studio3dGenerationService,
    StudioMediaInferenceService,
    StudioCreditCascadeRouter,
    StudioCrossModelOptimizer,
    StudioFreeAiZeroBillRouter,
    StudioFreeAiWeightedScheduler,
    StudioFreeAiResponseCache,
    AdminMutationGuard,
    {
      provide: STUDIO_AI_COST_LEDGER,
      useFactory: () => new InMemoryStudioAiCostLedger(),
    },
    {
      provide: STUDIO_LORA_GPU_GUARD_CONFIG,
      useFactory: () => resolveLoraGpuGuardConfigFromEnv(process.env),
    },
    StudioLoraGpuQuotaGuard,
    StudioOpenAiAssistIdempotency,
    StudioOpenAiCreativeAssistService,
    StudioLayeredStageLedgerService,
    StudioScenarioRuntimeGateway,
    StudioScenarioNodeService,
    { provide: STUDIO_SCENARIO_PROJECTS, useFactory: () => new PostgresScenarioProjectRepository(dbPool as unknown as ScenarioSqlPool) },
    {
      provide: STUDIO_LAYERED_STAGE_JOBS,
      useFactory: () => new PostgresLayeredStageJobRepository(dbPool as unknown as LayeredStageSqlPool),
    },
    {
      provide: STUDIO_AI_MONTHLY_CREDITS_BILLING_MODE_READER,
      useValue: async () => (await getAppConfig()).billingMode,
    },
    {
      provide: STUDIO_AI_MONTHLY_CREDITS_STORE,
      useFactory: () =>
        new ResilientStudioAiMonthlyCreditsStore(
          new PostgresStudioAiMonthlyCreditsStore(
            dbPool as unknown as StudioAiMonthlyCreditsSqlPool,
          ),
          new InMemoryStudioAiMonthlyCreditsStore(),
        ),
    },
    {
      provide: STUDIO_AI_COMIC_DIRECTOR_REPOSITORY,
      useFactory: () => new PostgresStudioAiComicDirectorRepository(),
    },
    {
      provide: STUDIO_AI_USAGE_STORE,
      useFactory: () => new PostgresStudioAiUsageStore(),
    },
    {
      provide: STUDIO_AI_PREMIUM_BUDGET_STORE,
      useFactory: () => new PostgresStudioAiPremiumBudgetStore(),
    },
    {
      provide: STUDIO_AI_IMAGE_BUDGET_STORE,
      useFactory: () => new PostgresStudioAiImageBudgetStore(),
    },
    {
      provide: STUDIO_RUST_SIDECAR_RUNTIME,
      useFactory: createDefaultStudioRustSidecarRuntime,
    },
  ],
  exports: [
    StudioAiTextFacade,
    STUDIO_AI_COST_LEDGER,
    StudioCreditCascadeRouter,
    StudioCrossModelOptimizer,
    StudioLayeredStageLedgerService,
    StudioScenarioRuntimeGateway,
    StudioScenarioNodeService,
  ],
})
export class StudioAiModule {}

