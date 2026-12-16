import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import type { ProductionCommand } from "../production-collaboration.dto";

export type SingleProductionCommand = Exclude<
  ProductionCommand,
  { readonly type: "resubmit-for-review" }
>;

export interface ProductionCommandResult {
  readonly aggregate: ProductionProjectAggregate;
  readonly derived?: unknown;
}

export type PlanningRecordCommand = Extract<
  ProductionCommand,
  { readonly type: "upsert-planning-record" }
>["record"];

export type CommercialRecordCommand = Extract<
  ProductionCommand,
  { readonly type: "upsert-commercial-record" }
>["record"];
