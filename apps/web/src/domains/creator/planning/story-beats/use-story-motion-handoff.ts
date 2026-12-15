import { useEffect, useRef, useState } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import { handoffStoryToMotionWebtoon } from "./story-motion-and-layered-export";
import { storyDocumentContentKey } from "./story-document-validation";
import { storyHandoffOwner } from "./story-native-editor-handoff";

export function useStoryMotionHandoff(read: () => PlotrDocumentState, notice: (message: string) => void) {
  const mounted = useRef(true);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState<{ href: string; fingerprint: string; owner: string } | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function prepare(): Promise<string | null> {
    const doc = read();
    if (!doc.cuts.length || lock.current) return null;
    const fingerprint = storyDocumentContentKey(doc);
    const owner = storyHandoffOwner();
    lock.current = true; setBusy(true); setPrepared(null);
    try {
      const result = await handoffStoryToMotionWebtoon(doc);
      if (!mounted.current || storyHandoffOwner() !== owner || storyDocumentContentKey(read()) !== fingerprint) return null;
      setPrepared({ href: result.href, fingerprint, owner });
      notice(`원본을 포함한 ${result.episode.cuts.length}컷을 기기에 저장했어요. 같은 브라우저의 모션 편집기로 이동해요.`);
      return result.href;
    } catch (cause) { if (mounted.current) notice(cause instanceof Error ? cause.message : "원본을 저장하지 못해 모션 인계를 중단했어요."); return null; }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return { prepare, busy, href: prepared?.owner === storyHandoffOwner() && prepared.fingerprint === storyDocumentContentKey(read()) ? prepared.href : null };
}
