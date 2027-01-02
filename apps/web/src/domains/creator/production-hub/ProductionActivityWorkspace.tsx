import { Activity, Camera, Compass, History, Link2Off, Share2, SquareKanban, TrafficCone } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import {
  buildProductionActivityEntries,
  filterProductionActivityEntries,
  shortenProductionActivityId,
  type ProductionActivityEntry,
  type ProductionActivityFilter,
} from "./production-activity-model";
import { productionActivityLabel } from "./production-labels";
import type {
  ProductionVersionActivityEntry,
  ProductionVersionActivityKind,
} from "./production-version-activity";
import type { VersionSharePermission } from "./one-click-version-share-model";
import { useProductionVersionActivity } from "./use-production-version-activity";
import { ProductionMonitoringSuite } from "./ProductionMonitoringSuite";
import { ProductionJiraAgileWorkflowSuite } from "./ProductionJiraAgileWorkflowSuite";
import { ProductionStudioErpBottleneckSuite } from "./ProductionStudioErpBottleneckSuite";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { formatProductionDateTime, formatProductionDay, formatProductionRelative } from "./production-format";
import { ActivityArt } from "./ProductionDeskArt";
import { ProductionDesk, type DeskPanel } from "./ProductionDesk";
import { ProductionAvatar } from "./production-ui";

const PAGE_SIZE = 30;
const RECENT_ROWS = 4;
const ART_DOTS = 12;
const ART_LANES = 3;

type BilingualText = (ko: string, en: string) => string;

const VERSION_KIND_META: Readonly<Record<ProductionVersionActivityKind, {
  readonly label: { readonly ko: string; readonly en: string };
  readonly icon: typeof Camera;
}>> = {
  "snapshot-created": { label: { ko: "버전 스냅샷 생성", en: "Version snapshot created" }, icon: Camera },
  "share-created": { label: { ko: "버전 공유 링크 생성", en: "Version share link created" }, icon: Share2 },
  "share-revoked": { label: { ko: "버전 공유 회수", en: "Version share revoked" }, icon: Link2Off },
};

function sharePermissionLabel(bt: BilingualText, permission: VersionSharePermission): string {
  if (permission === "view") return bt("보기 전용", "View only");
  if (permission === "edit") return bt("보기, 댓글, 편집", "View · Comment · Edit");
  return bt("보기·댓글", "View · Comment");
}

type ActivityFeedItem =
  | { readonly type: "audit"; readonly occurredAt: string; readonly audit: ProductionActivityEntry }
  | { readonly type: "version"; readonly occurredAt: string; readonly version: ProductionVersionActivityEntry };

/**
 * 프로젝트 활동 전체 기록. 원천은 서버가 변경마다 강제 기록하는 auditEvents이며,
 * 여기서는 행위자·대상 이름을 해석해 "누가 언제 무엇을"으로 읽히게 한다.
 * 상태 전/후 값은 원천이 digest만 갖고 있어 표시하지 않는다.
 *
 * 원고 층에서 일어나는 버전 스냅샷 생성·공유 링크 생성/회수는 감사 이벤트에 남지 않아,
 * versionActivityEnabled일 때 서버 스냅샷·공유 기록을 따로 읽어 같은 피드에 합류시킨다.
 * 그 조회가 실패해도 감사 기록 본체는 그대로 보여 준다.
 */
export function ProductionActivityWorkspace({
  aggregate,
  viewerUserId,
  viewerAssignmentIds,
  versionActivityEnabled = false,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly viewerUserId: string | null;
  readonly viewerAssignmentIds: readonly string[];
  readonly versionActivityEnabled?: boolean;
}) {
  const bt = useBilingual("ProductionActivityWorkspace");
  const [filter, setFilter] = useState<ProductionActivityFilter>("all");
  const [now] = useState(() => Date.now());
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const entries = useMemo(
    () => buildProductionActivityEntries(aggregate, { userId: viewerUserId, assignmentIds: viewerAssignmentIds }),
    [aggregate, viewerUserId, viewerAssignmentIds],
  );
  const versionActivity = useProductionVersionActivity({
    enabled: versionActivityEnabled,
    aggregate,
    viewerUserId,
  });
  const versionEntries = useMemo(
    () => (versionActivity.state.status === "ready" ? versionActivity.state.result.entries : []),
    [versionActivity.state],
  );
  const mineCount = useMemo(
    () => entries.filter((entry) => entry.relatedToViewer).length
      + versionEntries.filter((entry) => entry.relatedToViewer).length,
    [entries, versionEntries],
  );
  const feed = useMemo<readonly ActivityFeedItem[]>(() => {
    const auditItems: ActivityFeedItem[] = filterProductionActivityEntries(entries, filter)
      .map((entry) => ({ type: "audit", occurredAt: entry.event.occurredAt, audit: entry }));
    if (versionEntries.length === 0) return auditItems;
    const versionItems: ActivityFeedItem[] = versionEntries
      .filter((entry) => filter === "all" || entry.relatedToViewer)
      .map((entry) => ({ type: "version", occurredAt: entry.occurredAt, version: entry }));
    // 시각 내림차순 병합. 정렬이 안정적이므로 같은 시각이면 감사 항목이 먼저 온다.
    return [...auditItems, ...versionItems].toSorted((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }, [entries, filter, versionEntries]);
  const visible = feed.slice(0, visibleCount);
  const totalCount = entries.length + versionEntries.length;

  const renderItem = (item: ActivityFeedItem) => {
    if (item.type === "version") {
      const entry = item.version;
      const meta = VERSION_KIND_META[entry.kind];
      const KindIcon = meta.icon;
      return (
        <li
          key={entry.id}
          className="flex items-start gap-3 rounded-xl border border-line bg-panel p-3"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-raised text-fg-3">
            <KindIcon className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs leading-5 text-fg">
              {/* 회수 항목은 서버가 회수자를 기록하지 않아 행위자 대신 시스템으로 표시한다. */}
              <span className="font-bold">{entry.actorName ?? bt("시스템", "System")}</span>
              {entry.actorIsViewer ? (
                <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-xs font-bold text-accent">
                  {bt("나", "You")}
                </span>
              ) : null}
              <span className="text-fg-2"> · {bt(meta.label.ko, meta.label.en)}</span>
            </p>
            <p className="mt-0.5 truncate text-xs text-fg-3">
              {bt("원고", "Manuscript")}
              {" · "}
              {entry.artifactTitle}
              {" — "}
              {entry.snapshotName}
              {entry.permission ? ` · ${sharePermissionLabel(bt, entry.permission)}` : ""}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-fg-3">
              <span>{formatProductionDateTime(entry.occurredAt, entry.occurredAt)}</span>
              <Link
                to={entry.href}
                className="inline-flex min-h-11 items-center font-bold text-accent underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent"
              >
                {bt("버전 보기", "View versions")}
              </Link>
            </p>
          </div>
        </li>
      );
    }
    const entry = item.audit;
    const { event } = entry;
    return (
      <li
        key={event.id}
        className="flex items-start gap-3 rounded-xl border border-line bg-panel p-3"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-raised text-fg-3">
          <Activity className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs leading-5 text-fg">
            <span className="font-bold">{entry.actorName ?? bt("시스템", "System")}</span>
            {entry.actorIsViewer ? (
              <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-xs font-bold text-accent">
                {bt("나", "You")}
              </span>
            ) : null}
            <span className="text-fg-2"> · {productionActivityLabel(event.action, bt)}</span>
          </p>
          <p className="mt-0.5 truncate text-xs text-fg-3">
            {bt(entry.targetKindLabel.ko, entry.targetKindLabel.en)}
            {" · "}
            {entry.targetTitle ?? shortenProductionActivityId(event.targetId)}
          </p>
          {event.reason ? (
            <p className="mt-1 text-xs leading-4 text-fg-2">{event.reason}</p>
          ) : null}
          <p className="mt-1 text-xs text-fg-3">
            {formatI18nTemplate(bt("{v0}번째 변경", "Change #{v0}"), { v0: event.aggregateRevision })}
            {" · "}
            {formatProductionDateTime(event.occurredAt, event.occurredAt)}
          </p>
        </div>
      </li>
    );
  };

  const chooseFilter = (next: ProductionActivityFilter) => {
    setFilter(next);
    setVisibleCount(PAGE_SIZE);
  };
  const filterLabel = (id: ProductionActivityFilter) => (id === "all" ? bt("전체", "All") : bt("내 관련", "Related to me"));
  const system = bt("시스템", "System");
  const summary = (item: ActivityFeedItem) => item.type === "version"
    ? { id: item.version.id, actor: item.version.actorName ?? system, mine: item.version.actorIsViewer, what: bt(VERSION_KIND_META[item.version.kind].label.ko, VERSION_KIND_META[item.version.kind].label.en), target: item.version.artifactTitle }
    : { id: item.audit.event.id, actor: item.audit.actorName ?? system, mine: item.audit.actorIsViewer, what: productionActivityLabel(item.audit.event.action, bt), target: item.audit.targetTitle };
  // 도식은 오래된 것이 왼쪽, 최근이 오른쪽이다. 최근 활동이 많은 사람 셋까지 줄을 세운다.
  const recent = feed.slice(0, ART_DOTS).toReversed();
  const lanes = [...new Set(feed.slice(0, ART_DOTS).map((item) => summary(item).actor))].slice(0, ART_LANES);
  const dots = recent.map((item) => summary(item)).filter((entry) => lanes.includes(entry.actor));
  const day = (item: ActivityFeedItem | undefined) => (item ? formatProductionDay(item.occurredAt, "") : "");
  const total = versionEntries.length > 0
    ? formatI18nTemplate(bt("총 {v0}건의 활동이 기록돼 있어요.", "Recorded activities: {v0}."), { v0: totalCount })
    : formatI18nTemplate(bt("총 {v0}건의 변경이 기록돼 있어요.", "{v0} change(s) recorded."), { v0: entries.length });

  const allRecords = () => (
    <div className="space-y-3">
      <p className="text-sm text-fg-2">{total}</p>
      <ul className="space-y-2">
        {visible.map(renderItem)}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-fg-3">
          {formatI18nTemplate(bt("{v0}건 중 {v1}건 표시", "Showing {v1} of {v0}"), { v0: feed.length, v1: visible.length })}
        </p>
        {visibleCount < feed.length ? (
          <button
            type="button"
            className={buttonClass({ variant: "outline", className: "min-h-11" })}
            onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
          >
            {bt("더 보기", "Show more")}
          </button>
        ) : null}
      </div>
    </div>
  );
  const recordRows: readonly DeskPanel[] = feed.slice(0, RECENT_ROWS).map((item) => {
    const entry = summary(item);
    return {
      id: `record:${entry.id}`, label: entry.what, note: entry.target ? `${entry.actor} · ${entry.target}` : entry.actor, title: bt("활동 기록", "Activity log"),
      leading: <ProductionAvatar name={entry.actor} size="lg" className="mx-1" />, value: formatProductionRelative(item.occurredAt, now, bt),
      content: () => <ul className="space-y-2">{renderItem(item)}</ul>,
    };
  });
  const isSample = aggregate.projectId === "sample-project";
  const panels: readonly DeskPanel[] = [
    ...recordRows,
    ...(isSample ? [
      { id: "monitoring", label: bt("진행 살펴보기 (샘플)", "Monitoring (sample)"), icon: Activity, wide: true, content: () => <ProductionMonitoringSuite /> },
      { id: "bottleneck", label: bt("막힌 공정 찾기 (샘플)", "Bottlenecks (sample)"), icon: TrafficCone, wide: true, content: () => <ProductionStudioErpBottleneckSuite /> },
      { id: "workflow", label: bt("작업 흐름판 (샘플)", "Workflow board (sample)"), icon: SquareKanban, wide: true, content: () => <ProductionJiraAgileWorkflowSuite /> },
    ] satisfies DeskPanel[] : []),
    { id: "all", label: bt("모든 기록", "All records"), title: bt("프로젝트 활동", "Project activity"), icon: History, content: allRecords },
  ];
  const picker = (
    <MoreMenu
      label={formatI18nTemplate(bt("활동 범위: {v0}", "Activity scope: {v0}"), { v0: filterLabel(filter) })}
      text={filterLabel(filter)}
      items={(["all", "mine"] as const).map((id) => ({ id, label: `${filterLabel(id)} ${id === "all" ? totalCount : mineCount}`, active: filter === id, onSelect: () => chooseFilter(id) }))}
    />
  );

  return (
    <ProductionDesk
      label={bt("프로젝트 활동", "Project activity")}
      notice={(
        <div className="mb-3 space-y-2 empty:hidden">
          {versionActivity.state.status === "loading" ? (
            <p role="status" className="rounded-xl border border-line bg-card px-3 py-2 text-xs text-fg-3">
              {bt("버전·공유 활동을 불러오는 중…", "Loading version and share activity…")}
            </p>
          ) : null}
          {versionActivity.state.status === "error" ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bad/30 bg-bad/10 px-3 py-2">
              <p className="text-xs text-fg-2">
                {bt("버전·공유 활동을 불러오지 못했어요. 프로젝트 변경 기록은 아래에서 볼 수 있어요.", "Couldn't load version and share activity. Project changes are still shown below.")}
              </p>
              <button
                type="button"
                className={buttonClass({ variant: "outline", className: "min-h-11" })}
                onClick={versionActivity.retry}
              >
                {bt("다시 시도", "Retry")}
              </button>
            </div>
          ) : null}
          {versionActivity.state.status === "ready" && versionActivity.state.result.failedArtifactCount > 0 ? (
            <p role="status" className="rounded-xl border border-line bg-card px-3 py-2 text-xs text-fg-3">
              {formatI18nTemplate(bt("원고 {v0}건의 버전 활동을 불러오지 못해 일부만 표시해요.", "Version activity for {v0} manuscript(s) couldn't be loaded, so this list is partial."), { v0: versionActivity.state.result.failedArtifactCount })}
            </p>
          ) : null}

        </div>
      )}
      art={feed.length === 0 ? (
        <div className="p-4 text-center">
          <Compass className="mx-auto size-6 text-fg-3" aria-hidden="true" />
          <p className="mt-2 text-sm font-bold text-fg">
            {filter === "mine"
              ? bt("나와 관련된 활동이 아직 없어요", "No activity related to you yet")
              : bt("기록된 활동이 없어요", "No recorded activity")}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-fg-3">
            {filter === "mine"
              ? bt("내가 바꾸거나, 나에게 배정된 작업·회차에서 일어난 변경이 여기에 모여요.", "Changes you made, or changes on tasks and episodes assigned to you, collect here.")
              : bt("프로젝트에서 일어나는 변경은 빠짐없이 여기에 쌓여요.", "Every change in this project is recorded here.")}
          </p>
        </div>
      ) : (
        <ActivityArt
          label={formatI18nTemplate(bt("최근 활동 {v0}건의 시간 줄", "Timeline of the latest {v0} activities"), { v0: dots.length })}
          lanes={lanes.map((name) => ({ id: name, name }))}
          dots={dots.map((entry) => ({ id: entry.id, lane: entry.actor, title: `${entry.actor} · ${entry.what}`, mine: entry.mine }))}
          from={day(recent[0]) === day(recent.at(-1)) ? "" : day(recent[0])}
          to={day(recent.at(-1))}
        />
      )}
      action={feed.length ? { label: formatI18nTemplate(bt("기록 {v0}건 모두 보기", "See all {v0} records"), { v0: feed.length }), icon: History, panel: "all" } : null}
      picker={picker}
      panels={panels}
    />
  );
}
