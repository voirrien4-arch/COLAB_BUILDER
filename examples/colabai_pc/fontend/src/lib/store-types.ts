import type { Conversation, CreditTransaction, SecurityState, Settings, UserProfile } from '@/types';

export interface AppState {
  settings: Settings;
  security: SecurityState;
  profile: UserProfile;
  credits: number;
  /** true quand le solde affiché vient du serveur (utilisateur connecté) */
  creditsSynced: boolean;
  transactions: CreditTransaction[];
  conversations: Conversation[];
  activeConversationId: string | null;
  locked: boolean;
}

export type Action =
  | { type: 'SET_SETTINGS'; patch: Partial<Settings> }
  | { type: 'SET_SECURITY'; patch: Partial<SecurityState> }
  | { type: 'SET_PROFILE'; patch: Partial<UserProfile> }
  | { type: 'SPEND_CREDITS'; amount: number; label: string }
  | { type: 'ADD_CREDITS'; amount: number; label: string }
  | { type: 'SYNC_CREDITS'; balance: number }
  | { type: 'SET_CONVERSATIONS'; conversations: Conversation[] }
  | { type: 'UPSERT_CONVERSATION'; conversation: Conversation }
  | { type: 'DELETE_CONVERSATION'; id: string }
  | { type: 'SET_ACTIVE'; id: string | null }
  | { type: 'SET_LOCKED'; locked: boolean }
  | { type: 'WIPE_DATA' }
  | { type: 'HYDRATE'; state: AppState };
