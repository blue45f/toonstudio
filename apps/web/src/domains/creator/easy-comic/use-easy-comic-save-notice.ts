import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { EasyComicLibrarySnapshot } from "./easy-comic-project-controller";

/** 저장 상태와 오류를 사람이 읽는 말로 바꾼다. 화면과 보관함 판이 같은 말을 쓴다. */
export function useEasyComicSaveNotice(state: EasyComicLibrarySnapshot) {
  const bt = useBilingual("EasyComicLibraryToolbar");
  const errors = {
    invalid: bt("파일 형식이나 저장 기록을 확인하지 못했어요. 현재 작품과 원본 기록은 유지했어요.", "The file or saved record could not be validated. Your current work and original record were preserved."),
    "too-large": bt("저장할 수 있는 크기를 넘었어요. JSON으로 사본을 보관해 주세요.", "The data exceeds the storage limit. Export a JSON copy to keep your work."),
    unavailable: bt("이 기기에 저장하지 못했어요. 다시 저장하거나 JSON 사본을 보관해 주세요.", "Could not save on this device. Retry or export a JSON copy."),
    "auth-changed": bt("계정이 바뀌었어요. 현재 계정에서 작품을 다시 열어 주세요.", "Your account changed. Reopen the work in your current account."),
    conflict: bt("다른 탭에서 이 작품을 수정했어요. 현재 편집은 사본으로 저장한 뒤 비교해 주세요.", "Another tab changed this work. Save your current edits as a copy before comparing them."),
    full: bt("이 계정의 기기 보관함이 100개 작품으로 가득 찼어요. 현재 작업을 JSON으로 보관해 주세요.", "This account's device library has reached 100 works. Export your current work as JSON."),
  };

  const status = state.switching ? bt("작품을 여는 중…", "Opening work…")
    : state.saving ? bt("기기에 저장 중…", "Saving on this device…")
      : state.error ? bt("저장을 확인해 주세요", "Check the save status")
        : state.dirty ? bt("저장 대기", "Waiting to save")
          : state.revision === null ? bt("첫 편집부터 자동 저장", "Autosaves from your first edit")
            : bt("이 기기에 저장됨", "Saved on this device");
  return { status, errorText: state.error ? errors[state.error] : "" };
}
