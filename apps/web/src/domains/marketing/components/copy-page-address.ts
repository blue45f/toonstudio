import { toast } from "@/shared/lib/toast-store";

/** 지금 화면의 주소(거르기 조건 포함)를 복사하고 결과를 알린다. */
export async function copyPageAddress(locale: "ko" | "en", location: { readonly pathname: string; readonly search: string }): Promise<void> {
  try {
    if (!navigator.clipboard) throw new Error("clipboard unavailable");
    await navigator.clipboard.writeText(`${window.location.origin}${location.pathname}${location.search}`);
    toast(locale === "en" ? "Link copied" : "주소를 복사했어요", { tone: "success" });
  } catch {
    toast(locale === "en" ? "Couldn't copy the link" : "주소를 복사하지 못했어요", { tone: "error" });
  }
}
