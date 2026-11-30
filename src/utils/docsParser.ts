export interface RoadmapSlice {
  number: string;
  name: string;
  deliverable: string;
  acceptanceGate: string;
}

export interface FeatureRow {
  capability: string;
  primaryLayer: string;
  layers: string[];
  targetSlice: string;
  evidence: string;
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string; id: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'code'; language: string; content: string }
  | { type: 'hr' };

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(trimmed);
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

export function parseRoadmapSlices(markdown: string): RoadmapSlice[] {
  const lines = markdown.split(/\r?\n/);
  const slices: RoadmapSlice[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('|') || isTableSeparator(line)) continue;
    const cells = splitTableRow(line);
    if (cells.length < 3) continue;
    if (cells[0].toLowerCase() === 'slice') continue;

    const match = cells[0].match(/^(\d{2})\s+(.+)$/);
    if (!match) continue;

    slices.push({
      number: match[1],
      name: match[2].trim(),
      deliverable: cells[1],
      acceptanceGate: cells[2],
    });
  }

  return slices;
}

export function parseFeatureMatrix(markdown: string): FeatureRow[] {
  const lines = markdown.split(/\r?\n/);
  const rows: FeatureRow[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('|') || isTableSeparator(line)) continue;
    const cells = splitTableRow(line);
    if (cells.length < 4) continue;
    if (cells[0].toLowerCase() === 'capability') continue;

    const primaryLayer = cells[1];
    const layers = primaryLayer
      .split('/')
      .map((part) => part.replace(/\bas appropriate\b/i, '').trim())
      .filter(Boolean)
      .map((part) => {
        const lower = part.toLowerCase();
        if (lower.includes('core')) return 'Core';
        if (lower.includes('renderer')) return 'Renderer';
        if (lower.includes('studio')) return 'Studio';
        if (lower.includes('connect')) return 'Connect';
        if (lower.includes('format')) return 'Formats';
        if (lower.includes('cloud')) return 'Cloud';
        if (lower.includes('sdk')) return 'SDK';
        if (lower.includes('geometry')) return 'Geometry';
        if (lower.includes('adapter')) return 'Adapters';
        return part;
      });

    rows.push({
      capability: cells[0],
      primaryLayer,
      layers: Array.from(new Set(layers)),
      targetSlice: cells[2],
      evidence: cells[3],
    });
  }

  return rows;
}

export function filterFeatures(
  rows: FeatureRow[],
  layerFilter: string,
  searchQuery: string
): FeatureRow[] {
  const q = searchQuery.trim().toLowerCase();
  return rows.filter((row) => {
    const matchesLayer =
      layerFilter === 'All' ||
      row.layers.some((layer) => layer.toLowerCase() === layerFilter.toLowerCase());
    if (!matchesLayer) return false;
    if (!q) return true;
    return (
      row.capability.toLowerCase().includes(q) ||
      row.primaryLayer.toLowerCase().includes(q) ||
      row.targetSlice.toLowerCase().includes(q) ||
      row.evidence.toLowerCase().includes(q)
    );
  });
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Skip raw HTML wrapper lines from README.md banner block cleanly
    if (
      trimmed.startsWith('<div') ||
      trimmed === '</div>' ||
      trimmed.startsWith('<img') ||
      trimmed.startsWith('<p>') ||
      trimmed === '</p>' ||
      trimmed.startsWith('<p><a') ||
      trimmed.startsWith('<h3>')
    ) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^-{3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim() || 'text';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // consume closing fence
      blocks.push({ type: 'code', language, content: codeLines.join('\n') });
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3;
      const text = headingMatch[2].trim();
      blocks.push({ type: 'heading', level, text, id: slugifyHeading(text) });
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', text: quoteLines.join(' ') });
      continue;
    }

    // Table
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(trimmed);
      i += 2; // skip header & separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Unordered or ordered list
    if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const ordered = /^\d+\.\s+/.test(trimmed);
      const items: string[] = [];
      while (
        i < lines.length &&
        (ordered
          ? /^\d+\.\s+/.test(lines[i].trim())
          : /^[-*]\s+/.test(lines[i].trim()))
      ) {
        items.push(lines[i].trim().replace(ordered ? /^\d+\.\s+/ : /^[-*]\s+/, ''));
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Image-only markdown line (e.g. ![alt](assets/banner.svg)) -> skip inline in prose since banner renders cleanly in Overview/Design
    if (/^!\[.*\]\(.*\)$/.test(trimmed)) {
      i++;
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('>') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('|') &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^-{3,}$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
    }
  }

  return blocks;
}
