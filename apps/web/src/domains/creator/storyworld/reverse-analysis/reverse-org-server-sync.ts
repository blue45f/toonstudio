/**
 * 역분석 세계관 → 조직 서버(org_worldview + shared_library) 동기화 오케스트레이터.
 *
 * - 서버 Zod 길이 상한(title<=60, summary<=1000, name/roleTitle/faction<=60, description<=2000,
 *   공용 라이브러리 title<=120)과 캐릭터 상한(100명)을 엄격하게 준수한다.
 * - `commandOrgWorldview` 호출마다 반환된 `revision`을 다음 호출의 `expectedRevision`으로 순차 연결한다.
 * - 공용 라이브러리에는 반복 로케이션(`template`)과 핵심 소품(`asset`)의 메타데이터 항목만 멱등 게시한다.
 */

import {
  ORG_WORLDVIEW_FREE_POLICY,
  worldviewPermissionAtLeast,
  type WorldviewPermission,
} from "@toonstudio/contracts/org-worldview";
import type { OrganizationSummary } from "@toonstudio/contracts/production-organization";
import {
  SHARED_LIBRARY_FREE_POLICY,
  canPublishToSharedLibraryScope,
} from "@toonstudio/contracts/production-shared-library";

import {
  commandOrgWorldview,
  createOrgWorldview,
  createSharedLibraryPlacement,
  getOrgWorldview,
  listOrgWorldviews,
  listSharedLibrary,
  type OrgWorldviewListItem,
} from "../../production-hub/org-worldview-api";
import { listOrganizations } from "../../production-hub/organization-api";
import type { ReverseWorldviewReport } from "./reverse-analysis-types";
import { buildOrgWorldviewCharacterDrafts } from "./reverse-worldview-export";

export const ORG_WORLDVIEW_TITLE_MAX = 60;
export const ORG_WORLDVIEW_SUMMARY_MAX = 1000;
export const ORG_CHARACTER_FIELD_MAX = 60;
export const ORG_CHARACTER_DESCRIPTION_MAX = 2000;
export const SHARED_LIBRARY_TITLE_MAX = 120;

const SERVER_IDENTITY_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;

export interface ReverseOrgServerSyncDeps {
  readonly listOrganizations: typeof listOrganizations;
  readonly listOrgWorldviews: typeof listOrgWorldviews;
  readonly getOrgWorldview: typeof getOrgWorldview;
  readonly createOrgWorldview: typeof createOrgWorldview;
  readonly commandOrgWorldview: typeof commandOrgWorldview;
  readonly listSharedLibrary: typeof listSharedLibrary;
  readonly createSharedLibraryPlacement: typeof createSharedLibraryPlacement;
}

export const DEFAULT_REVERSE_ORG_SYNC_DEPS: ReverseOrgServerSyncDeps = Object.freeze({
  listOrganizations,
  listOrgWorldviews,
  getOrgWorldview,
  createOrgWorldview,
  commandOrgWorldview,
  listSharedLibrary,
  createSharedLibraryPlacement,
});

export interface SyncReverseWorldviewToOrgInput {
  readonly report: ReverseWorldviewReport;
  readonly organizationId: string;
  readonly targetWorldviewId?: string | null;
  readonly worldviewTitle?: string;
  readonly workId?: string | null;
  readonly linkPermission?: WorldviewPermission;
  readonly publishSharedLibrary?: boolean;
}

export interface ReverseOrgSyncPartialProgress {
  readonly createdWorldview: boolean;
  readonly updatedWorldview: boolean;
  readonly addedCharacters: number;
  readonly updatedCharacters: number;
  readonly skippedOverflowCharacters: number;
  readonly workLinked: boolean;
  readonly lastRevision: number;
}

export class ReverseOrgSyncPartialError extends Error {
  readonly worldviewId: string;
  readonly partial: ReverseOrgSyncPartialProgress;

  constructor(
    worldviewId: string,
    message: string,
    options?: { cause?: unknown; partial?: ReverseOrgSyncPartialProgress },
  ) {
    super(message, options);
    this.name = "ReverseOrgSyncPartialError";
    this.worldviewId = worldviewId;
    this.partial = options?.partial ?? {
      createdWorldview: true,
      updatedWorldview: false,
      addedCharacters: 0,
      updatedCharacters: 0,
      skippedOverflowCharacters: 0,
      workLinked: false,
      lastRevision: 0,
    };
  }
}

export interface ReverseOrgServerSyncResult {
  readonly organizationId: string;
  readonly worldviewId: string;
  readonly worldviewTitle: string;
  readonly createdWorldview: boolean;
  readonly finalRevision: number;
  readonly myPermission: WorldviewPermission;
  readonly addedCharacters: number;
  readonly updatedCharacters: number;
  readonly skippedOverflowCharacters: number;
  readonly workLinked: boolean;
  readonly publishedLocations: number;
  readonly publishedProps: number;
  readonly skippedExistingLibraryItems: number;
  readonly warnings: readonly string[];
}

export function clampOrgText(raw: string, maxLength: number): string {
  const normalized = raw.replace(/\s+/gu, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return normalized.slice(0, maxLength).trimEnd();
}

function buildOrgWorldviewSummary(report: ReverseWorldviewReport): string {
  const factionList = report.factions.slice(0, 5).map((item) => item.name).join(", ");
  const locationList = report.locations.slice(0, 5).map((item) => item.name).join(", ");
  const propList = report.props.slice(0, 5).map((item) => item.name).join(", ");
  const parts = [
    `역분석 기준 ${report.episodeCount}화 · 인물 ${report.characters.length}명 · 복선 후보 ${report.foreshadows.length}건`,
    factionList ? `주요 세력: ${factionList}` : "",
    locationList ? `반복 로케이션: ${locationList}` : "",
    propList ? `핵심 소품: ${propList}` : "",
  ].filter(Boolean);
  return clampOrgText(parts.join(" / "), ORG_WORLDVIEW_SUMMARY_MAX);
}

function formatSharedLibraryEntryTitle(prefix: string, rawName: string): string {
  const cleanName = rawName.replace(/\s+/gu, " ").trim();
  if (!cleanName) return "";
  return clampOrgText(`${prefix} ${cleanName}`, SHARED_LIBRARY_TITLE_MAX);
}

function resolveDeps(overrides?: Partial<ReverseOrgServerSyncDeps>): ReverseOrgServerSyncDeps {
  return overrides ? { ...DEFAULT_REVERSE_ORG_SYNC_DEPS, ...overrides } : DEFAULT_REVERSE_ORG_SYNC_DEPS;
}

export async function listSyncOrganizations(
  depsOverrides?: Partial<ReverseOrgServerSyncDeps>,
): Promise<readonly OrganizationSummary[]> {
  const deps = resolveDeps(depsOverrides);
  const response = await deps.listOrganizations();
  return response.organizations;
}

export async function listSyncOrgWorldviews(
  organizationId: string,
  depsOverrides?: Partial<ReverseOrgServerSyncDeps>,
): Promise<readonly OrgWorldviewListItem[]> {
  const deps = resolveDeps(depsOverrides);
  const response = await deps.listOrgWorldviews(organizationId);
  return response.worldviews;
}

export async function syncReverseWorldviewToOrganization(
  input: SyncReverseWorldviewToOrgInput,
  depsOverrides?: Partial<ReverseOrgServerSyncDeps>,
): Promise<ReverseOrgServerSyncResult> {
  const deps = resolveDeps(depsOverrides);
  const { report } = input;
  const organizationId = input.organizationId.trim();
  if (!organizationId) {
    throw new Error("동기화할 조직을 먼저 골라 주세요.");
  }

  const warnings: string[] = [];
  const rawTitle = (input.worldviewTitle ?? report.projectTitle).trim();
  const worldviewTitle = clampOrgText(rawTitle, ORG_WORLDVIEW_TITLE_MAX) || "역분석 세계관";
  if (rawTitle.length > ORG_WORLDVIEW_TITLE_MAX) {
    warnings.push(`세계관 제목이 ${ORG_WORLDVIEW_TITLE_MAX}자를 넘어 서버 상한에 맞게 줄였어요.`);
  }
  const summary = buildOrgWorldviewSummary(report);

  let worldviewId = input.targetWorldviewId?.trim() || "";
  let createdWorldview = false;
  if (!worldviewId) {
    const created = await deps.createOrgWorldview(organizationId, {
      title: worldviewTitle,
      summary,
    });
    worldviewId = created.worldviewId;
    createdWorldview = true;
  }

  let detail: Awaited<ReturnType<ReverseOrgServerSyncDeps["getOrgWorldview"]>>;
  let revision = 0;
  let updatedWorldview = false;
  let addedCharacters = 0;
  let updatedCharacters = 0;
  let skippedOverflowCharacters = 0;
  let workLinked = false;

  try {
    detail = await deps.getOrgWorldview(organizationId, worldviewId);
    if (!worldviewPermissionAtLeast(detail.myPermission, "edit")) {
      throw new Error(
        `이 조직 세계관의 현재 권한(${detail.myPermission})으로는 동기화할 수 없어요. 편집(edit) 이상 권한이 필요해요.`,
      );
    }

    revision = detail.worldview.revision;
    if (!createdWorldview) {
      const updated = await deps.commandOrgWorldview(organizationId, worldviewId, revision, {
        type: "update-worldview",
        title: worldviewTitle,
        summary,
      });
      revision = updated.revision;
      updatedWorldview = true;
    }

    // 기존 캐릭터를 소문자 정규 이름으로 색인해 중복 생성 방지
    const existingByLowerName = new Map(
      detail.characters.map((character) => [
        clampOrgText(character.name, ORG_CHARACTER_FIELD_MAX).toLowerCase(),
        character,
      ]),
    );
    let serverCharacterCount = detail.characters.length;
    const seenDraftNames = new Set<string>();
    const characterDrafts = buildOrgWorldviewCharacterDrafts(report);
    const skippedOverflowNames: string[] = [];

    for (const draft of characterDrafts) {
      const name = clampOrgText(draft.name, ORG_CHARACTER_FIELD_MAX);
      if (!name) continue;
      const normalizedKey = name.toLowerCase();
      if (seenDraftNames.has(normalizedKey)) continue;
      seenDraftNames.add(normalizedKey);

      const roleTitle = clampOrgText(draft.roleTitle, ORG_CHARACTER_FIELD_MAX);
      const faction = clampOrgText(draft.faction, ORG_CHARACTER_FIELD_MAX);
      const description = clampOrgText(draft.description, ORG_CHARACTER_DESCRIPTION_MAX);
      const existing = existingByLowerName.get(normalizedKey);

      if (existing) {
        const result = await deps.commandOrgWorldview(organizationId, worldviewId, revision, {
          type: "update-character",
          characterId: existing.id,
          name,
          roleTitle,
          faction: faction || existing.faction,
          description,
        });
        revision = result.revision;
        updatedCharacters += 1;
        continue;
      }

      if (serverCharacterCount >= ORG_WORLDVIEW_FREE_POLICY.charactersPerWorldview) {
        skippedOverflowCharacters += 1;
        skippedOverflowNames.push(name);
        continue;
      }

      const result = await deps.commandOrgWorldview(organizationId, worldviewId, revision, {
        type: "add-character",
        name,
        roleTitle,
        faction,
        description,
      });
      revision = result.revision;
      serverCharacterCount += 1;
      addedCharacters += 1;
    }

    if (skippedOverflowCharacters > 0) {
      const preview = skippedOverflowNames.slice(0, 5).join(", ");
      const suffix = skippedOverflowNames.length > 5 ? " 외" : "";
      warnings.push(
        `조직 세계관 캐릭터 상한(${ORG_WORLDVIEW_FREE_POLICY.charactersPerWorldview}명)을 넘긴 ${skippedOverflowCharacters}명은 건너뛰었어요(${preview}${suffix}).`,
      );
    }

    // 선택적 작품 연결: workId가 있고 myPermission === "approve"일 때만 호출
    const cleanWorkId = input.workId?.trim() || "";
    if (cleanWorkId) {
      const alreadyLinked = detail.links.some((link) => link.workId === cleanWorkId);
      if (alreadyLinked) {
        warnings.push(`작품(${cleanWorkId})은 이미 이 조직 세계관에 연결돼 있어요.`);
      } else if (detail.myPermission !== "approve") {
        warnings.push(
          `작품 연결은 승인(approve) 권한이 필요해요. 현재 권한(${detail.myPermission})으로는 세계관·캐릭터 동기화만 마쳤어요.`,
        );
      } else if (cleanWorkId.length > 160 || !SERVER_IDENTITY_RE.test(cleanWorkId)) {
        warnings.push("작품 ID 형식이 서버 규칙과 달라 작품 연결을 건너뛰었어요.");
      } else {
        const linkResult = await deps.commandOrgWorldview(organizationId, worldviewId, revision, {
          type: "link-work",
          workId: cleanWorkId,
          permission: input.linkPermission ?? "read",
        });
        revision = linkResult.revision;
        workLinked = true;
      }
    }
  } catch (caught) {
    const hasPartialMutation =
      createdWorldview
      || updatedWorldview
      || addedCharacters > 0
      || updatedCharacters > 0
      || workLinked;
    if (hasPartialMutation) {
      throw new ReverseOrgSyncPartialError(
        worldviewId,
        caught instanceof Error ? caught.message : "세계관 동기화 중 일부 단계가 실패했어요.",
        {
          cause: caught,
          partial: {
            createdWorldview,
            updatedWorldview,
            addedCharacters,
            updatedCharacters,
            skippedOverflowCharacters,
            workLinked,
            lastRevision: revision,
          },
        },
      );
    }
    throw caught;
  }

  // 반복 로케이션(template) · 핵심 소품(asset) 조직 공용 라이브러리 멱등 메타데이터 게시
  let publishedLocations = 0;
  let publishedProps = 0;
  let skippedExistingLibraryItems = 0;

  if (input.publishSharedLibrary !== false && (report.locations.length > 0 || report.props.length > 0)) {
    try {
      const library = await deps.listSharedLibrary({ organizationId });
      const canPublish = canPublishToSharedLibraryScope("organization", library.context, {
        organizationId,
      });
      if (!canPublish) {
        warnings.push(
          "조직 공용 라이브러리 게시 권한(owner/admin/manager)이 없어 로케이션·소품 메타데이터 게시는 건너뛰었어요.",
        );
      } else {
        const orgLibraryItems = library.items.filter(
          (item) =>
            item.placement.scope === "organization"
            && item.placement.organizationId === organizationId,
        );
        const existingKeys = new Set(
          orgLibraryItems.map((item) => `${item.kind}::${item.title.trim().toLowerCase()}`),
        );
        let orgLibraryItemCount = orgLibraryItems.length;
        const orgLibraryLimit = SHARED_LIBRARY_FREE_POLICY.organizationItemsPerOrganization;
        let skippedOverflowLibraryItems = 0;
        const placement = {
          scope: "organization" as const,
          organizationId,
          workId: null,
          workspaceId: null,
        };

        for (const location of report.locations) {
          const title = formatSharedLibraryEntryTitle("[로케이션]", location.name);
          if (!title) continue;
          const key = `template::${title.toLowerCase()}`;
          if (existingKeys.has(key)) {
            skippedExistingLibraryItems += 1;
            continue;
          }
          if (orgLibraryItemCount >= orgLibraryLimit) {
            skippedOverflowLibraryItems += 1;
            continue;
          }
          await deps.createSharedLibraryPlacement({
            kind: "template",
            title,
            placement,
          });
          existingKeys.add(key);
          orgLibraryItemCount += 1;
          publishedLocations += 1;
        }

        for (const prop of report.props) {
          const title = formatSharedLibraryEntryTitle("[소품]", prop.name);
          if (!title) continue;
          const key = `asset::${title.toLowerCase()}`;
          if (existingKeys.has(key)) {
            skippedExistingLibraryItems += 1;
            continue;
          }
          if (orgLibraryItemCount >= orgLibraryLimit) {
            skippedOverflowLibraryItems += 1;
            continue;
          }
          await deps.createSharedLibraryPlacement({
            kind: "asset",
            title,
            placement,
          });
          existingKeys.add(key);
          orgLibraryItemCount += 1;
          publishedProps += 1;
        }

        if (skippedOverflowLibraryItems > 0) {
          warnings.push(
            `조직 공용 라이브러리 상한(${orgLibraryLimit}건)을 넘긴 ${skippedOverflowLibraryItems}건은 건너뛰었어요.`,
          );
        }
      }
    } catch (libErr) {
      warnings.push(
        `조직 공용 라이브러리 게시를 일부 건너뛰었어요: ${libErr instanceof Error ? libErr.message : "요청 제한 또는 서버 오류"}`,
      );
    }
  }

  return Object.freeze({
    organizationId,
    worldviewId,
    worldviewTitle,
    createdWorldview,
    finalRevision: revision,
    myPermission: detail.myPermission,
    addedCharacters,
    updatedCharacters,
    skippedOverflowCharacters,
    workLinked,
    publishedLocations,
    publishedProps,
    skippedExistingLibraryItems,
    warnings: Object.freeze(warnings),
  });
}
