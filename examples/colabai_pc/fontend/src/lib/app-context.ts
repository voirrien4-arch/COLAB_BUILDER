import { createContext, useContext } from 'react';
import type { Dispatch } from 'react';
import type { Action, AppState } from './store-types';

// Contexte applicatif extrait de store.tsx pour respecter react-refresh
// (store.tsx ne conserve que le composant AppProvider).
export interface StoreCtx {
  state: AppState;
  dispatch: Dispatch<Action>;
}

export const Ctx = createContext<StoreCtx | null>(null);

export function useApp() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
