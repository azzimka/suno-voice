import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Dialog, SidebarInset, SidebarProvider, Spinner } from "glisse";
import { AmbientBackdrop } from "./components/AmbientBackdrop";
import { AuthScreen } from "./components/AuthScreen";
import { ChatSidebar } from "./components/ChatSidebar";
import { GlassTooltipLayer } from "./components/GlassTooltipLayer";
import { MemorySheet } from "./components/MemorySheet";
import { NotionSheet } from "./components/NotionSheet";
import { RoleSetupModal } from "./components/RoleSetupModal";
import { TranscriptSheet } from "./components/TranscriptSheet";
import { VoiceStage } from "./components/VoiceStage";
import { api } from "./lib/api";
import { VoiceAudioCapture } from "./lib/audioCapture";
import { GaplessAudioPlayer } from "./lib/audioPlayer";
import {
  isFirebaseAuthConfigured,
  signInWithGoogle,
  signOutUser,
  subscribeAuthState,
  type AuthUser,
} from "./lib/firebase";
import { createTurnId, VoiceSocketClient } from "./lib/voiceSocket";
import type {
  AppMeta,
  ChatMemory,
  ChatMessage,
  ChatPayload,
  ChatSession,
  NotionBlock,
  NotionPageSummary,
  NotionStatus,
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
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isFirebaseAuthConfigured);
  const [chatsLoading, setChatsLoading] = useState<boolean>(true);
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
  const [awaitingAiReply, setAwaitingAiReply] = useState(false);
  const [userCommittedText, setUserCommittedText] = useState("");
  const [userInterimText, setUserInterimText] = useState("");
  const [userFinalText, setUserFinalText] = useState("");
  const [previousUserText, setPreviousUserText] = useState("");
  const [voiceInputPhase, setVoiceInputPhase] = useState<"listening" | "transcribing" | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Overlays
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingChat, setEditingChat] = useState<ChatSession | null>(null);
  const [savingRole, setSavingRole] = useState(false);
  const [loadingVoiceId, setLoadingVoiceId] = useState<string | null>(null);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [notionOpen, setNotionOpen] = useState(false);
  const [notionStatus, setNotionStatus] = useState<NotionStatus | null>(null);
  const [notionBlocks, setNotionBlocks] = useState<NotionBlock[] | null>(null);
  const [notionRecentBlockIds, setNotionRecentBlockIds] = useState<string[]>([]);
  const [notionToast, setNotionToast] = useState<string | null>(null);
  const notionToastTimerRef = useRef<number | null>(null);
  const [chatToDelete, setChatToDelete] = useState<ChatSession | null>(null);

  // Imperative audio / WS engines (kept in refs to prevent re-renders)
  const playerRef = useRef<GaplessAudioPlayer | null>(null);
  const captureRef = useRef<VoiceAudioCapture | null>(null);
  const micToggleInProgressRef = useRef(false);
  const socketRef = useRef<VoiceSocketClient | null>(null);
  const activeTurnRef = useRef<string | null>(null);
  const voiceInputRef = useRef<{ id: string; phase: "listening" | "transcribing" } | null>(null);
  const confirmedCaptionRef = useRef("");
  const previewSeqRef = useRef(0);
  const voiceCacheRef = useRef<Map<string, ArrayBuffer>>(new Map());

  // Interim live Whisper STT tracking (prevents overlapping requests & stale updates)
  const interimAbortRef = useRef<AbortController | null>(null);
  const sttModeRef = useRef<"deepgram" | "groq">("groq");
  const micMutedRef = useRef(micMuted);
  micMutedRef.current = micMuted;
  const showUserTranscriptRef = useRef(showUserTranscript);
  showUserTranscriptRef.current = showUserTranscript;

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;

  // Keep large glass panels on fast GPU frost/rim mode (prevents Chromium's 6-pass SVG
  // displacement filter from re-running at 60-120fps over the live WebGL shader);
  // optical bending stays enabled selectively on the hero Sona Orb lens.
  useEffect(() => {
    document.documentElement.setAttribute("data-glisse-refraction", "off");
  }, []);

  // Handle mobile OAuth redirect return (?notion=connected)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("notion");
    if (!flag) return;
    params.delete("notion");
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", cleanUrl);
    if (flag === "connected") {
      setNotionOpen(true);
    }
  }, []);

  // Update document title dynamically
  useEffect(() => {
    document.title = activeChat ? `${activeChat.role_name} | Sona` : "Sona — Live Voice AI";
  }, [activeChat]);

  // Subscribe to Firebase Google Sign-In state when configured
  useEffect(() => {
    if (!isFirebaseAuthConfigured) {
      setAuthLoading(false);
      return;
    }
    return subscribeAuthState((user) => {
      if (user) {
        setChatsLoading(true);
      } else {
        setChatsLoading(false);
      }
      setAuthUser(user);
      setAuthLoading(false);
    });
  }, []);

  // Bootstrap metadata and chat list (scoped to signed-in user when auth is enabled)
  useEffect(() => {
    if (isFirebaseAuthConfigured && (authLoading || !authUser)) {
      setChats([]);
      setActiveChatId(null);
      setMessages([]);
      setMemories([]);
      if (!authLoading) setChatsLoading(false);
      return;
    }

    let mounted = true;
    setChatsLoading(true);
    void (async () => {
      try {
        const [m, list] = await Promise.all([api.getMeta(), api.listChats()]);
        if (!mounted) return;
        setMeta(m);
        setChats(list);
        setActiveChatId(list.length > 0 ? list[0].id : null);
      } catch (err) {
        if (mounted) {
          setErrorBanner(err instanceof Error ? err.message : "Failed to connect to Sona backend.");
        }
      } finally {
        if (mounted) {
          setChatsLoading(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [authLoading, authUser]);

  const abortInterim = useCallback(() => {
    interimAbortRef.current?.abort();
    interimAbortRef.current = null;
  }, []);

  const clearVoiceInput = useCallback(() => {
    voiceInputRef.current = null;
    abortInterim();
    setUserCommittedText("");
    setUserInterimText("");
    setVoiceInputPhase(null);
  }, [abortInterim]);

  const advanceUserCaption = useCallback(() => {
    if (confirmedCaptionRef.current) {
      setPreviousUserText(confirmedCaptionRef.current);
      confirmedCaptionRef.current = "";
      setUserFinalText("");
    }
  }, []);

  const stopAiAudioOnly = useCallback(() => {
    playerRef.current?.stopAll();
    playerRef.current?.resetSubtitles();
    captureRef.current?.setAiSpeaking(false);
  }, []);

  const resetAiPlayback = useCallback(() => {
    stopAiAudioOnly();
    setAwaitingAiReply(false);
    setAiSubtitleWords([]);
    setAiSubtitleRevealedCount(0);
    setAiSubtitlePrev("");
  }, [stopAiAudioOnly]);

  useEffect(() => {
    const player = new GaplessAudioPlayer({
      onSubtitleProgress: ({ words, revealedCount, previousText }) => {
        setAwaitingAiReply(false);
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
        setAwaitingAiReply(false);
        setStatus((prev) => (prev === "speaking" ? "idle" : prev));
      },
    });
    playerRef.current = player;

    const capture = new VoiceAudioCapture({
      onSpeechStart: () => {
        const socket = socketRef.current;
        if (!socket?.isReady()) return null;

        const interrupted = activeTurnRef.current;
        const id = createTurnId();
        activeTurnRef.current = id;
        voiceInputRef.current = { id, phase: "listening" };
        // Stop AI audio immediately on barge-in, but keep the Clear Glass subtitle card visible
        // until the user finishes speaking and it transitions cleanly into "Thinking...".
        stopAiAudioOnly();
        setAwaitingAiReply(false);
        if (interrupted) socket.sendInterrupt(interrupted);
        abortInterim();
        advanceUserCaption();
        setUserInterimText("");
        setVoiceInputPhase("listening");
        setStatus("listening");
        return id;
      },
      onSpeechCancel: (id) => {
        if (voiceInputRef.current?.id !== id) return;
        activeTurnRef.current = null;
        clearVoiceInput();
        setStatus("idle");
      },
      onInterimAudio: (id, encode) => {
        if (!showUserTranscriptRef.current || interimAbortRef.current) return;
        if (voiceInputRef.current?.id !== id || voiceInputRef.current.phase !== "listening") return;

        const controller = new AbortController();
        interimAbortRef.current = controller;
        void (async () => {
          try {
            const blob = await encode();
            if (controller.signal.aborted) return;
            const text = await api.transcribeLive(blob, controller.signal);
            if (text && !controller.signal.aborted && voiceInputRef.current?.id === id) {
              setUserInterimText(text);
            }
          } catch {
            // A failed preview leaves the final transcription available.
          } finally {
            if (interimAbortRef.current === controller) interimAbortRef.current = null;
          }
        })();
      },
      onUtteranceReady: (id, encode) => {
        if (voiceInputRef.current?.id !== id) return;
        voiceInputRef.current.phase = "transcribing";
        abortInterim();
        setAwaitingAiReply(true);
        setAiSubtitleWords([]);
        setAiSubtitleRevealedCount(0);
        setAiSubtitlePrev("");
        setVoiceInputPhase("transcribing");
        setStatus("transcribing");
        const socket = socketRef.current;
        void (async () => {
          try {
            const blob = await encode();
            if (voiceInputRef.current?.id !== id || socketRef.current !== socket) return;
            if (!socket?.sendAudio(id, blob)) throw new Error("Recording was not sent. Please try again.");
          } catch (error) {
            if (voiceInputRef.current?.id !== id) return;
            activeTurnRef.current = null;
            setAwaitingAiReply(false);
            clearVoiceInput();
            setStatus("idle");
            setErrorBanner(error instanceof Error ? error.message : "Recording could not be sent.");
          }
        })();
      },
      onPcmChunk: (pcm) => {
        socketRef.current?.sendPcmChunk(pcm);
      },
      onStreamFinalize: () => {
        socketRef.current?.sendStreamFinalize();
      },
      onError: (msg) => {
        const recording = voiceInputRef.current;
        if (recording) {
          socketRef.current?.sendInterrupt(recording.id);
          activeTurnRef.current = null;
          setAwaitingAiReply(false);
          clearVoiceInput();
          setStatus("idle");
        }
        setMicMuted(true);
        setErrorBanner(msg);
      },
    });
    captureRef.current = capture;

    return () => {
      abortInterim();
      capture.dispose();
      player.dispose();
    };
  }, [abortInterim, advanceUserCaption, clearVoiceInput, stopAiAudioOnly]);

  // Load active chat data & connect persistent WebSocket.
  useEffect(() => {
    socketRef.current = null;
    activeTurnRef.current = null;
    confirmedCaptionRef.current = "";
    captureRef.current?.cancelCurrentRecording();
    resetAiPlayback();
    clearVoiceInput();
    setUserFinalText("");
    setNotionBlocks(null);
    setNotionRecentBlockIds([]);
    setPreviousUserText("");
    setStatus("idle");
    setConnected(false);
    setMessages([]);
    setMemories([]);

    if (!activeChatId) return;

    let cancelled = false;
    void (async () => {
      try {
        const data = await api.getChat(activeChatId);
        if (cancelled) return;
        const loadedIds = new Set(data.messages.map(({ id }) => id));
        setMessages((current) => [...data.messages, ...current.filter(({ id }) => !loadedIds.has(id))]);
        setMemories(data.memories);
      } catch (err) {
        if (!cancelled) {
          setErrorBanner(err instanceof Error ? err.message : "Failed to load conversation.");
        }
      }
    })();

    const appendMessage = (message: ChatMessage) => {
      setMessages((current) => current.some(({ id }) => id === message.id) ? current : [...current, message]);
    };

    const ws = new VoiceSocketClient(activeChatId, {
      onOpen: (sttMode) => {
        setConnected(true);
        sttModeRef.current = sttMode;
        captureRef.current?.setStreamingMode(sttMode === "deepgram");
        if (sttMode === "deepgram" && !micMutedRef.current) {
          ws.sendStreamStart();
        }
      },
      onClose: () => {
        if (voiceInputRef.current) setErrorBanner("Recording was interrupted by a lost connection. Please try again.");
        activeTurnRef.current = null;
        captureRef.current?.cancelCurrentRecording();
        clearVoiceInput();
        resetAiPlayback();
        setStatus("idle");
        setConnected(false);
      },
      onState: (nextStatus, turnId) => {
        if (!turnId || activeTurnRef.current !== turnId) return;
        if (voiceInputRef.current?.phase === "listening") return;
        if (nextStatus === "idle") {
          if (voiceInputRef.current?.id === turnId) clearVoiceInput();
          if (playerRef.current?.isBusy()) return;
          setAwaitingAiReply(false);
        }
        setStatus(nextStatus);
      },
      onUserTranscriptDelta: (turnId, committed, interim) => {
        if (activeTurnRef.current !== turnId) {
          stopAiAudioOnly();
          setAwaitingAiReply(false);
          advanceUserCaption();
          activeTurnRef.current = turnId;
          voiceInputRef.current = { id: turnId, phase: "listening" };
          setVoiceInputPhase("listening");
          setStatus("listening");
        }
        setUserCommittedText(committed);
        setUserInterimText(interim);
      },
      onUserTranscriptFinal: (turnId, message) => {
        appendMessage(message);
        if (activeTurnRef.current !== turnId) return;
        clearVoiceInput();
        setAwaitingAiReply(true);
        confirmedCaptionRef.current = message.content;
        setUserFinalText(message.content);
      },
      onAudioChunk: (turnId, _seq, text, wavBuffer) => {
        if (activeTurnRef.current === turnId) playerRef.current?.enqueue(text, wavBuffer);
      },
      onTurnComplete: appendMessage,
      onMemoryUpdated: (updated) => {
        setMemories(updated);
        setChats((prev) =>
          prev.map((c) => (c.id === activeChatId ? { ...c, memory_count: updated.length } : c))
        );
      },
      onNotionUpdated: (event) => {
        setNotionBlocks(event.blocks);
        setNotionRecentBlockIds(event.created_block_ids);
        setNotionToast(event.heading);
        if (notionToastTimerRef.current !== null) {
          window.clearTimeout(notionToastTimerRef.current);
        }
        notionToastTimerRef.current = window.setTimeout(() => {
          setNotionToast(null);
          notionToastTimerRef.current = null;
        }, 5500);
      },
      onError: (msg, turnId) => {
        if (turnId && activeTurnRef.current !== turnId) return;
        setAwaitingAiReply(false);
        if (turnId && voiceInputRef.current?.id === turnId) {
          clearVoiceInput();
          setStatus("idle");
        }
        setErrorBanner(msg);
      },
    });
    socketRef.current = ws;

    return () => {
      cancelled = true;
      ws.close();
    };
  }, [activeChatId, advanceUserCaption, clearVoiceInput, resetAiPlayback, stopAiAudioOnly]);

  const handleToggleMic = useCallback(async () => {
    if (micToggleInProgressRef.current) return;
    micToggleInProgressRef.current = true;
    let player = playerRef.current;
    const playCue = async (muted: boolean) => {
      try {
        await player?.playMicrophoneCue(muted);
      } catch {
        // Audio feedback is optional when sound output is unavailable.
      }
    };

    try {
      try {
        player?.ensureContext();
      } catch {
        player = null;
      }
      const nextMuted = !micMuted;
      const ok = await captureRef.current?.setMuted(nextMuted, () => playCue(false));
      if (!ok) return;

      setMicMuted(nextMuted);
      if (nextMuted) {
        if (sttModeRef.current === "deepgram") {
          socketRef.current?.sendStreamStop();
        }
        void playCue(true);
        if (voiceInputRef.current) {
          socketRef.current?.sendInterrupt(voiceInputRef.current.id);
          activeTurnRef.current = null;
          setAwaitingAiReply(false);
          clearVoiceInput();
          setStatus("idle");
        }
      } else if (sttModeRef.current === "deepgram") {
        socketRef.current?.sendStreamStart();
      }
    } finally {
      micToggleInProgressRef.current = false;
    }
  }, [clearVoiceInput, micMuted]);

  const handleInterrupt = useCallback(() => {
    const interrupted = activeTurnRef.current;
    if (interrupted) socketRef.current?.sendInterrupt(interrupted);
    activeTurnRef.current = null;
    captureRef.current?.cancelCurrentRecording();
    if (!micMuted) {
      if (sttModeRef.current === "deepgram") {
        socketRef.current?.sendStreamStop();
      }
      void captureRef.current?.setMuted(true);
      setMicMuted(true);
      try {
        void playerRef.current?.playMicrophoneCue(true);
      } catch {
        // Audio feedback is optional
      }
    }
    clearVoiceInput();
    resetAiPlayback();
    setStatus("idle");
  }, [clearVoiceInput, micMuted, resetAiPlayback]);

  const handleSendText = useCallback((text: string) => {
    const id = createTurnId();
    if (!socketRef.current?.sendText(id, text)) {
      setErrorBanner("Message was not sent. Please try again.");
      return;
    }
    activeTurnRef.current = id;
    playerRef.current?.ensureContext();
    captureRef.current?.cancelCurrentRecording();
    clearVoiceInput();
    resetAiPlayback();
    setAwaitingAiReply(true);
    advanceUserCaption();
    setStatus("thinking");
  }, [advanceUserCaption, clearVoiceInput, resetAiPlayback]);

  // Global keyboard shortcuts (ignored when focused in text inputs or modals)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    };

    const isInteractiveButton = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      return Boolean(target.closest('button, a, [role="button"], [role="menuitem"]'));
    };

    let spaceHoldActive = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (roleModalOpen || memoryOpen || transcriptOpen || notionOpen || chatToDelete) return;
      if (isTypingTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === "Space") {
        if (isInteractiveButton(e.target)) return;
        e.preventDefault();
        if (!e.repeat && micMutedRef.current && !spaceHoldActive) {
          spaceHoldActive = true;
          void handleToggleMic();
        }
        return;
      }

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

    const releaseSpaceHold = () => {
      if (!spaceHoldActive) return;
      spaceHoldActive = false;
      if (!micMutedRef.current) {
        void handleToggleMic();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") releaseSpaceHold();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseSpaceHold);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseSpaceHold);
    };
  }, [
    roleModalOpen,
    memoryOpen,
    transcriptOpen,
    notionOpen,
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

  const handleSelectChat = useCallback((id: string) => setActiveChatId(id), []);
  const handleNewChat = useCallback(() => {
    setEditingChat(null);
    setRoleModalOpen(true);
  }, []);
  const handleEditRole = useCallback(() => {
    if (activeChat) {
      setEditingChat(activeChat);
      setRoleModalOpen(true);
    }
  }, [activeChat]);
  const handleOpenMemory = useCallback(() => setMemoryOpen(true), []);
  const handleOpenTranscript = useCallback(() => setTranscriptOpen(true), []);
  const handleOpenNotion = useCallback(() => {
    setNotionToast(null);
    setNotionOpen(true);
  }, []);
  const handleLinkNotionPage = useCallback(
    async (page: NotionPageSummary | null) => {
      if (!activeChatId) return;
      const updated = await api.updateChat(activeChatId, {
        notion_page_id: page?.id ?? "",
        notion_page_title: page?.title ?? "",
        notion_page_url: page?.url ?? "",
      });
      setChats((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setNotionBlocks(null);
      setNotionRecentBlockIds([]);
    },
    [activeChatId]
  );
  const handleNotionBlocksLoaded = useCallback((blocks: NotionBlock[]) => {
    setNotionBlocks(blocks);
  }, []);
  const handleToggleSubtitles = useCallback(() => setShowAiSubtitles((v) => !v), []);
  const handleToggleUserTranscript = useCallback(() => setShowUserTranscript((v) => !v), []);
  const handleDismissError = useCallback(() => setErrorBanner(null), []);
  const handleRequestDeleteChat = useCallback((c: ChatSession) => setChatToDelete(c), []);
  const handleRoleModalOpenChange = useCallback((open: boolean) => {
    setRoleModalOpen(open);
    if (!open) setEditingChat(null);
  }, []);
  const handlePreviewVoice = useCallback(
    (v: string) => {
      void handleTogglePreviewVoice(v);
    },
    [handleTogglePreviewVoice]
  );

  const handleAddMemory = useCallback(
    async (cat: string, fact: string) => {
      if (!activeChatId) return;
      const created = await api.addMemory(activeChatId, cat, fact);
      setMemories((prev) => [created, ...prev]);
      setChats((prev) =>
        prev.map((c) =>
          c.id === activeChatId ? { ...c, memory_count: (c.memory_count ?? 0) + 1 } : c
        )
      );
    },
    [activeChatId]
  );

  const handleDeleteMemory = useCallback(
    async (memId: string) => {
      if (!activeChatId) return;
      await api.deleteMemory(memId);
      setMemories((prev) => prev.filter((m) => m.id !== memId));
      setChats((prev) =>
        prev.map((c) =>
          c.id === activeChatId
            ? { ...c, memory_count: Math.max(0, (c.memory_count ?? 1) - 1) }
            : c
        )
      );
    },
    [activeChatId]
  );

  const handleClearMemories = useCallback(async () => {
    if (!activeChatId) return;
    await api.clearMemories(activeChatId);
    setMemories([]);
    setChats((prev) =>
      prev.map((c) => (c.id === activeChatId ? { ...c, memory_count: 0 } : c))
    );
  }, [activeChatId]);

  const handleClearHistory = useCallback(async () => {
    if (!activeChatId) return;
    await api.clearMessages(activeChatId);
    setMessages([]);
    setAiSubtitleWords([]);
    setAiSubtitleRevealedCount(0);
    setAiSubtitlePrev("");
    setUserFinalText("");
  }, [activeChatId]);

  const handleSignOut = useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
    captureRef.current?.cancelCurrentRecording();
    resetAiPlayback();
    clearVoiceInput();
    setMicMuted(true);
    setChats([]);
    setActiveChatId(null);
    setMessages([]);
    setMemories([]);
    void signOutUser();
  }, [clearVoiceInput, resetAiPlayback]);

  const anyOverlayOpen =
    roleModalOpen || memoryOpen || transcriptOpen || notionOpen || Boolean(chatToDelete);

  const isBooting =
    authLoading || ((!isFirebaseAuthConfigured || Boolean(authUser)) && chatsLoading);

  if (isBooting) {
    return (
      <div className="sona-shell">
        <AmbientBackdrop />
        <main className="sona-launch-screen" aria-label="Loading Sona">
          <Spinner size="lg" aria-label="Loading" />
        </main>
        <span className="sona-app-version" aria-hidden="true">
          v{__APP_VERSION__}
        </span>
      </div>
    );
  }

  if (isFirebaseAuthConfigured && !authUser) {
    return (
      <div className="sona-shell">
        <AmbientBackdrop />
        <div className="sona-layout sona-fade-in">
          <AuthScreen loading={false} onSignInGoogle={signInWithGoogle} />
        </div>
        <span className="sona-app-version" aria-hidden="true">
          v{__APP_VERSION__}
        </span>
      </div>
    );
  }

  const defaultSidebarOpen =
    typeof window !== "undefined" ? window.innerWidth >= 768 : true;

  return (
    <div className="sona-shell">
      <AmbientBackdrop paused={anyOverlayOpen} />

      <div className="sona-layout sona-fade-in">
        <SidebarProvider defaultOpen={defaultSidebarOpen}>
          <ChatSidebar
            chats={chats}
            activeChatId={activeChatId}
            user={authUser}
            onSelectChat={handleSelectChat}
            onNewChat={handleNewChat}
            onRequestDeleteChat={handleRequestDeleteChat}
            onSignOut={authUser ? handleSignOut : undefined}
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
              awaitingAiReply={awaitingAiReply}
              userCommittedText={userCommittedText}
              userInterimText={userInterimText}
              userFinalText={userFinalText}
              previousUserText={previousUserText}
              voiceInputPhase={voiceInputPhase}
              memoryCount={memories.length}
              notionLinkedTitle={activeChat?.notion_page_title || ""}
              notionToast={notionToast}
              overlayOpen={anyOverlayOpen}
              errorBanner={errorBanner}
              getMicLevel={getMicLevel}
              getAiLevel={getAiLevel}
              onCreateChat={handleNewChat}
              onEditRole={handleEditRole}
              onOpenNotion={handleOpenNotion}
              onOpenMemory={handleOpenMemory}
              onOpenTranscript={handleOpenTranscript}
              onToggleMic={handleToggleMic}
              onToggleSubtitles={handleToggleSubtitles}
              onToggleUserTranscript={handleToggleUserTranscript}
              onInterrupt={handleInterrupt}
              onSendText={handleSendText}
              onDismissError={handleDismissError}
            />
          </SidebarInset>
        </SidebarProvider>
      </div>

      <RoleSetupModal
        open={roleModalOpen}
        onOpenChange={handleRoleModalOpenChange}
        meta={meta}
        editingChat={editingChat}
        saving={savingRole}
        loadingVoiceId={loadingVoiceId}
        playingVoiceId={playingVoiceId}
        onTogglePreviewVoice={handlePreviewVoice}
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
            onAddMemory={handleAddMemory}
            onDeleteMemory={handleDeleteMemory}
            onClearMemories={handleClearMemories}
          />

          <TranscriptSheet
            open={transcriptOpen}
            onOpenChange={setTranscriptOpen}
            roleName={activeChat.role_name}
            messages={messages}
            onClearHistory={handleClearHistory}
          />

          <NotionSheet
            open={notionOpen}
            onOpenChange={setNotionOpen}
            chatId={activeChat.id}
            roleName={activeChat.role_name}
            linkedPageId={activeChat.notion_page_id || ""}
            linkedPageTitle={activeChat.notion_page_title || ""}
            linkedPageUrl={activeChat.notion_page_url || ""}
            notionStatus={notionStatus}
            liveBlocks={notionBlocks}
            recentBlockIds={notionRecentBlockIds}
            onStatusChange={setNotionStatus}
            onLinkPage={handleLinkNotionPage}
            onBlocksLoaded={handleNotionBlocksLoaded}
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
