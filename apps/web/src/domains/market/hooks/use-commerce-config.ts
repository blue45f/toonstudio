import { useEffect, useState } from "react";

import {
  getCommerceConfig,
  type CommerceConfigResponse,
} from "../commerce-api";

let snapshot: CommerceConfigResponse | null = null;
let lastLoadedAt = 0;
let inFlight: Promise<CommerceConfigResponse> | null = null;
const listeners = new Set<(value: CommerceConfigResponse) => void>();
const MAX_AGE_MS = 15_000;

function publish(value: CommerceConfigResponse) {
  snapshot = value;
  lastLoadedAt = Date.now();
  for (const listener of listeners) listener(value);
}

export function refreshCommerceConfig(): Promise<CommerceConfigResponse> {
  if (inFlight) return inFlight;
  inFlight = getCommerceConfig()
    .then((value) => {
      publish(value);
      return value;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

export function useCommerceConfig() {
  const [config, setConfig] = useState<CommerceConfigResponse | null>(snapshot);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let subscribed = true;
    const onFailure = () => {
      if (subscribed) setFailed(true);
    };
    const onValue = (value: CommerceConfigResponse) => {
      setConfig(value);
      setFailed(false);
    };
    listeners.add(onValue);
    if (!snapshot || Date.now() - lastLoadedAt > MAX_AGE_MS) {
      void refreshCommerceConfig().catch(onFailure);
    }
    const onChanged = () => {
      lastLoadedAt = 0;
      void refreshCommerceConfig().catch(onFailure);
    };
    window.addEventListener("toonspectrum:commerce-config-changed", onChanged);
    return () => {
      subscribed = false;
      listeners.delete(onValue);
      window.removeEventListener("toonspectrum:commerce-config-changed", onChanged);
    };
  }, []);

  return {
    config,
    loading: config === null && !failed,
    failed: config === null && failed,
    isPaidMode: config?.operationMode === "paid",
  };
}
