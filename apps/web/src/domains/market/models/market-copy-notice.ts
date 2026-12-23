import { copyText } from "@/shared/lib/copy-text";
import { toast } from "@/shared/lib/toast-store";

/** 복사하고 결과를 눈에 보이는 알림으로 띄운다. 더보기 항목은 고르는 순간 닫혀 항목 글자만으로는 알 수 없다. */
export async function copyWithNotice(text: string, done: string, failed: string): Promise<boolean> {
  const copied = await copyText(text);
  toast(copied ? done : failed, { tone: copied ? "success" : "error" });
  return copied;
}
