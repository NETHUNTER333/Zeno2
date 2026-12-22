import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Download,
  FileJson,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/apiBase';
import { getAuthHeaders } from '../lib/firebase';
import { downloadPostArchive } from '../lib/postDownloader';
import {
  SavedItemsStore,
  detectKindFromUrl,
  onSavedItemsUpdated,
  type SavedItemKind,
  type SavedLibraryItem,
} from '../lib/savedItemsStore';

interface SavedItemsLibraryProps {
  isDark?: boolean;
  onAskAgent?: (prompt: string) => void;
}

const FILTER_TABS: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'x', label: 'X Posts' },
  { id: 'reddit', label: 'Reddit' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'media', label: 'MP4 / MP3' },
  { id: 'web', label: 'Links' },
];

const KIND_LABELS: Record<SavedItemKind, string> = {
  x: 'X Post',
  reddit: 'Reddit',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
  mp4: 'MP4 Video',
  mp3: 'MP3 Audio',
  web: 'Link',
  note: 'Note',
};

function formatDate(ts?: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

export const SavedItemsLibrary: React.FC<SavedItemsLibraryProps> = ({ isDark = true, onAskAgent }) => {
  const [items, setItems] = useState<SavedLibraryItem[]>(() => SavedItemsStore.getAll());
  const [filter, setFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newUrl, setNewUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newTags, setNewTags] = useState('');
  const [saving, setSaving] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setItems(SavedItemsStore.getAll());
    void SavedItemsStore.syncFromFirestore().then((loaded) => {
      if (Array.isArray(loaded)) setItems(SavedItemsStore.getAll());
    });
    return onSavedItemsUpdated(() => setItems(SavedItemsStore.getAll()));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'favorites' && !item.isFavorite) return false;
      if (filter === 'media' && item.kind !== 'mp4' && item.kind !== 'mp3') return false;
      if (filter !== 'all' && filter !== 'favorites' && filter !== 'media' && item.kind !== filter) return false;
      if (q) {
        const hay = `${item.title} ${item.authorName || ''} ${item.authorHandle || ''} ${item.text || ''} ${item.notes || ''} ${item.tags.join(' ')} ${item.url}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [items, filter, search]);

  const border = isDark ? 'border-white/[0.1]' : 'border-neutral-200';
  const surface = isDark ? 'bg-[#0e0e11]' : 'bg-white';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-600';
  const inputCls = isDark
    ? 'bg-[#0a0a0c] border-white/[0.12] text-white placeholder:text-neutral-500 focus:border-white/35'
    : 'bg-white border-neutral-300 text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-600';
  const trackCls = isDark ? 'bg-white/[0.04] border-white/[0.08]' : 'bg-neutral-100 border-neutral-200';
  const activeTabCls = isDark ? 'bg-neutral-800 text-white shadow-xs' : 'bg-white text-neutral-950 shadow-xs';
  const primaryBtn = isDark
    ? 'bg-white text-neutral-950 hover:bg-neutral-200'
    : 'bg-neutral-950 text-white hover:bg-neutral-800';
  const ghostBtn = isDark
    ? 'border-white/[0.12] text-neutral-200 hover:bg-white/[0.07]'
    : 'border-neutral-200 text-neutral-800 hover:bg-neutral-100';

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = newUrl.trim();
    const trimmedTitle = newTitle.trim();
    if (!trimmedUrl && !trimmedTitle && !newNotes.trim()) return;
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const kind = trimmedUrl ? detectKindFromUrl(trimmedUrl) : 'note';
      const tags = newTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12);

      let enrichedTitle = trimmedTitle;
      let enrichedAuthor = '';
      let enrichedHandle = '';
      let enrichedText = '';
      let enrichedThumb = '';
      let mediaUrls: string[] = [];

      if (trimmedUrl && (kind === 'x' || kind === 'reddit' || kind === 'youtube')) {
        try {
          const headers = await getAuthHeaders();
          const res = await apiFetch('/api/social/pull', {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: trimmedUrl }),
          });
          const json = await res.json().catch(() => null);
          const first = Array.isArray(json?.posts) ? json.posts[0] : null;
          if (first) {
            enrichedTitle = enrichedTitle || first.title || (first.authorHandle ? `@${first.authorHandle}` : first.authorName) || trimmedUrl;
            enrichedAuthor = first.authorName || first.author || '';
            enrichedHandle = first.authorHandle || '';
            enrichedText = first.text || '';
            enrichedThumb = first.thumbnail || first.media?.[0]?.thumbnailUrl || first.media?.[0]?.url || '';
            if (Array.isArray(first.media)) {
              mediaUrls = first.media.map((m: any) => m?.url).filter(Boolean).slice(0, 8);
            }
          }
        } catch {
          // Proceed saving the raw link even if metadata fetch fails
        }
      }

      if ((kind === 'mp4' || kind === 'mp3') && trimmedUrl) {
        mediaUrls = [trimmedUrl];
      }

      await SavedItemsStore.saveItem({
        kind,
        title: enrichedTitle || trimmedUrl || 'Saved Note',
        url: trimmedUrl || 'note://local',
        authorName: enrichedAuthor || undefined,
        authorHandle: enrichedHandle || undefined,
        thumbnail: enrichedThumb || undefined,
        text: enrichedText || undefined,
        notes: newNotes.trim() || undefined,
        tags,
        mediaUrls,
      });

      setNewUrl('');
      setNewTitle('');
      setNewNotes('');
      setNewTags('');
      setShowAdd(false);
      setStatus('Saved to your library and synced for AI recall.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save bookmark.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadMedia = async (item: SavedLibraryItem, format: 'mp4' | 'mp3') => {
    setDownloadingId(`${item.id}:${format}`);
    setError(null);
    setStatus(null);
    try {
      const targetUrl = item.mediaUrls?.[0] || item.url;
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/media/pull', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl, format }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || `Media download failed (${res.status})`);
      }
      const blob = await res.blob();
      const dl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dl;
      a.download = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'media'}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(dl), 3000);
      setStatus(`Downloaded ${format.toUpperCase()} for "${item.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download media.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">Saved Bookmarks &amp; Media</h3>
          <p className={`text-xs mt-0.5 tabular-nums ${muted}`}>
            {items.length} saved {items.length === 1 ? 'item' : 'items'} · Synced to your account and available to AI agents on demand.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${primaryBtn}`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{showAdd ? 'Close' : 'Save Link or Note'}</span>
        </button>
      </div>

      {showAdd && (
        <form onSubmit={(e) => void handleAdd(e)} className={`p-4 rounded-xl border space-y-3 ${surface} ${border}`}>
          <div className="grid sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="X post, Reddit, YouTube, TikTok, MP4, MP3, or web URL"
              className={`h-9 px-3 rounded-lg border text-xs outline-none ${inputCls}`}
            />
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Title (optional — auto-filled for social links)"
              className={`h-9 px-3 rounded-lg border text-xs outline-none ${inputCls}`}
            />
          </div>
          <textarea
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            rows={2}
            placeholder="Personal notes or context you want AI agents to remember..."
            className={`w-full p-3 rounded-lg border text-xs outline-none resize-none ${inputCls}`}
          />
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="Tags (comma separated, e.g. ai, music, lecture)"
              className={`flex-1 h-9 px-3 rounded-lg border text-xs outline-none ${inputCls}`}
            />
            <button
              type="submit"
              disabled={saving || (!newUrl.trim() && !newTitle.trim() && !newNotes.trim())}
              className={`h-9 px-4 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 ${primaryBtn}`}
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bookmark className="w-3.5 h-3.5" />}
              <span>{saving ? 'Saving…' : 'Save Bookmark'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Search + Category Filter Tabs */}
      <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${muted}`} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search saved posts, handles, tags, notes..."
            className={`w-full h-9 pl-8 pr-3 rounded-lg border text-xs outline-none ${inputCls}`}
          />
        </div>

        <div className={`inline-flex p-0.5 rounded-lg border overflow-x-auto max-w-full ${trackCls}`}>
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`h-7 px-2.5 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                filter === tab.id ? activeTabCls : muted
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className={`px-3.5 py-2.5 rounded-lg border text-xs ${isDark ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-red-300 bg-red-50 text-red-800'}`}>
          {error}
        </div>
      )}
      {status && (
        <div className={`px-3.5 py-2.5 rounded-lg border text-xs ${isDark ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-emerald-300 bg-emerald-50 text-emerald-800'}`}>
          {status}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className={`py-10 px-4 text-center rounded-xl border ${surface} ${border}`}>
          <p className="text-xs font-medium">No saved bookmarks match this view.</p>
          <p className={`text-[11px] mt-1 ${muted}`}>
            Bookmark any X post, Reddit thread, YouTube video, MP3/MP4 link, or note so AI agents can pull it on demand.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const hasMediaPull =
              item.kind === 'mp4' ||
              item.kind === 'mp3' ||
              (item.kind === 'x' && item.mediaUrls.length > 0);
            const safeExternal = item.url && !item.url.startsWith('note://');
            return (
              <article key={item.id} className={`rounded-xl border p-4 space-y-2.5 ${surface} ${border}`}>
                <div className="flex items-start gap-3">
                  {item.thumbnail && (
                    <img
                      src={item.thumbnail}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-20 h-14 rounded-lg object-cover shrink-0 bg-neutral-900 border border-white/10"
                      loading="lazy"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className={`flex flex-wrap items-center gap-1.5 text-[11px] ${muted}`}>
                      <span>{KIND_LABELS[item.kind]}</span>
                      {(item.authorHandle || item.authorName) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.authorHandle ? `@${item.authorHandle}` : item.authorName}</span>
                        </>
                      )}
                      {item.savedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatDate(item.savedAt)}</span>
                        </>
                      )}
                      {item.isFavorite && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={isDark ? 'text-amber-300' : 'text-amber-700'}>Favorite</span>
                        </>
                      )}
                    </div>

                    <h4 className="text-[13px] font-semibold leading-snug line-clamp-2">{item.title}</h4>

                    {item.text && (
                      <p className={`text-xs leading-relaxed line-clamp-3 whitespace-pre-wrap ${muted}`}>
                        {item.text}
                      </p>
                    )}

                    {item.notes && (
                      <p className={`text-xs leading-relaxed pt-1 ${isDark ? 'text-neutral-200' : 'text-neutral-800'}`}>
                        Note: {item.notes}
                      </p>
                    )}

                    {item.tags.length > 0 && (
                      <div className={`text-[11px] ${muted}`}>
                        {item.tags.map((t) => `#${t}`).join('  ')}
                      </div>
                    )}
                  </div>
                </div>

                <div className={`pt-2.5 border-t flex flex-wrap items-center gap-1.5 ${border}`}>
                  <button
                    type="button"
                    onClick={() => void SavedItemsStore.toggleFavorite(item.id)}
                    className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${ghostBtn} ${
                      item.isFavorite ? (isDark ? 'border-amber-400/40 text-amber-300' : 'border-amber-400 text-amber-700') : ''
                    }`}
                  >
                    <Star className={`w-3 h-3 ${item.isFavorite ? 'fill-current' : ''}`} />
                    <span>{item.isFavorite ? 'Favorited' : 'Favorite'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => downloadPostArchive(item, 'md')}
                    className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${ghostBtn}`}
                    title="Download post as Markdown"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download .md</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => downloadPostArchive(item, 'json')}
                    className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${ghostBtn}`}
                    title="Download post as JSON"
                  >
                    <FileJson className="w-3 h-3" />
                    <span>JSON</span>
                  </button>

                  {hasMediaPull && (
                    <>
                      <button
                        type="button"
                        disabled={downloadingId === `${item.id}:mp4`}
                        onClick={() => void handleDownloadMedia(item, 'mp4')}
                        className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${ghostBtn}`}
                      >
                        {downloadingId === `${item.id}:mp4` ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Download className="w-3 h-3" />
                        )}
                        <span>MP4</span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingId === `${item.id}:mp3`}
                        onClick={() => void handleDownloadMedia(item, 'mp3')}
                        className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${ghostBtn}`}
                      >
                        {downloadingId === `${item.id}:mp3` ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Download className="w-3 h-3" />
                        )}
                        <span>MP3</span>
                      </button>
                    </>
                  )}

                  {onAskAgent && (
                    <button
                      type="button"
                      onClick={() =>
                        onAskAgent(
                          `Analyze my saved ${KIND_LABELS[item.kind]} "${item.title}"${safeExternal ? ` (${item.url})` : ''}.`
                        )
                      }
                      className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${ghostBtn}`}
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Ask Agent</span>
                    </button>
                  )}

                  {safeExternal && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 ${ghostBtn}`}
                    >
                      <span>Open</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => void SavedItemsStore.removeItem(item.id)}
                    className={`h-7 px-2 rounded-md border text-[11px] inline-flex items-center gap-1 ml-auto cursor-pointer ${
                      isDark
                        ? 'border-white/[0.1] text-neutral-400 hover:text-red-300 hover:border-red-500/30'
                        : 'border-neutral-200 text-neutral-500 hover:text-red-600 hover:border-red-300'
                    }`}
                    aria-label="Remove saved bookmark"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
