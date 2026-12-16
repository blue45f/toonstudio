import {
  CREATOR_COLLABORATION_STATUSES,
  CREATOR_EXPERIENCE_LEVELS,
  CREATOR_ROLE_ALIAS_MAX_LENGTH,
  CREATOR_ROLE_AVAILABILITY_NOTE_MAX_LENGTH,
  CREATOR_ROLE_IDS,
  CREATOR_ROLE_LEGACY_PROFILE_VERSION,
  CREATOR_ROLE_MAX_ALIASES,
  CREATOR_ROLE_MAX_PROJECT_PREFERENCES,
  CREATOR_ROLE_MAX_SECONDARY,
  CREATOR_ROLE_MAX_SPECIALTIES,
  CREATOR_ROLE_NOTIFICATION_LEVELS,
  CREATOR_ROLE_ONBOARDING_STATUSES,
  CREATOR_ROLE_PROFILE_VERSION,
  CREATOR_ROLE_PROJECT_KEY_MAX_LENGTH,
  CREATOR_ROLE_WORKSPACE_PRESET_MAX_LENGTH,
  CREATOR_SPECIALTY_IDS,
  CREATOR_USAGE_PURPOSE_IDS,
} from "./constants";
import {
  EMPTY_CREATOR_ROLE_ONBOARDING,
  EMPTY_CREATOR_ROLE_PROFILE,
  EMPTY_CREATOR_ROLE_VISIBILITY,
  EMPTY_CREATOR_WORK_CAPACITY,
} from "./definitions";

import type {
  CreatorCollaborationStatus,
  CreatorExperienceLevel,
  CreatorProjectRolePreference,
  CreatorRoleAlias,
  CreatorRoleId,
  CreatorRoleLocale,
  CreatorRoleNotificationLevel,
  CreatorRoleOnboarding,
  CreatorRoleOnboardingStatus,
  CreatorRoleOnboardingStep,
  CreatorRoleProfile,
  CreatorRoleVisibility,
  CreatorSpecialtyId,
  CreatorUsagePurposeId,
  CreatorWorkCapacity,
  LocalizedCreatorText,
  PublicCreatorRoleProfile,
} from "./constants";

const ROLE_ID_SET = new Set<string>(CREATOR_ROLE_IDS);
const SPECIALTY_ID_SET = new Set<string>(CREATOR_SPECIALTY_IDS);
const EXPERIENCE_SET = new Set<string>(CREATOR_EXPERIENCE_LEVELS);
const COLLABORATION_SET = new Set<string>(CREATOR_COLLABORATION_STATUSES);
const USAGE_PURPOSE_SET = new Set<string>(CREATOR_USAGE_PURPOSE_IDS);
const ONBOARDING_STATUS_SET = new Set<string>(CREATOR_ROLE_ONBOARDING_STATUSES);
const NOTIFICATION_LEVEL_SET = new Set<string>(
  CREATOR_ROLE_NOTIFICATION_LEVELS,
);

export function creatorText(
  value: LocalizedCreatorText,
  locale: CreatorRoleLocale,
): string {
  return value[locale];
}

export function creatorRoleSelection(
  profile: CreatorRoleProfile,
): readonly CreatorRoleId[] {
  return profile.primaryRole
    ? [
        profile.primaryRole,
        ...profile.secondaryRoles.filter(
          (role) => role !== profile.primaryRole,
        ),
      ]
    : profile.secondaryRoles;
}

export function normalizeCreatorRoleId(value: unknown): CreatorRoleId | null {
  return typeof value === "string" && ROLE_ID_SET.has(value)
    ? (value as CreatorRoleId)
    : null;
}

export function normalizeCreatorSpecialtyId(
  value: unknown,
): CreatorSpecialtyId | null {
  return typeof value === "string" && SPECIALTY_ID_SET.has(value)
    ? (value as CreatorSpecialtyId)
    : null;
}

export function normalizeCreatorExperienceLevel(
  value: unknown,
): CreatorExperienceLevel | null {
  return typeof value === "string" && EXPERIENCE_SET.has(value)
    ? (value as CreatorExperienceLevel)
    : null;
}

export function normalizeCreatorCollaborationStatus(
  value: unknown,
): CreatorCollaborationStatus | null {
  return typeof value === "string" && COLLABORATION_SET.has(value)
    ? (value as CreatorCollaborationStatus)
    : null;
}

export function normalizeCreatorUsagePurposeId(
  value: unknown,
): CreatorUsagePurposeId | null {
  return typeof value === "string" && USAGE_PURPOSE_SET.has(value)
    ? (value as CreatorUsagePurposeId)
    : null;
}

export function normalizeCreatorRoleNotificationLevel(
  value: unknown,
): CreatorRoleNotificationLevel | null {
  return typeof value === "string" && NOTIFICATION_LEVEL_SET.has(value)
    ? (value as CreatorRoleNotificationLevel)
    : null;
}

function normalizeCreatorRoleOnboardingStatus(
  value: unknown,
): CreatorRoleOnboardingStatus | null {
  return typeof value === "string" && ONBOARDING_STATUS_SET.has(value)
    ? (value as CreatorRoleOnboardingStatus)
    : null;
}

function normalizeDistinctValues<T>(
  value: unknown,
  parse: (entry: unknown) => T | null,
  max: number,
): T[] {
  if (!Array.isArray(value)) return [];
  const normalized: T[] = [];
  const seen = new Set<T>();
  for (const entry of value) {
    const parsed = parse(entry);
    if (parsed !== null && !seen.has(parsed)) {
      seen.add(parsed);
      normalized.push(parsed);
    }
    if (normalized.length >= max) break;
  }
  return normalized;
}

function normalizeOptionalText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/\s+/gu, " ");
  return normalized && normalized.length <= max ? normalized : null;
}

function normalizeOptionalPositiveInteger(
  value: unknown,
  max: number,
): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return null;
  const integer = Math.trunc(parsed);
  return integer >= 1 && integer <= max ? integer : null;
}

function normalizeWorkspacePresetId(value: unknown): string | null {
  return normalizeOptionalText(value, CREATOR_ROLE_WORKSPACE_PRESET_MAX_LENGTH);
}

export function normalizeProjectKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  if (!normalized || normalized.length > CREATOR_ROLE_PROJECT_KEY_MAX_LENGTH)
    return null;
  return normalized;
}

function normalizeIsoDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  try {
    return new Date(timestamp).toISOString();
  } catch {
    return null;
  }
}

function normalizeCreatorRoleVisibility(
  value: unknown,
  legacyVisibility: unknown,
): CreatorRoleVisibility {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    return {
      roles: record.roles === true,
      specialties: record.specialties === true,
      experienceLevel: record.experienceLevel === true,
      collaborationStatus: record.collaborationStatus === true,
    };
  }
  const visible = legacyVisibility === true;
  return {
    roles: visible,
    specialties: visible,
    experienceLevel: visible,
    collaborationStatus: visible,
  };
}

function normalizeCreatorRoleAliases(
  value: unknown,
  selectedRoles: ReadonlySet<CreatorRoleId>,
): CreatorRoleAlias[] {
  if (!Array.isArray(value)) return [];
  const result: CreatorRoleAlias[] = [];
  const seen = new Set<CreatorRoleId>();
  for (const candidate of value) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
      continue;
    const record = candidate as Record<string, unknown>;
    const role = normalizeCreatorRoleId(record.role);
    const label = normalizeOptionalText(
      record.label,
      CREATOR_ROLE_ALIAS_MAX_LENGTH,
    );
    if (!role || !label || !selectedRoles.has(role) || seen.has(role)) continue;
    seen.add(role);
    result.push({ role, label });
    if (result.length >= CREATOR_ROLE_MAX_ALIASES) break;
  }
  return result;
}

function normalizeCreatorWorkCapacity(value: unknown): CreatorWorkCapacity {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...EMPTY_CREATOR_WORK_CAPACITY };
  }
  const record = value as Record<string, unknown>;
  return {
    weeklyHours: normalizeOptionalPositiveInteger(record.weeklyHours, 168),
    maxConcurrentTasks: normalizeOptionalPositiveInteger(
      record.maxConcurrentTasks,
      50,
    ),
    availabilityNote:
      normalizeOptionalText(
        record.availabilityNote,
        CREATOR_ROLE_AVAILABILITY_NOTE_MAX_LENGTH,
      ) ?? "",
  };
}

function normalizeCreatorRoleOnboarding(
  value: unknown,
  primaryRole: CreatorRoleId | null,
): CreatorRoleOnboarding {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return primaryRole
      ? { status: "completed", step: 4, completedAt: null, updatedAt: null }
      : { ...EMPTY_CREATOR_ROLE_ONBOARDING };
  }
  const record = value as Record<string, unknown>;
  const status =
    normalizeCreatorRoleOnboardingStatus(record.status) ??
    (primaryRole ? "completed" : "not-started");
  const requestedStep =
    typeof record.step === "number" ? Math.trunc(record.step) : 1;
  const step = Math.min(
    4,
    Math.max(1, requestedStep),
  ) as CreatorRoleOnboardingStep;
  return {
    status,
    step: status === "completed" ? 4 : step,
    completedAt:
      status === "completed" ? normalizeIsoDate(record.completedAt) : null,
    updatedAt: normalizeIsoDate(record.updatedAt),
  };
}

function normalizeCreatorProjectRolePreferences(
  value: unknown,
  selectedRoles: ReadonlySet<CreatorRoleId>,
): CreatorProjectRolePreference[] {
  if (!Array.isArray(value)) return [];
  const result: CreatorProjectRolePreference[] = [];
  const seen = new Set<string>();
  for (const candidate of value) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
      continue;
    const record = candidate as Record<string, unknown>;
    const projectKey = normalizeProjectKey(record.projectKey);
    const activeRole = normalizeCreatorRoleId(record.activeRole);
    if (
      !projectKey ||
      !activeRole ||
      !selectedRoles.has(activeRole) ||
      seen.has(projectKey)
    )
      continue;
    seen.add(projectKey);
    result.push({
      projectKey,
      activeRole,
      notificationLevel: normalizeCreatorRoleNotificationLevel(
        record.notificationLevel,
      ),
      workspacePresetId: normalizeWorkspacePresetId(record.workspacePresetId),
      updatedAt: normalizeIsoDate(record.updatedAt),
    });
    if (result.length >= CREATOR_ROLE_MAX_PROJECT_PREFERENCES) break;
  }
  return result;
}

export function normalizeCreatorRoleProfile(
  value: unknown,
): CreatorRoleProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ...EMPTY_CREATOR_ROLE_PROFILE,
      secondaryRoles: [],
      specialties: [],
      visibility: { ...EMPTY_CREATOR_ROLE_VISIBILITY },
      usagePurposes: [],
      roleAliases: [],
      workCapacity: { ...EMPTY_CREATOR_WORK_CAPACITY },
      defaultNotificationLevel: "standard",
      onboarding: { ...EMPTY_CREATOR_ROLE_ONBOARDING },
      projectRolePreferences: [],
    };
  }
  const record = value as Record<string, unknown>;
  const primaryRole = normalizeCreatorRoleId(record.primaryRole);
  const secondaryRoles = normalizeDistinctValues(
    record.secondaryRoles,
    normalizeCreatorRoleId,
    CREATOR_ROLE_MAX_SECONDARY,
  ).filter((role) => role !== primaryRole);
  const specialties = normalizeDistinctValues(
    record.specialties,
    normalizeCreatorSpecialtyId,
    CREATOR_ROLE_MAX_SPECIALTIES,
  );
  const selectedRoles = new Set<CreatorRoleId>([
    ...(primaryRole ? [primaryRole] : []),
    ...secondaryRoles,
  ]);
  const requestedActiveRole = normalizeCreatorRoleId(record.activeRole);
  const activeRole =
    requestedActiveRole && selectedRoles.has(requestedActiveRole)
      ? requestedActiveRole
      : primaryRole;
  return {
    version: CREATOR_ROLE_PROFILE_VERSION,
    primaryRole,
    secondaryRoles,
    specialties,
    experienceLevel: normalizeCreatorExperienceLevel(record.experienceLevel),
    collaborationStatus: normalizeCreatorCollaborationStatus(
      record.collaborationStatus,
    ),
    visibility: normalizeCreatorRoleVisibility(
      record.visibility,
      record.roleVisibility,
    ),
    activeRole,
    usagePurposes: normalizeDistinctValues(
      record.usagePurposes,
      normalizeCreatorUsagePurposeId,
      CREATOR_USAGE_PURPOSE_IDS.length,
    ),
    roleAliases: normalizeCreatorRoleAliases(record.roleAliases, selectedRoles),
    workCapacity: normalizeCreatorWorkCapacity(record.workCapacity),
    defaultNotificationLevel:
      normalizeCreatorRoleNotificationLevel(record.defaultNotificationLevel) ??
      "standard",
    onboarding: normalizeCreatorRoleOnboarding(record.onboarding, primaryRole),
    projectRolePreferences: normalizeCreatorProjectRolePreferences(
      record.projectRolePreferences,
      selectedRoles,
    ),
  };
}

const LEGACY_CREATOR_ROLE_PROFILE_KEYS = new Set([
  "version",
  "primaryRole",
  "secondaryRoles",
  "specialties",
  "experienceLevel",
  "collaborationStatus",
  "roleVisibility",
  "activeRole",
]);
const CREATOR_ROLE_PROFILE_KEYS = new Set([
  "version",
  "primaryRole",
  "secondaryRoles",
  "specialties",
  "experienceLevel",
  "collaborationStatus",
  "visibility",
  "activeRole",
  "usagePurposes",
  "roleAliases",
  "workCapacity",
  "defaultNotificationLevel",
  "onboarding",
  "projectRolePreferences",
]);
const CREATOR_ROLE_VISIBILITY_KEYS = new Set([
  "roles",
  "specialties",
  "experienceLevel",
  "collaborationStatus",
]);
const CREATOR_ROLE_ONBOARDING_KEYS = new Set([
  "status",
  "step",
  "completedAt",
  "updatedAt",
]);
const CREATOR_ROLE_ALIAS_KEYS = new Set(["role", "label"]);
const CREATOR_WORK_CAPACITY_KEYS = new Set([
  "weeklyHours",
  "maxConcurrentTasks",
  "availabilityNote",
]);
const CREATOR_PROJECT_ROLE_PREFERENCE_KEYS = new Set([
  "projectKey",
  "activeRole",
  "notificationLevel",
  "workspacePresetId",
  "updatedAt",
]);

function validOptionalEnumValue(
  value: unknown,
  parse: (entry: unknown) => unknown,
): boolean {
  return value === undefined || value === null || parse(value) !== null;
}

function validEnumArray(
  value: unknown,
  parse: (entry: unknown) => unknown,
  max: number,
): boolean {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.length <= max &&
      value.every((entry) => parse(entry) !== null))
  );
}

function isRecordWithOnlyKeys(
  value: unknown,
  keys: ReadonlySet<string>,
): value is Record<string, unknown> {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.has(key)),
  );
}

function validOptionalIsoDate(value: unknown): boolean {
  return (
    value === undefined || value === null || normalizeIsoDate(value) !== null
  );
}

function validCreatorRoleVisibility(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecordWithOnlyKeys(value, CREATOR_ROLE_VISIBILITY_KEYS)) return false;
  return [...CREATOR_ROLE_VISIBILITY_KEYS].every(
    (key) => value[key] === undefined || typeof value[key] === "boolean",
  );
}

function validCreatorRoleAliases(value: unknown): boolean {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length > CREATOR_ROLE_MAX_ALIASES)
    return false;
  return value.every((candidate) => {
    if (!isRecordWithOnlyKeys(candidate, CREATOR_ROLE_ALIAS_KEYS)) return false;
    return (
      normalizeCreatorRoleId(candidate.role) !== null &&
      normalizeOptionalText(candidate.label, CREATOR_ROLE_ALIAS_MAX_LENGTH) !==
        null
    );
  });
}

function validCreatorWorkCapacity(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecordWithOnlyKeys(value, CREATOR_WORK_CAPACITY_KEYS)) return false;
  const validNumber = (candidate: unknown, max: number) =>
    candidate === undefined ||
    candidate === null ||
    normalizeOptionalPositiveInteger(candidate, max) !== null;
  return (
    validNumber(value.weeklyHours, 168) &&
    validNumber(value.maxConcurrentTasks, 50) &&
    (value.availabilityNote === undefined ||
      value.availabilityNote === "" ||
      normalizeOptionalText(
        value.availabilityNote,
        CREATOR_ROLE_AVAILABILITY_NOTE_MAX_LENGTH,
      ) !== null)
  );
}

function validCreatorRoleOnboarding(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecordWithOnlyKeys(value, CREATOR_ROLE_ONBOARDING_KEYS)) return false;
  if (
    value.status !== undefined &&
    normalizeCreatorRoleOnboardingStatus(value.status) === null
  )
    return false;
  if (value.step !== undefined && ![1, 2, 3, 4].includes(value.step as number))
    return false;
  return (
    validOptionalIsoDate(value.completedAt) &&
    validOptionalIsoDate(value.updatedAt)
  );
}

function validCreatorProjectRolePreferences(value: unknown): boolean {
  if (value === undefined) return true;
  if (
    !Array.isArray(value) ||
    value.length > CREATOR_ROLE_MAX_PROJECT_PREFERENCES
  )
    return false;
  return value.every((candidate) => {
    if (!isRecordWithOnlyKeys(candidate, CREATOR_PROJECT_ROLE_PREFERENCE_KEYS))
      return false;
    return (
      normalizeProjectKey(candidate.projectKey) !== null &&
      normalizeCreatorRoleId(candidate.activeRole) !== null &&
      (candidate.notificationLevel === undefined ||
        candidate.notificationLevel === null ||
        normalizeCreatorRoleNotificationLevel(candidate.notificationLevel) !==
          null) &&
      (candidate.workspacePresetId === undefined ||
        candidate.workspacePresetId === null ||
        normalizeWorkspacePresetId(candidate.workspacePresetId) !== null) &&
      validOptionalIsoDate(candidate.updatedAt)
    );
  });
}

/** Strict write-boundary parser. Reads stay tolerant and migrate v1 through normalizeCreatorRoleProfile. */
export function parseCreatorRoleProfileInput(
  value: unknown,
): CreatorRoleProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const requestedVersion =
    record.version ?? CREATOR_ROLE_LEGACY_PROFILE_VERSION;
  const legacy = requestedVersion === CREATOR_ROLE_LEGACY_PROFILE_VERSION;
  if (!legacy && requestedVersion !== CREATOR_ROLE_PROFILE_VERSION) return null;
  const allowedKeys = legacy
    ? LEGACY_CREATOR_ROLE_PROFILE_KEYS
    : CREATOR_ROLE_PROFILE_KEYS;
  if (Object.keys(record).some((key) => !allowedKeys.has(key))) return null;
  if (!validOptionalEnumValue(record.primaryRole, normalizeCreatorRoleId))
    return null;
  if (
    !validEnumArray(
      record.secondaryRoles,
      normalizeCreatorRoleId,
      CREATOR_ROLE_MAX_SECONDARY,
    )
  )
    return null;
  if (
    !validEnumArray(
      record.specialties,
      normalizeCreatorSpecialtyId,
      CREATOR_ROLE_MAX_SPECIALTIES,
    )
  )
    return null;
  if (
    !validOptionalEnumValue(
      record.experienceLevel,
      normalizeCreatorExperienceLevel,
    )
  )
    return null;
  if (
    !validOptionalEnumValue(
      record.collaborationStatus,
      normalizeCreatorCollaborationStatus,
    )
  )
    return null;
  if (!validOptionalEnumValue(record.activeRole, normalizeCreatorRoleId))
    return null;
  if (legacy) {
    if (
      record.roleVisibility !== undefined &&
      typeof record.roleVisibility !== "boolean"
    )
      return null;
  } else {
    if (!validCreatorRoleVisibility(record.visibility)) return null;
    if (
      !validEnumArray(
        record.usagePurposes,
        normalizeCreatorUsagePurposeId,
        CREATOR_USAGE_PURPOSE_IDS.length,
      )
    )
      return null;
    if (!validCreatorRoleAliases(record.roleAliases)) return null;
    if (!validCreatorWorkCapacity(record.workCapacity)) return null;
    if (
      record.defaultNotificationLevel !== undefined &&
      normalizeCreatorRoleNotificationLevel(record.defaultNotificationLevel) ===
        null
    )
      return null;
    if (!validCreatorRoleOnboarding(record.onboarding)) return null;
    if (!validCreatorProjectRolePreferences(record.projectRolePreferences))
      return null;
  }

  const profile = normalizeCreatorRoleProfile(record);
  if (!profile.primaryRole && profile.secondaryRoles.length > 0) return null;
  if (record.activeRole !== undefined && record.activeRole !== null) {
    const requestedActiveRole = normalizeCreatorRoleId(record.activeRole);
    const selected = new Set(creatorRoleSelection(profile));
    if (!requestedActiveRole || !selected.has(requestedActiveRole)) return null;
  }
  if (!legacy && Array.isArray(record.projectRolePreferences)) {
    const selected = new Set(creatorRoleSelection(profile));
    for (const preference of record.projectRolePreferences) {
      const candidate = preference as Record<string, unknown>;
      const role = normalizeCreatorRoleId(candidate.activeRole);
      if (!role || !selected.has(role)) return null;
    }
  }
  return profile;
}

export function normalizePublicCreatorRoleProfile(
  value: unknown,
): PublicCreatorRoleProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const primaryRole = normalizeCreatorRoleId(record.primaryRole);
  const secondaryRoles = normalizeDistinctValues(
    record.secondaryRoles,
    normalizeCreatorRoleId,
    CREATOR_ROLE_MAX_SECONDARY,
  ).filter((role) => role !== primaryRole);
  const specialties = normalizeDistinctValues(
    record.specialties,
    normalizeCreatorSpecialtyId,
    CREATOR_ROLE_MAX_SPECIALTIES,
  );
  const experienceLevel = normalizeCreatorExperienceLevel(
    record.experienceLevel,
  );
  const collaborationStatus = normalizeCreatorCollaborationStatus(
    record.collaborationStatus,
  );
  const selectedRoles = new Set<CreatorRoleId>([
    ...(primaryRole ? [primaryRole] : []),
    ...secondaryRoles,
  ]);
  const roleAliases = normalizeCreatorRoleAliases(
    record.roleAliases,
    selectedRoles,
  );
  if (
    !primaryRole &&
    secondaryRoles.length === 0 &&
    specialties.length === 0 &&
    !experienceLevel &&
    !collaborationStatus &&
    roleAliases.length === 0
  )
    return null;
  return {
    version: CREATOR_ROLE_PROFILE_VERSION,
    primaryRole,
    secondaryRoles,
    specialties,
    experienceLevel,
    collaborationStatus,
    roleAliases,
  };
}

export function publicCreatorRoleProfile(
  value: unknown,
): PublicCreatorRoleProfile | null {
  const profile = normalizeCreatorRoleProfile(value);
  const projected = {
    version: profile.version,
    primaryRole: profile.visibility.roles ? profile.primaryRole : null,
    secondaryRoles: profile.visibility.roles ? profile.secondaryRoles : [],
    specialties: profile.visibility.specialties ? profile.specialties : [],
    experienceLevel: profile.visibility.experienceLevel
      ? profile.experienceLevel
      : null,
    collaborationStatus: profile.visibility.collaborationStatus
      ? profile.collaborationStatus
      : null,
    roleAliases: profile.visibility.roles ? profile.roleAliases : [],
  } satisfies PublicCreatorRoleProfile;
  return normalizePublicCreatorRoleProfile(projected);
}
