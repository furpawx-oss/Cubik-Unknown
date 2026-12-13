import { Users } from 'lucide-react';

export interface TabPlayerEntry {
  id: string;
  name: string;
  headIconUrl: string;
  isLocal?: boolean;
}

interface PlayerTabListProps {
  isOpen: boolean;
  players: TabPlayerEntry[];
}

export function PlayerTabList({ isOpen, players }: PlayerTabListProps) {
  if (!isOpen) return null;

  const useTwoColumns = players.length > 10;

  return (
    <div
      className="fixed top-6 left-1/2 -translate-x-1/2 z-30 pointer-events-none select-none min-w-[260px] max-w-[92vw]"
      style={{ fontFamily: "'Minecraft', monospace" }}
    >
      <div className="bg-black/80 border border-white/25 shadow-[0_14px_40px_rgba(0,0,0,0.65)] backdrop-blur-[2px] text-white">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-4 px-3 py-1.5 border-b border-white/20 bg-white/[0.06] text-xs font-semibold tracking-wide">
          <div className="flex items-center gap-2">
            <Users className="w-3.5 h-3.5 text-white/90" />
            <span>
              {players.length} {players.length === 1 ? 'Player' : 'Players'}
            </span>
          </div>
          <span className="text-[10px] uppercase tracking-wider text-white/50">P</span>
        </div>

        {/* Player Rows */}
        <div
          className={`p-1.5 max-h-[65vh] overflow-y-auto grid gap-1 ${
            useTwoColumns ? 'grid-cols-2 min-w-[420px]' : 'grid-cols-1'
          }`}
        >
          {players.map((p) => (
            <div
              key={p.id}
              className={`flex items-center gap-2.5 px-2 py-1 rounded-[2px] ${
                p.isLocal ? 'bg-white/[0.12]' : 'bg-white/[0.03]'
              }`}
            >
              {p.headIconUrl ? (
                <img
                  src={p.headIconUrl}
                  alt=""
                  draggable={false}
                  className="w-6 h-6 shrink-0 border border-white/20"
                  style={{ imageRendering: 'pixelated' }}
                />
              ) : (
                <div className="w-6 h-6 shrink-0 bg-white/10 border border-white/20" />
              )}
              <span className="text-[13px] font-medium text-white truncate max-w-[220px]">
                {p.name}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
