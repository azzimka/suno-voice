import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Dialog, SidebarInset, SidebarProvider } from "glisse";
import { AmbientBackdrop } from "./components/AmbientBackdrop";
import { ChatSidebar } from "./components/ChatSidebar";
import { GlassTooltipLayer } from "./components/GlassTooltipLayer";
import { MemorySheet } from "./components/MemorySheet";
import { RoleSetupModal } from "./components/RoleSetupModal";
import { TranscriptSheet } from "./components/TranscriptSheet";
import { VoiceStage } from "./components/VoiceStage";
import { api } from "./lib/api";
import { VoiceAudioCapture } from "./lib/audioCapture";
import { GaplessAudioPlayer } from "./lib/audioPlayer";
import { LiveSpeechPreview } from "./lib/speechPreview";
import { VoiceSocketClient } from "./lib/voiceSocket";
import type {
  AppMeta,
  ChatMemory,
  ChatMessage,
  ChatPayload,
  ChatSession,
  VoiceStatus,
} from "./types/voice";

const DEFAULT_META: AppMeta = {
  voices: [
    { id: "troy", label: "Troy", gender: "Male", style: "Clear, balanced, conversational" },
    { id: "daniel", label: "Daniel", gender: "Male", style: "Calm, thoughtful, steady" },
    { id: "austin", label: "Austin", gender: "Male", style: "Warm, direct, energetic" },
    { id: "hannah", label: "Hannah", gender: "Female", style: "Natural, articulate, warm" },
    { id: "diana", label: "Diana", gender: "Female", style: "Crisp, confident, poised" },
    { id: "autumn", label: "Autumn", gender: "Female", style: "Soft, expressive, friendly" },
  ],
  models: [
    { id: "openai/gpt-oss-120b", label: "GPT-4", note: "Deepest reasoning & nuance" },
    { id: "qwen/qwen3.8-27b", label: "Qwen 3.8", note: "Ultra-fast & crisp dialogue" },
  ],
  icons: ["spark", "compass", "prism", "orbit", "shield", "wave"],
};

export default function App() {
  const [meta, setMeta] = useState<AppMeta>(DEFAULT_META);
  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<ChatMemory[]>([]);

  // Voice & UI toggles
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [connected, setConnected] = useState(false);
  const [micMuted, setMicMuted] = useState(true);
  const [showAiSubtitles, setShowAiSubtitles] = useState(true);
  const [showUserTranscript, setShowUserTranscript] = useState(true);

  // Word-by-word captions & user transcript states
  const [aiSubtitleWords, setAiSubtitleWords] = useState<string[]>([]);
  const [aiSubtitleRevealedCount, setAiSubtitleRevealedCount] = useState(0);
  const [aiSubtitlePrev, setAiSubtitlePrev] = useState("");
  const [userInterimText, setUserInterimText] = useState("");
  const [userFinalText, setUserFinalText] = useState("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Overlays
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingChat, setEditingChat] = useState<ChatSession | null>(null);
  const [savingRole, setSavingRole] = useState(false);
  const [loadingVoiceId, setLoadingVoiceId] = useState<string | null>(null);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [chatToDelete, setChatToDelete] = useState<ChatSession | null>(null);

  // Imperative audio / WS engines (kept in refs to prevent re-renders)
  const playerRef = useRef<GaplessAudioPlayer | null>(null);
  const captureRef = useRef<VoiceAudioCapture | null>(null);
  const speechPreviewRef = useRef<LiveSpeechPreview | null>(null);
  const socketRef = useRef<VoiceSocketClient | null>(null);
  const activeTurnRef = useRef<string>("");
  const previewSeqRef = useRef(0);
  const voiceCacheRef = useRef<Map<string, ArrayBuffer>>(new Map());

  // Interim live Whisper STT tracking (prevents overlapping requests & stale updates)
  const interimInFlightRef = useRef(false);
  const interimAbortRef = useRef<AbortController | null>(null);
  const utteranceGenRef = useRef(0);
  const showUserTranscriptRef = useRef(showUserTranscript);
  showUserTranscriptRef.current = showUserTranscript;

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;

  // Keep large glass panels on fast GPU frost/rim mode (prevents Chromium's 6-pass SVG
  // displacement filter from re-running at 60-120fps over the live WebGL shader);
  // optical bending stays enabled selectively on the hero Sona Orb lens.
  useEffect(() => {
    document.documentElement.setAttribute("data-glisse-refraction", "off");
  }, []);

  // Update document title dynamically
  useEffect(() => {
    document.title = activeChat ? `${activeChat.role_name} | Sona` : "Sona — Live Voice AI";
  }, [activeChat]);

  // Bootstrap metadata and chat list
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const [m, list] = await Promise.all([api.getMeta(), api.listChats()]);
        if (!mounted) return;
        setMeta(m);
        setChats(list);
        if (list.length > 0) {
          setActiveChatId(list[0].id);
        }
      } catch (err) {
        if (mounted) {
          setErrorBanner(err instanceof Error ? err.message : "Failed to connect to Sona backend.");
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Initialize GaplessAudioPlayer, SpeechPreview, and AudioCapture once
  useEffect(() => {
    const player = new GaplessAudioPlayer({
      onSubtitleProgress: ({ words, revealedCount, previousText }) => {
        setAiSubtitleWords(words);
        setAiSubtitleRevealedCount(revealedCount);
        setAiSubtitlePrev(previousText);
      },
      onPlaybackStart: () => {
        setStatus("speaking");
        captureRef.current?.setAiSpeaking(true);
      },
      onPlaybackIdle: () => {
        captureRef.current?.setAiSpeaking(false);
        setStatus((prev) => (prev === "speaking" ? "idle" : prev));
      },
    });
    playerRef.current = player;

    const preview = new LiveSpeechPreview((interim) => {
      if (interim) {
        setUserInterimText((prev) => (interim.length >= prev.length ? interim : prev));
      }
    });
    speechPreviewRef.current = preview;

    const capture = new VoiceAudioCapture({
      onSpeechStart: () => {
        utteranceGenRef.current += 1;
        interimAbortRef.current?.abort();
        interimInFlightRef.current = false;

        if (playerRef.current?.isPlaying()) {
          playerRef.current.stopAll();
          captureRef.current?.setAiSpeaking(false);
          socketRef.current?.sendInterrupt();
        }
        speechPreviewRef.current?.clearBuffer();
        setUserInterimText("");
        setStatus("listening");
      },
      onInterimAudio: (liveBlob) => {
        // Real-time word-by-word Groq Whisper preview while user speaks (works in ALL browsers)
        if (!showUserTranscriptRef.current || interimInFlightRef.current) return;
        const gen = utteranceGenRef.current;
        interimInFlightRef.current = true;
        const controller = new AbortController();
        interimAbortRef.current = controller;

        void api
          .transcribeLive(liveBlob, controller.signal)
          .then((partial) => {
            if (gen === utteranceGenRef.current && partial) {
              setUserInterimText(partial);
            }
          })
          .catch(() => {
            // Aborted or transient network hiccup
          })
          .finally(() => {
            if (interimAbortRef.current === controller) {
              interimAbortRef.current = null;
            }
            interimInFlightRef.current = false;
          });
      },
      onUtteranceReady: (blob) => {
        utteranceGenRef.current += 1;
        interimAbortRef.current?.abort();
        interimInFlightRef.current = false;
        setStatus("transcribing");
        void socketRef.current?.sendAudio(blob);
      },
      onError: (msg) => {
        setErrorBanner(msg);
      },
    });
    captureRef.current = capture;

    return () => {
      interimAbortRef.current?.abort();
      preview.stop();
      capture.dispose();
      player.dispose();
    };
  }, []);

  // Sync browser SpeechPreview with micMuted & showUserTranscript
  useEffect(() => {
    if (!micMuted && showUserTranscript && activeChatId) {
      speechPreviewRef.current?.start();
    } else {
      speechPreviewRef.current?.stop();
    }
  }, [micMuted, showUserTranscript, activeChatId]);

  // Load active chat data & connect persistent WebSocket
  useEffect(() => {
    socketRef.current?.close();
    socketRef.current = null;
    playerRef.current?.stopAll();
    playerRef.current?.resetSubtitles();
    setAiSubtitleWords([]);
    setAiSubtitleRevealedCount(0);
    setAiSubtitlePrev("");
    setUserInterimText("");
    setUserFinalText("");
    setStatus("idle");
    setConnected(false);

    if (!activeChatId) {
      setMessages([]);
      setMemories([]);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const data = await api.getChat(activeChatId);
        if (cancelled) return;
        setMessages(data.messages);
        setMemories(data.memories);
        const lastAssistant = [...data.messages].reverse().find((m) => m.role === "assistant");
        if (lastAssistant) {
          const words = lastAssistant.content.trim().split(/\s+/).filter(Boolean);
          setAiSubtitleWords(words);
          setAiSubtitleRevealedCount(words.length);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorBanner(err instanceof Error ? err.message : "Failed to load conversation.");
        }
      }
    })();

    const ws = new VoiceSocketClient(activeChatId, {
      onOpen: () => setConnected(true),
      onClose: () => setConnected(false),
      onState: (nextStatus, turnId) => {
        if (turnId) activeTurnRef.current = turnId;
        if (nextStatus === "idle" && playerRef.current?.isPlaying()) {
          return;
        }
        setStatus(nextStatus);
      },
      onUserTranscriptFinal: (turnId, text) => {
        activeTurnRef.current = turnId;
        setUserFinalText(text);
        setUserInterimText("");
        speechPreviewRef.current?.clearBuffer();
        playerRef.current?.resetSubtitles();
        setAiSubtitleWords([]);
        setAiSubtitleRevealedCount(0);
        setAiSubtitlePrev("");
        setMessages((prev) => [
          ...prev,
          {
            id: `u-${turnId}`,
            chat_id: activeChatId,
            role: "user",
            content: text,
            created_at: new Date().toISOString(),
          },
        ]);
      },
      onAiTextDelta: (_turnId, _delta) => {
        // Subtitles reveal smoothly word-by-word locked to the Web Audio clock
      },
      onAudioChunk: (turnId, _seq, text, wavBuffer) => {
        if (activeTurnRef.current && turnId !== activeTurnRef.current) return;
        playerRef.current?.enqueue(text, wavBuffer);
      },
      onTurnComplete: (turnId, fullText) => {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${turnId}`,
            chat_id: activeChatId,
            role: "assistant",
            content: fullText,
            created_at: new Date().toISOString(),
          },
        ]);
      },
      onMemoryUpdated: (updated) => {
        setMemories(updated);
        setChats((prev) =>
          prev.map((c) => (c.id === activeChatId ? { ...c, memory_count: updated.length } : c))
        );
      },
      onError: (msg) => {
        setErrorBanner(msg);
      },
    });
    socketRef.current = ws;

    return () => {
      cancelled = true;
      ws.close();
    };
  }, [activeChatId]);

  const handleToggleMic = useCallback(async () => {
    playerRef.current?.ensureContext();
    const nextMuted = !micMuted;
    const ok = await captureRef.current?.setMuted(nextMuted);
    if (ok) {
      setMicMuted(nextMuted);
      if (nextMuted) {
        interimAbortRef.current?.abort();
        setUserInterimText("");
        if (status === "listening") setStatus("idle");
      }
    }
  }, [micMuted, status]);

  const handleInterrupt = useCallback(() => {
    playerRef.current?.stopAll();
    captureRef.current?.setAiSpeaking(false);
    socketRef.current?.sendInterrupt();
    setStatus("idle");
  }, []);

  const handleSendText = useCallback((text: string) => {
    playerRef.current?.ensureContext();
    playerRef.current?.stopAll();
    socketRef.current?.sendText(text);
  }, []);

  // Global keyboard shortcuts (ignored when focused in text inputs or modals)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (roleModalOpen || memoryOpen || transcriptOpen || chatToDelete) return;
      if (isTypingTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === "m" && !e.repeat) {
        e.preventDefault();
        void handleToggleMic();
      } else if (key === "c" && !e.repeat) {
        e.preventDefault();
        setShowAiSubtitles((v) => !v);
      } else if (key === "t" && !e.repeat) {
        e.preventDefault();
        setShowUserTranscript((v) => !v);
      } else if (e.key === "Escape") {
        handleInterrupt();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    roleModalOpen,
    memoryOpen,
    transcriptOpen,
    chatToDelete,
    handleToggleMic,
    handleInterrupt,
  ]);

  // Persona Create / Update
  const handleSaveRole = async (payload: ChatPayload) => {
    setSavingRole(true);
    try {
      if (editingChat) {
        const updated = await api.updateChat(editingChat.id, payload);
        setChats((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      } else {
        const created = await api.createChat(payload);
        setChats((prev) => [created, ...prev]);
        setActiveChatId(created.id);
      }
      setRoleModalOpen(false);
      setEditingChat(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Could not save persona.");
    } finally {
      setSavingRole(false);
    }
  };

  const handleStopPreviewVoice = useCallback(() => {
    previewSeqRef.current += 1;
    playerRef.current?.stopAll();
    setLoadingVoiceId(null);
    setPlayingVoiceId(null);
  }, []);

  const handleTogglePreviewVoice = useCallback(
    async (voiceId: string) => {
      if (playingVoiceId === voiceId || loadingVoiceId === voiceId) {
        handleStopPreviewVoice();
        return;
      }

      const seq = ++previewSeqRef.current;
      playerRef.current?.stopAll();
      setPlayingVoiceId(null);

      try {
        let wav = voiceCacheRef.current.get(voiceId);
        if (!wav) {
          setLoadingVoiceId(voiceId);
          wav = await api.previewVoice(voiceId);
          voiceCacheRef.current.set(voiceId, wav);
        }
        if (seq !== previewSeqRef.current) return;

        setLoadingVoiceId(null);
        setPlayingVoiceId(voiceId);
        await playerRef.current?.playOneShot(wav, () => {
          if (seq === previewSeqRef.current) {
            setPlayingVoiceId(null);
          }
        });
      } catch (err) {
        if (seq === previewSeqRef.current) {
          setLoadingVoiceId(null);
          setPlayingVoiceId(null);
          setErrorBanner(err instanceof Error ? err.message : "Voice preview failed.");
        }
      }
    },
    [playingVoiceId, loadingVoiceId, handleStopPreviewVoice]
  );

  const handleConfirmDeleteChat = async () => {
    if (!chatToDelete) return;
    const targetId = chatToDelete.id;
    try {
      await api.deleteChat(targetId);
      setChats((prev) => {
        const next = prev.filter((c) => c.id !== targetId);
        if (activeChatId === targetId) {
          setActiveChatId(next[0]?.id ?? null);
        }
        return next;
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Could not delete chat.");
    } finally {
      setChatToDelete(null);
    }
  };

  const getMicLevel = useCallback(() => captureRef.current?.getInputLevel() ?? 0, []);
  const getAiLevel = useCallback(() => playerRef.current?.getOutputLevel() ?? 0, []);

  return (
    <div className="sona-shell">
      <AmbientBackdrop />

      <div className="sona-layout">
        <SidebarProvider defaultOpen>
          <ChatSidebar
            chats={chats}
            activeChatId={activeChatId}
            onSelectChat={(id) => setActiveChatId(id)}
            onNewChat={() => {
              setEditingChat(null);
              setRoleModalOpen(true);
            }}
            onRequestDeleteChat={(c) => setChatToDelete(c)}
          />

          <SidebarInset style={{ height: "100%", overflow: "hidden" }}>
            <VoiceStage
              chat={activeChat}
              status={status}
              connected={connected}
              micMuted={micMuted}
              showAiSubtitles={showAiSubtitles}
              showUserTranscript={showUserTranscript}
              aiSubtitleWords={aiSubtitleWords}
              aiSubtitleRevealedCount={aiSubtitleRevealedCount}
              aiSubtitlePrev={aiSubtitlePrev}
              userInterimText={userInterimText}
              userFinalText={userFinalText}
              memoryCount={memories.length}
              errorBanner={errorBanner}
              getMicLevel={getMicLevel}
              getAiLevel={getAiLevel}
              onCreateChat={() => {
                setEditingChat(null);
                setRoleModalOpen(true);
              }}
              onEditRole={() => {
                if (activeChat) {
                  setEditingChat(activeChat);
                  setRoleModalOpen(true);
                }
              }}
              onOpenMemory={() => setMemoryOpen(true)}
              onOpenTranscript={() => setTranscriptOpen(true)}
              onToggleMic={() => void handleToggleMic()}
              onToggleSubtitles={() => setShowAiSubtitles((v) => !v)}
              onToggleUserTranscript={() => setShowUserTranscript((v) => !v)}
              onInterrupt={handleInterrupt}
              onSendText={handleSendText}
              onDismissError={() => setErrorBanner(null)}
            />
          </SidebarInset>
        </SidebarProvider>
      </div>

      <RoleSetupModal
        open={roleModalOpen}
        onOpenChange={(open) => {
          setRoleModalOpen(open);
          if (!open) setEditingChat(null);
        }}
        meta={meta}
        editingChat={editingChat}
        saving={savingRole}
        loadingVoiceId={loadingVoiceId}
        playingVoiceId={playingVoiceId}
        onTogglePreviewVoice={(v) => void handleTogglePreviewVoice(v)}
        onStopPreviewVoice={handleStopPreviewVoice}
        onSubmit={handleSaveRole}
      />

      {activeChat ? (
        <>
          <MemorySheet
            open={memoryOpen}
            onOpenChange={setMemoryOpen}
            roleName={activeChat.role_name}
            memories={memories}
            onAddMemory={async (cat, fact) => {
              const created = await api.addMemory(activeChat.id, cat, fact);
              setMemories((prev) => [created, ...prev]);
              setChats((prev) =>
                prev.map((c) =>
                  c.id === activeChat.id ? { ...c, memory_count: (c.memory_count ?? 0) + 1 } : c
                )
              );
            }}
            onDeleteMemory={async (memId) => {
              await api.deleteMemory(memId);
              setMemories((prev) => prev.filter((m) => m.id !== memId));
              setChats((prev) =>
                prev.map((c) =>
                  c.id === activeChat.id
                    ? { ...c, memory_count: Math.max(0, (c.memory_count ?? 1) - 1) }
                    : c
                )
              );
            }}
            onClearMemories={async () => {
              await api.clearMemories(activeChat.id);
              setMemories([]);
              setChats((prev) =>
                prev.map((c) => (c.id === activeChat.id ? { ...c, memory_count: 0 } : c))
              );
            }}
          />

          <TranscriptSheet
            open={transcriptOpen}
            onOpenChange={setTranscriptOpen}
            roleName={activeChat.role_name}
            messages={messages}
            onClearHistory={async () => {
              await api.clearMessages(activeChat.id);
              setMessages([]);
              setAiSubtitleWords([]);
              setAiSubtitleRevealedCount(0);
              setAiSubtitlePrev("");
              setUserFinalText("");
            }}
          />
        </>
      ) : null}

      <Dialog
        open={Boolean(chatToDelete)}
        onOpenChange={(open) => {
          if (!open) setChatToDelete(null);
        }}
        title={chatToDelete ? `Delete “${chatToDelete.role_name}”?` : "Delete chat?"}
        description="This removes the persona, conversation history, and saved memory for this chat."
        actions={
          <>
            <Button onClick={() => setChatToDelete(null)}>Cancel</Button>
            <Button destructive onClick={() => void handleConfirmDeleteChat()}>
              Delete
            </Button>
          </>
        }
      />

      <GlassTooltipLayer />
    </div>
  );
}
