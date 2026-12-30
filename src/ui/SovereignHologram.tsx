import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { audioEngine } from '../audio/audioEngine';
import {
  SOVEREIGN_ASSETS,
  audioEnergyToViseme,
  charToViseme,
  type HoloCharacter,
  type SovereignMood,
  type VisemeFrame,
} from '../lore/sovereignSpeech';

export interface SovereignHologramProps {
  size?: 'chip' | 'compact' | 'stage' | 'hero';
  mood?: SovereignMood;
  character?: HoloCharacter;
  speaking?: boolean;
  speakingChar?: string;
  charIndex?: number;
  audioReactive?: boolean;
  showPedestal?: boolean;
  reduceMotion?: boolean;
  paused?: boolean;
  className?: string;
}

const BAR_WEIGHTS = [0.42, 0.72, 0.96, 1.0, 0.88, 0.65, 0.38] as const;

export function SovereignHologram({
  size = 'stage',
  mood = 'vigil',
  character = 'sovereign',
  speaking = false,
  speakingChar,
  charIndex = 0,
  audioReactive = false,
  showPedestal = false,
  reduceMotion = false,
  paused = false,
  className,
}: SovereignHologramProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(true);
  const [audioViseme, setAudioViseme] = useState<VisemeFrame>(0);
  const [audioLevel, setAudioLevel] = useState(0);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof window === 'undefined') return;
    let onVisChange: (() => void) | null = null;
    const onCv = (ev: Event) => {
      const skipped = (ev as Event & { skipped?: boolean }).skipped;
      setVisible(!skipped);
    };
    const supported = 'contentVisibility' in document.documentElement.style;
    let io: IntersectionObserver | null = null;
    if (supported) {
      el.addEventListener('contentvisibilityautostatechange', onCv);
    } else if ('IntersectionObserver' in window) {
      io = new IntersectionObserver((entries) => {
        for (const entry of entries) setVisible(entry.isIntersecting);
      }, { rootMargin: '120px' });
      io.observe(el);
    }
    onVisChange = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      if (supported) el.removeEventListener('contentvisibilityautostatechange', onCv);
      if (io) io.disconnect();
      if (onVisChange) document.removeEventListener('visibilitychange', onVisChange);
    };
  }, []);

  useEffect(() => {
    if (!audioReactive || speaking || !visible || paused || reduceMotion) {
      setAudioViseme(0);
      setAudioLevel(0);
      return;
    }
    const id = window.setInterval(() => {
      const spec = audioEngine.getAudioSpectrum();
      if (!spec.playing) {
        setAudioViseme(0);
        setAudioLevel(0);
        return;
      }
      const next = audioEnergyToViseme(spec.mid, spec.bass, spec.timeSec);
      const lvl = Math.min(1, Math.max(0, spec.mid * 1.15 + spec.bass * 0.45));
      setAudioViseme(next);
      setAudioLevel(lvl);
    }, 42);
    return () => window.clearInterval(id);
  }, [audioReactive, speaking, visible, paused, reduceMotion]);

  const activeViseme: VisemeFrame = speaking
    ? charToViseme(speakingChar, charIndex)
    : audioReactive && !paused && !reduceMotion
    ? audioViseme
    : 0;

  const isSpeakingNow = speaking || activeViseme > 0;
  const level = speaking
    ? activeViseme === 3 ? 0.92 : activeViseme === 2 ? 0.62 : activeViseme === 1 ? 0.34 : 0.08
    : audioLevel;
  const echoShift = activeViseme >= 2 ? 2.6 : 1.4;
  const useVisemeStack = character === 'sovereign' && (speaking || audioReactive);
  const effectiveMood: SovereignMood = mood === 'speaking' && !isSpeakingNow ? 'vigil' : mood;
  const staticSrc =
    character !== 'sovereign'
      ? SOVEREIGN_ASSETS.wardens[character]
      : effectiveMood === 'weaving'
      ? SOVEREIGN_ASSETS.moods.weaving
      : effectiveMood === 'triumph'
      ? SOVEREIGN_ASSETS.moods.triumph
      : effectiveMood === 'static'
      ? SOVEREIGN_ASSETS.moods.static
      : SOVEREIGN_ASSETS.moods.vigil;

  const showMoodOverlay =
    useVisemeStack && (effectiveMood === 'weaving' || effectiveMood === 'triumph' || effectiveMood === 'static');

  const vars = {
    '--holo-level': level.toFixed(3),
    '--holo-shift': `${echoShift}px`,
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      className={`kf-holo kf-holo--${size}${className ? ` ${className}` : ''}`}
      data-testid="sovereign-hologram"
      data-character={character}
      data-mood={effectiveMood}
      data-viseme={activeViseme}
      data-speaking={isSpeakingNow ? 'true' : 'false'}
      data-paused={paused ? 'true' : 'false'}
      data-reduce-motion={reduceMotion ? 'true' : 'false'}
      style={vars}
      aria-hidden="true"
    >
      <div className={`kf-holo__frame${showPedestal ? ' kf-holo__frame--float' : ''}`}>
        <div className="kf-holo__aura" />
        <div className="kf-holo__stage">
          <img
            className="kf-holo__echo"
            src={useVisemeStack ? SOVEREIGN_ASSETS.visemes[activeViseme] : staticSrc}
            alt=""
            decoding="async"
          />
          {useVisemeStack ? (
            <>
              {SOVEREIGN_ASSETS.visemes.map((src, idx) => (
                <img
                  key={src}
                  className="kf-holo__layer kf-holo__layer--viseme"
                  src={src}
                  alt=""
                  data-active={!showMoodOverlay && activeViseme === idx ? 'true' : showMoodOverlay && !speaking && idx === 0 ? 'false' : activeViseme === idx ? 'true' : 'false'}
                  style={showMoodOverlay ? { opacity: activeViseme === idx ? (speaking ? 0.88 : 0.2) : 0 } : undefined}
                  decoding="async"
                />
              ))}
              {showMoodOverlay && (
                <img
                  className="kf-holo__layer"
                  src={staticSrc}
                  alt=""
                  data-active="true"
                  style={{ opacity: speaking ? 0.42 : 0.96 }}
                  decoding="async"
                />
              )}
            </>
          ) : (
            <img className="kf-holo__layer" src={staticSrc} alt="" data-active="true" decoding="async" />
          )}
          <div className="kf-holo__scanlines" />
        </div>
      </div>

      {showPedestal && (
        <>
          <div className="kf-holo__beam" />
          <img className="kf-holo__pedestal" src={SOVEREIGN_ASSETS.pedestal} alt="" decoding="async" />
        </>
      )}

      {(size === 'stage' || size === 'hero') && (
        <div className="kf-holo__bars">
          {BAR_WEIGHTS.map((w, i) => {
            const wave = isSpeakingNow ? 0.25 + Math.abs(Math.sin((charIndex + 1) * 0.9 + i * 1.1)) * 0.75 : 0.14;
            const sy = Math.max(0.14, Math.min(1, wave * w * (0.35 + level * 0.9)));
            return <span key={i} style={{ transform: `scaleY(${sy.toFixed(3)})` }} />;
          })}
        </div>
      )}
    </div>
  );
}
