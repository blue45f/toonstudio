import { copyText } from "@/shared/lib/copy-text";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";

const bi = (ko: string, en: string): string => translateBilingualValueForActiveLocale("copyPageAddress", ko, en);

/** 더보기 메뉴는 고르는 즉시 닫힌다. 복사가 됐는지는 메뉴 글자가 아니라 알림으로 말한다. */
export async function copyPageAddress(address: string): Promise<void> {
  if (await copyText(address)) toast(bi("주소를 복사했어요", "Link copied"), { tone: "success" });
  else toast(bi("주소창에서 직접 복사해 주세요", "Copy the link from the address bar"), { tone: "error" });
}
