import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { MusicTrackMetadata } from "@toonstudio/contracts/studio-music";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";

const sessionKey = () => JSON.stringify([getAuthUserId(), getAuthSessionRevision()]);
const subscribe = (callback: () => void) => { listeners.add(callback); return () => { listeners.delete(callback); }; };
const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

type Props = {
  readonly projectId: string;
  readonly disabled: boolean;
  readonly onUpload: (file: File) => Promise<void> | void;
};

/** 보관함은 계정 단위다. 작품·세션·제작 대상이 바뀌면 목록과 대기 중인 원본을 폐기한다. */
export function MotionSavedMusicPicker(props: Props) {
  const session = useSyncExternalStore(subscribe, sessionKey, () => "");
  const owner = getAuthUserId();
  if (!session || !owner) return null;
  return <AccountMusic key={JSON.stringify([session, props.projectId])} {...props} session={session} owner={owner} />;
}

function AccountMusic({ disabled, onUpload, owner, session }: Props & { readonly owner: string; readonly session: string }) {
  const t = useBilingual("studio.generative.motionMusic");
  const field = useId();
  const [tracks, setTracks] = useState<readonly MusicTrackMetadata[] | null>(null);
  const [selection, setSelection] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const active = useRef(false);
  const blocked = useRef(disabled);
  blocked.current = disabled;
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const current = () => active.current && sessionKey() === session && getAuthUserId() === owner;
  const selected = tracks?.find((track) => track.id === selection);

  async function load(transfer?: MusicTrackMetadata) {
    if (!current() || blocked.current || pending.current) return;
    pending.current = true;
    setBusy(true); setError("");
    try {
      const library = await import("../music/studio-music-library");
      if (!current() || blocked.current) return;
      if (!transfer) {
        setSelection(""); setTracks(null);
        const result = await library.listMusicTrackMetadata(owner);
        if (current() && !blocked.current) setTracks(result);
        return;
      }
      const saved = await library.readMusicTrack(owner, transfer.id);
      if (!current() || blocked.current) return;
      if (!saved || saved.ownerId !== owner || saved.metadata.id !== transfer.id
        || saved.metadata.createdAt !== transfer.createdAt || saved.metadata.sha256 !== transfer.sha256
        || saved.metadata.format !== transfer.format || saved.metadata.brief.title !== transfer.brief.title) {
        setSelection("");
        setError(t("선택한 음악이 바뀌었어요. 목록을 다시 읽어 주세요.", "The selected music has changed. Reload the list."));
        return;
      }
      const { audio } = saved;
      if (!audio.size || audio.size > 8 * 1024 * 1024 || !["audio/wav", "audio/mpeg"].includes(audio.type)) {
        setError(t("8MiB 이하의 MP3 또는 WAV 음원을 골라 주세요.", "Choose an MP3 or WAV file up to 8 MiB."));
        return;
      }
      if (transfer.sha256 && sha256HexPortable(new Uint8Array(await audio.arrayBuffer())) !== transfer.sha256) {
        if (current()) setError(t("저장한 음악의 원본이 달라서 전송을 중단했어요.", "The audio differs from the saved original. Upload stopped."));
        return;
      }
      if (!current() || blocked.current) return;
      // 제목·작품명·제작 지시는 공급자의 파일명에 넣지 않는다.
      await onUpload(new File([audio], audio.type === "audio/wav" ? "music.wav" : "music.mp3", { type: audio.type }));
    } catch {
      if (current()) setError(t("보관함의 음원을 읽지 못했어요. 다시 시도해 주세요.", "Could not read the saved music. Try again."));
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }

  return <div className="grid min-w-0 gap-2 text-sm">
    <button type="button" className={BUTTON} disabled={busy || disabled} onClick={() => void load()}>
      {tracks ? t("음악 목록 다시 읽기", "Reload music list") : t("내 음악 보관함 열기", "Open my music library")}
    </button>
    {tracks?.length === 0 && <p role="status">{t("이 계정에 저장한 음악이 없어요.", "This account has no saved music.")}</p>}
    {tracks && tracks.length > 0 && <>
      <label htmlFor={field}>{t("저장한 음원", "Saved audio")}</label>
      <select id={field} className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-2 text-fg" value={selection}
        disabled={busy || disabled} onChange={(event) => { setError(""); setSelection(event.currentTarget.value); }}>
        <option value="">{t("음악 선택", "Choose music")}</option>
        {tracks.map((track) => <option key={track.id} value={track.id}>{track.brief.title} · {track.brief.seconds}s</option>)}
      </select>
      {selected && <div className="grid min-w-0 gap-2 break-words text-fg-2">
        {selected.licenseNote && <p>{selected.licenseNote}</p>}
        <p>{t("업로드하면 선택한 음원 전체가 PixVerse에 전송돼요. 전송 권한을 확인해 주세요.", "Uploading sends the entire track to PixVerse. Check your right to share it.")}</p>
        <button type="button" className={BUTTON} disabled={busy || disabled} onClick={() => void load(selected)}>
          {t("선택한 음원 업로드", "Upload selected audio")}
        </button>
      </div>}
    </>}
    {busy && <p role="status">{t("음악을 준비하고 있어요…", "Preparing music…")}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
