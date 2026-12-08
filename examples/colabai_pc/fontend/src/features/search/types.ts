/** Types de la recherche locale des conversations (Module V1-7, partie locale). */

export interface SearchableMessage {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
}

export interface SearchableConversation {
  id: string;
  title: string;
  preview?: string;
  updatedAt?: string;
  messages?: SearchableMessage[];
}

export interface SearchResultItem {
  kind: "conversation" | "message";
  conversationId: string;
  title: string;
  snippet: string;
  messageId?: string;
}
