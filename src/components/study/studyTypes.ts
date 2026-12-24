import type { YouTubeVideoInfo } from '../../types';
import { SUPPORTED_STUDY_LANGUAGES } from '../../lib/studyLoopStore';

export interface StudyWorkspaceProps {
  initialVideo?: YouTubeVideoInfo | null;
  initialPdf?: {
    pdfUrl?: string;
    pdfName?: string;
    extractedText?: string;
  } | null;
  onBackToChat: () => void;
  isDark?: boolean;
  onAskKinich?: (prompt: string) => void;
  onOpenPricing?: (highlightPlan?: 'spark' | 'fire', reason?: string) => void;
}

export type WorkspaceTabType =
  | 'learn'
  | 'summary'
  | 'videos'
  | 'lesson_plan'
  | 'flashcards'
  | 'quiz'
  | 'chapters'
  | 'transcripts'
  | 'notes'
  | 'chat'
  | 'map'
  | 'answer_writing'
  | 'quiz_battles'
  | 'playlist_course'
  | 'important_questions'
  | 'cheat_sheet'
  | 'mind_map'
  | 'code_extractor'
  | 'study_loop'
  | 'visualize'
  | 'diagram'
  | 'mastery_path'
  | 'deep_solve'
  | 'plotter'
  | 'sketch_tutor'
  | 'arxiv_reader'
  | 'exam_agent';

export type StudyLabMode =
  | 'sketch_tutor'
  | 'visualize'
  | 'diagram'
  | 'mastery_path'
  | 'deep_solve'
  | 'plotter';

export interface OpenWorkspaceTab {
  id: string;
  type: WorkspaceTabType;
  title: string;
  moduleIndex?: number;
}

export interface VideoChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  quotedQuestion?: string;
  includeMindMap?: boolean;
  includeFlowChart?: boolean;
}

export interface StudySpaceItem {
  id: string;
  name: string;
  createdAt: number;
  contentCount: number;
  videoId?: string;
  sourceType?: 'youtube' | 'pdf' | 'text' | 'topic';
  rawText?: string;
}

export interface MindMapNode {
  id: string;
  label: string;
  children?: MindMapNode[];
}

export interface DetailedStatementItem {
  index: number;
  heading: string;
  claim: string;
  elaboration: string;
}

export const STUDY_LANGUAGES = SUPPORTED_STUDY_LANGUAGES.map((l) => ({
  code: l.code,
  id: l.id,
  label: l.nativeLabel,
  flag: l.flag,
}));
