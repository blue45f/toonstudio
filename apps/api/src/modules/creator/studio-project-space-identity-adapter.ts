import {
  projectSpaceDistributedIdentityRoom,
  type StudioProjectSpaceIdentityAdapter,
  type StudioProjectSpaceIdentityClaim,
} from "./studio-project-space-gateway-scope";
import { STUDIO_LIVE_ADAPTER_DISCOVERY_TIMEOUT_MS } from "./studio-live-gateway-constants";

export interface ProjectSpaceIdentitySocketData {
  studioProjectSpaceClaim?: StudioProjectSpaceIdentityClaim;
}

interface ProjectSpaceIdentitySocket {
  readonly id: string;
  readonly connected: boolean;
  readonly rooms: ReadonlySet<string>;
  readonly data: ProjectSpaceIdentitySocketData;
  join(room: string): void | Promise<void>;
  leave(room: string): void | Promise<void>;
  disconnect(close: true): unknown;
}

interface ProjectSpaceIdentityNamespace {
  in(room: string): { fetchSockets(): Promise<readonly Pick<ProjectSpaceIdentitySocket, "id" | "data">[]> };
}

interface ProjectSpaceIdentityLock {
  withWorkMutation<T>(key: string, task: () => Promise<T>): Promise<T>;
}

async function bounded<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Project space identity adapter timed out")), timeoutMs);
      timer.unref?.();
    })]);
  } finally {
    clearTimeout(timer);
  }
}

function isOccupied(peer: Pick<ProjectSpaceIdentitySocket, "id" | "data">, claim: StudioProjectSpaceIdentityClaim): boolean {
  const observed = peer.data.studioProjectSpaceClaim;
  // A discovered room member without valid matching metadata is an uncertain adapter state.
  if (!observed || observed.connectionId !== peer.id || projectSpaceDistributedIdentityRoom(observed) !== projectSpaceDistributedIdentityRoom(claim)) return true;
  return observed.claimId !== claim.claimId || peer.id !== claim.connectionId;
}

/** Socket.IO cluster backend using the normal SQL advisory lock. The key is an opaque dedicated
 * identity scope; withWorkMutation only takes an advisory lock and does not change stored work.
 * Does not attach sockets to the peer event room or register any event handlers. */
export function createStudioProjectSpaceIdentityAdapter(
  socket: ProjectSpaceIdentitySocket,
  namespace: ProjectSpaceIdentityNamespace,
  lock: ProjectSpaceIdentityLock,
  timeoutMs = STUDIO_LIVE_ADAPTER_DISCOVERY_TIMEOUT_MS,
): StudioProjectSpaceIdentityAdapter {
  const ownsLocal = (claim: StudioProjectSpaceIdentityClaim) =>
    socket.connected && socket.data.studioProjectSpaceClaim === claim
      && socket.rooms.has(projectSpaceDistributedIdentityRoom(claim));

  const release = async (claim: StudioProjectSpaceIdentityClaim) => {
    if (socket.data.studioProjectSpaceClaim !== claim) return;
    // Keep the local exact claim until the leave settles to prevent same-socket reuse.
    try {
      await bounded(Promise.resolve().then(() => socket.leave(projectSpaceDistributedIdentityRoom(claim))), timeoutMs);
    } catch {
      socket.disconnect(true);
    } finally {
      if (socket.data.studioProjectSpaceClaim === claim) delete socket.data.studioProjectSpaceClaim;
    }
  };

  return {
    async reserve(claim) {
      if (claim.connectionId !== socket.id || !socket.connected || socket.data.studioProjectSpaceClaim) return false;
      const room = projectSpaceDistributedIdentityRoom(claim);
      try {
        return await bounded(lock.withWorkMutation(room, async () => {
          if (!socket.connected || socket.data.studioProjectSpaceClaim) return false;
          socket.data.studioProjectSpaceClaim = claim;
          try {
            await bounded(Promise.resolve().then(() => socket.join(room)), timeoutMs);
            const peers = await bounded(namespace.in(room).fetchSockets(), timeoutMs);
            if (!ownsLocal(claim) || !peers.some((peer) => peer.id === socket.id)
              || peers.some((peer) => isOccupied(peer, claim))) {
              await release(claim);
              return false;
            }
            return true;
          } catch {
            // Join or discovery may still resolve after the timeout; close the socket so it
            // cannot receive or advertise a stale distributed claim on a late completion.
            socket.disconnect(true);
            if (socket.data.studioProjectSpaceClaim === claim) delete socket.data.studioProjectSpaceClaim;
            return false;
          }
        }), timeoutMs * 3);
      } catch {
        socket.disconnect(true);
        // The transaction may fail after the callback already joined the identity room.
        await release(claim);
        return false;
      }
    },
    release,
    owns: async (claim) => ownsLocal(claim),
  };
}
