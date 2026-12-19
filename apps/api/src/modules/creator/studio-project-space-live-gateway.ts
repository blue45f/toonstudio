import { z } from "zod";

import { studioLiveIdentitySecret } from "../../server/session";
import type { CreatorCollaborationRepository } from "./creator-collaboration.repository";
import type { ProductionCollaborationService } from "../production-collaboration/production-collaboration.service";
import { createStudioProjectSpaceIdentityAdapter } from "./studio-project-space-identity-adapter";
import {
  admitStudioProjectSpaceScope,
  type ProjectSpaceGatewayAuthority,
  type StudioProjectSpaceGatewayScope,
} from "./studio-project-space-gateway-scope";
import type { StudioProjectSpaceChatMessage } from "./studio-project-space-live-chat";
import { createStudioProjectSpacePeerLane } from "./studio-project-space-presence";
import type { StudioLiveAuthPrincipal, StudioLiveSocket } from "./studio-live.protocol";

const joinSchema = z.object({
  subject: z.object({ kind: z.literal("project-space"), projectId: z.string() }).strict(),
  clientInstanceId: z.string(),
}).strict();

export interface StudioProjectSpaceLiveSession {
  readonly scope: StudioProjectSpaceGatewayScope;
  readonly auth: ProjectSpaceGatewayAuthority;
  readonly lane: ReturnType<typeof createStudioProjectSpacePeerLane>;
  readonly adapter: ReturnType<typeof createStudioProjectSpaceIdentityAdapter>;
  readonly chatSentAt: number[];
}

export interface StudioProjectSpaceLiveHost {
  readonly sessions: Map<string, StudioProjectSpaceLiveSession>;
  readonly chats: Map<string, {
    latest: number;
    readonly entries: Array<{
      readonly dedupeKey: string;
      readonly message: StudioProjectSpaceChatMessage;
    }>;
  }>;
  readonly projects: Pick<ProductionCollaborationService, "getProject">;
  readonly collaboration: Pick<CreatorCollaborationRepository, "getAuthorization">;
  readonly locks: { withWorkMutation<T>(key: string, operation: () => Promise<T>): Promise<T> };
  principal(client: StudioLiveSocket): StudioLiveAuthPrincipal | undefined;
  revalidate(client: StudioLiveSocket): Promise<boolean>;
}

function authorityFor(host: StudioProjectSpaceLiveHost, client: StudioLiveSocket): ProjectSpaceGatewayAuthority {
  let session: { userId: string; expiresAt: number } | null = null;
  const readPrincipal = () => {
    const principal = host.principal(client);
    if (!principal || principal.expiresAt <= Date.now()) {
      session = null;
      return null;
    }
    if (!session || session.userId !== principal.userId || session.expiresAt !== principal.expiresAt) {
      session = { userId: principal.userId, expiresAt: principal.expiresAt };
    }
    return session;
  };
  return {
    async revalidateSession() {
      if (!(await host.revalidate(client))) {
        session = null;
        return null;
      }
      return readPrincipal();
    },
    currentSession() {
      return readPrincipal();
    },
    readers: {
      readProject: (actorId, projectId) => host.projects.getProject(actorId, projectId),
      readWorkAuthorization: (actorId, workId) => host.collaboration.getAuthorization(actorId, workId),
    },
    now: () => Date.now(),
  };
}

export async function joinStudioProjectSpace(
  host: StudioProjectSpaceLiveHost,
  client: StudioLiveSocket,
  body: unknown,
): Promise<{ joined: true; projectId: string } | null> {
  const parsed = joinSchema.safeParse(body);
  if (!parsed.success || host.sessions.has(client.id)) return null;
  const auth = authorityFor(host, client);
  const adapter = createStudioProjectSpaceIdentityAdapter(client, client.nsp, host.locks);
  let scope: StudioProjectSpaceGatewayScope | null;
  try {
    scope = await admitStudioProjectSpaceScope({
      subject: parsed.data.subject,
      connectionId: client.id,
      clientInstanceId: parsed.data.clientInstanceId,
      identitySecret: studioLiveIdentitySecret(),
      auth,
      adapter,
      isCurrentTransition: () => client.connected,
    });
  } catch {
    return null;
  }
  if (!scope) return null;
  try {
    await client.join(scope.claim.roomKey);
  } catch {
    await adapter.release(scope.claim);
    return null;
  }
  if (!client.rooms.has(scope.claim.roomKey)) {
    await adapter.release(scope.claim);
    return null;
  }
  const lane = createStudioProjectSpacePeerLane(client, scope, (current) => host.sessions.get(client.id)?.scope === current);
  host.sessions.set(client.id, { scope, auth, lane, adapter, chatSentAt: [] });
  return { joined: true, projectId: scope.subject.projectId };
}

export function relayStudioProjectSpacePeer(
  host: StudioProjectSpaceLiveHost,
  client: StudioLiveSocket,
  body: unknown,
): boolean {
  const session = host.sessions.get(client.id);
  return session ? session.lane.send(body) : false;
}

export async function leaveStudioProjectSpace(
  host: StudioProjectSpaceLiveHost,
  client: StudioLiveSocket,
): Promise<void> {
  const session = host.sessions.get(client.id);
  if (!session) return;
  host.sessions.delete(client.id);
  session.lane.invalidate();
  try {
    await client.leave(session.scope.claim.roomKey);
  } catch {
    client.disconnect(true);
  }
  await session.adapter.release(session.scope.claim);
}
