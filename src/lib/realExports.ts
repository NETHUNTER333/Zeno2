import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import PptxGenJS from 'pptxgenjs';
import { jsPDF } from 'jspdf';

function slugFileName(raw: string, fallback = 'document'): string {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 56);
  return s || fallback;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 500);
}

function stripInlineMarkdown(raw: string): string {
  return String(raw || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/#{1,6}\s+/g, '')
    .trim();
}

/** Real Microsoft Word (.docx) export using dolanmiu/docx. */
export async function exportMarkdownToDocx(title: string, markdown: string): Promise<void> {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const children: Paragraph[] = [
    new Paragraph({
      text: title || 'Document',
      heading: HeadingLevel.TITLE,
      spacing: { after: 240 },
    }),
  ];

  let inCodeBlock = false;
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line.trim().startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (!line.trim()) {
      children.push(new Paragraph({ text: '', spacing: { after: 80 } }));
      continue;
    }
    if (inCodeBlock) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: line, font: 'Courier New', size: 19, color: '1e293b' })],
          spacing: { after: 40 },
        })
      );
      continue;
    }
    if (line.startsWith('### ')) {
      children.push(
        new Paragraph({
          text: stripInlineMarkdown(line.slice(4)),
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 160, after: 80 },
        })
      );
    } else if (line.startsWith('## ')) {
      children.push(
        new Paragraph({
          text: stripInlineMarkdown(line.slice(3)),
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 100 },
        })
      );
    } else if (line.startsWith('# ')) {
      children.push(
        new Paragraph({
          text: stripInlineMarkdown(line.slice(2)),
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        })
      );
    } else if (/^\s*[-*•]\s+/.test(line)) {
      children.push(
        new Paragraph({
          text: stripInlineMarkdown(line.replace(/^\s*[-*•]\s+/, '')),
          bullet: { level: 0 },
          spacing: { after: 60 },
        })
      );
    } else if (/^\s*\d+\.\s+/.test(line)) {
      children.push(
        new Paragraph({
          text: stripInlineMarkdown(line),
          indent: { left: 320 },
          spacing: { after: 60 },
        })
      );
    } else {
      const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
      const runs = parts
        .filter(Boolean)
        .map((part) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return new TextRun({ text: part.slice(2, -2), bold: true });
          }
          if (part.startsWith('`') && part.endsWith('`')) {
            return new TextRun({ text: part.slice(1, -1), font: 'Courier New', size: 20 });
          }
          return new TextRun({ text: part });
        });
      children.push(
        new Paragraph({
          children: runs,
          alignment: AlignmentType.LEFT,
          spacing: { after: 100 },
        })
      );
    }
  }

  const doc = new Document({
    creator: 'Kinich Workspace',
    title: title || 'Document',
    sections: [{ children }],
  });

  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, `${slugFileName(title)}.docx`);
}

interface SlideChunk {
  heading: string;
  bullets: string[];
}

function splitMarkdownIntoSlides(title: string, markdown: string): SlideChunk[] {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const slides: SlideChunk[] = [];
  let current: SlideChunk | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('```')) continue;
    const hMatch = line.match(/^#{1,3}\s+(.+)/);
    if (hMatch) {
      if (current && current.bullets.length > 0) slides.push(current);
      current = { heading: stripInlineMarkdown(hMatch[1]).slice(0, 72), bullets: [] };
      continue;
    }
    const clean = stripInlineMarkdown(line.replace(/^[-*•]\s+/, '').replace(/^\d+\.\s+/, ''));
    if (!clean) continue;
    if (!current) {
      current = { heading: title || 'Overview', bullets: [] };
    }
    current.bullets.push(clean.slice(0, 220));
    if (current.bullets.length >= 6) {
      slides.push(current);
      current = { heading: `${current.heading} (cont.)`, bullets: [] };
    }
  }
  if (current && current.bullets.length > 0) slides.push(current);
  if (slides.length === 0) {
    slides.push({
      heading: title || 'Summary',
      bullets: [stripInlineMarkdown(markdown).slice(0, 240) || 'No content available.'],
    });
  }
  return slides.slice(0, 24);
}

/** Real PowerPoint (.pptx) 16:9 slide deck export using gitbrent/PptxGenJS. */
export async function exportMarkdownToPptx(title: string, markdown: string): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = title || 'Presentation';
  pptx.author = 'Kinich Workspace';

  // Cover Slide
  const cover = pptx.addSlide();
  cover.background = { color: '0F172A' };
  cover.addText(title || 'Presentation Deck', {
    x: 0.9,
    y: 2.3,
    w: 11.4,
    h: 1.4,
    fontSize: 38,
    bold: true,
    color: 'FFFFFF',
    fontFace: 'Arial',
  });
  cover.addText(`Generated ${new Date().toLocaleDateString()}`, {
    x: 0.9,
    y: 4.0,
    w: 8,
    h: 0.5,
    fontSize: 15,
    color: '94A3B8',
    fontFace: 'Arial',
  });
  cover.addShape('rect', { x: 0.9, y: 3.75, w: 1.4, h: 0.06, fill: { color: 'FC4C01' } });

  const slides = splitMarkdownIntoSlides(title, markdown);
  slides.forEach((sc, idx) => {
    const s = pptx.addSlide();
    s.background = { color: 'FFFFFF' };
    s.addShape('rect', { x: 0, y: 0, w: 13.33, h: 0.08, fill: { color: '0F172A' } });
    s.addText(sc.heading, {
      x: 0.75,
      y: 0.55,
      w: 11.8,
      h: 0.8,
      fontSize: 24,
      bold: true,
      color: '0F172A',
      fontFace: 'Arial',
    });
    s.addShape('line', {
      x: 0.75,
      y: 1.38,
      w: 11.8,
      h: 0,
      line: { color: 'E2E8F0', width: 1 },
    });
    const bulletItems = sc.bullets.map((b) => ({
      text: b,
      options: { bullet: true, spaceAfter: 10 },
    }));
    s.addText(bulletItems, {
      x: 0.8,
      y: 1.65,
      w: 11.6,
      h: 4.9,
      fontSize: 16,
      color: '334155',
      fontFace: 'Arial',
      valign: 'top',
    });
    s.addText(`${idx + 1} / ${slides.length}`, {
      x: 11.2,
      y: 6.9,
      w: 1.4,
      h: 0.35,
      fontSize: 10,
      color: '94A3B8',
      align: 'right',
    });
  });

  await pptx.writeFile({ fileName: `${slugFileName(title)}.pptx` });
}

/** Clean multi-page PDF export using jsPDF. */
export function exportMarkdownToPdf(title: string, markdown: string): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxW = pageW - margin * 2;
  let y = 58;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(title || 'Document', maxW);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 22 + 12;

  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageW - margin, y);
  y += 18;

  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      y += 8;
      continue;
    }
    const isHeading = /^#{1,3}\s+/.test(line);
    const clean = stripInlineMarkdown(line);
    doc.setFont('helvetica', isHeading ? 'bold' : 'normal');
    doc.setFontSize(isHeading ? 12.5 : 10.5);
    doc.setTextColor(isHeading ? 15 : 51, isHeading ? 23 : 65, isHeading ? 42 : 85);
    const wrapped = doc.splitTextToSize(clean, maxW);
    for (const wLine of wrapped) {
      if (y > pageH - 48) {
        doc.addPage();
        y = 52;
      }
      doc.text(wLine, margin, y);
      y += isHeading ? 18 : 15;
    }
    if (isHeading) y += 4;
  }

  doc.save(`${slugFileName(title)}.pdf`);
}

export function exportMarkdownToTextFile(
  title: string,
  content: string,
  ext: 'md' | 'txt' | 'html'
): void {
  const mime =
    ext === 'html'
      ? 'text/html;charset=utf-8'
      : ext === 'md'
      ? 'text/markdown;charset=utf-8'
      : 'text/plain;charset=utf-8';
  const body =
    ext === 'html'
      ? `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:system-ui,-apple-system,sans-serif;max-width:740px;margin:40px auto;padding:0 20px;line-height:1.65;color:#0f172a}pre{background:#f1f5f9;padding:12px;border-radius:8px;overflow:auto}</style></head><body><h1>${title}</h1><pre style="white-space:pre-wrap;background:transparent;padding:0;font-family:inherit">${content.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre></body></html>`
      : content;
  triggerBlobDownload(new Blob([body], { type: mime }), `${slugFileName(title)}.${ext}`);
}

export interface FlashcardPair {
  front: string;
  back: string;
}

/** Extracts Q/A flashcards from markdown text (bullets, definitions, bold terms). */
export function extractFlashcardsFromMarkdown(markdown: string): FlashcardPair[] {
  const cards: FlashcardPair[] = [];
  const lines = String(markdown || '').split('\n');
  for (const raw of lines) {
    const line = raw.trim().replace(/^[-*•\d.]+\s+/, '');
    if (line.length < 8) continue;
    const boldDef = line.match(/^\*\*([^*]{2,72})\*\*\s*[:\-–—]\s*(.{6,260})$/);
    if (boldDef) {
      cards.push({ front: boldDef[1].trim(), back: stripInlineMarkdown(boldDef[2]) });
      continue;
    }
    const colonDef = line.match(/^([A-Z][^:]{2,56}):\s+(.{8,240})$/);
    if (colonDef && !colonDef[1].startsWith('http')) {
      cards.push({ front: colonDef[1].trim(), back: stripInlineMarkdown(colonDef[2]) });
    }
  }
  if (cards.length === 0) {
    const paragraphs = String(markdown || '')
      .split(/\n{2,}/)
      .map((p) => stripInlineMarkdown(p))
      .filter((p) => p.length > 20)
      .slice(0, 6);
    paragraphs.forEach((p, idx) => {
      cards.push({ front: `Key concept ${idx + 1}`, back: p.slice(0, 240) });
    });
  }
  return cards.slice(0, 60);
}

/** Exports an Anki-importable tab-separated (.tsv) deck file. */
export function exportAnkiDeckTsv(title: string, markdown: string): number {
  const cards = extractFlashcardsFromMarkdown(markdown);
  const sanitize = (s: string) => s.replace(/[\t\r\n]+/g, ' ').trim();
  const rows = cards.map((c) => `${sanitize(c.front)}\t${sanitize(c.back)}`).join('\n');
  triggerBlobDownload(
    new Blob([rows], { type: 'text/tab-separated-values;charset=utf-8' }),
    `${slugFileName(title)}-anki-deck.tsv`
  );
  return cards.length;
}

export type CitationStyle = 'apa' | 'mla' | 'ieee' | 'chicago' | 'bibtex';

export interface CitationMetadata {
  title: string;
  author?: string;
  year?: string;
  source?: string;
  url?: string;
}

export function formatAcademicCitation(meta: CitationMetadata, style: CitationStyle): string {
  const title = (meta.title || 'Untitled Document').trim();
  const author = (meta.author || 'Kinich Research').trim();
  const year = (meta.year || String(new Date().getFullYear())).trim();
  const source = (meta.source || 'Web Resource').trim();
  const url = (meta.url || '').trim();
  const accessed = new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const key = `${author.split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, '') || 'ref'}${year}`;

  switch (style) {
    case 'apa':
      return `${author}. (${year}). ${title}. ${source}.${url ? ` ${url}` : ''}`;
    case 'mla':
      return `${author}. "${title}." ${source}, ${year}.${url ? ` ${url}.` : ''} Accessed ${accessed}.`;
    case 'ieee':
      return `[1] ${author}, "${title}," ${source}, ${year}.${url ? ` [Online]. Available: ${url}` : ''}`;
    case 'chicago':
      return `${author}. "${title}." ${source} (${year}).${url ? ` ${url}.` : ''}`;
    case 'bibtex':
      return [
        `@misc{${key},`,
        `  author = {${author}},`,
        `  title = {${title}},`,
        `  year = {${year}},`,
        `  howpublished = {${source}},`,
        ...(url ? [`  url = {${url}},`] : []),
        `  note = {Accessed: ${accessed}}`,
        `}`,
      ].join('\n');
  }
}

export function downloadBibtexFile(meta: CitationMetadata): void {
  const bib = formatAcademicCitation(meta, 'bibtex');
  triggerBlobDownload(
    new Blob([bib], { type: 'application/x-bibtex;charset=utf-8' }),
    `${slugFileName(meta.title)}.bib`
  );
}
