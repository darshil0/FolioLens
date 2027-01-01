import { Keyboard, Upload } from 'lucide-react';

export type WorkspaceTab = 'search' | 'viewer' | 'compare';

interface HeaderProps {
  activeTab: WorkspaceTab;
  hasDocuments: boolean;
  onSelectTab: (tab: WorkspaceTab) => void;
  onToggleSidebar: () => void;
  onUploadClick: () => void;
  onLoadSamples: () => void;
  onOpenShortcuts: () => void;
}

export function Header({
  activeTab,
  hasDocuments,
  onSelectTab,
  onToggleSidebar,
  onUploadClick,
  onLoadSamples,
  onOpenShortcuts,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:gap-8 sm:px-6">
      {/* Zone 1: Brand wordmark (single text element) */}
      <button
        type="button"
        onClick={() => onSelectTab('search')}
        className="font-display text-[15px] font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 sm:text-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 rounded-sm"
      >
        FolioLens
      </button>

      {/* Zone 2: Clean single-line navigation links */}
      <nav
        aria-label="Workspace views"
        className="flex min-w-0 items-center gap-2.5 text-[13px] font-medium text-slate-600 sm:gap-6 sm:text-sm"
      >
        <button
          type="button"
          onClick={onToggleSidebar}
          className="whitespace-nowrap shrink-0 border-b-2 border-transparent py-1 text-slate-600 transition-colors hover:text-slate-900 lg:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm"
        >
          Files
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('search')}
          aria-current={activeTab === 'search' ? 'page' : undefined}
          className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm ${
            activeTab === 'search'
              ? 'border-blue-800 text-slate-950 font-semibold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Search
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('viewer')}
          aria-current={activeTab === 'viewer' ? 'page' : undefined}
          disabled={!hasDocuments}
          aria-label="PDF Viewer"
          className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm disabled:cursor-not-allowed disabled:opacity-45 ${
            activeTab === 'viewer'
              ? 'border-blue-800 text-slate-950 font-semibold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <span className="hidden sm:inline">PDF </span>Viewer
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('compare')}
          aria-current={activeTab === 'compare' ? 'page' : undefined}
          disabled={!hasDocuments}
          aria-label="Compare PDFs"
          data-testid="nav-compare-tab"
          className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm disabled:cursor-not-allowed disabled:opacity-45 ${
            activeTab === 'compare'
              ? 'border-blue-800 text-slate-950 font-semibold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Compare
        </button>
        {!hasDocuments && (
          <button
            type="button"
            onClick={onLoadSamples}
            className="hidden whitespace-nowrap shrink-0 border-b-2 border-transparent py-1 text-slate-600 transition-colors hover:text-slate-900 md:inline-block focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm"
          >
            Sample PDFs
          </button>
        )}
      </nav>

      {/* Zone 3: Primary upload action + subtle shortcuts button */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          data-testid="header-shortcuts-btn"
          className="hidden h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 sm:inline-flex"
        >
          <Keyboard className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onUploadClick}
          aria-label="Upload PDFs"
          className="inline-flex h-9 w-9 items-center justify-center gap-2 rounded-lg bg-blue-800 text-[13px] font-medium text-white transition-colors hover:bg-blue-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 whitespace-nowrap shrink-0 sm:w-auto sm:px-3.5 sm:text-sm"
        >
          <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Upload PDFs</span>
        </button>
      </div>
    </header>
  );
}
