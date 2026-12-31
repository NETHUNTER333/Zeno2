import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  Layers,
  ListChecks,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '@/lib/apiBase';
import {
  onStudyFeedUpdated,
  STUDY_TOPIC_LIST,
  StudyFeedStore,
  type MicroLearningThread,
  type SavedStudyNote,
} from '@/lib/studyFeedStore';
import { cn } from '@/lib/utils';
import { MicroLearningThreadCard } from './MicroLearningThreadCard';
import { PomodoroStudyCard, type AmbientStreamItem } from './PomodoroStudyCard';
import { DailyTop3ThreadCard } from './DailyTop3ThreadCard';
import { Spinner } from '../ui/loader';

export interface StudyFeedCardItem {
  id: string;
  sourceId: string;
  sourceLabel: string;
  kind: 'youtube' | 'study-with-me' | 'rss';
  category: 'explainer' | 'study-with-me' | 'exam-alert' | 'digest';
  topics: string[];
  title: string;
  snippet?: string;
  url: string;
  domain: string;
  author?: string;
  thumbnailUrl?: string;
  publishedAt?: number;
  videoId?: string;
  embedUrl?: string;
}

interface VideoSummaryData {
  bullets: string[];
  chapters: Array<{ time: string; seconds: number; label: string }>;
  usedTranscript: boolean;
}

interface CurrentAffairsDigest {
  title: string;
  readTimeLabel: string;
  posts: Array<{ heading: string; body: string; examNote?: string }>;
}

type StudySection = 'daily' | 'videos' | 'study-with-me' | 'news' | 'micro' | 'notes';

interface StudyFeedViewProps {
  isDark: boolean;
  onDiscuss: (title: string, url: string, context: string) => void;
  onReadArticle: (item: { title: string; url: string; domain: string; snippet?: string }) => void;
  onNotice: (msg: string) => void;
}

const SECTION_TABS: Array<{ id: StudySection; label: string }> = [
  { id: 'daily', label: 'Daily Feed' },
  { id: 'videos', label: 'Concept Videos' },
  { id: 'study-with-me', label: 'Study With Me' },
  { id: 'news', label: 'News & Alerts' },
  { id: 'micro', label: 'Micro-Threads' },
  { id: 'notes', label: 'Notes & Deck' },
];

const CAP_OPTIONS = [10, 12, 15];

function formatRelative(ts?: number): string {
  if (!ts) return '';
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function downloadTextFile(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const StudyFeedView: React.FC<StudyFeedViewProps> = ({
  isDark,
  onDiscuss,
  onReadArticle,
  onNotice,
}) => {
  const [storeState, setStoreState] = useState(() => StudyFeedStore.getState());
  const [section, setSection] = useState<StudySection>('daily');
  const [items, setItems] = useState<StudyFeedCardItem[]>([]);
  const [ambientStreams, setAmbientStreams] = useState<AmbientStreamItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [playingVideos, setPlayingVideos] = useState<Record<string, { startSec: number }>>({});
  const [summaries, setSummaries] = useState<Record<string, VideoSummaryData>>({});
  const [summaryBusy, setSummaryBusy] = useState<Record<string, boolean>>({});
  const [summaryError, setSummaryError] = useState<Record<string, string>>({});

  const [digest, setDigest] = useState<CurrentAffairsDigest | null>(null);
  const [digestBusy, setDigestBusy] = useState(false);
  const [digestError, setDigestError] = useState<string | null>(null);

  const [genBusyFormat, setGenBusyFormat] = useState<'flashcard' | 'cheatsheet' | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  const [flippedCardIds, setFlippedCardIds] = useState<Set<string>>(() => new Set());
  const [notesFilter, setNotesFilter] = useState<'all' | 'note' | 'flashcard'>('all');

  useEffect(() => {
    const unsub = onStudyFeedUpdated(() => setStoreState(StudyFeedStore.getState()));
    return unsub;
  }, []);

  const surface = isDark ? 'bg-[#111114] border-white/[0.09]' : 'bg-white border-black/[0.08]';
  const subtle = isDark ? 'bg-white/[0.04] border-white/[0.08]' : 'bg-zinc-50 border-black/[0.06]';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';

  const topicsKey = storeState.selectedTopics.join('|');

  const fetchFeed = useCallback(
    async (targetSection: StudySection, forceRefresh = false) => {
      if (targetSection === 'micro' || targetSection === 'notes') return;
      setLoading(true);
      setFeedError(null);
      try {
        const res = await apiFetch('/api/study-feed/feed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            topics: storeState.selectedTopics,
            section: targetSection,
            dailyCap: storeState.dailyCap,
            forceRefresh,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          setFeedError(json?.error || 'Could not load study feed right now.');
          return;
        }
        const nextItems = Array.isArray(json.items) ? (json.items as StudyFeedCardItem[]) : [];
        if (targetSection === 'study-with-me') {
          setAmbientStreams(nextItems);
        } else {
          setItems(nextItems);
        }
      } catch {
        setFeedError('Network error while loading your study feed.');
      } finally {
        setLoading(false);
      }
    },
    [storeState.dailyCap, topicsKey] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (section === 'daily' || section === 'videos' || section === 'study-with-me' || section === 'news') {
      void fetchFeed(section, false);
    }
  }, [section, fetchFeed]);

  const microThreads = useMemo(
    () => StudyFeedStore.getAllMicroThreads(storeState.selectedTopics),
    [storeState.selectedTopics, storeState.customMicroThreads]
  );

  const readSet = useMemo(() => new Set(storeState.readItemIds), [storeState.readItemIds]);
  const masteredSet = useMemo(() => new Set(storeState.masteredThreadIds), [storeState.masteredThreadIds]);
  const readCountToday = items.filter((it) => readSet.has(it.id)).length;
  const effectiveDoneCount = Math.max(storeState.readItemIds.length, readCountToday);
  const cappedProgress = Math.min(storeState.dailyCap, effectiveDoneCount);

  const handleSaveNote = (payload: {
    kind: 'note' | 'flashcard';
    title: string;
    topic: string;
    front?: string;
    body: string;
    sourceUrl?: string;
    sourceLabel?: string;
    timestampSec?: number;
  }) => {
    StudyFeedStore.saveNoteOrFlashcard(payload);
    onNotice(payload.kind === 'flashcard' ? 'Saved to Flashcard Deck & Notes' : 'Saved to Notes & Bookmarks');
  };

  const handleLoadSummary = async (item: StudyFeedCardItem) => {
    if (!item.videoId || summaryBusy[item.id]) return;
    setSummaryBusy((p) => ({ ...p, [item.id]: true }));
    setSummaryError((p) => ({ ...p, [item.id]: '' }));
    try {
      const res = await apiFetch('/api/study-feed/video-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: item.videoId,
          title: item.title,
          channel: item.sourceLabel,
          snippet: item.snippet || '',
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setSummaryError((p) => ({
          ...p,
          [item.id]: json?.error || 'Could not generate video summary right now.',
        }));
        return;
      }
      setSummaries((p) => ({
        ...p,
        [item.id]: {
          bullets: Array.isArray(json.bullets) ? json.bullets : [],
          chapters: Array.isArray(json.chapters) ? json.chapters : [],
          usedTranscript: Boolean(json.usedTranscript),
        },
      }));
    } catch {
      setSummaryError((p) => ({
        ...p,
        [item.id]: 'Network error while summarizing video.',
      }));
    } finally {
      setSummaryBusy((p) => ({ ...p, [item.id]: false }));
    }
  };

  const handleGenerateCurrentAffairs = async () => {
    const newsItems = items.filter((it) => it.kind === 'rss').slice(0, 8);
    if (newsItems.length === 0 || digestBusy) return;
    setDigestBusy(true);
    setDigestError(null);
    try {
      const res = await apiFetch('/api/study-feed/current-affairs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topicFocus: storeState.selectedTopics.slice(0, 3).join(', '),
          headlines: newsItems.map((n) => ({
            title: n.title,
            source: n.sourceLabel,
            snippet: n.snippet || '',
            url: n.url,
          })),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setDigestError(json?.error || 'Could not create current affairs thread.');
        return;
      }
      setDigest({
        title: json.title,
        readTimeLabel: json.readTimeLabel || '1 min read',
        posts: Array.isArray(json.posts) ? json.posts : [],
      });
    } catch {
      setDigestError('Network error while building digest.');
    } finally {
      setDigestBusy(false);
    }
  };

  const handleGenerateMicroThread = async (format: 'flashcard' | 'cheatsheet') => {
    if (genBusyFormat) return;
    setGenBusyFormat(format);
    setGenError(null);
    const activeTopic = storeState.selectedTopics[Math.floor(Math.random() * storeState.selectedTopics.length)] || 'Physics';
    try {
      const res = await apiFetch('/api/study-feed/micro-thread', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, topic: activeTopic }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.thread) {
        setGenError(json?.error || 'Could not generate thread right now.');
        return;
      }
      const created: MicroLearningThread =
        format === 'flashcard'
          ? {
              id: `gen-fc-${Date.now().toString(36)}`,
              format: 'flashcard',
              topic: activeTopic,
              title: String(json.thread.title || `${activeTopic} Practice`),
              question: String(json.thread.question || ''),
              hint: json.thread.hint ? String(json.thread.hint) : undefined,
              steps: Array.isArray(json.thread.steps) ? json.thread.steps : [],
              answer: String(json.thread.answer || ''),
              createdAt: Date.now(),
            }
          : {
              id: `gen-cs-${Date.now().toString(36)}`,
              format: 'cheatsheet',
              topic: activeTopic,
              title: String(json.thread.title || `${activeTopic} Cheat Sheet`),
              subtitle: String(json.thread.subtitle || 'Quick revision deck'),
              slides: Array.isArray(json.thread.slides) ? json.thread.slides : [],
              createdAt: Date.now(),
            };
      StudyFeedStore.addCustomMicroThread(created);
      onNotice(format === 'flashcard' ? `Added ${activeTopic} flashcard thread` : `Added ${activeTopic} cheat sheet`);
    } catch {
      setGenError('Network error while generating study thread.');
    } finally {
      setGenBusyFormat(null);
    }
  };

  const handleExportNotes = () => {
    const notes = storeState.savedNotes;
    if (notes.length === 0) return;
    const md = notes
      .map((n) =>
        [
          `## ${n.kind === 'flashcard' ? '[Flashcard] ' : ''}${n.title}`,
          `*Topic:* #${n.topic}${n.sourceLabel ? ` · ${n.sourceLabel}` : ''}`,
          n.sourceUrl ? `*Source:* ${n.sourceUrl}` : '',
          '',
          n.front ? `**Question:** ${n.front}\n\n**Answer:** ${n.body}` : n.body,
        ]
          .filter(Boolean)
          .join('\n')
      )
      .join('\n\n---\n\n');
    downloadTextFile(`study-feed-notes-${new Date().toISOString().slice(0, 10)}.md`, md);
    onNotice(`Exported ${notes.length} saved study items`);
  };

  const filteredNotes = useMemo(() => {
    if (notesFilter === 'all') return storeState.savedNotes;
    return storeState.savedNotes.filter((n) => n.kind === notesFilter);
  }, [storeState.savedNotes, notesFilter]);

  const savedFlashcardCount = storeState.savedNotes.filter((n) => n.kind === 'flashcard').length;
  const savedNoteCount = storeState.savedNotes.filter((n) => n.kind === 'note').length;

  const renderVideoCard = (item: StudyFeedCardItem) => {
    const isPlaying = Boolean(playingVideos[item.id]);
    const startSec = playingVideos[item.id]?.startSec || 0;
    const summary = summaries[item.id];
    const isBusy = Boolean(summaryBusy[item.id]);
    const err = summaryError[item.id];
    const isDone = readSet.has(item.id);
    const rel = formatRelative(item.publishedAt);

    return (
      <article key={item.id} className={cn('rounded-[24px] border overflow-hidden', surface)}>
        <div className="aspect-video bg-zinc-950 relative">
          {isPlaying && item.embedUrl ? (
            <iframe
              key={`${item.id}-${startSec}`}
              title={item.title}
              src={`${item.embedUrl}&autoplay=1${startSec > 0 ? `&start=${startSec}` : ''}`}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          ) : (
            <button
              type="button"
              onClick={() => setPlayingVideos((p) => ({ ...p, [item.id]: { startSec: 0 } }))}
              className="group relative w-full h-full flex items-center justify-center cursor-pointer"
              aria-label={`Play distraction-free video: ${item.title}`}
            >
              {item.thumbnailUrl && (
                <img
                  src={item.thumbnailUrl}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="w-full h-full object-cover opacity-85 group-hover:opacity-100 transition-opacity"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
              <span className="relative z-10 size-12 rounded-full bg-white text-zinc-950 inline-flex items-center justify-center shadow-lg transition-transform duration-150 group-hover:scale-105">
                <Play className="size-5 fill-current ml-0.5" />
              </span>
              <span className="absolute bottom-3 left-3.5 text-[12px] font-medium text-white/90">
                No recommendations · Plays inline
              </span>
            </button>
          )}
        </div>

        <div className="p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={cn('flex items-center gap-2 text-[12px]', muted)}>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{item.sourceLabel}</span>
              <span aria-hidden="true">·</span>
              <span>#{item.topics[0] || 'Study'}</span>
              {rel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{rel}</span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => StudyFeedStore.markItemRead(item.id)}
              className={cn(
                'inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer transition-colors',
                isDone ? (isDark ? 'text-emerald-400' : 'text-emerald-700') : muted
              )}
            >
              <CheckCircle2 className="size-3.5" />
              {isDone ? 'Done' : 'Mark done'}
            </button>
          </div>

          <h3 className="text-[16px] font-semibold tracking-[-0.015em] leading-snug">{item.title}</h3>
          {item.snippet && !summary && (
            <p className={cn('text-[13.5px] leading-relaxed line-clamp-2', muted)}>{item.snippet}</p>
          )}

          {/* AI Summary & Chapters panel */}
          {summary && (
            <div className={cn('rounded-2xl border p-4 space-y-3', subtle)}>
              <div className={cn('text-[12px] font-medium', muted)}>
                {summary.usedTranscript ? 'Transcript summary & chapters' : 'Preview guide & checkpoints'}
              </div>
              <ul className="space-y-1.5 text-[13.5px] leading-relaxed list-disc pl-5">
                {summary.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
              {summary.chapters.length > 0 && (
                <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-wrap gap-1.5">
                  {summary.chapters.map((ch) => (
                    <button
                      key={`${ch.time}-${ch.label}`}
                      type="button"
                      onClick={() => {
                        setPlayingVideos((p) => ({ ...p, [item.id]: { startSec: ch.seconds } }));
                        StudyFeedStore.markItemRead(item.id);
                      }}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[12px] cursor-pointer transition-colors',
                        isDark
                          ? 'bg-[#09090b] border-white/[0.1] hover:bg-white/[0.08]'
                          : 'bg-white border-black/[0.08] hover:bg-zinc-100'
                      )}
                    >
                      <span className="font-mono tabular-nums font-semibold">{ch.time}</span>
                      <span className={muted}>{ch.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {err && <p className={cn('text-[12.5px]', isDark ? 'text-amber-300' : 'text-amber-700')}>{err}</p>}

          <div
            className={cn(
              'pt-3 border-t flex flex-wrap items-center justify-between gap-2',
              isDark ? 'border-white/[0.07]' : 'border-black/[0.06]'
            )}
          >
            <button
              type="button"
              onClick={() => void handleLoadSummary(item)}
              disabled={isBusy}
              className={cn(
                'h-9 px-3.5 rounded-xl text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 whitespace-nowrap',
                isDark ? 'bg-white text-zinc-950 hover:bg-zinc-200' : 'bg-zinc-950 text-white hover:bg-zinc-800'
              )}
            >
              {isBusy ? <Spinner size="sm" /> : <ListChecks className="size-3.5" />}
              {summary ? 'Summary ready' : 'Summary & Chapters'}
            </button>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  handleSaveNote({
                    kind: 'note',
                    title: item.title,
                    topic: item.topics[0] || 'Video',
                    body: summary
                      ? `### Takeaways\n${summary.bullets.map((b) => `- ${b}`).join('\n')}\n\n### Chapters\n${summary.chapters.map((c) => `- **${c.time}** ${c.label}`).join('\n')}`
                      : item.snippet || `Educational video by ${item.sourceLabel}`,
                    sourceUrl: item.url,
                    sourceLabel: item.sourceLabel,
                    timestampSec: startSec > 0 ? startSec : undefined,
                  })
                }
                className={cn(
                  'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                  muted,
                  isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
                )}
              >
                <BookmarkPlus className="size-3.5" />
                Save note
              </button>
              <button
                type="button"
                onClick={() =>
                  handleSaveNote({
                    kind: 'flashcard',
                    title: item.title,
                    topic: item.topics[0] || 'Video',
                    front: `Key concept from "${item.title}" (${item.sourceLabel})?`,
                    body: summary
                      ? summary.bullets.join('\n')
                      : item.snippet || 'Review key idea from this explainer video.',
                    sourceUrl: item.url,
                    sourceLabel: item.sourceLabel,
                  })
                }
                className={cn(
                  'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                  muted,
                  isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
                )}
              >
                <Layers className="size-3.5" />
                Card
              </button>
              <button
                type="button"
                onClick={() =>
                  onDiscuss(
                    item.title,
                    item.url,
                    summary ? summary.bullets.join(' ') : item.snippet || `Explainer by ${item.sourceLabel}`
                  )
                }
                className={cn(
                  'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                  muted,
                  isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
                )}
              >
                <MessageCircle className="size-3.5" />
                Discuss
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  };

  const renderNewsCard = (item: StudyFeedCardItem) => {
    const isDone = readSet.has(item.id);
    const rel = formatRelative(item.publishedAt);
    const kindLabel = item.category === 'exam-alert' ? 'Exam & Career Alert' : 'Editorial Digest';

    return (
      <article key={item.id} className={cn('rounded-[24px] border p-5 space-y-3', surface)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={cn('flex items-center gap-2 text-[12px]', muted)}>
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">{item.sourceLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{kindLabel}</span>
            {rel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{rel}</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => StudyFeedStore.markItemRead(item.id)}
            className={cn(
              'inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer transition-colors',
              isDone ? (isDark ? 'text-emerald-400' : 'text-emerald-700') : muted
            )}
          >
            <CheckCircle2 className="size-3.5" />
            {isDone ? 'Read' : 'Mark read'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            StudyFeedStore.markItemRead(item.id);
            onReadArticle({
              title: item.title,
              url: item.url,
              domain: item.domain,
              snippet: item.snippet,
            });
          }}
          className="text-left block w-full space-y-1.5 cursor-pointer group"
        >
          <h3 className="text-[16px] font-semibold tracking-[-0.015em] leading-snug group-hover:underline">
            {item.title}
          </h3>
          {item.snippet && <p className={cn('text-[13.5px] leading-relaxed line-clamp-3', muted)}>{item.snippet}</p>}
        </button>

        <div
          className={cn(
            'pt-3 border-t flex flex-wrap items-center justify-between gap-2',
            isDark ? 'border-white/[0.07]' : 'border-black/[0.06]'
          )}
        >
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => {
                StudyFeedStore.markItemRead(item.id);
                onReadArticle({
                  title: item.title,
                  url: item.url,
                  domain: item.domain,
                  snippet: item.snippet,
                });
              }}
              className={cn(
                'h-9 px-3.5 rounded-xl text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                isDark ? 'bg-white text-zinc-950 hover:bg-zinc-200' : 'bg-zinc-950 text-white hover:bg-zinc-800'
              )}
            >
              <BookOpen className="size-3.5" />
              Clean read
            </button>
            <button
              type="button"
              onClick={() =>
                handleSaveNote({
                  kind: 'note',
                  title: item.title,
                  topic: item.topics[0] || 'CurrentAffairs',
                  body: item.snippet || `Article from ${item.sourceLabel}`,
                  sourceUrl: item.url,
                  sourceLabel: item.sourceLabel,
                })
              }
              className={cn(
                'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                muted,
                isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
              )}
            >
              <BookmarkPlus className="size-3.5" />
              Save note
            </button>
            <button
              type="button"
              onClick={() => onDiscuss(item.title, item.url, item.snippet || `From ${item.sourceLabel}`)}
              className={cn(
                'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                muted,
                isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
              )}
            >
              <MessageCircle className="size-3.5" />
              Discuss
            </button>
          </div>
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              'size-9 rounded-xl inline-flex items-center justify-center transition-colors',
              muted,
              isDark ? 'hover:bg-white/[0.07] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
            )}
            aria-label="Open original source"
            title="Open original source"
          >
            <ArrowUpRight className="size-4" />
          </a>
        </div>
      </article>
    );
  };

  const renderSavedNoteCard = (note: SavedStudyNote) => {
    const flipped = flippedCardIds.has(note.id);
    return (
      <article key={note.id} className={cn('rounded-[24px] border p-5 space-y-3', surface)}>
        <div className="flex items-center justify-between gap-2">
          <div className={cn('flex items-center gap-2 text-[12px]', muted)}>
            <span>{note.kind === 'flashcard' ? 'Flashcard' : 'Study Note'}</span>
            <span aria-hidden="true">·</span>
            <span>#{note.topic}</span>
            {note.sourceLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{note.sourceLabel}</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => StudyFeedStore.deleteSavedNote(note.id)}
            aria-label={`Delete ${note.title}`}
            className={cn(
              'size-8 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors',
              muted,
              isDark ? 'hover:bg-white/[0.08] hover:text-white' : 'hover:bg-zinc-100 hover:text-zinc-950'
            )}
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>

        <h3 className="text-[15.5px] font-semibold tracking-[-0.015em]">{note.title}</h3>

        {note.kind === 'flashcard' && note.front ? (
          <button
            type="button"
            onClick={() =>
              setFlippedCardIds((prev) => {
                const next = new Set(prev);
                if (next.has(note.id)) next.delete(note.id);
                else next.add(note.id);
                return next;
              })
            }
            className={cn(
              'w-full text-left rounded-2xl border p-4 cursor-pointer transition-colors space-y-1.5',
              subtle
            )}
          >
            <div className={cn('text-[11.5px] font-medium', muted)}>
              {flipped ? 'Answer (tap to show question)' : 'Question (tap to flip)'}
            </div>
            <p className="text-[14px] leading-relaxed whitespace-pre-line">
              {flipped ? note.body : note.front}
            </p>
          </button>
        ) : (
          <p className={cn('text-[13.5px] leading-relaxed whitespace-pre-line', isDark ? 'text-zinc-200' : 'text-zinc-800')}>
            {note.body}
          </p>
        )}

        {note.sourceUrl && (
          <a
            href={note.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={cn('inline-flex items-center gap-1 text-[12px] hover:underline', muted)}
          >
            <span>Open source</span>
            <ArrowUpRight className="size-3" />
          </a>
        )}
      </article>
    );
  };

  const hasRssInView = items.some((it) => it.kind === 'rss');

  return (
    <div className="max-w-3xl mx-auto space-y-5 pb-10">
      {/* Header & Anti-Distraction Daily Cap */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className={cn('flex items-center gap-2 text-[12.5px]', muted)}>
            <span>Distraction-Free Study Feed</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums font-medium">
              {cappedProgress} / {storeState.dailyCap} today
            </span>
          </div>
          <h1 className="text-[24px] font-bold tracking-[-0.03em] leading-tight">
            Focused Learning, No Infinite Scroll
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className={cn('flex items-center gap-1 p-1 rounded-lg', isDark ? 'bg-white/[0.06]' : 'bg-zinc-100')}
            role="group"
            aria-label="Daily feed limit"
            title="Daily feed limit"
          >
            {CAP_OPTIONS.map((cap) => {
              const active = storeState.dailyCap === cap;
              return (
                <button
                  key={cap}
                  type="button"
                  onClick={() => StudyFeedStore.setDailyCap(cap)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[12px] font-medium tabular-nums cursor-pointer transition-colors whitespace-nowrap',
                    active
                      ? isDark
                        ? 'bg-zinc-950 text-white'
                        : 'bg-white text-zinc-950 shadow-sm'
                      : muted
                  )}
                >
                  {cap}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void fetchFeed(section, true)}
            disabled={loading}
            className={cn(
              'h-9 px-3 rounded-xl border text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 whitespace-nowrap',
              isDark ? 'border-white/[0.12] hover:bg-white/[0.07]' : 'border-black/[0.09] hover:bg-zinc-100'
            )}
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
            Refresh
          </button>
        </div>
      </div>

      {/* Topic Filters */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {STUDY_TOPIC_LIST.map((topic) => {
            const active = storeState.selectedTopics.includes(topic.id);
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => StudyFeedStore.toggleTopic(topic.id)}
                title={topic.shortDesc}
                className={cn(
                  'shrink-0 h-8 px-3 rounded-lg text-[12px] font-medium border cursor-pointer transition-colors whitespace-nowrap',
                  active
                    ? isDark
                      ? 'bg-white text-zinc-950 border-white'
                      : 'bg-zinc-950 text-white border-zinc-950'
                    : isDark
                      ? 'bg-transparent border-white/[0.1] text-zinc-400 hover:text-zinc-100'
                      : 'bg-transparent border-black/[0.08] text-zinc-600 hover:text-zinc-950'
                )}
              >
                {topic.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section Segmented Navigation */}
      <div
        className={cn(
          'flex items-center gap-1 p-1 rounded-xl overflow-x-auto no-scrollbar',
          isDark ? 'bg-white/[0.05]' : 'bg-zinc-100'
        )}
        role="tablist"
        aria-label="Study feed sections"
      >
        {SECTION_TABS.map((tab) => {
          const active = section === tab.id;
          const badge =
            tab.id === 'notes' && storeState.savedNotes.length > 0 ? ` (${storeState.savedNotes.length})` : '';
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(tab.id)}
              className={cn(
                'shrink-0 px-3 py-2 rounded-lg text-[12.5px] font-medium cursor-pointer transition-colors whitespace-nowrap',
                active
                  ? isDark
                    ? 'bg-zinc-950 text-white'
                    : 'bg-white text-zinc-950 shadow-sm'
                  : muted
              )}
            >
              {tab.label}
              {badge}
            </button>
          );
        })}
      </div>

      {/* One-Minute Current Affairs Thread Digest CTA (for Daily & News) */}
      {(section === 'daily' || section === 'news') && hasRssInView && (
        <section className={cn('rounded-[24px] border p-5 space-y-3', surface)}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-[15px] font-semibold tracking-[-0.015em]">
                One-Minute Current Affairs
              </h2>
              <p className={cn('text-[12.5px]', muted)}>
                Condense today&apos;s live exam &amp; editorial headlines into a short break-sized thread.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleGenerateCurrentAffairs()}
              disabled={digestBusy}
              className={cn(
                'h-9 px-4 rounded-xl text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 whitespace-nowrap',
                isDark ? 'bg-white text-zinc-950 hover:bg-zinc-200' : 'bg-zinc-950 text-white hover:bg-zinc-800'
              )}
            >
              {digestBusy ? <Spinner size="sm" /> : <Sparkles className="size-3.5" />}
              {digest ? 'Refresh digest' : 'Build 1-min thread'}
            </button>
          </div>

          {digestError && (
            <p className={cn('text-[12.5px]', isDark ? 'text-amber-300' : 'text-amber-700')}>{digestError}</p>
          )}

          {digest && (
            <div className="pt-2 space-y-3">
              <div className={cn('text-[12px] font-medium', muted)}>
                {digest.title} · {digest.readTimeLabel}
              </div>
              <div className="space-y-2.5">
                {digest.posts.map((post, idx) => (
                  <div key={`${post.heading}-${idx}`} className={cn('rounded-2xl border p-3.5 space-y-1', subtle)}>
                    <div className="text-[13.5px] font-semibold">
                      {idx + 1}. {post.heading}
                    </div>
                    <p className={cn('text-[13px] leading-relaxed', isDark ? 'text-zinc-200' : 'text-zinc-800')}>
                      {post.body}
                    </p>
                    {post.examNote && (
                      <p className={cn('text-[12px] pt-1', muted)}>Exam angle: {post.examNote}</p>
                    )}
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  handleSaveNote({
                    kind: 'note',
                    title: digest.title,
                    topic: 'CurrentAffairs',
                    body: digest.posts
                      .map((p, i) => `${i + 1}. **${p.heading}** — ${p.body}${p.examNote ? ` (Exam note: ${p.examNote})` : ''}`)
                      .join('\n\n'),
                    sourceLabel: 'One-Minute Current Affairs',
                  })
                }
                className={cn(
                  'h-9 px-3.5 rounded-xl border text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors',
                  isDark ? 'border-white/[0.12] hover:bg-white/[0.07]' : 'border-black/[0.09] hover:bg-zinc-100'
                )}
              >
                <BookmarkPlus className="size-3.5" />
                Save digest to notes
              </button>
            </div>
          )}
        </section>
      )}

      {/* Study-With-Me Pomodoro Section */}
      {section === 'study-with-me' && (
        <PomodoroStudyCard
          streams={ambientStreams}
          sessionsToday={storeState.pomodoroSessionsToday}
          isDark={isDark}
          onCompleteSession={() => {
            StudyFeedStore.incrementPomodoro();
            onNotice('Pomodoro session complete!');
          }}
        />
      )}

      {/* Micro-Learning Thread Section */}
      {section === 'micro' && (
        <div className="space-y-4">
          <div className={cn('rounded-[24px] border p-4 flex flex-wrap items-center justify-between gap-3', surface)}>
            <div className="text-[13px]">
              <span className="font-semibold">Generate a new thread</span>
              <span className={muted}> from your active subjects ({storeState.selectedTopics.slice(0, 3).join(', ')})</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleGenerateMicroThread('flashcard')}
                disabled={Boolean(genBusyFormat)}
                className={cn(
                  'h-9 px-3.5 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 whitespace-nowrap',
                  isDark ? 'bg-white text-zinc-950 hover:bg-zinc-200' : 'bg-zinc-950 text-white hover:bg-zinc-800'
                )}
              >
                {genBusyFormat === 'flashcard' ? <Spinner size="sm" /> : <Plus className="size-3.5" />}
                Flashcard Thread
              </button>
              <button
                type="button"
                onClick={() => void handleGenerateMicroThread('cheatsheet')}
                disabled={Boolean(genBusyFormat)}
                className={cn(
                  'h-9 px-3.5 rounded-xl border text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 whitespace-nowrap',
                  isDark ? 'border-white/[0.12] hover:bg-white/[0.07]' : 'border-black/[0.09] hover:bg-zinc-100'
                )}
              >
                {genBusyFormat === 'cheatsheet' ? <Spinner size="sm" /> : <Plus className="size-3.5" />}
                Cheat Sheet
              </button>
            </div>
          </div>

          {genError && (
            <p className={cn('text-[12.5px] px-1', isDark ? 'text-amber-300' : 'text-amber-700')}>{genError}</p>
          )}

          {microThreads.map((thread) => (
            <MicroLearningThreadCard
              key={thread.id}
              thread={thread}
              isMastered={masteredSet.has(thread.id)}
              isDark={isDark}
              onToggleMastered={(id, mastered) => StudyFeedStore.setThreadMastered(id, mastered)}
              onSaveNote={(payload) => handleSaveNote(payload)}
              onDiscuss={(title, context) => onDiscuss(title, '', context)}
            />
          ))}
        </div>
      )}

      {/* Saved Notes & Flashcard Deck */}
      {section === 'notes' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className={cn('flex items-center gap-1 p-1 rounded-lg', isDark ? 'bg-white/[0.06]' : 'bg-zinc-100')}>
              {([
                { id: 'all', label: `All (${storeState.savedNotes.length})` },
                { id: 'flashcard', label: `Flashcards (${savedFlashcardCount})` },
                { id: 'note', label: `Notes (${savedNoteCount})` },
              ] as const).map((tab) => {
                const active = notesFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNotesFilter(tab.id)}
                    className={cn(
                      'px-3 py-1.5 rounded-md text-[12px] font-medium tabular-nums cursor-pointer transition-colors whitespace-nowrap',
                      active
                        ? isDark
                          ? 'bg-zinc-950 text-white'
                          : 'bg-white text-zinc-950 shadow-sm'
                        : muted
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {storeState.savedNotes.length > 0 && (
              <button
                type="button"
                onClick={handleExportNotes}
                className={cn(
                  'h-9 px-3.5 rounded-xl border text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap',
                  isDark ? 'border-white/[0.12] hover:bg-white/[0.07]' : 'border-black/[0.09] hover:bg-zinc-100'
                )}
              >
                <Download className="size-3.5" />
                Export Markdown
              </button>
            )}
          </div>

          {filteredNotes.length === 0 ? (
            <div className={cn('rounded-[24px] border p-8 text-center space-y-2', surface)}>
              <p className="text-[15px] font-semibold">No saved notes or flashcards yet</p>
              <p className={cn('text-[13px] max-w-md mx-auto', muted)}>
                Save any video summary, news article, or micro-learning thread to build your personal revision deck.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">{filteredNotes.map(renderSavedNoteCard)}</div>
          )}
        </div>
      )}

      {/* Main Capped Feed List (Daily, Concept Videos, News & Alerts) */}
      {(section === 'daily' || section === 'videos' || section === 'news') && (
        <div className="space-y-4">
          {loading && items.length === 0 ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className={cn(
                    'rounded-[24px] border p-5 h-36 animate-pulse',
                    isDark ? 'bg-[#111114] border-white/[0.07]' : 'bg-zinc-50 border-black/[0.05]'
                  )}
                />
              ))}
            </div>
          ) : feedError && items.length === 0 ? (
            <div className={cn('rounded-[24px] border p-6 text-center space-y-3', surface)}>
              <p className="text-[14px] font-semibold">{feedError}</p>
              <button
                type="button"
                onClick={() => void fetchFeed(section, true)}
                className={cn(
                  'h-9 px-4 rounded-xl text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer',
                  isDark ? 'bg-white text-zinc-950' : 'bg-zinc-950 text-white'
                )}
              >
                <RefreshCw className="size-3.5" />
                Retry
              </button>
            </div>
          ) : (
            <>
              {/* Pinned Daily Top 3 Thread inside Daily Feed */}
              {section === 'daily' && (
                <DailyTop3ThreadCard
                  isDark={isDark}
                  onNotice={onNotice}
                  onDiscuss={(title, url, context) => onDiscuss(title, url, context)}
                />
              )}

              {/* Include 1 Daily Study Prompt at the top of Daily Feed */}
              {section === 'daily' && microThreads[0] && (
                <MicroLearningThreadCard
                  thread={microThreads[0]}
                  isMastered={masteredSet.has(microThreads[0].id)}
                  isDark={isDark}
                  onToggleMastered={(id, mastered) => StudyFeedStore.setThreadMastered(id, mastered)}
                  onSaveNote={(payload) => handleSaveNote(payload)}
                  onDiscuss={(title, context) => onDiscuss(title, '', context)}
                />
              )}

              {items.map((item) => (item.kind === 'youtube' ? renderVideoCard(item) : renderNewsCard(item)))}

              {/* Strict End-of-Feed Cap Banner — NO Infinite Scroll */}
              {items.length > 0 && (
                <div className={cn('rounded-[24px] border p-6 text-center space-y-3', subtle)}>
                  <div className="inline-flex items-center gap-2 text-[14.5px] font-semibold">
                    <Check className="size-4 text-emerald-500" />
                    <span>You&apos;re all caught up for today.</span>
                  </div>
                  <p className={cn('text-[13px] max-w-md mx-auto', muted)}>
                    Daily feed is capped at <span className="tabular-nums font-medium">{storeState.dailyCap}</span> curated items so you can close the feed and get back to real study.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setSection('study-with-me')}
                      className={cn(
                        'h-9 px-4 rounded-xl text-[12.5px] font-semibold cursor-pointer transition-colors whitespace-nowrap',
                        isDark ? 'bg-white text-zinc-950 hover:bg-zinc-200' : 'bg-zinc-950 text-white hover:bg-zinc-800'
                      )}
                    >
                      Start Focus Timer
                    </button>
                    <button
                      type="button"
                      onClick={() => setSection('micro')}
                      className={cn(
                        'h-9 px-4 rounded-xl border text-[12.5px] font-medium cursor-pointer transition-colors whitespace-nowrap',
                        isDark ? 'border-white/[0.12] hover:bg-white/[0.07]' : 'border-black/[0.09] hover:bg-zinc-100'
                      )}
                    >
                      Practice Flashcard Threads
                    </button>
                    {storeState.readItemIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => StudyFeedStore.resetTodayProgress()}
                        className={cn(
                          'h-9 px-3 rounded-xl text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer',
                          muted
                        )}
                      >
                        <RotateCcw className="size-3.5" />
                        Reset read checks
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
