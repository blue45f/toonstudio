import {
  Activity,
  DollarSign,
  Flag,
  Radio,
  ShieldAlert,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { adminFetch, startAdminVisiblePolling, useAdminReadTask } from "../../../platform/http/admin-console-client";
import { useT } from "../../../shared/lib/i18n";

interface SystemHealthRes {
  status: string;
  database: { latencyMs: number };
  counts: {
    users: number;
    reviews: number;
    fanPosts: number;
    revenueEvents: number;
  };
  maintenance: { enabled: boolean };
}

interface TrafficPulseRes {
  generatedAt: string;
  activeVisitors: number;
  activeSessions: number;
  pageViews5m: number;
  pageViews30m: number;
}

interface AdminHeaderStatsProps {
  userId: string;
}

export function AdminHeaderStats({ userId }: AdminHeaderStatsProps) {
  return <AdminHeaderStatsContent key={userId} userId={userId} />;
}

function AdminHeaderStatsContent({ userId }: AdminHeaderStatsProps) {
  const [health, setHealth] = useState<SystemHealthRes | null>(null);
  const [traffic, setTraffic] = useState<TrafficPulseRes | null>(null);
  const t = useT();

  const fetchPulse = useAdminReadTask(useCallback(async (signal: AbortSignal) => {
    const [healthResult, trafficResult] = await Promise.allSettled([
      adminFetch<SystemHealthRes>("/system/health", userId, { signal }),
      adminFetch<TrafficPulseRes>("/traffic/pulse", userId, { signal }),
    ]);
    if (signal.aborted) return;
    if (healthResult.status === "fulfilled") {
      setHealth(healthResult.value);
    }
    if (trafficResult.status === "fulfilled") {
      setTraffic(trafficResult.value);
    }
  }, [userId]));

  useEffect(() => startAdminVisiblePolling(() => void fetchPulse(), 60_000), [fetchPulse]);

  if (!health) return null;

  const healthy = health.status === "healthy";
  const latencyPct = Math.min(100, Math.max(8, Math.round((health.database.latencyMs / 250) * 100)));
  const trafficBurstPct = traffic && traffic.pageViews30m > 0
    ? Math.min(100, Math.max(8, Math.round(((traffic.pageViews5m * 6) / traffic.pageViews30m) * 50)))
    : 12;

  return (
    <div className="grid grid-cols-2 gap-3 border-t border-line/60 p-4 sm:grid-cols-5">
      <div className="flex items-center gap-3">
        <div className="rounded-xl border border-good/20 bg-good/10 p-2.5 text-good">
          <Activity className="size-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-fg-3 [word-break:keep-all]">
            {t("admin.stats.health")}
          </p>
          <p className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs font-bold text-fg [word-break:keep-all]">
            <span
              className={`size-2 shrink-0 rounded-full ${healthy ? "bg-good" : "bg-bad"}`}
              aria-hidden="true"
            />
            {healthy ? t("admin.stats.healthy") : t("admin.stats.degraded")}
            <span className="whitespace-nowrap font-mono text-xs text-fg-3 tabular-nums">
              ({health.database.latencyMs}ms)
            </span>
          </p>
          <span aria-hidden="true" className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-raised">
            <span
              style={{ width: `${latencyPct}%` }}
              className={`block h-full rounded-full ${healthy ? "bg-good" : "bg-bad"}`}
            />
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="rounded-xl border border-cool/20 bg-cool/10 p-2.5 text-cool">
          <Radio className="size-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-fg-3 [word-break:keep-all]">
            {t("admin.stats.activeVisitors")}
          </p>
          <p className="pt-0.5 text-xs font-bold text-fg tabular-nums">
            {traffic ? traffic.activeVisitors.toLocaleString() : "—"}
            <span className="ml-1 font-normal text-fg-3">
              / {traffic ? traffic.pageViews5m.toLocaleString() : "—"} pv
            </span>
          </p>
          <span aria-hidden="true" className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-raised">
            <span
              style={{ width: `${trafficBurstPct}%` }}
              className="block h-full rounded-full bg-cool"
            />
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="rounded-xl border border-accent/20 bg-accent/10 p-2.5 text-accent">
          <DollarSign className="size-4" aria-hidden="true" />
        </div>
        <div>
          <p className="text-xs font-medium text-fg-3 [word-break:keep-all]">
            {t("admin.stats.revenueEvents")}
          </p>
          <p className="pt-0.5 text-xs font-bold text-fg tabular-nums">
            {health.counts.revenueEvents.toLocaleString()}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="rounded-xl border border-cool/20 bg-cool/10 p-2.5 text-cool">
          <Flag className="size-4" aria-hidden="true" />
        </div>
        <div>
          <p className="text-xs font-medium text-fg-3 [word-break:keep-all]">
            {t("admin.stats.usersCommunity")}
          </p>
          <p className="pt-0.5 text-xs font-bold text-fg tabular-nums">
            {health.counts.users.toLocaleString()} /{" "}
            {health.counts.fanPosts.toLocaleString()}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="rounded-xl border border-warn/20 bg-warn/10 p-2.5 text-warn">
          <ShieldAlert className="size-4" aria-hidden="true" />
        </div>
        <div>
          <p className="text-xs font-medium text-fg-3 [word-break:keep-all]">
            {t("admin.stats.maintenance")}
          </p>
          <p className="pt-0.5 text-xs font-bold text-fg [word-break:keep-all]">
            {health.maintenance.enabled ? (
              <span className="font-bold text-bad">
                {t("admin.stats.maintenanceOn")}
              </span>
            ) : (
              <span className="text-fg-2">
                {t("admin.stats.maintenanceOff")}
              </span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
