import type { DatabaseRuntimeRoleMode } from "../../config/database-role-mode";

import {
  CAPABILITY_REQUIRED_RELATIONS,
  REQUIRED_DATABASE_RELATIONS,
  type CapabilitySchemaReadiness,
  type SchemaCatalogRow,
} from "./health-readiness-inventory";
import { containsEvery } from "./health-readiness-query";
import { roleSeparationAclReady } from "./health-readiness-role-separation";

export function isFullSchemaCatalogReady(
  state: SchemaCatalogRow | undefined,
  roleMode: DatabaseRuntimeRoleMode,
): boolean {
  if (!state) return false;
  return (
    containsEvery(state.relationNames, REQUIRED_DATABASE_RELATIONS) &&
    state.adminColumnsReady === true &&
    state.authUserColumnsReady === true &&
    state.authUserConstraintsReady === true &&
    state.authUserStatusIndexReady === true &&
    state.authAccountColumnsReady === true &&
    state.authAccountConstraintsReady === true &&
    state.authAccountUserIndexReady === true &&
    state.authRuntimeDmlReady === true &&
    state.personalCloudConnectionAclReady === true &&
    roleSeparationAclReady(state, roleMode) &&
    state.marketplaceResourceLifecycleTriggerReady === true &&
    state.marketplaceResourceTimestampPrecisionReady === true &&
    state.marketplaceCloudLibraryTriggerReady === true &&
    state.marketplacePackageModerationTriggerReady === true &&
    state.marketplaceSearchGenerated === true &&
    state.marketplaceSearchIndexReady === true &&
    state.marketplaceTagIndexReady === true &&
    state.commentActivityReanchorReady === true &&
    state.commentMutationReanchorReady === true &&
    state.commentMutationMessageNullable === true &&
    state.commentVisibilityReady === true &&
    state.trigramExtensionReady === true
  );
}

export function evaluateCapabilitySchemaReadiness(
  state: SchemaCatalogRow | undefined,
  roleMode: DatabaseRuntimeRoleMode,
): CapabilitySchemaReadiness {
  if (!state) {
    return {
      authSession: false,
      communityRead: false,
      communityWrite: false,
      marketplaceRead: false,
      studioProjectRead: false,
      studioCloudSave: false,
      realtimeCollaboration: false,
      publishing: false,
      serverAi: false,
    };
  }
  const presentRelations = new Set(state.relationNames ?? []);
  const hasAll = (required: readonly string[]): boolean =>
    required.every((relation) => presentRelations.has(relation));
  const authInvariantsReady =
    state.authUserColumnsReady === true &&
    state.authUserConstraintsReady === true &&
    state.authUserStatusIndexReady === true &&
    state.authAccountColumnsReady === true &&
    state.authAccountConstraintsReady === true &&
    state.authAccountUserIndexReady === true &&
    state.authRuntimeDmlReady === true;
  const communityCommentInvariantsReady =
    state.commentActivityReanchorReady === true &&
    state.commentMutationReanchorReady === true &&
    state.commentMutationMessageNullable === true &&
    state.commentVisibilityReady === true;
  const marketplaceInvariantsReady =
    roleSeparationAclReady(state, roleMode) &&
    state.marketplaceResourceLifecycleTriggerReady === true &&
    state.marketplaceResourceTimestampPrecisionReady === true &&
    state.marketplaceCloudLibraryTriggerReady === true &&
    state.marketplacePackageModerationTriggerReady === true &&
    state.marketplaceSearchGenerated === true &&
    state.marketplaceSearchIndexReady === true &&
    state.marketplaceTagIndexReady === true &&
    state.trigramExtensionReady === true;

  return {
    authSession:
      authInvariantsReady && hasAll(CAPABILITY_REQUIRED_RELATIONS.authSession),
    communityRead:
      communityCommentInvariantsReady &&
      hasAll(CAPABILITY_REQUIRED_RELATIONS.communityRead),
    communityWrite:
      communityCommentInvariantsReady &&
      hasAll(CAPABILITY_REQUIRED_RELATIONS.communityWrite),
    marketplaceRead:
      marketplaceInvariantsReady &&
      hasAll(CAPABILITY_REQUIRED_RELATIONS.marketplaceRead),
    studioProjectRead: hasAll(CAPABILITY_REQUIRED_RELATIONS.studioProjectRead),
    studioCloudSave: hasAll(CAPABILITY_REQUIRED_RELATIONS.studioCloudSave),
    realtimeCollaboration: hasAll(
      CAPABILITY_REQUIRED_RELATIONS.realtimeCollaboration,
    ),
    publishing: hasAll(CAPABILITY_REQUIRED_RELATIONS.publishing),
    serverAi: hasAll(CAPABILITY_REQUIRED_RELATIONS.serverAi),
  };
}
