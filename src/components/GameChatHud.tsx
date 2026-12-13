import { FormEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Send, Smile } from 'lucide-react';

export interface HudChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

interface GameChatHudProps {
  isOpen: boolean;
  isAllowedInWorld: boolean;
  messages: HudChatMessage[];
  mutedUntil: number;
  onSendMessage: (text: string) => void;
  onClose: () => void;
}

const QUICK_EMOJIS = [
  '👀',
  '💀',
  '🔥',
  '😂',
  '😭',
  '😎',
  '🗿',
  '🤡',
  '🥶',
  '😈',
  '👍',
  '❤️',
  '🎉',
  '🤝',
  '✨',
  '🙏',
  '⚡',
  '🫡',
  '😳',
  '🫣',
];

const INACTIVITY_AUTO_HIDE_MS = 5000;
const IDLE_MESSAGE_LIFETIME_MS = 8500;

function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function getPlayerTagColor(senderId: string): string {
  let hash = 0;
  for (let i = 0; i < senderId.length; i++) {
    hash = (hash * 31 + senderId.charCodeAt(i)) | 0;
  }
  const palette = ['#7dd3fc', '#fda4af', '#a7f3d0', '#fde047', '#c4b5fd', '#fdba74'];
  return palette[Math.abs(hash) % palette.length];
}

export function GameChatHud({
  isOpen,
  isAllowedInWorld,
  messages,
  mutedUntil,
  onSendMessage,
  onClose,
}: GameChatHudProps) {
  const [draft, setDraft] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const idleTimerRef = useRef<number | null>(null);

  const resetInactivityTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (!isOpen) return;
    idleTimerRef.current = window.setTimeout(() => {
      setShowEmojiPicker(false);
      onClose();
    }, INACTIVITY_AUTO_HIDE_MS);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setShowEmojiPicker(false);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      return;
    }

    resetInactivityTimer();
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [isOpen, resetInactivityTimer]);

  // Keep a smooth clock tick while muted OR while recent floating messages are fading out
  useEffect(() => {
    if (!isAllowedInWorld) return;
    const hasRecentFloating = messages.some((m) => Date.now() - m.timestamp < IDLE_MESSAGE_LIFETIME_MS);
    const isMuted = mutedUntil > Date.now();
    if (!hasRecentFloating && !isMuted) return;

    const interval = window.setInterval(() => {
      setNowTick(Date.now());
    }, 250);
    return () => window.clearInterval(interval);
  }, [isAllowedInWorld, messages, mutedUntil, nowTick]);

  // Auto-scroll to latest message
  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [messages, isOpen]);

  if (!isAllowedInWorld) return null;

  const muteRemainingSec = Math.max(0, Math.ceil((mutedUntil - nowTick) / 1000));
  const isMuted = muteRemainingSec > 0;

  const visibleMessages = isOpen
    ? messages
    : messages.filter((m) => nowTick - m.timestamp < IDLE_MESSAGE_LIFETIME_MS).slice(-8);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    resetInactivityTimer();
    if (isMuted) return;
    const trimmed = draft.trim();
    if (trimmed) {
      onSendMessage(trimmed);
      setDraft('');
    }
    setShowEmojiPicker(false);
    onClose();
  };

  const handleEmojiInsert = (emoji: string) => {
    resetInactivityTimer();
    const el = inputRef.current;
    if (!el) {
      setDraft((prev) => (prev + emoji).slice(0, 200));
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const next = (draft.slice(0, start) + emoji + draft.slice(end)).slice(0, 200);
    setDraft(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = Math.min(next.length, start + emoji.length);
      el.setSelectionRange(pos, pos);
    });
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    resetInactivityTimer();
    // Stop WASD/C/H/T from leaking to the 3D controller while typing
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      setShowEmojiPicker(false);
      onClose();
    }
  };

  return (
    <div
      className={`fixed left-4 sm:left-5 bottom-24 z-30 w-[min(470px,calc(100vw-32px))] font-sans transition-opacity duration-200 ${
        isOpen ? 'pointer-events-auto select-text' : 'pointer-events-none select-none'
      }`}
      style={{ fontFamily: "'Minecraft', monospace" }}
    >
      {/* Closed/Idle mode: only recent messages float cleanly on the left */}
      {!isOpen ? (
        visibleMessages.length > 0 && (
          <div className="flex flex-col gap-1 px-1 py-1">
            {visibleMessages.map((msg) => {
              const age = nowTick - msg.timestamp;
              const fadeOpacity =
                age > IDLE_MESSAGE_LIFETIME_MS - 1500
                  ? Math.max(0, (IDLE_MESSAGE_LIFETIME_MS - age) / 1500)
                  : 1;
              return (
                <div
                  key={msg.id}
                  style={{ opacity: fadeOpacity }}
                  className="text-[13px] leading-snug break-words drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] transition-opacity duration-150"
                >
                  {msg.isSystem ? (
                    <span className="text-amber-300 font-medium">{msg.text}</span>
                  ) : (
                    <>
                      <span
                        className="font-semibold"
                        style={{ color: getPlayerTagColor(msg.senderId) }}
                      >
                        {msg.senderName}
                      </span>
                      <span className="text-amber-200/80 text-[11px] mx-1.5 font-mono">
                        | {formatTimestamp(msg.timestamp)}
                      </span>
                      <span className="text-white/95">: {msg.text}</span>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* Open GMod-inspired Chat HUD */
        <div
          className="relative bg-[#262922]/85 border border-white/20 rounded-sm shadow-[0_12px_36px_rgba(0,0,0,0.55)] backdrop-blur-[3px] p-2 text-white"
          onPointerDown={resetInactivityTimer}
        >
          {/* Top compact bar */}
          <div className="flex items-center justify-between px-1 pb-1.5 text-[11px] text-white/75">
            <span className="font-medium tracking-wide uppercase">Chat</span>
            <div className="flex items-center gap-2">
              {isMuted && (
                <span className="px-1.5 py-0.5 rounded-sm bg-rose-600/85 text-white font-semibold tabular-nums">
                  Muted {muteRemainingSec}s
                </span>
              )}
              <span className="text-white/55">Enter send · Esc close</span>
            </div>
          </div>

          {/* Inner dark message history pane with GMod-style scrollbar */}
          <div
            ref={logRef}
            onScroll={resetInactivityTimer}
            className="h-48 overflow-y-auto bg-black/45 border border-white/10 rounded-xs px-2.5 py-2 space-y-1 text-[13px] leading-snug [scrollbar-color:rgba(255,255,255,0.35)_rgba(0,0,0,0.3)] [scrollbar-width:thin]"
          >
            {messages.length === 0 ? (
              <p className="text-white/40 text-xs italic">
                No messages yet. Type &quot;resenha&quot; or 👀 ...
              </p>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className="break-words select-text">
                  {msg.isSystem ? (
                    <span className="text-amber-300 font-medium">{msg.text}</span>
                  ) : (
                    <>
                      <span
                        className="font-semibold"
                        style={{ color: getPlayerTagColor(msg.senderId) }}
                      >
                        {msg.senderName}
                      </span>
                      <span className="text-amber-200/80 text-[11px] mx-1.5 font-mono">
                        | {formatTimestamp(msg.timestamp)}
                      </span>
                      <span className="text-white/95">: {msg.text}</span>
                    </>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Emoji Picker Popover */}
          {showEmojiPicker && (
            <div className="mt-1.5 p-1.5 bg-[#1a1c17]/95 border border-white/20 rounded-xs grid grid-cols-10 gap-1">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleEmojiInsert(emoji)}
                  className="h-7 rounded-xs hover:bg-white/15 flex items-center justify-center text-base transition-colors cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {/* Input Row */}
          <form onSubmit={handleSubmit} className="mt-1.5 flex items-center gap-1.5">
            <div className="flex-1 flex items-center bg-black/55 border border-white/15 rounded-xs px-2 h-8 focus-within:border-white/45">
              <span className="text-xs text-white/65 mr-2 shrink-0 select-none">Say :</span>
              <input
                ref={inputRef}
                type="text"
                maxLength={200}
                disabled={isMuted}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  resetInactivityTimer();
                }}
                onKeyDown={handleInputKeyDown}
                onPaste={resetInactivityTimer}
                placeholder={
                  isMuted
                    ? `Spam detected — wait ${muteRemainingSec}s...`
                    : 'Type a message or paste...'
                }
                className="w-full bg-transparent text-[13px] text-white placeholder:text-white/40 focus:outline-none disabled:opacity-60"
              />
            </div>

            <button
              type="button"
              title="Emojis"
              onClick={() => {
                resetInactivityTimer();
                setShowEmojiPicker((prev) => !prev);
                inputRef.current?.focus();
              }}
              className={`h-8 w-8 shrink-0 flex items-center justify-center rounded-xs border transition-colors cursor-pointer ${
                showEmojiPicker
                  ? 'bg-white/20 border-white/40 text-amber-300'
                  : 'bg-black/45 border-white/15 text-white/80 hover:bg-white/15'
              }`}
            >
              <Smile className="w-4 h-4" />
            </button>

            <button
              type="submit"
              disabled={isMuted}
              title="Send"
              className="h-8 px-2.5 shrink-0 flex items-center justify-center rounded-xs bg-white/15 hover:bg-white/25 disabled:opacity-40 border border-white/15 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
