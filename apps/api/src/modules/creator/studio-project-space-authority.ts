import { z } from "zod";

import type { ProductionProjectRecord } from "../production-collaboration/production-collaboration.repository";
import type { CreatorCollaborationAuthorizationSnapshot } from "./creator-collaboration.repository";
import { isStudioLiveAuthorizationLeaseCurrent, studioLiveAuthorizationExpiresAt } from "./studio-live-gateway-constants";

function isCanonicalProjectSpaceId(id: string): boolean {
  return id.trim() === id && id !== "." && id !== ".." && !id.includes("\\")
    && Array.from(id).every((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    });
}

// This subject is deliberately not accepted by the legacy work join protocol.
export const StudioProjectSpaceSubjectSchema = z.object({
  kind: z.literal("project-space"),
  projectId: z.string().min(1).max(160).refine(isCanonicalProjectSpaceId),
}).strict();

interface ProjectSpaceAuthorityReaders {
  readProject(actorId: string, projectId: string): Promise<ProductionProjectRecord>;
  readWorkAuthorization(actorId: string, workId: string): Promise<CreatorCollaborationAuthorizationSnapshot>;
}

export async function authorizeStudioProjectSpace(
  principalUserId: string,
  subject: unknown,
  readers: ProjectSpaceAuthorityReaders,
  now: () => number = Date.now,
) {
  const parsed = StudioProjectSpaceSubjectSchema.safeParse(subject);
  if (!parsed.success || !principalUserId) return null;
  const { projectId } = parsed.data;
  const { aggregate, access } = await readers.readProject(principalUserId, projectId);
  if (!access.view || aggregate.projectId !== projectId || !aggregate.workId) return null;
  const aclWorkId = aggregate.workId;
  const work = await readers.readWorkAuthorization(principalUserId, aclWorkId);
  if (work.workId !== aclWorkId || work.viewer.userId !== principalUserId || work.viewer.status !== "active" || !work.viewer.capabilities.view
    || !isStudioLiveAuthorizationLeaseCurrent(studioLiveAuthorizationExpiresAt(work.authorizationExpiresAt), now())) return null;

  // ACL lookup IDs and transport/document identities never substitute for each other.
  const scope = JSON.stringify([projectId]);
  return {
    projectId, aclWorkId, userId: principalUserId,
    spatialScopeId: projectId,
    canComment: access.comment === true && work.viewer.capabilities.comment === true,
    roomKey: `studio-project-space:v1:${scope}`,
    documentKey: `studio-project-space-document:v1:${scope}`,
    authorizationEpoch: work.authorizationEpoch,
    authorizationExpiresAt: work.authorizationExpiresAt,
  } as const;
}
