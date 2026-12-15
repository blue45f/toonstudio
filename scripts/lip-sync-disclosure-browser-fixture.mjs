/** 실제 콘티 연결과 2D 편집기를 사용한다. 공급자 응답이나 음소 인식 fixture가 아니다. */
export function lipSyncDisclosureFixtureModule({ dataUrl }) {
  return `
import React from 'react';import {createRoot} from 'react-dom/client';
import {StoryLipSyncControls} from '/src/domains/creator/planning/story-beats/StoryLipSyncControls.tsx';
import {createPlotrDocumentFromTemplate} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';import '/src/app/styles/design-themes.css';import '/src/app/styles/unified-theme-contract.css';
import '/src/domains/creator/planning/story-beats/story-beat-story-atelier.css';
const initial=createPlotrDocumentFromTemplate('lip-sync-disclosure-fixture','rofan');
const original={dataUrl:${JSON.stringify(dataUrl)},width:320,height:240,model:'explicit-raster-fixture',provider:'fixture-no-paid-request',prompt:'명시적인 2D 시험 원본',inputFingerprint:'a'.repeat(64),createdAtIso:'2026-12-09T00:00:00.000Z'};
const document={...initial,cuts:[{...initial.cuts[0],generatedImage:original}]};
const fixture={document,original,useTheme,unmount:null};window.lipSyncDisclosureFixture=fixture;
const root=createRoot(window.document.getElementById('root'));fixture.unmount=()=>root.unmount();
root.render(React.createElement('main',{id:'lip-sync-disclosure-root',className:'mx-auto grid min-w-0 max-w-3xl gap-4 p-4 text-fg [word-break:keep-all]'},React.createElement('h1',{className:'text-xl font-bold'},'2D 립싱크 실제 출처 검증'),React.createElement(StoryLipSyncControls,{document})));
`;
}

export async function measureLipSyncDisclosureLayout(locator) {
  return locator.evaluate(node => {
    const visible = element => { const box = element.getBoundingClientRect(); const style = getComputedStyle(element); if (!box.width || !box.height || style.display === 'none' || style.visibility === 'hidden') return false; for (let parent = element.parentElement; parent && parent !== node; parent = parent.parentElement) if (parent.tagName === 'DETAILS' && !parent.open && element !== parent.querySelector(':scope > summary')) return false; return true; };
    const controls = [...node.querySelectorAll('button,input,select,textarea,summary,a[href]')].filter(visible);
    const touchFailures = controls.flatMap(element => { const box = element.getBoundingClientRect(); return box.width < 44 || box.height < 44 ? [{ text: element.textContent || element.getAttribute('aria-label') || element.tagName, width: box.width, height: box.height }] : []; });
    const clipped = controls.flatMap(element => { const box = element.getBoundingClientRect(); const parent = node.getBoundingClientRect(); return box.left < parent.left - 0.5 || box.right > parent.right + 0.5 || element.scrollWidth > element.clientWidth + 1 ? [element.textContent || element.tagName] : []; });
    const overlaps = [];
    for (let a = 0; a < controls.length; a++) for (let b = a + 1; b < controls.length; b++) { const first = controls[a].getBoundingClientRect(); const second = controls[b].getBoundingClientRect(); if (Math.min(first.right, second.right) - Math.max(first.left, second.left) > 1 && Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 1) overlaps.push([controls[a].tagName, controls[b].tagName]); }
    const brokenImages = [...node.querySelectorAll('img')].filter(image => visible(image) && image.naturalWidth === 0).map(image => image.src);
    const brokenVideo = [...node.querySelectorAll('video')].filter(video => visible(video) && (video.error || video.readyState < 2 || !video.videoWidth)).map(video => ({ src: video.currentSrc, readyState: video.readyState, error: video.error?.code }));
    const wordBreakFailures = [...node.querySelectorAll('p,label,h1,h3,legend,button,summary')].filter(element => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== 'keep-all').map(element => element.tagName);
    return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), controls: controls.length, touchFailures, clipped, overlaps, brokenImages, brokenVideo, wordBreakFailures };
  });
}
