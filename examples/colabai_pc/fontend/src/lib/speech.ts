// ====== Voix : reconnaissance + synthèse (Web Speech API) ======

export type SpeechStatus = 'idle' | 'listening' | 'speaking' | 'unsupported';

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => RecognitionLike;
    webkitSpeechRecognition?: new () => RecognitionLike;
  }
}

export function isSpeechRecognitionSupported(): boolean {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function createRecognition(lang: string): RecognitionLike | null {
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = lang === 'en' ? 'en-US' : 'fr-FR';
  rec.continuous = false;
  rec.interimResults = true;
  return rec;
}

export function speak(text: string, lang: string, onEnd?: () => void): void {
  if (!('speechSynthesis' in window)) { onEnd?.(); return; }
  window.speechSynthesis.cancel();
  const markdownChars = ['#', '*', '`', '|', '[', ']', '>'];
  const clean = markdownChars
    .reduce((acc, ch) => acc.split(ch).join(''), text)
    .replace(/https?:\/\/\S+/g, '')
    .slice(0, 600);
  const utter = new SpeechSynthesisUtterance(clean);
  utter.lang = lang === 'en' ? 'en-US' : 'fr-FR';
  utter.rate = 1.02;
  const voices = window.speechSynthesis.getVoices();
  const match = voices.find(v => v.lang.startsWith(utter.lang.split('-')[0]));
  if (match) utter.voice = match;
  utter.onend = () => onEnd?.();
  utter.onerror = () => onEnd?.();
  window.speechSynthesis.speak(utter);
}

export function stopSpeaking(): void {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

// Petit bip d'interface (sons de l'app)
export function uiBlip(freq = 660, duration = 0.07, enabled = true): void {
  if (!enabled) return;
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
    osc.onended = () => ctx.close();
  } catch { /* silencieux */ }
}
