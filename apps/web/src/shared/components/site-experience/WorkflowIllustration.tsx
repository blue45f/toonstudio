import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { useI18n } from '@/shared/lib/i18n';
import { ManuscriptArt } from '@/shared/components/manuscript/art/ManuscriptArt';
import { WORKFLOW_MANUSCRIPT_ART, WORKFLOW_VISUAL_COPY } from './workflow-illustration';
import type { WorkflowArtOrientation, WorkflowVisual } from './workflow-illustration';
import './workflow-illustration.css';

type Props = {
  readonly kind: WorkflowVisual;
  readonly className?: string;
  readonly decorative?: boolean;
  readonly priority?: boolean;
  /** 예전 래스터 그림의 sizes 자리. 원고 그림은 벡터 한 장이라 쓰지 않는다(호출부 호환용). */
  readonly sizes?: string;
  /** 원고 그림의 판형. 세로로 긴 칸에서만 'tall'을 넘긴다. */
  readonly orientation?: WorkflowArtOrientation;
};

/**
 * 종류마다 직접 만든 별색 인쇄 원고 그림(SVG + 이름표 층)을 그린다.
 * 그림을 못 불러와도 작업 제목·버튼과 원고 상태는 유지하고, 같은 크기의 "이미지 없음" 자리만 남긴다.
 */
export function WorkflowIllustration({ kind, className = '', decorative = false, priority = false, orientation = 'wide' }: Props) {
  const korean = useI18n((state) => state.lang.startsWith('ko'));
  const [failed, setFailed] = useState<Partial<Record<WorkflowVisual, true>>>({});
  const unavailable = failed[kind] === true;
  const copy = WORKFLOW_VISUAL_COPY[kind];
  const description = korean ? copy.ko : copy.en;
  return <span className={`workflow-illustration ${className}`} data-visual-purpose={kind} data-artwork-concept="true"
    data-artwork-manuscript="true" data-artwork-orientation={orientation} data-artwork-unavailable={unavailable || undefined}
    aria-hidden={decorative || undefined}>
    <span className="workflow-illustration__viewport" hidden={unavailable}>
      {unavailable ? null : <ManuscriptArt art={WORKFLOW_MANUSCRIPT_ART[kind].file} orientation={orientation} decorative={decorative}
        priority={priority} onError={() => setFailed((current) => ({ ...current, [kind]: true }))} />}
    </span>
    {unavailable ? <span className="workflow-illustration__unavailable" role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : description} aria-hidden={decorative || undefined}>
      <ImageOff size={20} aria-hidden="true" />
      <span>{korean ? '이미지 없음' : 'Image unavailable'}</span>
    </span> : null}
  </span>;
}
