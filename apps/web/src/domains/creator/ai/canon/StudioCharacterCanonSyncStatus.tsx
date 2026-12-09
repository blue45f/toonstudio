import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { useStudioCharacterCanon } from "./useStudioCharacterCanon";

export function StudioCharacterCanonSyncStatus({ canon }: { readonly canon: ReturnType<typeof useStudioCharacterCanon> }) {
  const bt = useBilingual("canon.sync");
  const state = canon.syncState;
  const busy = state.status === "loading" || state.status === "saving";
  const messages = {
    loading: bt("캐릭터 자료실을 불러오는 중이에요.", "Loading your character library."),
    local: bt("게스트 캐논은 이 기기에 보관해요. 로그인한 뒤 기기 자료 가져오기를 선택하면 계정에 복사할 수 있어요.", "Guest canon stays on this device. After signing in, choose Import device characters to copy them to your account."),
    pending: bt("이 계정의 변경 내용을 동기화할 준비가 됐어요.", "Your account changes are waiting to sync."),
    saving: bt("계정에 저장하는 중이에요.", "Saving to your account."),
    synced: bt("계정에 동기화했어요. 다른 기기에서 같은 계정으로 불러올 수 있어요.", "Synced to your account. Sign in to the same account on another device to restore it."),
    conflict: bt("다른 화면의 저장본과 충돌했어요. 선택하기 전까지 이 기기의 초안을 유지해요.", "Another screen saved changes. Your local draft is preserved until you choose a version."),
    error: bt("아직 계정에 동기화하지 못했어요.", "Your changes have not been synced to your account."),
  };
  const issues = {
    network: bt("서버에 연결하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.", "Could not reach the server. Check your connection and retry."),
    auth: bt("로그인 계정이 변경되거나 만료됐어요. 로그인 상태를 확인해 주세요.", "Your sign-in changed or expired. Check your account."),
    invalid: bt("시트 내용이나 이미지 형식을 확인해 주세요. 현재 화면의 초안은 유지돼요.", "Check the sheet and image format. Your draft remains on this screen."),
    temporary_reference: bt("임시 이미지 주소(blob)는 다른 기기에서 열 수 없어요. 캐릭터 수정에서 이미지를 다시 업로드하거나 지운 뒤 저장해 주세요.", "Temporary blob image addresses cannot open on another device. Edit the character and upload the image again or remove it."),
    size: bt("참고 이미지를 줄여 다시 올려 주세요. 동기화 데이터는 이미지 한 장당 2 MiB, 자료실 전체 8 MiB까지 저장돼요.", "Reduce reference images and upload them again. Sync data is limited to 2 MiB per image and 8 MiB for the whole library."),
  };
  const button = "min-h-11 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-50";
  return (
    <section aria-label={bt("캐논 동기화", "Canon sync")} className="space-y-2 rounded-lg border border-line bg-panel p-3 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
      <p role="status" aria-live="polite">{messages[state.status]}</p>
      {state.issue ? <p role="alert">{issues[state.issue]}</p> : null}
      {state.localError ? <p role="alert">{state.status === "synced"
        ? bt("계정에는 저장했지만 기기 저장소에 보관하지 못했어요. 저장 공간을 확보한 뒤 다시 시도해 주세요.", "Your account copy is saved, but device storage failed. Free storage and retry.")
        : bt("기기 저장소에 보관하지 못했어요. 저장 공간을 확보하고 다시 시도해 주세요. 이 화면을 닫으면 편집 내용이 사라질 수 있어요.", "Device storage failed. Free storage and retry. Closing this screen may lose your edits.")}</p> : null}
      {state.conflict ? (
        <div className="space-y-2">
          <p className="break-words">{bt("서버에 저장된 캐릭터", "Characters on the server")}: {state.conflict.document.sheets.map((sheet) => sheet.name).slice(0, 5).join(", ") || bt("없음", "None")} ({state.conflict.document.sheets.length})</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => canon.resolveSyncConflict("server")}>
              {bt("현재 초안 대신 서버 버전 사용", "Replace this draft with the server version")}
            </button>
            <button type="button" className={button} onClick={() => canon.resolveSyncConflict("local")}>
              {bt("현재 초안으로 서버 버전 덮어쓰기", "Replace the server version with this draft")}
            </button>
          </div>
        </div>
      ) : (!canon.isGuest || state.localError) ? (
        <button type="button" disabled={busy} className={button} onClick={() => void canon.retrySync()}>
          {state.status === "error" || state.localError ? bt("동기화 다시 시도", "Retry sync") : bt("서버에서 새로고침", "Refresh from server")}
        </button>
      ) : null}
      {!canon.isGuest && !state.deviceImportCompleted && state.deviceSheets.length > 0 ? (
        <div className="space-y-2 border-t border-line pt-2">
          <p>{bt("이 기기에 남아 있는 캐릭터를 현재 계정에 복사할 수 있어요. 현재 계정의 시트는 유지돼요.", "You can copy device characters into the current account. Existing account sheets are kept.")}</p>
          <p className="break-words">{state.deviceSheets.slice(0, 5).map((sheet) => sheet.name).join(", ")}</p>
          <button type="button" className={button} disabled={!state.hydrated || busy} onClick={canon.importDeviceSheets}>
            {bt("기기 캐릭터를 현재 계정으로 가져오기", "Import device characters into this account")} ({state.deviceSheets.length})
          </button>
        </div>
      ) : null}
    </section>
  );
}
