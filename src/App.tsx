import React, { useEffect, useState } from 'react';
import { TopNav, type NavSection } from './components/TopNav';
import { OverviewSection } from './components/OverviewSection';
import { RoadmapSection } from './components/RoadmapSection';
import { DesignSystemSection } from './components/DesignSystemSection';
import { DocsReaderSection } from './components/DocsReaderSection';

export const App: React.FC = () => {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [selectedDocId, setSelectedDocId] = useState<string>('readme');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const handleNavigate = (section: NavSection, docId?: string) => {
    setActiveSection(section);
    if (docId) {
      setSelectedDocId(docId);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--fg-primary)]">
      <TopNav
        activeSection={activeSection}
        onSelectSection={(sec) => handleNavigate(sec)}
      />

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 sm:px-6">
        {activeSection === 'overview' && (
          <OverviewSection
            theme={theme}
            onToggleTheme={setTheme}
            onNavigate={handleNavigate}
          />
        )}
        {activeSection === 'roadmap' && <RoadmapSection />}
        {activeSection === 'design' && (
          <DesignSystemSection theme={theme} onToggleTheme={setTheme} />
        )}
        {activeSection === 'docs' && (
          <DocsReaderSection
            selectedDocId={selectedDocId}
            onSelectDoc={setSelectedDocId}
          />
        )}
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/50">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 py-5 text-xs text-[var(--fg-muted)] sm:px-6">
          <div>
            Hayat2D · Open-source 2D rigging &amp; animation foundation ·
            BSD-2-Clause
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => handleNavigate('docs', 'contributing')}
              className="hover:text-[var(--fg-primary)] hover:underline cursor-pointer"
            >
              Contributing
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('docs', 'security')}
              className="hover:text-[var(--fg-primary)] hover:underline cursor-pointer"
            >
              Security
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('docs', 'references')}
              className="hover:text-[var(--fg-primary)] hover:underline cursor-pointer"
            >
              References
            </button>
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:underline cursor-pointer"
            >
              Switch to {theme === 'dark' ? 'Light' : 'Dark'} theme
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;
