import {
  CREATOR_ROLE_ALIAS_MAX_LENGTH,
  CREATOR_ROLE_AVAILABILITY_NOTE_MAX_LENGTH,
  CREATOR_ROLE_LEGACY_PROFILE_VERSION as CREATOR_ROLE_PROFILE_VERSION,
  CREATOR_ROLE_MAX_ALIASES,
  CREATOR_ROLE_MAX_PROJECT_PREFERENCES,
  CREATOR_ROLE_MAX_SECONDARY,
  CREATOR_ROLE_MAX_SPECIALTIES,
  CREATOR_ROLE_PROFILE_VERSION as CREATOR_PUBLIC_ROLE_PROFILE_VERSION,
  CREATOR_ROLE_PROJECT_KEY_MAX_LENGTH,
} from "./creator-role";
import {
  CREATOR_ROLE_NOTIFICATION_LEVELS,
  type CreatorRoleNotificationLevel,
  CREATOR_USAGE_PURPOSE_IDS,
  type CreatorUsagePurposeId,
  CREATOR_ROLE_ONBOARDING_STATUSES,
  type CreatorRoleOnboardingStatus,
  type CreatorRoleOnboardingStep,
  CREATOR_ROLE_IDS,
  type CreatorRoleId,
  type CreatorRoleLens,
  type CreatorRoleOperationalLens,
  type CreatorRoleLocale,
  CREATOR_STAGE_IDS,
  type CreatorStage,
  CREATOR_EXPERIENCE_LEVELS,
  type CreatorExperienceLevel,
  CREATOR_COLLABORATION_STATUSES,
  type CreatorCollaborationStatus,
  CREATOR_SPECIALTY_IDS,
  type CreatorSpecialtyId,
  type LocalizedCreatorText,
  type CreatorRoleDefinition,
  type CreatorSpecialtyDefinition,
  type CreatorUsagePurposeDefinition,
  type CreatorRoleVisibility,
  type CreatorRoleAlias,
  type CreatorWorkCapacity,
  type CreatorRoleOnboarding,
  type CreatorProjectRolePreference,
  type CreatorRoleProfile,
  type PublicCreatorRoleProfile,
  CREATOR_ROLE_DEFINITIONS,
  CREATOR_SPECIALTY_DEFINITIONS,
  CREATOR_USAGE_PURPOSE_DEFINITIONS,
} from "./creator-role-definitions";

// Keep the web's v1 write contract while adopting the core's public v2 projection.
export {
  CREATOR_PUBLIC_ROLE_PROFILE_VERSION,
  CREATOR_ROLE_ALIAS_MAX_LENGTH,
  CREATOR_ROLE_AVAILABILITY_NOTE_MAX_LENGTH,
  CREATOR_ROLE_MAX_ALIASES,
  CREATOR_ROLE_MAX_PROJECT_PREFERENCES,
  CREATOR_ROLE_MAX_SECONDARY,
  CREATOR_ROLE_MAX_SPECIALTIES,
  CREATOR_ROLE_PROFILE_VERSION,
  CREATOR_ROLE_PROJECT_KEY_MAX_LENGTH,
};

export {
  CREATOR_ROLE_NOTIFICATION_LEVELS,
  CREATOR_USAGE_PURPOSE_IDS,
  CREATOR_ROLE_ONBOARDING_STATUSES,
  CREATOR_ROLE_IDS,
  CREATOR_STAGE_IDS,
  CREATOR_EXPERIENCE_LEVELS,
  CREATOR_COLLABORATION_STATUSES,
  CREATOR_SPECIALTY_IDS,
  CREATOR_STAGE_LABELS,
  CREATOR_ROLE_DEFINITIONS,
  CREATOR_SPECIALTY_DEFINITIONS,
  CREATOR_USAGE_PURPOSE_DEFINITIONS,
  CREATOR_EXPERIENCE_LABELS,
  CREATOR_COLLABORATION_LABELS,
  CREATOR_ROLE_NOTIFICATION_LABELS,
} from "./creator-role-definitions";
export type {
  CreatorRoleNotificationLevel,
  CreatorUsagePurposeId,
  CreatorRoleOnboardingStatus,
  CreatorRoleOnboardingStep,
  CreatorRoleId,
  CreatorRoleGroup,
  CreatorRoleLens,
  CreatorRoleOperationalLens,
  CreatorRoleLocale,
  CreatorStage,
  CreatorExperienceLevel,
  CreatorCollaborationStatus,
  CreatorSpecialtyId,
  LocalizedCreatorText,
  CreatorWorkspaceAction,
  CreatorRoleDefinition,
  CreatorSpecialtyDefinition,
  CreatorUsagePurposeDefinition,
  CreatorRoleVisibility,
  CreatorRoleAlias,
  CreatorWorkCapacity,
  CreatorRoleOnboarding,
  CreatorProjectRolePreference,
  CreatorRoleProfile,
  PublicCreatorRoleProfile,
} from "./creator-role-definitions";

export const EMPTY_CREATOR_ROLE_VISIBILITY: CreatorRoleVisibility = Object.freeze({
  roles: false,
  specialties: false,
  experienceLevel: false,
  collaborationStatus: false,
});

export const EMPTY_CREATOR_WORK_CAPACITY: CreatorWorkCapacity = Object.freeze({
  weeklyHours: null,
  maxConcurrentTasks: null,
  availabilityNote: "",
});

export const EMPTY_CREATOR_ROLE_ONBOARDING: CreatorRoleOnboarding = Object.freeze({
  status: "not-started",
  step: 1,
  completedAt: null,
  updatedAt: null,
});

export const EMPTY_CREATOR_ROLE_PROFILE: CreatorRoleProfile = Object.freeze({
  version: CREATOR_ROLE_PROFILE_VERSION,
  primaryRole: null,
  secondaryRoles: Object.freeze([]),
  specialties: Object.freeze([]),
  creatorStage: null,
  experienceLevel: null,
  collaborationStatus: null,
  roleVisibility: true,
  visibility: EMPTY_CREATOR_ROLE_VISIBILITY,
  activeRole: null,
  usagePurposes: Object.freeze([]),
  roleAliases: Object.freeze([]),
  workCapacity: EMPTY_CREATOR_WORK_CAPACITY,
  defaultNotificationLevel: "standard",
  onboarding: EMPTY_CREATOR_ROLE_ONBOARDING,
  projectRolePreferences: Object.freeze([]),
});

const ROLE_ID_SET = new Set<string>(CREATOR_ROLE_IDS);
const SPECIALTY_ID_SET = new Set<string>(CREATOR_SPECIALTY_IDS);
const STAGE_SET = new Set<string>(CREATOR_STAGE_IDS);
const EXPERIENCE_SET = new Set<string>(CREATOR_EXPERIENCE_LEVELS);
const COLLABORATION_SET = new Set<string>(CREATOR_COLLABORATION_STATUSES);
const USAGE_PURPOSE_SET = new Set<string>(CREATOR_USAGE_PURPOSE_IDS);
const NOTIFICATION_LEVEL_SET = new Set<string>(CREATOR_ROLE_NOTIFICATION_LEVELS);
const ONBOARDING_STATUS_SET = new Set<string>(CREATOR_ROLE_ONBOARDING_STATUSES);

export function creatorText(value: LocalizedCreatorText, locale: CreatorRoleLocale): string {
  return locale === "ko" ? value.ko : value.en;
}

export function normalizeCreatorRoleId(value: unknown): CreatorRoleId | null {
  return typeof value === "string" && ROLE_ID_SET.has(value) ? value as CreatorRoleId : null;
}

export function normalizeCreatorSpecialtyId(value: unknown): CreatorSpecialtyId | null {
  return typeof value === "string" && SPECIALTY_ID_SET.has(value) ? value as CreatorSpecialtyId : null;
}

export function normalizeCreatorStage(value: unknown): CreatorStage | null {
  return typeof value === "string" && STAGE_SET.has(value) ? value as CreatorStage : null;
}

export function normalizeCreatorExperienceLevel(value: unknown): CreatorExperienceLevel | null {
  return typeof value === "string" && EXPERIENCE_SET.has(value) ? value as CreatorExperienceLevel : null;
}

export function normalizeCreatorCollaborationStatus(value: unknown): CreatorCollaborationStatus | null {
  return typeof value === "string" && COLLABORATION_SET.has(value)
    ? value as CreatorCollaborationStatus
    : null;
}

export function normalizeCreatorUsagePurposeId(value: unknown): CreatorUsagePurposeId | null {
  return typeof value === "string" && USAGE_PURPOSE_SET.has(value)
    ? value as CreatorUsagePurposeId
    : null;
}

export function normalizeCreatorRoleNotificationLevel(value: unknown): CreatorRoleNotificationLevel | null {
  return typeof value === "string" && NOTIFICATION_LEVEL_SET.has(value)
    ? value as CreatorRoleNotificationLevel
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

function normalizeCreatorRoleAliases(
  value: unknown,
  selectedRoles: ReadonlySet<CreatorRoleId>,
): CreatorRoleAlias[] {
  if (!Array.isArray(value)) return [];
  const result: CreatorRoleAlias[] = [];
  const seen = new Set<CreatorRoleId>();
  for (const candidate of value) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const record = candidate as Record<string, unknown>;
    const role = normalizeCreatorRoleId(record.role);
    const label = typeof record.label === "string" ? record.label.trim().replace(/\s+/gu, " ") : "";
    if (!role || !label || label.length > CREATOR_ROLE_ALIAS_MAX_LENGTH
      || !selectedRoles.has(role) || seen.has(role)) continue;
    seen.add(role);
    result.push({ role, label });
    if (result.length >= CREATOR_ROLE_MAX_ALIASES) break;
  }
  return result;
}

function normalizeCreatorRoleVisibility(value: unknown, legacy: unknown): CreatorRoleVisibility {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    return {
      roles: record.roles === true,
      specialties: record.specialties === true,
      experienceLevel: record.experienceLevel === true,
      collaborationStatus: record.collaborationStatus === true,
    };
  }
  const visible = legacy === true;
  return {
    roles: visible,
    specialties: visible,
    experienceLevel: visible,
    collaborationStatus: visible,
  };
}

function normalizeCreatorWorkCapacity(value: unknown): CreatorWorkCapacity {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...EMPTY_CREATOR_WORK_CAPACITY };
  }
  const record = value as Record<string, unknown>;
  const integer = (entry: unknown, max: number): number | null => {
    if (entry === null || entry === undefined || entry === "") return null;
    const parsed = typeof entry === "number" ? entry : Number(entry);
    if (!Number.isFinite(parsed)) return null;
    const normalized = Math.trunc(parsed);
    return normalized >= 1 && normalized <= max ? normalized : null;
  };
  return {
    weeklyHours: integer(record.weeklyHours, 168),
    maxConcurrentTasks: integer(record.maxConcurrentTasks, 50),
    availabilityNote: typeof record.availabilityNote === "string"
      ? record.availabilityNote.trim().slice(0, CREATOR_ROLE_AVAILABILITY_NOTE_MAX_LENGTH)
      : "",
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
  const status = typeof record.status === "string" && ONBOARDING_STATUS_SET.has(record.status)
    ? record.status as CreatorRoleOnboardingStatus
    : primaryRole ? "completed" : "not-started";
  const rawStep = typeof record.step === "number" ? Math.trunc(record.step) : 1;
  const step = Math.min(4, Math.max(1, rawStep)) as CreatorRoleOnboardingStep;
  const date = (entry: unknown): string | null => {
    if (typeof entry !== "string" || !entry.trim() || !Number.isFinite(Date.parse(entry))) return null;
    return new Date(entry).toISOString();
  };
  return {
    status,
    step: status === "completed" ? 4 : step,
    completedAt: status === "completed" ? date(record.completedAt) : null,
    updatedAt: date(record.updatedAt),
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
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const record = candidate as Record<string, unknown>;
    const projectKey = typeof record.projectKey === "string"
      ? record.projectKey.trim().slice(0, CREATOR_ROLE_PROJECT_KEY_MAX_LENGTH)
      : "";
    const activeRole = normalizeCreatorRoleId(record.activeRole);
    if (!projectKey || !activeRole || !selectedRoles.has(activeRole) || seen.has(projectKey)) continue;
    seen.add(projectKey);
    result.push({
      projectKey,
      activeRole,
      notificationLevel: normalizeCreatorRoleNotificationLevel(record.notificationLevel),
      workspacePresetId: typeof record.workspacePresetId === "string"
        ? record.workspacePresetId.trim().slice(0, 64) || null
        : null,
      updatedAt: typeof record.updatedAt === "string" && Number.isFinite(Date.parse(record.updatedAt))
        ? new Date(record.updatedAt).toISOString()
        : null,
    });
    if (result.length >= CREATOR_ROLE_MAX_PROJECT_PREFERENCES) break;
  }
  return result;
}

export function normalizeCreatorRoleProfile(value: unknown): CreatorRoleProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ...EMPTY_CREATOR_ROLE_PROFILE,
      secondaryRoles: [],
      specialties: [],
      visibility: { ...EMPTY_CREATOR_ROLE_VISIBILITY },
      usagePurposes: [],
      roleAliases: [],
      workCapacity: { ...EMPTY_CREATOR_WORK_CAPACITY },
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
  const activeRole = requestedActiveRole && selectedRoles.has(requestedActiveRole)
    ? requestedActiveRole
    : primaryRole;
  return {
    version: CREATOR_ROLE_PROFILE_VERSION,
    primaryRole,
    secondaryRoles,
    specialties,
    creatorStage: normalizeCreatorStage(record.creatorStage),
    experienceLevel: normalizeCreatorExperienceLevel(record.experienceLevel),
    collaborationStatus: normalizeCreatorCollaborationStatus(record.collaborationStatus),
    roleVisibility: typeof record.roleVisibility === "boolean"
      ? record.roleVisibility
      : record.visibility && typeof record.visibility === "object"
        ? (record.visibility as Record<string, unknown>).roles === true
        : true,
    visibility: normalizeCreatorRoleVisibility(record.visibility, record.roleVisibility),
    activeRole,
    usagePurposes: normalizeDistinctValues(
      record.usagePurposes,
      normalizeCreatorUsagePurposeId,
      CREATOR_USAGE_PURPOSE_IDS.length,
    ),
    roleAliases: normalizeCreatorRoleAliases(record.roleAliases, selectedRoles),
    workCapacity: normalizeCreatorWorkCapacity(record.workCapacity),
    defaultNotificationLevel:
      normalizeCreatorRoleNotificationLevel(record.defaultNotificationLevel) ?? "standard",
    onboarding: normalizeCreatorRoleOnboarding(record.onboarding, primaryRole),
    projectRolePreferences: normalizeCreatorProjectRolePreferences(
      record.projectRolePreferences,
      selectedRoles,
    ),
  };
}

const CREATOR_ROLE_PROFILE_KEYS = new Set([
  "version",
  "primaryRole",
  "secondaryRoles",
  "specialties",
  "creatorStage",
  "experienceLevel",
  "collaborationStatus",
  "roleVisibility",
  "visibility",
  "activeRole",
  "usagePurposes",
  "roleAliases",
  "workCapacity",
  "defaultNotificationLevel",
  "onboarding",
  "projectRolePreferences",
]);

function validOptionalEnumValue(value: unknown, parse: (entry: unknown) => unknown): boolean {
  return value === undefined || value === null || parse(value) !== null;
}

function validEnumArray(value: unknown, parse: (entry: unknown) => unknown, max: number): boolean {
  return (
    value === undefined ||
    (Array.isArray(value) && value.length <= max && value.every((entry) => parse(entry) !== null))
  );
}

/** Strict write-boundary parser. Reads stay tolerant through normalizeCreatorRoleProfile. */
export function parseCreatorRoleProfileInput(value: unknown): CreatorRoleProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !CREATOR_ROLE_PROFILE_KEYS.has(key))) return null;
  if (record.version !== undefined && record.version !== CREATOR_ROLE_PROFILE_VERSION) return null;
  if (!validOptionalEnumValue(record.primaryRole, normalizeCreatorRoleId)) return null;
  if (!validEnumArray(record.secondaryRoles, normalizeCreatorRoleId, CREATOR_ROLE_MAX_SECONDARY)) return null;
  if (!validEnumArray(record.specialties, normalizeCreatorSpecialtyId, CREATOR_ROLE_MAX_SPECIALTIES)) return null;
  if (!validOptionalEnumValue(record.creatorStage, normalizeCreatorStage)) return null;
  if (!validOptionalEnumValue(record.experienceLevel, normalizeCreatorExperienceLevel)) return null;
  if (!validOptionalEnumValue(record.collaborationStatus, normalizeCreatorCollaborationStatus)) return null;
  if (record.roleVisibility !== undefined && typeof record.roleVisibility !== "boolean") return null;
  if (!validOptionalEnumValue(record.activeRole, normalizeCreatorRoleId)) return null;

  const profile = normalizeCreatorRoleProfile(record);
  if (!profile.primaryRole && profile.secondaryRoles.length > 0) return null;
  if (record.activeRole !== undefined && record.activeRole !== null) {
    const requestedActiveRole = normalizeCreatorRoleId(record.activeRole);
    const selected = new Set(creatorRoleSelection(profile));
    if (!requestedActiveRole || !selected.has(requestedActiveRole)) return null;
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
  const experienceLevel = normalizeCreatorExperienceLevel(record.experienceLevel);
  const collaborationStatus = normalizeCreatorCollaborationStatus(record.collaborationStatus);
  const selectedRoles = new Set<CreatorRoleId>([
    ...(primaryRole ? [primaryRole] : []),
    ...secondaryRoles,
  ]);
  const roleAliases = normalizeCreatorRoleAliases(record.roleAliases, selectedRoles);
  if (!primaryRole && secondaryRoles.length === 0 && specialties.length === 0
    && !experienceLevel && !collaborationStatus && roleAliases.length === 0) return null;
  return {
    version: CREATOR_PUBLIC_ROLE_PROFILE_VERSION,
    primaryRole,
    secondaryRoles,
    specialties,
    experienceLevel,
    collaborationStatus,
    roleAliases,
  };
}

export function publicCreatorRoleProfile(value: unknown): PublicCreatorRoleProfile | null {
  const profile = normalizeCreatorRoleProfile(value);
  return normalizePublicCreatorRoleProfile({
    version: CREATOR_PUBLIC_ROLE_PROFILE_VERSION,
    primaryRole: profile.visibility.roles ? profile.primaryRole : null,
    secondaryRoles: profile.visibility.roles ? profile.secondaryRoles : [],
    specialties: profile.visibility.specialties ? profile.specialties : [],
    experienceLevel: profile.visibility.experienceLevel ? profile.experienceLevel : null,
    collaborationStatus: profile.visibility.collaborationStatus ? profile.collaborationStatus : null,
    roleAliases: profile.visibility.roles ? profile.roleAliases : [],
  });
}

export function creatorRoleDefinition(role: CreatorRoleId | null | undefined): CreatorRoleDefinition | null {
  if (!role) return null;
  return CREATOR_ROLE_DEFINITIONS.find((entry) => entry.id === role) ?? null;
}

export function creatorSpecialtyDefinition(
  specialty: CreatorSpecialtyId | null | undefined,
): CreatorSpecialtyDefinition | null {
  if (!specialty) return null;
  return CREATOR_SPECIALTY_DEFINITIONS.find((entry) => entry.id === specialty) ?? null;
}

export function creatorRoleAlias(
  profile: Pick<PublicCreatorRoleProfile, "roleAliases">,
  role: CreatorRoleId | null | undefined,
): string | null {
  if (!role) return null;
  return profile.roleAliases.find((entry) => entry.role === role)?.label ?? null;
}

export function creatorRoleSelection(profile: CreatorRoleProfile): readonly CreatorRoleId[] {
  return profile.primaryRole
    ? [profile.primaryRole, ...profile.secondaryRoles.filter((role) => role !== profile.primaryRole)]
    : profile.secondaryRoles;
}

export function creatorUsagePurposeDefinition(
  purpose: CreatorUsagePurposeId | null | undefined,
): CreatorUsagePurposeDefinition | null {
  if (!purpose) return null;
  return CREATOR_USAGE_PURPOSE_DEFINITIONS.find((entry) => entry.id === purpose) ?? null;
}

export function creatorProjectRolePreference(
  profile: CreatorRoleProfile,
  projectKey: string | null | undefined,
): CreatorProjectRolePreference | null {
  const normalized = typeof projectKey === "string" ? projectKey.trim() : "";
  if (!normalized) return null;
  return profile.projectRolePreferences.find((entry) => entry.projectKey === normalized) ?? null;
}

export function resolveCreatorActiveRole(
  profile: CreatorRoleProfile,
  projectKey?: string | null,
): CreatorRoleId | null {
  return creatorProjectRolePreference(profile, projectKey)?.activeRole
    ?? profile.activeRole
    ?? profile.primaryRole;
}

export function withCreatorProjectPreference(
  profile: CreatorRoleProfile,
  projectKey: string,
  patch: Partial<Pick<CreatorProjectRolePreference, "activeRole" | "notificationLevel" | "workspacePresetId">>,
  updatedAt: string | null = new Date().toISOString(),
): CreatorRoleProfile {
  const normalizedProjectKey = projectKey.trim().slice(0, CREATOR_ROLE_PROJECT_KEY_MAX_LENGTH);
  if (!normalizedProjectKey) return profile;
  const selected = new Set(creatorRoleSelection(profile));
  const current = creatorProjectRolePreference(profile, normalizedProjectKey);
  const activeRole = patch.activeRole ?? current?.activeRole ?? resolveCreatorActiveRole(profile);
  if (!activeRole || !selected.has(activeRole)) return profile;
  return normalizeCreatorRoleProfile({
    ...profile,
    projectRolePreferences: [
      {
        projectKey: normalizedProjectKey,
        activeRole,
        notificationLevel: patch.notificationLevel === undefined
          ? current?.notificationLevel ?? null
          : patch.notificationLevel,
        workspacePresetId: patch.workspacePresetId === undefined
          ? current?.workspacePresetId ?? null
          : patch.workspacePresetId,
        updatedAt,
      },
      ...profile.projectRolePreferences.filter((entry) => entry.projectKey !== normalizedProjectKey),
    ].slice(0, CREATOR_ROLE_MAX_PROJECT_PREFERENCES),
  });
}

export function withCreatorProjectRolePreference(
  profile: CreatorRoleProfile,
  projectKey: string,
  activeRole: CreatorRoleId,
  updatedAt: string | null = new Date().toISOString(),
): CreatorRoleProfile {
  return withCreatorProjectPreference(profile, projectKey, { activeRole }, updatedAt);
}

export function withCreatorProjectNotificationPreference(
  profile: CreatorRoleProfile,
  projectKey: string,
  notificationLevel: CreatorRoleNotificationLevel | null,
  updatedAt: string | null = new Date().toISOString(),
): CreatorRoleProfile {
  return withCreatorProjectPreference(profile, projectKey, { notificationLevel }, updatedAt);
}

export function resolveCreatorNotificationLevel(
  profile: CreatorRoleProfile,
  projectKey?: string | null,
): CreatorRoleNotificationLevel {
  return creatorProjectRolePreference(profile, projectKey)?.notificationLevel
    ?? profile.defaultNotificationLevel;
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

export function creatorRoleOperationalLens(
  role: CreatorRoleId | null | undefined,
): CreatorRoleOperationalLens {
  switch (role) {
    case "story": case "adaptation": case "associate-writer": case "educator": return "story";
    case "planner": return "planning";
    case "storyboard": return "storyboard";
    case "associate-artist": case "line-art": case "character": case "assistant": case "line-assistant": case "creator": return "drawing";
    case "background": case "three-d": case "background-assistant": return "background";
    case "color": case "flat-color-assistant": case "shading-assistant": case "effect-assistant": return "color-finishing";
    case "lettering": case "lettering-assistant": case "localization": return "lettering";
    case "reviewer": case "editor": return "review";
    default: return "production";
  }
}

export function creatorRoleLens(role: CreatorRoleId | null | undefined): CreatorRoleLens {
  return creatorRoleDefinition(role)?.lens ?? "producer";
}

export function recommendedCreatorSpecialties(
  roles: readonly CreatorRoleId[],
): readonly CreatorSpecialtyId[] {
  const result: CreatorSpecialtyId[] = [];
  const seen = new Set<CreatorSpecialtyId>();
  for (const role of roles) {
    for (const specialty of creatorRoleDefinition(role)?.recommendedSpecialties ?? []) {
      if (!seen.has(specialty)) {
        seen.add(specialty);
        result.push(specialty);
      }
    }
  }
  return result;
}
