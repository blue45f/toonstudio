import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { MusicTrackMetadata } from "@toonstudio/contracts/studio-music";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioRoutePath } from "../workspace/route-registry";
import type { GeneratedVideoLibraryRequest, GeneratedVideoLibraryScope } from "./generated-video-audio-library";

const identitySnapshot = () => JSON.stringify([getAuthUserId() ?? "local", getAuthSessionRevision()]);
const subscribe = (callback: () => void) => { listeners.add(callback); return () => { listeners.delete(callback); }; };
const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";

export function GeneratedVideoSavedMusicPicker({ scope, startSec, disabled, onAdd }: {
  readonly scope: GeneratedVideoLibraryScope; readonly startSec: number; readonly disabled: boolean; readonly onAdd: (request: GeneratedVideoLibraryRequest) => void;
}) {
  const t = useBilingual("studio.generative.savedMusicUi"); const field = useId();
  const identity = useSyncExternalStore(subscribe, identitySnapshot, () => ""); const scopeKey = JSON.stringify([scope.ownerId, scope.projectId]);
  const [attempt, setAttempt] = useState(0); const [selectedId, setSelectedId] = useState("");
  const [state, setState] = useState<{ scopeKey: string; identity: string; loading: boolean; tracks: readonly MusicTrackMetadata[]; error: string } | null>(null);
  const latest = useRef({ scopeKey, identity, disabled }); latest.current = { scopeKey, identity, disabled };
  useEffect(() => {
    let ended = false;
    const current = () => !ended && latest.current.scopeKey === scopeKey && latest.current.identity === identity && identitySnapshot() === identity && (getAuthUserId() ?? "local") === scope.ownerId;
    if ((getAuthUserId() ?? "local") !== scope.ownerId) return;
    setState({ scopeKey, identity, loading: true, tracks: [], error: "" });
    void import("../music/studio-music-library").then((module) => {
      if (!current()) return [];
      return module.listMusicTrackMetadata(scope.ownerId);
    }).then((tracks) => { if (current()) setState({ scopeKey, identity, loading: false, tracks, error: "" }); }).catch((cause: unknown) => {
      if (current()) setState({ scopeKey, identity, loading: false, tracks: [], error: cause instanceof Error ? cause.message : t("음악 보관함을 읽지 못했어요.", "The music library could not be read.") });
    });
    return () => { ended = true; };
  }, [scope.ownerId, scopeKey, identity, attempt, t]);
  const currentState = state?.scopeKey === scopeKey && state.identity === identity && (getAuthUserId() ?? "local") === scope.ownerId ? state : null;
  const tracks = currentState?.tracks ?? []; const selected = tracks.find((track) => track.id === selectedId);
  return <section aria-label={t("저장한 음악을 영상에", "Saved music for the video")} className="grid min-w-0 gap-3 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <h4 className="text-sm font-semibold">{t("내 음악 보관함", "My music library")}</h4>
    <p className="text-sm leading-6 text-fg-2">{t("이 계정에서 저장한 생성 음악과 가져온 음원을 사용할 수 있어요. 선택한 원본 전체를 해독해 추가하며, 영상보다 길면 오디오의 끝 구간을 직접 줄여 주세요.", "Use generated music and imported tracks saved by this account. The selected original is decoded in full; adjust its source end if it exceeds the video.")}</p>
    {!currentState || currentState.loading ? <p role="status" className="text-sm text-fg-2">{t("저장한 음악 목록을 읽고 있어요…", "Reading the saved music list…")}</p> : !currentState.error && !tracks.length && <p role="status" className="text-sm text-fg-2">{t("이 계정에 저장한 음악이 없어요.", "This account has no saved music.")}</p>}
    {currentState?.error && <p role="alert" className="text-sm">{currentState.error}</p>}
    <label htmlFor={field} className="grid min-w-0 gap-1 text-sm">{t("저장한 음악 선택", "Choose saved music")}<select id={field} className={FIELD} value={selected?.id ?? ""} disabled={disabled || !tracks.length} onChange={(event) => setSelectedId(event.currentTarget.value)}><option value="">{t("음악을 선택해 주세요", "Choose music")}</option>{tracks.map((track) => <option key={track.id} value={track.id}>{track.brief.title} · {track.provider} · {track.brief.seconds}s</option>)}</select></label>
    {selected && <p className="text-sm leading-6 text-fg-2">{selected.source === "imported" ? t("가져온 원본", "Imported original") : t("AI 생성 음악", "AI-generated music")} · {selected.provider} · {selected.model} <a className="inline-flex min-h-11 items-center underline" href={selected.termsUrl} target="_blank" rel="noreferrer">{t("이 음원의 이용 조건", "Track usage terms")}</a>{selected.licenseNote && <span className="block">{selected.licenseNote}</span>}</p>}
    <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={disabled || !selected || !Number.isFinite(startSec) || startSec < 0 || startSec >= 240} onClick={() => { if (selected && latest.current.scopeKey === scopeKey && latest.current.identity === identity && !latest.current.disabled && identitySnapshot() === identity && (getAuthUserId() ?? "local") === scope.ownerId) onAdd({ kind: "saved-music", id: selected.id, startSec }); }}>{t("선택한 음악 추가", "Add selected music")}</button><button type="button" className={BUTTON} disabled={disabled || currentState?.loading} onClick={() => setAttempt((value) => value + 1)}>{t("음악 목록 다시 읽기", "Reload music list")}</button></div>
    <a className="inline-flex min-h-11 items-center text-sm underline" href={`${studioRoutePath("asset-audio")}?workId=${encodeURIComponent(scope.projectId)}`} target="_blank" rel="noreferrer">{t("음악 제작실 새 창에서 열기", "Open music studio in a new tab")}</a>
  </section>;
}
