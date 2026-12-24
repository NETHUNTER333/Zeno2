import React from 'react';
import { BookOpen, Play } from 'lucide-react';
import type { WorkspaceTabType } from './studyTypes';

interface TopicVideoItem {
  videoId?: string;
  link?: string;
  title: string;
  author?: string;
  views?: string;
  length?: string;
  thumbnail?: string;
}

interface StudyToolsHubProps {
  isDark: boolean;
  textMuted: string;
  bgCard: string;
  borderSubtle: string;
  sourceType: string;
  statementCount: number;
  quizCount: number;
  flashcardsCount: number;
  lessonModulesCount: number;
  segmentsCount: number;
  topicVideos: TopicVideoItem[];
  onOpenTab: (type: WorkspaceTabType, title: string) => void;
  onOpenVideoStudio: () => void;
  onTogglePodcast: () => void;
  onOpenMapTab: () => void;
  onWatchVideo: (videoId: string) => void;
  onStudyVideo: (videoId: string, title: string, author?: string) => void;
}

export const StudyToolsHub: React.FC<StudyToolsHubProps> = ({
  isDark,
  textMuted,
  bgCard,
  borderSubtle,
  sourceType,
  statementCount,
  quizCount,
  flashcardsCount,
  lessonModulesCount,
  segmentsCount,
  topicVideos,
  onOpenTab,
  onOpenVideoStudio,
  onTogglePodcast,
  onOpenMapTab,
  onWatchVideo,
  onStudyVideo,
}) => {
  const tools = [
    {
      id: 'exam_agent',
      label: 'Exam Agent',
      sub: 'PDFs, mocks & retention',
      onClick: () => onOpenTab('exam_agent', 'Exam Agent'),
    },
    {
      id: 'summary',
      label: 'Summary',
      sub: `${statementCount} key points`,
      onClick: () => onOpenTab('summary', 'Summary'),
    },
    {
      id: 'quiz',
      label: 'Quiz',
      sub: `${quizCount} questions`,
      onClick: () => onOpenTab('quiz', 'Quiz'),
    },
    {
      id: 'flashcards',
      label: 'Flashcards',
      sub: `${flashcardsCount} cards`,
      onClick: () => onOpenTab('flashcards', 'Flashcards'),
    },
    ...(sourceType === 'topic' && topicVideos.length > 0
      ? [
          {
            id: 'videos',
            label: 'YouTube Videos',
            sub: `${topicVideos.length} videos`,
            onClick: () => onOpenTab('videos', `Videos (${topicVideos.length})`),
          },
        ]
      : []),
    {
      id: 'lesson_plan',
      label: 'Lesson Plan',
      sub: `${lessonModulesCount} lessons`,
      onClick: () => onOpenTab('lesson_plan', 'Lesson Plan'),
    },
    {
      id: 'transcripts',
      label: 'Transcript',
      sub: `${segmentsCount} paragraphs`,
      onClick: () => onOpenTab('transcripts', 'Transcript'),
    },
    {
      id: 'video_studio',
      label: 'Video Studio',
      sub: '1–10 min chaptered video',
      onClick: onOpenVideoStudio,
    },
    {
      id: 'podcast',
      label: '2-Host Podcast',
      sub: 'Alex & Maya audio',
      onClick: onTogglePodcast,
    },
    {
      id: 'notes',
      label: 'Notes',
      sub: 'Your notes',
      onClick: () => onOpenTab('notes', 'Notes'),
    },
    {
      id: 'chat',
      label: 'Tutor Chat',
      sub: 'Ask questions',
      onClick: () => onOpenTab('chat', 'Tutor'),
    },
    {
      id: 'answer_writing',
      label: 'Answer Grader',
      sub: '5m & 10m exam',
      onClick: () => onOpenTab('answer_writing', 'Answer Grader'),
    },
    {
      id: 'important_questions',
      label: 'Important Questions',
      sub: 'Top 10 exam Qs',
      onClick: () => onOpenTab('important_questions', 'Important Qs'),
    },
    {
      id: 'cheat_sheet',
      label: 'Cheat Sheet',
      sub: '1-page PDF',
      onClick: () => onOpenTab('cheat_sheet', 'Cheat Sheet'),
    },
    {
      id: 'mind_map',
      label: 'Mind Map',
      sub: 'Concept map',
      onClick: () => onOpenTab('mind_map', 'Mind Map'),
    },
    {
      id: 'quiz_battles',
      label: 'Quiz Battles',
      sub: 'Share & leaderboard',
      onClick: () => onOpenTab('quiz_battles', 'Quiz Battles'),
    },
    {
      id: 'playlist_course',
      label: 'Playlist Course',
      sub: 'Modules & final test',
      onClick: () => onOpenTab('playlist_course', 'Playlist Course'),
    },
    {
      id: 'code_extractor',
      label: 'Code Extractor',
      sub: 'Runnable code',
      onClick: () => onOpenTab('code_extractor', 'Code Extractor'),
    },
    {
      id: 'study_loop',
      label: 'Daily Recall',
      sub: 'SM-2 & exam plan',
      onClick: () => onOpenTab('study_loop', 'Daily Recall'),
    },
    {
      id: 'sketch_tutor',
      label: 'Visual Whiteboard',
      sub: 'Drawn lessons & audio',
      onClick: () => onOpenTab('sketch_tutor', 'Visual Whiteboard'),
    },
    {
      id: 'visualize',
      label: 'Physics Lab',
      sub: 'Interactive simulation',
      onClick: () => onOpenTab('visualize', 'Physics Lab'),
    },
    {
      id: 'diagram',
      label: 'Concept Diagram',
      sub: 'Flows & SVG export',
      onClick: () => onOpenTab('diagram', 'Concept Diagram'),
    },
    {
      id: 'mastery_path',
      label: 'Mastery Path',
      sub: 'Roadmap & checkpoints',
      onClick: () => onOpenTab('mastery_path', 'Mastery Path'),
    },
    {
      id: 'deep_solve',
      label: 'Deep Solve',
      sub: 'Step-by-step derivations',
      onClick: () => onOpenTab('deep_solve', 'Deep Solve'),
    },
    {
      id: 'plotter',
      label: 'Curve Plotter',
      sub: 'y(x) function graph',
      onClick: () => onOpenTab('plotter', 'Curve Plotter'),
    },
    {
      id: 'map',
      label: 'Location & Map',
      sub: 'Campus & sites',
      onClick: onOpenMapTab,
    },
  ];

  return (
    <div className="space-y-7">
      <div className="space-y-3">
        <h2 className="text-sm font-semibold">Study Tools</h2>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {tools.map((item, idx, arr) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 transition-all cursor-pointer text-left ${
                idx === arr.length - 1 && arr.length % 2 === 1 ? 'col-span-2 sm:col-span-1' : ''
              } ${
                isDark
                  ? 'bg-[#121215] border-white/[0.08] hover:border-white/[0.22]'
                  : 'bg-white border-black/[0.08] hover:border-black/[0.22]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-medium truncate">{item.label}</div>
                <div className={`text-[11px] truncate ${textMuted}`}>{item.sub}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {sourceType === 'topic' && topicVideos.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Related YouTube Videos</h2>
            <span className={`text-xs ${textMuted}`}>{topicVideos.length} videos</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {topicVideos.slice(0, 6).map((vid) => (
              <div
                key={vid.videoId || vid.link}
                className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-3 ${bgCard}`}
              >
                <div className="flex gap-3">
                  {vid.thumbnail && (
                    <div className="relative w-28 h-16 rounded-xl overflow-hidden bg-black shrink-0">
                      <img src={vid.thumbnail} alt={vid.title} className="w-full h-full object-cover" />
                      {vid.length && (
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono">
                          {vid.length}
                        </span>
                      )}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-sm font-medium line-clamp-2 leading-snug">
                      {vid.title}
                    </div>
                    <div className={`text-[11px] mt-1 truncate ${textMuted}`}>
                      {vid.author}
                      {vid.views ? ` · ${vid.views}` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (vid.videoId) onWatchVideo(vid.videoId);
                    }}
                    className={`flex-1 h-9 px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${borderSubtle} ${
                      isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-black/[0.05]'
                    }`}
                  >
                    <Play className="w-3 h-3" />
                    <span>Watch</span>
                  </button>
                  {vid.videoId && (
                    <button
                      type="button"
                      onClick={() => onStudyVideo(vid.videoId!, vid.title, vid.author)}
                      className={`flex-1 h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        isDark
                          ? 'bg-white text-black hover:bg-neutral-200'
                          : 'bg-black text-white hover:bg-neutral-800'
                      }`}
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>Study Video</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
