import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, AlertTriangle } from 'lucide-react';
import { ColabLogo } from './Logo';
import { createRecognition, isSpeechRecognitionSupported, speak, stopSpeaking } from '@/lib/speech';
import { useApp } from '@/lib/app-context';
import { makeT } from '@/lib/i18n';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onClose: () => void;
  onUserSpoke: (text: string) => Promise<string>;
}

type Status = 'idle' | 'listening' | 'speaking' | 'processing';

export function VoiceCallOverlay({ open, onClose, onUserSpoke }: Props) {
  const { state } = useApp();
  const t = makeT(state.settings.language);
  const [status, setStatus] = useState<Status>('idle');
  const [muted, setMuted] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [aiText, setAiText] = useState('');
  const recRef = useRef<ReturnType<typeof createRecognition>>(null);
  const supported = isSpeechRecognitionSupported();

  const startListening = () => {
    if (!supported || muted) return;
    const rec = createRecognition(state.settings.language);
    if (!rec) return;
    recRef.current = rec;
    setTranscript('');
    setStatus('listening');
    rec.onresult = e => {
      const last = e.results[e.results.length - 1];
      const text = last[0].transcript;
      setTranscript(text);
      if (last.isFinal) {
        rec.stop();
        void handleFinal(text);
      }
    };
    rec.onerror = () => setStatus('idle');
    rec.onend = () => setStatus(s => (s === 'listening' ? 'idle' : s));
    try { rec.start(); } catch { setStatus('idle'); }
  };

  const handleFinal = async (text: string) => {
    setStatus('processing');
    const reply = await onUserSpoke(text);
    let short = reply;
    for (const ch of ['#', '*', '`', '|', '[', ']', '>']) short = short.split(ch).join(' ');
    short = short.replace(/\s+/g, ' ').slice(0, 400);
    setAiText(short);
    setStatus('speaking');
    speak(short, state.settings.language, () => {
      setStatus('idle');
      // relance l'écoute pour une conversation continue
      setTimeout(() => startListening(), 400);
    });
  };

  // L'état local (transcription, réponse, statut) est remis à zéro par le
  // remontage (`key` posé dans App.tsx) ; cet effet ne gère que le minuteur
  // de démarrage et le nettoyage — aucun setState synchronisé dans l'effet.
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => startListening(), 600);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        recRef.current?.abort();
        stopSpeaking();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      recRef.current?.abort();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const statusLabel = {
    idle: t('voiceIdle'),
    listening: t('voiceListening'),
    speaking: t('voiceSpeaking'),
    processing: 'ColabAI réfléchit…',
  }[status];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-call-title"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background/95 backdrop-blur-xl msg-in"
    >
      <div id="voice-call-title" className="absolute top-6 flex items-center gap-2 text-[12px] text-muted-foreground">
        <ColabLogo size={20} /> Appel vocal · ColabAI
      </div>

      {/* Orb */}
      <div className="relative flex items-center justify-center mb-8">
        <div className={cn('h-40 w-40 rounded-full bg-gradient-to-br from-primary to-[#ffb380] flex items-center justify-center transition-transform', (status === 'listening' || status === 'speaking') && 'orb-pulse')}>
          <ColabLogo size={64} />
        </div>
        {status === 'listening' && (
          <div className="absolute -bottom-14 flex items-end gap-1 h-8">
            {[0, 1, 2, 3, 4].map(i => (
              <span key={i} className="wave-bar w-1.5 rounded-full bg-primary" style={{ height: 28, animationDelay: `${i * 0.12}s` }} />
            ))}
          </div>
        )}
      </div>

      <div className="mt-6 text-[15px] font-medium">{statusLabel}</div>

      <div className="mt-4 max-w-md px-6 text-center min-h-[72px]">
        {transcript && <p className="text-[13px] text-muted-foreground">« {transcript} »</p>}
        {aiText && status === 'speaking' && <p className="text-[13px] mt-2 text-foreground/80 line-clamp-3">{aiText}</p>}
        {!supported && (
          <p className="flex items-center justify-center gap-2 text-[12px] text-destructive mt-2">
            <AlertTriangle className="h-4 w-4" /> La reconnaissance vocale n'est pas supportée par ce navigateur (essayez Chrome).
          </p>
        )}
      </div>

      {/* Controls */}
      <div className="absolute bottom-12 flex items-center gap-5">
        <button
          onClick={() => { setMuted(m => !m); if (!muted) { recRef.current?.abort(); stopSpeaking(); setStatus('idle'); } }}
          aria-label={muted ? 'Réactiver le micro' : 'Couper le micro'}
          aria-pressed={muted}
          className={cn('flex h-14 w-14 items-center justify-center rounded-full border transition-all active:scale-90 focus-visible:ring-2 focus-visible:ring-ring/40', muted ? 'bg-destructive text-destructive-foreground border-destructive' : 'border-border bg-card hover:bg-accent')}
          title={t('mute')}
        >
          {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>
        <button
          onClick={() => { recRef.current?.abort(); stopSpeaking(); onClose(); }}
          aria-label={t('endCall')}
          className="flex h-16 w-16 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow-[0_10px_30px_hsl(var(--destructive)/0.4)] hover:opacity-90 active:scale-90 transition-all focus-visible:ring-2 focus-visible:ring-ring/40"
          title={t('endCall')}
        >
          <PhoneOff className="h-6 w-6" />
        </button>
        <button
          onClick={startListening}
          disabled={!supported || muted}
          aria-label="Parler maintenant"
          className="flex h-14 w-14 items-center justify-center rounded-full border border-border bg-card hover:bg-accent transition-all active:scale-90 disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-ring/40"
          title="Parler"
        >
          <Mic className="h-5 w-5 text-primary" />
        </button>
      </div>
    </div>
  );
}
