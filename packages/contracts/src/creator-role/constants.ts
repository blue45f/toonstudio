export const CREATOR_ROLE_PROFILE_VERSION = 2 as const;
export const CREATOR_ROLE_LEGACY_PROFILE_VERSION = 1 as const;
export const CREATOR_ROLE_MAX_SECONDARY = 5;
export const CREATOR_ROLE_MAX_SPECIALTIES = 12;
export const CREATOR_ROLE_MAX_PROJECT_PREFERENCES = 64;
export const CREATOR_ROLE_PROJECT_KEY_MAX_LENGTH = 170;
export const CREATOR_ROLE_MAX_ALIASES = 8;
export const CREATOR_ROLE_ALIAS_MAX_LENGTH = 40;
export const CREATOR_ROLE_AVAILABILITY_NOTE_MAX_LENGTH = 160;
export const CREATOR_ROLE_WORKSPACE_PRESET_MAX_LENGTH = 64;

export const CREATOR_ROLE_IDS = [
  "creator",
  "story",
  "adaptation",
  "associate-writer",
  "planner",
  "storyboard",
  "associate-artist",
  "line-art",
  "background",
  "color",
  "lettering",
  "character",
  "three-d",
  "educator",
  "assistant",
  "line-assistant",
  "flat-color-assistant",
  "shading-assistant",
  "background-assistant",
  "effect-assistant",
  "lettering-assistant",
  "editor",
  "producer",
  "localization",
  "reviewer",
] as const;

export type CreatorRoleId = (typeof CREATOR_ROLE_IDS)[number];
export type CreatorRoleGroup = "story" | "art" | "support" | "production";
export type CreatorRoleLens = "story" | "art" | "producer";
export type CreatorRoleOperationalLens =
  | "story"
  | "planning"
  | "storyboard"
  | "drawing"
  | "background"
  | "color-finishing"
  | "lettering"
  | "review"
  | "production";
export type CreatorRoleLocale = "ko" | "en";

export const CREATOR_EXPERIENCE_LEVELS = [
  "beginner",
  "experienced",
  "professional",
] as const;
export type CreatorExperienceLevel = (typeof CREATOR_EXPERIENCE_LEVELS)[number];

export const CREATOR_COLLABORATION_STATUSES = [
  "available",
  "limited",
  "unavailable",
] as const;
export type CreatorCollaborationStatus =
  (typeof CREATOR_COLLABORATION_STATUSES)[number];

export const CREATOR_ROLE_NOTIFICATION_LEVELS = [
  "essential",
  "standard",
  "all",
] as const;
export type CreatorRoleNotificationLevel =
  (typeof CREATOR_ROLE_NOTIFICATION_LEVELS)[number];

export const CREATOR_USAGE_PURPOSE_IDS = [
  "personal-project",
  "team-production",
  "serialization",
  "freelance",
  "portfolio",
  "studio-operations",
] as const;
export type CreatorUsagePurposeId = (typeof CREATOR_USAGE_PURPOSE_IDS)[number];

export const CREATOR_ROLE_ONBOARDING_STATUSES = [
  "not-started",
  "in-progress",
  "completed",
  "skipped",
] as const;
export type CreatorRoleOnboardingStatus =
  (typeof CREATOR_ROLE_ONBOARDING_STATUSES)[number];
export type CreatorRoleOnboardingStep = 1 | 2 | 3 | 4;

export const CREATOR_SPECIALTY_IDS = [
  "world-building",
  "plot",
  "dialogue",
  "adaptation",
  "episode-planning",
  "storyboard",
  "scroll-direction",
  "composition",
  "character-design",
  "line-art",
  "inking",
  "background-2d",
  "background-3d",
  "prop-design",
  "flat-color",
  "rendering",
  "effects",
  "retouching",
  "lettering",
  "balloon",
  "sound-effects",
  "production-schedule",
  "budget",
  "quality-control",
  "editing",
  "proofing",
  "localization",
  "file-cleanup",
] as const;

export type CreatorSpecialtyId = (typeof CREATOR_SPECIALTY_IDS)[number];

export interface LocalizedCreatorText {
  readonly ko: string;
  readonly en: string;
}

export interface CreatorWorkspaceAction {
  readonly href: string;
  readonly label: LocalizedCreatorText;
  readonly description: LocalizedCreatorText;
}

export interface CreatorRoleDefinition {
  readonly id: CreatorRoleId;
  readonly group: CreatorRoleGroup;
  readonly lens: CreatorRoleLens;
  readonly label: LocalizedCreatorText;
  readonly shortLabel: LocalizedCreatorText;
  readonly description: LocalizedCreatorText;
  readonly workspaceTitle: LocalizedCreatorText;
  readonly workspaceSummary: LocalizedCreatorText;
  readonly recommendedSpecialties: readonly CreatorSpecialtyId[];
  readonly actions: readonly CreatorWorkspaceAction[];
}

export interface CreatorSpecialtyDefinition {
  readonly id: CreatorSpecialtyId;
  readonly label: LocalizedCreatorText;
}

export interface CreatorUsagePurposeDefinition {
  readonly id: CreatorUsagePurposeId;
  readonly label: LocalizedCreatorText;
  readonly description: LocalizedCreatorText;
}

export interface CreatorRoleVisibility {
  readonly roles: boolean;
  readonly specialties: boolean;
  readonly experienceLevel: boolean;
  readonly collaborationStatus: boolean;
}

export interface CreatorRoleAlias {
  readonly role: CreatorRoleId;
  readonly label: string;
}

export interface CreatorWorkCapacity {
  readonly weeklyHours: number | null;
  readonly maxConcurrentTasks: number | null;
  readonly availabilityNote: string;
}

export interface CreatorRoleOnboarding {
  readonly status: CreatorRoleOnboardingStatus;
  readonly step: CreatorRoleOnboardingStep;
  readonly completedAt: string | null;
  readonly updatedAt: string | null;
}

export interface CreatorProjectRolePreference {
  readonly projectKey: string;
  readonly activeRole: CreatorRoleId;
  readonly notificationLevel: CreatorRoleNotificationLevel | null;
  readonly workspacePresetId: string | null;
  readonly updatedAt: string | null;
}

export interface CreatorRoleProfile {
  readonly version: typeof CREATOR_ROLE_PROFILE_VERSION;
  readonly primaryRole: CreatorRoleId | null;
  readonly secondaryRoles: readonly CreatorRoleId[];
  readonly specialties: readonly CreatorSpecialtyId[];
  readonly experienceLevel: CreatorExperienceLevel | null;
  readonly collaborationStatus: CreatorCollaborationStatus | null;
  readonly visibility: CreatorRoleVisibility;
  readonly activeRole: CreatorRoleId | null;
  readonly usagePurposes: readonly CreatorUsagePurposeId[];
  readonly roleAliases: readonly CreatorRoleAlias[];
  readonly workCapacity: CreatorWorkCapacity;
  readonly defaultNotificationLevel: CreatorRoleNotificationLevel;
  readonly onboarding: CreatorRoleOnboarding;
  readonly projectRolePreferences: readonly CreatorProjectRolePreference[];
}

/** Public projection intentionally excludes workspace, onboarding, and project preferences. */
export interface PublicCreatorRoleProfile {
  readonly version: typeof CREATOR_ROLE_PROFILE_VERSION;
  readonly primaryRole: CreatorRoleId | null;
  readonly secondaryRoles: readonly CreatorRoleId[];
  readonly specialties: readonly CreatorSpecialtyId[];
  readonly experienceLevel: CreatorExperienceLevel | null;
  readonly collaborationStatus: CreatorCollaborationStatus | null;
  readonly roleAliases: readonly CreatorRoleAlias[];
}
