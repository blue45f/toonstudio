import { useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { PersonalCloudProviderId } from "../save-first/personal-cloud-client";
import { inspectComicCloud, loadComicCloud, storeComicCloud, type ComicCloudAccount } from "./comic-history-cloud";
import type { ComicResult } from "./comic-image-history";

const drives: Record<PersonalCloudProviderId, string> = { "google-drive": "Google Drive", dropbox: "Dropbox", onedrive: "OneDrive" };
const button = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 font-semibold hover:bg-raised disabled:opacity-50";
const field = "mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 py-2";

interface Props {
  ownerId: string;
  history: ComicResult[];
  disabled: boolean;
  current: () => boolean;
  execute: (work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  merge: (images: ComicResult[], signal: AbortSignal) => Promise<void>;
}

export default function ComicHistoryCloud({ ownerId, history, disabled, current, execute, merge }: Props) {
  const bt = useBilingual("ComicHistoryCloud");
  const [provider, setProvider] = useState<PersonalCloudProviderId>("google-drive");
  const [account, setAccount] = useState<ComicCloudAccount>();
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  function reset() {
    setAccount(undefined);
    setCode("");
    setMessage("");
    setError("");
  }
  const transfer = (action: "inspect" | "save" | "load") => {
    if (disabled || running || !current()) return;
    void execute(async signal => {
      const active = () => !signal.aborted && current();
      setMessage("");
      setError("");
      if (action === "inspect") reset();
      setRunning(true);
      try {
        if (action === "inspect") {
          const target = await inspectComicCloud(provider, signal, active);
          if (active()) setAccount(target);
          return;
        }
        if (!account || account.provider !== provider || !active()) return;
        if (action === "save") {
          const label = drives[provider] + " · " + account.accountLabel;
          if (!history.length || !window.confirm(bt(
            `${label}에 그림 ${history.length}개와 제작 출처를 백업할까요? 드라이브의 공유 권한이 적용되며 별도로 암호화하지 않습니다.`,
            `Back up ${history.length} images and credits to ${label}? Drive permissions apply. No additional encryption is used.`,
          )) || !active()) return;
          const key = await storeComicCloud(account, ownerId, history, signal, active);
          if (active()) {
            setCode(key);
            setMessage(bt("백업을 확인했어요. 다른 기기에서 쓸 복원 코드를 따로 보관하세요.",
              "Backup verified. Save the recovery code for the other device."));
          }
          return;
        }
        if (!/^[a-f0-9]{64}$/u.test(code)) return;
        const images = await loadComicCloud(account, ownerId, code, signal, active);
        if (active()) await merge(images, signal);
      } catch {
        if (active()) setError(action === "inspect"
          ? bt("계정을 확인하지 못했어요. 개인 저장소에서 연결한 뒤 다시 시도하세요.", "Check your connection in storage and retry.")
          : action === "save"
            ? bt("백업을 확인하지 못했어요. 같은 계정에서 다시 시도하세요.", "Could not verify the backup. Retry with the same account.")
            : bt("계정, 코드, 백업 파일과 기록의 빈칸을 확인하세요. 다른 창에서 수정했다면 기록을 새로고침하세요.",
              "Check accounts, code, backup file and free slots. Refresh history after edits in another tab."));
      } finally { setRunning(false); }
    });
  };

  const locked = disabled || running;
  return <section className="grid min-w-0 gap-2 border-t border-line py-3 [overflow-wrap:anywhere]" aria-label={bt("개인 드라이브 백업", "Personal drive backup")}>
    <label>{bt("개인 드라이브", "Personal drive")}
      <select className={field} disabled={locked} value={provider} onChange={e => {
        const next = Object.keys(drives).find((id): id is PersonalCloudProviderId => id === e.target.value);
        if (next) { reset(); setProvider(next); }
      }}>
        {Object.entries(drives).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    <div className="flex flex-wrap gap-2">
      <button className={button} type="button" disabled={locked} onClick={() => transfer("inspect")}>{bt("연결 계정 확인", "Check account")}</button>
      <a className="inline-flex min-h-11 items-center px-2 underline" href="/studio?view=storage" target="_blank" rel="noopener noreferrer">
        {bt("연결 관리 ↗", "Manage connections ↗")}
      </a>
    </div>
    {account && <>
      <strong>{drives[provider]} · {account.accountLabel}</strong>
      <button type="button" disabled={locked || !history.length} className={button} onClick={() => transfer("save")}>
        {bt("그림 기록 백업", "Back up image history")} · {history.length}
      </button>
      <p className="text-fg-2">{bt("다른 기기에서도 같은 툰스튜디오 계정과 드라이브를 사용하세요. 직접 백업한 기록만 옮길 수 있어요.",
        "Use the same ToonStudio and drive accounts on both devices. Only manual backups transfer.")}</p>
      <label>{bt("복원 코드", "Recovery code")}
        <input type="text" className={field + " font-mono"} value={code} autoComplete="off" spellCheck={false} disabled={locked}
          onFocus={e => e.currentTarget.select()} onChange={e => { setMessage(""); setCode(e.currentTarget.value.trim().toLowerCase()); }}/>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={locked || !/^[a-f0-9]{64}$/u.test(code)} className={button} onClick={() => {
          if (!current()) return;
          void Promise.resolve().then(() => navigator.clipboard.writeText(code)).then(
            () => { if (current()) setMessage(bt("복원 코드를 복사했어요.", "Recovery code copied.")); },
            () => { if (current()) setMessage(bt("코드 입력란을 눌러 직접 복사하세요.", "Select the code and copy it manually.")); });
        }}>{bt("코드 복사", "Copy code")}</button>
        <button type="button" disabled={locked || !/^[a-f0-9]{64}$/u.test(code)} className={button} onClick={() => transfer("load")}>
          {bt("백업 확인 후 합치기", "Verify and merge")}
        </button>
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
    <p role="status">{running ? bt("드라이브와 기록을 확인하고 있어요…", "Checking drive and history…") : message}</p>
  </section>;
}
