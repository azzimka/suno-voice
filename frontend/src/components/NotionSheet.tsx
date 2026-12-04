import { memo, useCallback, useEffect, useState } from "react";
import { Button, Dialog, Input, Sheet } from "glisse";
import { api } from "../lib/api";
import type { NotionBlock, NotionPageSummary, NotionStatus } from "../types/voice";
import { ExternalLinkIcon, NotebookIcon, RefreshIcon } from "./icons/CustomGlyphs";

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
  chatId,
  roleName,
  linkedPageId,
  linkedPageTitle,
  linkedPageUrl,
  notionStatus,
  liveBlocks,
  recentBlockIds,
  onStatusChange,
  onLinkPage,
  onBlocksLoaded,
}: NotionSheetProps) {
  const [connecting, setConnecting] = useState(false);
  const [pickingPage, setPickingPage] = useState(false);
  const [pages, setPages] = useState<NotionPageSummary[]>([]);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [contentLoading, setContentLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [linkingId, setLinkingId] = useState<string | null>(null);

  const connected = Boolean(notionStatus?.connected);
  const recentSet = new Set(recentBlockIds);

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

  const loadContent = useCallback(async () => {
    if (!linkedPageId) return;
    setContentLoading(true);
    setErrorText(null);
    try {
      const res = await api.getChatNotionContent(chatId);
      onBlocksLoaded(res.blocks);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Could not load page content.");
    } finally {
      setContentLoading(false);
    }
  }, [chatId, linkedPageId, onBlocksLoaded]);

  // Refresh status & data when sheet opens
  useEffect(() => {
    if (!open) {
      setConfirmDisconnectOpen(false);
      return;
    }

    let active = true;
    void (async () => {
      try {
        const st = await api.getNotionStatus();
        if (!active) return;
        onStatusChange(st);
        if (st.connected) {
          if (!linkedPageId || pickingPage) {
            await loadPages(searchQuery);
          } else {
            await loadContent();
          }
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
        // Popup blocked -> fall back to same-tab redirect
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
        snapPoints={[0.9]}
        action={
          connected ? (
            <Button
              size="sm"
              onClick={() => {
                if (showPicker && linkedPageId) {
                  setPickingPage(false);
                } else {
                  setPickingPage(true);
                  void loadPages(searchQuery);
                }
              }}
            >
              {showPicker && linkedPageId ? "Back" : "Pages"}
            </Button>
          ) : undefined
        }
      >
        <div className="sona-sheet-body" data-lg-no-drag="">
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
                <em>“save this to my notebook”</em> — Sona formats clean headings, comparisons,
                and code blocks straight into Notion, and quizzes you from your notes.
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
                  placeholder="Search your shared Notion pages..."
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
                  No shared pages found. Click <strong>Re-authorize</strong> below to grant Sona
                  access to the pages you want to use.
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
                <Button size="sm" onClick={() => void handleConnect()} loading={connecting}>
                  Re-authorize pages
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
            <div className="sona-notion-viewer">
              <div className="sona-notion-page-bar">
                <div className="sona-notion-page-bar-title" title={linkedPageTitle}>
                  {linkedPageTitle || "Linked Page"}
                </div>
                <div className="sona-notion-page-bar-actions">
                  <Button
                    size="sm"
                    icon={<RefreshIcon />}
                    aria-label="Refresh Notion page"
                    loading={contentLoading}
                    onClick={() => void loadContent()}
                  />
                  {linkedPageUrl ? (
                    <Button
                      size="sm"
                      icon={<ExternalLinkIcon />}
                      onClick={() => window.open(linkedPageUrl, "_blank", "noopener,noreferrer")}
                    >
                      Open
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="sona-notion-voice-tip">
                Say <strong>“save this to my notebook”</strong> to add structured notes, or{" "}
                <strong>“quiz me on my notes”</strong> for Active Recall.
              </div>

              {contentLoading && (!liveBlocks || liveBlocks.length === 0) ? (
                <div className="sona-transcript-empty">Syncing notes from Notion...</div>
              ) : !liveBlocks || liveBlocks.length === 0 ? (
                <div className="sona-transcript-empty">
                  This Notion page is empty so far. Talk with {roleName} and say{" "}
                  <em>“write this down in my notebook”</em> — your notes will appear here live.
                </div>
              ) : (
                <div className="sona-notion-blocks">
                  {liveBlocks.map((block) => {
                    const isFresh = recentSet.has(block.id);
                    return (
                      <div
                        key={block.id}
                        className={`sona-notion-block sona-notion-block--${block.type}`}
                        data-fresh={isFresh ? "true" : "false"}
                      >
                        {block.type === "heading_1" ? (
                          <h3>{block.text}</h3>
                        ) : block.type === "heading_2" ? (
                          <h4>{block.text}</h4>
                        ) : block.type === "heading_3" ? (
                          <h5>{block.text}</h5>
                        ) : block.type === "callout" ? (
                          <div className="sona-notion-callout">
                            <span aria-hidden="true">{block.icon || "💡"}</span>
                            <p>{block.text}</p>
                          </div>
                        ) : block.type === "bulleted_list_item" ||
                          block.type === "numbered_list_item" ? (
                          <div className="sona-notion-bullet">
                            <span className="sona-notion-dot" aria-hidden="true">
                              •
                            </span>
                            <span>{block.text}</span>
                          </div>
                        ) : block.type === "code" ? (
                          <div className="sona-notion-code">
                            {block.language ? (
                              <span className="sona-notion-code-lang">{block.language}</span>
                            ) : null}
                            <pre>
                              <code>{block.text}</code>
                            </pre>
                          </div>
                        ) : block.type === "table" && block.rows && block.rows.length > 0 ? (
                          <div className="sona-notion-table-wrap">
                            <table className="sona-notion-table">
                              <tbody>
                                {block.rows.map((row, rIdx) => (
                                  <tr key={rIdx} data-header={rIdx === 0 && block.has_column_header ? "true" : "false"}>
                                    {row.map((cell, cIdx) =>
                                      rIdx === 0 && block.has_column_header ? (
                                        <th key={cIdx}>{cell}</th>
                                      ) : (
                                        <td key={cIdx}>{cell}</td>
                                      )
                                    )}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : block.type === "divider" ? (
                          <hr className="sona-notion-divider" />
                        ) : (
                          <p>{block.text}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="sona-transcript-spacer" aria-hidden="true" />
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
