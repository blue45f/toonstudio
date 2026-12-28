/** Preset discovery shares the existing catalog/commit authority; favorites are UI preferences. */
import { Bookmark, Layers, Search, SlidersHorizontal, Star, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { STUDIO_FOCUS_RING, StudioEmptyState, studioSegmentChipClass } from "../../studio-panel-ui";
import { studioVrmHairClipCopy } from "../../vrm/studio-vrm-hair-clip-copy";
import "../../studio-creator-workflow-status-i18n";

import { CHARACTER_GENRE_TAG_LABELS, CHARACTER_POSE_GROUPS, type CharacterPoseGroupId } from "./character-sculpt-catalog";
import { arrangeCharacterPoseShelf, POSE_GROUP_EN } from "./character-sculpt-performance";
import { countCharacterAvailability, discoverCharacterEntries } from "./character-sculpt-discovery";
import {
  buildStudioGen3dSlotGenerationPlan,
  diagnoseGen3dCreditWalletStatus,
  STUDIO_GEN3D_GENERATED_GLB_CATALOG,
  STUDIO_GEN3D_VISUAL_PROFILES,
  type StudioGen3dGeneratedGlbId,
  type StudioGen3dVisualStyleId,
} from "./character-gen3d-mcp-bridge";
import { CharacterPresetSample } from "./CharacterPerformanceTile";
import { CharacterPoseHandOptions } from "./CharacterPoseHandOptions";
import { useCharacterShaperMaterialSettings } from "./character-sculpt-session-settings";
import {
  CHARACTER_HAND_SIDE_OPTIONS,
  CHARACTER_SHELF_COLUMNS,
  characterSlotSelection,
  collectShelfTags,
  isCharacterEntrySelected,
  isCharacterMultiSlot,
  listShelfEntries,
  moveCharacterGridIndex,
  pushCharacterShaperKeyLayer,
} from "./character-sculpt-ui-model";
import { CharacterShaperGenreStarters } from "./CharacterSculptGenreStarters";
import { searchCharacterRoles } from "./character-role-looks";
import { CharacterRoleLooks } from "./CharacterRoleLooks";
import { CharacterSlotCard } from "./CharacterSlotCard";
import { useCharacterPresetInteraction } from "./useCharacterPresetInteraction";
import { useCharacterShaperFavorites } from "./useCharacterSculptFavorites";
import "./character-pose-result.css";

import type { CharacterGenreTag, CharacterSlotAvailability, CharacterSlotEntry } from "./character-sculpt-contract";
import type { CharacterShelfCollection } from "./character-sculpt-discovery";
import type { CharacterShaperShelfProps, CharacterSlotCardProps } from "./character-sculpt-ui-contract";
import type { CharacterGridDirection } from "./character-sculpt-ui-model";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const SEARCH_DEBOUNCE_MS = 120;
const AUDITION_DELAY_MS = 140;
const COLLECTIONS: readonly { readonly id: CharacterShelfCollection; readonly label: string }[] = [
  { id: "all", label: "모두" },
  { id: "favorites", label: "즐겨찾기" },
  { id: "selected", label: "선택됨" },
];

export function CharacterShaperShelf(props: CharacterShaperShelfProps) {
  // A slot is a search-session boundary, even when both slots' external query is the empty string.
  // Unmounting cancels an in-flight debounce/IME edit so it cannot leak into the next slot.
  return <CharacterShaperShelfContent key={props.slot} {...props} />;
}

function CharacterShaperShelfContent({
  binding, slot, query, tag, onQueryChange, onTagChange, onHoverEntry, onCommitEntry, compact = false,
  columns = CHARACTER_SHELF_COLUMNS, phone = false,
}: CharacterShaperShelfProps) {
  const t = useT();
  const bt = useBilingual("CharacterShaperShelf");
  const clipCopy = (entry: CharacterSlotEntry) =>
    entry.apply.kind === "prop" ? studioVrmHairClipCopy(entry.apply.propId, bt) : undefined;
  const searchId = useId();
  const filtersId = useId();
  const garmentHintId = useId();
  const garmentWarningId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const filterRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const focusAfterRemoval = useRef<number | null>(null);
  const favorites = useCharacterShaperFavorites();
  const [poseGroup, setPoseGroup] = useState<CharacterPoseGroupId | null>(null);
  const [collection, setCollection] = useState<CharacterShelfCollection>("all");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [showExperimentalGarments, setShowExperimentalGarments] = useState(false);
  const [visualStyleId, setVisualStyleId] = useState<StudioGen3dVisualStyleId>("shaper-cel");
  const { setShaperMaterial } = useCharacterShaperMaterialSettings();
  const [showTripoPlan, setShowTripoPlan] = useState(false);
  const [selectedGlbId, setSelectedGlbId] = useState<StudioGen3dGeneratedGlbId | null>(null);
  const [draft, setDraft] = useState(query);
  const [syncedQuery, setSyncedQuery] = useState(query);
  const [composing, setComposing] = useState(false);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const auditionTimerRef = useRef<number | null>(null);
  const activeAuditionRef = useRef<string | null>(null);
  const queryChangeRef = useRef(onQueryChange);
  useEffect(() => { queryChangeRef.current = onQueryChange; });

  if (syncedQuery !== query) {
    setSyncedQuery(query);
    setDraft(query);
  }
  useEffect(() => {
    if (composing || draft === query) return;
    const timer = window.setTimeout(() => queryChangeRef.current(draft), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, query, composing]);

  useEffect(() => {
    if (draft.length === 0) return;
    return pushCharacterShaperKeyLayer((event) => {
      if (event.key !== "Escape" || event.target !== searchRef.current || event.isComposing || composing) return false;
      event.preventDefault();
      event.stopImmediatePropagation();
      setDraft("");
      queryChangeRef.current("");
      return true;
    }, window);
  }, [draft, composing]);

  const allSlotEntries = useMemo(() => listShelfEntries(binding.catalog.entries, slot), [binding.catalog.entries, slot]);
  const selection = characterSlotSelection(binding.recipe, slot);
  const selectedSet = new Set(selection);
  const hasExperimentalGarments = allSlotEntries.some((entry) => entry.apply.kind === "wardrobe");
  // Existing saved choices remain inspectable; unreviewed generated clothes require an opt-in.
  const slotEntries = allSlotEntries.filter((entry) => entry.apply.kind !== "wardrobe"
    || showExperimentalGarments || selectedSet.has(entry.id));
  const hiddenGarments = allSlotEntries.length - slotEntries.length;
  const meta = binding.catalog.slots.find((candidate) => candidate.id === slot);
  const slotLabel = meta?.label ?? slot;
  const tags = useMemo(() => collectShelfTags(slotEntries), [slotEntries]);
  const favoriteSet = useMemo(() => new Set(favorites.ids), [favorites.ids]);
  const availability = new Map(slotEntries.map((entry) => [entry.id, binding.evaluate(entry)]));
  const statuses = new Map([...availability].map(([id, result]) => [id, result.status]));
  const counts = countCharacterAvailability(slotEntries.map((entry) => entry.id), statuses);
  const matches = discoverCharacterEntries(slotEntries, {
    query, tag, collection, favorites: favoriteSet, selected: selectedSet, onlyAvailable,
    availability: statuses, tagLabels: CHARACTER_GENRE_TAG_LABELS,
  });
  const filtering = query.trim().length > 0 || tag !== null || collection !== "all" || onlyAvailable;
  const visible = slot === "pose" ? arrangeCharacterPoseShelf(matches, poseGroup, filtering) : matches;
  const showGarmentWarning = hasExperimentalGarments && visible.some(entry => entry.apply.kind === "wardrobe");
  const singlePose = phone && slot === "pose" && visible.length === 1;
  const roles = binding.roleLooks;
  const hasRoles = Boolean(roles) && (slot === "face-shape" || slot === "body" || slot === "hair" || hasExperimentalGarments);
  // 배역은 여러 부위를 함께 바꾼다. 한 부위의 즐겨찾기·선택 항목이나 장르 태그 결과에는 섞지 않는다.
  const roleResults = hasRoles && query.trim() && tag === null && collection === "all"
    ? searchCharacterRoles(query).filter(look => !onlyAvailable || (roles?.available && !roles.accessoryIssue(look)))
    : [];
  const foundRoles = roleResults.length > 0;
  const filterCount = Number(phone && poseGroup !== null) + Number(tag !== null) + Number(collection !== "all") + Number(onlyAvailable) + Number(showExperimentalGarments);
  const showDiscoveryTools = !compact || filtersOpen;
  const multi = isCharacterMultiSlot(slot);
  const equipped = multi ? slotEntries.filter((entry) => selectedSet.has(entry.id)) : [];
  const featured = slotEntries.filter((entry) => entry.featured && entry.apply.kind !== "wardrobe");
  const lockReason = binding.busyReason ?? (binding.compareActive ? "처음 상태 비교를 마친 뒤에 적용해 주세요." : null);
  // 손을 비교할 때는 HUD에서 상태를 안내한다. 카드마다 오류 사유를 붙이면 선반 높이가 달라진다.
  const comparingHands = slot === "hand-pose" && binding.compareActive && !binding.busyReason;
  const focusedIndex = focusedId ? visible.findIndex((entry) => entry.id === focusedId) : -1;
  const rovingIndex = focusedIndex >= 0 ? focusedIndex : Math.max(0, visible.findIndex((entry) => selectedSet.has(entry.id)));

  const focusCardAt = (index: number) => {
    gridRef.current?.querySelectorAll<HTMLElement>("[data-character-slot-card]")[index]?.focus();
  };
  const navigateFrom = (index: number, direction: CharacterGridDirection) => {
    focusCardAt(moveCharacterGridIndex(index, visible.length, direction, columns));
  };
  useEffect(() => {
    const index = focusAfterRemoval.current;
    if (index === null) return;
    focusAfterRemoval.current = null;
    const cards = gridRef.current?.querySelectorAll<HTMLElement>("[data-character-slot-card]");
    if (cards?.length) cards[Math.min(index, cards.length - 1)]?.focus();
    else searchRef.current?.focus();
  });

  const resetPhoneScroll = () => {
    if (phone && listRef.current) listRef.current.scrollTop = 0;
  };
  const clearSearch = () => { setDraft(""); onQueryChange(""); };
  const clearFilters = () => {
    clearSearch(); onTagChange(null); setCollection("all"); setOnlyAvailable(false); setPoseGroup(null);
  };
  const clearAuditionTimer = () => {
    if (auditionTimerRef.current === null) return;
    window.clearTimeout(auditionTimerRef.current);
    auditionTimerRef.current = null;
  };
  const toggleExperimentalGarments = () => {
    clearAuditionTimer();
    activeAuditionRef.current = null;
    binding.cancelPreview?.();
    setShowExperimentalGarments(value => !value);
  };
  const startAudition = (entry: CharacterSlotEntry) => {
    clearAuditionTimer();
    const status = availability.get(entry.id) ?? binding.evaluate(entry);
    if (
      lockReason
      || status.status === "unavailable"
      || isCharacterEntrySelected(binding.recipe, entry)
      || typeof binding.preview !== "function"
    ) return;
    auditionTimerRef.current = window.setTimeout(() => {
      auditionTimerRef.current = null;
      const result = binding.preview?.(entry);
      if (result?.ok && result.plan.steps.length > 0) activeAuditionRef.current = entry.id;
    }, AUDITION_DELAY_MS);
  };
  const endAudition = (entryId: string) => {
    clearAuditionTimer();
    if (activeAuditionRef.current !== entryId && binding.previewEntryId !== entryId) return;
    activeAuditionRef.current = null;
    binding.cancelPreview?.();
  };
  const cancelAuditionPreview = binding.cancelPreview;
  useEffect(() => () => {
    if (auditionTimerRef.current !== null) window.clearTimeout(auditionTimerRef.current);
    activeAuditionRef.current = null;
    cancelAuditionPreview?.();
  }, [cancelAuditionPreview, slot]);
  const commitEntry: CharacterSlotCardProps["onCommit"] = (entry, modifiers) => {
    if (lockReason || binding.evaluate(entry).status === "unavailable") return;
    clearAuditionTimer();
    activeAuditionRef.current = null;
    if (binding.previewEntryId != null && binding.previewEntryId !== entry.id) {
      binding.cancelPreview?.();
    }
    if (modifiers) onCommitEntry(entry, modifiers);
    else onCommitEntry(entry);
  };
  const presentAvailability = (entry: CharacterSlotEntry): CharacterSlotAvailability => {
    const actual = availability.get(entry.id) ?? binding.evaluate(entry);
    return lockReason && !comparingHands ? { ...actual, status: "unavailable", reason: lockReason } : actual;
  };
  const tagLabel = (genre: CharacterGenreTag): string => CHARACTER_GENRE_TAG_LABELS[genre] ?? genre;
  const posePicker = slot === "pose" ? (
    <select aria-label={bt("포즈 종류", "Pose category")} value={poseGroup ?? ""}
      onChange={(event) => {
        clearAuditionTimer(); activeAuditionRef.current = null; binding.cancelPreview?.();
        onHoverEntry(null); setFocusedId(null);
        const value = event.currentTarget.value;
        setPoseGroup(CHARACTER_POSE_GROUPS.find((group) => group.id === value)?.id ?? null);
        if (listRef.current) listRef.current.scrollTop = 0;
      }}
      className={cn("h-11 min-w-11 rounded-xl border border-line bg-card px-2 font-semibold text-fg", STUDIO_FOCUS_RING,
        phone ? "mt-2 w-full text-base" : "max-w-full text-sm")}>
      <option value="">{bt("모든 포즈", "All poses")}</option>
      {CHARACTER_POSE_GROUPS.map(({ id, label }) =>
        <option key={id} value={id}>{bt(label, POSE_GROUP_EN[id])}</option>)}
    </select>
  ) : null;
  const emptyTitle = collection === "favorites" ? t("studio.r3c04Status.shaper.shelf.emptyFavorites", "조건에 맞는 즐겨찾기가 없어요")
    : collection === "selected" ? t("studio.r3c04Status.shaper.shelf.emptySelected", "조건에 맞는 선택 항목이 없어요") : t("studio.r3c04Status.shaper.shelf.emptySearch", "검색 결과가 없어요");

  return (
    <div data-character-shaper-shelf={slot} data-character-shaper-shelf-compact={compact || undefined} className="flex h-full min-h-0 min-w-0 flex-col bg-panel">
      <div data-character-shelf-header="" className="shrink-0 border-b border-line px-3 pb-2.5 pt-3">
        <div data-character-shelf-heading="" className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className={posePicker && !phone ? "sr-only" : "truncate text-sm font-bold tracking-tight text-fg"}>{slotLabel}</h3>
            {posePicker && !phone ? posePicker : meta?.hint ? <p className="mt-0.5 line-clamp-1 text-xs leading-snug text-fg-3">{meta.hint}</p> : null}
          </div>
          <span role="status" className="shrink-0 rounded-md border border-line/70 bg-card px-1.5 py-0.5 text-xs font-semibold tabular-nums text-fg-3">
            {foundRoles ? `${bt("검색 결과", "Results")} ${roleResults.length + visible.length}`
              : filtering || poseGroup ? `${visible.length}/${slotEntries.length}` : `${slotEntries.length}개`}
          </span>
        </div>
        <div data-character-shelf-tools="" className="mt-2 flex gap-2">
        <div data-has-query={draft.length > 0 ? "true" : undefined} className="relative min-w-0 flex-1">
          <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
          <input ref={searchRef} id={searchId} type="search" value={draft} maxLength={512}
            autoComplete="off" spellCheck={false} enterKeyHint="search" placeholder={hasRoles ? bt("이름, 배역, 초성 검색", "Name or role") : "이름, 키워드, 초성 검색"}
            aria-label={`${slotLabel} 프리셋 검색`} data-character-shaper-search="true"
            onChange={(event) => { resetPhoneScroll(); setDraft(event.currentTarget.value); }}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={(event) => { setDraft(event.currentTarget.value); setComposing(false); }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || composing) return;
              if (event.key === "Escape" && draft.length > 0) {
                event.preventDefault(); event.stopPropagation(); clearSearch();
              }
            }}
            className={cn("h-11 w-full rounded-xl border border-line bg-card pl-8 pr-12 text-fg placeholder:text-fg-3", "[&::-webkit-search-cancel-button]:hidden", compact ? "text-base" : "text-[0.8rem]", STUDIO_FOCUS_RING)} />
          {draft.length > 0 ? <button type="button" aria-label="검색 지우기" onClick={clearSearch}
            className={cn("absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-fg-3 hover:bg-raised hover:text-fg", STUDIO_FOCUS_RING)}><X size={14} aria-hidden /></button> : null}
        </div>
        {phone && (
          <label htmlFor={searchId} aria-hidden="true"
            className="hidden size-11 cursor-text place-items-center self-center rounded-xl border border-accent bg-accent-soft text-accent">
            <Search size={16} aria-hidden />
          </label>
        )}
        {compact ? <button ref={filterRef} type="button" aria-expanded={filtersOpen} aria-controls={filtersId}
          onClick={() => {
            clearAuditionTimer(); activeAuditionRef.current = null; binding.cancelPreview?.();
            resetPhoneScroll();
            setFiltersOpen((open) => !open);
          }}
          className={cn("inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold", STUDIO_FOCUS_RING,
            filtersOpen || filterCount > 0 ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised")}>
          <SlidersHorizontal size={15} aria-hidden /><span>{t("studio.character.shelf.filters", "필터")}</span>{filterCount > 0 ? ` · ${filterCount}` : ""}
        </button> : null}
        </div>
      </div>
      <div ref={listRef} data-character-shelf-list="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
        {hasRoles && (!filtering || foundRoles) ? (
          <CharacterRoleLooks key={query.trim()} binding={binding} disabled={lockReason !== null}
            results={foundRoles ? roleResults : undefined} />
        ) : null}
        <div id={filtersId} hidden={!showDiscoveryTools} className="px-3 pb-2">
        {phone && posePicker}
        {hasExperimentalGarments ? (
          <div className="mt-2 rounded-xl border border-line bg-card p-2">
            <p className="text-xs leading-relaxed text-fg-3">원본 의상을 기본으로 사용해요. 실험 의상은 체형과 포즈에 따라 연결부나 관통 문제가 남아 있어요.</p>
            <button type="button" aria-pressed={showExperimentalGarments}
              onClick={toggleExperimentalGarments}
              className={cn(studioSegmentChipClass(showExperimentalGarments), "mt-1 min-h-11 w-full")}>실험 의상 표시</button>
          </div>
        ) : null}
        <div role="group" aria-label="프리셋 모아보기" className="mt-2 grid grid-cols-3 gap-1">
          {COLLECTIONS.map((item) => <button key={item.id} type="button" aria-pressed={collection === item.id}
            onClick={() => setCollection(item.id)} className={cn(studioSegmentChipClass(collection === item.id), "min-h-11 min-w-0 px-1")}>
            {item.label}
          </button>)}
        </div>
        <button type="button" aria-pressed={onlyAvailable} onClick={() => setOnlyAvailable((current) => !current)}
          className={cn(studioSegmentChipClass(onlyAvailable), "mt-1 min-h-11 w-full justify-between gap-1")}
          title="부분 적용과 적용 불가 항목을 제외해요. 모델이 바뀌면 다시 계산해요.">
          <span>완전 지원만</span><span className="text-xs tabular-nums">지원 {counts.available}개</span>
        </button>
        <p className="mt-1 text-xs leading-relaxed text-fg-3" data-character-capability-counts="true">
          완전 지원 {counts.available} · 일부 적용 {counts.partial} · 적용 불가 {counts.unavailable}
        </p>
        <CharacterShaperGenreStarters binding={binding} disabled={lockReason !== null} compact={compact} />
        <div
          data-testid="shaper-tripo-visual-studio"
          className="character-shader-options mt-2 rounded-xl border border-line bg-card p-2 text-xs"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-semibold text-fg">3D 툰 셰이더</span>
            <button
              type="button"
              data-testid="shaper-tripo-plan-toggle"
              aria-expanded={showTripoPlan}
              onClick={() => setShowTripoPlan((prev) => !prev)}
              className={cn(
                "rounded-md border border-line px-1.5 py-0.5 text-xs font-semibold text-fg-2 hover:bg-raised",
                STUDIO_FOCUS_RING,
              )}
            >
              {showTripoPlan ? "파이프라인 접기" : "셰이더 파이프라인"}
            </button>
          </div>
          <div role="group" aria-label="툰 셰이더 스타일" className="mt-1.5 grid grid-cols-2 gap-1">
            {STUDIO_GEN3D_VISUAL_PROFILES.map((profile) => (
              <button
                key={profile.id}
                type="button"
                data-testid={`shaper-tripo-style-${profile.id}`}
                aria-pressed={visualStyleId === profile.id}
                onClick={() => {
                  setVisualStyleId(profile.id);
                  setShaperMaterial((prev) => ({
                    ...prev,
                    shadeWidth: Number(Math.max(0.02, Math.min(1, (1 - profile.shadeToonyFactor) / 0.85)).toFixed(2)),
                    shadePos: Number(Math.max(0, Math.min(1, 0.5 - profile.shadeShiftFactor / 0.6)).toFixed(2)),
                    rLightWidth: Number(Math.max(0.05, Math.min(1, profile.rimLightingMix)).toFixed(2)),
                    outlinePressure: profile.outlineWidthWorld >= 0.002,
                  }));
                }}
                className={cn(
                  "rounded-lg border px-2 py-1 text-left text-xs font-semibold transition-colors",
                  STUDIO_FOCUS_RING,
                  visualStyleId === profile.id
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-2 hover:bg-raised",
                )}
              >
                <span className="block truncate">{profile.label}</span>
                <span className="block truncate text-xs font-normal text-fg-3">{profile.badge}</span>
              </button>
            ))}
          </div>
          {(() => {
            const plan = buildStudioGen3dSlotGenerationPlan({
              slot,
              prompt: draft || `${slotLabel} webtoon asset`,
              visualStyleId,
            });
            const walletReport = diagnoseGen3dCreditWalletStatus({ slot });
            const activeGlb =
              STUDIO_GEN3D_GENERATED_GLB_CATALOG.find((item) => item.id === selectedGlbId)
              ?? walletReport.fallbackAsset;
            return (
              <>
                <p
                  data-testid="shaper-tripo-visual-readout"
                  className="mt-1.5 text-xs leading-snug text-fg-3"
                >
                  Toony {(plan.visualProfile.shadeToonyFactor * 100).toFixed(0)}% · MatCap {(plan.visualProfile.matcapIntensity * 100).toFixed(0)}% · 림 {(plan.visualProfile.rimLightingMix * 100).toFixed(0)}% · 주선 {(plan.visualProfile.outlineWidthWorld * 1000).toFixed(1)}mm · Delight {plan.textureDelight ? "ON" : "OFF"}
                </p>
                <div
                  data-testid="shaper-tripo-generated-glb-list"
                  className="mt-1.5 space-y-1 rounded-lg border border-line/70 bg-panel p-1.5"
                >
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span className="font-semibold text-fg-2">
                      스튜디오 3D 제작 소재 (실제 GLB {STUDIO_GEN3D_GENERATED_GLB_CATALOG.length}종)
                    </span>
                    <span
                      data-testid="shaper-tripo-wallet-notice"
                      className="truncate rounded bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent"
                      title={walletReport.reasonKo}
                    >
                      {walletReport.badgeKo}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {STUDIO_GEN3D_GENERATED_GLB_CATALOG.map((asset) => {
                      const active = asset.id === activeGlb.id;
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          data-testid={`shaper-tripo-glb-${asset.id}`}
                          aria-pressed={active}
                          onClick={() => setSelectedGlbId(asset.id)}
                          className={cn(
                            "rounded-md border px-1.5 py-1 text-left text-xs transition-colors",
                            STUDIO_FOCUS_RING,
                            active
                              ? "border-accent bg-accent-soft font-semibold text-accent"
                              : "border-line bg-card text-fg-2 hover:bg-raised",
                          )}
                        >
                          <span className="block truncate">{asset.labelKo}</span>
                          <span className="block truncate text-xs text-fg-3">
                            {asset.triangles.toLocaleString("en-US")} tris · {asset.materials} mats
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div
                    data-testid="shaper-tripo-active-glb-summary"
                    className="flex items-center justify-between gap-1.5 text-xs text-fg-3"
                  >
                    <span className="truncate">
                      {activeGlb.labelKo} · {(activeGlb.byteLength / 1024).toFixed(1)}KB · watertight
                    </span>
                    <a
                      href={activeGlb.assetUrl}
                      download
                      data-testid="shaper-tripo-active-glb-download"
                      className={cn(
                        "inline-flex shrink-0 items-center justify-center rounded border border-line bg-card px-1.5 py-0.5 font-semibold text-fg-2 hover:bg-raised",
                        STUDIO_FOCUS_RING,
                      )}
                    >
                      GLB 받기
                    </a>
                  </div>
                </div>
                {showTripoPlan ? (
                  <div
                    data-testid="shaper-tripo-plan-preview"
                    className="mt-1.5 space-y-1 rounded-lg border border-line/70 bg-panel p-1.5 text-xs text-fg-3"
                  >
                    <p className="font-semibold text-fg-2">
                      {plan.scenario} · {plan.modelVersion} · Texture {plan.textureModelVersion}
                    </p>
                    <p>{plan.pipelineSteps.join(" → ")}</p>
                    <p data-testid="shaper-tripo-wallet-reason" className="leading-relaxed text-fg-3">
                      {walletReport.reasonKo}
                    </p>
                    <code className="block truncate rounded bg-card px-1.5 py-0.5 font-mono text-xs text-fg-2">
                      {plan.cliCommand}
                    </code>
                  </div>
                ) : null}
              </>
            );
          })()}
          <p
            data-testid="shaper-shelf-modifier-hint"
            className="mt-1.5 text-xs text-fg-3"
          >
            {bt("Ctrl+클릭: 현재 색상 유지 (Mac은 ⌘) · 헤어 스타일, 눈동자 크기, 착용 의상 교체", "Ctrl+click (⌘ on Mac) keeps the current color when changing hair style, iris size or clothing.")}
            <br />
            {bt("Alt+클릭: 포즈 좌우 반전", "Alt+click mirrors a pose.")}
          </p>
        </div>
        {tags.length > 0 ? (
          <div role="group" aria-label="장르 필터" className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button type="button" aria-pressed={tag === null} onClick={() => onTagChange(null)} className={cn(studioSegmentChipClass(tag === null), "min-h-11 min-w-11 shrink-0")}>전체</button>
            {tags.map((genre) => <button key={genre} type="button" aria-pressed={tag === genre} onClick={() => onTagChange(tag === genre ? null : genre)} className={cn(studioSegmentChipClass(tag === genre), "min-h-11 min-w-11 shrink-0")}>{tagLabel(genre)}</button>)}
          </div>
        ) : null}
        </div>
        {slot === "pose" ? (
          <CharacterPoseHandOptions binding={binding} onBeforeToggle={() => {
            clearAuditionTimer();
            activeAuditionRef.current = null;
          }} />
        ) : null}
        {slot === "hand-pose" && !phone ? (
          <div data-character-hand-options="" role="group" aria-label="적용할 손" className="mx-3 mt-2 grid grid-cols-3 gap-1 rounded-xl border border-line bg-card p-1">
            {CHARACTER_HAND_SIDE_OPTIONS.map((option) => <button key={option.value} type="button" disabled={lockReason !== null}
              aria-pressed={binding.handSide === option.value} onClick={() => { binding.cancelPreview?.(); binding.setHandSide(option.value); }}
              className={cn("min-h-11 rounded-lg text-xs font-semibold transition-colors disabled:opacity-45 motion-reduce:transition-none", STUDIO_FOCUS_RING, binding.handSide === option.value ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg")}>{option.label}</button>)}
          </div>
        ) : null}
        {lockReason && !comparingHands ? <p role="status" className="m-3 rounded-lg border border-warn/45 bg-warn/10 p-2 text-xs text-warn">{lockReason}</p> : null}
        {binding.previewEntryId && binding.catalog.entries.some(entry => entry.id === binding.previewEntryId) ? (
          <p role="status" className="mx-3 mt-2 rounded-xl border border-accent/45 bg-accent-soft px-3 py-2 text-xs font-semibold text-accent">
            실제 3D 화면에서 후보를 미리 보는 중이에요. 클릭하면 한 번만 기록되고, Esc로 원래 상태로 돌아가요.
          </p>
        ) : null}
        {favorites.notice ? (
          <div className="mx-3 mt-2 space-y-1.5">
            <p role="status" className="text-xs text-warn">{favorites.notice}</p>
            {favorites.hasPendingChanges ? (
              <button type="button" onClick={favorites.retrySave}
                aria-label={t("studio.r3c04Status.shaper.shelf.favoritesRetryAria", "즐겨찾기 저장 다시 시도")}
                className={cn("min-h-11 w-full rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING)}>
                {t("studio.r3c04Status.shaper.shelf.favoritesRetry", "저장 다시 시도")}
              </button>
            ) : null}
          </div>
        ) : null}
        {showDiscoveryTools && multi && equipped.length > 0 ? (
          <section aria-label="장착 중" className="border-b border-line/70 px-3 py-2.5">
            <p className="mb-1.5 text-xs font-semibold tracking-wide text-fg-3">장착 중 · {equipped.length}</p>
            <ul className="flex flex-wrap gap-1.5">
              {equipped.map((entry) => {
                const clip = clipCopy(entry);
                return <li key={entry.id} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-accent/45 bg-accent-soft pl-3 pr-1 text-xs font-semibold text-fg">
                  <span className={cn("max-w-[9rem]", clip ? "break-keep [overflow-wrap:anywhere]" : "truncate")}>{clip?.label ?? entry.label}</span>
                  <button type="button" disabled={lockReason !== null} aria-label={clip?.action("{clip} 해제", "Remove {clip}") ?? `${entry.label} 해제`}
                    onClick={() => { if (!lockReason) binding.remove(slot, entry.id); }}
                    className={cn("grid size-11 place-items-center rounded-full text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45", STUDIO_FOCUS_RING)}><X size={13} aria-hidden /></button>
                </li>;
              })}
            </ul>
          </section>
        ) : null}
        {showDiscoveryTools && !filtering && !poseGroup && featured.length > 0 ? (
          <section aria-label="추천" className="border-b border-line/70 px-3 py-2.5">
            <p className="mb-1.5 inline-flex items-center gap-1 text-xs font-semibold tracking-wide text-fg-3"><Bookmark size={12} aria-hidden className="text-accent" />추천</p>
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {featured.map((entry) => {
                const status = presentAvailability(entry);
                const selected = isCharacterEntrySelected(binding.recipe, entry);
                return <FeaturedCharacterSlotCard key={entry.id} handSide={binding.handSide} entry={entry} display={clipCopy(entry)} availability={status} selected={selected}
                  temporarilyLocked={comparingHands} onCommit={commitEntry} onHover={onHoverEntry} onFocus={onHoverEntry}
                  onPreviewStart={startAudition} onPreviewEnd={endAudition} />;
              })}
            </div>
          </section>
        ) : null}
        {showGarmentWarning ? (
          <p id={garmentWarningId} data-character-outfit-warning="" className="px-3 pt-1 text-xs font-semibold leading-relaxed text-warn break-keep">
            {bt("실험 의상 · 원고 적용 전 형태 확인", "Experimental outfits · Check the fit before applying")}
          </p>
        ) : null}
        {foundRoles && visible.length === 0 ? null
          : slotEntries.length === 0 ? <div className="p-3"><StudioEmptyState icon={<Layers size={18} aria-hidden />} title={t("studio.r3c04Status.shaper.shelf.slotEmpty", "이 슬롯에는 아직 프리셋이 없어요")} description="카탈로그가 준비되면 여기에 카드가 나타나요." /></div>
          : visible.length === 0 ? <div className="p-3"><StudioEmptyState icon={<Search size={18} aria-hidden />} title={emptyTitle}
            description={collection === "favorites" ? "모두에서 카드 아래 별을 눌러 추가하거나 다른 필터를 해제해 보세요." : "다른 검색어를 입력하거나 필터를 해제해 보세요."}
            action={<button type="button" onClick={clearFilters} className={cn("inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-[0.75rem] font-semibold text-fg-2 hover:bg-raised hover:text-fg", STUDIO_FOCUS_RING)}>검색·필터 지우기</button>} /></div>
          : <div ref={gridRef} role="group" aria-label={`${slotLabel} 프리셋`} aria-describedby={showGarmentWarning ? garmentWarningId : undefined} data-character-shaper-grid="true" data-character-shaper-grid-columns={columns} className={cn("grid items-start gap-2 p-3", columns === 3 ? "grid-cols-3" : "grid-cols-2")}>
            {visible.map((entry, index) => {
              const isFavorite = favoriteSet.has(entry.id);
              const clip = clipCopy(entry);
              const favoriteLabel = isFavorite
                ? clip?.action("{clip} 즐겨찾기 해제", "Remove {clip} from favorites")
                : clip?.action("{clip} 즐겨찾기 추가", "Add {clip} to favorites");
              return (
                <div key={entry.id} data-character-single-pose={singlePose || undefined} className="group/card relative min-w-0">
                  <CharacterSlotCard handSide={binding.handSide} entry={entry} display={clip} availability={presentAvailability(entry)} selected={isCharacterEntrySelected(binding.recipe, entry)}
                    temporarilyLocked={comparingHands} previewed={binding.previewEntryId === entry.id} compact={compact}
                    tabIndex={index === rovingIndex ? 0 : -1} onCommit={commitEntry} onHover={onHoverEntry}
                    onFocus={(id) => { setFocusedId(id); onHoverEntry(id); }}
                    onPreviewStart={startAudition} onPreviewEnd={endAudition}
                    onKeyNavigate={(direction) => navigateFrom(index, direction)} />
                  <button
                    type="button"
                    data-character-favorite="true"
                    tabIndex={index === rovingIndex ? 0 : -1}
                    aria-pressed={isFavorite}
                    aria-label={favoriteLabel ?? `${entry.label} 즐겨찾기 ${isFavorite ? "해제" : "추가"}`}
                    onFocus={() => setFocusedId(entry.id)}
                    onClick={() => {
                      const enabled = !isFavorite;
                      if (!enabled && collection === "favorites") { focusAfterRemoval.current = index; onHoverEntry(null); }
                      favorites.setFavorite(entry.id, enabled);
                    }}
                    className={cn(
                      "absolute right-0.5 top-0.5 z-10 grid size-11 place-items-center rounded-full border border-line/80 bg-panel/90 shadow-sm",
                      "transition-opacity duration-150 hover:bg-raised motion-reduce:transition-none",
                      STUDIO_FOCUS_RING,
                      isFavorite
                        ? "border-accent/60 text-accent opacity-100"
                        : "pointer-events-none text-fg-3 opacity-0 group-hover/card:pointer-events-auto group-hover/card:opacity-100 group-focus-within/card:pointer-events-auto group-focus-within/card:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100",
                    )}
                  >
                    <Star size={14} aria-hidden fill={isFavorite ? "currentColor" : "none"} />
                  </button>
                </div>
              );
            })}
            {hiddenGarments > 0 && !showDiscoveryTools && !filtering ? (
              <div className="col-span-2 flex min-w-0 flex-col items-start justify-center gap-1 px-1 text-xs text-fg-2 break-keep">
                <p id={garmentHintId}>{bt("체형과 포즈에 따라 옷이 몸과 겹칠 수 있어요.", "Some clothes may overlap the body in certain poses.")}</p>
                <button type="button" aria-describedby={garmentHintId}
                  className={cn(studioSegmentChipClass(false), "min-h-11 max-w-full gap-1.5 px-3", STUDIO_FOCUS_RING)}
                  onClick={() => { filterRef.current?.focus({ preventScroll: true }); toggleExperimentalGarments(); }}>
                  {bt("실험 의상 표시", "Show experimental outfits")}
                  <span className="tabular-nums" aria-hidden>{hiddenGarments}</span>
                </button>
              </div>
            ) : null}
          </div>}
        <p className={cn("px-3 pb-3 leading-relaxed text-fg-3 [word-break:keep-all]", compact ? "text-xs" : "text-xs")}>
          {t("studio.character.shelf.interactionHint", "탭하면 바로 적용돼요. 찜한 항목은 이 브라우저에 저장돼요.")}
        </p>
      </div>
    </div>
  );
}

function FeaturedCharacterSlotCard({
  entry, display, availability, selected, handSide, temporarilyLocked, onCommit, onHover, onFocus, onPreviewStart, onPreviewEnd,
}: Omit<CharacterSlotCardProps, "tabIndex" | "onKeyNavigate">) {
  const unavailable = temporarilyLocked || availability.status === "unavailable";
  const interaction = useCharacterPresetInteraction({
    entry, unavailable, onCommit, onHover, onFocus, onPreviewStart, onPreviewEnd,
  });
  return <button type="button" aria-pressed={selected} aria-disabled={unavailable || undefined}
    title={availability.reason ?? display?.hint ?? entry.hint} data-character-shaper-featured={entry.id}
    {...interaction}
    className={cn("flex min-h-11 shrink-0 items-center gap-2 rounded-xl border py-1 pl-1 pr-3 text-left text-xs font-semibold", STUDIO_FOCUS_RING, selected ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg", unavailable && "cursor-not-allowed opacity-55")}>
    <span className="grid shrink-0 place-items-center overflow-hidden rounded-lg bg-canvas/70"><CharacterPresetSample entry={display ? { ...entry, label: display.label } : entry} handSide={handSide} size={36} selected={selected} /></span>
    <span className={cn("max-w-[7.5rem]", display ? "break-keep [overflow-wrap:anywhere]" : "truncate")}>{display?.label ?? entry.label}</span>
  </button>;
}
