import { Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { isStudioPoseScope, STUDIO_POSE_SCOPES, studioHumanoidBonesForScope } from "../../vrm/humanoid-bones";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { StudioVrmPoseMix } from "../../vrm/StudioVrmPoseMix";
import { StudioVrmPoseSave } from "../../vrm/StudioVrmPoseSave";
import { filterStudioVrmPosesByQuery } from "../../vrm/studio-vrm-poser-ux";
import { pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";
import { InspectorToggleRow } from "./CharacterSculptInspectorParts";
import { canUseCharacterSavedPose, isCurrentSavedPose } from "./character-saved-pose";

import type { StudioPoseScope } from "../../vrm/humanoid-bones";
import type { CharacterOutputHost } from "./character-sculpt-ui-contract";
import type { CustomPose } from "../../vrm/StudioVrmPoserTypes";
import type { ApplyCharacterSavedPose, SavedPoseResult } from "./character-saved-pose";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const control = cn(
  "min-h-11 min-w-0 rounded-xl border border-line bg-card px-2.5 text-xs text-fg disabled:cursor-not-allowed disabled:opacity-50",
  STUDIO_FOCUS_RING,
);
const button = cn(control, "inline-flex items-center justify-center gap-1.5 font-semibold enabled:hover:bg-raised");
const pageSize = 4;

interface Props {
  readonly h: CharacterOutputHost;
  readonly locked: boolean;
}

function SavedPoseList({ h, locked, poses }: Props & { readonly poses: readonly CustomPose[] }) {
  const bt = useBilingual("CharacterSavedPoses");
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<StudioPoseScope>("full");
  const [limit, setLimit] = useState(pageSize);
  const [percent, setPercent] = useState(100);
  const [notice, setNotice] = useState<{ text: string; error: boolean; openLabel?: string } | null>(null);
  const labels: Record<StudioPoseScope, string> = {
    full: bt("전신", "Full body"), upper: bt("상체", "Upper body"), lower: bt("하체", "Lower body"),
    "left-hand": bt("왼손", "Left hand"), "right-hand": bt("오른손", "Right hand"), "gaze-jaw": bt("시선·턱", "Eyes & jaw"),
  };
  const ids = new Set(filterStudioVrmPosesByQuery(poses, query.normalize("NFKC")).map(item => item.id));
  const matches = poses.filter(item => ids.has(item.id)).reverse();
  const apply: ApplyCharacterSavedPose | undefined = h.applyCharacterSavedPose;
  const select: ((pose: CustomPose, scope: StudioPoseScope, percent: number) => boolean) | undefined = h.handleCustomPoseSelect;
  const disabled = locked || (!apply && !select);
  const updateQuery = (value: string) => { setNotice(null); setLimit(pageSize); setQuery(value); };
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!query) return;
    return pushCharacterShaperKeyLayer(event => {
      if (event.key !== "Escape" || event.target !== search.current) return false;
      event.stopImmediatePropagation();
      if (!event.isComposing) {
        event.preventDefault();
        setNotice(null); setLimit(pageSize); setQuery("");
      }
      return true;
    }, window);
  }, [query]);
  const choose = (pose: CustomPose) => {
    if (disabled || !percent || !canUseCharacterSavedPose(h)) return;
    const label = `${pose.label} · ${labels[scope]}` + (percent < 100 ? " " + percent + "%" : "");
    let result: SavedPoseResult;
    try {
      if (!isCurrentSavedPose(h, pose)) result = { ok: false, reason: "busy" };
      else if (apply) result = apply(pose, scope, label, percent);
      else result = select?.(pose, scope, percent) === true ? { ok: true, skipped: 0 } : { ok: false, reason: "unavailable" };
    } catch {
      result = { ok: false, reason: "constraints" };
    }
    if (!result.ok) {
      const message = {
        busy: bt("캐릭터나 목록이 바뀌었어요. 다시 선택해 주세요.", "The character or list changed. Choose the pose again."),
        unavailable: bt("이 부위에 적용할 수 있는 관절이 없어요. 관절 잠금을 확인해 주세요.", "No joints are available in this area. Check joint locks."),
        constraints: bt("포즈를 적용하지 못했어요. 관절과 고정한 접점을 확인해 주세요.", "Could not apply this pose. Check the rig and pinned contacts."),
        translations: bt("골반이나 척추를 이동한 전신 포즈는 정밀 편집에서 열어 주세요.", "Open full poses with shifted hips or spine in advanced editing."),
        expression: bt("이 캐릭터가 지원하지 않는 표정이에요. 현재 표정 유지를 켜 주세요.", "This character cannot use the saved expression. Choose Keep expression."),
      };
      setNotice({ text: message[result.reason], error: true, openLabel: result.reason === "translations" ? pose.label : undefined });
      return;
    }
    const skipped = result.skipped ? ` · ${bt("제외한 관절", "Joints skipped")} ${result.skipped}` : "";
    const outcome = result.unchanged ? bt("이미 같은 포즈예요.", "Already in this pose.") : bt("적용 완료", "Applied");
    setNotice({ text: `${label} · ${outcome}${skipped}`, error: false });
  };
  return <>
    <label className="relative block min-w-0">
      <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-2" />
      <input ref={search} type="search" value={query} placeholder={bt("이름으로 찾기", "Find by name")}
        aria-label={bt("내 포즈 검색", "Search my poses")} disabled={locked}
        className={cn(control, "w-full pl-9")} onChange={event => updateQuery(event.currentTarget.value)} />
    </label>
    <label className="flex min-w-0 items-center gap-2 font-semibold">
      <span className="shrink-0">{bt("적용 부위", "Apply to")}</span>
      <select className={cn(control, "w-full flex-1")} value={scope} disabled={locked}
        onChange={event => {
          const value = event.currentTarget.value;
          if (isStudioPoseScope(value)) { setScope(value); setNotice(null); setLimit(pageSize); }
        }}>
        {STUDIO_POSE_SCOPES.map(value => <option key={value} value={value}>{labels[value]}</option>)}
      </select>
    </label>
    <StudioVrmPoseMix source="saved" percent={percent} disabled={disabled}
      onChange={value => { setNotice(null); setPercent(value); }} />
    {scope === "full" && typeof h.setPreserveExpression === "function" &&
      <InspectorToggleRow label={bt("현재 표정 유지", "Keep expression")} checked={h.preserveExpression !== false}
        disabled={locked} onToggle={() => { setNotice(null); h.setPreserveExpression(h.preserveExpression === false); }} />}
    {matches.length === 0 ? <div className="flex flex-wrap items-center justify-between gap-1">
      <span role="status">{bt("일치하는 포즈가 없어요.", "No poses found.")}</span>
      <button type="button" className={button} onClick={() => updateQuery("")}>{bt("검색 지우기", "Clear search")}</button>
    </div> : <ul className="grid min-w-0 grid-cols-1 gap-1.5">
      {matches.slice(0, limit).map(pose => {
        const available = studioHumanoidBonesForScope(scope).some(name => Boolean(pose.bones[name]));
        return <li key={pose.id} className="min-w-0">
          <button type="button" className={cn(button, "w-full justify-between py-2 text-left")}
            disabled={disabled || !percent || !available} onClick={() => choose(pose)}>
            <span className="min-w-0 [overflow-wrap:anywhere]">{pose.label}</span>{" "}
            <span className="max-w-[48%] shrink-0 text-right text-fg-2">
              {available ? bt(`${labels[scope]} 적용`, `Apply ${labels[scope]}`) : bt(`${labels[scope]} 없음`, `No ${labels[scope]}`)}
            </span>
          </button>
        </li>;
      })}
    </ul>}
    {matches.length > limit && <button type="button" className={cn(button, "w-full")} disabled={locked}
      onClick={() => setLimit(value => value + pageSize)}>
      {bt("더 보기", "Show more")} ({limit}/{matches.length})
    </button>}
    {notice && !locked && <p role={notice.error ? "alert" : "status"} className={notice.error ? "text-bad" : "text-fg"}>
      {notice.text}
    </p>}
    {typeof h.openSavedPoseTools === "function" && <button type="button" className={cn(button, "w-full")} disabled={locked}
      onClick={() => h.openSavedPoseTools?.(notice?.openLabel ?? query)}>
      {notice?.openLabel ? bt("정밀 편집에서 이 포즈 찾기", "Find in advanced editing")
        : bt("정밀 편집에서 포즈 관리", "Manage in advanced editing")}
    </button>}
  </>;
}

/** 정밀 편집과 같은 기기 내 포즈 목록을 읽고, 검색·적용 범위만 이 패널에서 관리한다. */
export function CharacterSavedPoses({ h, locked }: Props) {
  const bt = useBilingual("CharacterSavedPoses");
  const id = useId();
  const poses: readonly CustomPose[] = Array.isArray(h.savedPoses) ? h.savedPoses : [];
  const status: string | undefined = h.vrmCreativePersistenceStatus;
  const disabled = locked || !canUseCharacterSavedPose(h);
  const saving = status === "saving";
  const unreadable = status === "hydrating" || status === "read-error";
  return <section aria-labelledby={id} className="grid min-w-0 grid-cols-1 gap-2 border-t border-line/65 pt-3 text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere] [word-break:keep-all]">
    <div className="flex flex-wrap items-center justify-between gap-1.5">
      <h4 id={id} className="font-bold text-fg">{bt("내 포즈", "My poses")}{!unreadable && ` (${poses.length})`}</h4>
      <StudioVrmPoseSave key={h.activeModelId} count={poses.length} label={bt("현재 포즈 저장", "Save current pose")}
        disabled={disabled || saving || typeof h.handleSavePose !== "function"}
        onSave={(name) => !locked && canUseCharacterSavedPose(h) && !saving && h.handleSavePose(name) === true} />
    </div>
    {status === "hydrating" ? <p role="status">{bt("내 포즈를 불러오는 중이에요.", "Loading your poses…")}</p>
      : status === "read-error" ? <p role="alert" className="text-bad">{bt("포즈를 불러오지 못했어요. 저장 공간을 확인하고 작업실을 다시 열어 주세요.", "Could not load poses. Check device storage and reopen the studio.")}</p>
      : <>
        {saving ? <p role="status">{bt("이 기기에 저장하는 중이에요.", "Saving on this device…")}</p>
          : status === "memory" && <p role="alert">{bt("일부 변경은 이 탭에만 남아 있어요. 저장 공간을 확인해 주세요.", "Some changes are only in this tab. Check device storage.")}</p>}
        {poses.length ? <SavedPoseList key={JSON.stringify([h.activeModelId, poses.at(-1)?.id])} h={h} poses={poses} locked={disabled} />
          : <p>{bt("자주 쓰는 포즈를 저장하면 여기에서 다시 쓸 수 있어요.", "Save a pose to reuse it here.")}</p>}
      </>}
  </section>;
}
