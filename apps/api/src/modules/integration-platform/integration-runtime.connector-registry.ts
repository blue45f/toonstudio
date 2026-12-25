import { IntegrationRuntimeExternalError } from "./integration-runtime.transport";

import type { IntegrationRuntimeConnectorStatus } from "./integration-runtime.contract";
import type { IntegrationRuntimeActionDto } from "./integration-runtime.dto";

export type EnvLike = Record<string, string | undefined>;

export type NotionAction = Extract<IntegrationRuntimeActionDto, { providerId: "notion" }>;
export type LinearAction = Extract<IntegrationRuntimeActionDto, { providerId: "linear" }>;
export type JiraAction = Extract<IntegrationRuntimeActionDto, { providerId: "jira" }>;
export type TrelloAction = Extract<IntegrationRuntimeActionDto, { providerId: "trello" }>;
export type SlackAction = Extract<IntegrationRuntimeActionDto, { providerId: "slack" }>;
export type TeamsAction = Extract<IntegrationRuntimeActionDto, { providerId: "microsoft-teams" }>;
export type FigmaAction = Extract<IntegrationRuntimeActionDto, { providerId: "figma" }>;
export type ZoomAction = Extract<IntegrationRuntimeActionDto, { providerId: "zoom" }>;
export type NaverDataLabAction = Extract<IntegrationRuntimeActionDto, { providerId: "naver-datalab" }>;
export type WikidataAction = Extract<IntegrationRuntimeActionDto, { providerId: "wikidata" }>;
export type GoogleBooksAction = Extract<IntegrationRuntimeActionDto, { providerId: "google-books" }>;

export class IntegrationRuntimeConfigurationError extends Error {
  constructor(readonly providerId: string) {
    super(`${providerId}_not_configured`);
    this.name = "IntegrationRuntimeConfigurationError";
  }
}

export function clean(value: string | undefined): string {
  return value?.trim() ?? "";
}

export function requireValue(env: EnvLike, key: string, providerId: string): string {
  const value = clean(env[key]);
  if (!value) throw new IntegrationRuntimeConfigurationError(providerId);
  return value;
}

export function record(value: unknown, code = "external_response_invalid"): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new IntegrationRuntimeExternalError(code, 200, true);
  }
  return value as Record<string, unknown>;
}

export function optionalRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function numberOrString(value: unknown): string | null {
  return typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : text(value);
}

export function publicUrl(value: unknown): string | null {
  const candidate = text(value);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function configurationCount(env: EnvLike, groups: readonly (readonly string[])[]): number {
  return groups.filter((group) => !group.some((key) => clean(env[key]))).length;
}

const CONNECTOR_DEFINITIONS = [
  {
    providerId: "notion",
    name: "Notion",
    action: "task.upsert",
    category: "work-management",
    writesExternalState: true,
    executionMode: "operator-token",
    requirements: [["NOTION_API_TOKEN"]],
    summary: "Create or update a task page in an explicitly shared Notion data source.",
    exampleInput: {
      dataSourceId: "replace-with-data-source-id",
      title: "Episode 12 lettering review",
      description: "Review the approved lettering revision.",
      titleProperty: "Name",
      descriptionProperty: "Description",
      status: "In progress",
      statusProperty: "Status",
      dueDate: "2026-10-02",
      dueProperty: "Due",
    },
  },
  {
    providerId: "linear",
    name: "Linear",
    action: "task.upsert",
    category: "work-management",
    writesExternalState: true,
    executionMode: "operator-token",
    requirements: [["LINEAR_API_TOKEN"]],
    summary: "Create or update a production issue in a selected Linear team.",
    exampleInput: {
      teamId: "replace-with-team-id",
      title: "Episode 12 final QA",
      description: "Validate export, credits and publish package.",
      dueDate: "2026-10-02",
    },
  },
  {
    providerId: "jira",
    name: "Jira Cloud",
    action: "task.upsert",
    category: "work-management",
    writesExternalState: true,
    executionMode: "operator-token",
    requirements: [["JIRA_BASE_URL"], ["JIRA_EMAIL"], ["JIRA_API_TOKEN"]],
    summary: "Create or update a Jira Cloud issue using an API token, never a password.",
    exampleInput: {
      projectKey: "WEBTOON",
      issueType: "Task",
      title: "Episode 12 final QA",
      description: "Validate export, credits and publish package.",
      dueDate: "2026-10-02",
    },
  },
  {
    providerId: "trello",
    name: "Trello",
    action: "task.upsert",
    category: "work-management",
    writesExternalState: true,
    executionMode: "operator-token",
    requirements: [["TRELLO_ACCESS_TOKEN", "TRELLO_API_KEY"], ["TRELLO_ACCESS_TOKEN", "TRELLO_TOKEN"]],
    summary: "Create or update a production card in an approved Trello list.",
    exampleInput: {
      listId: "replace-with-list-id",
      title: "Episode 12 final QA",
      description: "Validate export, credits and publish package.",
      dueAt: "2026-10-02T18:00:00+09:00",
    },
  },
  {
    providerId: "slack",
    name: "Slack",
    action: "message.send",
    category: "communication",
    writesExternalState: true,
    executionMode: "operator-webhook",
    requirements: [["SLACK_WEBHOOK_URL"]],
    summary: "Send a bounded project notification through an app-based incoming webhook.",
    exampleInput: {
      title: "Review requested",
      text: "Episode 12 is ready for review.",
      url: "https://www.toonstudio.cloud/production",
      severity: "info",
    },
  },
  {
    providerId: "microsoft-teams",
    name: "Microsoft Teams",
    action: "message.send",
    category: "communication",
    writesExternalState: true,
    executionMode: "operator-webhook",
    requirements: [["MICROSOFT_TEAMS_WEBHOOK_URL"]],
    summary: "Send a bounded Adaptive Card through an operator-configured Teams workflow webhook.",
    exampleInput: {
      title: "Review requested",
      text: "Episode 12 is ready for review.",
      url: "https://www.toonstudio.cloud/production",
      severity: "info",
    },
  },
  {
    providerId: "figma",
    name: "Figma",
    action: "design.inspect",
    category: "creation",
    writesExternalState: false,
    executionMode: "operator-token",
    requirements: [["FIGMA_ACCESS_TOKEN"]],
    summary: "Read a file or selected nodes and return a source-preserving handoff summary.",
    exampleInput: {
      fileKey: "replace-with-file-key",
      nodeIds: [],
      includeImages: false,
    },
  },
  {
    providerId: "zoom",
    name: "Zoom",
    action: "meeting.create",
    category: "communication",
    writesExternalState: true,
    executionMode: "operator-token",
    requirements: [["ZOOM_ACCOUNT_ID"], ["ZOOM_CLIENT_ID"], ["ZOOM_CLIENT_SECRET"]],
    summary: "Create a scheduled review meeting with server-to-server OAuth and return only the attendee URL.",
    exampleInput: {
      userId: "me",
      topic: "Episode 12 review",
      startTime: "2026-10-02T14:00:00+09:00",
      durationMinutes: 60,
      timezone: "Asia/Seoul",
      agenda: "Review lettering, tone and publish readiness.",
      waitingRoom: true,
    },
  },
  {
    providerId: "naver-datalab",
    name: "Naver DataLab",
    action: "trends.read",
    category: "data",
    writesExternalState: false,
    executionMode: "operator-token",
    requirements: [["NAVER_CLIENT_ID"], ["NAVER_CLIENT_SECRET"]],
    summary: "Read dated search-interest ratios as a separate, attributed insight signal.",
    exampleInput: {
      startDate: "2026-09-01",
      endDate: "2026-09-25",
      timeUnit: "date",
      keywordGroups: [{ groupName: "작품명", keywords: ["작품명", "작품명 웹툰"] }],
    },
  },
  {
    providerId: "wikidata",
    name: "Wikidata",
    action: "trends.read",
    category: "data",
    writesExternalState: false,
    executionMode: "public-protocol",
    requirements: [],
    summary: "Search public entities for attributed adaptation and creator metadata candidates.",
    exampleInput: { query: "나 혼자만 레벨업", language: "ko", limit: 10 },
  },
  {
    providerId: "google-books",
    name: "Google Books",
    action: "trends.read",
    category: "data",
    writesExternalState: false,
    executionMode: "public-protocol",
    requirements: [],
    summary: "Search public book metadata without treating it as an authoritative rights record.",
    exampleInput: { query: "나 혼자만 레벨업", language: "ko", maxResults: 10 },
  },
] as const;

export function integrationRuntimeConnectorStatuses(env: EnvLike): readonly IntegrationRuntimeConnectorStatus[] {
  return CONNECTOR_DEFINITIONS.map((definition) => {
    const missingConfigurationCount = configurationCount(env, definition.requirements);
    return {
      providerId: definition.providerId,
      name: definition.name,
      action: definition.action,
      category: definition.category,
      configured: missingConfigurationCount === 0,
      missingConfigurationCount,
      writesExternalState: definition.writesExternalState,
      executionMode: definition.executionMode,
      summary: definition.summary,
      exampleInput: definition.exampleInput,
    } satisfies IntegrationRuntimeConnectorStatus;
  });
}

export function integrationRuntimeConnectorStatus(
  providerId: IntegrationRuntimeActionDto["providerId"],
  env: EnvLike,
): IntegrationRuntimeConnectorStatus {
  const result = integrationRuntimeConnectorStatuses(env).find((item) => item.providerId === providerId);
  if (!result) throw new IntegrationRuntimeConfigurationError(providerId);
  return result;
}
