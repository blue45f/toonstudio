import {
  WORLDVIEW_PERMISSION_LABELS,
  orgRoleWorldviewPermission,
  worldviewPermissionAtLeast,
  type WorldviewPermission,
} from "@toonstudio/contracts/org-worldview";
import type { OrganizationSummary } from "@toonstudio/contracts/production-organization";
import { CloudUpload, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { getApiErrorMessage, httpStatus } from "@/platform/api";
import type { OrgWorldviewListItem } from "../../production-hub/org-worldview-api";
import type { ReverseWorldviewReport } from "./reverse-analysis-types";
import {
  ReverseOrgSyncPartialError,
  listSyncOrgWorldviews,
  listSyncOrganizations,
  syncReverseWorldviewToOrganization,
  type ReverseOrgServerSyncDeps,
  type ReverseOrgServerSyncResult,
} from "./reverse-org-server-sync";

export interface StudioReverseOrgSyncBarProps {
  readonly report: ReverseWorldviewReport;
  readonly defaultWorkId?: string;
  readonly deps?: Partial<ReverseOrgServerSyncDeps>;
}

const CREATE_NEW_WORLDVIEW_VALUE = "__new__";

function extractHttpStatus(caught: unknown): number | null {
  const known = httpStatus(caught);
  if (known !== null) return known;
  if (typeof caught === "object" && caught !== null) {
    if ("status" in caught && typeof caught.status === "number") return caught.status;
    if (
      "response" in caught
      && typeof caught.response === "object"
      && caught.response !== null
      && "status" in caught.response
      && typeof caught.response.status === "number"
    ) {
      return caught.response.status;
    }
  }
  return null;
}

export function StudioReverseOrgSyncBar({
  report,
  defaultWorkId = "",
  deps,
}: StudioReverseOrgSyncBarProps) {
  const [opened, setOpened] = useState(false);
  const [loadingOrgs, setLoadingOrgs] = useState(false);
  const [organizations, setOrganizations] = useState<readonly OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [worldviews, setWorldviews] = useState<readonly OrgWorldviewListItem[]>([]);
  const [selectedWorldviewId, setSelectedWorldviewId] = useState(CREATE_NEW_WORLDVIEW_VALUE);
  const [workId, setWorkId] = useState(defaultWorkId);
  const [publishSharedLibrary, setPublishSharedLibrary] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<ReverseOrgServerSyncResult | null>(null);

  const loadOrganizationsList = useCallback(async () => {
    setLoadingOrgs(true);
    setAuthMessage(null);
    setErrorMessage(null);
    try {
      const list = await listSyncOrganizations(deps);
      setOrganizations(list);
      setSelectedOrgId((prev) =>
        list.some((org) => org.id === prev) ? prev : (list[0]?.id ?? ""),
      );
    } catch (caught) {
      const status = extractHttpStatus(caught);
      if (status === 401 || status === 403) {
        setAuthMessage(
          "로그인한 조직 계정에서만 서버 동기화를 쓸 수 있어요. 게스트 모드에서는 위의 '조직 캐릭터 초안 JSON'으로 내려받아 보관해 주세요.",
        );
      } else {
        setErrorMessage(
          await getApiErrorMessage(
            caught,
            "조직 목록을 불러오지 못했어요. 네트워크 연결을 확인하거나 JSON 초안을 내려받아 주세요.",
          ),
        );
      }
      setOrganizations([]);
      setSelectedOrgId("");
    } finally {
      setLoadingOrgs(false);
    }
  }, [deps]);

  useEffect(() => {
    if (!opened) return;
    void loadOrganizationsList();
  }, [opened, loadOrganizationsList]);

  useEffect(() => {
    if (!opened || !selectedOrgId) {
      setWorldviews([]);
      setSelectedWorldviewId(CREATE_NEW_WORLDVIEW_VALUE);
      return;
    }
    let active = true;
    listSyncOrgWorldviews(selectedOrgId, deps)
      .then((items) => {
        if (!active) return;
        setWorldviews(items);
        setSelectedWorldviewId((prev) =>
          prev === CREATE_NEW_WORLDVIEW_VALUE || items.some((item) => item.id === prev)
            ? prev
            : CREATE_NEW_WORLDVIEW_VALUE,
        );
      })
      .catch(async (caught: unknown) => {
        if (!active) return;
        setWorldviews([]);
        setErrorMessage(
          await getApiErrorMessage(caught, "선택한 조직의 세계관 목록을 불러오지 못했어요."),
        );
      });
    return () => {
      active = false;
    };
  }, [opened, selectedOrgId, deps]);

  const selectedOrg = organizations.find((org) => org.id === selectedOrgId) ?? null;
  const selectedWorldview = selectedWorldviewId === CREATE_NEW_WORLDVIEW_VALUE
    ? null
    : (worldviews.find((item) => item.id === selectedWorldviewId) ?? null);
  const effectivePermission: WorldviewPermission | null = selectedWorldview
    ? selectedWorldview.myPermission
    : (selectedOrg ? orgRoleWorldviewPermission(selectedOrg.role) : null);
  const canSync = Boolean(selectedOrg) && worldviewPermissionAtLeast(effectivePermission, "edit");
  const canLinkWork = effectivePermission === "approve";

  const hasSelectedWorldviewOption =
    selectedWorldviewId === CREATE_NEW_WORLDVIEW_VALUE
    || worldviews.some((item) => item.id === selectedWorldviewId);
  const targetWorldviewId = selectedWorldviewId === CREATE_NEW_WORLDVIEW_VALUE
    ? null
    : selectedWorldviewId;

  const handleSync = async () => {
    if (!selectedOrg || !canSync || syncing) return;
    setSyncing(true);
    setErrorMessage(null);
    setSyncResult(null);
    try {
      const outcome = await syncReverseWorldviewToOrganization(
        {
          report,
          organizationId: selectedOrg.id,
          targetWorldviewId,
          workId: workId.trim() || null,
          publishSharedLibrary,
        },
        deps,
      );
      setSyncResult(outcome);
      setSelectedWorldviewId(outcome.worldviewId);
      const refreshed = await listSyncOrgWorldviews(selectedOrg.id, deps).catch(() => null);
      if (refreshed) {
        setWorldviews(refreshed);
      } else {
        setErrorMessage(
          "동기화는 완료했지만 세계관 목록을 새로 불러오지 못했어요. 만든 세계관은 그대로 선택해 두었어요.",
        );
      }
    } catch (caught) {
      if (caught instanceof ReverseOrgSyncPartialError) {
        setSelectedWorldviewId(caught.worldviewId);
        const refreshed = await listSyncOrgWorldviews(selectedOrg.id, deps).catch(() => null);
        if (refreshed) setWorldviews(refreshed);
        const baseMessage = await getApiErrorMessage(
          caught.cause ?? caught,
          "조직 서버 동기화를 완료하지 못했어요. 권한과 연결을 확인해 주세요.",
        );
        setErrorMessage(
          `${baseMessage} 만든 세계관을 선택해 두었어요. 다시 동기화하면 이어서 갱신해요.`,
        );
      } else {
        setErrorMessage(
          await getApiErrorMessage(caught, "조직 서버 동기화를 완료하지 못했어요. 권한과 연결을 확인해 주세요."),
        );
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <details
      className="rounded-xl border border-[var(--color-line)] bg-[var(--color-canvas)] p-3 [word-break:keep-all]"
      data-testid="reverse-org-sync-disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-xs font-semibold text-[var(--color-fg)] transition-colors duration-150 hover:bg-[var(--color-panel)] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
        onClick={() => setOpened(true)}
      >
        <span className="inline-flex items-center gap-1.5">
          <CloudUpload aria-hidden size={15} />
          조직 서버 세계관 · 공용 라이브러리 동기화
        </span>
        <span className="text-[11px] font-normal text-[var(--color-fg-2)]">
          로그인 조직 전용 · 메타데이터만 게시
        </span>
      </summary>

      {opened ? (
        <div className="mt-3 space-y-3 border-t border-[var(--color-line)] pt-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[var(--color-fg-2)]">
              역분석 인물({report.characters.length}명)을 조직 세계관에 올리고, 반복 로케이션({report.locations.length})과 핵심 소품({report.props.length})은 메타데이터 항목만 공용 라이브러리에 등록해요.
            </p>
            <button
              className="storyworld-button min-h-11 px-3 text-xs transition-colors duration-150 motion-reduce:transition-none"
              disabled={loadingOrgs || syncing}
              onClick={() => void loadOrganizationsList()}
              type="button"
            >
              <RefreshCw aria-hidden size={14} /> 조직 새로고침
            </button>
          </div>

          {loadingOrgs ? (
            <p className="text-[var(--color-fg-2)]" role="status">소속 조직 목록을 확인하는 중이에요…</p>
          ) : null}

          {authMessage ? (
            <p className="rounded-lg border border-[var(--color-line-strong)] bg-[var(--color-panel)] p-3 text-[var(--color-fg-2)]" role="status">
              {authMessage}
            </p>
          ) : null}

          {errorMessage ? (
            <p className="rounded-lg border border-bad bg-bad-soft p-3 text-bad" role="alert">
              {errorMessage}
            </p>
          ) : null}

          {!loadingOrgs && !authMessage && organizations.length === 0 && !errorMessage ? (
            <p className="rounded-lg border border-[var(--color-line)] bg-[var(--color-panel)] p-3 text-[var(--color-fg-2)]">
              소속된 조직이 아직 없어요. 제작 허브에서 조직을 만들거나 초대를 수락한 뒤 다시 시도해 주세요.
            </p>
          ) : null}

          {organizations.length > 0 ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="block font-semibold text-[var(--color-fg)]">동기화할 조직</span>
                  <select
                    aria-label="동기화할 조직"
                    className="min-h-11 w-full rounded-lg border border-[var(--color-line-strong)] bg-[var(--color-panel)] px-3 text-sm text-[var(--color-fg)]"
                    onChange={(event) => setSelectedOrgId(event.target.value)}
                    value={selectedOrgId}
                  >
                    {organizations.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name} ({org.role})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block font-semibold text-[var(--color-fg)]">대상 조직 세계관</span>
                  <select
                    aria-label="대상 조직 세계관"
                    className="min-h-11 w-full rounded-lg border border-[var(--color-line-strong)] bg-[var(--color-panel)] px-3 text-sm text-[var(--color-fg)]"
                    onChange={(event) => setSelectedWorldviewId(event.target.value)}
                    value={selectedWorldviewId}
                  >
                    <option value={CREATE_NEW_WORLDVIEW_VALUE}>새 조직 세계관 만들기</option>
                    {!hasSelectedWorldviewOption ? (
                      <option value={selectedWorldviewId}>
                        방금 동기화한 세계관 ({selectedWorldviewId})
                      </option>
                    ) : null}
                    {worldviews.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title} ({WORLDVIEW_PERMISSION_LABELS[item.myPermission].ko})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="block font-semibold text-[var(--color-fg)]">연결할 작품 ID (선택 · 승인 권한 전용)</span>
                <input
                  aria-label="연결할 작품 ID"
                  className="min-h-11 w-full rounded-lg border border-[var(--color-line-strong)] bg-[var(--color-panel)] px-3 text-sm text-[var(--color-fg)] placeholder:text-[var(--color-fg-2)]"
                  disabled={!canLinkWork}
                  onChange={(event) => setWorkId(event.target.value)}
                  placeholder={canLinkWork ? "예: work-series-01 (비워 두면 작품 연결 생략)" : "승인(approve) 권한일 때만 작품 연결 가능"}
                  type="text"
                  value={workId}
                />
              </label>

              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[var(--color-fg)]">
                <input
                  checked={publishSharedLibrary}
                  className="size-4 accent-[var(--color-accent)]"
                  onChange={(event) => setPublishSharedLibrary(event.target.checked)}
                  type="checkbox"
                />
                <span>반복 로케이션·소품 메타데이터도 조직 공용 라이브러리에 게시 (중복 자동 건너뜀)</span>
              </label>

              {!canSync && selectedOrg ? (
                <p className="rounded-lg border border-warn bg-warning-soft p-2.5 text-warn" role="status">
                  현재 조직 역할({selectedOrg.role})은 편집 권한이 없어 서버 동기화를 실행할 수 없어요. 관리자(manager/admin/owner) 권한을 요청하거나 JSON 초안을 공유해 주세요.
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  className="storyworld-button storyworld-button--primary min-h-11 px-4 text-xs transition-colors duration-150 motion-reduce:transition-none"
                  disabled={!canSync || syncing}
                  onClick={() => void handleSync()}
                  type="button"
                >
                  <CloudUpload aria-hidden size={14} />
                  {syncing ? "조직 서버에 동기화하는 중…" : "조직 서버에 동기화"}
                </button>
              </div>
            </div>
          ) : null}

          {syncResult ? (
            <div
              className="space-y-1.5 rounded-lg border border-[var(--color-accent)] bg-[var(--color-panel)] p-3"
              data-testid="reverse-org-sync-result"
              role="status"
            >
              <p className="font-semibold text-[var(--color-fg)]">
                {syncResult.createdWorldview ? "새 조직 세계관을 만들고" : "기존 조직 세계관을 갱신하고"} 동기화를 마쳤어요
                (리비전 {syncResult.finalRevision}).
              </p>
              <p className="tabular-nums text-[var(--color-fg-2)]">
                캐릭터 추가 {syncResult.addedCharacters}명 · 갱신 {syncResult.updatedCharacters}명
                {syncResult.skippedOverflowCharacters > 0 ? ` · 상한 초과 건너뜀 ${syncResult.skippedOverflowCharacters}명` : ""}
                {" · "}로케이션 게시 {syncResult.publishedLocations}건 · 소품 게시 {syncResult.publishedProps}건
                {syncResult.skippedExistingLibraryItems > 0 ? ` · 기존 중복 건너뜀 ${syncResult.skippedExistingLibraryItems}건` : ""}
                {syncResult.workLinked ? " · 작품 연결 완료" : ""}
              </p>
              {syncResult.warnings.length > 0 ? (
                <ul className="list-disc space-y-0.5 pl-4 text-warn">
                  {syncResult.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </details>
  );
}
