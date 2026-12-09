import { useLayoutEffect, useRef, useState } from "react";

import { useScenarioDeviceScope, type ScenarioDeviceGuard } from "./scenario-device-store";
import {
  DEFAULT_SCENARIO_RUNTIME_CONFIG,
  importLegacyScenarioRuntimeConfig,
  loadSavedScenarioRuntimeConfig,
  saveScenarioRuntimeConfig,
  type ScenarioRuntimeConfig,
} from "./scenario-runtime-endpoint-client";

type ConfigUpdate = Partial<ScenarioRuntimeConfig> | ((previous: ScenarioRuntimeConfig) => ScenarioRuntimeConfig);

/** 입력은 즉시 보존하되 SQLite의 완료 응답을 받은 작업만 저장 성공으로 알린다. */
export function useScenarioRuntimeConfig(actorId: string | null) {
  const { epoch: deviceEpoch, capture: captureDeviceScope } = useScenarioDeviceScope(actorId);
  const [config, setConfig] = useState(DEFAULT_SCENARIO_RUNTIME_CONFIG);
  const [ready, setReady] = useState(actorId === null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const current = useRef(config);
  const readyRef = useRef(actorId === null);
  const edits = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useLayoutEffect(() => {
    const valid = captureDeviceScope();
    let active = true;
    const stillCurrent = () => active && valid();
    readyRef.current = actorId === null;
    setReady(actorId === null);
    edits.current = 0;
    queue.current = Promise.resolve();
    current.current = DEFAULT_SCENARIO_RUNTIME_CONFIG;
    setConfig(DEFAULT_SCENARIO_RUNTIME_CONFIG);
    setError("");
    if (actorId) {
      void loadSavedScenarioRuntimeConfig(actorId, stillCurrent).then((loaded) => {
        if (!stillCurrent() || edits.current !== 0) return;
        current.current = loaded;
        setConfig(loaded);
        readyRef.current = true;
        setReady(true);
      }).catch(() => {
        if (stillCurrent()) setError("연결 설정을 읽지 못했어요. 기존 설정을 보존했으며 다시 읽은 뒤 편집할 수 있어요.");
      });
    }
    return () => { active = false; };
  }, [actorId, deviceEpoch, captureDeviceScope, reload]);

  function updateConfig(update: ConfigUpdate, additional?: ScenarioDeviceGuard): Promise<boolean> {
    const valid = captureDeviceScope();
    const stillCurrent = () => valid() && (additional?.() ?? true);
    if (!stillCurrent() || !readyRef.current) return Promise.resolve(false);
    const next = typeof update === "function" ? update(current.current) : { ...current.current, ...update };
    current.current = next;
    setConfig(next);
    const sequence = ++edits.current;
    if (!actorId) {
      setError("로그인하지 않은 연결 설정은 현재 화면에서만 사용해요. 기기 저장은 완료되지 않았어요.");
      return Promise.resolve(false);
    }
    const save = queue.current.then(async () => {
      if (!stillCurrent()) return false;
      const saved = await saveScenarioRuntimeConfig(next, actorId, stillCurrent);
      if (stillCurrent() && edits.current === sequence) {
        setError(saved ? "" : "연결 설정을 기기에 저장하지 못했어요. 현재 입력은 유지했으며 다시 저장해 주세요.");
      }
      return saved && stillCurrent();
    });
    queue.current = save.catch(() => undefined);
    return save;
  }

  async function importLegacy(): Promise<void> {
    const valid = captureDeviceScope();
    if (!valid() || !readyRef.current) return;
    if (edits.current !== 0) { setError("현재 수정한 연결 설정을 보존했어요. 이전 설정으로 덮어쓰지 않았어요."); return; }
    readyRef.current = false;
    setReady(false);
    let canResume = false;
    try {
      const imported = await importLegacyScenarioRuntimeConfig(actorId, valid);
      if (!valid()) return;
      if (!imported) { canResume = true; setError("이미 기기에 저장된 설정이 있거나 가져올 이전 설정이 없어요."); return; }
      const loaded = await loadSavedScenarioRuntimeConfig(actorId, valid);
      if (!valid()) return;
      current.current = loaded;
      setConfig(loaded);
      setError("");
      canResume = true;
    } catch (cause) {
      if (valid()) setError(cause instanceof Error ? cause.message : "이전 설정을 가져오지 못했어요. 원문은 보존했어요.");
    } finally {
      if (valid()) { readyRef.current = canResume; setReady(canResume); }
    }
  }

  return { config, ready, error, updateConfig, importLegacy, retry: () => setReload((value) => value + 1), capture: captureDeviceScope };
}
