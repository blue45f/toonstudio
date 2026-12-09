import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { buildMotionCloudDialogueRequest, motionDialogueFingerprint, motionDialogueInputKey,
  MotionDialogueError, type MotionCloudVoice, type MotionCloudVoiceSettings, type MotionDialogueIssue } from "./motion-dialogue-cloud-model";
import { motionDialogueDeviceRepository as repository, withMotionDialogueLock, type MotionStoredDialogue } from "./motion-dialogue-device-store";
import type { MotionEpisode } from "./motion-webtoon-model";
import { motionDialogueRecoveryStore as recoveries } from "./motion-dialogue-recovery";
import { decodeMotionDialogueWave } from "./motion-dialogue-wave";
import { useCustomVoiceLibrary } from "./use-custom-voice-library";

interface Preferences { scope: string; loaded: boolean; voices: MotionCloudVoiceSettings; issue: boolean }
interface RenderState {
  key: string; kind: "loading" | "idle" | "generating" | "ready" | "error";
  fingerprint?: string; result?: MotionStoredDialogue; saved?: boolean; issue?: MotionDialogueIssue;
  progress?: number; saving?: boolean;
}
const EMPTY_VOICES: MotionCloudVoiceSettings = Object.freeze({});

export function useMotionCloudDialogue(episode: MotionEpisode) {
  const { data: session, ready } = useSession();
  const ownerId = ready ? session?.user.id ?? null : null;
  const customVoices = useCustomVoiceLibrary(ownerId);
  const scope = JSON.stringify([ownerId, episode.id]);
  useSyncExternalStore(recoveries.subscribe, recoveries.getRevision, () => 0);
  const recoverySlot = ownerId ? recoveries.read({ ownerId, episodeId: episode.id }) : null;
  const [recoverySavingScope, setRecoverySavingScope] = useState<string | null>(null);
  const recoverySaving = recoverySavingScope === scope;
  const [preferences, setPreferences] = useState<Preferences>({ scope, loaded: false, voices: {}, issue: false });
  const [reload, setReload] = useState(0);
  const voices = preferences.scope === scope ? preferences.voices : EMPTY_VOICES;
  const preferencesLoaded = preferences.scope === scope && preferences.loaded;
  const preferencesIssue = preferences.scope === scope && preferences.issue;
  const plan = useMemo(() => {
    try { return { request: buildMotionCloudDialogueRequest(episode, voices), issue: null }; }
    catch (cause) { return { request: null, issue: cause instanceof MotionDialogueError ? cause.issue : "timing" as const }; }
  }, [episode, voices]);
  const input = plan.request ? motionDialogueInputKey(episode.id, plan.request) : `invalid:${plan.issue}`;
  const hasRequest = plan.request !== null;
  const customVoiceUnavailable = plan.request?.clips.some((clip) => clip.voice?.startsWith("custom:")
    && (!customVoices.configured || !customVoices.voices.some((voice) => voice.id === clip.voice?.slice(7) && voice.state === "ready" && !voice.revokedAtIso))) ?? false;
  const key = JSON.stringify([scope, input]);
  const [state, setState] = useState<RenderState>({ key, kind: "loading" });
  const live = useRef({ scope, key, mounted: true });
  live.current.scope = scope;
  live.current.key = key;
  const active = useRef<AbortController | null>(null);
  const inputRevision = useRef(0);
  const settingRevision = useRef(0);
  const current: RenderState = state.key === key ? state : { key, kind: "loading" };
  useEffect(() => { if (customVoiceUnavailable) active.current?.abort(); }, [customVoiceUnavailable]);

  useEffect(() => {
    const lifetime = live.current;
    lifetime.mounted = true;
    return () => { lifetime.mounted = false; active.current?.abort(); };
  }, []);

  useEffect(() => {
    let available = true;
    settingRevision.current += 1;
    setPreferences({ scope, loaded: false, voices: {}, issue: false });
    if (ownerId) void repository.loadSettings({ ownerId, episodeId: episode.id }).then((stored) => {
      if (available && live.current.scope === scope) setPreferences({ scope, loaded: true, voices: stored, issue: false });
    }).catch(() => {
      if (available && live.current.scope === scope) setPreferences({ scope, loaded: false, voices: {}, issue: true });
    });
    return () => { available = false; };
  }, [ownerId, episode.id, scope, reload]);

  useEffect(() => {
    let available = true;
    inputRevision.current += 1;
    active.current?.abort();
    setState({ key, kind: "loading" });
    if (ownerId && preferencesLoaded && hasRequest) void (async () => {
      try {
        const fingerprint = await motionDialogueFingerprint(input);
        const recovery = recoveries.read({ ownerId, episodeId: episode.id })?.result;
        if (recovery?.fingerprint === fingerprint) {
          const result = { ...recovery, pcm: decodeMotionDialogueWave(new Uint8Array(await recovery.blob.arrayBuffer())) };
          if (available && live.current.key === key) setState({ key, kind: "ready", fingerprint, result, saved: false });
          return;
        }
        const result = await repository.load({ ownerId, episodeId: episode.id }, fingerprint);
        if (available && live.current.key === key) setState(result
          ? { key, kind: "ready", fingerprint, result, saved: true }
          : { key, kind: "idle", fingerprint });
      } catch {
        if (available && live.current.key === key) setState({ key, kind: "error", issue: "storage" });
      }
    })();
    return () => { available = false; active.current?.abort(); };
  }, [key, input, ownerId, episode.id, preferencesLoaded, reload, hasRequest]);

  const changeVoice = (characterId: string, voice: MotionCloudVoice) => {
    if (!ownerId || !preferencesLoaded) return;
    const next = { ...voices, [characterId]: voice };
    const revision = ++settingRevision.current;
    setPreferences({ scope, loaded: true, voices: next, issue: false });
    void repository.saveSettings({ ownerId, episodeId: episode.id }, next).catch(() => {
      if (live.current.mounted && live.current.scope === scope && settingRevision.current === revision) setPreferences((previous) => ({ ...previous, issue: true }));
    });
  };

  const generate = async () => {
    if (!ownerId || !preferencesLoaded || !plan.request || customVoiceUnavailable || customVoices.busy || !current.fingerprint || current.result || current.issue === "storage" || active.current || recoverySlot || !recoveries.hasCapacity()) return;
    const controller = new AbortController();
    active.current = controller;
    const fingerprint = current.fingerprint;
    const revision = inputRevision.current;
    const request = plan.request;
    const target = { ownerId, episodeId: episode.id };
    const isCurrent = () => live.current.mounted && live.current.key === key && inputRevision.current === revision && !controller.signal.aborted;
    const check = () => { if (!isCurrent()) throw new DOMException("Cancelled", "AbortError"); };
    let failure: MotionDialogueIssue = "storage";
    let reservation: ReturnType<typeof recoveries.reserve> = null;
    setState({ key, kind: "generating", fingerprint, progress: 0 });
    try {
      const outcome = await withMotionDialogueLock(`generation:${scope}:${fingerprint}`, async () => {
        check();
        // 다른 탭에서 먼저 완성했거나 재시도 중 복원된 유료 결과가 있으면 다시 합성하지 않는다.
        const existing = await repository.load(target, fingerprint);
        check();
        if (existing) return { result: existing, saved: true };
        await repository.saveSettings(target, voices);
        check();
        setPreferences((previous) => ({ ...previous, issue: false }));
        failure = "generation";
        const { renderMotionCloudDialogue } = await import("./motion-dialogue-cloud-renderer");
        check();
        reservation = recoveries.reserve(target, fingerprint);
        if (!reservation) throw new MotionDialogueError("storage");
        const result = await renderMotionCloudDialogue(target, fingerprint, request, {
          signal: controller.signal, isCurrent,
          onProgress: (completed, total) => { if (isCurrent()) setState({ key, kind: "generating", fingerprint, progress: completed / Math.max(1, total) }); },
        });
        // 유료 결과는 완료 당시의 입력·계정으로 보존한다. 이후 편집본이나 다른 회차를 바꾸지 않는다.
        recoveries.retain(reservation, result);
        try { await repository.save(target, result); recoveries.clear(target, fingerprint, result.blob); return { result, saved: true }; }
        catch { return { result, saved: false }; }
      });
      if (isCurrent()) setState({ key, kind: "ready", fingerprint, ...outcome });
    } catch (cause) {
      if (live.current.mounted && live.current.key === key && inputRevision.current === revision) setState({ key, kind: "error", fingerprint,
        issue: controller.signal.aborted || (cause instanceof DOMException && cause.name === "AbortError") ? "cancelled" : cause instanceof MotionDialogueError ? cause.issue : failure });
    } finally {
      if (reservation) recoveries.releaseReservation(reservation);
      if (active.current === controller) active.current = null;
    }
  };

  const retrySave = async () => {
    if (!ownerId || !current.result || current.saving) return;
    const result = current.result;
    const revision = inputRevision.current;
    setState({ ...current, saving: true });
    try {
      await withMotionDialogueLock(`generation:${scope}:${result.fingerprint}`, () => repository.save({ ownerId, episodeId: episode.id }, result));
      recoveries.clear({ ownerId, episodeId: episode.id }, result.fingerprint, result.blob);
      if (live.current.mounted && live.current.key === key && inputRevision.current === revision) setState({ key, kind: "ready", fingerprint: result.fingerprint, result, saved: true });
    } catch {
      if (live.current.mounted && live.current.key === key && inputRevision.current === revision) setState({ key, kind: "ready", fingerprint: result.fingerprint, result, saved: false });
    }
  };

  const retryRecoverySave = async () => {
    if (!ownerId || !recoverySlot?.result || recoverySaving) return;
    const captured = recoverySlot;
    const result = recoverySlot.result;
    setRecoverySavingScope(scope);
    try {
      const capturedScope = JSON.stringify([captured.scope.ownerId, captured.scope.episodeId]);
      await withMotionDialogueLock(`generation:${capturedScope}:${result.fingerprint}`, () => repository.save(captured.scope, result));
      recoveries.clear(captured.scope, captured.fingerprint, result.blob);
    } catch { /* 현재 탭 복구 슬롯을 유지하며 다운로드와 저장 재시도를 계속 제공한다. */ }
    finally { if (live.current.mounted) setRecoverySavingScope((pendingScope) => pendingScope === scope ? null : pendingScope); }
  };
  const dismissRecovery = () => {
    if (ownerId && recoverySlot?.result) recoveries.clear({ ownerId, episodeId: episode.id }, recoverySlot.fingerprint, recoverySlot.result.blob);
  };

  return { ...current, voices, changeVoice, generate, retrySave, cancel: () => active.current?.abort(),
    reload: () => setReload((value) => value + 1), signedIn: ownerId !== null, preferencesLoaded, preferencesIssue,
    validationIssue: plan.issue ?? (customVoiceUnavailable ? "custom-voice" as const : null), clipCount: plan.request?.clips.length ?? 0,
    customVoices, customVoiceOwnerKey: ownerId ?? "signed-out",
    recovery: recoverySlot?.result && recoverySlot.fingerprint !== current.result?.fingerprint ? recoverySlot.result : null,
    recoveryBlocked: Boolean(recoverySlot) || !recoveries.hasCapacity(), recoveryFull: !recoverySlot && !recoveries.hasCapacity(),
    recoverySaving, retryRecoverySave, dismissRecovery,
    audio: current.kind === "ready" ? current.result?.pcm ?? null : null };
}
export type MotionCloudDialogueController = ReturnType<typeof useMotionCloudDialogue>;
