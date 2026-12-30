import type { GameMode, ModFlags } from '../types/beatmap';
import type { GradeType, ReplayData, ReplayEvent } from '../types/replay';

export class ReplayRecorder {
  private readonly events: ReplayEvent[] = [];

  record(event: ReplayEvent): void {
    this.events.push({ ...event });
  }

  clear(): void {
    this.events.length = 0;
  }

  getEvents(): ReplayEvent[] {
    return this.events.slice();
  }

  build(meta: {
    songId: string;
    difficultyId: string;
    mode: GameMode;
    mods: ModFlags;
    rate: number;
    score: number;
    accuracy: number;
    grade: GradeType;
    maxCombo: number;
  }): ReplayData {
    const sorted = this.events.slice().sort((a, b) => a.timeMs - b.timeMs);
    return {
      version: 1,
      songId: meta.songId,
      difficultyId: meta.difficultyId,
      mode: meta.mode,
      mods: { ...meta.mods },
      rate: meta.rate,
      createdAt: Date.now(),
      score: meta.score,
      accuracy: meta.accuracy,
      grade: meta.grade,
      maxCombo: meta.maxCombo,
      events: sorted,
    };
  }
}

export class ReplayPlayer {
  private readonly events: ReplayEvent[];
  private cursor = 0;

  constructor(replay: ReplayData) {
    this.events = replay.events.slice().sort((a, b) => a.timeMs - b.timeMs);
  }

  reset(): void {
    this.cursor = 0;
  }

  drainUntil(timeMs: number): ReplayEvent[] {
    const out: ReplayEvent[] = [];
    while (this.cursor < this.events.length && this.events[this.cursor].timeMs <= timeMs) {
      out.push(this.events[this.cursor]);
      this.cursor += 1;
    }
    return out;
  }

  hasMore(): boolean {
    return this.cursor < this.events.length;
  }
}

export function exportReplayJson(replay: ReplayData): string {
  return JSON.stringify(replay, null, 2);
}

export function importReplayJson(json: string): ReplayData {
  const parsed = JSON.parse(json) as Partial<ReplayData>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.events)) {
    throw new Error('Invalid replay JSON: missing events array.');
  }
  if (parsed.mode !== 'mania' && parsed.mode !== 'std') {
    throw new Error('Invalid replay JSON: unsupported mode.');
  }
  return {
    version: Number(parsed.version) || 1,
    songId: String(parsed.songId ?? ''),
    difficultyId: String(parsed.difficultyId ?? ''),
    mode: parsed.mode,
    mods: parsed.mods as ModFlags,
    rate: Number(parsed.rate) || 1,
    createdAt: Number(parsed.createdAt) || Date.now(),
    score: Number(parsed.score) || 0,
    accuracy: Number(parsed.accuracy) || 0,
    grade: (parsed.grade ?? 'D') as GradeType,
    maxCombo: Number(parsed.maxCombo) || 0,
    events: parsed.events.filter(
      (ev): ev is ReplayEvent =>
        ev !== null &&
        typeof ev === 'object' &&
        typeof ev.timeMs === 'number' &&
        typeof ev.type === 'string'
    ),
  };
}
