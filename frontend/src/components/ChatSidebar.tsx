import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Dialog,
  ScrollArea,
  SearchField,
  Sidebar,
  SidebarContent,
  SidebarFooter,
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
import type { AuthUser } from "../lib/firebase";
import { usePwaInstall } from "../lib/pwa";
import type { ChatSession } from "../types/voice";
import { PlusIcon, RoleGlyph, TrashIcon } from "./icons/CustomGlyphs";

interface ChatSidebarProps {
  chats: ChatSession[];
  activeChatId: string | null;
  user?: AuthUser | null;
  onSelectChat: (chatId: string) => void;
  onNewChat: () => void;
  onRequestDeleteChat: (chat: ChatSession) => void;
  onSignOut?: () => void;
}

function InstallIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 3.4v8.6M6.6 8.8L10 12.2l3.4-3.4" />
      <path d="M4 13.4v1.2A1.8 1.8 0 0 0 5.8 16.4h8.4a1.8 1.8 0 0 0 1.8-1.8v-1.2" />
    </svg>
  );
}

function SignOutIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

export const ChatSidebar = memo(function ChatSidebar({
  chats,
  activeChatId,
  user,
  onSelectChat,
  onNewChat,
  onRequestDeleteChat,
  onSignOut,
}: ChatSidebarProps) {
  const [query, setQuery] = useState("");
  const pwa = usePwaInstall();
  const [iosHelpOpen, setIosHelpOpen] = useState(false);
  const showSearch = chats.length > 2;
  const headerRef = useRef<HTMLDivElement | null>(null);
  const [headerHeight, setHeaderHeight] = useState(() => (showSearch ? 148 : 110));

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const measure = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) setHeaderHeight(h + 2);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showSearch]);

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
      <SidebarHeader ref={headerRef}>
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
          {showSearch ? (
            <SearchField
              aria-label="Filter chats"
              placeholder="Search personas"
              size="sm"
              value={query}
              onValueChange={setQuery}
              className="sona-sidebar-search"
            />
          ) : null}
        </div>
      </SidebarHeader>

      <ScrollArea bar={headerHeight} foot={user ? 58 : undefined}>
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

      <SidebarFooter>
        {pwa.canInstall ? (
          <Button
            className="sona-install-btn"
            size="md"
            icon={<InstallIcon />}
            onClick={() => {
              if (pwa.canPrompt) void pwa.promptInstall();
              else setIosHelpOpen(true);
            }}
          >
            Install Sona
          </Button>
        ) : null}
        {user ? (
          <div className="sona-user-footer">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName ?? "User"}
                className="sona-user-avatar"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="sona-user-avatar sona-user-avatar-fallback" aria-hidden="true">
                {(user.displayName || user.email || "U").charAt(0).toUpperCase()}
              </div>
            )}
            <div className="sona-user-meta">
              <span className="sona-user-name">{user.displayName || "Account"}</span>
              {user.email ? <span className="sona-user-email">{user.email}</span> : null}
            </div>
            {onSignOut ? (
              <Button
                size="sm"
                icon={<SignOutIcon />}
                aria-label="Sign out"
                data-sona-tooltip="Sign out"
                onClick={onSignOut}
              />
            ) : null}
          </div>
        ) : null}
        <div className="sona-sidebar-version" aria-hidden="true">
          v{__APP_VERSION__}
        </div>
      </SidebarFooter>

      <Dialog
        open={iosHelpOpen}
        onOpenChange={setIosHelpOpen}
        title="Install Sona"
        description="Tap the Share button in your browser, then choose “Add to Home Screen”. Sona will open full screen like a native app."
        actions={<Button variant="filled" onClick={() => setIosHelpOpen(false)}>Got it</Button>}
      />
    </Sidebar>
  );
});
