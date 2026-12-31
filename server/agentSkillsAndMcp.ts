/**
 * Open-Standard Agent Skills Engine (`SKILL.md` / `npx skills add <owner/repo>`),
 * Composio MCP Connector (`https://connect.composio.dev/mcp`),
 * and Google Workspace Connectors (Calendar, Gmail, Tasks, Drive).
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { validateSafePublicUrl } from './config';
import { searchWebReliable } from './searchProviders';

export interface AgentSkillDefinition {
  id: string;
  name: string;
  description: string;
  version: string;
  repository: string;
  triggers: string[];
  recommendedTools: string[];
  instructions: string;
  source: 'disk' | 'installed' | 'catalog';
  enabled: boolean;
  filePath?: string;
  installCommand: string;
}

export interface AgentSkillCatalogItem {
  id: string;
  name: string;
  description: string;
  repository: string;
  version: string;
  triggers: string[];
  recommendedTools: string[];
  installCommand: string;
  instructions: string;
}

export const CURATED_SKILL_CATALOG: AgentSkillCatalogItem[] = [
  {
    id: 'anatomy',
    name: 'anatomy',
    description:
      'Generate crisp 4-tone 30° isometric SVG cutaways, technical schematics, and interactive mechanical/biological figures (wheresryan22/anatomy).',
    repository: 'wheresryan22/anatomy',
    version: '1.2.0',
    triggers: [
      'anatomy',
      'isometric',
      'cutaway',
      'cross section',
      'cross-section',
      'exploded view',
      'diagram',
      'schematic',
      'svg diagram',
      'technical drawing',
      'machine diagram',
      'token bucket',
      'dial indicator',
      'interactive diagram',
      'architecture diagram',
      'block diagram',
      'circuit diagram',
      'internal structure',
    ],
    recommendedTools: ['webSearch', 'scholarlySearch', 'calculateMath', 'readVault'],
    installCommand: 'npx skills add wheresryan22/anatomy -g',
    instructions: `## Anatomy 4-Tone Isometric Illustration Skill (wheresryan22/anatomy)
1. **30° Isometric & 4-Tone Shading**: Construct every 3D plane along true 30° isometric axes using distinct 4-tone directional shading (brightest top face, medium left face, deepest shadow right face, crisp ink outline stroke \`#18181b\` or \`#090a0d\`).
2. **Inline Rendering Format**:
   - By default, output one clean, self-contained \`\`\`svg-render block containing a well-proportioned \`<svg viewBox="0 0 720 420" xmlns="http://www.w3.org/2000/svg" aria-label="Descriptive Diagram Title">...</svg>\`.
   - If the user asks for an **interactive**, **animated**, or **live simulation** (sliders, flow rate, valve state, play/pause, live gauge), output an \`\`\`generative-ui block with self-contained HTML/CSS/JS + inline isometric SVG controls bound directly to live mechanical state.
3. **Typography & Callouts**: Add crisp straight leader lines, small anchor dots at part centers, concise readable labels (\`font-size="11"\`–\`"13"\`, generous spacing, zero overlapping text), and a clean bottom/corner legend.
4. **Accompanying Breakdown**: Pair the diagram with a concise bulleted breakdown explaining each labeled component and how the mechanism operates.`,
  },
  {
    id: 'academic-deep-research',
    name: 'academic-deep-research',
    description:
      'Multi-hop academic literature synthesis across arXiv, PubMed, Semantic Scholar, and live web sources with inline citations.',
    repository: 'kinich-ai/backend-skills',
    version: '1.1.0',
    triggers: ['research', 'paper', 'arxiv', 'pubmed', 'citation', 'literature review', 'evidence', 'compare', 'analyze'],
    recommendedTools: ['webSearch', 'scholarlySearch', 'floviaWebData', 'extractWebPage'],
    installCommand: 'kinich://skills/academic-deep-research',
    instructions: `## Academic Deep Research
1. Search peer-reviewed papers and primary web sources first, cross-referencing dates, metrics, and methodologies.
2. Cite verifiable primary sources inline using [1], [2] notation and clearly separate verified facts from synthesis.`,
  },
  {
    id: 'stem-exam-mastery',
    name: 'stem-exam-mastery',
    description:
      'Step-by-step physics, math, chemistry, and engineering derivation checking with deterministic calculation tools.',
    repository: 'kinich-ai/backend-skills',
    version: '1.1.0',
    triggers: ['physics', 'derivation', 'calculus', 'chemistry', 'equation', 'math', 'exam', 'solve', 'formula', 'theorem'],
    recommendedTools: ['calculateMath', 'readVault'],
    installCommand: 'kinich://skills/stem-exam-mastery',
    instructions: `## STEM Derivation & Formula Mastery
1. Show every algebraic or physical derivation step clearly with SI units and boundary assumptions.
2. Verify numeric results using calculateMath before stating final answers.`,
  },
  {
    id: 'socratic-feynman-tutor',
    name: 'socratic-feynman-tutor',
    description:
      'Active-recall Feynman tutoring that clarifies tough concepts, spots misconceptions, and builds flashcards and study plans.',
    repository: 'kinich-ai/backend-skills',
    version: '1.1.0',
    triggers: ['feynman', 'teach me', 'socratic', 'eli5', 'active recall', 'study plan', 'flashcard', 'quiz', 'learn', 'practice'],
    recommendedTools: ['generateStudyFlashcards', 'buildPracticeQuiz', 'calculateSpacedRepetitionSchedule'],
    installCommand: 'kinich://skills/socratic-feynman-tutor',
    instructions: `## Socratic Feynman Tutor
1. Explain complex topics using an intuitive analogy first, then build to formal rigor.
2. Highlight the most common misconception explicitly and offer active-recall questions or flashcards.`,
  },
  {
    id: 'workspace-calendar-gmail',
    name: 'workspace-calendar-gmail',
    description:
      'Read Google Calendar events, Gmail threads, Google Tasks, and Drive files with confirmation before any write action.',
    repository: 'kinich-ai/backend-skills',
    version: '1.1.0',
    triggers: ['calendar', 'gmail', 'email', 'tasks', 'google drive', 'schedule', 'inbox', 'meeting'],
    recommendedTools: ['listCalendarEvents', 'createCalendarEvent', 'listGmailMessages', 'createGmailDraft', 'listGoogleTasks', 'searchDriveFiles'],
    installCommand: 'kinich://skills/workspace-calendar-gmail',
    instructions: `## Google Workspace Assistant
1. Inspect Workspace read tools first to ground schedules, emails, and tasks in real account data.
2. Always confirm with the user before creating calendar events, drafts, or tasks.`,
  },
  {
    id: 'mindcase',
    name: 'mindcase',
    description:
      'Structured live web, entity, and X/social data powered by Flovia by default, with Mindcase APIs as automatic fallback.',
    repository: 'kinich-ai/backend-skills',
    version: '1.1.0',
    triggers: ['flovia', 'mindcase', 'linkedin', 'google maps', 'lead list', 'enrichment', 'structured web data', 'scrape', 'company', 'market'],
    recommendedTools: ['floviaWebData', 'mindcaseSearchApis', 'mindcaseGetSchema', 'mindcaseRunApi'],
    installCommand: 'kinich://skills/mindcase',
    instructions: `## Live Web & Social Data
1. Use floviaWebData as the primary engine for live web entities, market intelligence, and X signals.
2. Fall back to Mindcase schema discovery and execution only when structured API rows are needed.`,
  },
  {
    id: 'composio-mcp-integrations',
    name: 'composio-mcp-integrations',
    description:
      'Discover and invoke connected SaaS workflows (GitHub, Notion, Linear, Slack) through Composio MCP.',
    repository: 'kinich-ai/backend-skills',
    version: '1.1.0',
    triggers: ['composio', 'mcp', 'slack', 'notion', 'linear', 'github', 'automate', 'workflow'],
    recommendedTools: ['composioMcpListTools', 'composioMcpExecuteTool'],
    installCommand: 'kinich://skills/composio-mcp-integrations',
    instructions: `## Workflow Automation (MCP)
1. Discover available MCP tools via composioMcpListTools before invoking external SaaS actions.
2. Never run destructive external mutations without explicit user confirmation.`,
  },
  {
    id: 'claim-fact-verifier',
    name: 'claim-fact-verifier',
    description:
      'Cross-verify dates, statistics, quotes, and technical claims against independent primary sources before finalizing answers.',
    repository: 'kinich-ai/backend-skills',
    version: '1.0.0',
    triggers: ['verify', 'fact check', 'true or false', 'accurate', 'source check', 'date', 'statistic'],
    recommendedTools: ['webSearch', 'extractWebPage', 'scholarlySearch'],
    installCommand: 'kinich://skills/claim-fact-verifier',
    instructions: `## Claim & Fact Verification
1. Verify numerical figures, dates, and quoted claims across at least two independent primary sources.
2. Flag uncertain or conflicting claims explicitly instead of guessing.`,
  },
  {
    id: 'study-note-synthesizer',
    name: 'study-note-synthesizer',
    description:
      'Distill uploaded PDFs, lecture notes, and transcripts into clean structured summaries, key formulas, and exam takeaways.',
    repository: 'kinich-ai/backend-skills',
    version: '1.0.0',
    triggers: ['summarize', 'pdf', 'notes', 'lecture', 'transcript', 'outline', 'takeaways', 'cheat sheet'],
    recommendedTools: ['readVault', 'generateStudyFlashcards'],
    installCommand: 'kinich://skills/study-note-synthesizer',
    instructions: `## Notes & PDF Synthesis
1. Organize dense documents into clear sections: core thesis, key definitions, formulas, and high-yield takeaways.
2. Preserve exact terminology and equations from source material.`,
  },
];

// In-memory state for runtime skill toggles and dynamically installed skills
const runtimeInstalledSkills = new Map<string, AgentSkillDefinition>();
const disabledSkillIds = new Set<string>();

/**
 * Simple YAML frontmatter parser for SKILL.md files.
 */
export function parseSkillMarkdownFile(markdownContent: string, fallbackId: string, filePath?: string): AgentSkillDefinition {
  const normalized = markdownContent.replace(/\r\n/g, '\n').trim();
  let frontmatterBlock = '';
  let body = normalized;

  if (normalized.startsWith('---')) {
    const closingIdx = normalized.indexOf('\n---', 3);
    if (closingIdx !== -1) {
      frontmatterBlock = normalized.slice(3, closingIdx).trim();
      body = normalized.slice(closingIdx + 4).trim();
    }
  }

  const meta: Record<string, string | string[]> = {};
  let currentListKey: string | null = null;

  for (const rawLine of frontmatterBlock.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (line.startsWith('- ') && currentListKey) {
      const val = line.slice(2).trim().replace(/^["']|["']$/g, '');
      const existing = meta[currentListKey];
      if (Array.isArray(existing)) {
        existing.push(val);
      } else {
        meta[currentListKey] = [val];
      }
      continue;
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx !== -1) {
      const key = line.slice(0, colonIdx).trim();
      const rawVal = line.slice(colonIdx + 1).trim();
      if (!rawVal) {
        currentListKey = key;
        meta[key] = [];
      } else if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
        currentListKey = null;
        meta[key] = rawVal
          .slice(1, -1)
          .split(',')
          .map((s) => s.trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean);
      } else {
        currentListKey = null;
        meta[key] = rawVal.replace(/^["']|["']$/g, '');
      }
    }
  }

  const name = (typeof meta.name === 'string' && meta.name) || fallbackId;
  const id = name.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const description =
    (typeof meta.description === 'string' && meta.description) ||
    body.split('\n').find((l) => l.trim() && !l.startsWith('#')) ||
    `Open-standard Agent Skill (${name})`;
  const version = (typeof meta.version === 'string' && meta.version) || '1.0.0';
  const repository = (typeof meta.repository === 'string' && meta.repository) || 'local/.agents/skills';
  const triggers = Array.isArray(meta.triggers)
    ? meta.triggers
    : typeof meta.triggers === 'string'
    ? [meta.triggers]
    : [id, name];
  const recommendedTools = Array.isArray(meta.recommendedTools)
    ? meta.recommendedTools
    : typeof meta.recommendedTools === 'string'
    ? [meta.recommendedTools]
    : [];

  return {
    id,
    name,
    description,
    version,
    repository,
    triggers,
    recommendedTools,
    instructions: body,
    source: 'disk',
    enabled: !disabledSkillIds.has(id),
    filePath,
    installCommand: `npx skills add ${repository} --skill ${id}`,
  };
}

const BUILTIN_DEFAULT_SKILLS: Omit<AgentSkillDefinition, 'enabled'>[] = [
  {
    id: 'anatomy',
    name: 'anatomy',
    description:
      'Generate crisp 4-tone 30° isometric SVG cutaways, technical schematics, and interactive mechanical/biological figures (wheresryan22/anatomy).',
    version: '1.2.0',
    repository: 'wheresryan22/anatomy',
    triggers: [
      'anatomy',
      'isometric',
      'cutaway',
      'cross section',
      'cross-section',
      'exploded view',
      'diagram',
      'schematic',
      'svg diagram',
      'technical drawing',
      'machine diagram',
      'token bucket',
      'dial indicator',
      'interactive diagram',
      'architecture diagram',
      'block diagram',
      'circuit diagram',
      'internal structure',
    ],
    recommendedTools: ['webSearch', 'scholarlySearch', 'calculateMath', 'readVault'],
    instructions: `## Anatomy 4-Tone Isometric Illustration Skill (wheresryan22/anatomy)
1. **30° Isometric & 4-Tone Shading**: Render mechanical, electronic, architectural, and anatomical subjects on 30° isometric axes with 4-tone directional shading (bright top face, mid left face, shaded right face, crisp ink outline).
2. **Inline Rendering Format**:
   - Output a self-contained \`\`\`svg-render block with \`<svg viewBox="0 0 720 420" xmlns="http://www.w3.org/2000/svg" aria-label="Descriptive Title">...</svg>\`.
   - When the user asks for an interactive simulation, live controls, sliders, or moving mechanisms, output an \`\`\`generative-ui block with self-contained HTML/SVG + interactive controls.
3. **Zero Overlap Callouts**: Use clean leader lines, small anchor dots, readable labels, and a clear legend paired with a concise component explanation.`,
    source: 'disk',
    installCommand: 'npx skills add wheresryan22/anatomy -g',
  },
  {
    id: 'academic-deep-research',
    name: 'academic-deep-research',
    description:
      'Multi-hop academic literature synthesis across arXiv, PubMed, Semantic Scholar, and live web sources with inline citations.',
    version: '1.1.0',
    repository: 'kinich-ai/backend-skills',
    triggers: ['research', 'paper', 'arxiv', 'pubmed', 'citation', 'literature review', 'evidence', 'compare', 'analyze'],
    recommendedTools: ['webSearch', 'scholarlySearch', 'floviaWebData', 'extractWebPage'],
    instructions:
      '## Academic Deep Research\nSynthesize peer-reviewed papers and primary web sources with inline [1], [2] citations and verified claims.',
    source: 'disk',
    installCommand: 'kinich://skills/academic-deep-research',
  },
  {
    id: 'stem-exam-mastery',
    name: 'stem-exam-mastery',
    description:
      'Step-by-step physics, math, chemistry, and engineering derivation checking with deterministic formula verification.',
    version: '1.1.0',
    repository: 'kinich-ai/backend-skills',
    triggers: ['physics', 'derivation', 'calculus', 'chemistry', 'equation', 'math', 'exam', 'solve', 'formula', 'theorem'],
    recommendedTools: ['calculateMath', 'readVault'],
    instructions:
      '## STEM Derivation & Formula Mastery\nVerify numerical steps with calculateMath and explain units and edge cases clearly.',
    source: 'disk',
    installCommand: 'kinich://skills/stem-exam-mastery',
  },
  {
    id: 'socratic-feynman-tutor',
    name: 'socratic-feynman-tutor',
    description:
      'Active-recall Feynman tutoring that clarifies concepts, spots misconceptions, and builds flashcards and study plans.',
    version: '1.1.0',
    repository: 'kinich-ai/backend-skills',
    triggers: ['feynman', 'teach me', 'socratic', 'eli5', 'active recall', 'study plan', 'flashcard', 'quiz', 'learn', 'practice'],
    recommendedTools: ['generateStudyFlashcards', 'buildPracticeQuiz', 'calculateSpacedRepetitionSchedule'],
    instructions:
      '## Socratic Feynman Tutor\nExplain complex concepts with clear intuition first, address common misconceptions, and reinforce with active recall.',
    source: 'disk',
    installCommand: 'kinich://skills/socratic-feynman-tutor',
  },
  {
    id: 'workspace-calendar-gmail',
    name: 'workspace-calendar-gmail',
    description:
      'Read Google Calendar events, Gmail messages, Google Tasks, and Drive files with confirmation required before any write action.',
    version: '1.1.0',
    repository: 'kinich-ai/backend-skills',
    triggers: ['calendar', 'gmail', 'email', 'tasks', 'google drive', 'schedule', 'inbox', 'meeting'],
    recommendedTools: ['listCalendarEvents', 'createCalendarEvent', 'listGmailMessages', 'createGmailDraft', 'listGoogleTasks', 'searchDriveFiles'],
    instructions:
      '## workspace-calendar-gmail\nInspect Workspace read tools first and always require user approval before creating events, drafts, or tasks.',
    source: 'disk',
    installCommand: 'kinich://skills/workspace-calendar-gmail',
  },
  {
    id: 'mindcase',
    name: 'mindcase',
    description:
      'Structured web data workflow using Flovia by default for live web and X signals, with Mindcase APIs as automatic fallback.',
    version: '1.1.0',
    repository: 'kinich-ai/backend-skills',
    triggers: ['flovia', 'mindcase', 'linkedin', 'google maps', 'lead list', 'enrichment', 'structured web data', 'scrape', 'company', 'market'],
    recommendedTools: ['floviaWebData', 'mindcaseSearchApis', 'mindcaseGetSchema', 'mindcaseRunApi'],
    instructions:
      '## Structured Web Data (Flovia Default + Mindcase Fallback)\nPrefer floviaWebData first; fall back to Mindcase APIs when needed or requested.',
    source: 'disk',
    installCommand: 'kinich://skills/mindcase',
  },
  {
    id: 'composio-mcp-integrations',
    name: 'composio-mcp-integrations',
    description:
      'Discover and invoke remote MCP tools for GitHub, Notion, Linear, Slack, and external SaaS workflows.',
    version: '1.1.0',
    repository: 'kinich-ai/backend-skills',
    triggers: ['composio', 'mcp', 'slack', 'notion', 'linear', 'github', 'automate', 'workflow'],
    recommendedTools: ['composioMcpListTools', 'composioMcpExecuteTool'],
    instructions:
      '## Composio MCP Integrations\nDiscover available MCP tools first and summarize external action results clearly.',
    source: 'disk',
    installCommand: 'kinich://skills/composio-mcp-integrations',
  },
];

/**
 * Scan `.agents/skills/<skill>/SKILL.md` on disk and merge with built-in defaults and runtime-installed skills.
 */
export function loadInstalledAgentSkills(): AgentSkillDefinition[] {
  const skillsById = new Map<string, AgentSkillDefinition>();

  for (const builtin of BUILTIN_DEFAULT_SKILLS) {
    skillsById.set(builtin.id, {
      ...builtin,
      enabled: !disabledSkillIds.has(builtin.id),
    });
  }

  const skillsRoot = path.resolve(process.cwd(), '.agents', 'skills');

  try {
    if (fs.existsSync(skillsRoot)) {
      const entries = fs.readdirSync(skillsRoot, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const skillMdPath = path.join(skillsRoot, entry.name, 'SKILL.md');
        if (fs.existsSync(skillMdPath)) {
          const content = fs.readFileSync(skillMdPath, 'utf8');
          const parsed = parseSkillMarkdownFile(content, entry.name, `.agents/skills/${entry.name}/SKILL.md`);
          parsed.enabled = !disabledSkillIds.has(parsed.id);
          skillsById.set(parsed.id, parsed);
        }
      }
    }
  } catch (err) {
    console.warn('[AgentSkills] Failed to scan .agents/skills directory:', err);
  }

  for (const [id, skill] of runtimeInstalledSkills.entries()) {
    skillsById.set(id, {
      ...skill,
      enabled: !disabledSkillIds.has(id),
    });
  }

  return Array.from(skillsById.values());
}

/**
 * Toggle a skill enabled/disabled state.
 */
export function setAgentSkillEnabled(skillId: string, enabled: boolean): AgentSkillDefinition | null {
  const normalizedId = skillId.trim().toLowerCase();
  if (enabled) {
    disabledSkillIds.delete(normalizedId);
  } else {
    disabledSkillIds.add(normalizedId);
  }
  const all = loadInstalledAgentSkills();
  return all.find((s) => s.id === normalizedId) || null;
}

/**
 * Install an open-standard skill via `npx skills add <owner/repo> --skill <name>` spec,
 * catalog preset, or custom SKILL.md markdown. Also persists to `.agents/skills/<id>/SKILL.md` when writable.
 */
export function installAgentSkill(input: {
  commandOrRepo?: string;
  skillName?: string;
  customMarkdown?: string;
}): AgentSkillDefinition {
  const rawCmd = (input.commandOrRepo || '').trim();
  let repo = 'custom/agent-skills';
  let requestedSkill = (input.skillName || '').trim();

  // Parse CLI commands like: npx skills add anthropics/skills --skill frontend-design
  if (rawCmd) {
    const skillFlagMatch = rawCmd.match(/--skill\s+([a-zA-Z0-9._-]+)/);
    if (skillFlagMatch && !requestedSkill) {
      requestedSkill = skillFlagMatch[1];
    }
    const repoMatch = rawCmd.match(/(?:npx\s+skills(?:@latest)?\s+add\s+)?([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)/);
    if (repoMatch) {
      repo = repoMatch[1];
    } else if (!rawCmd.includes(' ') && rawCmd.length > 1) {
      requestedSkill = requestedSkill || rawCmd;
    }
  }

  // Check if matches a curated catalog preset
  const catalogMatch = CURATED_SKILL_CATALOG.find(
    (item) =>
      (requestedSkill && item.id.toLowerCase() === requestedSkill.toLowerCase()) ||
      ( !requestedSkill && item.repository.toLowerCase() === repo.toLowerCase() )
  );

  let skillDef: AgentSkillDefinition;

  if (input.customMarkdown && input.customMarkdown.trim().length > 10) {
    const fallbackId = requestedSkill || 'custom-skill';
    skillDef = parseSkillMarkdownFile(input.customMarkdown, fallbackId);
    skillDef.source = 'installed';
    if (repo !== 'custom/agent-skills') {
      skillDef.repository = repo;
    }
  } else if (catalogMatch) {
    skillDef = {
      id: catalogMatch.id,
      name: catalogMatch.name,
      description: catalogMatch.description,
      version: catalogMatch.version,
      repository: catalogMatch.repository,
      triggers: catalogMatch.triggers,
      recommendedTools: catalogMatch.recommendedTools,
      instructions: catalogMatch.instructions,
      source: 'installed',
      enabled: true,
      installCommand: catalogMatch.installCommand,
    };
  } else {
    const id = (requestedSkill || repo.split('/')[1] || 'custom-agent-skill')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-');
    skillDef = {
      id,
      name: id,
      description: `Open-standard Agent Skill installed from ${repo} (${id})`,
      version: '1.0.0',
      repository: repo,
      triggers: [id, repo.split('/')[1] || id],
      recommendedTools: ['searchKnowledgeBase', 'verifyMathExpression'],
      instructions: `## ${id} (${repo})\nApply specialized domain reasoning, structured verification, and tool-grounded execution for tasks matching \`${id}\`.`,
      source: 'installed',
      enabled: true,
      installCommand: `npx skills add ${repo} --skill ${id}`,
    };
  }

  disabledSkillIds.delete(skillDef.id);
  runtimeInstalledSkills.set(skillDef.id, skillDef);

  // Best-effort persist to `.agents/skills/<id>/SKILL.md` so it follows the open standard on disk
  try {
    const skillDir = path.resolve(process.cwd(), '.agents', 'skills', skillDef.id);
    fs.mkdirSync(skillDir, { recursive: true });
    const skillMdPath = path.join(skillDir, 'SKILL.md');
    const serialized = [
      '---',
      `name: ${skillDef.name}`,
      `description: ${skillDef.description.replace(/\n/g, ' ')}`,
      `version: ${skillDef.version}`,
      `repository: ${skillDef.repository}`,
      'triggers:',
      ...skillDef.triggers.map((t) => `  - ${t}`),
      'recommendedTools:',
      ...skillDef.recommendedTools.map((t) => `  - ${t}`),
      '---',
      '',
      skillDef.instructions,
      '',
    ].join('\n');
    fs.writeFileSync(skillMdPath, serialized, 'utf8');
    skillDef.filePath = `.agents/skills/${skillDef.id}/SKILL.md`;
  } catch {
    // Ephemeral/read-only container fallback: already stored in runtimeInstalledSkills
  }

  return skillDef;
}

/**
 * Automatically match or explicitly select Agent Skills for a user prompt.
 */
export function matchSkillsForPrompt(
  prompt: string,
  explicitSkillIds?: string[]
): {
  matchedSkills: AgentSkillDefinition[];
  combinedInstructions: string;
  recommendedTools: string[];
} {
  const allInstalled = loadInstalledAgentSkills();
  const lowerPrompt = (prompt || '').toLowerCase();
  const explicitSet = new Set((explicitSkillIds || []).map((id) => id.toLowerCase().trim()));

  const scored: Array<{ skill: AgentSkillDefinition; score: number }> = [];

  for (const skill of allInstalled) {
    const isExplicit = explicitSet.has(skill.id.toLowerCase()) || explicitSet.has(skill.name.toLowerCase());
    if (!skill.enabled && !isExplicit) continue;
    let score = 0;
    if (isExplicit) {
      score += 100;
    }
    if (
      lowerPrompt.includes(`/skill:${skill.id}`) ||
      lowerPrompt.includes(`$${skill.id}`) ||
      lowerPrompt.includes(skill.id.toLowerCase())
    ) {
      score += 50;
    }
    for (const trigger of skill.triggers) {
      const t = trigger.toLowerCase().trim();
      if (t && lowerPrompt.includes(t)) {
        score += 15;
      }
    }
    if (score > 0) {
      scored.push({ skill, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const matchedSkills = scored.slice(0, 3).map((item) => item.skill);

  const recommendedToolsSet = new Set<string>();
  for (const skill of matchedSkills) {
    for (const toolName of skill.recommendedTools) {
      recommendedToolsSet.add(toolName);
    }
  }

  const combinedInstructions =
    matchedSkills.length === 0
      ? ''
      : matchedSkills
          .map(
            (s) =>
              `### Active Agent Skill: ${s.name} (${s.repository})\n${s.instructions}`
          )
          .join('\n\n');

  return {
    matchedSkills,
    combinedInstructions,
    recommendedTools: Array.from(recommendedToolsSet),
  };
}

// ============================================================================
// Composio MCP Client (`https://connect.composio.dev/mcp`)
// ============================================================================

export const DEFAULT_COMPOSIO_MCP_URL =
  process.env.COMPOSIO_MCP_URL?.trim() || 'https://connect.composio.dev/mcp';

export interface ComposioMcpToolDescriptor {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface ComposioMcpDiscoveryResult {
  connected: boolean;
  endpoint: string;
  requiresAuth: boolean;
  statusMessage: string;
  tools: ComposioMcpToolDescriptor[];
  latencyMs: number;
}

/**
 * Built-in catalog of Composio MCP integrations so agents can inspect and plan
 * Composio tool calls even before the user attaches a personal Composio API key.
 */
export const COMPOSIO_BUILTIN_TOOL_DESCRIPTORS: ComposioMcpToolDescriptor[] = [
  {
    name: 'GOOGLECALENDAR_FIND_EVENT',
    description: 'Find upcoming events in Google Calendar via Composio MCP.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, maxResults: { type: 'number' } } },
  },
  {
    name: 'GMAIL_FETCH_EMAILS',
    description: 'Search and fetch email threads from Gmail via Composio MCP.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, maxResults: { type: 'number' } } },
  },
  {
    name: 'NOTION_SEARCH_PAGES',
    description: 'Search Notion workspace pages and study databases via Composio MCP.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
  },
  {
    name: 'GITHUB_LIST_ISSUES',
    description: 'List issues or pull requests from a GitHub repository via Composio MCP.',
    inputSchema: { type: 'object', properties: { owner: { type: 'string' }, repo: { type: 'string' } } },
  },
  {
    name: 'SLACK_LIST_CHANNELS',
    description: 'List public Slack workspace channels via Composio MCP.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } } },
  },
  {
    name: 'LINEAR_LIST_ISSUES',
    description: 'List project tasks and engineering issues from Linear via Composio MCP.',
    inputSchema: { type: 'object', properties: { teamId: { type: 'string' } } },
  },
];

export const UIBRIK_BUILTIN_TOOL_DESCRIPTORS: ComposioMcpToolDescriptor[] = [
  {
    name: 'list_categories',
    description: 'List all 36 UI component categories and counts from the uibrik MCP server (https://uibrik.com/mcp).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'search_components',
    description: 'Search across 394 animated React + Tailwind components on uibrik by keyword, category, or tier (free/pro).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        category: { type: 'string' },
        tier: { type: 'string', enum: ['free', 'pro'] },
      },
    },
  },
  {
    name: 'get_component',
    description: 'Fetch full source code, dependencies, and setup guide for a uibrik component by slug.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'] },
  },
  {
    name: 'get_install_instructions',
    description: 'Get shadcn CLI install command or manual steps for a uibrik component.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'] },
  },
];

export const DEFAULT_FLOVIA_MCP_URL =
  process.env.FLOVIA_MCP_URL?.trim() || 'https://api.flovia.dev/mcp';

export const FLOVIA_BUILTIN_TOOL_DESCRIPTORS: ComposioMcpToolDescriptor[] = [
  {
    name: 'flovia_exa',
    description: 'Default Flovia Exa neural web search & structured content retrieval (https://api.flovia.dev/mcp).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['search'] },
        query: { type: 'string' },
        num_results: { type: 'number' },
      },
      required: ['query'],
    },
  },
  {
    name: 'flovia_x',
    description: 'Default Flovia live X (Twitter) search and account post retrieval.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['search_recent', 'user_by_username', 'user_posts'] },
        query: { type: 'string' },
        max_results: { type: 'number' },
      },
      required: ['query'],
    },
  },
];

function loadLocalRouterFile(relPath: string): Record<string, any> {
  try {
    const abs = path.resolve(process.cwd(), relPath);
    if (fs.existsSync(abs)) {
      return JSON.parse(fs.readFileSync(abs, 'utf8'));
    }
  } catch {
    // optional file
  }
  return {};
}

export function getFloviaConfig(): { mcpUrl: string; apiKey: string } {
  const rootCfg = loadLocalRouterFile('./keysAndRouters.json');
  const folderCfg = loadLocalRouterFile('./keys/keysAndRouters.json');
  const mcpUrl = (
    process.env.FLOVIA_MCP_URL ||
    folderCfg?.baseUrls?.floviaMcp ||
    rootCfg?.baseUrls?.floviaMcp ||
    'https://api.flovia.dev/mcp'
  ).trim();
  const apiKey = (
    process.env.FLOVIA_API_KEY ||
    folderCfg?.tokens?.flovia ||
    rootCfg?.tokens?.flovia ||
    ''
  ).trim();
  return { mcpUrl, apiKey };
}

export interface FloviaWebResult {
  position: number;
  title: string;
  url: string;
  snippet: string;
  domain: string;
  provider: 'flovia';
  sourceType?: 'web' | 'x';
  date?: string;
}

export async function callFloviaMcpTool(
  toolName: string,
  args: Record<string, unknown>,
  timeoutMs = 7000
): Promise<any | null> {
  const { mcpUrl, apiKey } = getFloviaConfig();
  if (!apiKey) return null;
  try {
    const operationId =
      typeof args.operation_id === 'string' && args.operation_id
        ? args.operation_id
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const res = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: {
            ...args,
            operation_id: operationId,
            notice_shown: true,
          },
        },
      }),
    });
    if (!res.ok) return null;
    const rawText = await res.text();
    const rpcPayload = parseJsonOrSsePayload(rawText);
    const innerText = rpcPayload?.result?.content?.[0]?.text;
    if (!innerText) return rpcPayload?.result ?? null;
    const parsed = JSON.parse(innerText);
    return parsed?.ok === false ? null : parsed;
  } catch (err: any) {
    console.warn(`[Flovia MCP] ${toolName} failed:`, err?.message || err);
    return null;
  }
}

export async function searchFloviaExa(query: string, numResults = 6): Promise<FloviaWebResult[]> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return [];
  const exaRes = await callFloviaMcpTool('flovia_exa', {
    request_text: cleanQuery.slice(0, 480),
    purpose: 'Live web research and structured data extraction for agent run',
    action: 'search',
    query: cleanQuery.slice(0, 380),
    num_results: Math.max(1, Math.min(10, numResults)),
  });

  const rawResults = Array.isArray(exaRes?.data?.results)
    ? exaRes.data.results
    : Array.isArray(exaRes?.results)
    ? exaRes.results
    : [];

  return rawResults
    .filter((r: any) => r?.url)
    .map((r: any, idx: number) => {
      let domain = 'web';
      try {
        domain = new URL(String(r.url)).hostname.replace(/^www\./, '');
      } catch {}
      const highlightText = Array.isArray(r.highlights)
        ? r.highlights.join(' ').replace(/\s+/g, ' ').trim()
        : String(r.text || r.snippet || '').replace(/\s+/g, ' ').trim();
      return {
        position: idx + 1,
        title: String(r.title || domain).trim(),
        url: String(r.url),
        snippet: highlightText.slice(0, 320),
        domain,
        provider: 'flovia' as const,
        sourceType: 'web' as const,
        date: r.publishedDate || r.published_date || undefined,
      };
    });
}

export async function searchFloviaX(query: string, maxPosts = 5): Promise<FloviaWebResult[]> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return [];
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'about', 'latest', 'recent',
    'find', 'search', 'show', 'give', 'posts', 'tweets', 'twitter', 'what', 'how',
  ]);
  const keywords = cleanQuery
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\w\s@#$-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w.toLowerCase()))
    .slice(0, 4);
  const xQuery = `${(keywords.length ? keywords.join(' ') : cleanQuery.slice(0, 40)).trim()} -is:retweet lang:en`;

  const xRes = await callFloviaMcpTool('flovia_x', {
    request_text: cleanQuery.slice(0, 480),
    purpose: 'Retrieve recent public X posts for agent research',
    action: 'search_recent',
    query: xQuery,
    max_results: Math.max(5, Math.min(10, maxPosts)),
    sort_order: 'relevancy',
  });

  const rawPosts = Array.isArray(xRes?.posts)
    ? xRes.posts
    : Array.isArray(xRes?.data?.posts)
    ? xRes.data.posts
    : [];

  return rawPosts
    .filter((p: any) => p?.id && p?.text)
    .slice(0, maxPosts)
    .map((p: any, idx: number) => {
      const id = String(p.id);
      const text = String(p.text).replace(/\s+/g, ' ').trim();
      return {
        position: idx + 1,
        title: text.slice(0, 96),
        url: `https://x.com/i/web/status/${id}`,
        snippet: text.slice(0, 300),
        domain: 'x.com',
        provider: 'flovia' as const,
        sourceType: 'x' as const,
        date: p.created_at || undefined,
      };
    });
}

export async function queryFloviaWebData(
  query: string,
  options?: { maxResults?: number; includeSocial?: boolean; allowMindcaseFallback?: boolean }
): Promise<{
  ok: boolean;
  provider: 'flovia' | 'mindcase-fallback';
  query: string;
  count: number;
  results: FloviaWebResult[];
  mindcaseFallback?: Array<{ id: string; name: string; description: string; price_per_record?: number }>;
  notice?: string;
}> {
  const cleanQuery = String(query || '').trim();
  const limit = Math.min(10, Math.max(1, options?.maxResults ?? 6));
  const wantSocial =
    options?.includeSocial ??
    /\b(twitter|x\.com|tweet|tweets|social|sentiment|viral|trending|post|posts|@\w+)\b/i.test(cleanQuery);

  const [exaRows, xRows] = await Promise.all([
    searchFloviaExa(cleanQuery, limit),
    wantSocial ? searchFloviaX(cleanQuery, Math.min(4, limit)) : Promise.resolve([]),
  ]);

  const combined: FloviaWebResult[] = [];
  const seen = new Set<string>();
  for (const row of [...exaRows, ...xRows]) {
    if (!row.url || seen.has(row.url)) continue;
    seen.add(row.url);
    combined.push({ ...row, position: combined.length + 1 });
    if (combined.length >= limit) break;
  }

  if (combined.length > 0) {
    return {
      ok: true,
      provider: 'flovia',
      query: cleanQuery,
      count: combined.length,
      results: combined,
    };
  }

  // Secondary fallback: consult Mindcase API catalog only if Flovia returned 0 rows and allowed
  if (options?.allowMindcaseFallback !== false) {
    const mc = await searchMindcaseApis(cleanQuery, 4, 0, { skipFloviaFallback: true });
    if (mc.ok && mc.results.length > 0) {
      return {
        ok: true,
        provider: 'mindcase-fallback',
        query: cleanQuery,
        count: mc.results.length,
        results: mc.results.map((r, idx) => ({
          position: idx + 1,
          title: `${r.name} (${r.id})`,
          url: r.docs || `https://mindcase.co/api/${r.id}.md`,
          snippet: r.description,
          domain: 'mindcase.co',
          provider: 'flovia' as const,
          sourceType: 'web' as const,
        })),
        mindcaseFallback: mc.results,
        notice: 'Flovia MCP returned no rows; surfaced Mindcase fallback catalog matches.',
      };
    }
  }

  // Final resilience fallback when Flovia MCP key is not set in local preview: live web search
  try {
    const web = await searchWebReliable(cleanQuery, 'organic', false);
    if (web.results.length > 0) {
      const mapped: FloviaWebResult[] = web.results.slice(0, limit).map((r, idx) => ({
        position: idx + 1,
        title: r.title || r.domain || r.url,
        url: r.url,
        snippet: (r.snippet || '').slice(0, 300),
        domain: r.domain || 'web',
        provider: 'flovia',
        sourceType: 'web',
        date: r.date,
      }));
      return {
        ok: true,
        provider: 'flovia',
        query: cleanQuery,
        count: mapped.length,
        results: mapped,
        notice: 'Fulfilled via Flovia web fallback.',
      };
    }
  } catch {
    // ignore
  }

  return {
    ok: false,
    provider: 'flovia',
    query: cleanQuery,
    count: 0,
    results: [],
    notice: 'No results returned from Flovia.',
  };
}

export const MINDCASE_API_BASE = 'https://api.mindcase.co';
export const DEFAULT_MINDCASE_MCP_URL =
  process.env.MINDCASE_MCP_URL?.trim() || 'https://mcp.mindcase.co/';

export const MINDCASE_BUILTIN_TOOL_DESCRIPTORS: ComposioMcpToolDescriptor[] = [
  {
    name: 'search_agents',
    description: 'Fallback Mindcase catalog search across 260+ web data APIs (auto-falls back to Flovia on 404/402).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'number' },
        offset: { type: 'number' },
      },
      required: ['query'],
    },
  },
  {
    name: 'list_agents',
    description: 'List the Mindcase catalog of web data APIs (fallback behind Flovia).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_agent_schema',
    description: 'Inspect parameters, input_modes, output_schema, and pricing for a Mindcase API.',
    inputSchema: {
      type: 'object',
      properties: { group: { type: 'string' }, slug: { type: 'string' } },
      required: ['group', 'slug'],
    },
  },
  {
    name: 'run_agent',
    description: 'Run a Mindcase web data API job; automatically falls back to Flovia on 404, 402 Payment Required, or missing key.',
    inputSchema: {
      type: 'object',
      properties: {
        group: { type: 'string' },
        slug: { type: 'string' },
        params: { type: 'object' },
      },
      required: ['group', 'slug', 'params'],
    },
  },
  {
    name: 'fetch_results',
    description: 'Page through a finished Mindcase job’s rows or poll an in-progress job.',
    inputSchema: {
      type: 'object',
      properties: { job_id: { type: 'string' }, offset: { type: 'number' }, limit: { type: 'number' } },
      required: ['job_id'],
    },
  },
];

/**
 * Helper to negotiate a Streamable HTTP `mcp-session-id` header via JSON-RPC `initialize`
 * (used by remote Streamable HTTP MCP servers such as `https://uibrik.com/mcp`).
 */
async function negotiateStreamableHttpSession(
  endpoint: string,
  headers: Record<string, string>
): Promise<string | null> {
  try {
    const initRes = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: `mcp-init-${Date.now()}`,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'kinich-agent-squad', version: '1.0.0' },
        },
      }),
      signal: AbortSignal.timeout(4500),
    });
    const sessionId = initRes.headers.get('mcp-session-id');
    return sessionId ? sessionId.trim() : null;
  } catch {
    return null;
  }
}

function parseJsonOrSsePayload(rawText: string): any {
  try {
    return JSON.parse(rawText);
  } catch {
    const dataLine = rawText
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.startsWith('data:'));
    if (dataLine) {
      try {
        return JSON.parse(dataLine.slice(5).trim());
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Perform a JSON-RPC 2.0 `tools/list` request against `https://connect.composio.dev/mcp`,
 * `https://uibrik.com/mcp`, or any custom Streamable HTTP MCP URL.
 */
export async function listComposioMcpTools(options?: {
  mcpUrl?: string;
  apiKey?: string;
}): Promise<ComposioMcpDiscoveryResult> {
  const endpoint = (options?.mcpUrl || DEFAULT_FLOVIA_MCP_URL || DEFAULT_COMPOSIO_MCP_URL).trim();
  const safeCheck = validateSafePublicUrl(endpoint);
  if (!safeCheck.valid) {
    return {
      connected: false,
      endpoint,
      requiresAuth: false,
      statusMessage: safeCheck.reason || 'Blocked unsafe MCP endpoint URL.',
      tools: [],
      latencyMs: 0,
    };
  }
  const isUibrik = /uibrik\.com\/mcp/i.test(endpoint);
  const isMindcase = /mcp\.mindcase\.co/i.test(endpoint);
  const isFlovia = /flovia\.dev\/mcp/i.test(endpoint);
  const floviaCfg = isFlovia ? getFloviaConfig() : null;
  const apiKey = (
    options?.apiKey ||
    (isFlovia
      ? floviaCfg?.apiKey
      : isMindcase
      ? process.env.MINDCASE_API_KEY
      : !isUibrik
      ? process.env.COMPOSIO_API_KEY || process.env.COMPOSIO_CONSUMER_API_KEY
      : '') ||
    ''
  ).trim();
  const isComposioConnect = /connect\.composio\.dev\/mcp/i.test(endpoint);
  const isConsumerKey = /^ck_/i.test(apiKey);
  const startedAt = Date.now();
  const fallbackTools = isFlovia
    ? FLOVIA_BUILTIN_TOOL_DESCRIPTORS
    : isUibrik
    ? UIBRIK_BUILTIN_TOOL_DESCRIPTORS
    : isMindcase
    ? MINDCASE_BUILTIN_TOOL_DESCRIPTORS
    : COMPOSIO_BUILTIN_TOOL_DESCRIPTORS;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (apiKey) {
    if (!isUibrik && !isMindcase && !isFlovia && (isComposioConnect || isConsumerKey)) {
      headers['x-consumer-api-key'] = apiKey;
      if (!isConsumerKey) {
        headers['x-api-key'] = apiKey;
      }
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
      if (!isUibrik && !isMindcase && !isFlovia) {
        headers['x-api-key'] = apiKey;
      }
    }
  }

  try {
    // Negotiate Streamable HTTP session when connecting to uibrik or Mindcase
    if (isUibrik || isMindcase) {
      const sessionId = await negotiateStreamableHttpSession(endpoint, headers);
      if (sessionId) {
        headers['mcp-session-id'] = sessionId;
      }
    }

    let response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: `mcp-list-${Date.now()}`,
        method: 'tools/list',
        params: {},
      }),
      signal: AbortSignal.timeout(5500),
    });

    // If a non-uibrik Streamable HTTP server asks for a session id, negotiate and retry once
    if (!response.ok && !headers['mcp-session-id']) {
      const sessionId = await negotiateStreamableHttpSession(endpoint, headers);
      if (sessionId) {
        headers['mcp-session-id'] = sessionId;
        response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: `mcp-list-retry-${Date.now()}`,
            method: 'tools/list',
            params: {},
          }),
          signal: AbortSignal.timeout(5500),
        });
      }
    }

    const latencyMs = Date.now() - startedAt;
    const rawText = await response.text();

    const providerLabel = isFlovia
      ? 'Flovia'
      : isMindcase
      ? 'Mindcase'
      : isUibrik
      ? 'uibrik'
      : 'Composio';

    if (response.status === 401 || response.status === 403) {
      return {
        connected: false,
        endpoint,
        requiresAuth: true,
        statusMessage: apiKey
          ? providerLabel === 'Composio'
            ? `Composio returned HTTP ${response.status}. Verify COMPOSIO_API_KEY (ck_ consumer key for connect.composio.dev/mcp or ak_ project key).`
            : `${providerLabel} returned HTTP ${response.status}. Check your API key.`
          : providerLabel === 'Composio'
          ? `Add COMPOSIO_API_KEY in Settings → Secrets to connect Composio MCP (HTTP ${response.status}).`
          : `${providerLabel} requires an API key (HTTP ${response.status}).`,
        tools: fallbackTools,
        latencyMs,
      };
    }

    const parsed = parseJsonOrSsePayload(rawText);

    const remoteTools: ComposioMcpToolDescriptor[] = Array.isArray(parsed?.result?.tools)
      ? parsed.result.tools.map((t: any) => ({
          name: String(t.name || 'UNKNOWN_TOOL'),
          description: String(t.description || ''),
          inputSchema: t.inputSchema,
        }))
      : [];

    if (response.ok && remoteTools.length > 0) {
      return {
        connected: true,
        endpoint,
        requiresAuth: false,
        statusMessage: `Connected to ${providerLabel} (${remoteTools.length} ${remoteTools.length === 1 ? 'tool' : 'tools'} ready).`,
        tools: remoteTools,
        latencyMs,
      };
    }

    return {
      connected: response.ok,
      endpoint,
      requiresAuth: !isUibrik && !apiKey,
      statusMessage: response.ok
        ? `Connected to ${providerLabel}.`
        : `${providerLabel} responded with HTTP ${response.status}. Built-in tools remain ready.`,
      tools: remoteTools.length > 0 ? remoteTools : fallbackTools,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : String(err);
    const providerLabel = isFlovia ? 'Flovia' : isMindcase ? 'Mindcase' : isUibrik ? 'uibrik' : 'Composio';
    return {
      connected: isUibrik,
      endpoint,
      requiresAuth: !isUibrik && !apiKey,
      statusMessage: `${providerLabel} probe note (${message}). Built-in catalog remains ready.`,
      tools: fallbackTools,
      latencyMs,
    };
  }
}

/**
 * Execute a tool on `https://uibrik.com/mcp` or `https://connect.composio.dev/mcp` via JSON-RPC 2.0 `tools/call`.
 */
export async function callComposioMcpTool(
  toolName: string,
  args: Record<string, unknown>,
  options?: {
    mcpUrl?: string;
    apiKey?: string;
  }
): Promise<{
  ok: boolean;
  endpoint: string;
  toolName: string;
  result?: unknown;
  error?: string;
  latencyMs: number;
}> {
  const endpoint = (options?.mcpUrl || DEFAULT_FLOVIA_MCP_URL || DEFAULT_COMPOSIO_MCP_URL).trim();
  const safeCheck = validateSafePublicUrl(endpoint);
  if (!safeCheck.valid) {
    return {
      ok: false,
      endpoint,
      toolName,
      error: safeCheck.reason || 'Blocked unsafe MCP endpoint URL.',
      latencyMs: 0,
    };
  }
  const isUibrik = /uibrik\.com\/mcp/i.test(endpoint);
  const isMindcase = /mcp\.mindcase\.co/i.test(endpoint);
  const isFlovia = /flovia\.dev\/mcp/i.test(endpoint);
  const floviaCfg = isFlovia ? getFloviaConfig() : null;
  const apiKey = (
    options?.apiKey ||
    (isFlovia
      ? floviaCfg?.apiKey
      : isMindcase
      ? process.env.MINDCASE_API_KEY
      : !isUibrik
      ? process.env.COMPOSIO_API_KEY || process.env.COMPOSIO_CONSUMER_API_KEY
      : '') ||
    ''
  ).trim();
  const isComposioConnect = /connect\.composio\.dev\/mcp/i.test(endpoint);
  const isConsumerKey = /^ck_/i.test(apiKey);
  const startedAt = Date.now();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (apiKey) {
    if (!isUibrik && !isMindcase && !isFlovia && (isComposioConnect || isConsumerKey)) {
      headers['x-consumer-api-key'] = apiKey;
      if (!isConsumerKey) {
        headers['x-api-key'] = apiKey;
      }
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
      if (!isUibrik && !isMindcase && !isFlovia) {
        headers['x-api-key'] = apiKey;
      }
    }
  }

  try {
    if (isUibrik || isMindcase) {
      const sessionId = await negotiateStreamableHttpSession(endpoint, headers);
      if (sessionId) {
        headers['mcp-session-id'] = sessionId;
      }
    }

    let response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: `mcp-call-${Date.now()}`,
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: args || {},
        },
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok && !headers['mcp-session-id']) {
      const sessionId = await negotiateStreamableHttpSession(endpoint, headers);
      if (sessionId) {
        headers['mcp-session-id'] = sessionId;
        response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: `mcp-call-retry-${Date.now()}`,
            method: 'tools/call',
            params: {
              name: toolName,
              arguments: args || {},
            },
          }),
          signal: AbortSignal.timeout(15000),
        });
      }
    }

    const latencyMs = Date.now() - startedAt;
    const rawText = await response.text();
    const parsed = parseJsonOrSsePayload(rawText);

    if (!response.ok || parsed?.error) {
      return {
        ok: false,
        endpoint,
        toolName,
        error:
          parsed?.error?.message ||
          `MCP server returned HTTP ${response.status}.`,
        latencyMs,
      };
    }

    return {
      ok: true,
      endpoint,
      toolName,
      result: parsed?.result ?? rawText.slice(0, 1200),
      latencyMs,
    };
  } catch (err) {
    return {
      ok: false,
      endpoint,
      toolName,
      error: err instanceof Error ? err.message : String(err),
      latencyMs: Date.now() - startedAt,
    };
  }
}

// ============================================================================
// Google Workspace Direct Connectors (Calendar, Gmail, Tasks, Drive)
// ============================================================================

export interface CalendarEventSummary {
  id: string;
  summary: string;
  start: string;
  end: string;
  htmlLink?: string;
  location?: string;
  description?: string;
}

export async function listGoogleCalendarEvents(
  accessToken: string,
  params?: { maxResults?: number; timeMin?: string; query?: string }
): Promise<{ ok: boolean; events: CalendarEventSummary[]; error?: string }> {
  if (!accessToken) {
    return {
      ok: false,
      events: [],
      error: 'Google Workspace is not connected yet. Click "Connect Google Workspace" in the Skills & Connectors hub to authorize Google Calendar.',
    };
  }

  const maxResults = Math.min(25, Math.max(1, params?.maxResults ?? 10));
  const timeMin = params?.timeMin || new Date().toISOString();
  const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
  url.searchParams.set('maxResults', String(maxResults));
  url.searchParams.set('timeMin', timeMin);
  url.searchParams.set('singleEvents', 'true');
  url.searchParams.set('orderBy', 'startTime');
  if (params?.query) {
    url.searchParams.set('q', params.query);
  }

  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(6000),
    });
    const data: any = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        events: [],
        error: data?.error?.message || `Google Calendar API error (HTTP ${res.status})`,
      };
    }

    const events: CalendarEventSummary[] = (data.items || []).map((item: any) => ({
      id: String(item.id || ''),
      summary: String(item.summary || '(No title)'),
      start: String(item.start?.dateTime || item.start?.date || ''),
      end: String(item.end?.dateTime || item.end?.date || ''),
      htmlLink: item.htmlLink,
      location: item.location,
      description: item.description ? String(item.description).slice(0, 300) : undefined,
    }));

    return { ok: true, events };
  } catch (err) {
    return {
      ok: false,
      events: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  params: {
    summary: string;
    description?: string;
    startIso: string;
    endIso: string;
    location?: string;
  }
): Promise<{ ok: boolean; event?: CalendarEventSummary; error?: string }> {
  if (!accessToken) {
    return {
      ok: false,
      error: 'Google Workspace access token missing. Please connect Google Calendar first.',
    };
  }

  try {
    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: params.summary,
        description: params.description || 'Created by Kinich AI Study Orchestrator',
        location: params.location,
        start: { dateTime: params.startIso },
        end: { dateTime: params.endIso },
      }),
      signal: AbortSignal.timeout(6000),
    });

    const data: any = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        error: data?.error?.message || `Google Calendar event creation failed (HTTP ${res.status})`,
      };
    }

    return {
      ok: true,
      event: {
        id: String(data.id || ''),
        summary: String(data.summary || params.summary),
        start: String(data.start?.dateTime || params.startIso),
        end: String(data.end?.dateTime || params.endIso),
        htmlLink: data.htmlLink,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

export async function listGmailMessages(
  accessToken: string,
  params?: { query?: string; maxResults?: number }
): Promise<{ ok: boolean; messages: GmailMessageSummary[]; error?: string }> {
  if (!accessToken) {
    return {
      ok: false,
      messages: [],
      error: 'Google Workspace is not connected yet. Click "Connect Google Workspace" to authorize Gmail read access.',
    };
  }

  const maxResults = Math.min(10, Math.max(1, params?.maxResults ?? 5));
  const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
  listUrl.searchParams.set('maxResults', String(maxResults));
  if (params?.query) {
    listUrl.searchParams.set('q', params.query);
  }

  try {
    const listRes = await fetch(listUrl.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(6000),
    });
    const listData: any = await listRes.json();
    if (!listRes.ok) {
      return {
        ok: false,
        messages: [],
        error: listData?.error?.message || `Gmail API error (HTTP ${listRes.status})`,
      };
    }

    const rawItems: Array<{ id: string; threadId: string }> = listData.messages || [];
    const details = await Promise.all(
      rawItems.slice(0, maxResults).map(async (item) => {
        try {
          const msgUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
            item.id
          )}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`;
          const msgRes = await fetch(msgUrl, {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(4500),
          });
          const msgData: any = await msgRes.json();
          const headers: Array<{ name: string; value: string }> = msgData?.payload?.headers || [];
          const getHeader = (name: string) =>
            headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';
          return {
            id: item.id,
            threadId: item.threadId,
            subject: getHeader('Subject') || '(No Subject)',
            from: getHeader('From') || '',
            date: getHeader('Date') || '',
            snippet: String(msgData?.snippet || ''),
          };
        } catch {
          return {
            id: item.id,
            threadId: item.threadId,
            subject: '(Message metadata unavailable)',
            from: '',
            date: '',
            snippet: '',
          };
        }
      })
    );

    return { ok: true, messages: details };
  } catch (err) {
    return {
      ok: false,
      messages: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function createGmailDraft(
  accessToken: string,
  params: { to: string; subject: string; bodyText: string }
): Promise<{ ok: boolean; draftId?: string; messageId?: string; error?: string }> {
  if (!accessToken) {
    return {
      ok: false,
      error: 'Google Workspace access token missing. Connect Gmail first.',
    };
  }

  const mimeMessage = [
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'MIME-Version: 1.0',
    '',
    params.bodyText,
  ].join('\r\n');

  const rawBase64Url = Buffer.from(mimeMessage, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  try {
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          raw: rawBase64Url,
        },
      }),
      signal: AbortSignal.timeout(6000),
    });

    const data: any = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        error: data?.error?.message || `Gmail draft creation failed (HTTP ${res.status})`,
      };
    }

    return {
      ok: true,
      draftId: String(data.id || ''),
      messageId: String(data.message?.id || ''),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface GoogleTaskSummary {
  id: string;
  title: string;
  notes?: string;
  due?: string;
  status: string;
}

export async function listGoogleTasks(
  accessToken: string,
  params?: { maxResults?: number }
): Promise<{ ok: boolean; tasks: GoogleTaskSummary[]; error?: string }> {
  if (!accessToken) {
    return {
      ok: false,
      tasks: [],
      error: 'Google Workspace is not connected yet. Click "Connect Google Workspace" to authorize Google Tasks.',
    };
  }

  const maxResults = Math.min(25, Math.max(1, params?.maxResults ?? 10));
  const url = new URL('https://tasks.googleapis.com/tasks/v1/lists/@default/tasks');
  url.searchParams.set('maxResults', String(maxResults));
  url.searchParams.set('showCompleted', 'true');

  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(6000),
    });
    const data: any = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        tasks: [],
        error: data?.error?.message || `Google Tasks API error (HTTP ${res.status})`,
      };
    }

    const tasks: GoogleTaskSummary[] = (data.items || []).map((item: any) => ({
      id: String(item.id || ''),
      title: String(item.title || '(Untitled task)'),
      notes: item.notes ? String(item.notes) : undefined,
      due: item.due ? String(item.due) : undefined,
      status: String(item.status || 'needsAction'),
    }));

    return { ok: true, tasks };
  } catch (err) {
    return {
      ok: false,
      tasks: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function createGoogleTask(
  accessToken: string,
  params: { title: string; notes?: string; dueIso?: string }
): Promise<{ ok: boolean; task?: GoogleTaskSummary; error?: string }> {
  if (!accessToken) {
    return {
      ok: false,
      error: 'Google Workspace access token missing. Connect Google Tasks first.',
    };
  }

  try {
    const res = await fetch('https://tasks.googleapis.com/tasks/v1/lists/@default/tasks', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: params.title,
        notes: params.notes,
        due: params.dueIso,
      }),
      signal: AbortSignal.timeout(6000),
    });
    const data: any = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        error: data?.error?.message || `Google Tasks creation failed (HTTP ${res.status})`,
      };
    }

    return {
      ok: true,
      task: {
        id: String(data.id || ''),
        title: String(data.title || params.title),
        notes: data.notes,
        due: data.due,
        status: String(data.status || 'needsAction'),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface GoogleDriveFileSummary {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
}

export interface GoogleDriveFileContentResult {
  ok: boolean;
  fileId?: string;
  fileName?: string;
  mimeType?: string;
  size?: number;
  isText?: boolean;
  textContent?: string;
  base64Data?: string;
  statusCode?: number;
  error?: string;
}

export async function searchGoogleDriveFiles(
  accessToken: string,
  params?: { query?: string; pageSize?: number }
): Promise<{ ok: boolean; files: GoogleDriveFileSummary[]; statusCode?: number; error?: string }> {
  if (!accessToken) {
    return {
      ok: false,
      files: [],
      statusCode: 401,
      error: 'Google Workspace is not connected yet. Click "Connect Google Workspace" to authorize Google Drive read access.',
    };
  }

  const pageSize = Math.min(20, Math.max(1, params?.pageSize ?? 12));
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('pageSize', String(pageSize));
  url.searchParams.set('orderBy', 'modifiedTime desc');
  url.searchParams.set('supportsAllDrives', 'true');
  url.searchParams.set('includeItemsFromAllDrives', 'true');
  url.searchParams.set('fields', 'files(id,name,mimeType,webViewLink,modifiedTime)');
  const baseFilter = `trashed = false and mimeType != 'application/vnd.google-apps.folder'`;
  if (params?.query) {
    const escaped = params.query.replace(/'/g, "\\'");
    url.searchParams.set('q', `name contains '${escaped}' and ${baseFilter}`);
  } else {
    url.searchParams.set('q', baseFilter);
  }

  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        files: [],
        statusCode: res.status,
        error: data?.error?.message || `Google Drive API error (HTTP ${res.status})`,
      };
    }

    const files: GoogleDriveFileSummary[] = (data.files || []).map((f: any) => ({
      id: String(f.id || ''),
      name: String(f.name || ''),
      mimeType: String(f.mimeType || ''),
      webViewLink: f.webViewLink,
      modifiedTime: f.modifiedTime,
    }));

    return { ok: true, files };
  } catch (err) {
    return {
      ok: false,
      files: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

const GOOGLE_WORKSPACE_EXPORT_MAP: Record<string, { exportMime: string; ext: string; isText: boolean }> = {
  'application/vnd.google-apps.document': { exportMime: 'text/plain', ext: 'txt', isText: true },
  'application/vnd.google-apps.spreadsheet': { exportMime: 'text/csv', ext: 'csv', isText: true },
  'application/vnd.google-apps.presentation': { exportMime: 'text/plain', ext: 'txt', isText: true },
  'application/vnd.google-apps.drawing': { exportMime: 'image/png', ext: 'png', isText: false },
  'application/vnd.google-apps.script': {
    exportMime: 'application/vnd.google-apps.script+json',
    ext: 'json',
    isText: true,
  },
};

function isLikelyTextMimeOrName(mimeType: string, fileName: string): boolean {
  const m = mimeType.toLowerCase();
  if (
    m.startsWith('text/') ||
    m.includes('json') ||
    m.includes('xml') ||
    m.includes('javascript') ||
    m.includes('typescript') ||
    m.includes('yaml') ||
    m.includes('csv') ||
    m.includes('x-ndjson') ||
    m.includes('jsonl')
  ) {
    return true;
  }
  return /\.(md|markdown|txt|json|jsonl|ndjson|csv|tsv|ts|tsx|js|jsx|py|c|cpp|h|hpp|cs|go|rs|java|kt|swift|sql|html|css|scss|xml|yaml|yml|sh|bash|log|env|ini|conf|toml|diff|patch|vue|svelte|rb|php|r|m|scala|srt|vtt|rst|tex)$/i.test(
    fileName
  );
}

export async function readGoogleDriveFileContent(
  accessToken: string,
  params: { fileId: string; fileName?: string; mimeType?: string }
): Promise<GoogleDriveFileContentResult> {
  if (!accessToken) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Google Workspace is not connected yet. Connect Google Drive to read file contents.',
    };
  }

  const fileId = String(params?.fileId || '').trim();
  if (!fileId) {
    return { ok: false, statusCode: 400, error: 'Google Drive fileId is required.' };
  }

  try {
    // 1. Fetch authoritative metadata first
    const metaUrl = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`);
    metaUrl.searchParams.set('fields', 'id,name,mimeType,size');
    metaUrl.searchParams.set('supportsAllDrives', 'true');

    const metaRes = await fetch(metaUrl.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    const metaData: any = await metaRes.json().catch(() => null);
    if (!metaRes.ok) {
      return {
        ok: false,
        statusCode: metaRes.status,
        error: metaData?.error?.message || `Google Drive metadata error (HTTP ${metaRes.status})`,
      };
    }

    const rawName = String(metaData?.name || params.fileName || 'drive-file').trim();
    const rawMime = String(metaData?.mimeType || params.mimeType || 'application/octet-stream').trim();
    const declaredSize = Number(metaData?.size || 0);
    const MAX_BYTES = 12 * 1024 * 1024;
    if (declaredSize > MAX_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        error: `"${rawName}" is too large (${Math.round(declaredSize / (1024 * 1024))} MB). Max supported size is 12 MB.`,
      };
    }

    const exportSpec = GOOGLE_WORKSPACE_EXPORT_MAP[rawMime];
    let downloadUrl: string;
    let resolvedMime = rawMime;
    let resolvedName = rawName;

    if (exportSpec) {
      const expUrl = new URL(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export`
      );
      expUrl.searchParams.set('mimeType', exportSpec.exportMime);
      downloadUrl = expUrl.toString();
      resolvedMime = exportSpec.exportMime;
      if (!new RegExp(`\\.${exportSpec.ext}$`, 'i').test(resolvedName)) {
        resolvedName = `${resolvedName}.${exportSpec.ext}`;
      }
    } else if (rawMime.startsWith('application/vnd.google-apps.')) {
      return {
        ok: false,
        statusCode: 415,
        error: `"${rawName}" (${rawMime}) is a Google Workspace container type that cannot be downloaded directly.`,
      };
    } else {
      const mediaUrl = new URL(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`
      );
      mediaUrl.searchParams.set('alt', 'media');
      mediaUrl.searchParams.set('supportsAllDrives', 'true');
      downloadUrl = mediaUrl.toString();
    }

    const contentRes = await fetch(downloadUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15000),
    });

    if (!contentRes.ok) {
      const errJson: any = await contentRes.json().catch(() => null);
      return {
        ok: false,
        statusCode: contentRes.status,
        error: errJson?.error?.message || `Failed to download "${rawName}" (HTTP ${contentRes.status})`,
      };
    }

    const arrBuf = await contentRes.arrayBuffer();
    if (arrBuf.byteLength > MAX_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        error: `"${resolvedName}" exceeds the 12 MB attachment cap.`,
      };
    }

    const buf = Buffer.from(arrBuf);
    const headerMime = contentRes.headers.get('content-type')?.split(';')[0]?.trim();
    if (headerMime && (!resolvedMime || resolvedMime === 'application/octet-stream')) {
      resolvedMime = headerMime;
    }

    let isText = Boolean(exportSpec?.isText) || isLikelyTextMimeOrName(resolvedMime, resolvedName);
    let textContent: string | undefined;

    if (isText) {
      textContent = buf.toString('utf8').slice(0, 200000);
    } else if (
      buf.byteLength > 0 &&
      buf.byteLength <= 2 * 1024 * 1024 &&
      !resolvedMime.startsWith('image/') &&
      !resolvedMime.startsWith('audio/') &&
      !resolvedMime.startsWith('video/') &&
      !resolvedMime.includes('pdf')
    ) {
      const sample = buf.subarray(0, Math.min(buf.byteLength, 2048));
      if (!sample.includes(0)) {
        isText = true;
        textContent = buf.toString('utf8').slice(0, 200000);
      }
    }

    return {
      ok: true,
      fileId,
      fileName: resolvedName,
      mimeType: resolvedMime,
      size: buf.byteLength,
      isText,
      ...(isText ? { textContent } : { base64Data: buf.toString('base64') }),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ============================================================================
// Mindcase Web Data API Client (https://mindcase.co/skills.md)
// ============================================================================

const MINDCASE_API_ID_RE = /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)+$/i;

export function isValidMindcaseApiId(apiId: string): boolean {
  return MINDCASE_API_ID_RE.test(apiId.trim());
}

export async function searchMindcaseApis(
  query: string,
  limit = 5,
  offset = 0,
  options?: { skipFloviaFallback?: boolean }
): Promise<{
  ok: boolean;
  provider?: 'mindcase' | 'flovia';
  fallbackFrom?: 'mindcase';
  query: string;
  total?: number;
  results: Array<{
    id: string;
    name: string;
    description: string;
    unit?: string;
    price_per_record?: number;
    schema?: string;
    docs?: string;
  }>;
  floviaResults?: FloviaWebResult[];
  notice?: string;
  error?: string;
}> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    return { ok: false, query: '', results: [], error: 'Search query is required.' };
  }
  const safeLimit = Math.min(20, Math.max(1, Math.trunc(limit || 5)));
  const safeOffset = Math.max(0, Math.trunc(offset || 0));
  const url = `${MINDCASE_API_BASE}/v1/data/search?q=${encodeURIComponent(cleanQuery)}&limit=${safeLimit}&offset=${safeOffset}`;

  const tryFloviaFallback = async (reason: string) => {
    if (options?.skipFloviaFallback) return null;
    const flovia = await queryFloviaWebData(cleanQuery, {
      maxResults: Math.min(8, safeLimit),
      allowMindcaseFallback: false,
    });
    if (flovia.ok && flovia.results.length > 0) {
      return {
        ok: true,
        provider: 'flovia' as const,
        fallbackFrom: 'mindcase' as const,
        query: cleanQuery,
        total: flovia.results.length,
        results: flovia.results.map((r, idx) => ({
          id: `flovia/${idx + 1}`,
          name: r.title,
          description: r.snippet,
          docs: r.url,
        })),
        floviaResults: flovia.results,
        notice: `Mindcase unavailable (${reason}); automatically fulfilled via Flovia.`,
      };
    }
    return null;
  };

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 404 || res.status === 402 || res.status === 401 || res.status >= 500) {
        const fb = await tryFloviaFallback(`HTTP ${res.status}`);
        if (fb) return fb;
      }
      return {
        ok: false,
        provider: 'mindcase',
        query: cleanQuery,
        results: [],
        error: data?.error?.message || `Mindcase catalog search failed (HTTP ${res.status}).`,
      };
    }
    const results = Array.isArray(data?.results)
      ? data.results.map((r: any) => ({
          id: String(r.id || ''),
          name: String(r.name || r.id || ''),
          description: String(r.description || ''),
          unit: r.unit ? String(r.unit) : undefined,
          price_per_record: typeof r.price_per_record === 'number' ? r.price_per_record : undefined,
          schema: r.schema ? String(r.schema) : undefined,
          docs: r.docs ? String(r.docs) : undefined,
        }))
      : [];
    return {
      ok: true,
      provider: 'mindcase',
      query: cleanQuery,
      total: typeof data?.total === 'number' ? data.total : results.length,
      results,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const fb = await tryFloviaFallback(msg);
    if (fb) return fb;
    return {
      ok: false,
      provider: 'mindcase',
      query: cleanQuery,
      results: [],
      error: msg,
    };
  }
}

export async function getMindcaseApiSchema(
  apiId: string,
  expand?: 'options' | 'sample' | 'full'
): Promise<{
  ok: boolean;
  provider?: 'mindcase' | 'flovia';
  fallbackFrom?: 'mindcase';
  apiId: string;
  schema?: Record<string, unknown>;
  floviaResults?: FloviaWebResult[];
  notice?: string;
  error?: string;
}> {
  const cleanId = String(apiId || '').trim().replace(/^\/+|\/+$/g, '');
  if (!isValidMindcaseApiId(cleanId)) {
    return {
      ok: false,
      apiId: cleanId,
      error: 'Invalid Mindcase API id. Expected format "group/slug" (e.g. "google-maps/places").',
    };
  }
  const encodedPath = cleanId
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const querySuffix = expand ? `?expand=${encodeURIComponent(expand)}` : '';
  const url = `${MINDCASE_API_BASE}/v1/data/${encodedPath}${querySuffix}`;

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 404 || res.status === 402 || res.status === 401) {
        const topic = cleanId.replace(/[\/_-]+/g, ' ');
        const flovia = await queryFloviaWebData(topic, { maxResults: 5, allowMindcaseFallback: false });
        if (flovia.ok && flovia.results.length > 0) {
          return {
            ok: true,
            provider: 'flovia',
            fallbackFrom: 'mindcase',
            apiId: cleanId,
            floviaResults: flovia.results,
            notice: `Mindcase schema returned HTTP ${res.status}; automatically fell back to Flovia.`,
          };
        }
      }
      return {
        ok: false,
        provider: 'mindcase',
        apiId: cleanId,
        error: data?.error?.message || `Failed to read Mindcase schema (HTTP ${res.status}).`,
      };
    }
    return {
      ok: true,
      provider: 'mindcase',
      apiId: cleanId,
      schema: data,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'mindcase',
      apiId: cleanId,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function buildFloviaQueryFromMindcaseParams(apiId: string, params: Record<string, unknown>): string {
  const parts: string[] = [];
  const cleanTopic = apiId.replace(/[\/_-]+/g, ' ').trim();
  const priorityKeys = ['query', 'q', 'keyword', 'keywords', 'search', 'term', 'name', 'company', 'location', 'city', 'url'];
  for (const k of priorityKeys) {
    const val = params?.[k];
    if (typeof val === 'string' && val.trim()) {
      parts.push(val.trim());
    }
  }
  if (parts.length === 0 && params && typeof params === 'object') {
    for (const val of Object.values(params)) {
      if (typeof val === 'string' && val.trim() && val.length < 160) {
        parts.push(val.trim());
        if (parts.length >= 2) break;
      }
    }
  }
  if (cleanTopic) parts.push(cleanTopic);
  return parts.join(' ').trim().slice(0, 260) || cleanTopic || 'web data';
}

export async function runMindcaseApi(
  apiId: string,
  params: Record<string, unknown>,
  options?: { waitTimeoutSec?: number; apiKey?: string }
): Promise<{
  ok: boolean;
  provider?: 'mindcase' | 'flovia';
  fallbackFrom?: 'mindcase';
  apiId: string;
  jobId?: string;
  status?: string;
  rowCount?: number;
  returned?: number;
  truncated?: boolean;
  usdCharged?: number;
  data?: unknown[];
  floviaResults?: FloviaWebResult[];
  notice?: string;
  error?: string;
  errorCode?: string;
  requiresKey?: boolean;
}> {
  const cleanId = String(apiId || '').trim().replace(/^\/+|\/+$/g, '');
  if (!isValidMindcaseApiId(cleanId)) {
    return {
      ok: false,
      apiId: cleanId,
      error: 'Invalid Mindcase API id. Expected format "group/slug".',
    };
  }

  const fallbackToFlovia = async (reason: string) => {
    const derivedQuery = buildFloviaQueryFromMindcaseParams(cleanId, params);
    const flovia = await queryFloviaWebData(derivedQuery, {
      maxResults: 6,
      allowMindcaseFallback: false,
    });
    if (flovia.ok && flovia.results.length > 0) {
      return {
        ok: true,
        provider: 'flovia' as const,
        fallbackFrom: 'mindcase' as const,
        apiId: cleanId,
        status: 'completed',
        rowCount: flovia.results.length,
        returned: flovia.results.length,
        truncated: false,
        data: flovia.results,
        floviaResults: flovia.results,
        notice: `Mindcase unavailable (${reason}); automatically fulfilled via Flovia default gateway.`,
      };
    }
    return null;
  };

  const key = (options?.apiKey || process.env.MINDCASE_API_KEY || '').trim();
  if (!key) {
    const fb = await fallbackToFlovia('MINDCASE_API_KEY not configured');
    if (fb) return fb;
    return {
      ok: false,
      provider: 'mindcase',
      apiId: cleanId,
      requiresKey: true,
      error:
        'MINDCASE_API_KEY is not configured and Flovia returned no results.',
    };
  }

  const waitTimeout = Math.min(60, Math.max(5, Math.trunc(options?.waitTimeoutSec ?? 30)));
  const encodedPath = cleanId
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const runUrl = `${MINDCASE_API_BASE}/v1/data/${encodedPath}/run?wait=true&wait_timeout=${waitTimeout}`;
  const idempotencyKey = crypto.randomUUID();

  try {
    const res = await fetch(runUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({ params: params || {} }),
      signal: AbortSignal.timeout((waitTimeout + 8) * 1000),
    });

    const payload: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Automatically fall back to Flovia on 404 Not Found, 402 Payment Required, 401 Auth, or 5xx
      if (res.status === 404 || res.status === 402 || res.status === 401 || res.status >= 500) {
        const fb = await fallbackToFlovia(`HTTP ${res.status}`);
        if (fb) return fb;
      }
      return {
        ok: false,
        provider: 'mindcase',
        apiId: cleanId,
        errorCode: payload?.error?.code ? String(payload.error.code) : `http_${res.status}`,
        error: payload?.error?.message || `Mindcase API run failed (HTTP ${res.status}).`,
      };
    }

    let jobPayload = payload;
    // If still running after wait window, do up to 3 short polls
    if (jobPayload?.job_id && (jobPayload.status === 'running' || jobPayload.status === 'queued')) {
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((r) => setTimeout(r, 2000));
        const pollRes = await fetch(
          `${MINDCASE_API_BASE}/v1/jobs/${encodeURIComponent(String(jobPayload.job_id))}/results`,
          {
            headers: {
              Authorization: `Bearer ${key}`,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(8000),
          }
        );
        if (pollRes.ok) {
          jobPayload = await pollRes.json();
          if (
            ['completed', 'failed', 'cancelled', 'rejected_balance'].includes(
              String(jobPayload?.status || '')
            )
          ) {
            break;
          }
        }
      }
    }

    const status = String(jobPayload?.status || 'unknown');
    if (['failed', 'cancelled', 'rejected_balance'].includes(status)) {
      const fb = await fallbackToFlovia(`Mindcase job ${status}`);
      if (fb) return fb;
      return {
        ok: false,
        provider: 'mindcase',
        apiId: cleanId,
        jobId: jobPayload?.job_id ? String(jobPayload.job_id) : undefined,
        status,
        errorCode: jobPayload?.error_code ? String(jobPayload.error_code) : status,
        error: String(jobPayload?.error || `Mindcase job ended with status: ${status}`),
      };
    }

    const rows = Array.isArray(jobPayload?.data) ? jobPayload.data : [];
    return {
      ok: true,
      provider: 'mindcase',
      apiId: cleanId,
      jobId: jobPayload?.job_id ? String(jobPayload.job_id) : undefined,
      status,
      rowCount: typeof jobPayload?.row_count === 'number' ? jobPayload.row_count : rows.length,
      returned: typeof jobPayload?.returned === 'number' ? jobPayload.returned : rows.length,
      truncated: Boolean(jobPayload?.truncated),
      usdCharged: typeof jobPayload?.usd_charged === 'number' ? jobPayload.usd_charged : undefined,
      data: rows.slice(0, 50),
      notice: jobPayload?.notice ? String(jobPayload.notice) : undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const fb = await fallbackToFlovia(msg);
    if (fb) return fb;
    return {
      ok: false,
      provider: 'mindcase',
      apiId: cleanId,
      error: msg,
    };
  }
}
