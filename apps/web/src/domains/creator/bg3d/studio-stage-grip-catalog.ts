import { LEATHER_SATCHEL } from "../contracts/studio-bg3d-attributed-props";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { stageGripShape } from "./studio-stage-grip-shapes";
import { STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { TABLE_PROP_MODELS } from "./studio-stage-table-props";

const satchel = TABLE_PROP_MODELS["ceramic-courier"].entry;
const entries: readonly StudioStageActorCatalogEntry[] = [...STUDIO_STAGE_VERIFIED_PROP_PACK, satchel];

/** 공급자별 계약을 섞지 않고, 검증된 손 소품만 가져오기·재배치·분리에서 함께 쓴다. */
export const STAGE_GRIP_CATALOG = Object.freeze(entries.flatMap(entry => {
  const shape = stageGripShape(entry.id);
  if (!shape || entry.kind !== "stage-prop") return [];
  const hash = "sha256:" + entry.sha256;
  if (shape.kind === "satchel" && (
    entry !== satchel || entry.id !== LEATHER_SATCHEL.id || hash !== LEATHER_SATCHEL.sha256
    || entry.byteLength !== LEATHER_SATCHEL.byteSize || entry.rightsLicenseTier !== LEATHER_SATCHEL.provenance.license
    || entry.attribution !== LEATHER_SATCHEL.provenance.attribution
  )) return [];
  return [Object.freeze({ ...shape, entry, hash })];
}));
