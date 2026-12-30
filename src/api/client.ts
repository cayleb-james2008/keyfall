import type { GameMode, MapSkinSpec, SongSummary, SongVisualSpec } from '../types/beatmap';
import type { SkinConfig } from '../types/skin';

export interface BackendHealth {
  online: boolean; aiEngine?: string; device?: string; neuralAvailable?: boolean; version?: string;
}
export interface JobEvent {
  stage: string; progress: number; message: string; songId?: string; error?: string; done?: boolean;
}
export interface GenerateMapRequest {
  url?: string; videoUrl?: string; targetModes: GameMode[]; difficulties: string[]; stylePreset: string; engine: 'stems' | 'neural' | 'dsp';
}
export interface ChartRatingReport {
  valid: boolean; mode: string; stars: number; effectiveStars: number; objectCount: number; lnCount: number;
  durationMs: number; laneEntropy: number; intervalDiversity: number; chordBalance: number;
  coverageRatio: number; jackSpamRatio: number; integrityScore: number; baseYieldPerMin: number;
  flags: string[]; issues: string[];
}
export interface SaveCustomChartResponse {
  songId: string; diffId: string; difficulty: Record<string, unknown>;
  rating: ChartRatingReport; meta: Record<string, unknown>;
}

const API_BASE = '/api';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string; error?: string; message?: string };
      detail = body.detail || body.error || body.message || detail;
    } catch {
      const text = await res.text().catch(() => '');
      if (text) detail = text.slice(0, 240);
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export async function checkHealth(): Promise<BackendHealth> {
  try {
    const data = await fetchJson<Record<string, unknown>>(`${API_BASE}/health`, {
      signal: AbortSignal.timeout(2500),
    });
    return {
      online: true,
      aiEngine: String(data.engine ?? data.aiEngine ?? 'ready'),
      device: data.device ? String(data.device) : undefined,
      neuralAvailable: Boolean(data.neuralAvailable ?? data.neural_available ?? true),
      version: data.version ? String(data.version) : undefined,
    };
  } catch {
    return { online: false };
  }
}

export async function loadLibrary(): Promise<{ songs: SongSummary[]; backendOnline: boolean }> {
  try {
    const raw = await fetchJson<{ songs?: SongSummary[] } | SongSummary[]>(`${API_BASE}/library`, {
      signal: AbortSignal.timeout(3500),
    });
    const remote = (Array.isArray(raw) ? raw : Array.isArray(raw.songs) ? raw.songs : []).map(normalizeSong);
    return { songs: remote, backendOnline: true };
  } catch {
    return { songs: [], backendOnline: false };
  }
}

function normalizeSong(s: SongSummary): SongSummary {
  const raw = s as SongSummary & Record<string, unknown>;
  const preview = Number(raw.previewTimeMs ?? raw.preview_time_ms ?? 15000);
  const length = Number(raw.lengthMs ?? raw.length_ms ?? raw.durationMs ?? raw.duration_ms ?? 0);
  const audioUrl = String(raw.audioUrl ?? raw.audio_url ?? `${API_BASE}/library/${s.id}/audio`);
  const coverUrl = (raw.coverUrl ?? raw.cover_url) as string | undefined;
  const diffs = (Array.isArray(raw.difficulties) ? raw.difficulties : []).map((d) => {
    const dr = d as unknown as Record<string, unknown>;
    const modeRaw = String(dr.mode ?? 'mania');
    const mode: GameMode = modeRaw === 'std' || modeRaw === 'standard' ? 'std' : 'mania';
    const objectCount = Number(dr.objectCount ?? dr.object_count ?? 0);
    const hasLnPercent = dr.lnPercent !== undefined || dr.ln_percent !== undefined;
    const lnCount = Number(dr.lnCount ?? dr.ln_count ?? 0);
    const lnPercent = hasLnPercent
      ? Number(dr.lnPercent ?? dr.ln_percent ?? 0)
      : objectCount > 0 && lnCount > 0
      ? (lnCount / Math.max(1, objectCount)) * 100
      : 0;
    return {
      id: String(dr.id ?? dr.name ?? 'normal'),
      name: String(dr.name ?? dr.id ?? 'Normal'),
      mode,
      starRating: Number(dr.starRating ?? dr.star_rating ?? dr.stars ?? 0),
      bpm: Number(dr.bpm ?? s.bpm ?? 120),
      lengthMs: Number(dr.lengthMs ?? dr.length_ms ?? dr.durationMs ?? dr.duration_ms ?? length),
      objectCount,
      lnPercent,
      od: Number(dr.od ?? 7),
      ar: Number(dr.ar ?? 8),
      cs: Number(dr.cs ?? 4),
      hp: Number(dr.hp ?? 6),
      peakNps: Number(dr.peakNps ?? dr.peak_nps ?? 0),
      osuUrl: String(dr.osuUrl ?? dr.osu_url ?? dr.beatmapUrl ?? dr.beatmap_url ?? `${API_BASE}/library/${s.id}/beatmap/${dr.id}`),
      engine: dr.engine ? String(dr.engine) : undefined,
      mapSkin: dr.mapSkin as MapSkinSpec | undefined,
    };
  });
  return {
    id: String(raw.id), title: String(raw.title ?? 'Untitled'), artist: String(raw.artist ?? 'Unknown Artist'),
    source: (raw.source as SongSummary['source']) ?? 'starter',
    sourceUrl: (raw.sourceUrl ?? raw.source_url) as string | undefined,
    bpm: Number(raw.bpm ?? 120), lengthMs: length, previewTimeMs: preview, audioUrl, coverUrl,
    videoUrl: (raw.videoUrl ?? raw.video_url) as string | undefined,
    videoTitle: (raw.videoTitle ?? raw.video_title) as string | undefined,
    videoSourceUrl: (raw.videoSourceUrl ?? raw.video_source_url) as string | undefined,
    videoOffsetMs: Number(raw.videoOffsetMs ?? raw.video_offset_ms ?? 0),
    videoSynced: Boolean(raw.videoSynced ?? raw.video_synced ?? false),
    visuals: raw.visuals as SongVisualSpec | undefined,
    tags: Array.isArray(raw.tags) ? (raw.tags as string[]) : undefined,
    category: (raw.category as SongSummary['category']) ?? undefined,
    themeTag: (raw.themeTag ?? raw.theme_tag) as string | undefined,
    chapters: Array.isArray(raw.chapters) ? (raw.chapters as SongSummary['chapters']) : undefined,
    subtitles: Array.isArray(raw.subtitles) ? (raw.subtitles as SongSummary['subtitles']) : undefined,
    crescendos: Array.isArray(raw.crescendos) ? (raw.crescendos as SongSummary['crescendos']) : undefined,
    difficulties: diffs,
  };
}

export async function fetchBeatmapText(osuUrl: string): Promise<string> {
  const res = await fetch(osuUrl);
  if (!res.ok) throw new Error(`Could not load beatmap (${res.status})`);
  return res.text();
}

function buildGenerateFormData(req: GenerateMapRequest, file?: File): FormData {
  const form = new FormData();
  if (file) form.append('file', file);
  if (req.url) form.append('url', req.url);
  if (req.videoUrl?.trim()) form.append('video_url', req.videoUrl.trim());
  const modeStr = req.targetModes.map((m) => (m === 'std' ? 'standard' : 'mania')).join(',');
  form.append('modes', modeStr || 'mania');
  form.append('difficulties', req.difficulties.join(',') || 'Normal,Hard');
  form.append('style', req.stylePreset);
  form.append('engine', req.engine);
  return form;
}

export async function startAiMapFromUrl(req: GenerateMapRequest): Promise<{ jobId: string }> {
  const data = await fetchJson<{ job_id?: string; jobId?: string }>(`${API_BASE}/maps/generate`, {
    method: 'POST',
    body: buildGenerateFormData(req),
  });
  const jobId = data.jobId ?? data.job_id;
  if (!jobId) throw new Error('Backend did not return a job ID');
  return { jobId };
}

export async function startAiMapFromUpload(
  file: File,
  req: Omit<GenerateMapRequest, 'url'>
): Promise<{ jobId: string }> {
  const data = await fetchJson<{ job_id?: string; jobId?: string }>(`${API_BASE}/maps/generate`, {
    method: 'POST',
    body: buildGenerateFormData(req, file),
  });
  const jobId = data.jobId ?? data.job_id;
  if (!jobId) throw new Error('Backend did not return a job ID');
  return { jobId };
}

export async function importOszFile(file: File): Promise<{ songId?: string; songs?: SongSummary[] }> {
  const form = new FormData();
  form.append('file', file);
  return fetchJson<{ songId?: string; songs?: SongSummary[] }>(`${API_BASE}/maps/import-osz`, {
    method: 'POST',
    body: form,
  });
}

export function subscribeJobEvents(
  jobId: string,
  onEvent: (ev: JobEvent) => void,
  onError: (err: Error) => void
): () => void {
  const es = new EventSource(`${API_BASE}/jobs/${encodeURIComponent(jobId)}/events`);
  let closed = false;
  const safeClose = () => { if (!closed) { closed = true; es.close(); } };
  es.onmessage = (msg) => {
    try {
      const data = JSON.parse(msg.data) as Record<string, unknown>;
      const stage = String(data.stage ?? data.status ?? 'working');
      const status = String(data.status ?? '').toLowerCase();
      const stageLower = stage.toLowerCase();
      const rawProg = Number(data.progress ?? data.percent ?? 0);
      const progress = rawProg > 0 && rawProg <= 1 ? rawProg * 100 : rawProg;
      const message = String(data.message ?? data.detail ?? stage);
      const isErr = status === 'error' || stageLower === 'error' || Boolean(data.error);
      const error = isErr ? String(data.error ?? message) : undefined;
      const songId = (data.songId ?? data.song_id) as string | undefined;
      const done = Boolean(
        !isErr && (data.done || ['done', 'complete', 'completed'].includes(status) || ['done', 'complete', 'completed'].includes(stageLower))
      );
      if (done || isErr) safeClose();
      onEvent({ stage, progress: done ? 100 : progress, message, songId, error, done });
    } catch {
      onEvent({ stage: 'working', progress: 0, message: msg.data });
    }
  };
  es.onerror = () => {
    if (closed) return;
    safeClose();
    onError(new Error('Lost connection to the AI mapping job stream.'));
  };
  return safeClose;
}

export async function generateSkinOnBackend(
  files: File[],
  name: string,
  shape: string,
  hitsoundPack: string
): Promise<Partial<SkinConfig> | null> {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  form.append('name', name);
  form.append('shape', shape);
  form.append('hitsound_pack', hitsoundPack);
  const res = await fetch(`${API_BASE}/skins/generate`, { method: 'POST', body: form });
  if (!res.ok) return null;
  return (await res.json()) as Partial<SkinConfig>;
}

export async function importOskFile(file: File): Promise<Partial<SkinConfig>> {
  const form = new FormData();
  form.append('file', file);
  return fetchJson<Partial<SkinConfig>>(`${API_BASE}/skins/import-osk`, {
    method: 'POST',
    body: form,
  });
}

export function getExportOszUrl(songId: string): string {
  return `${API_BASE}/library/${encodeURIComponent(songId)}/export.osz`;
}

export async function upgradeSongToNeural(songId: string): Promise<{ jobId: string }> {
  const data = await fetchJson<{ job_id?: string; jobId?: string }>(
    `${API_BASE}/library/${encodeURIComponent(songId)}/upgrade-neural`,
    { method: 'POST' }
  );
  const jobId = data.jobId ?? data.job_id;
  if (!jobId) throw new Error('Backend did not return a job ID');
  return { jobId };
}

export async function rateCustomChart(osuText: string, durationMs?: number): Promise<ChartRatingReport> {
  return fetchJson<ChartRatingReport>(`${API_BASE}/charts/rate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ osuText, durationMs }),
  });
}

export async function saveCustomChart(
  songId: string,
  version: string,
  osuText: string
): Promise<SaveCustomChartResponse> {
  return fetchJson<SaveCustomChartResponse>(`${API_BASE}/charts/save-custom`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ songId, version, osuText }),
  });
}

export async function fetchSongVideo(
  songId: string,
  customUrl?: string
): Promise<{ videoUrl: string; videoTitle?: string; videoSourceUrl?: string }> {
  const data = await fetchJson<Record<string, unknown>>(`${API_BASE}/library/${encodeURIComponent(songId)}/video`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(customUrl?.trim() ? { custom_url: customUrl.trim(), url: customUrl.trim() } : {}),
  });
  return {
    videoUrl: String(data.videoUrl ?? data.video_url ?? ''),
    videoTitle: (data.videoTitle ?? data.video_title) as string | undefined,
    videoSourceUrl: (data.videoSourceUrl ?? data.video_source_url) as string | undefined,
  };
}

export async function startStitchEditsJob(req: { title: string; themeTag?: string; urls: string[]; engine?: 'stems' | 'neural' | 'dsp' }): Promise<{ jobId: string }> {
  const data = await fetchJson<{ job_id?: string; jobId?: string }>(`${API_BASE}/edits/stitch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
  const jobId = data.jobId ?? data.job_id;
  if (!jobId) throw new Error('Backend did not return a job ID');
  return { jobId };
}
