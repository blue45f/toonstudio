import type {
  OrgWorldview, OrgWorldviewChange, OrgWorldviewCommandInput, OrgWorldviewDetail,
  OrgWorldviewMutationResult, WorldviewPermission,
} from "@toonstudio/contracts/org-worldview";
import type {
  SharedLibraryCommandInput, SharedLibraryItem, SharedLibraryViewerContext,
} from "@toonstudio/contracts/production-shared-library";
import { api } from "@/platform/api";

const root = "/production/organizations";
const path = (id: string): string => `${root}/${encodeURIComponent(id)}`;
const worldviewPath = (organizationId: string, worldviewId: string): string =>
  `${path(organizationId)}/worldviews/${encodeURIComponent(worldviewId)}`;

export type OrgWorldviewListItem = OrgWorldview & { myPermission: WorldviewPermission };

export function listOrgWorldviews(organizationId: string): Promise<{ worldviews: readonly OrgWorldviewListItem[] }> {
  return api.get(`${path(organizationId)}/worldviews`);
}
export function createOrgWorldview(organizationId: string, input: { title: string; summary: string }): Promise<OrgWorldviewMutationResult> {
  return api.post(`${path(organizationId)}/worldviews`, { ...input, mutationId: crypto.randomUUID() });
}
export function getOrgWorldview(organizationId: string, worldviewId: string): Promise<OrgWorldviewDetail> {
  return api.get(worldviewPath(organizationId, worldviewId));
}
export function commandOrgWorldview(organizationId: string, worldviewId: string, expectedRevision: number, command: OrgWorldviewCommandInput): Promise<OrgWorldviewMutationResult> {
  return api.post(`${worldviewPath(organizationId, worldviewId)}/commands`, { ...command, expectedRevision, mutationId: crypto.randomUUID() });
}
export function listOrgWorldviewChanges(organizationId: string, worldviewId: string, since?: string): Promise<{ changes: readonly OrgWorldviewChange[] }> {
  const query = since ? `?since=${encodeURIComponent(since)}` : "";
  return api.get(`${worldviewPath(organizationId, worldviewId)}/changes${query}`);
}
export function listSharedLibrary(query: { workId?: string; workspaceId?: string }): Promise<{ items: readonly SharedLibraryItem[]; context: SharedLibraryViewerContext }> {
  const params = new URLSearchParams();
  if (query.workId) params.set("workId", query.workId);
  if (query.workspaceId) params.set("workspaceId", query.workspaceId);
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return api.get(`/production/shared-library${suffix}`);
}
export function createSharedLibraryPlacement(input: {
  kind: "asset" | "brush" | "template"; title: string;
  placement: { scope: "personal" | "work" | "team" | "organization" | "market";
    workId: string | null; workspaceId: string | null; organizationId: string | null };
}): Promise<SharedLibraryItem> {
  return api.post("/production/shared-library", input);
}
export function commandSharedLibrary(command: SharedLibraryCommandInput): Promise<{ item?: SharedLibraryItem; removed?: boolean }> {
  return api.post("/production/shared-library/commands", command);
}
