import { Loader2, Users } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import type { StudioAsset } from "../studio-asset-library";

import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useT } from "@/shared/lib/i18n";
import "./asset-board-share-i18n";

type ShareIssue = "signIn" | "emptyName" | "longName" | "image" | "session" | "stage";
interface Props {
  readonly asset: Pick<StudioAsset, "id" | "name" | "dataUrl">;
}

function hasBytes(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  return signature.every((value, index) => bytes[offset + index] === value);
}

/** MIME만 바꾼 SVG·외부 주소가 이미지 첨부 경로로 들어오지 않게 실제 래스터 헤더도 확인한다. */
function hasRasterSignature(mimeType: string, bytes: Uint8Array): boolean {
  switch (mimeType) {
    case "image/png": return hasBytes(bytes, [137, 80, 78, 71, 13, 10, 26, 10]);
    case "image/jpeg": return hasBytes(bytes, [255, 216, 255]);
    case "image/webp": return hasBytes(bytes, [82, 73, 70, 70]) && hasBytes(bytes, [87, 69, 66, 80], 8);
    case "image/gif": return hasBytes(bytes, [71, 73, 70, 56, 55, 97]) || hasBytes(bytes, [71, 73, 70, 56, 57, 97]);
    default: return false;
  }
}

/** 소재 마켓 공개와 별개로, 이미지를 현재 계정의 로컬 보드 공유 초안에만 넘긴다. */
export function AssetBoardShareButton({ asset }: Props) {
  const t = useT();
  const navigate = useNavigate();
  const noticeId = useId();
  const active = useRef(false);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState<ShareIssue | null>(null);
  const isGif = /^data:image\/gif;/iu.test(asset.dataUrl);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function prepareShare(): Promise<void> {
    if (inFlight.current) return;
    setIssue(null);
    const ownerId = getAuthUserId();
    const revision = getAuthSessionRevision();
    if (!ownerId) { setIssue("signIn"); return; }
    if (!asset.name.trim()) { setIssue("emptyName"); return; }
    if (asset.name.length > 100) { setIssue("longName"); return; }
    if (!/^data:image\/(?:png|jpeg|webp|gif);base64,/iu.test(asset.dataUrl)) {
      setIssue("image");
      return;
    }
    const canAccess = () => active.current && getAuthUserId() === ownerId && getAuthSessionRevision() === revision;
    const requireAccess = () => {
      if (!canAccess()) throw new Error("공유 준비 중 계정이나 화면이 바뀌었어요.");
    };
    let failure: ShareIssue = "image";
    inFlight.current = true;
    setPending(true);
    try {
      // 기존 소재 디코더의 바이트 제한을 재사용한다. URL을 fetch하지 않는다.
      const { decodeStudioAssetDataUrl } = await import("../studio-asset-library");
      requireAccess();
      const { bytes, mimeType } = decodeStudioAssetDataUrl(asset.dataUrl);
      if (!hasRasterSignature(mimeType, bytes)) throw new Error("래스터 이미지 헤더가 올바르지 않아요.");
      const file = new File([bytes], "board-image." + mimeType.slice("image/".length), { type: mimeType });
      const { fileToAttachmentDataUrl } = await import("@/shared/lib/image-attach");
      requireAccess();
      const attachment = await fileToAttachmentDataUrl(file);
      requireAccess();
      failure = "stage";
      const { stageCreationShareDraft } = await import("@/domains/community/public/creation-share");
      requireAccess();
      const staged = stageCreationShareDraft({
        source: "image", title: asset.name, text: asset.name, images: [attachment],
      }, ownerId, canAccess);
      requireAccess();
      void navigate(staged.url);
    } catch {
      if (active.current) setIssue(canAccess() ? failure : "session");
    } finally {
      inFlight.current = false;
      if (active.current) setPending(false);
    }
  }

  const describedBy = [issue ? noticeId + "-error" : "", isGif ? noticeId + "-gif" : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="w-full">
      <button
        type="button"
        onClick={() => { void prepareShare(); }}
        disabled={pending}
        aria-busy={pending || undefined}
        aria-describedby={describedBy}
        aria-label={t("studio.assetBoardShare.aria", { name: asset.name })}
        className="flex min-h-11 min-w-11 w-full items-center justify-center gap-1 rounded-md bg-panel px-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-panel disabled:cursor-wait disabled:opacity-55"
      >
        {pending ? <Loader2 size={13} className="shrink-0 motion-safe:animate-spin" aria-hidden /> : <Users size={13} className="shrink-0" aria-hidden />}
        <span aria-live="polite">{t(pending ? "studio.assetBoardShare.pending" : "studio.assetBoardShare.label")}</span>
      </button>
      {isGif && <p id={noticeId + "-gif"} className="mt-1 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">{t("studio.assetBoardShare.gif")}</p>}
      {issue && <p id={noticeId + "-error"} role="alert" className="mt-1 break-words text-xs leading-relaxed text-bad [word-break:keep-all]">{t("studio.assetBoardShare." + issue)}</p>}
    </div>
  );
}
