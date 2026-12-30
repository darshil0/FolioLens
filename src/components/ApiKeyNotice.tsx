import { AlertTriangle, X } from 'lucide-react';

interface ApiKeyNoticeProps {
  message?: string;
  variant?: 'missing' | 'error';
  onDismiss?: () => void;
}

export function ApiKeyNotice({
  message,
  variant = 'missing',
  onDismiss,
}: ApiKeyNoticeProps) {
  const isMissing = variant === 'missing';
  const title = isMissing
    ? 'Gemini API key is not configured'
    : 'Unable to run AI search';
  const defaultBody =
    'Set GEMINI_API_KEY in Settings > Secrets to enable plain-English passage search. The app still works for uploading PDFs, browsing pages, and fast keyword highlighting inside the viewer.';

  return (
    <div
      role={isMissing ? 'status' : 'alert'}
      className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
        isMissing
          ? 'border-amber-200 bg-amber-50/90 text-amber-950'
          : 'border-red-200 bg-red-50/90 text-red-950'
      }`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertTriangle
          className={`mt-0.5 h-4 w-4 shrink-0 ${
            isMissing ? 'text-amber-700' : 'text-red-700'
          }`}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="font-semibold leading-5">{title}</p>
          <p
            className={`mt-0.5 text-[13px] leading-5 ${
              isMissing ? 'text-amber-900' : 'text-red-900'
            }`}
          >
            {message || defaultBody}
          </p>
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notice"
          className="shrink-0 rounded-md p-1 text-slate-600 transition-colors hover:bg-black/5 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
