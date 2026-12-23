import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { useReducedMotion } from "motion/react";

import { TarotMotif } from "./TarotMotif";
import { getTarotArtPath } from "./tarot-art";
import { getTarotVisual, tarotAccent, tarotFaceGradient } from "./tarot-visuals";
import { resolveAssetUrl } from "@/shared/catalog/catalog-static";

import { Card3D } from "@/shared/components/ui/card-3d";
import { cn } from "@/shared/lib/utils";

interface TarotCardFaceProps {
  card: {
    id: number;
    name: string;
    nameEn: string;
    type: "upright" | "reversed";
    keywords: string[];
  };
  className?: string;
}

/**
 * 타로 카드 한 장. 그림이 카드를 채우고, 아래 이름표에 번호·이름과 열쇠말 한 줄만 둔다.
 * 역방향이면 그림을 뒤집고 이름표에 되돌림 표시를 붙인다. 그림을 못 받으면 문양으로 대신한다.
 * 세 장을 나란히 놓는 휴대폰처럼 카드가 좁으면 그림이 가려지지 않게 이름만 남긴다.
 */
export function TarotCardFace({ card, className }: TarotCardFaceProps) {
  const reducedMotion = useReducedMotion();
  const visual = getTarotVisual(card.id);
  const reversed = card.type === "reversed";
  // 마이너 카드는 이름에 이미 번호가 들어 있다(컵 6). 메이저만 로마 숫자를 앞에 둔다.
  const isMajor = card.id < 22;
  const artPath = getTarotArtPath(card.id);
  const [artFailed, setArtFailed] = useState(false);
  const showArt = artPath !== null && !artFailed;
  const turned = reversed ? { transform: "rotate(180deg)" } : undefined;

  return (
    <Card3D maxTilt={reducedMotion ? 0 : 14} scale={reducedMotion ? 1 : 1.04} className={cn("rounded-2xl", className)}>
      <div
        className="@container relative flex aspect-[2/3] flex-col justify-end overflow-hidden rounded-2xl border-2 border-line-strong bg-scrim"
        style={showArt ? undefined : { backgroundImage: tarotFaceGradient(visual.hue) }}
      >
        {showArt ? (
          <img
            src={resolveAssetUrl(artPath)}
            alt=""
            aria-hidden
            onError={() => setArtFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
            style={turned}
          />
        ) : (
          <span aria-hidden className="grid flex-1 place-items-center" style={{ ...turned, color: tarotAccent(visual.hue) }}>
            <TarotMotif id={visual.motif} size={64} />
          </span>
        )}
        <div className="relative bg-panel px-2 py-1.5 text-center">
          <p className="flex flex-wrap items-center justify-center gap-x-1.5 text-sm font-bold text-fg @max-[9rem]:text-xs">
            {isMajor && <span aria-hidden className="text-xs font-semibold text-fg-3 @max-[9rem]:hidden">{visual.roman}</span>}{" "}
            {card.name}{" "}
            {reversed && (
              <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent @max-[9rem]:absolute @max-[9rem]:bottom-full @max-[9rem]:right-1 @max-[9rem]:mb-1 @max-[9rem]:rounded-full @max-[9rem]:bg-panel @max-[9rem]:p-1">
                <RotateCcw aria-hidden className="size-3" /><span className="@max-[9rem]:sr-only">역방향</span>
              </span>
            )}
          </p>
          <p className="truncate text-xs text-fg-3 @max-[9rem]:hidden">{card.keywords.slice(0, 2).join(" · ")}</p>
        </div>
      </div>
    </Card3D>
  );
}
