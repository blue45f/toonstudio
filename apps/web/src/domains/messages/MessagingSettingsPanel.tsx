import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";
import { getMemberBlockVisibility, subscribeMemberBlockVisibility, setCommunityMemberBlocked } from "@/domains/community/public/member-block-visibility";

import { getApiErrorMessage } from "@/platform/api";
import {
  messagingClient,
  type MessagingBlockedUser,
  type MessagingPreferences,
} from "@/platform/messaging-client";
import { LoadingState } from "@/shared/components/LoadingState";
import { useT } from "@/shared/lib/i18n";

import "./message-status-i18n";
import { buttonClass } from "@/shared/components/ui/button-utils";

import { UserAvatar } from "./MessagingUserAvatar";

export function MessagingSettingsPanel({ onClose }: { onClose: () => void }) {
  const { authRevision, revision } = useSyncExternalStore(subscribeMemberBlockVisibility, getMemberBlockVisibility, getMemberBlockVisibility);
  return <MessagingSettingsContent key={authRevision} visibilityRevision={revision} onClose={onClose} />;
}

function MessagingSettingsContent({ onClose, visibilityRevision }: { onClose: () => void; visibilityRevision: number }) {
  const t = useT();
  const [preferences, setPreferences] = useState<MessagingPreferences | null>(null);
  const [blocks, setBlocks] = useState<MessagingBlockedUser[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(false);
  const loadTicket = useRef(0);
  const blockReadTicket = useRef(0);
  const lastVisibilityRevision = useRef(visibilityRevision);
  const [blocksRefreshing, setBlocksRefreshing] = useState(false);
  const pendingUnblocks = useRef(new Set<string>());
  const [unblocking, setUnblocking] = useState<ReadonlySet<string>>(new Set());

  const load = useCallback(async () => {
    const ticket = ++loadTicket.current;
    const blockTicket = ++blockReadTicket.current;
    const revision = getAuthSessionRevision();
    const current = () => active.current && ticket === loadTicket.current && revision === getAuthSessionRevision();
    setLoading(true);
    setError(null);
    try {
      const [preferenceResult, blockResult] = await Promise.all([
        messagingClient.getPreferences(),
        messagingClient.listBlocks(),
      ]);
      if (!current()) return;
      if (!Array.isArray(blockResult.items)) throw new Error("차단 목록 응답이 유효하지 않아요.");
      setPreferences(preferenceResult);
      if (blockTicket === blockReadTicket.current) setBlocks(blockResult.items);
    } catch (loadError) {
      const message = await getApiErrorMessage(loadError, t("messages.status.settings.loadFailed", "메시지 설정을 불러오지 못했어요."));
      if (current()) setError(message);
    } finally {
      if (current()) {
        setLoading(false);
        if (blockTicket === blockReadTicket.current) setBlocksRefreshing(false);
      }
    }
  }, [t]);

  useEffect(() => {
    active.current = true;
    void load();
    return () => { active.current = false; loadTicket.current += 1; blockReadTicket.current += 1; };
  }, [load]);

  useEffect(() => {
    if (lastVisibilityRevision.current === visibilityRevision) return;
    lastVisibilityRevision.current = visibilityRevision;
    const ticket = ++blockReadTicket.current;
    const revision = getAuthSessionRevision();
    const current = () => active.current && ticket === blockReadTicket.current && revision === getAuthSessionRevision();
    setBlocks(null);
    setBlocksRefreshing(true);
    void messagingClient.listBlocks().then((result) => {
      if (!current()) return;
      if (!Array.isArray(result.items)) throw new Error("차단 목록 응답이 유효하지 않아요.");
      setBlocks(result.items);
    }).catch(async (cause: unknown) => {
      const message = await getApiErrorMessage(cause, t("messages.status.settings.loadFailed", "메시지 설정을 불러오지 못했어요."));
      if (current()) setError(message);
    }).finally(() => { if (current()) setBlocksRefreshing(false); });
  }, [t, visibilityRevision]);

  async function updatePreference(input: Partial<Omit<MessagingPreferences, "updatedAt">>) {
    if (!preferences || saving) return;
    const revision = getAuthSessionRevision();
    const current = () => active.current && revision === getAuthSessionRevision();
    const previous = preferences;
    setPreferences({ ...preferences, ...input });
    setSaving(true);
    setError(null);
    try {
      const saved = await messagingClient.updatePreferences(input);
      if (current()) setPreferences(saved);
    } catch (updateError) {
      const message = await getApiErrorMessage(updateError, t("messages.status.settings.saveFailed", "메시지 설정을 저장하지 못했어요."));
      if (current()) { setPreferences(previous); setError(message); }
    } finally {
      if (current()) setSaving(false);
    }
  }

  async function unblock(userId: string) {
    if (pendingUnblocks.current.has(userId)) return;
    const revision = getAuthSessionRevision();
    const current = () => active.current && revision === getAuthSessionRevision();
    blockReadTicket.current += 1;
    pendingUnblocks.current.add(userId);
    setUnblocking(new Set(pendingUnblocks.current));
    setError(null);
    try {
      await setCommunityMemberBlocked(userId, false);
      if (current()) setBlocks((items) => items?.filter((item) => item.user.id !== userId) ?? null);
    } catch (unblockError) {
      const message = await getApiErrorMessage(unblockError, t("messages.status.settings.unblockFailed", "차단을 해제하지 못했어요."));
      if (current()) setError(message);
    } finally {
      pendingUnblocks.current.delete(userId);
      if (current()) setUnblocking(new Set(pendingUnblocks.current));
    }
  }

  return (
    <div className="absolute inset-0 z-20 overflow-y-auto bg-bg/95 p-5 backdrop-blur-sm sm:p-6">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between">
          <div>
            <p className="eyebrow text-accent">메시지 설정</p>
            <h2 className="mt-1 text-xl font-bold">메시지 설정</h2>
          </div>
          <button type="button" onClick={onClose} className="grid size-11 place-items-center rounded-xl hover:bg-raised" aria-label="설정 닫기">
            <X size={18} />
          </button>
        </div>

        {loading ? (
          <div className="grid min-h-64 place-items-center p-2">
            <LoadingState variant="skeleton" label={t("messages.status.settings.loading", "메시지 설정을 불러오는 중")} className="w-full" />
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            {error && <div role="alert" className="rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg [word-break:keep-all]">
              <p>{error}</p><button type="button" onClick={() => void load()} disabled={saving || unblocking.size > 0} className="mt-2 min-h-11 min-w-11 rounded-lg border border-line px-3 py-2 text-xs">{t("messages.status.page.retry", "다시 시도")}</button>
            </div>}
            {preferences && (
              <section className="rounded-2xl border border-line bg-card p-5">
                <h3 className="font-semibold">새 메시지 요청</h3>
                <p className="mt-1 text-xs leading-relaxed text-fg-2">처음 연락하는 회원 중 누구의 요청을 받을지 정해요.</p>
                <select
                  aria-label="새 메시지 요청 수신 범위"
                  value={preferences.receiveFrom}
                  onChange={(event) => void updatePreference({ receiveFrom: event.target.value as MessagingPreferences["receiveFrom"] })}
                  disabled={saving}
                  className="mt-4 h-11 w-full rounded-xl border border-line bg-bg px-3 text-sm outline-none focus:border-accent"
                >
                  <option value="everyone">모든 인증 회원</option>
                  <option value="followers">나를 팔로우한 회원</option>
                  <option value="mutuals">서로 팔로우한 회원</option>
                  <option value="nobody">새 요청 받지 않기</option>
                </select>
                <div className="mt-3 grid grid-cols-4 gap-1.5" aria-hidden="true">
                  {(
                    [
                      ["everyone", "1 · 전체"],
                      ["followers", "2 · 팔로워"],
                      ["mutuals", "3 · 맞팔로우"],
                      ["nobody", "4 · 모두 차단"],
                    ] as const
                  ).map(([level, label], idx) => {
                    const activeIndex = ["everyone", "followers", "mutuals", "nobody"].indexOf(preferences.receiveFrom);
                    const covered = idx <= activeIndex;
                    return (
                      <div
                        key={level}
                        className={`rounded-lg border px-2 py-1.5 text-center text-[11px] font-semibold [word-break:keep-all] ${
                          preferences.receiveFrom === level
                            ? "border-accent bg-accent-soft text-accent"
                            : covered
                              ? "border-accent/35 bg-panel text-fg-2"
                              : "border-line bg-panel/50 text-fg-3"
                        }`}
                      >
                        {label}
                      </div>
                    );
                  })}
                </div>
                <label
                  htmlFor="message-read-receipt"
                  aria-label="읽음 표시 공유"
                  className="mt-4 flex min-h-11 items-center justify-between gap-4 border-t border-line pt-4"
                >
                  <span>
                    <span className="block text-sm font-medium">읽음 표시 공유</span>
                    <span className="mt-0.5 block text-xs text-fg-2">내가 메시지를 읽었는지 상대에게 보여 줘요.</span>
                  </span>
                  <input
                    id="message-read-receipt"
                    type="checkbox"
                    checked={preferences.readReceipt}
                    onChange={(event) => void updatePreference({ readReceipt: event.target.checked })}
                    disabled={saving}
                    className="size-5 accent-accent"
                  />
                </label>
                <label
                  htmlFor="message-email-notification"
                  aria-label="이메일 알림"
                  className="mt-4 flex min-h-11 items-center justify-between gap-4 border-t border-line pt-4"
                >
                  <span>
                    <span className="block text-sm font-medium">이메일 알림</span>
                    <span className="mt-0.5 block text-xs text-fg-2">읽지 않은 새 메시지가 쌓이면 이메일로 알려 줘요. 제작 알림(마감·승인·멘션)의 유형별 설정은 각 작품의 알림 정책에서 정해요.</span>
                  </span>
                  <input
                    id="message-email-notification"
                    type="checkbox"
                    checked={preferences.emailNotification}
                    onChange={(event) => void updatePreference({ emailNotification: event.target.checked })}
                    disabled={saving}
                    className="size-5 accent-accent"
                  />
                </label>
              </section>
            )}

            {blocksRefreshing && <LoadingState variant="skeleton" label={t("messages.status.settings.loading", "메시지 설정을 불러오는 중")} />}
            {blocks !== null && <section className="rounded-2xl border border-line bg-card p-5">
              <h3 className="font-semibold">차단한 회원</h3>
              <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{t("messages.status.settings.blockHelp", "차단 관계가 있는 회원의 글과 댓글은 내 커뮤니티에서 숨겨져요. 새 요청이나 메시지도 주고받을 수 없어요.")}</p>
              {blocks.length === 0 ? (
                <p className="mt-4 rounded-xl bg-panel px-4 py-5 text-center text-sm text-fg-2">{t("messages.status.settings.blockedEmpty", "차단한 회원이 없어요.")}</p>
              ) : (
                <ul className="mt-4 divide-y divide-line">
                  {blocks.map((item) => (
                    <li key={item.user.id} className="flex items-center gap-3 py-3">
                      <UserAvatar user={item.user} size="sm" />
                      <span className="min-w-0 flex-1 break-words text-sm font-medium [word-break:keep-all]">{item.user.name}</span>
                      <button
                        type="button"
                        disabled={unblocking.has(item.user.id)}
                        onClick={() => void unblock(item.user.id)}
                        className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 min-w-11 shrink-0" })}
                      >
                        차단 해제
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>}
          </div>
        )}
      </div>
    </div>
  );
}
