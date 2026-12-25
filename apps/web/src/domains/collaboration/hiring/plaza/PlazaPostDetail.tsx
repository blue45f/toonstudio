/**
 * 모집 상세. 자리 고르기는 내 모집에서만(서버는 소유자를 보지 않는다 — 클라가 지키는 약속).
 * 채운 자리에는 진행 줄을 붙인다: 내 모집이거나, 내가 그 자리에 들어간 경우만.
 * 정식 구인·의뢰 게시판(`/collaborate/:id`) 및 면접·제안 관리(`/team/recruiting`)로 바로 이어진다.
 */

import { ArrowLeft, ArrowUpRight, Check, MapPin } from "lucide-react";
import { createElement, useEffect, type ReactNode } from "react";
import { useInRouterContext } from "react-router-dom";

import Link from "@/shared/navigation/router-link";

import { PlazaProgress } from "./PlazaProgress";
import { PlazaCastPortrait } from "./avatar/PlazaCastPortrait";
import { resolveArchetypeForRole } from "./avatar/plaza-avatar-catalog";
import { usePlazaCopy } from "./plaza-copy";
import { isSlotFull } from "./plaza-fit";
import { PLAZA_GUILD_ICONS, PLAZA_ZONE_PIGMENT, iconForRole, zoneOfRole } from "./plaza-guild-icons";
import { PLAZA_ZONE_ROOM_ART } from "./plaza-room-art-catalog";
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

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const LINK_CHIP = `inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg border border-line bg-canvas px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none ${FOCUS_RING}`;

function DetailSafeLink({
  href,
  className,
  children,
}: {
  readonly href: string;
  readonly className: string;
  readonly children: ReactNode;
}) {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}

export function PlazaPostDetail(props: PlazaPostDetailProps) {
  const { post } = props;
  const { pc, roleLabel, zoneLabel, krw } = usePlazaCopy();
  const primaryZone = post.slots[0] ? zoneOfRole(post.slots[0].roleCode) : "production-ip";
  const primaryRoomArt = PLAZA_ZONE_ROOM_ART[primaryZone];
  const primaryPigment = PLAZA_ZONE_PIGMENT[primaryZone];
  const selectedSlotId = usePlazaStore((s) => (s.selectedPostId === post.postId ? s.selectedSlotId : null));
  const selectSlot = usePlazaStore((s) => s.selectSlot);
  const requestWalkTo = usePlazaStore((s) => s.requestWalkTo);
  const progressSlot = post.slots.find((slot) => showsProgress(post, slot, props.actor, props.assignedToMe));
  const hasProgress = progressSlot !== undefined;
  const { onCurrentStepChange } = props;
  useEffect(() => {
    // 진행 줄이 없는 모집이면 주 단추 판정에서 단계를 비운다(진행 줄이 있으면 PlazaProgress가 알린다).
    if (!hasProgress) onCurrentStepChange(null);
  }, [hasProgress, onCurrentStepChange]);

  return (
    <div className="flex flex-col gap-3 p-3 [word-break:keep-all]" data-plaza-post-detail={post.postId} data-provenance={post.provenance}>
      <button
        type="button"
        onClick={props.onBack}
        className={`inline-flex min-h-11 min-w-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm text-fg-2 hover:text-fg ${FOCUS_RING}`}
      >
        <ArrowLeft className="size-4" strokeWidth={1.5} aria-hidden="true" />
        {pc("posts.back")}
      </button>
      <div
        data-testid="plaza-detail-room-banner"
        data-plaza-zone={primaryZone}
        className="relative overflow-hidden rounded-xl border border-line bg-canvas"
      >
        <span
          aria-hidden="true"
          className="block h-24 w-full bg-card bg-cover bg-center [forced-colors:hidden]"
          style={{ backgroundImage: `url('${primaryRoomArt.src}')` }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[3px]"
          style={{ backgroundColor: primaryPigment }}
        />
        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-panel px-3 py-2">
          {createElement(PLAZA_GUILD_ICONS[primaryZone], { size: 14, strokeWidth: 1.6, "aria-hidden": true, className: "shrink-0 text-fg-2" })}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-fg">{zoneLabel(primaryZone)}</p>
            <p className="truncate text-xs text-fg-2">{pc(primaryRoomArt.craftSummaryKey)}</p>
          </div>
          <button
            type="button"
            data-testid="plaza-detail-show-on-floor"
            onClick={() => requestWalkTo({ postId: post.postId })}
            className={`inline-flex min-h-11 min-w-11 shrink-0 items-center gap-1 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none ${FOCUS_RING}`}
          >
            <MapPin className="size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>{pc("people.showOnFloor")}</span>
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-base font-medium text-fg" data-user-content>{post.title}</p>
        {post.studioName ? <p className="text-sm text-fg-2" data-user-content>{post.studioName}</p> : null}
        {post.collaborationPostId ? (
          <span className="inline-flex self-start rounded-md border border-accent/50 bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
            {pc("board.linkedBadge")}
          </span>
        ) : null}
      </div>
      <ul className="flex flex-col gap-2">
        {post.slots.map((slot) => {
          const full = isSlotFull(slot);
          const pressed = selectedSlotId === slot.slotId;
          const slotArchetype = resolveArchetypeForRole(slot.roleCode);
          const pipTotal = Math.min(12, Math.max(slot.requiredCount, slot.filledIds.length));
          return (
            <li key={slot.slotId} className="flex flex-col gap-2.5 rounded-xl border border-line bg-canvas p-3">
              <div className="flex items-center gap-2.5 text-sm">
                <PlazaCastPortrait archetypeId={slotArchetype} size={32} className="rounded-lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-center gap-1.5">
                    {createElement(iconForRole(slot.roleCode), { className: "size-3.5 shrink-0 text-fg-2", strokeWidth: 1.5, "aria-hidden": true })}
                    <span className="min-w-0 flex-1 font-medium text-fg">{roleLabel(slot.roleCode)}</span>
                  </div>
                  <p className="text-xs tabular-nums text-fg-2">
                    {pc("card.rate", { amount: krw(slot.budgetPerCutKrw) })}
                    {slot.urgent ? ` · ${pc("posts.urgent")}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span aria-hidden="true" data-plaza-slot-pips="" className="inline-flex items-center gap-1">
                    {Array.from({ length: pipTotal }, (_, idx) => {
                      const filledPip = idx < slot.filledIds.length;
                      return (
                        <span
                          key={idx}
                          data-plaza-slot-pip={filledPip ? "filled" : "empty"}
                          className={
                            filledPip
                              ? "size-2 rounded-full bg-good"
                              : "size-2 rounded-full border border-dashed border-line-strong"
                          }
                        />
                      );
                    })}
                  </span>
                  <span className="text-xs tabular-nums text-fg-2">{slot.filledIds.length}/{slot.requiredCount}</span>
                </div>
              </div>
              {slot.filledIds.length > 0 ? (
                <ul className="flex flex-wrap gap-1.5" data-plaza-slot-members="">
                  {slot.filledIds.map((memberId) => {
                    const member = props.people.find((p) => p.id === memberId);
                    const memberArchetype = member
                      ? resolveArchetypeForRole(member.roleCode, member.avatarArchetype)
                      : slotArchetype;
                    return (
                      <li
                        key={memberId}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1 text-xs text-fg"
                      >
                        <PlazaCastPortrait archetypeId={memberArchetype} size={20} className="rounded-md" />
                        {member ? (
                          <span className="max-w-36 truncate font-medium" data-user-content>
                            {member.name}
                          </span>
                        ) : (
                          <span className="max-w-36 truncate text-fg-2">
                            {pc("self.fallbackName", { id: memberId.slice(0, 4) })}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {post.mine && !full ? (
                <button
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => selectSlot(post.postId, pressed ? null : slot.slotId)}
                  className={`inline-flex min-h-11 min-w-11 items-center gap-1.5 self-start rounded-lg border px-3 text-sm transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING} ${pressed ? "border-fg font-medium text-fg" : "border-line text-fg-2 hover:text-fg"}`}
                >
                  {pressed ? <Check className="size-4" strokeWidth={1.75} aria-hidden="true" /> : null}
                  {pc("posts.pick")}
                </button>
              ) : null}
              {!post.mine && !full && matchesMyRole(props.self, slot) ? (
                <div className="flex flex-wrap items-center gap-2 text-sm text-fg-2">
                  <span>{pc("posts.mineFit")}</span>
                  <button
                    type="button"
                    onClick={() => props.onTalkAboutPost(post.postId, slot.slotId)}
                    className={`min-h-11 min-w-11 rounded-lg border border-line-strong px-3 text-sm text-fg transition-colors duration-150 hover:bg-card motion-reduce:transition-none ${FOCUS_RING}`}
                  >
                    {pc("card.talk")}
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {/* 실전 채용 파이프라인 연결: 정식 공고 지원·확장 및 면접실·제안 관리 */}
      {post.provenance !== "example" ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3" data-testid="plaza-post-hiring-actions">
          {post.collaborationPostId ? (
            <DetailSafeLink href={`/collaborate/${post.collaborationPostId}`} className={`${LINK_CHIP} border-accent/60 text-fg`}>
              <span>{pc("board.openFormal")}</span>
              <ArrowUpRight className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            </DetailSafeLink>
          ) : post.mine ? (
            <DetailSafeLink href="/collaborate/new?template=ink" className={LINK_CHIP}>
              <span>{pc("board.exportFormal")}</span>
              <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
            </DetailSafeLink>
          ) : null}
          <DetailSafeLink href="/team/recruiting?panel=rooms" className={LINK_CHIP}>
            {pc("board.openInterviewRoom")}
          </DetailSafeLink>
          <DetailSafeLink href="/team/recruiting?panel=offers" className={LINK_CHIP}>
            {pc("board.openOffers")}
          </DetailSafeLink>
        </div>
      ) : null}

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
