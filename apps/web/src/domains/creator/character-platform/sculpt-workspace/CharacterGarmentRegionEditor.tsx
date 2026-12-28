/**
 * Character Shaper — 「부위별 색 · 무늬」(G09). 입힌 옷과 모델 원본 의상의 부위를 목록이나 뷰포트 클릭으로 고르고,
 * 고른 부위의 색(HEX) · 무늬(줄무늬 · 체크 · 타탄 · 도트 · 하운드투스 · 이미지)를 바꾼다.
 */
import { MousePointerClick } from "lucide-react";
import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { GARMENT_PATTERN_LIMITS, type GarmentPattern, type GarmentPatternKind } from "../../contracts/character-document/character-garment-look";
import { applyCostumeRegionStyle } from "../../vrm/studio-vrm-costume-regions";
import { listStudioVrmCostumeRegions } from "../../vrm/studio-vrm-costume-runtime";
import { armGarmentRegionPick, getGarmentRegionPickSnapshot, subscribeGarmentRegionPick } from "../../vrm/studio-vrm-garment-region-pick";
import { applyWardrobeRegionStyle, GARMENT_REGION_LABELS } from "../../vrm/studio-vrm-wardrobe-regions";
import { mergeWardrobeCostumeVisibility, WARDROBE_SLOTS } from "../../vrm/studio-vrm-wardrobe";
import { projectCharacterGarmentLook } from "../application/character-garment-look-plan";

import { CharacterColorControl, CharacterRangeControl } from "./CharacterSculptControls";
import {
  buildGarmentRegionGroups, garmentRegionRowId, garmentSwatchRingColor, koreanObjectParticle, readGarmentPatternImageFile,
} from "./character-garment-regions";
import { InspectorNote as Note, InspectorSection as Section } from "./CharacterSculptInspectorParts";

import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import type { GarmentRegionRow } from "./character-garment-regions";
import type { CostumeSlot, CostumeState } from "../../vrm/studio-vrm-costume";
import type { StudioVrmCostumeMeshEntry } from "../../vrm/studio-vrm-costume-runtime";
import type { WardrobeSlot, WardrobeState } from "../../vrm/studio-vrm-wardrobe";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const PATTERN_LABELS: Readonly<Record<GarmentPatternKind | "none", string>> = {
  none: "무늬 없음", stripes: "줄무늬", check: "체크", tartan: "타탄", dots: "도트", houndstooth: "하운드투스", image: "이미지",
};
const TWO_COLOR_PATTERNS: ReadonlySet<GarmentPatternKind> = new Set(["check", "tartan"]);
const FIELD = "min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg disabled:opacity-45";
const EMPTY_WARDROBE_STATE: WardrobeState = {};
const EMPTY_COSTUME_STATE: CostumeState = { hidden: [], recolor: {} };

function defaultPattern(kind: GarmentPatternKind, base: string): GarmentPattern {
  return { kind, colors: kind === "image" ? [] : [garmentSwatchRingColor(base), "#b91c1c"].slice(0, TWO_COLOR_PATTERNS.has(kind) ? 2 : 1),
    scale: 1, rotation: 0, offset: [0, 0], projection: "auto", density: 0.5 };
}

export function CharacterGarmentRegionEditor({
  h, binding, wardrobeSlots, costumeSlots, locked,
}: Pick<CharacterShaperInspectorProps, "h"> & {
  readonly binding?: Pick<CharacterShaperInspectorProps["binding"], "commitGarmentLook">;
  readonly wardrobeSlots: readonly WardrobeSlot[];
  readonly costumeSlots: readonly CostumeSlot[];
  readonly locked: boolean;
}) {
  const bt = useBilingual("CharacterGarmentRegionEditor");
  const groupName = useId();
  const statusId = useId();
  const wardrobe: WardrobeState = (h.wardrobeState ?? EMPTY_WARDROBE_STATE) as WardrobeState;
  const costume: CostumeState = h.costumeState ?? EMPTY_COSTUME_STATE;
  const hostMeshes: unknown = h.costumeMeshes;
  const costumeRegions = useMemo(() => {
    const meshes: readonly StudioVrmCostumeMeshEntry[] = Array.isArray(hostMeshes) ? hostMeshes : [];
    const allowedSlots = new Set(costumeSlots);
    return listStudioVrmCostumeRegions(meshes.filter((entry) => allowedSlots.has(entry.slot)));
  }, [hostMeshes, costumeSlots]);
  const autoHideWardrobe = h.wardrobeAutoHide !== false;
  // 입힌 옷이 자동으로 가린 원본 의상은 목록에 내지 않는다(보이지 않는 부위를 고르지 않게).
  const { groups, rows } = useMemo(() => {
    const costumeHidden = mergeWardrobeCostumeVisibility(
      costume,
      wardrobe,
      costumeRegions.map((region) => ({ key: region.meshKey, slot: region.slot })),
      autoHideWardrobe,
    ).hidden;
    const builtGroups = buildGarmentRegionGroups({
      wardrobeSlots,
      wardrobe,
      costumeRegions,
      costume: { ...costume, hidden: costumeHidden },
    });
    return { groups: builtGroups, rows: builtGroups.flatMap((group) => group.rows) };
  }, [autoHideWardrobe, costume, costumeRegions, wardrobe, wardrobeSlots]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [matchSameColor, setMatchSameColor] = useState(false);
  const [status, setStatus] = useState("");
  const selected: GarmentRegionRow | undefined = rows.find((row) => row.id === selectedId) ?? rows[0];

  const pickArmed = useSyncExternalStore(subscribeGarmentRegionPick, () => getGarmentRegionPickSnapshot().armed, () => false);
  const lastPick = useSyncExternalStore(subscribeGarmentRegionPick, () => getGarmentRegionPickSnapshot().last, () => null);
  // 판정마다 한 번만 반응한다. rows 는 렌더마다 새로 만들어지므로 ref 로 최신 목록을 읽는다.
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const handledSeqRef = useRef(lastPick?.seq ?? 0);
  useEffect(() => () => armGarmentRegionPick(false), []);
  useEffect(() => {
    if (!lastPick || lastPick.seq === handledSeqRef.current || lastPick.owner !== h.vrm) return;
    handledSeqRef.current = lastPick.seq;
    if (!lastPick.pick) { setStatus("의상이 아닌 곳을 눌렀어요. 옷 위를 눌러 주세요."); return; }
    const id = garmentRegionRowId(lastPick.pick);
    const row = rowsRef.current.find((candidate) => candidate.id === id);
    if (!row) { setStatus("이 슬롯에 없는 옷을 눌렀어요. 해당 부위 카드에서 고를 수 있어요."); return; }
    setSelectedId(id);
    setStatus(`${row.label}${koreanObjectParticle(row.label)} 골랐어요.`);
  }, [lastPick, h.vrm]);

  // 문서 권한 모드(기본 셰이퍼)는 저작 문서에 한 단계로 확정하고 호스트는 문서를 재생해 따라온다 — 실행 취소 · 저장 ·
  // 프로젝트 파일이 같은 값을 본다. 바인딩이 그 경로를 주지 않으면(고급 편집 · 시험) 호스트를 바로 바꾼다.
  const commitLook = (nextWardrobe: WardrobeState, nextCostume: CostumeState, label: string) => {
    if (binding?.commitGarmentLook) {
      const result = binding.commitGarmentLook(projectCharacterGarmentLook(nextWardrobe, nextCostume, h.customColors), label);
      if (!result.ok) setStatus(result.reason ?? "부위 값을 저장하지 못했어요.");
      return result.ok;
    }
    let applied = false;
    for (const slot of WARDROBE_SLOTS) {
      const equip = nextWardrobe[slot];
      if (equip && equip !== wardrobe[slot] && h.updateWardrobeEquip) {
        h.updateWardrobeEquip(slot, { regions: equip.regions });
        applied = true;
      }
    }
    if (nextCostume !== costume && typeof h.updateCostume === "function") {
      h.updateCostume(nextCostume);
      applied = true;
    }
    if (!applied) setStatus(bt("이 부위를 변경할 수 없어요.", "This section can’t be edited."));
    return applied;
  };
  const commitWardrobe = (row: GarmentRegionRow, patch: Parameters<typeof applyWardrobeRegionStyle>[2], label: string) => {
    if (row.target.kind !== "wardrobe") return false;
    return commitLook(applyWardrobeRegionStyle(wardrobe, row.target, patch, { matchSameColor }), costume, `${label}: ${row.label}`);
  };
  const commitCostume = (row: GarmentRegionRow, patch: Parameters<typeof applyCostumeRegionStyle>[3], label: string) => {
    if (row.target.kind !== "costume") return;
    commitLook(wardrobe, applyCostumeRegionStyle(costume, costumeRegions, row.target.key, patch, { matchSameColor }), `${label}: ${row.label}`);
  };
  const commitColor = (row: GarmentRegionRow, color: string | null) => {
    if (row.target.kind === "wardrobe") commitWardrobe(row, { color }, "부위 색");
    else commitCostume(row, { color }, "부위 색");
  };
  // 파일을 고를 때는 대상만 정한다. 이미지가 준비되면 그 사이 바뀐 다른 부위의 색과 무늬를 유지한다.
  const [upload, setUpload] = useState<{
    file: File; vrm: typeof h.vrm; modelId: typeof h.activeModelId; id: string; itemId: string; prior: string;
  } | null>(null);
  const target = upload && rows.find(row => row.id === upload.id);
  const valid = Boolean(upload && target?.target.kind === "wardrobe" && !locked
    && upload.vrm === h.vrm && upload.modelId === h.activeModelId
    && wardrobe[target.target.slot]?.itemId === upload.itemId && JSON.stringify(target.pattern) === upload.prior);
  const finishUpload = useEffectEvent((dataUrl: string) => {
    if (!valid || !target) return;
    const next: GarmentPattern = {
      ...defaultPattern("image", target.color),
      image: { dataUrl, mode: target.pattern?.image?.mode ?? "tile" },
    };
    if (commitWardrobe(target, { pattern: next }, "부위 무늬")) {
      setStatus(bt("이미지 무늬를 입혔어요.", "Image pattern applied."));
    }
  });
  useLayoutEffect(() => {
    if (!upload) return;
    if (!valid) {
      setUpload(null);
      setStatus(bt("옷이나 편집 상태가 바뀌어 이미지 적용을 취소했어요.", "The outfit or editor changed. Image application cancelled."));
      return;
    }
    let cancelled = false;
    void readGarmentPatternImageFile(upload.file).then(dataUrl => {
      if (!cancelled) finishUpload(dataUrl);
    }).catch((error: unknown) => {
      if (!cancelled) setStatus(error instanceof Error ? error.message : bt("이미지를 읽지 못했어요.", "Couldn’t read the image."));
    }).finally(() => {
      if (!cancelled) setUpload(null);
    });
    return () => { cancelled = true; };
  }, [upload, valid, bt]);

  if (rows.length === 0) {
    return (
      <Section title="부위별 색 · 무늬" hint="옷의 부위를 골라 색과 무늬를 따로 정해요.">
        <Note>입힌 옷이나 이 부위로 분류된 원본 의상이 있어야 부위를 고를 수 있어요.</Note>
      </Section>
    );
  }

  const pattern = selected?.pattern ?? null;
  const setPattern = (next: GarmentPattern | null) => { if (selected) commitWardrobe(selected, { pattern: next }, "부위 무늬"); };
  const updatePattern = (patch: Partial<GarmentPattern>) => { if (pattern) setPattern({ ...pattern, ...patch }); };

  return (
    <Section title="부위별 색 · 무늬" hint="옷의 부위를 목록이나 뷰포트에서 골라 색(HEX)과 무늬를 따로 정해요.">
      <button
        type="button"
        aria-pressed={pickArmed}
        aria-describedby={statusId}
        disabled={locked}
        onClick={() => { armGarmentRegionPick(!pickArmed); setStatus(pickArmed ? "" : "뷰포트에서 옷을 눌러 부위를 고르세요."); }}
        className={cn("inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold disabled:opacity-45",
          STUDIO_FOCUS_RING, pickArmed ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:bg-raised")}
      >
        <MousePointerClick size={13} aria-hidden />
        {pickArmed ? "뷰포트에서 고르는 중 · 끄기" : "뷰포트에서 고르기"}
      </button>
      <p id={statusId} role="status" aria-live="polite" className="min-h-4 text-xs text-fg-3">{status}</p>
      {groups.map((group) => (
        <fieldset key={group.id} className="space-y-1" data-testid={`shaper-garment-region-group-${group.id}`}>
          <legend className="text-xs font-bold text-fg-3">{group.title}</legend>
          {group.rows.map((row) => {
            const active = row.id === selected?.id;
            return (
              <label key={row.id} className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-2 text-xs font-semibold",
                "focus-within:outline focus-within:outline-2 focus-within:outline-accent",
                active ? "border-accent bg-accent-soft/60 text-accent" : "border-line bg-panel text-fg-2")}>
                <input type="radio" name={groupName} className="sr-only" checked={active} disabled={locked}
                  onChange={() => setSelectedId(row.id)} data-region-row={row.id} />
                <span aria-hidden className="size-6 shrink-0 rounded-md border-2"
                  style={{ backgroundColor: row.color, borderColor: garmentSwatchRingColor(row.color) }} />
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
                <span className="font-mono text-xs text-fg-3">{row.color.toUpperCase()}</span>
                {row.pattern ? <span className="text-xs text-fg-3">{PATTERN_LABELS[row.pattern.kind]}</span> : null}
              </label>
            );
          })}
        </fieldset>
      ))}
      {selected ? (
        <div className="space-y-2 rounded-xl border border-line/70 bg-card/70 p-2.5" data-testid="shaper-garment-region-editor">
          <CharacterColorControl label={`${selected.label} 부위`} value={selected.color} disabled={locked}
            onCommit={(color) => commitColor(selected, color)} />
          <label className="flex min-h-11 items-center gap-2 text-xs text-fg-2">
            <input type="checkbox" checked={matchSameColor} disabled={locked} onChange={(event) => setMatchSameColor(event.target.checked)} />
            같은 색 영역 함께 바꾸기
          </label>
          <button type="button" disabled={locked || !selected.customized}
            onClick={() => (selected.target.kind === "wardrobe"
              ? commitWardrobe(selected, { color: null, pattern: null }, "부위 기본값")
              : commitCostume(selected, { color: null, label: null }, "부위 기본값"))}
            className={cn("min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg-2 hover:bg-raised disabled:opacity-45", STUDIO_FOCUS_RING)}>
            이 부위를 기본값으로
          </button>
          {selected.target.kind === "costume" ? (
            <label className="block space-y-1 text-xs text-fg-2">
              <span>영역 이름</span>
              <input key={selected.id} type="text" defaultValue={selected.label} disabled={locked} maxLength={GARMENT_PATTERN_LIMITS.costumeRegionLabelMaxLength}
                className={cn(FIELD, STUDIO_FOCUS_RING)}
                onBlur={(event) => { if (event.target.value.trim() !== selected.label) commitCostume(selected, { label: event.target.value }, "부위 이름"); }}
                onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} />
            </label>
          ) : (
            <>
              <label className="block space-y-1 text-xs text-fg-2">
                <span>무늬</span>
                <select value={pattern?.kind ?? "none"} disabled={locked} className={cn(FIELD, STUDIO_FOCUS_RING)}
                  onChange={(event) => {
                    const kind = event.target.value as GarmentPatternKind | "none";
                    if (kind === "none") setPattern(null);
                    else if (kind !== "image") setPattern(pattern && pattern.kind !== "image" ? { ...pattern, kind, colors: defaultPattern(kind, selected.color).colors } : defaultPattern(kind, selected.color));
                    else setStatus("아래 「이미지 고르기」로 무늬로 쓸 이미지를 골라 주세요.");
                  }}>
                  {(["none", "stripes", "check", "tartan", "dots", "houndstooth", "image"] as const).map((kind) => (
                    <option key={kind} value={kind}>{PATTERN_LABELS[kind]}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-xs text-fg-2">
                <span>이미지 고르기(PNG · JPEG · WebP, 기기 안에서만 줄여 저장해요)</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" disabled={locked} className="block w-full text-xs"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file || selected.target.kind !== "wardrobe") return;
                    const itemId = wardrobe[selected.target.slot]?.itemId;
                    if (!itemId || locked) return;
                    setStatus(bt("이미지를 준비하고 있어요.", "Preparing image…"));
                    setUpload({ file, itemId, vrm: h.vrm, modelId: h.activeModelId, id: selected.id, prior: JSON.stringify(selected.pattern) });
                  }} />
              </label>
              {pattern ? (
                <div className="space-y-2" data-testid="shaper-garment-pattern-controls">
                  {pattern.kind === "image" ? (
                    <label className="block space-y-1 text-xs text-fg-2">
                      <span>이미지 입히는 방식</span>
                      <select value={pattern.image?.mode ?? "tile"} disabled={locked} className={cn(FIELD, STUDIO_FOCUS_RING)}
                        onChange={(event) => pattern.image && updatePattern({ image: { ...pattern.image, mode: event.target.value === "decal" ? "decal" : "tile" } })}>
                        <option value="tile">타일(반복)</option>
                        <option value="decal">데칼(한 번)</option>
                      </select>
                    </label>
                  ) : (
                    [0, ...(TWO_COLOR_PATTERNS.has(pattern.kind) ? [1] : [])].map((index) => (
                      <CharacterColorControl key={index} label={`무늬 ${index + 1}`} value={pattern.colors[index] ?? null} disabled={locked}
                        onCommit={(color) => {
                          if (!color) return;
                          const colors = [...pattern.colors];
                          colors[index] = color;
                          updatePattern({ colors });
                        }} />
                    ))
                  )}
                  <CharacterRangeControl label="무늬 크기" value={pattern.scale} min={GARMENT_PATTERN_LIMITS.scale.min} max={GARMENT_PATTERN_LIMITS.scale.max}
                    step={0.05} unit="×" defaultValue={1} disabled={locked} onCommit={(scale) => updatePattern({ scale })} />
                  <CharacterRangeControl label="무늬 회전" value={pattern.rotation} min={-180} max={180} step={1} unit="°" defaultValue={0}
                    disabled={locked} onCommit={(rotation) => updatePattern({ rotation })} />
                  {pattern.kind !== "image" && pattern.kind !== "houndstooth" ? (
                    <CharacterRangeControl label="줄 · 칸 굵기" value={pattern.density} min={GARMENT_PATTERN_LIMITS.density.min} max={GARMENT_PATTERN_LIMITS.density.max}
                      step={0.05} defaultValue={0.5} disabled={locked} onCommit={(density) => updatePattern({ density })} />
                  ) : null}
                  <CharacterRangeControl label="가로 위치" value={pattern.offset[0]} min={0} max={0.99} step={0.01} defaultValue={0} disabled={locked}
                    onCommit={(x) => updatePattern({ offset: [x, pattern.offset[1]] })} />
                  <CharacterRangeControl label="세로 위치" value={pattern.offset[1]} min={0} max={0.99} step={0.01} defaultValue={0} disabled={locked}
                    onCommit={(y) => updatePattern({ offset: [pattern.offset[0], y] })} />
                  <label className="block space-y-1 text-xs text-fg-2">
                    <span>입히는 방법</span>
                    <select value={pattern.projection} disabled={locked} className={cn(FIELD, STUDIO_FOCUS_RING)}
                      onChange={(event) => updatePattern({ projection: event.target.value === "uv" || event.target.value === "triplanar" ? event.target.value : "auto" })}>
                      <option value="auto">자동(조각 모양에 맞춰 골라요)</option>
                      <option value="uv">UV 좌표</option>
                      <option value="triplanar">삼평면 투영(옷 기준 공간)</option>
                    </select>
                  </label>
                </div>
              ) : null}
            </>
          )}
          <p className="text-xs text-fg-3">
            무늬는 기본색 텍스처로만 들어가 툰 음영 · 하이라이트 경계는 그대로예요.
            {selected.target.kind === "wardrobe" ? ` 고른 부위: ${GARMENT_REGION_LABELS[selected.target.region]}.` : " 원본 의상 영역은 색과 이름만 바꿀 수 있어요."}
          </p>
        </div>
      ) : null}
    </Section>
  );
}
