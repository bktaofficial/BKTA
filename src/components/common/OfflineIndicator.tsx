import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-20 left-4 md:bottom-6 md:left-6 z-50 flex items-center gap-2 border border-amber-400/70 bg-[#111116]/95 px-3.5 py-2 text-xs font-semibold text-amber-200 shadow-[0_12px_32px_rgba(0,0,0,0.85)]"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>Offline Mode — Cached BKTA data active</span>
    </div>
  );
}
