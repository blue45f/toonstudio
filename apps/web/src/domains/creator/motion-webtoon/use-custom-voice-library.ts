import { useEffect, useRef, useState } from "react";
import type { CustomVoice, CustomVoiceCreate, CustomVoiceList } from "@toonstudio/contracts/custom-voice";
import { customVoiceClient } from "./custom-voice-client";

interface State { owner: string | null; kind: "loading" | "ready" | "error"; result?: CustomVoiceList; busy?: boolean; failedAction?: boolean }
const EMPTY_VOICES: readonly CustomVoice[] = Object.freeze([]);

export function useCustomVoiceLibrary(ownerId: string | null) {
  const [state, setState] = useState<State>({ owner: ownerId, kind: "loading" });
  const [reload, setReload] = useState(0);
  const live = useRef({ owner: ownerId, mounted: true, revision: 0, action: false });
  live.current.owner = ownerId;
  useEffect(() => { const value = live.current; value.mounted = true; return () => { value.mounted = false; }; }, []);
  useEffect(() => {
    const controller = new AbortController(); const revision = ++live.current.revision;
    live.current.action = false;
    setState({ owner: ownerId, kind: "loading" });
    if (ownerId) void customVoiceClient.list(controller.signal).then((result) => {
      if (!controller.signal.aborted && live.current.owner === ownerId && live.current.revision === revision) setState({ owner: ownerId, kind: "ready", result });
    }, () => { if (!controller.signal.aborted && live.current.owner === ownerId && live.current.revision === revision) setState({ owner: ownerId, kind: "error" }); });
    return () => controller.abort();
  }, [ownerId, reload]);
  const current = state.owner === ownerId ? state : { owner: ownerId, kind: "loading" as const };
  const apply = async (operation: () => Promise<CustomVoice>) => {
    if (!ownerId || !live.current.mounted || live.current.owner !== ownerId || live.current.action || current.kind !== "ready") return false;
    live.current.action = true;
    const revision = ++live.current.revision;
    setState((previous) => ({ ...previous, busy: true, failedAction: false }));
    try {
      const voice = await operation();
      if (live.current.mounted && live.current.owner === ownerId && live.current.revision === revision) setState((previous) => {
        if (!previous.result) return previous;
        return { ...previous, busy: false, result: { ...previous.result, voices: [voice, ...previous.result.voices.filter((item) => item.id !== voice.id)] } };
      });
      return true;
    } catch {
      if (live.current.mounted && live.current.owner === ownerId && live.current.revision === revision) setState((previous) => ({ ...previous, busy: false, failedAction: true }));
      return false;
    } finally { if (live.current.owner === ownerId && live.current.revision === revision) live.current.action = false; }
  };
  return { kind: current.kind, configured: current.result?.configured ?? false, voices: current.result?.voices ?? EMPTY_VOICES,
    busy: current.busy ?? false, failedAction: current.failedAction ?? false,
    reload: () => { if (!live.current.action) setReload((value) => value + 1); },
    create: (input: Omit<CustomVoiceCreate, "expectedOwnerId">) => apply(() => customVoiceClient.create({ ...input, expectedOwnerId: ownerId ?? "" })),
    refresh: (id: string) => apply(() => customVoiceClient.refresh(id)),
    remove: (id: string) => apply(() => customVoiceClient.remove(id)),
  };
}
export type CustomVoiceLibrary = ReturnType<typeof useCustomVoiceLibrary>;
