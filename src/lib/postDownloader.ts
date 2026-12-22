export interface DownloadablePostPayload {
  kind?: string;
  title?: string;
  url?: string;
  authorName?: string;
  authorHandle?: string;
  text?: string;
  notes?: string;
  tags?: string[];
  mediaUrls?: string[];
  savedAt?: number;
}

function safeSlug(raw?: string): string {
  const slug = String(raw || 'saved-post')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'saved-post';
}

export function formatPostAsMarkdown(item: DownloadablePostPayload): string {
  const lines: string[] = [];
  lines.push(`# ${String(item.title || 'Saved Post').trim()}`);
  lines.push('');
  if (item.kind) lines.push(`- **Type:** ${item.kind.toUpperCase()}`);
  if (item.authorName || item.authorHandle) {
    const handle = item.authorHandle ? ` (@${item.authorHandle.replace(/^@/, '')})` : '';
    lines.push(`- **Author:** ${item.authorName || 'Unknown'}${handle}`);
  }
  if (item.url && !item.url.startsWith('note://')) lines.push(`- **Source:** ${item.url}`);
  if (item.savedAt) lines.push(`- **Saved:** ${new Date(item.savedAt).toISOString()}`);
  if (Array.isArray(item.tags) && item.tags.length > 0) lines.push(`- **Tags:** ${item.tags.join(', ')}`);
  if (item.text) {
    lines.push('');
    lines.push('## Content');
    lines.push('');
    lines.push(String(item.text));
  }
  if (item.notes) {
    lines.push('');
    lines.push('## Personal Notes');
    lines.push('');
    lines.push(String(item.notes));
  }
  if (Array.isArray(item.mediaUrls) && item.mediaUrls.length > 0) {
    lines.push('');
    lines.push('## Attached Media');
    lines.push('');
    for (const url of item.mediaUrls) {
      lines.push(`- ${url}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function downloadPostArchive(item: DownloadablePostPayload, format: 'md' | 'json' = 'md'): void {
  const filename = `${safeSlug(item.title || item.authorHandle)}.${format}`;
  const content = format === 'json' ? JSON.stringify(item, null, 2) : formatPostAsMarkdown(item);
  const mime = format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8';
  const blob = new Blob([content], { type: mime });
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 2500);
}
