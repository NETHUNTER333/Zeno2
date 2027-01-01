export interface TinyAsrWord {
  text: string;
  start?: number;
  end?: number;
  join?: boolean;
}

export interface TinyAsrCommitEvent {
  type: 'commit';
  words: TinyAsrWord[];
}

export interface TinyAsrReplaceEvent {
  type: 'replace';
  words: TinyAsrWord[];
}

export interface TinyAsrPartialEvent {
  type: 'partial';
  open?: TinyAsrWord[];
  tail?: TinyAsrWord[];
}

export interface TinyAsrEouEvent {
  type: 'eou';
  at?: number;
  p?: number;
}

export type TinyAsrEvent =
  | TinyAsrCommitEvent
  | TinyAsrReplaceEvent
  | TinyAsrPartialEvent
  | TinyAsrEouEvent
  | { type: string; [key: string]: unknown };

function normalizeWords(value: unknown): TinyAsrWord[] {
  if (!Array.isArray(value)) return [];
  const words: TinyAsrWord[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<TinyAsrWord>;
    if (typeof candidate.text !== 'string' || candidate.text.length === 0) continue;
    words.push({
      text: candidate.text,
      start: typeof candidate.start === 'number' ? candidate.start : undefined,
      end: typeof candidate.end === 'number' ? candidate.end : undefined,
      join: candidate.join === true ? true : undefined,
    });
  }
  return words;
}

export function renderTinyAsrWords(words: TinyAsrWord[]): string {
  let output = '';
  for (const word of words) {
    const text = word.text;
    if (!text) continue;
    if (text === '\n' || text === '\n\n' || text.startsWith('\n')) {
      output = output.replace(/[ \t]+$/u, '');
      output += text;
      continue;
    }
    if (output && !word.join && !/[\s\n]$/u.test(output)) {
      output += ' ';
    }
    output += text;
  }
  return output;
}

export class TinyAsrTranscript {
  private committed: TinyAsrWord[] = [];
  private partial: TinyAsrWord[] = [];

  apply(events: readonly TinyAsrEvent[] | null | undefined): void {
    if (!Array.isArray(events)) return;
    for (const event of events) {
      if (!event || typeof event !== 'object') continue;
      if (event.type === 'commit') {
        this.committed.push(...normalizeWords((event as TinyAsrCommitEvent).words));
        this.partial = [];
      } else if (event.type === 'replace') {
        this.committed = normalizeWords((event as TinyAsrReplaceEvent).words);
        this.partial = [];
      } else if (event.type === 'partial') {
        const partialEvent = event as TinyAsrPartialEvent;
        this.partial = [
          ...normalizeWords(partialEvent.open),
          ...normalizeWords(partialEvent.tail),
        ];
      }
    }
  }

  get committedWords(): TinyAsrWord[] {
    return this.committed;
  }

  get text(): string {
    return renderTinyAsrWords([...this.committed, ...this.partial]);
  }

  get finalText(): string {
    return renderTinyAsrWords(this.committed);
  }

  reset(): void {
    this.committed = [];
    this.partial = [];
  }
}

export function appendVoiceTranscript(base: string, addition: string): string {
  if (!addition) return base;
  if (!base) return addition;
  const needsSpace = !/\s$/u.test(base) && !/^\s/u.test(addition);
  return `${base}${needsSpace ? ' ' : ''}${addition}`;
}
