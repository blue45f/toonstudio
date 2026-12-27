import {
  createEmptyProductionWorkspace as createRuntimeProductionWorkspace,
  type ProductionWorkspace,
} from "./studio-production-workspace-runtime";

export {
  MAX_PRODUCTION_VERSION_SNAPSHOTS, STUDIO_PRODUCTION_AUTHORITY_FIELDS, STUDIO_PRODUCTION_HANDOFF_STATUSES,
  STUDIO_PRODUCTION_HIERARCHY_KINDS, STUDIO_PRODUCTION_INVALIDATION_TYPE, STUDIO_PRODUCTION_NAMESPACE,
  STUDIO_PRODUCTION_PRIORITIES, STUDIO_PRODUCTION_ROLES, STUDIO_PRODUCTION_STAGES,
  STUDIO_PRODUCTION_WORKSPACE_MODES, STUDIO_PRODUCTION_WORKSPACE_VERSION, StudioProductionWorkspaceError,
  buildProductionVersionSnapshot, commitStudioProductionWorkspace, createDemoProductionWorkspace,
  createStudioProductionClientId, createStudioProductionWorkspaceInvalidation,
  createStudioProductionWorkspaceRepository, isStudioProductionScopeKey, isValidProductionHierarchyParent,
  loadStudioProductionWorkspace, parseProductionWorkspace, parseStudioProductionWorkspaceInvalidation,
  prependProductionVersionSnapshot, productionWorkspaceHasContent, projectProductionWorkspaceMutation,
  resolveStudioProductionWorkspaceMode, serializeProductionWorkspace, studioProductionWorkspaceCapabilities,
  studioProductionWorkspaceModeLabel,
} from "./studio-production-workspace-runtime";
export type {
  ProductionAuthorityField, ProductionHandoffBrief, ProductionHandoffStatus, ProductionHierarchyKind,
  ProductionHierarchyNode, ProductionPitchSlide, ProductionPriority, ProductionReviewIssue,
  ProductionReviewSeverity, ProductionReviewStatus, ProductionRole, ProductionRoleAssignment,
  ProductionStage, ProductionTask, ProductionTaskStatus, ProductionVersionSnapshot, ProductionWorkspace,
  StudioProductionWorkspaceCapabilities, StudioProductionWorkspaceErrorCode,
  StudioProductionWorkspaceInvalidation, StudioProductionWorkspaceLock, StudioProductionWorkspaceMode,
  StudioProductionWorkspaceRepository, StudioProductionWorkspaceRepositoryOptions,
} from "./studio-production-workspace-runtime";

function productionWorkspaceTitle(scopeKey: string): string {
  if (scopeKey === "draft") return "새 웹툰 제작 프로젝트";
  const separator = scopeKey.indexOf(":");
  if (separator < 0) return scopeKey;
  const kind = scopeKey.slice(0, separator);
  const identity = scopeKey.slice(separator + 1);
  return `${kind} ${identity} 제작 운영`;
}

/**
 * Public workspace factory.
 *
 * A Work/Remix identity is opaque and may itself contain colons. Splitting with
 * `String#split(":", 2)` truncates that suffix and can make two valid scopes
 * render the same title. Keep the complete substring after the first separator.
 */
export function createEmptyProductionWorkspace(
  scopeKey: string,
  now = "1970-01-01T00:00:00.000Z",
): ProductionWorkspace {
  const workspace = createRuntimeProductionWorkspace(scopeKey, now);
  return scopeKey === "draft"
    ? workspace
    : { ...workspace, title: productionWorkspaceTitle(scopeKey) };
}
