import { memo, useMemo, useState } from "react";
import {
  Button,
  ScrollArea,
  SearchField,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
} from "glisse";
import type { ChatSession } from "../types/voice";
import { PlusIcon, RoleGlyph, TrashIcon } from "./icons/CustomGlyphs";

interface ChatSidebarProps {
  chats: ChatSession[];
  activeChatId: string | null;
  onSelectChat: (chatId: string) => void;
  onNewChat: () => void;
  onRequestDeleteChat: (chat: ChatSession) => void;
}

export const ChatSidebar = memo(function ChatSidebar({
  chats,
  activeChatId,
  onSelectChat,
  onNewChat,
  onRequestDeleteChat,
}: ChatSidebarProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter(
      (c) =>
        c.role_name.toLowerCase().includes(q) ||
        c.role_qualities.toLowerCase().includes(q) ||
        c.voice.toLowerCase().includes(q)
    );
  }, [chats, query]);

  return (
    <Sidebar
      aria-label="Conversations"
      value={activeChatId}
      onValueChange={(val) => {
        if (val) onSelectChat(val);
      }}
    >
      <SidebarHeader>
        <div className="sona-sidebar-header-row">
          <div className="sona-brand">
            <img src="/sona-logo.png" alt="Sona" className="sona-brand-logo" />
            <span className="sona-brand-name">Sona</span>
          </div>
          <SidebarTrigger
            aria-label="Toggle sidebar"
            data-sona-tooltip="Sidebar (⌘B)"
          />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Button
            variant="filled"
            size="md"
            icon={<PlusIcon />}
            onClick={onNewChat}
            style={{ width: "100%" }}
          >
            New Persona
          </Button>
          {chats.length > 2 ? (
            <SearchField
              aria-label="Filter chats"
              placeholder="Search personas"
              size="sm"
              value={query}
              onValueChange={setQuery}
            />
          ) : null}
        </div>
      </SidebarHeader>

      <ScrollArea bar={118}>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Voice Chats</SidebarGroupLabel>
            <SidebarGroupContent>
              {filtered.length === 0 ? (
                <div style={{ padding: "12px 10px", fontSize: 12.5, color: "var(--sona-ink-subtle)" }}>
                  {chats.length === 0
                    ? "Create a persona to start talking."
                    : "No matching chats."}
                </div>
              ) : (
                <SidebarMenu>
                  {filtered.map((chat) => (
                    <SidebarMenuItem key={chat.id}>
                      <SidebarMenuButton value={chat.id} size="lg">
                        <RoleGlyph iconKey={chat.icon_key} />
                        <div className="sona-chat-row-text">
                          <span className="sona-chat-row-title">{chat.role_name}</span>
                          <span className="sona-chat-row-sub">
                            {chat.voice.charAt(0).toUpperCase() + chat.voice.slice(1)} ·{" "}
                            {chat.model.includes("120b") ? "GPT-4" : "Qwen 3.8"}
                          </span>
                        </div>
                      </SidebarMenuButton>
                      <SidebarMenuAction
                        showOnHover
                        aria-label={`Delete ${chat.role_name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestDeleteChat(chat);
                        }}
                      >
                        <TrashIcon />
                      </SidebarMenuAction>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              )}
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </ScrollArea>
    </Sidebar>
  );
});
