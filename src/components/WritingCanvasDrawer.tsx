import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import {
  downloadBibtexFile,
  exportAnkiDeckTsv,
  exportMarkdownToDocx,
  exportMarkdownToPdf,
  exportMarkdownToPptx,
  exportMarkdownToTextFile,
  formatAcademicCitation,
  type CitationStyle,
} from '../lib/realExports';
import { buildMemoryPromptBlock } from '../lib/userMemoryStore';
import { getActiveProjectSpace, retrieveProjectContextBlock } from '../lib/projectSpacesStore';
import { callQuickChatAi } from '../lib/quickAiCall';

export interface CanvasVersionSnapshot {
  id: string;
  label: string;
  content: string;
  timestamp: number;
}

interface WritingCanvasDrawerProps {
  open: boolean;
  isDark: boolean;
  initialTitle: string;
  initialContent: string;
  onClose: () => void;
  onContentChange?: (title: string, content: string) => void;
}

const DRAFT_STORAGE_KEY = 'kinich_writing_canvas_draft_v1';

function formatMarkdownForPreview(raw: string): string {
  return String(raw || '')
    .replace(/```svg-render[\s\S]*?```/gi, '\n> *Diagram omitted from text preview.*\n')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '\n> *Diagram omitted from text preview.*\n')
    .replace(/<svg\b[^>]*$/gi, '\n> *Diagram omitted from text preview.*\n');
}

export const WritingCanvasDrawer: React.FC<WritingCanvasDrawerProps> = ({
  open,
  isDark,
  initialTitle,
  initialContent,
  onClose,
}) => {
  const [title, setTitle] = useState(initialTitle || 'Untitled');
  const [content, setContent] = useState(initialContent || '');
  const [viewMode, setViewMode] = useState<'edit' | 'split' | 'preview'>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return initialContent?.trim() ? 'preview' : 'edit';
    }
    return 'edit';
  });
  const [versions, setVersions] = useState<CanvasVersionSnapshot[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [popup, setPopup] = useState<'none' | 'export' | 'history' | 'cite'>('none');
  const [citeStyle, setCiteStyle] = useState<CitationStyle>('apa');
  const [customEditPrompt, setCustomEditPrompt] = useState('');
  const [isRewriting, setIsRewriting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 768;
    setMenuOpen(false);
    setPopup('none');
    if (initialContent && initialContent.trim()) {
      setTitle(initialTitle || 'Untitled');
      setContent(initialContent);
      setViewMode(isNarrow ? 'preview' : 'split');
      setVersions([
        {
          id: `v_${Date.now()}`,
          label: 'Initial draft',
          content: initialContent,
          timestamp: Date.now(),
        },
      ]);
      return;
    }
    setViewMode(isNarrow ? 'edit' : 'edit');
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.content) {
          setTitle(parsed.title || 'Untitled');
          setContent(parsed.content);
          setVersions(Array.isArray(parsed.versions) ? parsed.versions : []);
        }
      }
    } catch {}
  }, [open, initialTitle, initialContent]);

  useEffect(() => {
    if (!open) return;
    try {
      window.localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ title, content, versions: versions.slice(0, 12) })
      );
    } catch {}
  }, [open, title, content, versions]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (popup !== 'none') setPopup('none');
        else if (menuOpen) setMenuOpen(false);
        else onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, popup, menuOpen, onClose]);

  const previewMarkdown = useMemo(() => formatMarkdownForPreview(content), [content]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const pushSnapshot = (label: string, text: string) => {
    setVersions((prev) =>
      [{ id: `v_${Date.now()}`, label, content: text, timestamp: Date.now() }, ...prev].slice(0, 12)
    );
  };

  const copyText = async (text: string, msg = 'Copied') => {
    try {
      await navigator.clipboard.writeText(text);
      flash(msg);
    } catch {}
  };

  const runAiRewrite = async (instruction: string, label: string) => {
    const el = textareaRef.current;
    const selStart = el ? el.selectionStart : 0;
    const selEnd = el ? el.selectionEnd : 0;
    const hasSelection = viewMode !== 'preview' && selEnd > selStart;
    const targetText = hasSelection ? content.slice(selStart, selEnd) : content;
    if (!targetText.trim() || isRewriting) return;

    setIsRewriting(true);
    pushSnapshot(`Before ${label.toLowerCase()}`, content);

    try {
      const memBlock = buildMemoryPromptBlock();
      const projBlock = retrieveProjectContextBlock(getActiveProjectSpace(), instruction);
      const output = await callQuickChatAi({
        prompt: `${instruction}\n\nReturn ONLY the revised text with no preamble or surrounding quotes:\n\n${targetText}`,
        systemPrompt: [
          'You are a precise document editor. Return only the improved text preserving Markdown formatting and accuracy.',
          memBlock,
          projBlock,
        ]
          .filter(Boolean)
          .join('\n\n'),
      });
      if (!output) {
        flash('Could not revise right now');
        return;
      }
      const next = hasSelection
        ? content.slice(0, selStart) + output + content.slice(selEnd)
        : output;
      setContent(next);
      pushSnapshot(label, next);
      flash(hasSelection ? 'Selection updated' : 'Draft updated');
    } catch {
      flash('Connection error');
    } finally {
      setIsRewriting(false);
    }
  };

  if (!open) return null;

  const pageBg = isDark ? 'bg-[#09090b] text-neutral-100' : 'bg-white text-neutral-950';
  const softSurface = isDark ? 'bg-[#141417]' : 'bg-[#f4f4f5]';
  const border = isDark ? 'border-white/[0.1]' : 'border-black/[0.08]';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const popoverBg = isDark
    ? 'bg-[#16161a] border border-white/[0.12] text-neutral-100'
    : 'bg-white border border-black/[0.08] text-neutral-900';
  const primaryPill = isDark
    ? 'bg-neutral-100 text-neutral-950 hover:bg-white'
    : 'bg-neutral-950 text-white hover:bg-neutral-800';
  const pillBtn = `h-8 px-3.5 rounded-full text-[12.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
    isDark
      ? 'bg-white/[0.07] hover:bg-white/[0.12] text-neutral-200'
      : 'bg-[#f4f4f5] hover:bg-[#e4e4e7] text-neutral-800'
  }`;
  const menuItem = `w-full h-9 px-3 rounded-xl text-left text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-35 ${
    isDark ? 'hover:bg-white/[0.08] text-neutral-200' : 'hover:bg-neutral-100 text-neutral-800'
  }`;

  const citationText = formatAcademicCitation({ title }, citeStyle);

  return (
    <div className={`fixed inset-0 z-[120] flex flex-col w-full h-[100dvh] ${pageBg}`}>
      {/* Clean minimal header: Back | Mode pill | More popup */}
      <header className="shrink-0 pt-[env(safe-area-inset-top)]">
        <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-3">
          <button type="button" onClick={onClose} className={pillBtn}>
            Back
          </button>

          <div className={`flex items-center p-1 rounded-full ${softSurface}`}>
            {(['edit', 'split', 'preview'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-3.5 h-7 rounded-full text-[12px] font-medium capitalize cursor-pointer transition-colors ${
                  m === 'split' ? 'hidden md:inline-flex items-center' : 'inline-flex items-center'
                } ${
                  viewMode === m
                    ? isDark
                      ? 'bg-neutral-100 text-neutral-950'
                      : 'bg-white text-neutral-950 shadow-sm'
                    : muted
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className={`${pillBtn} px-3.5`}
              aria-label="Canvas options"
            >
              More
            </button>

            {menuOpen && (
              <div
                className={`absolute right-0 mt-2 w-56 p-2 rounded-3xl shadow-2xl z-50 flex flex-col gap-0.5 ${popoverBg}`}
              >
                <div className={`px-3 pt-1.5 pb-1 text-[11px] font-medium ${muted}`}>Quick edit</div>
                {[
                  { label: 'Shorter', inst: 'Make this text tighter and roughly 40% shorter while preserving key facts.' },
                  { label: 'Expand', inst: 'Expand this text with concrete detail and clear structure.' },
                  { label: 'Fix grammar', inst: 'Fix grammar, punctuation, and phrasing without changing meaning.' },
                  { label: 'Formal', inst: 'Rewrite this text in a crisp, professional tone.' },
                  { label: 'Summarize', inst: 'Summarize this text into concise bullet points.' },
                ].map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    disabled={isRewriting || !content.trim()}
                    onClick={() => {
                      setMenuOpen(false);
                      runAiRewrite(a.inst, a.label);
                    }}
                    className={menuItem}
                  >
                    {a.label}
                  </button>
                ))}

                <div className={`my-1.5 mx-2 border-t ${border}`} />

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    copyText(content);
                  }}
                  className={menuItem}
                >
                  Copy text
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setPopup('export');
                  }}
                  className={menuItem}
                >
                  Export file
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setPopup('history');
                  }}
                  className={menuItem}
                >
                  History
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setPopup('cite');
                  }}
                  className={menuItem}
                >
                  Citations
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Calm spacious document body */}
      <main className="flex-1 min-h-0 flex overflow-hidden">
        {(viewMode === 'edit' || viewMode === 'split') && (
          <div
            className={`flex-1 min-w-0 flex-col overflow-y-auto ${
              viewMode === 'split' ? `hidden md:flex border-r ${border}` : 'flex'
            }`}
          >
            <div className="w-full max-w-[68ch] mx-auto px-5 sm:px-8 pt-4 pb-8 flex-1 flex flex-col">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Untitled"
                className={`w-full bg-transparent text-[24px] sm:text-[28px] font-semibold tracking-[-0.025em] outline-none mb-4 ${
                  isDark ? 'text-white placeholder:text-neutral-600' : 'text-neutral-950 placeholder:text-neutral-300'
                }`}
              />
              <textarea
                ref={textareaRef}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Start writing..."
                className={`flex-1 w-full min-h-[55vh] resize-none outline-none bg-transparent text-[15.5px] leading-[1.75] ${
                  isDark ? 'text-neutral-200 placeholder:text-neutral-600' : 'text-neutral-800 placeholder:text-neutral-400'
                }`}
              />
            </div>
          </div>
        )}

        {(viewMode === 'preview' || viewMode === 'split') && (
          <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden">
            <div className="w-full max-w-[68ch] mx-auto px-5 sm:px-8 pt-4 pb-12">
              <h1 className="text-[24px] sm:text-[28px] font-semibold tracking-[-0.025em] mb-5 break-words">
                {title || 'Untitled'}
              </h1>
              <article
                className={`prose prose-sm sm:prose-base max-w-none break-words [overflow-wrap:anywhere] prose-pre:rounded-2xl prose-pre:overflow-x-auto prose-pre:max-w-full prose-code:break-all prose-table:block prose-table:overflow-x-auto ${
                  isDark ? 'prose-invert' : ''
                }`}
              >
                <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
                  {previewMarkdown || '*Nothing written yet.*'}
                </ReactMarkdown>
              </article>
            </div>
          </div>
        )}
      </main>

      {/* Cute rounded pill composer bar */}
      <footer className="shrink-0 px-4 sm:px-6 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {toast && (
          <div className="flex justify-center mb-2">
            <span className={`px-3.5 py-1 rounded-full text-[12px] font-medium ${softSurface} ${muted}`}>
              {toast}
            </span>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!customEditPrompt.trim()) return;
            runAiRewrite(customEditPrompt.trim(), 'Custom edit');
            setCustomEditPrompt('');
          }}
          className={`max-w-[620px] mx-auto h-12 pl-5 pr-1.5 rounded-full flex items-center gap-2 border ${border} ${softSurface} shadow-sm`}
        >
          <input
            type="text"
            value={customEditPrompt}
            onChange={(e) => setCustomEditPrompt(e.target.value)}
            placeholder="Ask to edit your draft..."
            className={`flex-1 min-w-0 bg-transparent text-[14px] outline-none ${
              isDark ? 'text-white placeholder:text-neutral-500' : 'text-neutral-950 placeholder:text-neutral-400'
            }`}
          />
          <button
            type="submit"
            disabled={isRewriting || !customEditPrompt.trim() || !content.trim()}
            className={`h-9 px-4 rounded-full text-[12.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-opacity disabled:opacity-35 ${primaryPill}`}
          >
            {isRewriting ? '…' : 'Edit'}
          </button>
        </form>
      </footer>

      {/* Soft rounded popup sheets for Export, History, Cite */}
      {popup !== 'none' && (
        <div
          className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-4 bg-black/35 backdrop-blur-[2px]"
          onClick={() => setPopup('none')}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl p-5 shadow-2xl flex flex-col gap-4 ${popoverBg}`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold tracking-[-0.01em] capitalize">
                {popup === 'export' ? 'Export draft' : popup === 'history' ? 'Saved versions' : 'Citations'}
              </h2>
              <button type="button" onClick={() => setPopup('none')} className={`${pillBtn} h-7 px-3 text-[12px]`}>
                Done
              </button>
            </div>

            {popup === 'export' && (
              <div className="grid grid-cols-1 gap-1.5">
                {[
                  {
                    label: 'Word document (.docx)',
                    run: async () => {
                      await exportMarkdownToDocx(title, content);
                      flash('Downloaded .docx');
                    },
                  },
                  {
                    label: 'PowerPoint slides (.pptx)',
                    run: async () => {
                      await exportMarkdownToPptx(title, content);
                      flash('Downloaded .pptx');
                    },
                  },
                  {
                    label: 'PDF document (.pdf)',
                    run: () => {
                      exportMarkdownToPdf(title, content);
                      flash('Downloaded .pdf');
                    },
                  },
                  {
                    label: 'Anki flashcards (.tsv)',
                    run: () => {
                      const n = exportAnkiDeckTsv(title, content);
                      flash(`Exported ${n} cards`);
                    },
                  },
                  {
                    label: 'Markdown (.md)',
                    run: () => {
                      exportMarkdownToTextFile(title, content, 'md');
                      flash('Downloaded .md');
                    },
                  },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={async () => {
                      await item.run();
                      setPopup('none');
                    }}
                    className={`h-11 px-4 rounded-2xl text-left text-[13.5px] font-medium cursor-pointer transition-colors ${softSurface} hover:opacity-85`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            {popup === 'history' && (
              <div className="max-h-72 overflow-y-auto flex flex-col gap-1.5">
                {versions.length === 0 ? (
                  <p className={`text-[13.5px] py-4 text-center ${muted}`}>No snapshots saved yet.</p>
                ) : (
                  versions.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setContent(v.content);
                        setPopup('none');
                        flash(`Restored "${v.label}"`);
                      }}
                      className={`p-3.5 rounded-2xl text-left cursor-pointer transition-colors ${softSurface} hover:opacity-85`}
                    >
                      <div className="text-[13.5px] font-medium truncate">{v.label}</div>
                      <div className={`text-[12px] mt-0.5 tabular-nums ${muted}`}>
                        {new Date(v.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
                        {v.content.trim().split(/\s+/).filter(Boolean).length} words
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}

            {popup === 'cite' && (
              <div className="flex flex-col gap-3">
                <div className={`flex items-center p-1 rounded-full overflow-x-auto ${softSurface}`}>
                  {(['apa', 'mla', 'ieee', 'chicago', 'bibtex'] as CitationStyle[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setCiteStyle(st)}
                      className={`flex-1 px-2.5 h-7 rounded-full text-[11px] uppercase font-medium cursor-pointer transition-colors ${
                        citeStyle === st
                          ? isDark
                            ? 'bg-neutral-100 text-neutral-950'
                            : 'bg-white text-neutral-950 shadow-sm'
                          : muted
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                <pre className={`text-[12px] font-mono whitespace-pre-wrap break-words p-4 rounded-2xl ${softSurface}`}>
                  {citationText}
                </pre>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(citationText, 'Citation copied')}
                    className={`flex-1 h-10 rounded-full text-[13px] font-medium cursor-pointer ${primaryPill}`}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadBibtexFile({ title });
                      flash('Downloaded .bib');
                    }}
                    className={`flex-1 h-10 rounded-full text-[13px] font-medium cursor-pointer ${softSurface}`}
                  >
                    Download .bib
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
