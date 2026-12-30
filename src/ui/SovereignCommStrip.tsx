import { useEffect, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import type { HoloCharacter, SovereignMood } from '../lore/sovereignSpeech';
import { SovereignHologram } from './SovereignHologram';

export interface SovereignCommStripProps {
  kicker: string;
  message: string;
  mood?: SovereignMood;
  character?: HoloCharacter;
  audioReactive?: boolean;
  reduceMotion?: boolean;
  compact?: boolean;
  onOpenCodex?: () => void;
  testId?: string;
}

const CHARS_PER_SEC = 44;

export function SovereignCommStrip({
  kicker,
  message,
  mood = 'vigil',
  character = 'sovereign',
  audioReactive = false,
  reduceMotion = false,
  compact = false,
  onOpenCodex,
  testId,
}: SovereignCommStripProps) {
  const [shown, setShown] = useState(reduceMotion ? message.length : 0);
  const [paused, setPaused] = useState(false);
  const [replayNonce, setReplayNonce] = useState(0);

  useEffect(() => {
    if (reduceMotion) {
      setShown(message.length);
      return;
    }
    setShown(0);
    let idx = 0;
    const id = window.setInterval(() => {
      idx += 1;
      setShown(idx);
      if (idx >= message.length) window.clearInterval(id);
    }, Math.max(16, Math.round(1000 / CHARS_PER_SEC)));
    return () => window.clearInterval(id);
  }, [message, reduceMotion, replayNonce]);

  const isTyping = !reduceMotion && !paused && shown < message.length;
  const displayText = reduceMotion ? message : message.slice(0, shown);
  const effectiveMood: SovereignMood = isTyping && mood === 'vigil' ? 'speaking' : mood;

  return (
    <div
      className={`kf-comm-strip${compact ? ' kf-comm-strip--compact' : ''}`}
      data-testid={testId}
    >
      <SovereignHologram
        size={compact ? 'chip' : 'compact'}
        mood={effectiveMood}
        character={character}
        speaking={isTyping}
        speakingChar={message[shown - 1]}
        charIndex={shown}
        audioReactive={audioReactive}
        reduceMotion={reduceMotion}
        paused={paused}
      />

      {onOpenCodex ? (
        <button
          type="button"
          className="kf-comm-strip__body kf-comm-strip__body--btn"
          onClick={onOpenCodex}
          title="Open the Sovereign Codex"
        >
          <span className="kf-comm-strip__kicker">{kicker}</span>
          <span className="kf-comm-strip__text">{displayText || '\u00a0'}</span>
        </button>
      ) : (
        <div className="kf-comm-strip__body">
          <span className="kf-comm-strip__kicker">{kicker}</span>
          <span className="kf-comm-strip__text">{displayText || '\u00a0'}</span>
        </div>
      )}

      <div className="kf-comm-strip__actions">
        <button
          type="button"
          className="kf-btn kf-btn--sm kf-btn--ghost"
          aria-label={paused ? 'Play hologram animation' : 'Pause hologram animation'}
          title={paused ? 'Play hologram animation' : 'Pause hologram animation'}
          onClick={() => setPaused((p) => !p)}
          style={{ padding: '0 6px', height: 24, minWidth: 24 }}
        >
          {paused ? <Play size={11} aria-hidden="true" /> : <Pause size={11} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="kf-btn kf-btn--sm kf-btn--ghost"
          aria-label="Replay Sovereign message"
          title="Replay message"
          onClick={() => { setPaused(false); setReplayNonce((n) => n + 1); }}
          style={{ padding: '0 6px', height: 24, minWidth: 24 }}
        >
          <RotateCcw size={11} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
