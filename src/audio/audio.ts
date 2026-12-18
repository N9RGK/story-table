// Voice and sound, so the game can be played without reading.
// - Speech: the browser's own text-to-speech (works offline on most devices), with a small queue so
//   important lines aren't drowned out by chatter.
// - Sound effects: synthesised with Web Audio (no sound files to download), short and bouncy.
// Settings are per device: a GM usually turns reading off (they're the one talking), kids keep it on.

export interface AudioSettings { speak: boolean; gmSpeak: boolean; sounds: boolean; voice: string; rate: number; volume: number; }

const KEY = 'st.audio';
const defaults = (): AudioSettings => ({ speak: true, gmSpeak: false, sounds: true, voice: '', rate: 1, volume: 0.8 });

/** On the GM's device reading aloud is off by default (the GM is the one talking). */
export let gmMode = false;
export function setGmMode(on: boolean) { gmMode = on; if (on && !settings.gmSpeak) stopSpeaking(); }

export function loadSettings(): AudioSettings {
  try { return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return defaults(); }
}
export const settings: AudioSettings = loadSettings();
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {} }

// ------------------------------------------------------------------ unlocking (browsers need a tap first)

let ctx: AudioContext | null = null;
let unlocked = false;
function audioCtx() {
  if (!ctx) { try { ctx = new AudioContext(); } catch { ctx = null; } }
  return ctx;
}
export function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  const c = audioCtx();
  c?.resume().catch(() => {});
  try {                                          // iOS speaks only after a first utterance inside a tap
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  } catch {}
}
if (typeof addEventListener === 'function') {
  addEventListener('pointerdown', unlockAudio, { capture: true });
  addEventListener('keydown', unlockAudio, { capture: true });
}

// ------------------------------------------------------------------ speech

export const enum Pri { Chatter = 0, Normal = 1, Important = 2 }
let speaking: Pri | null = null;
const queue: { text: string; pri: Pri }[] = [];

export function englishVoices(): SpeechSynthesisVoice[] {
  try { return speechSynthesis.getVoices().filter(v => /^en(-|_|$)/i.test(v.lang)); } catch { return []; }
}
function pickVoice() {
  const vs = englishVoices();
  return vs.find(v => v.voiceURI === settings.voice) || vs.find(v => /samantha|karen|daniel|google us|google uk english female/i.test(v.name)) || vs[0];
}

/** Says something aloud. Chatter is skipped if anything else is being said; Important lines jump the queue. */
export function say(text: string, pri: Pri = Pri.Normal) {
  if (!text || !(gmMode ? settings.gmSpeak : settings.speak)) return;
  try { if (typeof speechSynthesis === 'undefined') return; } catch { return; }
  const clean = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').replace(/\s+/g, ' ').trim();
  if (!clean) return;
  if (speaking !== null) {
    if (pri === Pri.Chatter) return;
    if (pri === Pri.Important && speaking < Pri.Important) { queue.length = 0; speechSynthesis.cancel(); speaking = null; }
    else { if (queue.length < 4) queue.push({ text: clean, pri }); return; }
  }
  speakNow(clean, pri);
}
function speakNow(text: string, pri: Pri) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) u.voice = v;
    u.rate = settings.rate; u.volume = settings.volume; u.pitch = 1.1;
    speaking = pri;
    const next = () => { speaking = null; const n = queue.shift(); if (n) speakNow(n.text, n.pri); };
    u.onend = next; u.onerror = next;
    speechSynthesis.speak(u);
    setTimeout(() => { if (speaking === pri && !speechSynthesis.speaking) next(); }, 400 + text.length * 120);   // some browsers never fire onend
  } catch { speaking = null; }
}
export function stopSpeaking() { queue.length = 0; try { speechSynthesis.cancel(); } catch {} speaking = null; }

// ------------------------------------------------------------------ sound effects

type Sfx = 'swing' | 'bonk' | 'zap' | 'boom' | 'smash' | 'coin' | 'hurt' | 'ko' | 'revive' | 'burp' | 'bawk' | 'cheer' | 'click'
  | 'fanfare' | 'heal' | 'frost' | 'arrow' | 'whoosh' | 'boing' | 'babble' | 'pop'
  // one sound per hero ability, so every button sounds like itself
  | 'slash' | 'shield' | 'twang' | 'dashwind' | 'bonkstaff' | 'chime' | 'bubbles' | 'missile' | 'fire' | 'warp'
  | 'smite' | 'horn' | 'dazzle' | 'chop' | 'roar' | 'shing' | 'poof' | 'spin' | 'yoink' | 'breath';

let noiseBuf: AudioBuffer | null = null;
function noise(c: AudioContext) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 0.6, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

let lastAt = new Map<string, number>();
/** Plays a sound effect. Repeats of the same sound within 40 ms are merged, so a big smash doesn't deafen. */
export function sfx(name: Sfx, vol = 1, pitch = 1) {
  if (!settings.sounds) return;
  const c = audioCtx();
  if (!c || c.state !== 'running') { c?.resume().catch(() => {}); if (!c || c.state !== 'running') return; }
  const now = c.currentTime;
  if ((lastAt.get(name) ?? -1) > now - 0.04) return;
  lastAt.set(name, now);
  const out = c.createGain();
  out.gain.value = 0.35 * vol * settings.volume;
  out.connect(c.destination);

  const tone = (type: OscillatorType, f0: number, f1: number, t0: number, dur: number, peak = 1) => {
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0 * pitch, now + t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * pitch), now + t0 + dur);
    g.gain.setValueAtTime(0.0001, now + t0);
    g.gain.exponentialRampToValueAtTime(peak, now + t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + t0 + dur);
    o.connect(g); g.connect(out);
    o.start(now + t0); o.stop(now + t0 + dur + 0.02);
  };
  const hiss = (t0: number, dur: number, f: number, q = 1, peak = 1, type: BiquadFilterType = 'bandpass') => {
    const s = c.createBufferSource(), flt = c.createBiquadFilter(), g = c.createGain();
    s.buffer = noise(c); flt.type = type; flt.frequency.value = f * pitch; flt.Q.value = q;
    g.gain.setValueAtTime(peak, now + t0); g.gain.exponentialRampToValueAtTime(0.0001, now + t0 + dur);
    s.connect(flt); flt.connect(g); g.connect(out);
    s.start(now + t0); s.stop(now + t0 + dur + 0.02);
  };

  switch (name) {
    case 'swing': hiss(0, 0.12, 1800, 0.8, 0.8); break;
    case 'whoosh': hiss(0, 0.2, 900, 0.6, 0.9); break;
    case 'bonk': tone('square', 220, 90, 0, 0.12, 0.7); hiss(0, 0.05, 2500, 1, 0.5); break;
    case 'zap': tone('sawtooth', 1200, 300, 0, 0.15, 0.4); tone('sine', 1800, 900, 0.02, 0.12, 0.3); break;
    case 'arrow': hiss(0, 0.1, 3000, 2, 0.5); tone('triangle', 900, 600, 0, 0.08, 0.3); break;
    case 'frost': hiss(0, 0.35, 5000, 3, 0.6, 'highpass'); tone('sine', 1600, 2400, 0, 0.3, 0.2); break;
    case 'boom': hiss(0, 0.7, 120, 0.7, 1.4, 'lowpass'); tone('sine', 120, 40, 0, 0.5, 1); break;
    case 'smash': hiss(0, 0.25, 700, 0.8, 1); tone('square', 160, 60, 0, 0.1, 0.5); hiss(0.05, 0.15, 2200, 1.5, 0.4); break;
    case 'coin': tone('square', 988, 988, 0, 0.06, 0.35); tone('square', 1319, 1319, 0.06, 0.14, 0.35); break;
    case 'hurt': tone('square', 330, 160, 0, 0.18, 0.5); break;
    case 'ko': tone('triangle', 600, 150, 0, 0.6, 0.6); tone('sine', 300, 80, 0.15, 0.5, 0.4); break;
    case 'revive': [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, i * 0.08, 0.16, 0.5)); break;
    case 'heal': [784, 988, 1175].forEach((f, i) => tone('sine', f, f * 1.02, i * 0.07, 0.2, 0.4)); break;
    case 'burp': tone('sawtooth', 110, 70, 0, 0.35, 0.6); tone('sine', 90, 60, 0.05, 0.3, 0.5); break;
    case 'bawk': tone('square', 700, 1100, 0, 0.08, 0.4); tone('square', 900, 500, 0.1, 0.15, 0.4); break;
    case 'cheer': for (let i = 0; i < 8; i++) hiss(i * 0.03, 0.4, 1500 + Math.random() * 2000, 2, 0.15); tone('triangle', 660, 990, 0, 0.3, 0.3); break;
    case 'click': tone('square', 1800, 1800, 0, 0.03, 0.4); tone('square', 900, 900, 0.05, 0.03, 0.3); break;
    case 'boing': tone('sine', 200, 600, 0, 0.18, 0.6); break;
    case 'pop': tone('sine', 400, 900, 0, 0.07, 0.5); break;
    case 'fanfare': [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone('square', f, f, i * 0.11, i === 5 ? 0.5 : 0.12, 0.35)); break;
    case 'slash': hiss(0, 0.14, 2200, 0.9, 0.8); tone('triangle', 1400, 2600, 0.02, 0.09, 0.18); break;
    case 'shield': tone('square', 140, 70, 0, 0.16, 0.7); hiss(0, 0.08, 400, 1, 0.9, 'lowpass'); tone('triangle', 900, 860, 0.03, 0.25, 0.25); break;
    case 'twang': tone('triangle', 330, 180, 0, 0.22, 0.6); tone('sine', 660, 360, 0, 0.12, 0.25); hiss(0.03, 0.12, 3500, 2, 0.35); break;
    case 'dashwind': hiss(0, 0.25, 600, 0.5, 0.6); hiss(0.05, 0.18, 1600, 0.8, 0.5); tone('sine', 300, 700, 0, 0.2, 0.2); break;
    case 'bonkstaff': tone('sine', 520, 260, 0, 0.12, 0.7); tone('sine', 1040, 900, 0, 0.08, 0.2); break;
    case 'chime': [1047, 1319, 1568, 2093].forEach((f, i) => tone('sine', f, f, i * 0.06, 0.35, 0.3)); break;
    case 'bubbles': for (let i = 0; i < 5; i++) { const f = 500 + i * 180 + Math.random() * 100; tone('sine', f, f * 1.8, i * 0.05, 0.06, 0.4); } break;
    case 'missile': tone('sine', 900, 1800, 0, 0.12, 0.35); tone('triangle', 1800, 2400, 0.04, 0.1, 0.2); hiss(0, 0.12, 6000, 4, 0.2); break;
    case 'fire': hiss(0, 0.45, 500, 0.5, 1.1, 'lowpass'); hiss(0.05, 0.3, 1400, 1, 0.4); tone('sawtooth', 90, 60, 0, 0.3, 0.25); break;
    case 'warp': tone('sine', 300, 1800, 0, 0.18, 0.45); tone('sine', 1800, 400, 0.18, 0.12, 0.3); break;
    case 'smite': [784, 1175].forEach((f, i) => tone('triangle', f, f, i * 0.05, 0.45, 0.35)); hiss(0, 0.12, 2000, 1, 0.5); break;
    case 'horn': [392, 523, 659].forEach((f, i) => tone('sawtooth', f, f, i * 0.13, i === 2 ? 0.45 : 0.14, 0.25)); break;
    case 'dazzle': for (let i = 0; i < 7; i++) { const f = 1500 + Math.random() * 2000; tone('sine', f, f, i * 0.035, 0.12, 0.2); } break;
    case 'chop': hiss(0, 0.1, 1200, 0.8, 0.8); tone('square', 120, 55, 0.05, 0.14, 0.8); break;
    case 'roar': tone('sawtooth', 160, 90, 0, 0.6, 0.6); tone('sawtooth', 163, 88, 0, 0.6, 0.5); hiss(0, 0.5, 300, 0.7, 0.7, 'lowpass'); break;
    case 'shing': hiss(0, 0.06, 4000, 2, 0.6); tone('triangle', 2400, 3200, 0, 0.12, 0.2); break;
    case 'poof': hiss(0, 0.3, 800, 0.6, 0.8, 'lowpass'); tone('sine', 500, 150, 0, 0.2, 0.3); break;
    case 'spin': for (let i = 0; i < 4; i++) hiss(i * 0.04, 0.05, 2500, 2, 0.4); break;
    case 'yoink': tone('sine', 400, 1600, 0, 0.18, 0.4); tone('square', 1600, 1600, 0.2, 0.04, 0.2); break;
    case 'breath': hiss(0, 0.6, 400, 0.5, 1.2, 'lowpass'); hiss(0.1, 0.4, 1000, 0.8, 0.5); tone('sawtooth', 70, 50, 0, 0.5, 0.35); break;
    case 'babble': {                     // a monster "talking": a few random pitched blips
      for (let i = 0; i < 4; i++) { const f = 180 + Math.random() * 260; tone('square', f, f * (0.8 + Math.random() * 0.5), i * 0.07, 0.07, 0.25); }
      break;
    }
  }
}
