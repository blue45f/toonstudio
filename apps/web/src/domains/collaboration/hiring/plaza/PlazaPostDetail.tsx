/**
 * 모집 상세. 자리 고르기는 내 모집에서만(서버는 소유자를 보지 않는다 — 클라가 지키는 약속).
 * 채운 자리에는 진행 줄을 붙인다: 내 모집이거나, 내가 그 자리에 들어간 경우만.
 */

import { ArrowLeft, Check } from "lucide-react";
import { createElement, useEffect } from "react";

import { PlazaProgress } from "./PlazaProgress";
import { usePlazaCopy } from "./plaza-copy";
import { isSlotFull } from "./plaza-fit";
import { iconForRole, zoneOfRole } from "./plaza-guild-icons";
import { usePlazaStore } from "./plaza-store";
import type { PlazaActor, PlazaData, PlazaPerson, PlazaPost, PlazaPrimaryId, PlazaSelf, PlazaSlot, ProgressStep } from "./plaza-types";

export interface PlazaPostDetailProps {
  readonly post: PlazaPost;
  readonly people: readonly PlazaPerson[];
  readonly actor: PlazaActor;
  readonly self: PlazaSelf;
  readonly primaryId: PlazaPrimaryId | null;
  readonly assignedToMe: PlazaData["assignedToMe"];
  readonly onBack: () => void;
  readonly onTalkAboutPost: (postId: string, slotId: string) => void;
  readonly onCurrentStepChange: (step: ProgressStep | null) => void;
}

function showsProgress(post: PlazaPost, slot: PlazaSlot, actor: PlazaActor, assignedToMe: PlazaData["assignedToMe"]): boolean {
  if (slot.filledIds.length === 0) return false;
  if (post.mine) return true;
  if (actor.userId && slot.filledIds.includes(actor.userId)) return true;
  return assignedToMe.some((item) => item.postId === post.postId && item.slotId === slot.slotId);
}

function matchesMyRole(self: PlazaSelf, slot: PlazaSlot): boolean {
  if (!self.visible || !self.roleCode) return false;
  return self.roleCode === slot.roleCode || zoneOfRole(self.roleCode) === zoneOfRole(slot.roleCode);
}

export function PlazaPostDetail(props: PlazaPostDetailProps) {
  const { post } = props;
  const { pc, roleLabel, krw } = usePlazaCopy();
  const selectedSlotId = usePlazaStore((s) => (s.selectedPostId === post.postId ? s.selectedSlotId : null));
  const selectSlot = usePlazaStore((s) => s.selectSlot);
  const progressSlot = post.slots.find((slot) => showsProgress(post, slot, props.actor, props.assignedToMe));
  const hasProgress = progressSlot !== undefined;
  const { onCurrentStepChange } = props;
  useEffect(() => {
    // 진행 줄이 없는 모집이면 주 단추 판정에서 단계를 비운다(진행 줄이 있으면 PlazaProgress가 알린다).
    if (!hasProgress) onCurrentStepChange(null);
  }, [hasProgress, onCurrentStepChange]);

  return (
    <div className="flex flex-col gap-3 p-3 [word-break:keep-all]" data-plaza-post-detail={post.postId} data-provenance={post.provenance}>
      <button type="button" onClick={props.onBack} className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm text-fg-2 hover:text-fg">
        <ArrowLeft className="size-4" strokeWidth={1.5} aria-hidden="true" />
        {pc("posts.back")}
      </button>
      <div>
        <h3 className="text-base font-medium text-fg" data-user-content>{post.title}</h3>
        {post.studioName ? <p className="text-sm text-fg-2" data-user-content>{post.studioName}</p> : null}
      </div>
      <ul className="flex flex-col gap-2">
        {post.slots.map((slot) => {
          const full = isSlotFull(slot);
          const pressed = selectedSlotId === slot.slotId;
          return (
            <li key={slot.slotId} className="flex flex-col gap-2 rounded-lg border border-line p-3">
              <div className="flex items-center gap-2 text-sm">
                {createElement(iconForRole(slot.roleCode), { className: "size-4 shrink-0 text-fg-2", strokeWidth: 1.5, "aria-hidden": true })}
                <span className="min-w-0 flex-1 font-medium text-fg">{roleLabel(slot.roleCode)}</span>
                <span className="shrink-0 tabular-nums text-fg-2">{slot.filledIds.length}/{slot.requiredCount}</span>
              </div>
              <p className="text-sm tabular-nums text-fg-2">
                {pc("card.rate", { amount: krw(slot.budgetPerCutKrw) })}
                {slot.urgent ? ` · ${pc("posts.urgent")}` : ""}
              </p>
              {post.mine && !full ? (
                <button
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => selectSlot(post.postId, pressed ? null : slot.slotId)}
                  className={`inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg border px-3 text-sm ${pressed ? "border-fg font-medium text-fg" : "border-line text-fg-2 hover:text-fg"}`}
                >
                  {pressed ? <Check className="size-4" strokeWidth={1.75} aria-hidden="true" /> : null}
                  {pc("posts.pick")}
                </button>
              ) : null}
              {!post.mine && !full && matchesMyRole(props.self, slot) ? (
                <div className="flex flex-wrap items-center gap-2 text-sm text-fg-2">
                  <span>{pc("posts.mineFit")}</span>
                  <button type="button" onClick={() => props.onTalkAboutPost(post.postId, slot.slotId)} className="min-h-11 rounded-lg border border-line-strong px-3 text-sm text-fg hover:bg-card">
                    {pc("card.talk")}
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {progressSlot ? (
        <PlazaProgress
          post={post}
          slot={progressSlot}
          assignee={props.people.find((person) => progressSlot.filledIds.includes(person.id))}
          actor={props.actor}
          primaryId={props.primaryId}
          onCurrentStepChange={props.onCurrentStepChange}
        />
      ) : null}
    </div>
  );
}
