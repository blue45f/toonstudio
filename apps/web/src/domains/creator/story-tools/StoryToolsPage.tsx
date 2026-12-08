import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Container } from "@/shared/components/section";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import Link from "@/shared/navigation/router-link";

import { createStudioAiComicDirectorSession } from "../ai/studio-ai-comic-director-session";
import { writeDirectorDeviceDraft } from "../ai/studio-director-device-draft";
import { StudioStoryToolsPanel } from "./StudioStoryToolsPanel";

export function StoryToolsPage() {
  const actorId = useApp(state => state.userId);
  return <ActorStoryToolsPage key={actorId === null ? "guest" : `actor:${actorId}`} actorId={actorId} />;
}

function ActorStoryToolsPage({ actorId }: { readonly actorId: string | null }) {
  const bt = useBilingual("studio.storyTools.page");
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  async function transferResult(text: string) {
    const isCurrent = () => mounted.current && actorId === useApp.getState().userId;
    if (pending.current || !isCurrent()) return;
    if (!text.trim() || text.length > 12_000) {
      setError(bt("한 번에 12,000자까지 대본으로 옮길 수 있어요. 결과를 복사해 나누어 사용해 주세요. 원래 결과는 그대로 남아 있어요.", "Transfer up to 12,000 characters at a time. Copy the result and use it in smaller parts. Your original result is preserved."));
      return;
    }
    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      const session = createStudioAiComicDirectorSession({
        title: bt("집필 도구에서 만든 초안", "Draft from writing tools"), storyText: text,
      });
      await writeDirectorDeviceDraft(session.id, null, JSON.stringify({
        ...session, localCheckpoint: { dirty: true, remoteRevision: null },
      }), isCurrent);
      if (isCurrent()) navigate(`/studio/compose/${encodeURIComponent(session.id)}`);
    } catch {
      if (isCurrent()) setError(bt("대본을 기기에 저장하지 못했어요. 결과는 그대로 남아 있어요. ‘대본에 사용’을 다시 누르거나 결과를 복사해 주세요.", "Could not save the script on this device. Your result is preserved. Retry Use in story or copy the result."));
    } finally {
      if (isCurrent()) { pending.current = false; setSaving(false); }
    }
  }

  return (
    <Container className="py-6 sm:py-10">
      <div className="mx-auto max-w-6xl space-y-7 [word-break:keep-all]">
        <header>
          <Link href="/studio/ai-lab" className="mb-5 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            <ArrowLeft size={16} aria-hidden="true" />{bt("AI 작업실", "AI workspace")}
          </Link>
          <p className="mb-2 text-sm font-semibold text-accent">{bt("이야기의 시작부터 마지막 대사까지", "From the first idea to the final line")}</p>
          <h1 className="text-3xl font-bold tracking-tight text-fg sm:text-4xl">{bt("만화 집필 도구", "Comic writing tools")}</h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-fg-2">{bt("아이디어, 제목, 캐릭터, 장소, 컷별 대본과 대사. 만들고 싶은 것을 고르고 이야기를 이어가세요.", "Ideas, titles, characters, places, panel scripts and dialogue. Choose what you need and keep your story moving.")}</p>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fg-2">{bt("결과에서 ‘대본에 사용’을 누르면 이 기기에 새 만화 작업대를 만들고 대본을 이어서 편집해요.", "Choose Use in story to save a new comic workbench on this device and continue editing the script.")}</p>
        </header>
        {saving && <p role="status" className="rounded-xl border border-line bg-panel p-3 text-sm">{bt("새 대본을 기기에 저장하는 중…", "Saving the new script on this device…")}</p>}
        {error && <p ref={errorRef} role="alert" tabIndex={-1} className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{error}</p>}
        <StudioStoryToolsPanel onUseResult={text => void transferResult(text)} usingResult={saving} />
      </div>
    </Container>
  );
}

export default StoryToolsPage;
