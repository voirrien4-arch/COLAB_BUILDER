import { useState } from 'react';
import { Lock, Delete } from 'lucide-react';
import { ColabLogo } from './Logo';
import { useApp } from '@/lib/app-context';
import { makeT } from '@/lib/i18n';

export function LockScreen() {
  const { state, dispatch } = useApp();
  const t = makeT(state.settings.language);
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);

  const submit = (value: string) => {
    if (value === state.security.pin) {
      dispatch({ type: 'SET_LOCKED', locked: false });
    } else {
      setError(true);
      setPin('');
      setTimeout(() => setError(false), 1600);
    }
  };

  const press = (d: string) => {
    if (pin.length >= 6) return;
    const next = pin + d;
    setPin(next);
    if (next.length === (state.security.pin?.length || 4)) submit(next);
  };

  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-background msg-in">
      <ColabLogo size={56} />
      <h1 className="mt-4 text-[18px] font-semibold">{t('lockedTitle')}</h1>
      <p className="mt-1 text-[12.5px] text-muted-foreground">{t('pinPlaceholder')}</p>

      <div className="mt-6 flex gap-3">
        {Array.from({ length: state.security.pin?.length || 4 }).map((_, i) => (
          <span key={i} className={`h-3.5 w-3.5 rounded-full border-2 transition-all ${i < pin.length ? 'bg-primary border-primary scale-110' : 'border-muted-foreground/40'}`} />
        ))}
      </div>
      {error && <p className="mt-3 text-[12px] text-destructive msg-in">{t('wrongPin')}</p>}

      <div className="mt-8 grid grid-cols-3 gap-3">
        {['1','2','3','4','5','6','7','8','9','','0','⌫'].map(k => (
          k === '' ? <div key="empty" /> :
          k === '⌫' ? (
            <button key="del" onClick={() => setPin(p => p.slice(0, -1))} className="flex h-14 w-14 items-center justify-center rounded-full text-muted-foreground hover:bg-accent transition-colors active:scale-90">
              <Delete className="h-5 w-5" />
            </button>
          ) : (
            <button key={k} onClick={() => press(k)} className="flex h-14 w-14 items-center justify-center rounded-full border border-border bg-card text-[18px] font-medium hover:bg-accent transition-all active:scale-90">
              {k}
            </button>
          )
        ))}
      </div>

      <div className="absolute bottom-8 flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
        <Lock className="h-3 w-3" /> Protégé par Digital LAB GN Security
      </div>
    </div>
  );
}
