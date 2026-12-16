import type { CharacterOutputHost } from "../../sculpt-workspace/character-sculpt-ui-contract";

type HostFields = Partial<Record<keyof CharacterOutputHost, unknown>>;

/**
 * Expose only the ports exercised by a test as a poser host, including optional
 * character output ports. Keep the original object and its inferred spy types;
 * nested VRM and viewport doubles need not implement the entire runtime.
 */
export function vrmPoserHostFixture<T extends HostFields>(fields: T): T & CharacterOutputHost {
  return fields as T & CharacterOutputHost;
}
