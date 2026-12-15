import { useCallback, useEffect, useRef, useState } from "react";
import { installStudioUnloadGuard } from "../workspace/unsaved-work-guard";
import type { MotionEpisode } from "./motion-webtoon-model";
import { motionEpisodeDeviceRepository } from "./motion-webtoon-device-storage";
import { saveMotionEpisode } from "./motion-webtoon-storage";

interface Snapshot { readonly episode: MotionEpisode; readonly revision: number }
export type MotionEpisodeSaveState = "saved" | "pending" | "saving" | "error";
type StorageKind = "device" | "local";
interface Options {
  readonly requireDevice: boolean;
  readonly saveDevice?: (episode: MotionEpisode) => Promise<void>;
  readonly saveLegacy?: (episode: MotionEpisode) => boolean;
  readonly onSaved?: (episodeId: string, storage: StorageKind) => void;
  readonly delayMs?: number;
}

/** 현재 편집 세대의 저장만 UI에 반영한다. 이전 회차의 늦은 영수증은 새 회차 상태를 바꾸지 않는다. */
export function useMotionEpisodeAutosave(initialEpisode: MotionEpisode, options: Options) {
  const [state, setState] = useState<MotionEpisodeSaveState>("saved");
  const active = useRef({ episode: initialEpisode, revision: 0, durable: 0, requireDevice: options.requireDevice });
  const pending = useRef<Snapshot | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const currentOptions = useRef(options); currentOptions.current = options;
  const clearTimer = useCallback(() => { if (timer.current !== null) { clearTimeout(timer.current); timer.current = null; } }, []);

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimer();
    const snapshot = pending.current;
    if (!snapshot) return inFlight.current ?? active.current.durable === active.current.revision;
    pending.current = null;
    const requireDevice = active.current.requireDevice;
    const selected = currentOptions.current;
    const isCurrent = () => mounted.current && active.current.episode.id === snapshot.episode.id && active.current.revision === snapshot.revision;
    if (isCurrent()) setState("saving");
    const work = (async () => {
      let storage: StorageKind | null = null;
      try {
        // Worker가 없는 브라우저는 기존 작은 localStorage 원고만 지원한다. 기기 원고의 실패를 성공으로 바꾸지 않는다.
        if (!selected.saveDevice && typeof Worker === "undefined") throw new Error("기기 저장을 사용할 수 없습니다.");
        await (selected.saveDevice ?? motionEpisodeDeviceRepository.save)(snapshot.episode);
        storage = "device";
      } catch {
        if (!requireDevice && (selected.saveLegacy ?? saveMotionEpisode)(snapshot.episode)) storage = "local";
      }
      if (isCurrent()) {
        if (storage) {
          active.current.durable = snapshot.revision;
          active.current.requireDevice = storage === "device";
          setState("saved");
          currentOptions.current.onSaved?.(snapshot.episode.id, storage);
        } else setState("error");
      }
      return storage !== null;
    })();
    inFlight.current = work;
    try { return await work; } finally { if (inFlight.current === work) inFlight.current = null; }
  }, [clearTimer]);

  const schedule = useCallback((episode: MotionEpisode) => {
    const current = active.current;
    if (episode.id !== current.episode.id) {
      void flush();
      current.requireDevice = false;
    }
    current.episode = episode;
    current.revision += 1;
    pending.current = { episode, revision: current.revision };
    if (mounted.current) setState("pending");
    clearTimer();
    timer.current = setTimeout(() => { void flush(); }, currentOptions.current.delayMs ?? 600);
  }, [clearTimer, flush]);

  const retry = useCallback(() => {
    pending.current = { episode: active.current.episode, revision: active.current.revision };
    return flush();
  }, [flush]);

  useEffect(() => {
    mounted.current = true;
    const removeGuard = installStudioUnloadGuard({ target: window, hasUnsavedWork: () => active.current.revision !== active.current.durable });
    return () => {
      mounted.current = false;
      void flush();
      removeGuard();
    };
  }, [flush]);
  return { state, schedule, flush, retry };
}
