import React from 'react';

export type NavSection = 'overview' | 'roadmap' | 'design' | 'docs';

interface TopNavProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
}

const NAV_ITEMS: { id: NavSection; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'roadmap', label: 'Roadmap' },
  { id: 'design', label: 'Design System' },
  { id: 'docs', label: 'Docs' },
];

export const TopNav: React.FC<TopNavProps> = ({
  activeSection,
  onSelectSection,
}) => {
  const ctaTarget: NavSection = activeSection === 'design' ? 'docs' : 'design';
  const ctaLabel = activeSection === 'design' ? 'Read Docs' : 'Contrast Lab';

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-8 px-4 sm:px-6">
        {/* Zone 1: Single-element Brand Wordmark */}
        <a
          href="#overview"
          onClick={(e) => {
            e.preventDefault();
            onSelectSection('overview');
          }}
          className="font-display text-lg font-extrabold tracking-tight text-[var(--fg-primary)] whitespace-nowrap shrink-0"
        >
          Hayat<span className="text-[var(--accent-primary)]">2D</span>
        </a>

        {/* Zone 2: 4 clean single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-4 overflow-x-auto sm:gap-7"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[var(--fg-primary)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-[var(--accent-primary)]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="hidden sm:flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onSelectSection(ctaTarget)}
            className="rounded-md bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {ctaLabel}
          </button>
        </div>
      </div>
    </header>
  );
};
