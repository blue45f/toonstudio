import { useEffect, useState } from "react";

import { getApiErrorMessage } from "@/platform/api";
import { r5IntegrationsStatusText } from "./r5-cat1-status-i18n";

import { integrationPlatformClient } from "./integration-platform-client";
import type { IntegrationCatalogResponse } from "./integration-platform-types";

export function useIntegrationCatalog(enabled = true) {
  const [catalog, setCatalog] = useState<IntegrationCatalogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setError(null);
    void integrationPlatformClient.catalog()
      .then((response) => {
        if (!cancelled) setCatalog(response);
      })
      .catch(async (reason: unknown) => {
        if (cancelled) return;
        const message = await getApiErrorMessage(
          reason,
          r5IntegrationsStatusText("r5cat1.integrations.catalog.loadFailed", "연동 목록을 불러오지 못했어요."),
        );
        if (!cancelled) setError(message);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, refreshKey]);

  return {
    catalog,
    error,
    loading: enabled && !catalog && !error,
    refresh: () => setRefreshKey((value) => value + 1),
  };
}
