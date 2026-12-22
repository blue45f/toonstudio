import { ArrowDown, ArrowRight, Coins, KeyRound, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { PoolState } from "./UnifiedAiSettingsShared";
import type { UserAiTextKeyOrder } from "./user-ai-store";

export interface AiHomeSectionProps {
  readonly pool: PoolState;
  /** 지금 쓸 수 있는 내 AI 연결 수. */
  readonly readyCount: number;
  readonly keyOrder: UserAiTextKeyOrder;
  readonly paidUse: "off" | "after-free" | "first" | "pinned";
}

interface Station {
  readonly id: "keys" | "pool";
  readonly art: string;
  readonly name: string;
  readonly state: string;
  readonly on: boolean;
  readonly cost: ReactNode;
}

/** 지금 AI가 어떤 순서로 도는지 그림 두 칸과 화살표로 보인다. 앞 칸이 막히면 뒤 칸으로 간다. */
export function AiHomeSection({ pool, readyCount, keyOrder, paidUse }: AiHomeSectionProps) {
  const t = useBilingual("UnifiedAiSettings");
  const poolReady = pool.mode === "ready" && pool.status.configured;
  const ready = poolReady || readyCount > 0;

  const paidLabel = {
    off: t("돈 안 듦", "No charge"),
    "after-free": t("무료 다음 유료", "Paid after free"),
    first: t("유료 먼저", "Paid first"),
    pinned: t("유료 고정", "Paid, pinned"),
  }[paidUse];

  const keys: Station = {
    id: "keys",
    art: "/brand/ink-tide/objects/keys.webp",
    name: t("내 키", "My keys"),
    state: t(`${readyCount}개`, String(readyCount)),
    on: readyCount > 0,
    cost: <><Coins size={16} aria-hidden="true" />{paidLabel}</>,
  };
  const managed: Station = {
    id: "pool",
    art: "/brand/ink-tide/jobs/assist.webp",
    name: "ToonStudio AI",
    state: keyOrder === "fixed"
      ? t("안 씀", "Not used")
      : pool.mode === "loading"
        ? t("확인 중", "Checking")
        : poolReady ? t("켜짐", "On") : pool.mode === "error" ? t("확인 못 함", "Unknown") : t("준비 중", "Not ready"),
    on: poolReady && keyOrder !== "fixed",
    cost: <><KeyRound size={16} aria-hidden="true" />{t("키 없이 무료", "Free, no key")}</>,
  };
  const stations = keyOrder === "after" ? [managed, keys] : [keys, managed];

  return (
    <div className="ai-home">
      <h2 className="flex items-center gap-2 text-lg font-bold [word-break:keep-all]">
        {pool.mode === "loading" && !ready ? <LoaderCircle size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
        {ready ? t("AI를 사용할 준비가 됐어요", "AI is ready to use") : pool.mode === "loading" ? t("AI를 확인하고 있어요", "Checking AI") : t("AI 연결을 시작해 볼까요?", "Connect an AI to get started")}
      </h2>
      <ol className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center" aria-label={t("AI 사용 순서", "AI order")}>
        {stations.map((station, index) => (
          <li key={station.id} className="contents">
            {index > 0 ? (
              <span className="grid justify-items-center text-fg-3" aria-hidden="true">
                <ArrowDown size={24} className="sm:hidden" />
                <ArrowRight size={32} className="hidden sm:block" />
              </span>
            ) : null}
            <div data-ai-home-station={station.id} data-on={station.on}
              className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-4 sm:grid-cols-1 sm:gap-3">
              <img src={station.art} alt="" width={480} height={480} decoding="async"
                className={`aspect-square w-full object-cover sm:aspect-auto sm:h-56 ${station.on ? "" : "opacity-55 grayscale"}`} />
              <div className="min-w-0">
                <p className="m-0 flex items-baseline justify-between gap-2 text-base font-bold">
                  <span>{station.name}</span>
                  <span className={`inline-flex items-center gap-1.5 text-sm ${station.on ? "text-good" : "text-fg-2"}`}>
                    <span aria-hidden="true" className={`size-2 rounded-full ${station.on ? "bg-good" : "border border-line-strong"}`} />
                    {station.state}
                  </span>
                </p>
                <p className={`m-0 mt-1 flex items-center gap-1.5 text-sm font-semibold ${station.id === "keys" && paidUse !== "off" ? "text-warn" : "text-fg-2"}`}>
                  {station.cost}
                </p>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
