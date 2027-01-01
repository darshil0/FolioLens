import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';

interface ProgressBannerProps {
  stage: string;
  detail?: string;
  startedAt: number;
  progressPct?: number | null;
  onCancel?: () => void;
}

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function ProgressBanner({
  stage,
  detail,
  startedAt,
  progressPct,
  onCancel,
}: ProgressBannerProps) {
  const [elapsedMs, setElapsedMs] = useState(() => Date.now() - startedAt);

  useEffect(() => {
    setElapsedMs(Date.now() - startedAt);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 500);
    return () => window.clearInterval(id);
  }, [startedAt]);

  const hasDeterminate =
    typeof progressPct === 'number' && Number.isFinite(progressPct) && progressPct >= 0;

  return (
    <div
      className="rounded-lg border border-blue-200 bg-blue-50/50 px-4 py-3"
      data-testid="progress-banner"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <Loader2
            className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-blue-800"
            aria-hidden="true"
          />
          <div className="min-w-0" role="status" aria-live="polite" aria-atomic="true">
            <p className="text-sm font-medium text-slate-900">{stage}</p>
            {detail && <p className="mt-0.5 text-xs text-slate-600">{detail}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <span className="font-mono text-xs tabular-nums text-slate-600">
            {formatElapsed(elapsedMs)}
          </span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel operation"
              className="inline-flex h-6 items-center gap-1 rounded px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-blue-100/80 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              Cancel
            </button>
          )}
        </div>
      </div>

      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-blue-100">
        {hasDeterminate ? (
          <div
            className="h-full rounded-full bg-blue-800 transition-all duration-300"
            style={{ width: `${Math.max(4, Math.min(100, progressPct!))}%` }}
          />
        ) : (
          <div className="h-full w-2/5 rounded-full bg-blue-800/80 animate-pulse" />
        )}
      </div>
    </div>
  );
}
