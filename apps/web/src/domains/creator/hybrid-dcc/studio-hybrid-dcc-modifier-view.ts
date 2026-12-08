import type {
  StudioHybridDccModifierStackView,
  StudioHybridDccModifierView,
} from "./StudioHybridDccModifierInspector";
import { friendlyHybridDccAssetName } from "./studio-hybrid-dcc-asset-label";
import type { StudioHybridDccWorkspace } from "./studio-hybrid-dcc-workspace";

type HybridDccRecord = StudioHybridDccWorkspace["session"]["state"]["geometry"]["records"][string];

export function buildStudioHybridDccModifierStackView(
  activeRecord: HybridDccRecord | null,
  authorityRecords: readonly HybridDccRecord[],
  bt: (ko: string, en: string) => string,
): StudioHybridDccModifierStackView {
  return {
    modifiers: activeRecord
      ? activeRecord.modifierStack.modifiers.map((m): StudioHybridDccModifierView => {
          switch (m.kind) {
            case "mirror":
              return { id: m.id, kind: m.kind, enabled: m.enabled, axis: m.axis, merge: m.merge, mergeThreshold: m.mergeThreshold, bisect: m.bisect, clip: m.clip };
            case "array":
              return { id: m.id, kind: m.kind, enabled: m.enabled, count: m.count, offset: m.offset, mode: m.mode, radialAngleRad: m.radialAngleRad, realizeInstances: m.realizeInstances, useConstantOffset: m.useConstantOffset, useRelativeOffset: m.useRelativeOffset, relativeOffset: m.relativeOffset };
            case "boolean":
              return {
                id: m.id, kind: m.kind, enabled: m.enabled, operation: m.operation, operandId: m.operandAssetId ?? null,
                operandOptions: authorityRecords.filter(({ assetId }) => assetId !== activeRecord.assetId)
                  .map(({ assetId }, index) => ({ id: assetId, label: `${friendlyHybridDccAssetName(bt, assetId, index)} · ${assetId}` })),
              };
            case "solidify":
              return { id: m.id, kind: m.kind, enabled: m.enabled, thickness: m.thickness, evenThickness: m.evenThickness, rim: m.rim, offset: m.offset };
            case "bevel":
              return { id: m.id, kind: m.kind, enabled: m.enabled, amount: m.amount, segments: m.segments, angleLimitRad: m.angleLimitRad, weightInfluence: m.weightInfluence };
            case "subdivision":
              return { id: m.id, kind: m.kind, enabled: m.enabled, levels: m.levels, smooth: m.smooth };
            case "weld":
              return { id: m.id, kind: m.kind, enabled: m.enabled, quantum: m.quantum };
            case "decimate":
              return { id: m.id, kind: m.kind, enabled: m.enabled, ratio: m.ratio };
            case "simple-deform":
              return { id: m.id, kind: m.kind, enabled: m.enabled, mode: m.mode, axis: m.axis, angleRad: m.angleRad, factor: m.factor };
          }
        })
      : [],
  };
}
