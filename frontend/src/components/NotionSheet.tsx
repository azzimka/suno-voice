import { memo, useCallback, useEffect, useState } from "react";
import { Button, Dialog, Input, Sheet } from "glisse";
import { api } from "../lib/api";
import type { NotionBlock, NotionPageSummary, NotionStatus } from "../types/voice";
import { ExternalLinkIcon, NotebookIcon, PlusIcon } from "./icons/CustomGlyphs";

interface NotionSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chatId: string;
  roleName: string;
  linkedPageId: string;
  linkedPageTitle: string;
  linkedPageUrl: string;
  notionStatus: NotionStatus | null;
  liveBlocks: NotionBlock[] | null;
  recentBlockIds: string[];
  onStatusChange: (status: NotionStatus) => void;
  onLinkPage: (page: NotionPageSummary | null) => Promise<void>;
  onBlocksLoaded: (blocks: NotionBlock[]) => void;
}

export const NotionSheet = memo(function NotionSheet({
  open,
  onOpenChange,
  roleName,
  linkedPageId,
  linkedPageTitle,
  linkedPageUrl,
  notionStatus,
  onStatusChange,
  onLinkPage,
}: NotionSheetProps) {
  const [connecting, setConnecting] = useState(false);
  const [pickingPage, setPickingPage] = useState(false);
  const [pages, setPages] = useState<NotionPageSummary[]>([]);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [linkingId, setLinkingId] = useState<string | null>(null);

  const connected = Boolean(notionStatus?.connected);

  const loadPages = useCallback(async (query = "") => {
    setPagesLoading(true);
    setErrorText(null);
    try {
      const list = await api.listNotionPages(query);
      setPages(list);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Could not load Notion pages.");
    } finally {
      setPagesLoading(false);
    }
  }, []);

  // Refresh status & page list when sheet opens
  useEffect(() => {
    if (!open) {
      setConfirmDisconnectOpen(false);
      setPickingPage(false);
      return;
    }

    let active = true;
    void (async () => {
      try {
        const st = await api.getNotionStatus();
        if (!active) return;
        onStatusChange(st);
        if (st.connected && (!linkedPageId || pickingPage)) {
          await loadPages(searchQuery);
        }
      } catch (err) {
        if (active) {
          setErrorText(err instanceof Error ? err.message : "Failed to check Notion status.");
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [open, linkedPageId, pickingPage]); // eslint-disable-line react-hooks/exhaustive-deps

  // Listen for OAuth popup completion
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; ok?: boolean; message?: string } | null;
      if (!data || data.type !== "sona-notion-oauth") return;
      setConnecting(false);
      if (data.ok) {
        setErrorText(null);
        void (async () => {
          const st = await api.getNotionStatus();
          onStatusChange(st);
          if (st.connected) {
            setPickingPage(true);
            await loadPages("");
          }
        })();
      } else {
        setErrorText(data.message || "Notion authorization was cancelled.");
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [loadPages, onStatusChange]);

  const handleConnect = async () => {
    setConnecting(true);
    setErrorText(null);
    try {
      const url = await api.getNotionAuthUrl();
      const isMobile = window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
      if (isMobile) {
        window.location.href = url;
        return;
      }
      const popup = window.open(
        url,
        "sona_notion_oauth",
        "width=560,height=700,noopener=no"
      );
      if (!popup) {
        window.location.href = url;
        return;
      }
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          setConnecting(false);
        }
      }, 600);
    } catch (err) {
      setConnecting(false);
      setErrorText(err instanceof Error ? err.message : "Could not start Notion sign-in.");
    }
  };

  const handleSelectPage = async (page: NotionPageSummary) => {
    setLinkingId(page.id);
    setErrorText(null);
    try {
      await onLinkPage(page);
      setPickingPage(false);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Could not link Notion page.");
    } finally {
      setLinkingId(null);
    }
  };

  const handleConfirmDisconnect = async () => {
    if (disconnecting) return;
    setDisconnecting(true);
    try {
      await api.disconnectNotion();
      onStatusChange({
        configured: notionStatus?.configured ?? true,
        connected: false,
        workspace_name: "",
        workspace_icon: "",
        owner_email: "",
      });
      setPages([]);
      setPickingPage(false);
      setConfirmDisconnectOpen(false);
    } finally {
      setDisconnecting(false);
    }
  };

  const showPicker = connected && (!linkedPageId || pickingPage);

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title="Notion Notebook"
        closeButton
        action={
          connected && linkedPageId ? (
            <Button
              size="sm"
              onClick={() => {
                if (pickingPage) {
                  setPickingPage(false);
                } else {
                  setPickingPage(true);
                  void loadPages(searchQuery);
                }
              }}
            >
              {pickingPage ? "Back" : "Pages"}
            </Button>
          ) : undefined
        }
      >
        <div className="sona-sheet-body sona-notion-compact-body" data-lg-no-drag="">
          <div className="sona-transcript-subtitle" title={roleName}>
            {roleName}
            {connected && notionStatus?.workspace_name
              ? ` · ${notionStatus.workspace_name}`
              : ""}
          </div>

          {errorText ? (
            <div className="sona-notion-error" role="alert">
              {errorText}
            </div>
          ) : null}

          {!connected ? (
            <div className="sona-notion-connect-card">
              <div className="sona-notion-hero-icon" aria-hidden="true">
                <NotebookIcon />
              </div>
              <h3 className="sona-notion-hero-title">Connect your Notion</h3>
              <p className="sona-notion-hero-desc">
                Link a Notion page to <strong>{roleName}</strong>. Speak naturally and say{" "}
                <em>“save this to my notebook”</em> — Sona saves structured notes straight into
                Notion and quizzes you from them.
              </p>
              <Button
                variant="filled"
                size="lg"
                loading={connecting}
                onClick={() => void handleConnect()}
              >
                Connect Notion
              </Button>
            </div>
          ) : showPicker ? (
            <div className="sona-notion-picker">
              <form
                className="sona-notion-search-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadPages(searchQuery);
                }}
              >
                <Input
                  aria-label="Search Notion pages"
                  placeholder="Search your Notion pages..."
                  value={searchQuery}
                  onValueChange={setSearchQuery}
                  size="md"
                  style={{ flex: 1, maxWidth: "100%" }}
                />
                <Button type="submit" size="md" loading={pagesLoading}>
                  Search
                </Button>
              </form>

              {pagesLoading && pages.length === 0 ? (
                <div className="sona-transcript-empty">Loading your Notion pages...</div>
              ) : pages.length === 0 ? (
                <div className="sona-transcript-empty">
                  No pages shared yet. Click <strong>Add Notion Page</strong> below to pick pages
                  from your Notion workspace.
                </div>
              ) : (
                <ul className="sona-notion-page-list">
                  {pages.map((page) => {
                    const isLinked = page.id === linkedPageId;
                    return (
                      <li key={page.id}>
                        <button
                          type="button"
                          className="sona-notion-page-item"
                          data-linked={isLinked ? "true" : "false"}
                          disabled={linkingId === page.id}
                          onClick={() => void handleSelectPage(page)}
                        >
                          <span className="sona-notion-page-icon" aria-hidden="true">
                            {page.icon || "📄"}
                          </span>
                          <span className="sona-notion-page-title">{page.title}</span>
                          <span className="sona-notion-page-badge">
                            {linkingId === page.id
                              ? "Linking..."
                              : isLinked
                              ? "Linked"
                              : "Select"}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="sona-notion-footer-actions">
                <Button
                  size="sm"
                  icon={<PlusIcon />}
                  onClick={() => void handleConnect()}
                  loading={connecting}
                >
                  Add Notion Page
                </Button>
                <Button
                  size="sm"
                  destructive
                  onClick={() => setConfirmDisconnectOpen(true)}
                >
                  Disconnect
                </Button>
              </div>
            </div>
          ) : (
            <div className="sona-notion-linked-card">
              <div className="sona-notion-linked-logo" aria-hidden="true">
                <img
                  src="/notion-sona.png"
                  alt=""
                  draggable={false}
                />
              </div>

              <div className="sona-notion-linked-meta">
                <span className="sona-notion-linked-label">Linked Notion Page</span>
                <h3 className="sona-notion-linked-title" title={linkedPageTitle}>
                  {linkedPageTitle || "Linked Page"}
                </h3>
              </div>

              <div className="sona-notion-linked-actions">
                {linkedPageUrl ? (
                  <Button
                    variant="filled"
                    size="md"
                    icon={<ExternalLinkIcon />}
                    onClick={() => window.open(linkedPageUrl, "_blank", "noopener,noreferrer")}
                  >
                    Open in Notion
                  </Button>
                ) : null}
                <Button
                  size="md"
                  onClick={() => {
                    setPickingPage(true);
                    void loadPages(searchQuery);
                  }}
                >
                  Change Page
                </Button>
              </div>

              <p className="sona-notion-linked-hint">
                Say <strong>“save this to my notebook”</strong> or{" "}
                <strong>“quiz me on my notes”</strong> anytime.
              </p>
            </div>
          )}
        </div>
      </Sheet>

      <Dialog
        open={confirmDisconnectOpen}
        onOpenChange={(next) => {
          if (!disconnecting) setConfirmDisconnectOpen(next);
        }}
        title="Disconnect Notion?"
        description="Sona will stop reading and writing to your Notion pages until you reconnect. Your existing Notion pages will not be deleted."
        actions={
          <>
            <Button onClick={() => setConfirmDisconnectOpen(false)} disabled={disconnecting}>
              Cancel
            </Button>
            <Button
              destructive
              loading={disconnecting}
              onClick={() => void handleConfirmDisconnect()}
            >
              Disconnect
            </Button>
          </>
        }
      />
    </>
  );
});
