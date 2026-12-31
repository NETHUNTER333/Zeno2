import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import {
  DistillThreadsStore,
  type DistillAgent,
  type EngagementStyle,
} from '../lib/distillThreadsStore';
import { ThreadAgentAvatar } from './ThreadAgentAvatar';
import { Segmented } from './ui/segmented-control';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface ChatAgentsModalProps {
  isOpen: boolean;
  editingAgent: DistillAgent | null;
  isDark: boolean;
  onClose: () => void;
  onSaved?: (agent: DistillAgent) => void;
  onDeleted?: (agentId: string) => void;
}

export const ChatAgentsModal: React.FC<ChatAgentsModalProps> = ({
  isOpen,
  editingAgent,
  isDark,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const [name, setName] = useState('');
  const [archetype, setArchetype] = useState('');
  const [persona, setPersona] = useState('');
  const [goals, setGoals] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [searchWebsites, setSearchWebsites] = useState('');
  const [autoSearch, setAutoSearch] = useState(true);
  const [style, setStyle] = useState<EngagementStyle>('relevant');
  const [keywords, setKeywords] = useState('');
  const [traits, setTraits] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (editingAgent) {
      setName(editingAgent.name);
      setArchetype(editingAgent.archetype);
      setPersona(editingAgent.persona);
      setGoals(editingAgent.goals);
      setSystemPrompt(editingAgent.systemPrompt || '');
      setSearchWebsites((editingAgent.searchWebsites || []).join(', '));
      setAutoSearch(editingAgent.autoSearch !== false);
      setStyle(editingAgent.engagementStyle);
      setKeywords((editingAgent.keywords || []).join(', '));
      setTraits((editingAgent.traits || []).join(', '));
    } else {
      setName('');
      setArchetype('');
      setPersona('');
      setGoals('');
      setSystemPrompt('');
      setSearchWebsites('');
      setAutoSearch(true);
      setStyle('relevant');
      setKeywords('');
      setTraits('');
    }
  }, [isOpen, editingAgent]);

  const handleSave = () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const saved = DistillThreadsStore.saveAgent({
      id: editingAgent?.id,
      name: cleanName,
      archetype: archetype.trim() || 'Specialist Agent',
      persona: persona.trim() || 'Direct, insightful, and grounded.',
      goals: goals.trim() || 'Provide sharp, actionable answers.',
      systemPrompt: systemPrompt.trim(),
      searchWebsites: searchWebsites
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      autoSearch,
      engagementStyle: style,
      keywords: keywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      traits: traits
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      isPrimary: editingAgent?.isPrimary,
    });
    onSaved?.(saved);
    onClose();
  };

  const surfaceBg = isDark
    ? 'bg-white/[0.04] border-white/[0.1] text-white placeholder:text-zinc-500'
    : 'bg-zinc-50 border-black/[0.1] text-zinc-950 placeholder:text-zinc-400';
  const elevatedBg = isDark
    ? 'bg-[#121216] border-white/[0.12] text-white'
    : 'bg-white border-black/[0.1] text-zinc-950';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const subtleBtn = isDark
    ? 'text-zinc-300 hover:bg-white/[0.08]'
    : 'text-zinc-600 hover:bg-black/[0.06]';
  const primaryBtn = isDark
    ? 'bg-violet-500 text-white hover:bg-violet-400'
    : 'bg-violet-600 text-white hover:bg-violet-500';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.14 } }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.2, ease: EASE_OUT } }}
            exit={{ opacity: 0, y: 12, scale: 0.97, transition: { duration: 0.14, ease: EASE_OUT } }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border p-5 space-y-4 shadow-2xl ${elevatedBg}`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ThreadAgentAvatar
                  name={name || editingAgent?.name || 'Agent'}
                  size={30}
                  shape="squircle"
                  interactive
                />
                <h2 className="text-[15.5px] font-semibold tracking-[-0.015em]">
                  {editingAgent ? `Edit ${editingAgent.name}` : 'Create agent'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className={`size-7 rounded-lg flex items-center justify-center cursor-pointer ${subtleBtn}`}
                aria-label="Close modal"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-3 text-[13px]">
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={`w-full h-9 px-3 rounded-lg border outline-none ${surfaceBg}`}
                  placeholder="e.g., Dexter, Heisenberg, MP3"
                />
              </div>
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Role</label>
                <input
                  value={archetype}
                  onChange={(e) => setArchetype(e.target.value)}
                  className={`w-full h-9 px-3 rounded-lg border outline-none ${surfaceBg}`}
                  placeholder="e.g., Forensic Investigator & Systems Analyst"
                />
              </div>
              <div>
                <label className={`block text-[11px] font-medium mb-1.5 ${muted}`}>Engagement</label>
                <Segmented<EngagementStyle>
                  label="Engagement style"
                  size="sm"
                  isDark={isDark}
                  value={style}
                  onValueChange={setStyle}
                  className="w-full"
                  itemClassName="flex-1"
                  options={[
                    { value: 'invoked', label: 'Invoked' },
                    { value: 'relevant', label: 'Relevant' },
                    { value: 'engaged', label: 'Engaged' },
                  ]}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                  Agent prompt (system instructions)
                </label>
                <textarea
                  rows={3}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border outline-none resize-none ${surfaceBg}`}
                  placeholder="Exact rules this agent must follow on every reply..."
                />
              </div>
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                  Websites to search (comma or newline separated)
                </label>
                <textarea
                  rows={2}
                  value={searchWebsites}
                  onChange={(e) => setSearchWebsites(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border outline-none resize-none ${surfaceBg}`}
                  placeholder="reuters.com, coindesk.com, bleepingcomputer.com"
                />
              </div>
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-[12.5px] font-medium">Auto-search live web on every message</span>
                <input
                  type="checkbox"
                  checked={autoSearch}
                  onChange={(e) => setAutoSearch(e.target.checked)}
                  className="size-4 accent-violet-500"
                />
              </label>
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Personality</label>
                <textarea
                  rows={2}
                  value={persona}
                  onChange={(e) => setPersona(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border outline-none resize-none ${surfaceBg}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Goals</label>
                <textarea
                  rows={2}
                  value={goals}
                  onChange={(e) => setGoals(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border outline-none resize-none ${surfaceBg}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                  Trigger keywords (comma-separated)
                </label>
                <input
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  className={`w-full h-9 px-3 rounded-lg border outline-none ${surfaceBg}`}
                  placeholder="crypto, crime, news, security"
                />
              </div>
              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Traits</label>
                <input
                  value={traits}
                  onChange={(e) => setTraits(e.target.value)}
                  className={`w-full h-9 px-3 rounded-lg border outline-none ${surfaceBg}`}
                  placeholder="Sharp, Direct, Source-first"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              {editingAgent && !editingAgent.isPrimary ? (
                <button
                  type="button"
                  onClick={() => {
                    DistillThreadsStore.deleteAgent(editingAgent.id);
                    onDeleted?.(editingAgent.id);
                    onClose();
                  }}
                  className={`text-[12.5px] hover:underline cursor-pointer ${muted}`}
                >
                  Delete agent
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={handleSave}
                disabled={!name.trim()}
                className={`h-8 px-4 rounded-lg text-[13px] font-medium cursor-pointer transition-colors disabled:opacity-40 ${primaryBtn}`}
              >
                Save
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
