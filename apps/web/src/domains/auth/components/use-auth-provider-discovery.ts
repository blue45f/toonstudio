import { useCallback, useEffect, useState } from "react";

import {
  parseAuthEmailAvailability,
  parseAuthProviderDiscovery,
  type AuthProviderDiscovery,
} from "./auth-provider-discovery";

import { apiFetch, apiPath } from "@/platform/api";

export type AuthProviderStatus = "loading" | "ready" | "error";

export function useAuthProviderDiscovery() {
  const [emailAvailable, setEmailAvailable] = useState<boolean | null>(null);
  const [providers, setProviders] = useState<AuthProviderDiscovery>({});
  const [providerStatus, setProviderStatus] =
    useState<AuthProviderStatus>("loading");
  const [providerAttempt, setProviderAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    let recoveryAvailable = false;
    const fail = () => {
      setProviders({});
      setProviderStatus("error");
      recoveryAvailable = true;
    };
    const retryAfterReturn = () => {
      if (
        disposed ||
        !recoveryAvailable ||
        document.visibilityState === "hidden"
      )
        return;
      // A focus + visibility + online burst must create only one new request.
      recoveryAvailable = false;
      setProviderAttempt((value) => value + 1);
    };
    // Bound both the response and JSON body read. Some transports can settle
    // even after abort, so every continuation also checks the request lifetime.
    const timeout = globalThis.setTimeout(() => {
      if (disposed || controller.signal.aborted) return;
      fail();
      controller.abort();
    }, 15_000);
    setProviders({});
    setProviderStatus("loading");
    apiFetch(apiPath("/auth/providers"), {
      signal: controller.signal,
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(`provider discovery failed (${response.status})`);
        return response.json() as Promise<unknown>;
      })
      .then((payload) => {
        if (disposed || controller.signal.aborted) return;
        setProviders(parseAuthProviderDiscovery(payload));
        setEmailAvailable(parseAuthEmailAvailability(payload));
        setProviderStatus("ready");
      })
      .catch(() => {
        if (disposed || controller.signal.aborted) return;
        fail();
      })
      .finally(() => globalThis.clearTimeout(timeout));
    globalThis.addEventListener("online", retryAfterReturn);
    globalThis.addEventListener("focus", retryAfterReturn);
    document.addEventListener("visibilitychange", retryAfterReturn);
    return () => {
      disposed = true;
      globalThis.clearTimeout(timeout);
      controller.abort();
      globalThis.removeEventListener("online", retryAfterReturn);
      globalThis.removeEventListener("focus", retryAfterReturn);
      document.removeEventListener("visibilitychange", retryAfterReturn);
    };
  }, [providerAttempt]);

  const retryProviders = useCallback(() => {
    setProviderAttempt((value) => value + 1);
  }, []);

  return { emailAvailable, providers, providerStatus, retryProviders };
}
