import { LogIn, LogOut } from 'lucide-react';
import { useAuthPresence } from '../context/AuthPresenceProvider';
import { SketchGif } from './SketchGif';

interface TitleScreenProps {
  isVisible: boolean;
  onPlayClick: () => void;
  onTogetherClick: () => void;
}

export function TitleScreen({ isVisible, onPlayClick, onTogetherClick }: TitleScreenProps) {
  const { authReady, user, displayName, isSigningIn, authError, signInWithGoogle, signOutUser } =
    useAuthPresence();

  return (
    <div
      className={`fixed inset-0 pointer-events-none z-30 transition-all duration-[1200ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isVisible ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-4 pointer-events-none'
      }`}
    >
      {/* Top-right Google Account & Online Presence Status */}
      {authReady && (
        <div
          className={`absolute top-6 right-6 sm:top-8 sm:right-8 flex flex-col items-end gap-2 ${
            isVisible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
          style={{ fontFamily: "'Minecraft', monospace" }}
        >
          {user ? (
            <div className="flex items-center gap-3 px-3.5 py-2 rounded-2xl bg-white/90 border border-black/10 shadow-lg text-slate-900">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={displayName}
                  className="w-8 h-8 rounded-full object-cover border border-black/10"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center">
                  {(displayName[0] || 'P').toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-xs font-bold text-slate-900 truncate max-w-[140px]">
                    {displayName}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 truncate max-w-[160px]">
                  {user.email || 'Google Account'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOutUser()}
                title="Sign out"
                aria-label="Sign out of Google account"
                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isSigningIn}
              onClick={() => void signInWithGoogle()}
              className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-white/95 hover:bg-white border border-black/15 shadow-lg text-slate-900 text-xs font-semibold transition-all hover:scale-[1.02] active:scale-95 cursor-pointer disabled:opacity-60"
            >
              <LogIn className="w-4 h-4 text-slate-700" />
              <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
          )}
          {authError && (
            <p className="max-w-xs px-3 py-1.5 rounded-xl bg-rose-950/90 text-rose-100 text-[11px] shadow-md">
              {authError}
            </p>
          )}
        </div>
      )}

      {/* Canto esquerdo: Logo animada Cubik, botão PLAY e botão TOGETHER logo abaixo */}
      <div
        className={`absolute top-8 left-8 sm:top-12 sm:left-12 md:top-16 md:left-16 flex flex-col items-start ${
          isVisible ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <div className="relative">
          <img
            src="/assets/aistudio/tremelique-vivo-640x640__6__8a9a1054.gif"
            alt="Cubik"
            draggable={false}
            className="w-48 sm:w-60 md:w-72 lg:w-80 h-auto object-contain select-none drop-shadow-[0_4px_18px_rgba(0,0,0,0.35)]"
          />
        </div>

        {/* Botão PLAY */}
        <button
          type="button"
          onClick={onPlayClick}
          className="mt-6 group relative p-0 bg-transparent border-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black/60 transition-transform duration-200 hover:scale-105 active:scale-95"
          title="Play Solo"
        >
          <img
            src="/assets/aistudio/tremelique-vivo-640x640__7__909d7371.gif"
            alt="Play"
            draggable={false}
            className="w-32 sm:w-40 md:w-48 h-auto object-contain select-none drop-shadow-[0_3px_12px_rgba(0,0,0,0.3)] transition-opacity duration-200 opacity-90 group-hover:opacity-100"
          />
        </button>

        {/* Botão TOGETHER (Multiplayer) logo abaixo do Play */}
        <button
          type="button"
          onClick={onTogetherClick}
          className="mt-5 ml-2 group relative p-0 bg-transparent border-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black/60 transition-transform duration-200 hover:scale-105 active:scale-95"
          title="Multiplayer"
        >
          <SketchGif
            name="together"
            className="h-10 sm:h-12 md:h-14 drop-shadow-[0_3px_12px_rgba(0,0,0,0.3)] transition-opacity duration-200 opacity-90 group-hover:opacity-100"
          />
        </button>
      </div>
    </div>
  );
}
