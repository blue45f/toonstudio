import { z } from "zod";

import { StudioProjectSpaceSubjectSchema } from "./studio-project-space-authority";
import type { StudioProjectSpaceGatewayScope } from "./studio-project-space-gateway-scope";
import { STUDIO_LIVE_ACCESS_CACHE_MS } from "./studio-live-gateway-constants";

const payload = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("presence"), state: z.enum(["active", "idle", "away"]) }).strict(),
  z.object({ kind: z.literal("cursor"), x: z.number().finite().min(-1_000_000).max(1_000_000), y: z.number().finite().min(-1_000_000).max(1_000_000) }).strict(),
]);
const inputSchema = z.object({ subject: StudioProjectSpaceSubjectSchema, payload }).strict();

interface ProjectSpacePeerSocket {
  readonly id: string;
  readonly connected: boolean;
  readonly rooms: ReadonlySet<string>;
  to(room: string): { emit(event: "studio:project-space:peer", value: ProjectSpacePeerEnvelope): unknown };
}

interface ProjectSpacePeerEnvelope {
  readonly subject: StudioProjectSpaceGatewayScope["subject"];
  readonly senderConnectionId: string;
  readonly payload: z.infer<typeof payload>;
}

/** Only the socket that is already in this project's event room may route ephemeral peers.
 * Initial or renewed scope must come from the authenticated admission/lease control path.
 * No database or distributed discovery is performed on the cursor path. No durable data here.
 * Invalidation must be applied through the control path after any ACL/session/project change.
 */
export function createStudioProjectSpacePeerLane(
  socket: ProjectSpacePeerSocket,
  scope: StudioProjectSpaceGatewayScope,
  isCurrentScope: (scope: StudioProjectSpaceGatewayScope) => boolean,
  now: () => number = Date.now,
) {
  let invalidated = false;
  const expiresAt = Math.min(scope.authorizedAt + STUDIO_LIVE_ACCESS_CACHE_MS, scope.session.expiresAt,
    scope.authority.authorizationExpiresAt === undefined ? Infinity : Date.parse(scope.authority.authorizationExpiresAt));

  return {
    invalidate() { invalidated = true; },
    send(raw: unknown): boolean {
      const request = inputSchema.safeParse(raw);
      if (!request.success || invalidated || !(expiresAt > now()) || !isCurrentScope(scope) || !socket.connected
        || request.data.subject.projectId !== scope.subject.projectId
        || socket.id !== scope.claim.connectionId || !socket.rooms.has(scope.claim.roomKey)) return false;
      socket.to(scope.claim.roomKey).emit("studio:project-space:peer", {
        subject: scope.subject,
        senderConnectionId: scope.claim.connectionId,
        payload: request.data.payload,
      });
      return true;
    },
  };
}
