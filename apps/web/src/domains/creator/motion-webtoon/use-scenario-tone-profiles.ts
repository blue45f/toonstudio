import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  DEFAULT_TONE_STYLE_PROFILES, type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";
import {
  MAX_TONE_FILE_BYTES, parseToneStyleFileContent,
} from "@toonstudio/studio-format-gateway/docx-scenario-extractor";

import { scenarioNodeStorage, type ScenarioNodeStorage } from "./scenario-node-storage";
import { scenarioStorageFailureMessage, ScenarioStorageUserError } from "./scenario-storage-error";

interface ToneScope { readonly actorId: string | null; active: boolean }
export function useScenarioToneProfiles(
  actorId: string | null, storage: ScenarioNodeStorage = scenarioNodeStorage,
) {
  const [profiles, setProfiles] = useState<readonly ToneStyleProfile[]>(DEFAULT_TONE_STYLE_PROFILES);
  const current = useRef(profiles);
  const scope = useRef<ToneScope>({ actorId, active: true });
  const [loading, setLoading] = useState(Boolean(actorId));
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const isCurrent = useCallback((target: ToneScope) => target.active && scope.current === target, []);
  const publish = useCallback((next: readonly ToneStyleProfile[]) => { current.current = next; setProfiles(next); }, []);
  useLayoutEffect(() => {
    const target: ToneScope = { actorId, active: true };
    scope.current = target;
    publish(DEFAULT_TONE_STYLE_PROFILES);
    setLoading(Boolean(actorId));
    setWarning(null);
    setBusy(false);
    if (actorId) {
      void storage.loadTones(actorId).then(
        (next) => { if (isCurrent(target)) publish(next); },
        (cause: unknown) => {
          if (isCurrent(target)) setWarning(scenarioStorageFailureMessage(cause, "tone"));
        },
      ).finally(() => { if (isCurrent(target)) setLoading(false); });
    }
    return () => { target.active = false; };
  }, [actorId, storage, isCurrent, publish]);

  const importFile = async (file: File): Promise<ToneStyleProfile | null> => {
    const target = scope.current;
    if (loading || busy) return null;
    setBusy(true);
    try {
      if (file.size > MAX_TONE_FILE_BYTES) throw new Error(".ton 문체 파일은 64KiB 이하여야 해요.");
      const raw = await file.text();
      if (!isCurrent(target)) return null;
      const parsed = parseToneStyleFileContent(raw, file.name);
      const profile: ToneStyleProfile = { id: "custom-ton-" + crypto.randomUUID(), ...parsed };
      const next = await storage.saveTones(target.actorId, [profile], current.current).catch((cause: unknown) => {
        throw new ScenarioStorageUserError(scenarioStorageFailureMessage(cause, "tone"));
      });
      if (!isCurrent(target)) return null;
      publish(next);
      setWarning(target.actorId ? null : "게스트 문체는 이 화면에서만 유지돼요. .ton 파일을 보관해 주세요.");
      return profile;
    } finally {
      if (isCurrent(target)) setBusy(false);
    }
  };
  const importLegacy = async (): Promise<boolean> => {
    const target = scope.current;
    if (!target.actorId || loading || busy) return false;
    setBusy(true);
    try {
      const legacy = await import("./scenario-node-legacy-import");
      if (!isCurrent(target)) return false;
      const saved = legacy.readLegacyScenarioTonesForImport(target.actorId);
      if (saved.length === 0) throw new ScenarioStorageUserError("이 계정의 이전 기기 문체가 없어요. .ton 파일로도 가져올 수 있어요.");
      const next = await storage.saveTones(target.actorId, saved);
      if (!isCurrent(target)) return false;
      publish(next);
      setWarning(null);
      return true;
    } catch (cause) {
      if (isCurrent(target)) setWarning(scenarioStorageFailureMessage(cause, "tone"));
      return false;
    } finally {
      if (isCurrent(target)) setBusy(false);
    }
  };
  const retry = async (): Promise<void> => {
    const target = scope.current;
    if (!target.actorId || busy) return;
    setBusy(true);
    try {
      await storage.retry();
      const next = await storage.loadTones(target.actorId);
      if (!isCurrent(target)) return;
      publish(next);
      setWarning(null);
    } catch (cause) {
      if (isCurrent(target)) setWarning(scenarioStorageFailureMessage(cause, "tone"));
    } finally {
      if (isCurrent(target)) setBusy(false);
    }
  };
  return { profiles, loading, busy, warning, importFile, importLegacy, retry };
}
