import { CREATOR_ROLE_MAX_PROJECT_PREFERENCES } from "./constants";
import { CREATOR_ROLE_DEFINITIONS, CREATOR_SPECIALTY_DEFINITIONS, CREATOR_USAGE_PURPOSE_DEFINITIONS } from "./definitions";
import { creatorRoleSelection, normalizeCreatorRoleProfile, normalizeProjectKey } from "./normalization";

import type { CreatorProjectRolePreference, CreatorRoleId, CreatorRoleLens, CreatorRoleNotificationLevel, CreatorRoleOnboarding, CreatorRoleOperationalLens, CreatorRoleProfile, CreatorRoleDefinition, CreatorSpecialtyDefinition, CreatorSpecialtyId, CreatorUsagePurposeDefinition, CreatorUsagePurposeId, PublicCreatorRoleProfile } from "./constants";

export function creatorRoleDefinition(
  role: CreatorRoleId | null | undefined,
): CreatorRoleDefinition | null {
  if (!role) return null;
  return CREATOR_ROLE_DEFINITIONS.find((entry) => entry.id === role) ?? null;
}

export function creatorSpecialtyDefinition(
  specialty: CreatorSpecialtyId | null | undefined,
): CreatorSpecialtyDefinition | null {
  if (!specialty) return null;
  return (
    CREATOR_SPECIALTY_DEFINITIONS.find((entry) => entry.id === specialty) ??
    null
  );
}

export function creatorUsagePurposeDefinition(
  purpose: CreatorUsagePurposeId | null | undefined,
): CreatorUsagePurposeDefinition | null {
  if (!purpose) return null;
  return (
    CREATOR_USAGE_PURPOSE_DEFINITIONS.find((entry) => entry.id === purpose) ??
    null
  );
}

export function creatorProjectRolePreference(
  profile: CreatorRoleProfile,
  projectKey: string | null | undefined,
): CreatorProjectRolePreference | null {
  const normalizedProjectKey = normalizeProjectKey(projectKey);
  if (!normalizedProjectKey) return null;
  return (
    profile.projectRolePreferences.find(
      (preference) => preference.projectKey === normalizedProjectKey,
    ) ?? null
  );
}

export function resolveCreatorActiveRole(
  profile: CreatorRoleProfile,
  projectKey?: string | null,
): CreatorRoleId | null {
  return (
    creatorProjectRolePreference(profile, projectKey)?.activeRole ??
    profile.activeRole ??
    profile.primaryRole
  );
}

export function withCreatorProjectPreference(
  profile: CreatorRoleProfile,
  projectKey: string,
  patch: Partial<
    Pick<
      CreatorProjectRolePreference,
      "activeRole" | "notificationLevel" | "workspacePresetId"
    >
  >,
  updatedAt: string | null = new Date().toISOString(),
): CreatorRoleProfile {
  const normalizedProjectKey = normalizeProjectKey(projectKey);
  if (!normalizedProjectKey) return profile;
  const selected = new Set(creatorRoleSelection(profile));
  const current = creatorProjectRolePreference(profile, normalizedProjectKey);
  const activeRole =
    patch.activeRole ??
    current?.activeRole ??
    resolveCreatorActiveRole(profile);
  if (!activeRole || !selected.has(activeRole)) return profile;
  const notificationLevel =
    patch.notificationLevel === undefined
      ? (current?.notificationLevel ?? null)
      : patch.notificationLevel;
  const workspacePresetId =
    patch.workspacePresetId === undefined
      ? (current?.workspacePresetId ?? null)
      : patch.workspacePresetId;
  return normalizeCreatorRoleProfile({
    ...profile,
    projectRolePreferences: [
      {
        projectKey: normalizedProjectKey,
        activeRole,
        notificationLevel,
        workspacePresetId,
        updatedAt,
      },
      ...profile.projectRolePreferences.filter(
        (preference) => preference.projectKey !== normalizedProjectKey,
      ),
    ].slice(0, CREATOR_ROLE_MAX_PROJECT_PREFERENCES),
  });
}

export function withCreatorProjectRolePreference(
  profile: CreatorRoleProfile,
  projectKey: string,
  activeRole: CreatorRoleId,
  updatedAt: string | null = new Date().toISOString(),
): CreatorRoleProfile {
  return withCreatorProjectPreference(
    profile,
    projectKey,
    { activeRole },
    updatedAt,
  );
}

export function withCreatorProjectNotificationPreference(
  profile: CreatorRoleProfile,
  projectKey: string,
  notificationLevel: CreatorRoleNotificationLevel | null,
  updatedAt: string | null = new Date().toISOString(),
): CreatorRoleProfile {
  return withCreatorProjectPreference(
    profile,
    projectKey,
    { notificationLevel },
    updatedAt,
  );
}

export function resolveCreatorNotificationLevel(
  profile: CreatorRoleProfile,
  projectKey?: string | null,
): CreatorRoleNotificationLevel {
  return (
    creatorProjectRolePreference(profile, projectKey)?.notificationLevel ??
    profile.defaultNotificationLevel
  );
}

export function creatorRoleAlias(
  profile:
    | Pick<CreatorRoleProfile, "roleAliases">
    | Pick<PublicCreatorRoleProfile, "roleAliases">,
  role: CreatorRoleId | null | undefined,
): string | null {
  if (!role) return null;
  return (
    profile.roleAliases.find((entry) => entry.role === role)?.label ?? null
  );
}

export function withCreatorRoleOnboarding(
  profile: CreatorRoleProfile,
  patch: Partial<CreatorRoleOnboarding>,
  updatedAt: string = new Date().toISOString(),
): CreatorRoleProfile {
  return normalizeCreatorRoleProfile({
    ...profile,
    onboarding: {
      ...profile.onboarding,
      ...patch,
      updatedAt,
    },
  });
}

export function creatorRoleLens(
  role: CreatorRoleId | null | undefined,
): CreatorRoleLens {
  return creatorRoleDefinition(role)?.lens ?? "producer";
}

export function creatorRoleOperationalLens(
  role: CreatorRoleId | null | undefined,
): CreatorRoleOperationalLens {
  switch (role) {
    case "story":
    case "adaptation":
    case "associate-writer":
    case "educator":
      return "story";
    case "planner":
      return "planning";
    case "storyboard":
      return "storyboard";
    case "associate-artist":
    case "line-art":
    case "character":
    case "assistant":
    case "line-assistant":
      return "drawing";
    case "background":
    case "three-d":
    case "background-assistant":
      return "background";
    case "color":
    case "flat-color-assistant":
    case "shading-assistant":
    case "effect-assistant":
      return "color-finishing";
    case "lettering":
    case "lettering-assistant":
    case "localization":
      return "lettering";
    case "editor":
    case "reviewer":
      return "review";
    case "creator":
    case "producer":
    default:
      return "production";
  }
}

export function recommendedCreatorSpecialties(
  roles: readonly CreatorRoleId[],
): readonly CreatorSpecialtyId[] {
  const result: CreatorSpecialtyId[] = [];
  const seen = new Set<CreatorSpecialtyId>();
  for (const role of roles) {
    for (const specialty of creatorRoleDefinition(role)
      ?.recommendedSpecialties ?? []) {
      if (!seen.has(specialty)) {
        seen.add(specialty);
        result.push(specialty);
      }
    }
  }
  return result;
}
