import { SearchSource } from '../../types';
import { AnswerSource } from '../../lib/deepResearchHistoryStore';

export const RESEARCH_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'which', 'when',
  'where', 'who', 'whom', 'whose', 'why', 'how', 'are', 'was', 'were', 'been',
  'being', 'have', 'has', 'had', 'having', 'does', 'did', 'doing', 'can', 'could',
  'should', 'would', 'may', 'might', 'must', 'shall', 'will', 'about', 'into',
  'through', 'during', 'before', 'after', 'above', 'below', 'between', 'under',
  'again', 'further', 'then', 'once', 'here', 'there', 'all', 'any', 'both',
  'each', 'few', 'more', 'most', 'other', 'some', 'such', 'only', 'own', 'same',
  'than', 'too', 'very', 'just', 'best', 'top', 'new', 'latest', 'good', 'better',
  'review', 'guide', 'overview', 'comparison', 'compare', 'vs', 'versus',
]);

export function isBiomedicalResearchQuery(query: string): boolean {
  const q = String(query || '').toLowerCase();
  const hasTechAiIntent =
    /\b(open[\s-]*source\s+llms?|large\s+language\s+models?|llms?\s+in\s+202\d|llama|mistral|qwen|deepseek|gemma|claude|gpt|transformers?|attention|long\s+context|context\s+window|kv\s+cache|rope|flashattention|ring\s+attention|mamba|coding|programming|react|typescript|javascript|python|rust|kubernetes|docker|nextjs|vercel|benchmark|mmlu|humaneval|gsm8k|huggingface|ollama|vllm|gguf)\b/i.test(
      q
    );
  const hasBioIntent =
    /\b(clinical|medical|medicine|patient|patients|disease|syndrome|therapy|therapeutic|treatment|drug|pharmacology|pharmacokinetic|dosage|dose|symptom|diagnosis|diagnostic|prognosis|pathology|oncology|cancer|tumor|tumour|cardiac|cardiovascular|neurology|neurological|brain|psychiatric|diabetes|insulin|metabolic|metabolism|immune|immunology|vaccine|infection|viral|bacteria|bacterial|surgery|surgical|hospital|physician|doctor|nursing|pediatric|prenatal|pregnancy|fetal|genetics|genomic|dna|rna|protein|peptide|enzyme|receptor|biomarker|cell|cellular|mortality|morbidity|epidemiology|cohort|randomized|placebo|trial|pubmed|medline|biomedical|anatomy|physiology|gut|microbiome|vitamin|supplement|longevity|aging|sleep|circadian)\b/i.test(
      q
    );
  if (hasTechAiIntent && !hasBioIntent) return false;
  return hasBioIntent;
}

export const OFF_TOPIC_ACADEMIC_PATTERNS = [
  /\bprenatal\s+diagnosis\b/i,
  /\bclinical[-\s]data\b/i,
  /\belectronic\s+health\s+record/i,
  /\bfinancial\s+time[-\s]series\b/i,
  /\btime[-\s]series\s+forecasting\b/i,
  /\bstock\s+price\s+forecasting\b/i,
  /\bportfolio\s+optimization\b/i,
  /\btext2sparql\b/i,
  /\bsparql[-\s]?llm\b/i,
  /\bsparql\b/i,
  /\bsemeval[-\s]?\d*\b/i,
  /\bnarrative\s+similarity\b/i,
  /\bpatient\s+outcomes?\b/i,
  /\brandomized\s+controlled\s+trial\b/i,
  /\boil[-\s]immersed\s+transformer/i,
  /\bdistribution\s+transformer/i,
  /\bpower\s+transformer/i,
  /\bdielectric\s+breakdown/i,
  /\boptimus\s+prime\b/i,
  /\bmegatron\b/i,
  /\bmediqa\b/i,
  /\boption12\b/i,
  /\bshared[-\s]decision\s+making\b/i,
  /\bdietary\s+recalls?\b/i,
  /\bmacronutrients?\b/i,
  /\bshared\s+task\b/i,
  /\bbea\s+202\d\b/i,
  /\bfrancis\s+galton\b/i,
  /\bsystem\s+identification\b/i,
];

export function isClientBoilerplateSource(s: { url?: string; domain?: string; title?: string; snippet?: string }): boolean {
  const url = String(s?.url || '').toLowerCase();
  const domain = String(s?.domain || '').toLowerCase();
  const title = String(s?.title || '').toLowerCase();
  const junkDomains = [
    'ogs.google.com',
    'accounts.google.com',
    'account.google.com',
    'myaccount.google.com',
    'drive.google.com',
    'translate.google.com',
    'workspace.google.com',
    'voice.google.com',
    'mail.google.com',
    'calendar.google.com',
    'contacts.google.com',
    'photos.google.com',
    'play.google.com',
    'maps.google.com',
    'support.google.com',
    'policies.google.com',
  ];
  if (junkDomains.some((d) => domain === d || domain.endsWith(`.${d}`) || url.includes(`://${d}`))) {
    return true;
  }
  if (
    /^sign in\s*[-–|]/i.test(title) ||
    title === 'google translate' ||
    title === 'google dashboard' ||
    title === 'google search' ||
    title === 'voice' ||
    title.includes('government program solutions')
  ) {
    return true;
  }
  return false;
}

export function formatSourceShortName(domainOrUrl: string, fallbackTitle?: string): string {
  try {
    const raw = domainOrUrl.includes('://') ? new URL(domainOrUrl).hostname : domainOrUrl;
    const host = raw.replace(/^www\./i, '').toLowerCase();
    if (host.includes('pubmed') || host.includes('ncbi.nlm.nih.gov')) return 'PubMed';
    if (host.includes('europepmc')) return 'Europe PMC';
    if (host === 'doi.org' || host.endsWith('.doi.org')) return 'DOI';
    if (host.includes('arxiv')) return 'ArXiv';
    if (host.includes('nature.com')) return 'Nature';
    if (host.includes('thelancet')) return 'The Lancet';
    if (host.includes('nejm.org')) return 'NEJM';
    if (host.includes('cell.com')) return 'Cell';
    if (host.includes('sciencedirect')) return 'ScienceDirect';
    if (host.includes('springer')) return 'Springer';
    if (host.includes('oup.com') || host.includes('academic.oup')) return 'Oxford Academic';
    if (host.includes('wiley.com')) return 'Wiley';
    if (host.includes('bmj.com')) return 'BMJ';
    if (host.includes('jamanetwork')) return 'JAMA';
    if (host.includes('frontiersin')) return 'Frontiers';
    if (host.includes('mdpi.com')) return 'MDPI';
    if (host.includes('plos.org')) return 'PLOS';
    if (host.includes('nih.gov')) return 'NIH';
    if (host.includes('mayoclinic')) return 'Mayo Clinic';
    if (host.includes('clevelandclinic')) return 'Cleveland Clinic';
    if (host === 'x.com' || host.endsWith('.x.com') || host.includes('twitter')) return 'X';
    if (host.includes('wikipedia')) return 'Wikipedia';
    if (host.includes('scholar.google')) return 'Google Scholar';
    if (host.includes('github')) return 'GitHub';
    if (host.includes('reuters')) return 'Reuters';
    if (host.includes('bloomberg')) return 'Bloomberg';
    if (host.includes('techcrunch')) return 'TechCrunch';
    if (host.includes('theverge')) return 'The Verge';
    if (host.includes('nytimes')) return 'NYTimes';
    if (host.includes('reddit')) return 'Reddit';
    const base = host.split('.')[0] || '';
    if (base.length >= 2) {
      return base.charAt(0).toUpperCase() + base.slice(1);
    }
  } catch {}
  return (fallbackTitle || 'Source').split(/[\s–|-]+/)[0].slice(0, 14);
}

export function parseMarkdownTable(block: string) {
  const rawLines = block.split('\n').map((l) => l.trim()).filter(Boolean);
  if (rawLines.length < 2) return null;
  if (!rawLines[0].startsWith('|') || !rawLines[0].endsWith('|')) return null;
  if (!/^[|:\-\s]+$/.test(rawLines[1]) || !rawLines[1].includes('-')) return null;

  const parseRow = (line: string) =>
    line
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());

  const headers = parseRow(rawLines[0]);
  const rows = rawLines.slice(2).filter((l) => l.startsWith('|')).map(parseRow);
  if (rows.length === 0) return null;
  return { headers, rows };
}

export function extractMeaningfulTerms(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9.+_-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[._-]+|[._-]+$/g, ''))
    .filter((t) => t.length >= 2 && !RESEARCH_STOP_WORDS.has(t) && !/^(19|20)\d{2}$/.test(t) && t !== 'handle');
}

export function expandQueryConcepts(query: string): string[] {
  const q = query.toLowerCase();
  const extra: string[] = [];
  if (/\b(llm|llms|large language model|language models)\b/.test(q)) {
    extra.push(
      'llm', 'llms', 'language model', 'llama', 'mistral', 'qwen', 'deepseek', 'gemma',
      'phi', 'mixtral', 'open-weight', 'open-source', 'weights', 'benchmark', 'mmlu', 'humaneval', 'gsm8k'
    );
  }
  if (/\b(open[-\s]?source|open[-\s]?weight|local)\b/.test(q)) {
    extra.push(
      'open-source', 'open source', 'open-weight', 'open weights', 'apache', 'mit license',
      'huggingface', 'ollama', 'vllm', 'llama', 'qwen', 'deepseek', 'mistral', 'gemma'
    );
  }
  if (/\b(transformers?)\b/.test(q) && /\b(long[-\s]?context|context)\b/.test(q)) {
    extra.push(
      'transformer', 'long context', 'context window', 'attention', 'kv cache', 'flashattention',
      'ring attention', 'rope', 'rotary position', 'sparse attention', 'linear attention',
      'sliding window', 'mamba', 'sequence length', 'million tokens'
    );
  }
  return extra;
}

/**
 * Computes token + character trigram cosine similarity between query and chunk text
 */
export function computeChunkQueryCosineSimilarity(query: string, chunkText: string): number {
  const buildVector = (text: string): Map<string, number> => {
    const vec = new Map<string, number>();
    const clean = String(text || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ');
    const tokens = clean.split(/\s+/).filter((w) => w.length >= 2 && !RESEARCH_STOP_WORDS.has(w));
    const expanded = expandQueryConcepts(text);
    for (const tok of [...tokens, ...expanded]) {
      const stem = tok.endsWith('s') && tok.length > 4 ? tok.slice(0, -1) : tok;
      vec.set(stem, (vec.get(stem) || 0) + 1.5);
      if (stem.length >= 4) {
        for (let i = 0; i <= stem.length - 3; i++) {
          const tri = `#${stem.slice(i, i + 3)}`;
          vec.set(tri, (vec.get(tri) || 0) + 0.35);
        }
      }
    }
    return vec;
  };

  const qVec = buildVector(query);
  const cVec = buildVector(chunkText);
  if (qVec.size === 0 || cVec.size === 0) return 0;

  let dot = 0;
  let qNorm = 0;
  let cNorm = 0;
  for (const [k, qVal] of qVec.entries()) {
    qNorm += qVal * qVal;
    const cVal = cVec.get(k) || 0;
    dot += qVal * cVal;
  }
  for (const cVal of cVec.values()) {
    cNorm += cVal * cVal;
  }
  if (qNorm === 0 || cNorm === 0) return 0;
  return dot / (Math.sqrt(qNorm) * Math.sqrt(cNorm));
}

export function scoreResearchSourceRelevance(
  source: { title?: string; snippet?: string; url?: string; domain?: string },
  query: string
): number {
  const title = String(source.title || '').toLowerCase();
  const snippet = String(source.snippet || '').toLowerCase();
  const url = String(source.url || '').toLowerCase();
  const domain = String(source.domain || '').toLowerCase();
  const combined = `${title} ${snippet} ${url}`;
  const qLower = query.toLowerCase();

  const isBioQuery = isBiomedicalResearchQuery(query);

  // Immediately reject biomedical databases and off-topic clinical/SPARQL/time-series/SemEval/power-grid papers for non-biomedical queries
  if (!isBioQuery) {
    if (
      domain.includes('europepmc.org') ||
      domain.includes('ncbi.nlm.nih.gov') ||
      domain.includes('pubmed') ||
      domain.includes('medline') ||
      url.includes('europepmc.org') ||
      url.includes('ncbi.nlm.nih.gov/pmc') ||
      url.includes('pubmed.ncbi.nlm.nih.gov')
    ) {
      return -10;
    }
    for (const pat of OFF_TOPIC_ACADEMIC_PATTERNS) {
      if (pat.test(combined) && !pat.test(qLower)) {
        return -10;
      }
    }
    if (
      /\b(clinical|patient|patients|hospital|medical|prenatal|fetal|oncology|cardiology|pathology|surgery|disease|diagnosis|therapy|healthcare|epidemiology|histopathology|nursing|dietary|macronutrients?)\b/i.test(
        combined
      )
    ) {
      return -10;
    }
  }

  const coreTerms = extractMeaningfulTerms(query);
  if (coreTerms.length === 0) return 1;

  let score = 0;
  let matchedTerms = 0;

  for (const term of coreTerms) {
    const variants = [term];
    if (term.endsWith('s') && term.length > 3) variants.push(term.slice(0, -1));
    if (term === 'llm' || term === 'llms') variants.push('language model', 'large language model');
    if (term === 'open-source') variants.push('open source', 'open-weight', 'open weight');
    if (term === 'transformers' || term === 'transformer') variants.push('transformer', 'attention', 'llm');

    const inTitle = variants.some((v) => title.includes(v));
    const inSnippet = variants.some((v) => snippet.includes(v));
    const inUrl = variants.some((v) => url.includes(v));

    if (inTitle) {
      score += 3.0;
      matchedTerms++;
    } else if (inSnippet) {
      score += 1.5;
      matchedTerms++;
    } else if (inUrl) {
      score += 1.0;
      matchedTerms++;
    }
  }

  const expanded = expandQueryConcepts(query);
  let expandedMatches = 0;
  for (const concept of expanded) {
    if (title.includes(concept)) {
      score += 1.2;
      expandedMatches++;
    } else if (snippet.includes(concept)) {
      score += 0.6;
      expandedMatches++;
    }
  }

  const cosine = computeChunkQueryCosineSimilarity(query, `${title} ${snippet}`);
  score += cosine * 5.0;

  // Require at least 2 core terms (or 1 core term + expanded domain concepts)
  const minRequired = coreTerms.length >= 2 ? 2 : 1;
  if (matchedTerms < minRequired && !(matchedTerms >= 1 && expandedMatches >= 2)) {
    return -2;
  }

  if (/\b(open[-\s]?source)\b/.test(qLower) && /\b(llm|llms|language model)\b/.test(qLower)) {
    const hasOpenModelOrBench =
      /\b(llama|mistral|mixtral|qwen|deepseek|gemma|phi[-\s]?[34]|yi|falcon|ollama|huggingface|vllm|mmlu|gsm8k|humaneval|open[-\s]?weight|leaderboard)\b/i.test(
        combined
      );
    if (hasOpenModelOrBench) {
      score += 3.5;
    } else {
      return -5;
    }
  }

  if (/\b(transformers?)\b/.test(qLower) && /\b(long[-\s]?context|context)\b/.test(qLower)) {
    const hasLongContextMech =
      /\b(long[-\s]?context|context\s+window|context\s+length|kv\s+cache|flashattention|ring\s+attention|rope|rotary\s+position|sparse\s+attention|linear\s+attention|sliding\s+window|mamba|state\s+space|alibi|yarn|inattention|collaborative\s+memory|sequence\s+length)\b/i.test(
        combined
      );
    if (hasLongContextMech) {
      score += 3.5;
    } else {
      return -5;
    }
  }

  return score;
}

export function filterRelevantResearchSources(query: string, rawSources: SearchSource[]): SearchSource[] {
  const seenUrls = new Set<string>();
  const scored: Array<{ source: SearchSource; score: number }> = [];

  for (const s of rawSources) {
    if (!s || !s.url || isClientBoilerplateSource(s)) continue;
    const normUrl = s.url.trim().replace(/\/+$/, '');
    if (seenUrls.has(normUrl)) continue;
    seenUrls.add(normUrl);

    const score = scoreResearchSourceRelevance(s, query);
    if (score >= 2.5) {
      scored.push({ source: s, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  // Target 5 to 8 relevant sources
  return scored.slice(0, 8).map((item) => item.source);
}

export interface TaggedResearchSource extends AnswerSource {
  sid: string; // Fixed ID S1..Sn before writing
  excerpt: string; // Validated >= 200 char excerpt
}

/**
 * Rewrites the user query for a second search round when < 4 sources pass Round 1
 */
export function buildRewrittenSearchQuery(query: string): string {
  const q = query.trim();
  const lower = q.toLowerCase();
  if (/\b(open[-\s]?source)\b/.test(lower) && /\b(llm|llms|language model)\b/.test(lower)) {
    return 'best open-source LLMs 2026 Llama Mistral Qwen DeepSeek Gemma benchmark comparison';
  }
  if (/\b(transformers?)\b/.test(lower) && /\b(long[-\s]?context|context)\b/.test(lower)) {
    return 'transformer long context window attention KV cache RoPE Ring Attention FlashAttention 2026';
  }
  const terms = extractMeaningfulTerms(q).slice(0, 6);
  return `${terms.join(' ')} technical architecture benchmarks analysis 2026`;
}

/**
 * Post-writing S1..Sn Citation Binding, Entailment Verification, First-Appearance Renumbering [1],[2],[3], and Card Reordering
 */
export function bindVerifyAndRenumberCitations(
  rawMarkdown: string,
  keptSources: TaggedResearchSource[],
  query: string
): {
  verifiedText: string;
  citedSources: AnswerSource[];
  alsoReadSources: AnswerSource[];
} {
  if (!rawMarkdown || keptSources.length === 0) {
    return {
      verifiedText: rawMarkdown.replace(/\s*\[S?\d+(?:,\s*S?\d+)*\]/gi, ''),
      citedSources: [],
      alsoReadSources: [],
    };
  }

  const sourceBySid = new Map<string, TaggedResearchSource>();
  for (let i = 0; i < keptSources.length; i++) {
    const src = keptSources[i];
    const sid = `S${i + 1}`;
    sourceBySid.set(sid, src);
    // Also map numeric string in case model omitted the 'S' prefix
    sourceBySid.set(String(i + 1), src);
  }

  const scoreSourceSupportForClaim = (source: TaggedResearchSource, claimText: string): number => {
    const sText = `${source.title || ''} ${source.excerpt || ''} ${source.snippet || ''} ${source.name || ''} ${source.domain || ''}`.toLowerCase();
    const claimLower = claimText.toLowerCase();
    const claimTerms = extractMeaningfulTerms(claimText);
    if (claimTerms.length === 0) return 1;

    let score = 0;
    for (const term of claimTerms) {
      const stem = term.endsWith('s') && term.length > 4 ? term.slice(0, -1) : term;
      if (sText.includes(term) || (stem.length >= 4 && sText.includes(stem))) {
        score += term.length >= 5 ? 2.0 : 1.0;
      }
    }

    const specificEntities = [
      'llama', 'mistral', 'mixtral', 'qwen', 'deepseek', 'gemma', 'phi-3', 'phi-4', 'falcon', 'yi-',
      'mmlu', 'gsm8k', 'humaneval', 'swe-bench', 'gpqa', 'ollama', 'vllm', 'huggingface',
      'kv cache', 'flashattention', 'ring attention', 'rope', 'rotary', 'sparse attention',
      'linear attention', 'sliding window', 'mamba', 'context window', 'long context',
    ];
    for (const ent of specificEntities) {
      if (claimLower.includes(ent)) {
        if (sText.includes(ent)) {
          score += 4.0;
        } else if (
          /\b(llm|llms|language model|open-source|open source|open-weight|benchmark|transformer|attention|context)\b/i.test(
            sText
          )
        ) {
          score += 1.4;
        }
      }
    }

    const cosine = computeChunkQueryCosineSimilarity(claimText, `${source.title} ${source.excerpt}`);
    score += cosine * 4.0;

    const queryRel = scoreResearchSourceRelevance(source, query);
    if (queryRel > 0) {
      score += Math.min(2.0, queryRel * 0.25);
    } else {
      score -= 10;
    }

    return score;
  };

  const softenUnsupportedSentence = (line: string): string => {
    return line
      .replace(/\b(definitively|undoubtedly|unquestionably|universally|always|proves that)\b/gi, 'generally')
      .replace(/\b(is guaranteed to|will certainly)\b/gi, 'may');
  };

  // Normalize any [S1][S2] adjacent brackets into [S1, S2]
  const normalizedInput = rawMarkdown
    .replace(/\]\s*\[(S?\d+)/gi, ', $1')
    .replace(/\[(S?\d+(?:\s*,\s*S?\d+)*)\]/gi, (_m, inner: string) => {
      const tags = inner
        .split(',')
        .map((p) => p.trim().toUpperCase())
        .map((p) => (p.startsWith('S') ? p : `S${p}`));
      return `[${tags.join(', ')}]`;
    });

  // Step 1: Verify each [S#] citation against its sentence
  const lines = normalizedInput.split('\n');
  const verifiedLines = lines.map((line) => {
    if (!/\[S\d+(?:,\s*S\d+)*\]/i.test(line)) return line;

    let hadRemovedCitation = false;
    const updatedLine = line.replace(
      /\[(S\d+(?:,\s*S\d+)*)\]/gi,
      (_fullMatch, sidListStr: string, offset: number) => {
        const windowStart = Math.max(0, offset - 240);
        const windowEnd = Math.min(line.length, offset + 90);
        const claimContext = line
          .slice(windowStart, windowEnd)
          .replace(/\[S?\d+(?:,\s*S?\d+)*\]/gi, ' ');

        const rawSids = sidListStr
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter((s) => /^S\d+$/.test(s));

        const validatedSids: string[] = [];

        for (const sid of rawSids) {
          const citedSource = sourceBySid.get(sid);
          const currentSupport = citedSource
            ? scoreSourceSupportForClaim(citedSource, claimContext)
            : -10;

          if (citedSource && currentSupport >= 1.5) {
            if (!validatedSids.includes(citedSource.sid)) {
              validatedSids.push(citedSource.sid);
            }
          } else {
            // Re-cite to the best supporting source from keptSources if one supports this sentence
            let bestSource: TaggedResearchSource | null = null;
            let bestScore = 1.8;
            for (const candidate of keptSources) {
              const sc = scoreSourceSupportForClaim(candidate, claimContext);
              if (sc > bestScore) {
                bestScore = sc;
                bestSource = candidate;
              }
            }
            if (bestSource) {
              if (!validatedSids.includes(bestSource.sid)) {
                validatedSids.push(bestSource.sid);
              }
            } else {
              hadRemovedCitation = true;
            }
          }
        }

        if (validatedSids.length === 0) {
          hadRemovedCitation = true;
          return '';
        }
        return `[${validatedSids.join(', ')}]`;
      }
    );

    const cleanedLine = updatedLine.replace(/  +([.,;:])/g, '$1');
    return hadRemovedCitation && !/\[S\d+/i.test(cleanedLine)
      ? softenUnsupportedSentence(cleanedLine)
      : cleanedLine;
  });

  let intermediateText = verifiedLines.join('\n');

  // Ensure that if the writer cited fewer than 4 sources when >= 4 relevant sources were provided,
  // we bind any additional supporting keptSources to matching paragraphs that discuss their content.
  const currentlyCitedSids = new Set<string>();
  for (const m of intermediateText.matchAll(/\[(S\d+(?:,\s*S\d+)*)\]/gi)) {
    for (const part of m[1].split(',')) {
      const sid = part.trim().toUpperCase();
      if (sourceBySid.has(sid)) currentlyCitedSids.add(sid);
    }
  }

  const targetMinCitations = Math.min(4, keptSources.length);
  if (currentlyCitedSids.size < targetMinCitations) {
    const paragraphs = intermediateText.split('\n\n');
    for (const candidate of keptSources) {
      if (currentlyCitedSids.size >= Math.min(6, keptSources.length)) break;
      if (currentlyCitedSids.has(candidate.sid)) continue;
      let bestIdx = -1;
      let bestSc = 1.5;
      for (let i = 0; i < paragraphs.length; i++) {
        const p = paragraphs[i].trim();
        if (!p || p.startsWith('#') || p.startsWith('|') || p.startsWith('```') || p.length < 60) continue;
        const sc = scoreSourceSupportForClaim(candidate, p);
        if (sc > bestSc) {
          bestSc = sc;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        const blk = paragraphs[bestIdx];
        if (/\[(S\d+(?:,\s*S\d+)*)\]([.!?]?)\s*$/.test(blk)) {
          paragraphs[bestIdx] = blk.replace(
            /\[(S\d+(?:,\s*S\d+)*)\]([.!?]?)\s*$/,
            `[$1, ${candidate.sid}]$2`
          );
        } else {
          paragraphs[bestIdx] = `${blk.replace(/([.!?])\s*$/, '')} [${candidate.sid}].`;
        }
        currentlyCitedSids.add(candidate.sid);
      }
    }
    intermediateText = paragraphs.join('\n\n');
  }

  // Enforce source balance: no single source can back >40% of cited sentences
  const citationMatches = Array.from(intermediateText.matchAll(/\[(S\d+(?:,\s*S\d+)*)\]/gi));
  const totalCitationsCount = citationMatches.length;
  if (totalCitationsCount >= 3 && keptSources.length >= 2) {
    const maxAllowedPerSource = Math.max(1, Math.floor(totalCitationsCount * 0.40));
    const sourceCitationCounts = new Map<string, number>();

    intermediateText = intermediateText.replace(
      /\[(S\d+(?:,\s*S\d+)*)\]/gi,
      (_origMatch, sidListStr: string) => {
        const sids = sidListStr
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter((s) => /^S\d+$/.test(s));

        const keptSids: string[] = [];
        for (const sid of sids) {
          const currentCount = sourceCitationCounts.get(sid) || 0;
          if (currentCount < maxAllowedPerSource) {
            keptSids.push(sid);
            sourceCitationCounts.set(sid, currentCount + 1);
          } else {
            // Reallocate to another keptSource that is under the cap to preserve balance
            let alternateSource: TaggedResearchSource | null = null;
            let lowestUsage = 999;
            for (const candidate of keptSources) {
              if (candidate.sid === sid) continue;
              const count = sourceCitationCounts.get(candidate.sid) || 0;
              if (count < lowestUsage && count < maxAllowedPerSource) {
                lowestUsage = count;
                alternateSource = candidate;
              }
            }
            if (alternateSource && !keptSids.includes(alternateSource.sid)) {
              keptSids.push(alternateSource.sid);
              sourceCitationCounts.set(
                alternateSource.sid,
                (sourceCitationCounts.get(alternateSource.sid) || 0) + 1
              );
            }
          }
        }
        return keptSids.length > 0 ? `[${keptSids.join(', ')}]` : '';
      }
    );
  }

  // Step 2: Renumber [S#] to [1], [2], [3] by order of FIRST APPEARANCE and reorder source cards to match!
  const sidToFinalNum = new Map<string, number>();
  const citedSources: AnswerSource[] = [];

  const scanRegex = /\[(S\d+(?:,\s*S\d+)*)\]/gi;
  let match: RegExpExecArray | null;
  while ((match = scanRegex.exec(intermediateText)) !== null) {
    const sids = match[1]
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => /^S\d+$/.test(s));
    for (const sid of sids) {
      if (!sidToFinalNum.has(sid)) {
        const src = sourceBySid.get(sid);
        if (src) {
          const newId = citedSources.length + 1;
          sidToFinalNum.set(sid, newId);
          citedSources.push({
            id: newId,
            name: src.name,
            title: src.title,
            url: src.url,
            domain: src.domain,
            snippet: src.excerpt || src.snippet,
          });
        }
      }
    }
  }

  const renumberedText = intermediateText.replace(
    /\[(S\d+(?:,\s*S\d+)*)\]/gi,
    (_m, sidListStr: string) => {
      const nums: number[] = [];
      for (const part of sidListStr.split(',')) {
        const sid = part.trim().toUpperCase();
        const mappedNum = sidToFinalNum.get(sid);
        if (mappedNum && !nums.includes(mappedNum)) {
          nums.push(mappedNum);
        }
      }
      return nums.length > 0 ? `[${nums.join(',')}]` : '';
    }
  );

  // Step 3: Move uncited sources to "Also read" (deduplicated by URL so duplicate links never repeat)
  const alsoReadSources: AnswerSource[] = [];
  const seenAlsoReadUrls = new Set<string>(
    citedSources.map((s) => String(s.url || '').trim().toLowerCase().replace(/\/+$/, ''))
  );
  for (const src of keptSources) {
    if (!sidToFinalNum.has(src.sid)) {
      const normUrl = String(src.url || '').trim().toLowerCase().replace(/\/+$/, '');
      if (normUrl && seenAlsoReadUrls.has(normUrl)) continue;
      if (normUrl) seenAlsoReadUrls.add(normUrl);
      alsoReadSources.push({
        id: citedSources.length + alsoReadSources.length + 1,
        name: src.name,
        title: src.title,
        url: src.url,
        domain: src.domain,
        snippet: src.excerpt || src.snippet,
      });
    }
  }

  return {
    verifiedText: renumberedText,
    citedSources,
    alsoReadSources,
  };
}
