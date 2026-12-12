import { useState } from "react";

import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";

function wantsLightweightPreview() {
  if (typeof navigator === "undefined" || !("connection" in navigator)) return false;
  const link = navigator.connection;
  return typeof link === "object" && link !== null && "saveData" in link && link.saveData === true;
}

/** 두 출발점은 같은 이야기를 펜화와 콘티로 보여 준다. 클릭 전에는 작업 파일을 만들지 않는다. */
export function CreateChoiceArt({ kind }: { readonly kind: "draw" | "story" }) {
  const [unavailable, setUnavailable] = useState(wantsLightweightPreview);
  const story = kind === "story";
  const image = story ? "storyboard" : "nib";
  return (
    <span className="create-start-choice-media" aria-hidden="true">
      {unavailable ? (
        <WorkflowIllustration kind={story ? "story-preview" : "comic-preview"} decorative className="create-start-choice-art" />
      ) : (
        <img
          className="create-start-choice-print"
          src={`/brand/ink-tide/${image}.jpg`}
          srcSet={`/brand/ink-tide/${image}-small.jpg 768w, /brand/ink-tide/${image}.jpg 1536w`}
          sizes="(min-width: 1320px) 630px, 46vw"
          width={1536}
          height={1024}
          alt=""
          draggable={false}
          decoding="async"
          fetchPriority={story ? "auto" : "high"}
          onError={() => setUnavailable(true)}
        />
      )}
    </span>
  );
}
