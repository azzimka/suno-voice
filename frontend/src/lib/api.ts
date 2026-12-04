import type {
  AppMeta,
  ChatMemory,
  ChatMessage,
  ChatPayload,
  ChatSession,
  NotionBlock,
  NotionPageSummary,
  NotionStatus,
} from "../types/voice";
import { apiUrl } from "./endpoints";
import { getAuthToken } from "./firebase";

async function authHeaders(extra?: HeadersInit): Promise<Headers> {
  const headers = new Headers(extra);
  const token = await getAuthToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return headers;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = await authHeaders(init?.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(apiUrl(url), {
    ...init,
    headers,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => res.statusText);
    throw new Error(detail || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  getMeta: () => request<AppMeta>("/api/meta"),

  listChats: async (): Promise<ChatSession[]> => {
    const data = await request<{ chats: ChatSession[] }>("/api/chats");
    return data.chats;
  },

  createChat: async (payload: ChatPayload): Promise<ChatSession> => {
    const data = await request<{ chat: ChatSession }>("/api/chats", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return data.chat;
  },

  getChat: (chatId: string) =>
    request<{ chat: ChatSession; messages: ChatMessage[]; memories: ChatMemory[] }>(
      `/api/chats/${chatId}`
    ),

  updateChat: async (chatId: string, patch: Partial<ChatPayload>): Promise<ChatSession> => {
    const data = await request<{ chat: ChatSession }>(`/api/chats/${chatId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return data.chat;
  },

  deleteChat: (chatId: string) =>
    request<{ deleted: boolean }>(`/api/chats/${chatId}`, { method: "DELETE" }),

  clearMessages: (chatId: string) =>
    request<{ cleared: boolean }>(`/api/chats/${chatId}/messages`, { method: "DELETE" }),

  addMemory: async (chatId: string, category: string, fact: string): Promise<ChatMemory> => {
    const data = await request<{ memory: ChatMemory }>(`/api/chats/${chatId}/memories`, {
      method: "POST",
      body: JSON.stringify({ category, fact }),
    });
    return data.memory;
  },

  updateMemory: async (
    memoryId: string,
    patch: { category?: string; fact?: string }
  ): Promise<ChatMemory> => {
    const data = await request<{ memory: ChatMemory }>(`/api/memories/${memoryId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return data.memory;
  },

  deleteMemory: (memoryId: string) =>
    request<{ deleted: boolean }>(`/api/memories/${memoryId}`, { method: "DELETE" }),

  clearMemories: (chatId: string) =>
    request<{ cleared: boolean }>(`/api/chats/${chatId}/memories`, { method: "DELETE" }),

  previewVoice: async (voice: string): Promise<ArrayBuffer> => {
    const headers = await authHeaders({ "Content-Type": "application/json" });
    const res = await fetch(apiUrl("/api/voices/preview"), {
      method: "POST",
      headers,
      body: JSON.stringify({ voice }),
    });
    if (!res.ok) {
      throw new Error("Could not generate voice preview.");
    }
    return await res.arrayBuffer();
  },

  transcribeLive: async (blob: Blob, signal?: AbortSignal): Promise<string> => {
    const form = new FormData();
    form.append("file", blob, "live.wav");
    const headers = await authHeaders();
    const res = await fetch(apiUrl("/api/transcribe-live"), {
      method: "POST",
      headers,
      body: form,
      signal,
    });
    if (!res.ok) return "";
    const data = (await res.json()) as { text?: string };
    return (data.text ?? "").trim();
  },

  getNotionStatus: () => request<NotionStatus>("/api/notion/status"),

  getNotionAuthUrl: async (): Promise<string> => {
    const data = await request<{ url: string }>("/api/notion/auth-url", {
      method: "POST",
      body: JSON.stringify({ frontend_origin: window.location.origin }),
    });
    return data.url;
  },

  disconnectNotion: () =>
    request<{ disconnected: boolean }>("/api/notion/disconnect", { method: "DELETE" }),

  listNotionPages: async (query = ""): Promise<NotionPageSummary[]> => {
    const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
    const data = await request<{ pages: NotionPageSummary[] }>(`/api/notion/pages${qs}`);
    return data.pages;
  },

  getChatNotionContent: (chatId: string) =>
    request<{
      linked: boolean;
      page_id: string;
      page_title: string;
      page_url: string;
      blocks: NotionBlock[];
    }>(`/api/chats/${chatId}/notion/content`),
};
