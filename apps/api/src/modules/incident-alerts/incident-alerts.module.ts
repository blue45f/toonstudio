import { Module } from "@nestjs/common";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { HealthModule } from "../health/health.module";
import {
  resolveIncidentAlertsConfig,
  type IncidentAlertsConfig,
} from "./incident-alerts.config";
import { IncidentAlertsController } from "./incident-alerts.controller";
import { resolveIncidentAlertSender } from "./incident-alerts.sender";
import {
  INCIDENT_ALERTS_STORE,
  PostgresIncidentAlertsStore,
} from "./incident-alerts.store";
import {
  INCIDENT_ALERTS_CONFIG,
  INCIDENT_ALERT_SENDER,
  IncidentAlertsService,
} from "./incident-alerts.service";

@Module({
  imports: [HealthModule],
  controllers: [IncidentAlertsController],
  providers: [
    AdminMutationGuard,
    {
      provide: INCIDENT_ALERTS_CONFIG,
      useFactory: () => resolveIncidentAlertsConfig(),
    },
    {
      provide: INCIDENT_ALERT_SENDER,
      useFactory: (config: IncidentAlertsConfig) =>
        resolveIncidentAlertSender(config),
      inject: [INCIDENT_ALERTS_CONFIG],
    },
    {
      provide: INCIDENT_ALERTS_STORE,
      useClass: PostgresIncidentAlertsStore,
    },
    IncidentAlertsService,
  ],
  exports: [IncidentAlertsService],
})
export class IncidentAlertsModule {}
