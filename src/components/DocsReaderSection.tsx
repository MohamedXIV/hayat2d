import React, { useMemo, useState } from 'react';
import { FileText, Search } from 'lucide-react';
import { REPO_DOCS, type RepoDoc } from '../data/repoDocs';
import { parseMarkdownBlocks, type MarkdownBlock } from '../utils/docsParser';

interface DocsReaderSectionProps {
  selectedDocId: string;
  onSelectDoc: (docId: string) => void;
}

const CATEGORIES: RepoDoc['category'][] = [
  'Foundation',
  'Engineering',
  'Design',
  'Governance',
];

function renderInlineMarkdown(text: string): React.ReactNode[] {
  // Safely tokenize bold (**...**), inline code (`...`), and markdown links ([label](href))
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-[var(--fg-primary)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5 font-mono text-[0.85em] text-[var(--fg-primary)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const [, label, href] = linkMatch;
      const isExternal = /^https?:\/\//i.test(href);
      if (isExternal) {
        return (
          <a
            key={idx}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--accent-azure)] underline decoration-[var(--accent-azure)]/40 underline-offset-2 hover:decoration-[var(--accent-azure)]"
          >
            {label}
          </a>
        );
      }
      return (
        <span
          key={idx}
          className="font-medium text-[var(--accent-lagoon)]"
          title={href}
        >
          {label}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderBlock(block: MarkdownBlock, index: number): React.ReactNode {
  switch (block.type) {
    case 'heading':
      if (block.level === 1) {
        return (
          <h1
            key={index}
            id={block.id}
            className="font-display text-2xl font-extrabold tracking-tight text-[var(--fg-primary)] sm:text-3xl"
          >
            {renderInlineMarkdown(block.text)}
          </h1>
        );
      }
      if (block.level === 2) {
        return (
          <h2
            key={index}
            id={block.id}
            className="mt-8 border-t border-[var(--border-subtle)] pt-6 font-display text-lg font-bold text-[var(--fg-primary)]"
          >
            {renderInlineMarkdown(block.text)}
          </h2>
        );
      }
      return (
        <h3
          key={index}
          id={block.id}
          className="mt-6 font-display text-base font-bold text-[var(--fg-primary)]"
        >
          {renderInlineMarkdown(block.text)}
        </h3>
      );
    case 'paragraph':
      return (
        <p
          key={index}
          className="mt-3 text-sm leading-7 text-[var(--fg-secondary)]"
        >
          {renderInlineMarkdown(block.text)}
        </p>
      );
    case 'blockquote':
      return (
        <blockquote
          key={index}
          className="mt-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/60 px-4 py-3 text-sm leading-relaxed text-[var(--fg-secondary)]"
        >
          {renderInlineMarkdown(block.text)}
        </blockquote>
      );
    case 'list':
      if (block.ordered) {
        return (
          <ol
            key={index}
            className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--fg-secondary)]"
          >
            {block.items.map((item, idx) => (
              <li key={idx}>{renderInlineMarkdown(item)}</li>
            ))}
          </ol>
        );
      }
      return (
        <ul
          key={index}
          className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--fg-secondary)]"
        >
          {block.items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      );
    case 'table':
      return (
        <div
          key={index}
          className="mt-4 overflow-x-auto rounded-md border border-[var(--border-subtle)]"
        >
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/60 font-semibold text-[var(--fg-primary)]">
                {block.headers.map((header, idx) => (
                  <th key={idx} scope="col" className="px-3.5 py-2.5">
                    {renderInlineMarkdown(header)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {block.rows.map((row, rowIdx) => (
                <tr key={rowIdx}>
                  {row.map((cell, cellIdx) => (
                    <td
                      key={cellIdx}
                      className="px-3.5 py-2.5 align-top text-[var(--fg-secondary)]"
                    >
                      {renderInlineMarkdown(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'code':
      return (
        <pre
          key={index}
          className="mt-4 overflow-x-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 font-mono text-xs leading-relaxed text-[var(--fg-primary)]"
        >
          <code>{block.content}</code>
        </pre>
      );
    case 'hr':
      return (
        <hr key={index} className="my-6 border-t border-[var(--border-subtle)]" />
      );
  }
}

export const DocsReaderSection: React.FC<DocsReaderSectionProps> = ({
  selectedDocId,
  onSelectDoc,
}) => {
  const [filterText, setFilterText] = useState('');

  const activeDoc = useMemo(
    () => REPO_DOCS.find((doc) => doc.id === selectedDocId) ?? REPO_DOCS[0],
    [selectedDocId]
  );

  const filteredDocs = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return REPO_DOCS;
    return REPO_DOCS.filter(
      (doc) =>
        doc.title.toLowerCase().includes(q) ||
        doc.path.toLowerCase().includes(q) ||
        doc.summary.toLowerCase().includes(q)
    );
  }, [filterText]);

  const blocks = useMemo(
    () => parseMarkdownBlocks(activeDoc.content),
    [activeDoc.content]
  );

  return (
    <div className="pt-8 pb-20 sm:pt-10">
      <div className="grid gap-8 lg:grid-cols-12">
        {/* Document Sidebar */}
        <aside
          aria-label="Repository documentation index"
          className="lg:col-span-3"
        >
          <div className="lg:sticky lg:top-20 space-y-4">
            <div>
              <label htmlFor="doc-filter" className="sr-only">
                Filter documentation files
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]"
                  aria-hidden="true"
                />
                <input
                  id="doc-filter"
                  type="search"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter documents..."
                  className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pr-3 pl-9 text-xs text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] focus:border-[var(--focus-ring)] focus:outline-none"
                />
              </div>
            </div>

            {/* Mobile selector */}
            <div className="lg:hidden">
              <label
                htmlFor="mobile-doc-select"
                className="block text-xs font-medium text-[var(--fg-muted)]"
              >
                Document
              </label>
              <select
                id="mobile-doc-select"
                value={activeDoc.id}
                onChange={(e) => onSelectDoc(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--fg-primary)]"
              >
                {filteredDocs.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title} ({doc.path})
                  </option>
                ))}
              </select>
            </div>

            {/* Desktop grouped list */}
            <div className="hidden space-y-5 lg:block">
              {filteredDocs.length === 0 ? (
                <p className="text-xs text-[var(--fg-muted)]">
                  No documents match &ldquo;{filterText}&rdquo;.
                </p>
              ) : (
                CATEGORIES.map((category) => {
                  const docsInCategory = filteredDocs.filter(
                    (d) => d.category === category
                  );
                  if (docsInCategory.length === 0) return null;
                  return (
                    <div key={category}>
                      <div className="text-xs font-semibold text-[var(--fg-muted)]">
                        {category}
                      </div>
                      <ul className="mt-1.5 space-y-0.5">
                        {docsInCategory.map((doc) => {
                          const isSelected = doc.id === activeDoc.id;
                          return (
                            <li key={doc.id}>
                              <button
                                type="button"
                                onClick={() => onSelectDoc(doc.id)}
                                aria-current={isSelected ? 'page' : undefined}
                                className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-[var(--bg-surface-muted)] text-[var(--fg-primary)] font-semibold'
                                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--fg-primary)]'
                                }`}
                              >
                                <FileText
                                  className="h-3.5 w-3.5 shrink-0 opacity-70"
                                  aria-hidden="true"
                                />
                                <span className="truncate">{doc.title}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* Document Article */}
        <article className="min-w-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 lg:col-span-9">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-4 text-xs text-[var(--fg-muted)]">
            <span className="font-mono text-[var(--fg-primary)]">
              {activeDoc.path}
            </span>
            <span>
              {activeDoc.category} · Live repository source
            </span>
          </div>

          <div className="max-w-[74ch]">
            {blocks.map((block, idx) => renderBlock(block, idx))}
          </div>
        </article>
      </div>
    </div>
  );
};
