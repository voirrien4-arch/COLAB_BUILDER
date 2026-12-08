import React, { useEffect, useMemo, useReducer } from 'react';
import type { Settings, SecurityState, UserProfile } from '@/types';
import { Ctx } from './app-context';
import type { Action, AppState } from './store-types';

const defaultSettings: Settings = {
  theme: 'dark',
  language: 'fr',
  fontSize: 15,
  sendWithEnter: true,
  sounds: true,
  reduceMotion: false,
  model: 'colabai-turbo',
  temperature: 0.7,
  thinkingMode: false,
  responseLength: 'standard',
  streamSpeed: 'normale',
};

const defaultSecurity: SecurityState = {
  appLockEnabled: false,
  pin: null,
  autoLockMinutes: 5,
  twoFactor: false,
  encryptHistory: true,
  hidePreviews: false,
  sessions: [
    { id: 's1', device: 'Chrome · Windows 11', location: 'Conakry, Guinée', current: true, lastActive: Date.now() },
    { id: 's2', device: 'Safari · iPhone 15', location: 'Conakry, Guinée', current: false, lastActive: Date.now() - 86400000 * 2 },
  ],
};

const defaultProfile: UserProfile = {
  name: 'Utilisateur Digital LAB',
  email: 'user@digitallabgn.com',
  plan: 'Gratuit',
  avatarColor: '#FF6B00',
};

const initialState: AppState = {
  settings: defaultSettings,
  security: defaultSecurity,
  profile: defaultProfile,
  credits: 120,
  creditsSynced: false,
  transactions: [
    { id: 't0', label: 'Crédits de bienvenue Digital LAB GN', amount: 120, date: Date.now() - 86400000 },
  ],
  conversations: [],
  activeConversationId: null,
  locked: false,
};

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'HYDRATE': return action.state;
    case 'SET_SETTINGS': return { ...state, settings: { ...state.settings, ...action.patch } };
    case 'SET_SECURITY': return { ...state, security: { ...state.security, ...action.patch } };
    case 'SET_PROFILE': return { ...state, profile: { ...state.profile, ...action.patch } };
    case 'SPEND_CREDITS': {
      const amount = Math.abs(action.amount);
      return {
        ...state,
        credits: Math.max(0, state.credits - amount),
        transactions: [
          { id: crypto.randomUUID(), label: action.label, amount: -amount, date: Date.now() },
          ...state.transactions,
        ],
      };
    }
    case 'ADD_CREDITS':
      return {
        ...state,
        credits: state.credits + action.amount,
        transactions: [
          { id: crypto.randomUUID(), label: action.label, amount: action.amount, date: Date.now() },
          ...state.transactions,
        ],
      };
    // Solde de référence = serveur. Le solde local est remplacé tel quel :
    // le serveur est la seule source de vérité quand l'utilisateur est
    // connecté (le local reste le mode secours hors-ligne / non connecté).
    case 'SYNC_CREDITS':
      return { ...state, credits: Math.max(0, action.balance), creditsSynced: true };
    case 'SET_CONVERSATIONS': return { ...state, conversations: action.conversations };
    case 'UPSERT_CONVERSATION': {
      const idx = state.conversations.findIndex(c => c.id === action.conversation.id);
      const conversations = idx >= 0
        ? state.conversations.map(c => (c.id === action.conversation.id ? action.conversation : c))
        : [action.conversation, ...state.conversations];
      return { ...state, conversations };
    }
    case 'DELETE_CONVERSATION':
      return {
        ...state,
        conversations: state.conversations.filter(c => c.id !== action.id),
        activeConversationId: state.activeConversationId === action.id ? null : state.activeConversationId,
      };
    case 'SET_ACTIVE': return { ...state, activeConversationId: action.id };
    case 'SET_LOCKED': return { ...state, locked: action.locked };
    case 'WIPE_DATA':
      return { ...initialState, settings: state.settings, security: { ...defaultSecurity }, locked: false };
    default: return state;
  }
}

const STORAGE_KEY = 'colabai_state_v1';

function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return initialState;
    const parsed = JSON.parse(raw);
    const merged: AppState = {
      ...initialState,
      ...parsed,
      settings: { ...defaultSettings, ...(parsed.settings || {}) },
      security: { ...defaultSecurity, ...(parsed.security || {}) },
      profile: { ...defaultProfile, ...(parsed.profile || {}) },
    };
    // Verrou au démarrage si le verrouillage applicatif est activé
    merged.locked = !!(merged.security.appLockEnabled && merged.security.pin);
    return merged;
  } catch {
    return initialState;
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, loadState);
  useEffect(() => {
    const toSave = { ...state, locked: false };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  }, [state]);
  // Thème
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark =
        state.settings.theme === 'dark' ||
        (state.settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.classList.toggle('dark', dark);
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [state.settings.theme]);
  // Taille de police + mouvement réduit
  useEffect(() => {
    document.documentElement.style.setProperty('--app-font-size', `${state.settings.fontSize}px`);
    document.body.classList.toggle('reduce-motion', state.settings.reduceMotion);
  }, [state.settings.fontSize, state.settings.reduceMotion]);
  const value = useMemo(() => ({ state, dispatch }), [state]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
