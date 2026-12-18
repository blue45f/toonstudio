import { useEffect, useState } from "react";
import { useInRouterContext } from "react-router-dom";

import { ReferenceQueryExplanation } from "./ReferenceQueryExplanation";
import { resourceStatusText } from "./resource-status-i18n";

import type { ProviderAvailability } from "@/shared/lib/creator-resource-workflow";
import type { ResourceProvider } from "@/shared/lib/creator-resources";

import { parseProviderAvailability } from "@/shared/lib/creator-resource-workflow";
import { RESOURCE_LABELS } from "@/shared/lib/creator-resources";
import { apiFetch, apiPath } from "@/platform/api";

const RETRYABLE_GATEWAY_STATUS = new Set([502, 503, 504]);

async function fetchProviderAvailability(signal: AbortSignal): Promise<ProviderAvailability[]> {
  const path = apiPath("/api/creator-resources/providers");
  const options = { signal, headers: { Accept: "application/json" } };
  const fetchResponse = async () => {
    signal.throwIfAborted();
    return apiFetch(path, options);
  };

  let response = await fetchResponse();
  if (RETRYABLE_GATEWAY_STATUS.has(response.status)) {
    // 공개 설정 조회만 한 번 재시도한다. 첫 요청과 같은 중단·제한 시간을 사용한다.
    void response.body?.cancel().catch(() => undefined);
    response = await fetchResponse();
  }
  if (!response.ok) throw new Error("configuration_unavailable");
  const value = parseProviderAvailability(await response.json());
  signal.throwIfAborted();
  if (!value) throw new Error("configuration_invalid");
  return value;
}

export function ProviderStatus({ provider }: { provider?: ResourceProvider }) {
  const inRouter = useInRouterContext();
  const [entries, setEntries] = useState<ProviderAvailability[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    let disposed = false;
    void fetchProviderAvailability(controller.signal)
      .then((value) => { if (!disposed) setEntries(value); })
      .catch(() => { if (!disposed) setFailed(true); })
      .finally(() => window.clearTimeout(timer));
    return () => { disposed = true; window.clearTimeout(timer); controller.abort(); };
  }, []);
  return <section aria-label="데이터 제공처 설정 상태" className="rounded-xl border border-line bg-panel p-4 text-sm leading-7">
    <p className="font-semibold">검색 제공처 설정</p>
    <div role="status">
      {failed ? <p className="text-fg-2">{resourceStatusText("resources.status.provider.statusCheckFailed", "설정 상태를 확인하지 못했어요. 검색을 다시 시도하거나 공식 사이트를 확인하세요.")}</p>
        : entries ? entries.filter((entry) => !provider || entry.provider === provider).map((entry) =>
          <p key={entry.provider}>{RESOURCE_LABELS[entry.provider]} · {entry.availability === "keyless" ? "인증키 없이 검색 가능" : entry.availability === "configured" ? "서버 인증키 설정됨" : "서버 인증키 미설정"}</p>)
          : <p className="text-fg-2">{resourceStatusText("resources.status.provider.statusChecking", "설정 상태 확인 중…")}</p>}
    </div>
    <p className="text-xs text-fg-2">인증키 설정 여부만 표시해요. 실제 연결 성공·이용권한·잔여 쿼터를 보증하지 않아요.</p>
    {provider === "met" && inRouter && <ReferenceQueryExplanation />}
  </section>;
}
