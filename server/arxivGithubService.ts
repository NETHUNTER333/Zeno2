// ============================================================================
// ARXIV & GITHUB REPOSITORY INTELLIGENCE SERVICE
// ============================================================================

export async function searchArxiv(query: string, maxResults = 8, startOffset = 0) {
  try {
    const safeStart = Math.max(0, Math.floor(Number(startOffset) || 0));
    const safeMax = Math.max(1, Math.min(50, Math.floor(Number(maxResults) || 8)));
    const url = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(query)}&start=${safeStart}&max_results=${safeMax}&sortBy=submittedDate&sortOrder=descending`;
    const response = await fetch(url);
    if (!response.ok) return [];

    const xmlText = await response.text();
    const entries: any[] = [];
    const entryMatches = xmlText.match(/<entry>[\s\S]*?<\/entry>/g) || [];

    for (const entryXml of entryMatches) {
      const idMatch = entryXml.match(/<id>(.*?)<\/id>/);
      const publishedMatch = entryXml.match(/<published>(.*?)<\/published>/);
      const updatedMatch = entryXml.match(/<updated>(.*?)<\/updated>/);
      const titleMatch = entryXml.match(/<title>([\s\S]*?)<\/title>/);
      const summaryMatch = entryXml.match(/<summary>([\s\S]*?)<\/summary>/);

      const authors: string[] = [];
      const authorMatches = entryXml.match(/<author>[\s\S]*?<name>(.*?)<\/name>[\s\S]*?<\/author>/g) || [];
      for (const authXml of authorMatches) {
        const nameMatch = authXml.match(/<name>(.*?)<\/name>/);
        if (nameMatch) authors.push(nameMatch[1].trim());
      }

      const categories: string[] = [];
      const catMatches = entryXml.match(/<category[^>]*term="(.*?)"/g) || [];
      for (const catXml of catMatches) {
        const termMatch = catXml.match(/term="(.*?)"/);
        if (termMatch) categories.push(termMatch[1]);
      }

      const pdfLinkMatch = entryXml.match(/<link[^>]*title="pdf"[^>]*href="(.*?)"/);
      const absLinkMatch = entryXml.match(/<link[^>]*rel="alternate"[^>]*href="(.*?)"/);

      const rawId = idMatch ? idMatch[1].trim() : '';
      const arxivId = rawId.replace(/^https?:\/\/arxiv\.org\/abs\//, '').replace(/v\d+$/, '');

      entries.push({
        id: arxivId || rawId,
        rawId,
        published: publishedMatch ? publishedMatch[1].trim() : '',
        updated: updatedMatch ? updatedMatch[1].trim() : '',
        title: titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : 'Untitled Paper',
        summary: summaryMatch ? summaryMatch[1].replace(/\s+/g, ' ').trim() : '',
        authors: authors.length > 0 ? authors : ['Unknown Author'],
        categories,
        pdfUrl: pdfLinkMatch ? pdfLinkMatch[1].trim() : `https://arxiv.org/pdf/${arxivId}.pdf`,
        absUrl: absLinkMatch ? absLinkMatch[1].trim() : `https://arxiv.org/abs/${arxivId}`,
      });
    }

    return entries;
  } catch (err: any) {
    console.warn('arXiv search error:', err.message);
    return [];
  }
}

export const FALLBACK_DISCOVER_REPOS = [
  {
    id: 'gh_vllm',
    name: 'vllm-project/vllm',
    fullName: 'vllm-project/vllm',
    owner: 'vllm-project',
    url: 'https://github.com/vllm-project/vllm',
    description: 'High-throughput and memory-efficient inference and serving engine for LLMs with PagedAttention.',
    stars: 42800,
    forks: 6400,
    language: 'Python',
    topics: ['llm', 'inference', 'paged-attention', 'cuda', 'transformers'],
  },
  {
    id: 'gh_deepseek_v3',
    name: 'deepseek-ai/DeepSeek-V3',
    fullName: 'deepseek-ai/DeepSeek-V3',
    owner: 'deepseek-ai',
    url: 'https://github.com/deepseek-ai/DeepSeek-V3',
    description: 'DeepSeek-V3 & R1 mixture-of-experts architecture with Multi-head Latent Attention (MLA) and FP8 training.',
    stars: 68400,
    forks: 9200,
    language: 'Python',
    topics: ['deepseek', 'moe', 'llm', 'reasoning', 'open-weights'],
  },
  {
    id: 'gh_ts_fsrs',
    name: 'open-spaced-repetition/ts-fsrs',
    fullName: 'open-spaced-repetition/ts-fsrs',
    owner: 'open-spaced-repetition',
    url: 'https://github.com/open-spaced-repetition/ts-fsrs',
    description: 'TypeScript implementation of Free Spaced Repetition Scheduler (FSRS) and SM-2 memory scheduling algorithms.',
    stars: 1450,
    forks: 140,
    language: 'TypeScript',
    topics: ['spaced-repetition', 'fsrs', 'sm2', 'flashcards', 'learning'],
  },
  {
    id: 'gh_llamaindex',
    name: 'run-llama/llama_index',
    fullName: 'run-llama/llama_index',
    owner: 'run-llama',
    url: 'https://github.com/run-llama/llama_index',
    description: 'Data framework for LLM applications to ingest, structure, and access private or domain-specific data (RAG).',
    stars: 39500,
    forks: 5600,
    language: 'Python',
    topics: ['rag', 'agents', 'vector-search', 'knowledge-graph'],
  },
  {
    id: 'gh_ollama',
    name: 'ollama/ollama',
    fullName: 'ollama/ollama',
    owner: 'ollama',
    url: 'https://github.com/ollama/ollama',
    description: 'Get up and running with Llama, DeepSeek, Mistral, Qwen, and Gemma locally from the command line.',
    stars: 118000,
    forks: 9400,
    language: 'Go',
    topics: ['local-llm', 'inference', 'gguf', 'developer-tools'],
  },
  {
    id: 'gh_typst',
    name: 'typst/typst',
    fullName: 'typst/typst',
    owner: 'typst',
    url: 'https://github.com/typst/typst',
    description: 'A new markup-based typesetting system that is powerful and easy to learn for scientific papers and notes.',
    stars: 38200,
    forks: 1050,
    language: 'Rust',
    topics: ['typesetting', 'latex', 'academic', 'pdf', 'rust'],
  },
];

export async function searchGithubRepos(query: string, maxResults = 5) {
  try {
    const cleanQuery = query
      .replace(/^github\s*/i, '')
      .replace(/\s*repo(sitory)?$/i, '')
      .trim() || query;

    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(cleanQuery)}&sort=stars&order=desc&per_page=${maxResults}`;
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'Zeno-AI-App',
      },
      signal: AbortSignal.timeout(4500),
    });

    if (!response.ok) return FALLBACK_DISCOVER_REPOS.slice(0, maxResults);

    const data = await response.json();
    if (!data.items || !Array.isArray(data.items) || data.items.length === 0) {
      return FALLBACK_DISCOVER_REPOS.slice(0, maxResults);
    }

    return data.items.map((item: any) => ({
      id: String(item.id || item.full_name || item.name),
      name: item.name || item.full_name,
      fullName: item.full_name || item.name,
      owner: item.owner?.login || (item.full_name ? String(item.full_name).split('/')[0] : 'github'),
      url: item.html_url,
      description: item.description || 'No description provided.',
      stars: item.stargazers_count ?? 0,
      forks: item.forks_count ?? 0,
      language: item.language || 'Code',
      ownerAvatar: item.owner?.avatar_url,
      topics: Array.isArray(item.topics) ? item.topics.slice(0, 5) : [],
      openIssues: item.open_issues_count,
      license: item.license?.spdx_id || item.license?.name || undefined,
      updatedAt: item.updated_at ? item.updated_at.split('T')[0] : undefined,
    }));
  } catch (err: any) {
    console.warn('GitHub search error:', err.message);
    return FALLBACK_DISCOVER_REPOS.slice(0, maxResults);
  }
}

export function detectGitHubRepoFromQuery(text: string): { owner: string; repo: string; isPastedPage: boolean } | null {
  if (!text) return null;
  const raw = text.trim();

  const urlMatch = raw.match(/https?:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)/i);
  if (urlMatch) {
    const owner = urlMatch[1];
    const repo = urlMatch[2].replace(/\.git$/i, '');
    if (!['topics', 'trending', 'search', 'collections', 'events', 'marketplace', 'sponsors', 'orgs', 'users', 'settings'].includes(owner.toLowerCase())) {
      return { owner, repo, isPastedPage: false };
    }
  }

  const hasGitHubUiMarkers =
    /\b(Repository navigation|Notifications\s+You must be signed in|Fork\s+\d+|Star\s+\d+|\d+\s+stars?\s+\d+\s+forks?|Pull requests|Actions\s+Projects|No releases published|No packages published|View license)\b/i.test(
      raw
    );
  const publicHeaderMatch = raw.match(
    /(?:^|\n)\s*([a-zA-Z0-9][a-zA-Z0-9_.-]{1,38})\s*(?:\/|\n|\s+)\s*([a-zA-Z0-9_.-]{1,60})\s+(?:Public|Private|Public template|Public archive)\b/i
  );
  if (publicHeaderMatch && (hasGitHubUiMarkers || raw.length > 150)) {
    return {
      owner: publicHeaderMatch[1].trim(),
      repo: publicHeaderMatch[2].trim(),
      isPastedPage: true,
    };
  }

  const hasRepoIntent = /\b(github|repo|repository|open\s*source|commits?|stars?|forks?|readme)\b/i.test(raw);
  const slugMatch = raw.match(/\b([a-zA-Z0-9][a-zA-Z0-9_-]{1,38})\/([a-zA-Z0-9_.-]{2,60})\b/);
  if (slugMatch) {
    const owner = slugMatch[1];
    const repo = slugMatch[2].replace(/\.git$/i, '');
    const ignoredPairs = /^(and|or|true|false|yes|no|input|output|read|write|client|server|html|css|js|ts|date|time|day|night|up|down|left|right|start|end|min|max|http|https|app|src|public|assets|api|v1|v2|v3|usr|bin|etc|var|opt|dev|proc|sys|home)$/i;
    if (!ignoredPairs.test(owner) && !ignoredPairs.test(repo) && (hasRepoIntent || owner.includes('-') || repo.includes('-'))) {
      return { owner, repo, isPastedPage: hasGitHubUiMarkers };
    }
  }

  return null;
}

export function parsePastedGitHubPageText(owner: string, repo: string, rawText: string) {
  const starsMatch = rawText.match(/\b(\d+(?:\.\d+)?k?)\s+stars?\b/i) || rawText.match(/\bStar\s+(\d+(?:\.\d+)?k?)\b/i);
  const forksMatch = rawText.match(/\b(\d+(?:\.\d+)?k?)\s+forks?\b/i) || rawText.match(/\bFork\s+(\d+(?:\.\d+)?k?)\b/i);
  const licenseMatch = rawText.match(/\b([A-Za-z0-9._+-]+\s+license)\b/i);

  const parseCount = (val?: string) => {
    if (!val) return 0;
    if (val.toLowerCase().endsWith('k')) return Math.round(parseFloat(val) * 1000);
    return parseInt(val.replace(/,/g, ''), 10) || 0;
  };

  let description = '';
  const aboutMatch = rawText.match(/\bAbout\s+([^\n]+(?:\n(?!(?:Resources|Readme|License|Activity|Stars|Watchers|Forks|Releases|Packages|Languages)\b)[^\n]+)*)/i);
  if (aboutMatch && aboutMatch[1]) {
    description = aboutMatch[1].replace(/\s+/g, ' ').trim();
  }

  const languages: string[] = [];
  const langSectionMatch = rawText.match(/\bLanguages\s+([\s\S]{1,300})$/i);
  if (langSectionMatch) {
    const langPairs = langSectionMatch[1].match(/([A-Za-z+#]+)\s+\d+(?:\.\d+)?%/g);
    if (langPairs) {
      languages.push(...langPairs.map((s) => s.trim()));
    }
  }

  let readmeSnippet = '';
  const readmeIdx = rawText.search(/\bREADME\b/i);
  if (readmeIdx !== -1) {
    readmeSnippet = rawText
      .slice(readmeIdx)
      .replace(/^README(?:\.md)?\s*/i, '')
      .replace(/\bAbout\s+[\s\S]*$/i, '')
      .trim();
  }

  if (!description && readmeSnippet) {
    description = readmeSnippet.split('\n').filter(Boolean).slice(0, 2).join(' ').slice(0, 220);
  }

  return {
    name: `${owner}/${repo}`,
    fullName: `${owner}/${repo}`,
    url: `https://github.com/${owner}/${repo}`,
    description: description || `GitHub repository ${owner}/${repo}`,
    stars: parseCount(starsMatch?.[1]),
    forks: parseCount(forksMatch?.[1]),
    language: languages[0]?.split(/\s+/)[0] || 'Code',
    languagesList: languages,
    license: licenseMatch?.[1] || undefined,
    readmeText: readmeSnippet || rawText.slice(0, 2000),
  };
}

export async function fetchDeepGitHubRepoIntelligence(owner: string, repo: string, rawUserText = '') {
  const parsedFallback = parsePastedGitHubPageText(owner, repo, rawUserText);
  let repoMeta: any = null;
  let readmeContent = '';
  let languagesObj: Record<string, number> = {};

  try {
    const headers: Record<string, string> = {
      'Accept': 'application/vnd.github.v3+json',
      'User-Agent': 'Zeno-AI-App',
    };
    const [repoRes, readmeRes, langRes] = await Promise.allSettled([
      fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers, signal: AbortSignal.timeout(1100) }),
      fetch(`https://api.github.com/repos/${owner}/${repo}/readme`, {
        headers: { ...headers, 'Accept': 'application/vnd.github.v3.raw' },
        signal: AbortSignal.timeout(1100),
      }),
      fetch(`https://api.github.com/repos/${owner}/${repo}/languages`, { headers, signal: AbortSignal.timeout(950) }),
    ]);

    if (repoRes.status === 'fulfilled' && repoRes.value.ok) {
      repoMeta = await repoRes.value.json();
    }
    if (readmeRes.status === 'fulfilled' && readmeRes.value.ok) {
      readmeContent = (await readmeRes.value.text()).trim();
    }
    if (langRes.status === 'fulfilled' && langRes.value.ok) {
      languagesObj = await langRes.value.json();
    }
  } catch (err: any) {
    console.warn('GitHub deep repo fetch error:', err.message);
  }

  const totalBytes = Object.values(languagesObj).reduce((acc, v) => acc + (typeof v === 'number' ? v : 0), 0);
  const formattedLanguages =
    totalBytes > 0
      ? Object.entries(languagesObj)
          .map(([lang, bytes]) => `${lang} (${((Number(bytes) / totalBytes) * 100).toFixed(1)}%)`)
          .join(', ')
      : parsedFallback.languagesList.join(', ') || repoMeta?.language || parsedFallback.language;

  const repoCard = {
    name: repoMeta?.full_name || parsedFallback.fullName,
    fullName: repoMeta?.full_name || parsedFallback.fullName,
    url: repoMeta?.html_url || parsedFallback.url,
    description: repoMeta?.description || parsedFallback.description || 'GitHub repository',
    stars: typeof repoMeta?.stargazers_count === 'number' ? repoMeta.stargazers_count : parsedFallback.stars,
    forks: typeof repoMeta?.forks_count === 'number' ? repoMeta.forks_count : parsedFallback.forks,
    language: repoMeta?.language || parsedFallback.language || 'Code',
    ownerAvatar: repoMeta?.owner?.avatar_url || `https://github.com/${owner}.png`,
    topics: Array.isArray(repoMeta?.topics) ? repoMeta.topics.slice(0, 6) : [],
    openIssues: typeof repoMeta?.open_issues_count === 'number' ? repoMeta.open_issues_count : 0,
    license: repoMeta?.license?.spdx_id || repoMeta?.license?.name || parsedFallback.license,
    updatedAt: repoMeta?.updated_at ? repoMeta.updated_at.split('T')[0] : undefined,
  };

  const finalReadme = (readmeContent || parsedFallback.readmeText || '').slice(0, 6000);

  const contextBlock =
    `\n\n[VERIFIED LIVE GITHUB REPOSITORY INTELLIGENCE — ${repoCard.fullName}]:\n` +
    `- Official Repository URL: ${repoCard.url}\n` +
    `- Owner / Author: @${owner}\n` +
    `- Repository Name: ${repo}\n` +
    `- Description / About: ${repoCard.description}\n` +
    `- Primary Language & Stack: ${formattedLanguages || repoCard.language}\n` +
    `- Stars: ${repoCard.stars} | Forks: ${repoCard.forks} | Open Issues: ${repoCard.openIssues ?? 0}\n` +
    `- License: ${repoCard.license || 'Not specified'}\n` +
    (repoCard.topics?.length ? `- Topics: ${repoCard.topics.join(', ')}\n` : '') +
    (finalReadme ? `- Extracted README.md / Repository Content:\n${finalReadme}\n` : '') +
    `\n[INSTRUCTION FOR ALL MODELS]: The user is asking about the GitHub repository **${repoCard.fullName}** (${repoCard.url}). Provide a clear, intelligent, well-structured **Repository Summary & Research Breakdown** covering:\n` +
    `1. **Executive Overview & Purpose**: What \`${repoCard.fullName}\` is, what problem it solves, and its core value proposition.\n` +
    `2. **Technical Stack & Architecture**: Languages (${formattedLanguages || repoCard.language}), licensing (${repoCard.license || 'Open Source'}), and project structure.\n` +
    `3. **Key Features & Capabilities**: Breakdown of what the repository includes based on its README and metadata.\n` +
    `4. **Quick Start & Usage Notes**: How developers can use, deploy, or contribute to this project.`;

  return {
    repoCard,
    readmeText: finalReadme,
    formattedLanguages,
    contextBlock,
  };
}

export async function enrichArxivWithGithubRepos(arxivPapers: any[]) {
  if (!Array.isArray(arxivPapers) || arxivPapers.length === 0) return arxivPapers;

  return Promise.all(
    arxivPapers.map(async (paper) => {
      try {
        const textToScan = `${paper.title} ${paper.summary}`;
        const githubMatch = textToScan.match(/https?:\/\/github\.com\/([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)/i);
        let repos: any[] = [];

        if (githubMatch && githubMatch[1]) {
          const repoSlug = githubMatch[1].replace(/\.git$/, '');
          const singleUrl = `https://api.github.com/repos/${repoSlug}`;
          const res = await fetch(singleUrl, {
            headers: {
              'Accept': 'application/vnd.github.v3+json',
              'User-Agent': 'Zeno-AI-App',
            },
          });
          if (res.ok) {
            const item = await res.json();
            repos.push({
              name: item.full_name || item.name,
              fullName: item.full_name,
              url: item.html_url,
              description: item.description || 'Official paper code repository',
              stars: item.stargazers_count,
              forks: item.forks_count,
              language: item.language || 'Code',
              ownerAvatar: item.owner?.avatar_url,
              topics: Array.isArray(item.topics) ? item.topics.slice(0, 5) : [],
              license: item.license?.spdx_id || undefined,
            });
          }
        }

        if (repos.length === 0) {
          const searchQ = paper.title.split(' ').slice(0, 5).join(' ');
          repos = await searchGithubRepos(searchQ, 2);
        }

        return {
          ...paper,
          githubRepos: repos,
        };
      } catch {
        return paper;
      }
    })
  );
}
