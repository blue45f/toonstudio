import { PackagePlus, Store, Tag, TrendingUp, Users } from "lucide-react";
import { useId, useState } from "react";

import type { MarketSellerSurface } from "../hooks/use-market-seller";
import { formatMarketDateTime } from "../models/market-kind";
import {
  cancelGroupBuyCampaign,
  cancelOpenGroupBuyCampaignsForListings,
  countPendingGroupBuyRefunds,
  createGroupBuyCampaign,
  MAX_GROUP_BUY_DURATION_HOURS,
  MAX_GROUP_BUY_TARGET,
  MIN_GROUP_BUY_TARGET,
} from "../models/market-group-buy";
import { listingValidationMessage } from "../models/market-seller-listing-copy";
import {
  MIN_SELLER_POINT_PRICE,
  removeSellerListings,
  updateSellerListingStatus,
  updateSellerListingsPrice,
  updateSellerListingsStatus,
} from "../models/market-seller-listings";
import {
  bulkSelectionState,
  toggleSelectedId,
} from "../models/market-bulk-selection";

import { MarketSellerListingWizard } from "./MarketSellerListingWizard";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const inputClass =
  "min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "block text-xs font-bold text-fg-2";

export function MarketSellerDashboard({
  surface,
  onChanged,
}: {
  readonly surface: MarketSellerSurface;
  readonly onChanged: () => void;
}) {
  const bt = useBilingual("MarketSellerDashboard");
  const { sellerId, sellerName, myListings, mySales, mySummary, myCampaigns } = surface;
  const progressTitleId = useId();

  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [campaignDrafts, setCampaignDrafts] = useState<
    Readonly<Record<string, { target: string; hours: string }>>
  >({});
  const [selectedListingIds, setSelectedListingIds] = useState<readonly string[]>([]);
  const [bulkPrice, setBulkPrice] = useState("");
  const [confirmBulkRemove, setConfirmBulkRemove] = useState(false);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [previewTargetCount, setPreviewTargetCount] = useState(5);
  const [previewJoinedCount, setPreviewJoinedCount] = useState(3);

  if (!sellerId || !sellerName) return null;

  const openCampaignsCount = myCampaigns.filter((campaign) => campaign.status === "open").length;
  const activeCampaign =
    myCampaigns.find((campaign) => campaign.id === selectedCampaignId) ?? myCampaigns[0] ?? null;
  const goalTarget = activeCampaign ? activeCampaign.targetCount : previewTargetCount;
  const goalCurrent = activeCampaign
    ? activeCampaign.participations.length
    : Math.min(previewJoinedCount, previewTargetCount);
  const goalPct = Math.min(100, Math.max(0, Math.round((goalCurrent / Math.max(1, goalTarget)) * 100)));

  const listingSelectionState = bulkSelectionState(
    myListings.map((listing) => listing.id),
    selectedListingIds,
  );

  const handleBulkPrice = () => {
    const result = updateSellerListingsPrice(sellerId, selectedListingIds, Number(bulkPrice));
    if (!result.ok) {
      setActionMessage(listingValidationMessage(bt, result.reason));
      return;
    }
    setConfirmBulkRemove(false);
    setActionMessage(
      bt(
        `선택한 리스팅 ${result.updated}개의 가격을 ${Number(bulkPrice)}P로 바꿨어요.`,
        `Set the price of ${result.updated} selected listing(s) to ${Number(bulkPrice)}P.`,
      ),
    );
    onChanged();
  };

  const handleBulkStatus = (next: "on-sale" | "suspended") => {
    const cancelled =
      next === "suspended"
        ? cancelOpenGroupBuyCampaignsForListings({
            sellerId,
            listingIds: selectedListingIds,
            currentOwnerId: sellerId,
          })
        : 0;
    const updated = updateSellerListingsStatus(sellerId, selectedListingIds, next);
    setConfirmBulkRemove(false);
    setActionMessage(
      next === "on-sale"
        ? bt(`선택한 리스팅 ${updated}개의 판매를 재개했어요.`, `Resumed sales for ${updated} selected listing(s).`)
        : cancelled > 0
          ? bt(
              `선택한 리스팅 ${updated}개의 판매를 중단하고 진행 중이던 공동구매 ${cancelled}건을 취소·환불 처리했어요.`,
              `Suspended ${updated} listing(s) and cancelled ${cancelled} open group buy(s) for refund.`,
            )
          : bt(`선택한 리스팅 ${updated}개의 판매를 중단했어요.`, `Suspended sales for ${updated} selected listing(s).`),
    );
    onChanged();
  };

  const handleBulkRemove = () => {
    const cancelled = cancelOpenGroupBuyCampaignsForListings({
      sellerId,
      listingIds: selectedListingIds,
      currentOwnerId: sellerId,
    });
    const removed = removeSellerListings(sellerId, selectedListingIds);
    setSelectedListingIds([]);
    setConfirmBulkRemove(false);
    setActionMessage(
      cancelled > 0
        ? bt(
            `선택한 리스팅 ${removed}개를 삭제하고 진행 중이던 공동구매 ${cancelled}건을 취소·환불 처리했어요.`,
            `Deleted ${removed} listing(s) and cancelled ${cancelled} open group buy(s) for refund.`,
          )
        : bt(
            `선택한 리스팅 ${removed}개를 삭제했어요.`,
            `Deleted ${removed} selected listing(s).`,
          ),
    );
    onChanged();
  };

  const handleToggleStatus = (listingId: string, next: "on-sale" | "suspended") => {
    const cancelled =
      next === "suspended"
        ? cancelOpenGroupBuyCampaignsForListings({
            sellerId,
            listingIds: [listingId],
            currentOwnerId: sellerId,
          })
        : 0;
    updateSellerListingStatus(listingId, next);
    setActionMessage(
      next === "on-sale"
        ? bt("판매를 재개했어요.", "The listing is on sale again.")
        : cancelled > 0
          ? bt(
              `판매를 중단하고 진행 중이던 공동구매 ${cancelled}건을 취소·환불 처리했어요.`,
              `Sales suspended and ${cancelled} open group buy(s) cancelled for refund.`,
            )
          : bt("판매를 중단했어요.", "Sales suspended."),
    );
    onChanged();
  };

  const handleOpenCampaign = (listingId: string) => {
    const draft = campaignDrafts[listingId] ?? { target: "3", hours: "72" };
    const targetCount = Number(draft.target);
    const hours = Number(draft.hours);
    const result = createGroupBuyCampaign({
      listingId,
      sellerId,
      targetCount,
      deadlineAt: new Date(Date.now() + hours * 3_600_000),
    });
    setActionMessage(
      result.ok
        ? bt("공동구매를 개설했어요. 공동구매 섹션에서 진행 상황을 볼 수 있어요.", "Group buy opened. Track it in the group buy section.")
        : result.reason === "already-open"
          ? bt("이미 진행 중인 공동구매가 있어요.", "A group buy is already open for this listing.")
          : result.reason === "target-out-of-range"
            ? bt(`목표 인원은 ${MIN_GROUP_BUY_TARGET}~${MAX_GROUP_BUY_TARGET}명이에요.`, `The target must be between ${MIN_GROUP_BUY_TARGET} and ${MAX_GROUP_BUY_TARGET}.`)
            : result.reason === "deadline-out-of-range"
              ? bt(`마감은 최대 ${MAX_GROUP_BUY_DURATION_HOURS / 24}일 뒤까지예요.`, `The deadline can be at most ${MAX_GROUP_BUY_DURATION_HOURS / 24} days out.`)
              : bt("공동구매를 개설하지 못했어요. 판매 중인 리스팅인지 확인하세요.", "Could not open the group buy. Check that the listing is on sale."),
    );
    onChanged();
  };

  const handleCancelCampaign = (campaignId: string) => {
    const result = cancelGroupBuyCampaign({
      campaignId,
      sellerId,
      currentOwnerId: sellerId,
    });
    setActionMessage(
      result.ok
        ? bt("공동구매를 취소했어요. 내 예약이 있으면 환불됐고, 다른 참여자 몫은 그 계정 접속 시 환불돼요.", "Group buy cancelled. Your reservation was refunded; other participants are refunded on their next visit.")
        : bt("취소할 수 없어요. 이미 종료된 캠페인일 수 있어요.", "Could not cancel. The campaign may already be closed."),
    );
    onChanged();
  };

  return (
    <div className="space-y-8 [word-break:keep-all]">
      <section
        aria-label={bt("판매자 스튜디오 현황", "Seller studio overview")}
        className="grid gap-4 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-[148px_minmax(0,1fr)] sm:items-center"
      >
        <img
          src="/images/section-market.webp"
          alt={bt("창작자 마켓 판매 스튜디오 일러스트", "Creator market seller studio illustration")}
          loading="lazy"
          decoding="async"
          className="h-24 w-full rounded-xl border border-line object-cover"
        />
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="inline-flex items-center gap-2 text-sm font-bold text-fg">
              <Store size={16} className="text-accent" aria-hidden="true" />
              <span>{bt(`${sellerName} 판매자 스튜디오`, `${sellerName}'s Seller Studio`)}</span>
            </p>
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
              <PackagePlus size={13} className="text-accent" aria-hidden="true" />
              {bt(`${myListings.length}건 등록`, `${myListings.length} listings`)}
            </span>
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-fg-2 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <Users size={13} className="text-cool" aria-hidden="true" />
              {bt(`공동구매 ${openCampaignsCount}건 진행 중`, `${openCampaignsCount} open group buys`)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <TrendingUp size={13} className="text-good" aria-hidden="true" />
              {bt(`정산 예정 ${mySummary.settlementPoints}P`, `Pending settlement ${mySummary.settlementPoints}P`)}
            </span>
          </div>
        </div>
      </section>

      <MarketSellerListingWizard
        sellerId={sellerId}
        sellerName={sellerName}
        onCreated={onChanged}
      />

      {actionMessage ? (
        <p role="status" className="rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg">
          {actionMessage}
        </p>
      ) : null}

      <section aria-label={bt("내 리스팅", "My listings")}>
        <h3 className="inline-flex items-center gap-2 text-base font-bold text-fg">
          <Store size={16} className="text-accent" aria-hidden="true" />
          <span>{bt("내 리스팅", "My listings")}</span>{" "}
          <span className="numeral tnum text-sm text-fg-3">{myListings.length}</span>
        </h3>
        {myListings.length === 0 ? (
          <p className="mt-3 rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg-2">
            {bt("아직 등록한 리스팅이 없어요. 위 폼에서 첫 리스팅을 만들어 보세요.", "No listings yet. Create your first one with the form above.")}
          </p>
        ) : (
          <>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-panel px-4 py-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-fg">
              <input
                type="checkbox"
                className="size-4 shrink-0"
                checked={listingSelectionState === "all"}
                ref={(element) => {
                  if (element) element.indeterminate = listingSelectionState === "some";
                }}
                onChange={() => {
                  setConfirmBulkRemove(false);
                  setSelectedListingIds(
                    listingSelectionState === "all"
                      ? []
                      : myListings.map((listing) => listing.id),
                  );
                }}
                aria-label={bt("내 리스팅 전체 선택", "Select all my listings")}
              />
              {bt("전체 선택", "Select all")}
            </label>
            <p className="text-sm text-fg-2">
              {bt(`${selectedListingIds.length}개 선택됨`, `${selectedListingIds.length} selected`)}
            </p>
            {selectedListingIds.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="seller-bulk-price" className={labelClass}>
                  {bt("일괄 가격 (P)", "Bulk price (P)")}
                </label>
                <input
                  id="seller-bulk-price"
                  type="number"
                  min={MIN_SELLER_POINT_PRICE}
                  step={1}
                  className={cn(inputClass, "w-28")}
                  value={bulkPrice}
                  onChange={(event) => setBulkPrice(event.target.value)}
                />
                <button
                  type="button"
                  onClick={handleBulkPrice}
                  disabled={bulkPrice.trim() === ""}
                  className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                >
                  {bt("가격 일괄 변경", "Apply price")}
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkStatus("on-sale")}
                  className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                >
                  {bt("판매 재개", "Resume sales")}
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkStatus("suspended")}
                  className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                >
                  {bt("판매 중단", "Suspend sales")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmBulkRemove) handleBulkRemove();
                    else setConfirmBulkRemove(true);
                  }}
                  className={buttonClass({
                    variant: confirmBulkRemove ? "solid" : "outline",
                    size: "sm",
                    className: "min-h-11",
                  })}
                >
                  {confirmBulkRemove
                    ? bt(`정말 ${selectedListingIds.length}개를 삭제할까요?`, `Really delete ${selectedListingIds.length}?`)
                    : bt("삭제", "Delete")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmBulkRemove(false);
                    setSelectedListingIds([]);
                  }}
                  className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
                >
                  {bt("선택 해제", "Clear selection")}
                </button>
              </div>
            ) : null}
          </div>
          <ul className="mt-3 space-y-3">
            {myListings.map((listing) => {
              const openCampaign = myCampaigns.find(
                (campaign) => campaign.listingId === listing.id && campaign.status === "open",
              );
              const draft = campaignDrafts[listing.id] ?? { target: "3", hours: "72" };
              return (
                <li key={listing.id} className="rounded-xl border border-line bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0"
                        checked={selectedListingIds.includes(listing.id)}
                        onChange={() => {
                          setConfirmBulkRemove(false);
                          setSelectedListingIds((current) =>
                            toggleSelectedId(current, listing.id),
                          );
                        }}
                        aria-label={bt(`${listing.title} 선택`, `Select ${listing.title}`)}
                      />
                      <p className="min-w-0 truncate text-sm font-bold text-fg">{listing.title}</p>
                    </label>
                    <span className="numeral tnum inline-flex items-center gap-1 text-sm font-bold text-fg">
                      <Tag size={13} className="text-accent" aria-hidden="true" />
                      {listing.pointPrice}P
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span
                      className={
                        listing.status === "on-sale"
                          ? "rounded-full bg-good/15 px-2.5 py-0.5 text-xs font-bold text-fg"
                          : "rounded-full bg-raised px-2.5 py-0.5 text-xs font-bold text-fg-2"
                      }
                    >
                      {listing.status === "on-sale" ? bt("판매 중", "On sale") : bt("판매 중단", "Suspended")}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleStatus(
                          listing.id,
                          listing.status === "on-sale" ? "suspended" : "on-sale",
                        )
                      }
                      className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                    >
                      {listing.status === "on-sale" ? bt("판매 중단", "Suspend sales") : bt("판매 재개", "Resume sales")}
                    </button>
                  </div>
                  {listing.status === "on-sale" ? (
                    openCampaign ? (
                      <p className="mt-3 text-xs text-fg-2">
                        {bt(
                          `공동구매 진행 중 — ${openCampaign.participations.length}/${openCampaign.targetCount}명, 마감 ${formatMarketDateTime(openCampaign.deadlineAt)}`,
                          `Group buy open — ${openCampaign.participations.length}/${openCampaign.targetCount}, ends ${formatMarketDateTime(openCampaign.deadlineAt)}`,
                        )}
                      </p>
                    ) : (
                      <div className="mt-3 flex flex-wrap items-end gap-2">
                        <div>
                          <label htmlFor={`gb-target-${listing.id}`} className={labelClass}>
                            {bt("목표 인원", "Target")}
                          </label>
                          <input
                            id={`gb-target-${listing.id}`}
                            type="number"
                            min={MIN_GROUP_BUY_TARGET}
                            max={MAX_GROUP_BUY_TARGET}
                            className={cn(inputClass, "mt-1 w-24")}
                            value={draft.target}
                            onChange={(event) =>
                              setCampaignDrafts((prev) => ({
                                ...prev,
                                [listing.id]: { ...draft, target: event.target.value },
                              }))
                            }
                          />
                        </div>
                        <div>
                          <label htmlFor={`gb-hours-${listing.id}`} className={labelClass}>
                            {bt("마감까지 (시간)", "Hours until deadline")}
                          </label>
                          <input
                            id={`gb-hours-${listing.id}`}
                            type="number"
                            min={1}
                            max={MAX_GROUP_BUY_DURATION_HOURS}
                            className={cn(inputClass, "mt-1 w-28")}
                            value={draft.hours}
                            onChange={(event) =>
                              setCampaignDrafts((prev) => ({
                                ...prev,
                                [listing.id]: { ...draft, hours: event.target.value },
                              }))
                            }
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenCampaign(listing.id)}
                          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                        >
                          {bt("공동구매 개설", "Open group buy")}
                        </button>
                      </div>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
          </>
        )}
      </section>

      <section aria-label={bt("내 공동구매", "My group buys")}>
        <h3 className="inline-flex items-center gap-2 text-base font-bold text-fg">
          <Users size={16} className="text-accent" aria-hidden="true" />
          <span>{bt("내 공동구매", "My group buys")}</span>{" "}
          <span className="numeral tnum text-sm text-fg-3">{myCampaigns.length}</span>
        </h3>
        <div className="mt-3 rounded-xl border border-line bg-panel p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-fg">
              {activeCampaign
                ? (myListings.find((listing) => listing.id === activeCampaign.listingId)?.title ?? bt("공동구매 진행률", "Group buy progress"))
                : bt("공동구매 목표 달성률 미리보기", "Group buy goal progress preview")}
            </span>
            <span className="font-bold text-accent tabular-nums">
              {goalCurrent}/{goalTarget}{bt("명", " joined")} · {goalPct}%
            </span>
          </div>
          <svg viewBox="0 0 360 32" className="w-full" role="img" aria-labelledby={progressTitleId}>
            <title id={progressTitleId}>{bt(`공동구매 목표 달성률 ${goalPct}%`, `Group buy progress ${goalPct}%`)}</title>
            <rect x="0" y="6" width="360" height="12" rx="6" fill="var(--color-card)" stroke="var(--color-line)" strokeWidth="1" />
            <rect
              x="0" y="6" width={Math.max(goalPct > 0 ? 10 : 0, (360 * goalPct) / 100)} height="12" rx="6"
              fill={goalPct >= 100 ? "var(--color-good)" : "var(--color-accent)"}
            />
            <line x1="180" y1="3" x2="180" y2="21" stroke="var(--color-line-strong)" strokeWidth="1.2" strokeDasharray="2 2" />
            <text x="0" y="30" fill="var(--color-fg-2)" fontSize="9.5">0%</text>
            <text x="180" y="30" textAnchor="middle" fill="var(--color-fg-2)" fontSize="9.5">50%</text>
            <text x="360" y="30" textAnchor="end" fill="var(--color-fg-2)" fontSize="9.5">100%</text>
          </svg>
          {!activeCampaign && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-fg-2">
              <label className="inline-flex min-h-11 items-center gap-2">
                <span>{bt("예상 참여", "Preview joined")}</span>
                <input
                  type="range" min={0} max={previewTargetCount} value={Math.min(previewJoinedCount, previewTargetCount)}
                  aria-label={bt("공동구매 예상 참여 인원", "Preview group buy participants")}
                  onChange={(event) => setPreviewJoinedCount(Number(event.currentTarget.value))}
                  className="min-h-11 cursor-pointer accent-accent"
                />
              </label>
              <label className="inline-flex items-center gap-2">
                <span>{bt("목표", "Target")}</span>
                <input
                  type="number" min={MIN_GROUP_BUY_TARGET} max={20} value={previewTargetCount}
                  aria-label={bt("공동구매 미리보기 목표 인원", "Preview group buy target")}
                  onChange={(event) => setPreviewTargetCount(Math.max(MIN_GROUP_BUY_TARGET, Math.min(20, Number(event.currentTarget.value) || 2)))}
                  className="min-h-11 w-16 rounded-lg border border-line bg-card px-2 py-1 text-xs tabular-nums"
                />
              </label>
            </div>
          )}
        </div>
        {myCampaigns.length === 0 ? (
          <p className="mt-3 text-sm text-fg-2">
            {bt("개설한 공동구매가 없어요.", "You have not opened any group buys.")}
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {myCampaigns.map((campaign) => {
              const pendingRefunds = countPendingGroupBuyRefunds(campaign);
              const isFocused = activeCampaign?.id === campaign.id;
              return (
                <li
                  key={campaign.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-4"
                >
                  <button
                    type="button"
                    aria-pressed={isFocused}
                    onClick={() => setSelectedCampaignId(campaign.id)}
                    className="min-h-11 flex-1 text-left text-sm text-fg-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <span className="font-bold text-fg">
                      {myListings.find((listing) => listing.id === campaign.listingId)?.title
                        ?? bt("리스팅", "Listing")}
                    </span>{" "}
                    · {campaign.participations.length}/{campaign.targetCount}
                    {bt("명", " joined")} ·{" "}
                    {campaign.status === "open"
                      ? bt("진행 중", "Open")
                      : campaign.status === "succeeded"
                        ? bt("달성 확정", "Succeeded")
                        : campaign.status === "failed"
                          ? bt("미달 종료", "Ended below target")
                          : bt("취소됨", "Cancelled")}
                    {pendingRefunds > 0
                      ? bt(` · 환불 대기 ${pendingRefunds}명`, ` · ${pendingRefunds} refund(s) pending`)
                      : ""}
                  </button>
                  {campaign.status === "open" ? (
                    <button
                      type="button"
                      onClick={() => handleCancelCampaign(campaign.id)}
                      className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                    >
                      {bt("캠페인 취소", "Cancel campaign")}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label={bt("정산 내역", "Settlement")}>
        <h3 className="inline-flex items-center gap-2 text-base font-bold text-fg">
          <TrendingUp size={16} className="text-good" aria-hidden="true" />
          <span>{bt("정산 내역", "Settlement")}</span>
        </h3>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              [bt("판매 건수", "Sales"), mySummary.saleCount],
              [bt("총 판매액", "Gross"), mySummary.grossPoints],
              [bt("플랫폼 수수료 (10%)", "Platform fee (10%)"), mySummary.feePoints],
              [bt("정산 예정액", "To settle"), mySummary.settlementPoints],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="rounded-xl border border-line bg-card p-4">
              <dt className="text-xs font-bold text-fg-3">{label}</dt>
              <dd className="numeral tnum mt-1 text-lg font-bold text-fg">
                {value}
                {label !== bt("판매 건수", "Sales") ? "P" : ""}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs leading-5 text-fg-3">
          {bt(
            "정산은 이 브라우저의 판매 원장 기록 기준이에요. 포인트 지갑으로의 실제 입금은 서버 정산 계약이 연결될 때 이 기록을 기준으로 처리되며, 지금은 잔액에 가산되지 않아요.",
            "Settlement figures come from this browser's sales ledger. Actual crediting to the points wallet happens through a server settlement contract once connected; balances are not credited yet.",
          )}
        </p>
        <p className="mt-3">
          <Link href="/creator/revenue" className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}>
            {bt(
              "수익 대시보드에서 멤버십·후원 수익과 함께 보기",
              "View with membership and tip revenue in the revenue dashboard",
            )}
          </Link>
        </p>
        {mySales.length === 0 ? (
          <p className="mt-3 text-sm text-fg-2">{bt("아직 판매 기록이 없어요.", "No sales yet.")}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {mySales.map((sale) => (
              <li
                key={sale.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-4 py-3 text-sm"
              >
                <span className="min-w-0 truncate font-semibold text-fg">{sale.listingTitle}</span>
                <span className="numeral tnum text-xs text-fg-2">
                  {sale.source === "group-buy" ? bt("공동구매", "Group buy") : bt("직접 구매", "Direct")}{" "}
                  · {bt("총", "Gross")} {sale.grossPoints}P · {bt("수수료", "Fee")} {sale.feePoints}P ·{" "}
                  {bt("정산", "Settle")} {sale.settlementPoints}P · {formatMarketDateTime(sale.occurredAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
