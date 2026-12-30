import { useEffect, useRef } from 'react';
import type { EditChapter, EditCrescendo, EditSubtitle } from '../types/beatmap';
import type { TimingClock } from '../core/timingClock';

interface EditCinemaOverlayProps {
  active: boolean;
  chapters?: readonly EditChapter[];
  subtitles?: readonly EditSubtitle[];
  crescendos?: readonly EditCrescendo[];
  clockRef: React.RefObject<TimingClock | null>;
  reduceMotion?: boolean;
}

const CHAPTER_DISPLAY_MS = 3400;

export function EditCinemaOverlay({
  active,
  chapters,
  subtitles,
  crescendos,
  clockRef,
  reduceMotion = false,
}: EditCinemaOverlayProps) {
  const bloomRef = useRef<HTMLDivElement | null>(null);
  const chapterRef = useRef<HTMLDivElement | null>(null);
  const chapterIdxRef = useRef<HTMLSpanElement | null>(null);
  const chapterCreatorRef = useRef<HTMLSpanElement | null>(null);
  const chapterQuoteRef = useRef<HTMLSpanElement | null>(null);
  const subtitleRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    if (!active) return;

    const chList = chapters ?? [];
    const subList = subtitles ?? [];
    const crList = crescendos ?? [];
    const totalCh = chList.length;

    let lastChapterIdx = -1;
    let lastChapterVisible = false;
    let lastSubIdx = -1;
    let lastSubVisible = false;
    let lastBloomOpacity = -1;

    const sync = () => {
      const clock = clockRef.current;
      const nowMs = clock ? clock.nowMs() : -1;

      // 1) Crescendo edge bloom
      let targetBloom = 0;
      if (nowMs >= 0 && crList.length > 0) {
        for (let i = 0; i < crList.length; i++) {
          const cr = crList[i];
          if (nowMs >= cr.startMs && nowMs <= cr.endMs) {
            let env = 0;
            if (nowMs <= cr.peakMs) {
              const span = Math.max(1, cr.peakMs - cr.startMs);
              env = (nowMs - cr.startMs) / span;
            } else {
              const span = Math.max(1, cr.endMs - cr.peakMs);
              env = 1 - (nowMs - cr.peakMs) / span;
            }
            const energy = Math.max(0, Math.min(1, cr.energy || 0.75));
            const val = env * env * energy * (reduceMotion ? 0.35 : 0.92);
            if (val > targetBloom) targetBloom = val;
          }
        }
      }
      const roundedBloom = Math.round(targetBloom * 100) / 100;
      if (bloomRef.current && roundedBloom !== lastBloomOpacity) {
        lastBloomOpacity = roundedBloom;
        bloomRef.current.style.opacity = String(roundedBloom);
      }

      // 2) Chapter whisper banner (first 3.4s of each chapter)
      let activeChIdx = -1;
      let chVisible = false;
      if (nowMs >= 0 && totalCh > 0) {
        for (let i = 0; i < totalCh; i++) {
          const ch = chList[i];
          if (nowMs >= ch.startMs && nowMs < ch.endMs) {
            activeChIdx = i;
            chVisible = nowMs - ch.startMs <= CHAPTER_DISPLAY_MS;
            break;
          }
        }
      }
      if (chapterRef.current) {
        if (activeChIdx !== lastChapterIdx && activeChIdx >= 0) {
          lastChapterIdx = activeChIdx;
          const ch = chList[activeChIdx];
          const num = String(activeChIdx + 1).padStart(2, '0');
          const tot = String(totalCh).padStart(2, '0');
          if (chapterIdxRef.current) chapterIdxRef.current.textContent = `${num} / ${tot}`;
          if (chapterCreatorRef.current) {
            chapterCreatorRef.current.textContent = ch.creator ? `@${ch.creator.replace(/^@/, '')}` : ch.title;
          }
          if (chapterQuoteRef.current) {
            const q = (ch.quote ?? ch.title ?? '').trim();
            chapterQuoteRef.current.textContent = q ? `— "${q}"` : '';
          }
        }
        if (chVisible !== lastChapterVisible) {
          lastChapterVisible = chVisible;
          chapterRef.current.dataset.visible = chVisible ? 'true' : 'false';
        }
      }

      // 3) Live timed speech subtitle
      let activeSubIdx = -1;
      if (nowMs >= 0 && subList.length > 0) {
        for (let i = 0; i < subList.length; i++) {
          const sub = subList[i];
          if (nowMs >= sub.startMs && nowMs <= sub.endMs) {
            activeSubIdx = i;
            break;
          }
        }
      }
      if (subtitleRef.current) {
        if (activeSubIdx !== lastSubIdx && activeSubIdx >= 0) {
          lastSubIdx = activeSubIdx;
          const sub = subList[activeSubIdx];
          subtitleRef.current.textContent = sub.text;
          subtitleRef.current.dataset.intensity = sub.intensity;
        }
        const subVisible = activeSubIdx >= 0;
        if (subVisible !== lastSubVisible) {
          lastSubVisible = subVisible;
          subtitleRef.current.dataset.visible = subVisible ? 'true' : 'false';
        }
      }
    };

    sync();
    const timer = window.setInterval(sync, 40);
    return () => window.clearInterval(timer);
  }, [active, chapters, subtitles, crescendos, clockRef, reduceMotion]);

  if (!active) return null;

  return (
    <div
      className="kf-cinema-overlay"
      data-testid="edit-cinema-overlay"
      data-reduce-motion={reduceMotion ? 'true' : 'false'}
      aria-hidden="true"
    >
      <div className="kf-cinema-bar kf-cinema-bar--top" />
      <div ref={bloomRef} className="kf-cinema-bloom" />

      <div
        ref={chapterRef}
        className="kf-cinema-chapter"
        data-testid="cinema-chapter"
        data-visible="false"
      >
        <span ref={chapterIdxRef} className="kf-cinema-chapter-idx tabular" />
        <span ref={chapterCreatorRef} className="kf-cinema-chapter-creator" />
        <span ref={chapterQuoteRef} className="kf-cinema-chapter-quote" />
      </div>

      <div className="kf-cinema-subtitle-wrap">
        <p
          ref={subtitleRef}
          className="kf-cinema-subtitle"
          data-testid="cinema-subtitle"
          data-intensity="speech"
          data-visible="false"
        />
      </div>

      <div className="kf-cinema-bar kf-cinema-bar--bottom" />
    </div>
  );
}
