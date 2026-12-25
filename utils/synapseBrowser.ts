/** Synapse Browser Link v1: source-local OBS CustomEvent, presentation only. */
export const SYNAPSE_BROWSER_EVENT = 'synapseBrowserSignalV1';
export type SynapseStatus = 'waiting' | 'linked' | 'live';
interface Audience { timestamp: number; level: number; participants: number }
interface Music { timestamp: number; levels: number[] }
export interface SynapseBrowserFrame { version: 1; timestamp: number; audience: Audience | null; music: Music | null }
const HEARTBEAT_MS = 1000;
const AUDIENCE_MS = 750;
const MUSIC_MS = 100;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isLevel = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const isTime = (v: unknown, upper: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= upper;

export function parseSynapseBrowserFrame(raw: unknown, now = Date.now()): SynapseBrowserFrame | null {
  if (!isRecord(raw) || raw.version !== 1 || !isTime(raw.timestamp, now) || now - raw.timestamp >= HEARTBEAT_MS) return null;
  let audience: Audience | null = null;
  let music: Music | null = null;
  if (raw.audience !== null) {
    const a = raw.audience;
    if (!isRecord(a) || !isTime(a.timestamp, raw.timestamp) || !isLevel(a.level) ||
        typeof a.participants !== 'number' || !Number.isInteger(a.participants) || a.participants < 0 || a.participants > 256) return null;
    if (now - a.timestamp < AUDIENCE_MS) audience = { timestamp: a.timestamp, level: a.level, participants: a.participants };
  }
  if (raw.music !== null) {
    const m = raw.music;
    if (!isRecord(m) || !isTime(m.timestamp, raw.timestamp) || !Array.isArray(m.levels) ||
        m.levels.length !== 8 || !Array.from(m.levels).every(isLevel)) return null;
    if (now - m.timestamp < MUSIC_MS) music = { timestamp: m.timestamp, levels: Array.from(m.levels) };
  }
  return { version: 1, timestamp: raw.timestamp, audience, music };
}

/** One bounded compositor effect. No synthetic audio, chat events or settings mutation. */
export function bindSynapseLight(root: HTMLElement, host: Window = window, onStatus?: (status: SynapseStatus) => void) {
  let frame: SynapseBrowserFrame | null = null;
  let lastTimestamp = 0;
  let timer: number | undefined;
  let status: SynapseStatus | undefined;
  let disposed = false;
  const apply = () => {
    if (timer !== undefined) host.clearTimeout(timer);
    timer = undefined;
    if (disposed) return;
    const now = Date.now();
    if (frame && (now < frame.timestamp || now - frame.timestamp >= HEARTBEAT_MS)) frame = null;
    const audience = frame?.audience && now < frame.audience.timestamp + AUDIENCE_MS ? frame.audience : null;
    const music = frame?.music && now < frame.music.timestamp + MUSIC_MS ? frame.music : null;
    const next = frame ? (audience || music ? 'live' : 'linked') : 'waiting';
    if (next !== status) {
      status = next;
      root.dataset.synapseStatus = next;
      onStatus?.(next);
    }
    const a = audience?.level ?? 0;
    const [beat, accent, vocal, lyric, chorus, relief, fill, tension] = music?.levels ?? [0, 0, 0, 0, 0, 0, 0, 0];
    const m = Math.max(beat, accent, vocal, lyric, chorus, relief, fill, tension);
    const intensity = Math.max(a, m);
    if (intensity > 0) {
      // Audience = cool cyan; authored cues = warm lavender/gold. One
      // alpha-aware shadow, independent of physics/layout/other effects.
      const mix = m / Math.max(a + m, 1e-6);
      const warm = Math.max(chorus, lyric, accent);
      const rgb = [Math.round(72 + mix * (130 + 45 * warm)), Math.round(184 - mix * (35 + 20 * tension)), Math.round(255 - mix * 55 * warm)];
      const value = `drop-shadow(0 0 ${(2 + 7 * intensity).toFixed(2)}px rgba(${rgb.join(',')},${(.52 * intensity).toFixed(3)}))`;
      if (root.style.getPropertyValue('--synapse-light') !== value) root.style.setProperty('--synapse-light', value);
      root.dataset.synapseEffect = 'active';
    } else {
      root.style.removeProperty('--synapse-light');
      delete root.dataset.synapseEffect;
    }
    if (frame) {
      const deadlines = [frame.timestamp + HEARTBEAT_MS];
      if (audience) deadlines.push(audience.timestamp + AUDIENCE_MS);
      if (music) deadlines.push(music.timestamp + MUSIC_MS);
      timer = host.setTimeout(apply, Math.max(1, Math.min(...deadlines) - now));
    }
  };
  const receive = (event: Event) => {
    const now = Date.now();
    const next = parseSynapseBrowserFrame((event as CustomEvent).detail, now);
    if (!next || (frame && next.timestamp <= lastTimestamp)) return;
    frame = next;
    lastTimestamp = next.timestamp;
    apply();
  };
  host.addEventListener(SYNAPSE_BROWSER_EVENT, receive);
  apply();
  return () => {
    if (disposed) return;
    disposed = true;
    host.removeEventListener(SYNAPSE_BROWSER_EVENT, receive);
    if (timer !== undefined) host.clearTimeout(timer);
    root.style.removeProperty('--synapse-light');
    delete root.dataset.synapseEffect;
    delete root.dataset.synapseStatus;
  };
}
