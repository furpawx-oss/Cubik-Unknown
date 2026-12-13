import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Globe,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
  Trash2,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuthPresence } from '../context/AuthPresenceProvider';
import {
  cleanRoomCode,
  createServerRoom,
  deleteServerRoom,
  fetchServerList,
  findServerByCode,
  getHostClientId,
  PublicServerInfo,
  subscribeFirestoreServers,
  subscribeGlobalDirectory,
  verifyServerPassword,
} from '../network/multiplayerClient';
import {
  canRemoveServer,
  filterServerDirectory,
  mergeServerDirectories,
} from '../network/serverDirectoryLogic';
import { SketchGif, SketchGifName } from './SketchGif';

export interface PasswordPromptRequest {
  code: string;
  server?: PublicServerInfo;
  errorMessage?: string;
}

interface ServerListHudProps {
  isOpen: boolean;
  playerName: string;
  initialRoomCode?: string | null;
  promptPassword?: PasswordPromptRequest | null;
  onClearPromptPassword?: () => void;
  onPlayerNameChange: (name: string) => void;
  onPlayerNameCommit?: (name: string) => void;
  onBackToMenu: () => void;
  onJoinServer: (server: PublicServerInfo, password?: string, isHost?: boolean) => void;
  onJoinByCode: (code: string, password?: string) => void;
}

type ServerFilter = 'all' | 'public' | 'private';

const FILTER_ITEMS: { id: ServerFilter; gif: SketchGifName; title: string; heightClass: string }[] = [
  { id: 'all', gif: 'allServers', title: 'All Servers', heightClass: 'h-6' },
  { id: 'public', gif: 'public', title: 'Public', heightClass: 'h-7' },
  { id: 'private', gif: 'passworded', title: 'Passworded', heightClass: 'h-7' },
];

export function ServerListHud({
  isOpen,
  playerName,
  initialRoomCode = null,
  promptPassword = null,
  onClearPromptPassword,
  onPlayerNameChange,
  onPlayerNameCommit,
  onBackToMenu,
  onJoinServer,
  onJoinByCode,
}: ServerListHudProps) {
  const {
    authReady,
    user,
    isSigningIn,
    authError,
    onlinePlayers,
    signInWithGoogle,
    signOutUser,
  } = useAuthPresence();

  const [firestoreServers, setFirestoreServers] = useState<PublicServerInfo[]>([]);
  const [globalServers, setGlobalServers] = useState<PublicServerInfo[]>([]);
  const [localServers, setLocalServers] = useState<PublicServerInfo[]>([]);
  const [dirSyncKey, setDirSyncKey] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ServerFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [roomCodeInput, setRoomCodeInput] = useState(initialRoomCode ?? '');
  const [isJoiningCode, setIsJoiningCode] = useState(false);

  // Host modal state
  const [isHostOpen, setIsHostOpen] = useState(false);
  const [hostRoomName, setHostRoomName] = useState('');
  const [hostMaxPlayers, setHostMaxPlayers] = useState(8);
  const [hostPassword, setHostPassword] = useState('');
  const [hostError, setHostError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [removingServerId, setRemovingServerId] = useState<string | null>(null);

  // Password prompt modal state
  const [passwordTarget, setPasswordTarget] = useState<PublicServerInfo | null>(null);
  const [passwordCodeTarget, setPasswordCodeTarget] = useState<string | null>(null);
  const [joinPassword, setJoinPassword] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  const loadLocalServers = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const list = await fetchServerList();
      setLocalServers(list);
    } catch {
      setLocalServers([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleManualRefresh = useCallback(() => {
    setDirSyncKey((k) => k + 1);
    void loadLocalServers();
  }, [loadLocalServers]);

  useEffect(() => {
    if (!isOpen) {
      setIsHostOpen(false);
      setPasswordTarget(null);
      setPasswordCodeTarget(null);
      setJoinPassword('');
      setJoinError(null);
      setHostError(null);
      return;
    }
    if (initialRoomCode) {
      setRoomCodeInput(initialRoomCode);
    }

    const unsubscribeGlobal = subscribeGlobalDirectory((list) => {
      setGlobalServers(list);
      setLoadError(null);
    });

    const unsubscribeFs = subscribeFirestoreServers(Boolean(authReady && user), (list) => {
      setFirestoreServers(list);
      setLoadError(null);
    });

    void loadLocalServers();
    const timer = window.setInterval(() => {
      void loadLocalServers();
    }, 5000);

    return () => {
      unsubscribeGlobal();
      unsubscribeFs();
      window.clearInterval(timer);
    };
  }, [isOpen, initialRoomCode, dirSyncKey, loadLocalServers, authReady, user]);

  useEffect(() => {
    if (!isOpen || !promptPassword) return;
    setPasswordTarget(promptPassword.server ?? null);
    setPasswordCodeTarget(promptPassword.server ? null : promptPassword.code);
    setJoinPassword('');
    setJoinError(promptPassword.errorMessage || 'Password required for this room.');
    onClearPromptPassword?.();
  }, [isOpen, promptPassword, onClearPromptPassword]);

  const myOwnerId = useMemo(() => getHostClientId(), []);

  const servers = useMemo<PublicServerInfo[]>(() => {
    return mergeServerDirectories({
      firestoreServers,
      localServers,
      globalServers,
    }) as PublicServerInfo[];
  }, [firestoreServers, globalServers, localServers]);

  const myOwnedServers = useMemo(
    () => servers.filter((s) => canRemoveServer(s, user?.uid, myOwnerId)),
    [servers, user?.uid, myOwnerId],
  );
  const myActiveHost = myOwnedServers[0] ?? null;

  const filteredServers = useMemo(
    () => filterServerDirectory(servers, filter, searchQuery) as PublicServerInfo[],
    [servers, filter, searchQuery],
  );

  const totalOnlinePlayers = useMemo(() => {
    const roomPlayers = servers.reduce((sum, s) => sum + (s.hostOnline ? s.playerCount : 0), 0);
    return Math.max(roomPlayers, onlinePlayers.length);
  }, [servers, onlinePlayers.length]);

  const handleRemoveServer = async (server: PublicServerInfo) => {
    setRemovingServerId(server.id);
    setHostError(null);
    try {
      await deleteServerRoom(server.id, {
        code: server.code,
        ownerUid: server.ownerUid ?? user?.uid ?? null,
      });
      const cleanCode = cleanRoomCode(server.code);
      setLocalServers((prev) => prev.filter((s) => s.id !== server.id && cleanRoomCode(s.code) !== cleanCode));
      setGlobalServers((prev) => prev.filter((s) => s.id !== server.id && cleanRoomCode(s.code) !== cleanCode));
      setFirestoreServers((prev) => prev.filter((s) => s.id !== server.id && cleanRoomCode(s.code) !== cleanCode));
      handleManualRefresh();
    } catch (err) {
      setHostError(err instanceof Error ? err.message : 'Failed to remove server.');
    } finally {
      setRemovingServerId(null);
    }
  };

  const handleOpenHost = () => {
    const defaultTitle = playerName.trim() ? `${playerName.trim()}'s Baseplate` : 'Baseplate World';
    setHostRoomName(defaultTitle);
    setHostPassword('');
    setHostError(
      myActiveHost
        ? `You already placed a server ("${myActiveHost.name}"). Remove it first before hosting another.`
        : null,
    );
    setIsHostOpen(true);
  };

  const handleHostSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (myActiveHost) {
      setHostError(
        `You already placed a server ("${myActiveHost.name}"). Remove it before hosting another.`,
      );
      return;
    }
    const trimmedName = hostRoomName.trim();
    if (!trimmedName) {
      setHostError('Enter a server name.');
      return;
    }
    setIsCreating(true);
    setHostError(null);
    try {
      const createdServer = await createServerRoom({
        name: trimmedName,
        hostName: playerName.trim() || 'Player',
        maxPlayers: hostMaxPlayers,
        password: hostPassword,
        ownerUid: user?.uid ?? null,
      });
      setIsHostOpen(false);
      handleManualRefresh();
      onJoinServer(createdServer, hostPassword, true);
    } catch (err) {
      setHostError(err instanceof Error ? err.message : 'Failed to host server.');
      handleManualRefresh();
    } finally {
      setIsCreating(false);
    }
  };

  const handleJoinClick = (server: PublicServerInfo) => {
    const isOwn = canRemoveServer(server, user?.uid, myOwnerId);
    if (!server.hostOnline && !isOwn) return;
    if (server.playerCount >= server.maxPlayers && !isOwn) return;
    if (server.hasPassword) {
      setPasswordCodeTarget(null);
      setPasswordTarget(server);
      setJoinPassword('');
      setJoinError(null);
      return;
    }
    onJoinServer(server, undefined, isOwn);
  };

  const handleCodeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = cleanRoomCode(roomCodeInput);
    if (clean.length < 4) return;
    setIsJoiningCode(true);
    try {
      const directoryMatch = servers.find((s) => cleanRoomCode(s.code) === clean) ?? null;
      if (directoryMatch) {
        handleJoinClick(directoryMatch);
        return;
      }
      const localMatch = await findServerByCode(clean);
      if (localMatch) {
        handleJoinClick(localMatch);
      } else {
        onJoinByCode(clean);
      }
    } finally {
      setIsJoiningCode(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (passwordCodeTarget) {
      const code = passwordCodeTarget;
      const pw = joinPassword;
      setPasswordCodeTarget(null);
      setJoinPassword('');
      onJoinByCode(code, pw);
      return;
    }
    if (!passwordTarget) return;

    const target = passwordTarget;
    const pw = joinPassword;
    const isHost = canRemoveServer(target, user?.uid, myOwnerId);

    if (isHost || target.source === 'global' || target.source === 'firestore' || target.brokerUrl) {
      setPasswordTarget(null);
      setJoinPassword('');
      onJoinServer(target, pw, isHost);
      return;
    }

    setIsVerifying(true);
    setJoinError(null);
    try {
      const verified = await verifyServerPassword(target.id, pw);
      setPasswordTarget(null);
      setJoinPassword('');
      onJoinServer(verified, pw, isHost);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setIsVerifying(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-30 flex flex-col justify-between p-4 sm:p-7 md:p-9 bg-slate-950/35 select-none"
      style={{ fontFamily: "'Minecraft', monospace" }}
    >
      {/* Main GMod-inspired two-column browser */}
      <div className="flex-1 min-h-0 overflow-y-auto md:overflow-hidden flex flex-col md:flex-row gap-4 md:gap-6 max-w-[1260px] w-full mx-auto">
        {/* Left Navigation & Online Players Column */}
        <aside className="w-full md:w-[272px] shrink-0 flex flex-col justify-between gap-4 md:min-h-0">
          <div className="bg-white/95 border border-black/10 rounded-2xl shadow-xl p-3.5 sm:p-4 flex flex-col items-center md:overflow-y-auto">
            {/* SERVER LIST animated GIF header */}
            <div className="w-full flex items-center justify-center py-0.5">
              <SketchGif name="serverList" className="h-20 sm:h-28" />
            </div>

            {/* Google Account / Online Player Login Card */}
            <div className="mt-3 w-full rounded-xl bg-slate-50 border border-slate-200/90 p-3">
              {user ? (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={playerName}
                        className="w-8 h-8 rounded-full object-cover border border-black/10 shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                        {(playerName[0] || 'P').toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        <span className="text-[11px] font-bold text-emerald-700">Online</span>
                      </div>
                      <p className="text-[11px] text-slate-600 truncate">
                        {user.email || 'Google Account'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    title="Sign out"
                    aria-label="Sign out"
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <p className="text-[11px] text-slate-600 leading-snug">
                    Sign in with Google so the game sees you online and links your hosted servers.
                  </p>
                  <button
                    type="button"
                    disabled={isSigningIn || !authReady}
                    onClick={() => void signInWithGoogle()}
                    className="w-full h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
                  </button>
                </div>
              )}
              {authError && (
                <p className="mt-2 text-[11px] text-rose-600 leading-snug">{authError}</p>
              )}
            </div>

            {/* Hand-drawn filter tabs (ALL SERVERS / Public / Passworded) */}
            <nav className="mt-3 w-full flex flex-row md:flex-col items-center justify-center gap-1.5">
              {FILTER_ITEMS.map((item) => {
                const active = filter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.title}
                    onClick={() => setFilter(item.id)}
                    className={`group w-full flex items-center justify-center px-3 py-1.5 rounded-xl transition-all duration-150 cursor-pointer ${
                      active
                        ? 'bg-slate-900/[0.08] opacity-100'
                        : 'opacity-55 hover:opacity-95 hover:bg-slate-900/[0.04]'
                    }`}
                  >
                    <SketchGif name={item.gif} className={item.heightClass} />
                  </button>
                );
              })}
            </nav>

            <div className="w-full h-px bg-black/10 my-3" />

            {/* Hand-drawn Host & Refresh GIF controls */}
            <div className="w-full flex flex-row md:flex-col items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleOpenHost}
                title="Host a new server"
                className="w-full flex items-center justify-center px-3 py-1.5 rounded-xl hover:bg-black/[0.05] transition-all duration-150 cursor-pointer active:scale-95 focus-visible:outline-2 focus-visible:outline-slate-900"
              >
                <SketchGif name="host" className="h-9" />
              </button>

              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={isLoading}
                title="Refresh server list"
                className="w-full flex items-center justify-center px-3 py-1.5 rounded-xl hover:bg-black/[0.05] transition-all duration-150 cursor-pointer active:scale-95 disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-slate-900"
              >
                <SketchGif name="refresh" className="h-7" />
              </button>
            </div>

            {/* Live Online Players List (visible when signed in) */}
            {user && (
              <div className="mt-3 w-full border-t border-black/10 pt-3">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-2">
                  <span>Online Players</span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 tabular-nums">
                    {onlinePlayers.length}
                  </span>
                </div>
                <div className="max-h-32 overflow-y-auto space-y-1.5 pr-0.5">
                  {onlinePlayers.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Connecting presence...</p>
                  ) : (
                    onlinePlayers.map((p) => {
                      const isSelf = p.uid === user.uid;
                      return (
                        <div
                          key={p.uid}
                          className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200/70"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            <span className="text-[11px] font-semibold text-slate-800 truncate">
                              {p.displayName}
                              {isSelf ? ' (You)' : ''}
                            </span>
                          </div>
                          <span className="text-[10px] text-slate-500 shrink-0">
                            {p.status === 'hosting'
                              ? `Host ${p.activeServerCode}`
                              : p.status === 'in-game'
                                ? p.activeServerCode || 'Playing'
                                : 'Lobby'}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Bottom-left Back to Menu button (desktop placement) */}
          <button
            type="button"
            onClick={onBackToMenu}
            title="Back to Menu"
            className="hidden md:inline-flex items-center justify-center self-start px-4 py-2.5 rounded-xl bg-white/95 hover:bg-white border border-black/10 shadow-md transition-all duration-150 hover:scale-[1.02] active:scale-95 cursor-pointer"
          >
            <SketchGif name="backToMenu" className="h-6" />
          </button>
        </aside>

        {/* Right Server Directory Panel */}
        <section className="shrink-0 min-h-[380px] md:shrink md:flex-1 md:min-h-0 bg-white/95 border border-black/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          {/* Panel Toolbar */}
          <div className="px-5 py-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-3 bg-white">
            <div className="flex items-center gap-4 flex-1 min-w-[200px]">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search servers..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-white border border-black/15 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-800"
                />
              </div>

              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                <span>
                  {servers.length} {servers.length === 1 ? 'server' : 'servers'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {totalOnlinePlayers} {totalOnlinePlayers === 1 ? 'player' : 'players'}
                </span>
                {isLoading && <RefreshCw className="w-3.5 h-3.5 text-slate-500 animate-spin ml-1" />}
              </div>
            </div>

            {/* Room Code Quick Join & Editable Display Name */}
            <div className="flex flex-wrap items-center gap-3">
              <form onSubmit={handleCodeSubmit} className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={6}
                  value={roomCodeInput}
                  onChange={(e) =>
                    setRoomCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  placeholder="Room code..."
                  className="w-28 h-9 px-2.5 rounded-lg bg-white border border-black/15 text-xs font-mono font-semibold uppercase tracking-wider text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:outline-none focus:border-slate-800"
                />
                <button
                  type="submit"
                  disabled={roomCodeInput.trim().length < 4 || isJoiningCode}
                  className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                >
                  Join Code
                </button>
              </form>

              <div className="flex items-center gap-2">
                <label htmlFor="cubik-player-name" className="text-xs font-medium text-slate-600">
                  Display Name
                </label>
                <input
                  id="cubik-player-name"
                  type="text"
                  maxLength={24}
                  value={playerName}
                  onChange={(e) => onPlayerNameChange(e.target.value)}
                  onBlur={(e) => onPlayerNameCommit?.(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      onPlayerNameCommit?.((e.target as HTMLInputElement).value);
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  placeholder="Player"
                  className="w-36 h-9 px-3 rounded-lg bg-white border border-black/15 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-800"
                />
              </div>
            </div>
          </div>

          {/* Owned / Active Server Management Banner */}
          {myActiveHost && (
            <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-amber-950">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    myActiveHost.hostOnline ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span>
                  Your server: <strong>{myActiveHost.name}</strong> ({myActiveHost.code}) ·{' '}
                  {myActiveHost.hostOnline ? 'Host Online' : 'Host Offline'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleJoinClick(myActiveHost)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  {myActiveHost.hostOnline ? 'Enter Server' : 'Resume Hosting'}
                </button>
                <button
                  type="button"
                  disabled={removingServerId === myActiveHost.id}
                  onClick={() => void handleRemoveServer(myActiveHost)}
                  aria-label={`Remove server ${myActiveHost.name}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{removingServerId === myActiveHost.id ? 'Removing...' : 'Remove Server'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Server List Content */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            {loadError ? (
              <div className="h-full flex flex-col items-center justify-center p-8 text-center">
                <p className="text-sm font-medium text-rose-700">{loadError}</p>
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  className="mt-3 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  Try Again
                </button>
              </div>
            ) : filteredServers.length === 0 ? (
              <div className="h-full min-h-[210px] flex flex-col items-center justify-center p-5 sm:p-8 text-center">
                <div className="w-11 h-11 rounded-full bg-slate-900/[0.06] flex items-center justify-center text-slate-600 mb-3">
                  <Users className="w-5 h-5" />
                </div>
                <p className="text-base font-semibold text-slate-900">
                  {servers.length === 0 ? 'No active servers yet' : 'No matching servers'}
                </p>
                <p className="mt-1 text-sm text-slate-500 max-w-sm">
                  {servers.length === 0
                    ? 'Start a new room so friends can join your baseplate world.'
                    : 'Try clearing the search or switching server filters.'}
                </p>
                {servers.length === 0 && (
                  <button
                    type="button"
                    onClick={handleOpenHost}
                    className="mt-4 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    Host a Server
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-200/80">
                {filteredServers.map((server) => {
                  const isOwnHost = canRemoveServer(server, user?.uid, myOwnerId);
                  const isFull = !isOwnHost && server.playerCount >= server.maxPlayers;
                  const hostOnline = Boolean(server.hostOnline);
                  const canJoin = (hostOnline && !isFull) || isOwnHost;

                  return (
                    <div
                      key={`${server.id}_${server.code}`}
                      onDoubleClick={() => {
                        if (canJoin) handleJoinClick(server);
                      }}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-900/[0.035] transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div
                          className="w-9 h-9 rounded-lg bg-slate-900/[0.06] flex items-center justify-center text-slate-700 shrink-0"
                          title={server.hasPassword ? 'Password protected' : 'Public server'}
                        >
                          {server.hasPassword ? (
                            <Lock className="w-4 h-4" />
                          ) : (
                            <Globe className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-semibold text-slate-950 truncate">
                              {server.name}
                            </h3>
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                                hostOnline
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {hostOnline ? (
                                <Wifi className="w-3 h-3" />
                              ) : (
                                <WifiOff className="w-3 h-3" />
                              )}
                              <span>{hostOnline ? 'Host Online' : 'Host Offline'}</span>
                            </span>
                            {isOwnHost && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold shrink-0">
                                Yours
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 truncate mt-0.5">
                            Host: {server.hostName}
                            <span aria-hidden="true"> · </span>
                            Code:{' '}
                            <span className="font-mono font-semibold text-slate-700">
                              {server.code}
                            </span>
                            {server.hasPassword ? ' · Password required' : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {isOwnHost && (
                          <button
                            type="button"
                            disabled={removingServerId === server.id}
                            onClick={() => void handleRemoveServer(server)}
                            title="Remove your hosted server"
                            aria-label={`Remove server ${server.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>
                              {removingServerId === server.id ? 'Removing...' : 'Remove'}
                            </span>
                          </button>
                        )}
                        <span className="text-xs font-medium text-slate-700 tabular-nums">
                          {server.playerCount} / {server.maxPlayers}
                        </span>
                        <button
                          type="button"
                          disabled={!canJoin}
                          onClick={() => handleJoinClick(server)}
                          title={
                            !hostOnline && !isOwnHost
                              ? 'Host is offline'
                              : isFull
                                ? 'Server is full'
                                : isOwnHost && !hostOnline
                                  ? 'Resume hosting server'
                                  : 'Join server'
                          }
                          className={`inline-flex items-center justify-center px-2.5 py-1.5 rounded-xl transition-all duration-150 ${
                            !canJoin
                              ? 'opacity-40 cursor-not-allowed'
                              : 'hover:bg-black/[0.05] hover:scale-105 active:scale-95 cursor-pointer'
                          }`}
                        >
                          <SketchGif name="joinBtn" className="h-7" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Mobile Back Button */}
      <div className="mt-4 flex md:hidden justify-start">
        <button
          type="button"
          onClick={onBackToMenu}
          title="Back to Menu"
          className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-white/95 hover:bg-white border border-black/10 shadow-md transition-all duration-150 active:scale-95 cursor-pointer"
        >
          <SketchGif name="backToMenu" className="h-6" />
        </button>
      </div>

      {/* Host Server Modal */}
      {isHostOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/45 flex items-center justify-center p-4"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setIsHostOpen(false);
          }}
        >
          <form
            onSubmit={handleHostSubmit}
            className="w-full max-w-md bg-white border border-black/10 rounded-2xl shadow-2xl p-6 text-slate-900"
          >
            <div className="flex items-center justify-between">
              <SketchGif name="host" className="h-10" />
              <button
                type="button"
                onClick={() => setIsHostOpen(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-lg hover:bg-black/5 flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!user && (
              <div className="mt-4 rounded-xl bg-sky-50 border border-sky-200 p-3 flex items-center justify-between gap-3">
                <p className="text-[11px] text-sky-900 leading-snug">
                  Sign in with Google so friends see you online and you can manage or remove this server anywhere.
                </p>
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={() => void signInWithGoogle()}
                  className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                >
                  {isSigningIn ? '...' : 'Sign In'}
                </button>
              </div>
            )}

            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="host-room-name"
                  className="inline-flex items-center mb-1.5 cursor-pointer"
                  title="Server Name"
                >
                  <SketchGif name="serverName" className="h-5" />
                </label>
                <input
                  id="host-room-name"
                  type="text"
                  maxLength={40}
                  value={hostRoomName}
                  onChange={(e) => setHostRoomName(e.target.value)}
                  placeholder="My Baseplate Server"
                  autoFocus
                  className="w-full h-10 px-3 rounded-xl bg-white border border-black/15 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <div className="inline-flex items-center mb-1.5" title="Max Players">
                  <SketchGif name="maxPlayers" className="h-5" />
                </div>
                <div className="grid grid-cols-4 gap-2 p-1.5 rounded-xl bg-slate-100">
                  {(
                    [
                      { count: 2, gif: 'num2' },
                      { count: 4, gif: 'num4' },
                      { count: 8, gif: 'num8' },
                      { count: 12, gif: 'num12' },
                    ] as const
                  ).map(({ count, gif }) => (
                    <button
                      key={count}
                      type="button"
                      title={`${count} players`}
                      onClick={() => setHostMaxPlayers(count)}
                      className={`py-2 rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                        hostMaxPlayers === count
                          ? 'bg-white shadow-sm opacity-100'
                          : 'opacity-50 hover:opacity-85'
                      }`}
                    >
                      <SketchGif name={gif} className="h-5" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Password row */}
              <div className="flex items-center gap-3.5 pt-1">
                <label
                  htmlFor="host-room-password"
                  className="flex items-center justify-center px-1 shrink-0 cursor-pointer"
                  title="Password"
                >
                  <SketchGif name="pass" className="h-8" />
                </label>
                <div className="relative flex-1">
                  <input
                    id="host-room-password"
                    type="password"
                    maxLength={64}
                    value={hostPassword}
                    onChange={(e) => setHostPassword(e.target.value)}
                    aria-label="Optional password"
                    className="peer w-full h-10 px-3 rounded-xl bg-white border border-black/15 text-sm text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-y-0 left-3 flex items-center transition-opacity duration-200 ${
                      hostPassword.length > 0
                        ? 'opacity-0'
                        : 'opacity-35 peer-focus:opacity-20'
                    }`}
                  >
                    <SketchGif name="optionalPass" className="h-4" />
                  </div>
                </div>
              </div>

              {hostError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 flex items-center justify-between gap-3">
                  <p className="text-xs font-medium text-rose-700">{hostError}</p>
                  {myActiveHost && (
                    <button
                      type="button"
                      disabled={removingServerId === myActiveHost.id}
                      onClick={() => void handleRemoveServer(myActiveHost)}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {removingServerId === myActiveHost.id ? 'Removing...' : 'Remove Server'}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsHostOpen(false)}
                title="Cancel"
                className="px-4 py-2.5 rounded-xl flex items-center justify-center hover:bg-black/[0.05] transition-all duration-150 active:scale-95 cursor-pointer"
              >
                <SketchGif name="cancel" className="h-6" />
              </button>
              <button
                type="submit"
                disabled={isCreating || Boolean(myActiveHost)}
                title={myActiveHost ? 'Remove existing server first' : 'Submit'}
                className="px-5 py-2.5 rounded-xl flex items-center justify-center bg-slate-100 hover:bg-slate-200 border border-black/10 transition-all duration-150 active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <SketchGif name="submit" className="h-7" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Password Prompt Modal */}
      {(passwordTarget || passwordCodeTarget) && (
        <div
          className="fixed inset-0 z-40 bg-black/45 flex items-center justify-center p-4"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              setPasswordTarget(null);
              setPasswordCodeTarget(null);
            }
          }}
        >
          <form
            onSubmit={handlePasswordSubmit}
            className="w-full max-w-sm bg-white border border-black/10 rounded-2xl shadow-2xl p-6 text-slate-900"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">Joining server</p>
                <h3 className="text-base font-bold text-slate-950 truncate">
                  {passwordTarget ? passwordTarget.name : `Room ${passwordCodeTarget}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPasswordTarget(null);
                  setPasswordCodeTarget(null);
                }}
                aria-label="Close"
                className="w-8 h-8 rounded-lg hover:bg-black/5 flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-5 flex items-center gap-3.5">
              <div className="flex items-center justify-center px-1 shrink-0">
                <SketchGif name="pass" className="h-8" />
              </div>
              <input
                type="password"
                maxLength={64}
                value={joinPassword}
                onChange={(e) => setJoinPassword(e.target.value)}
                placeholder="Enter password..."
                autoFocus
                className="flex-1 h-10 px-3 rounded-xl bg-white border border-black/15 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
              />
            </div>

            {joinError && <p className="mt-2.5 text-xs font-medium text-rose-600">{joinError}</p>}

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setPasswordTarget(null);
                  setPasswordCodeTarget(null);
                }}
                title="Cancel"
                className="px-4 py-2.5 rounded-xl flex items-center justify-center hover:bg-black/[0.05] transition-all duration-150 active:scale-95 cursor-pointer"
              >
                <SketchGif name="cancel" className="h-6" />
              </button>
              <button
                type="submit"
                disabled={isVerifying}
                title="Submit"
                className="px-5 py-2.5 rounded-xl flex items-center justify-center bg-slate-100 hover:bg-slate-200 border border-black/10 transition-all duration-150 active:scale-95 disabled:opacity-60 cursor-pointer"
              >
                <SketchGif name="submit" className="h-7" />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
