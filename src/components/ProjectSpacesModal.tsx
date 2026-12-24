import React, { useEffect, useRef, useState } from 'react';
import {
  addMemoryFact,
  buildMemoryPromptBlock,
  clearUserMemory,
  deleteMemoryFact,
  loadUserMemory,
  saveUserMemory,
  toggleMemoryFact,
  type UserMemoryProfile,
} from '../lib/userMemoryStore';
import {
  addSourceToProject,
  createProjectSpace,
  deleteProjectSpace,
  loadProjectSpacesState,
  removeSourceFromProject,
  setActiveProjectSpace,
  updateProjectSpace,
  type ProjectSpacesState,
} from '../lib/projectSpacesStore';

interface ProjectSpacesModalProps {
  open: boolean;
  isDark: boolean;
  initialTab?: 'spaces' | 'memory';
  onClose: () => void;
}

export const ProjectSpacesModal: React.FC<ProjectSpacesModalProps> = ({
  open,
  isDark,
  initialTab = 'spaces',
  onClose,
}) => {
  const [tab, setTab] = useState<'spaces' | 'memory'>(initialTab);
  const [spacesState, setSpacesState] = useState<ProjectSpacesState>(() => loadProjectSpacesState());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Cute rounded popups
  const [spacePopup, setSpacePopup] = useState<'none' | 'create' | 'add-source' | 'instructions'>('none');
  const [addSourceTab, setAddSourceTab] = useState<'note' | 'link' | 'file'>('note');
  const [moreOpen, setMoreOpen] = useState(false);
  const [showContextPopup, setShowContextPopup] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  const [newName, setNewName] = useState('');
  const [newSourceTitle, setNewSourceTitle] = useState('');
  const [newSourceText, setNewSourceText] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);

  const [memory, setMemory] = useState<UserMemoryProfile>(() => loadUserMemory());
  const [newFact, setNewFact] = useState('');

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    const st = loadProjectSpacesState();
    setSpacesState(st);
    setSelectedId(null);
    setSpacePopup('none');
    setMoreOpen(false);
    setShowContextPopup(false);
    setMemory(loadUserMemory());
  }, [open, initialTab]);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [moreOpen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (spacePopup !== 'none') setSpacePopup('none');
        else if (showContextPopup) setShowContextPopup(false);
        else if (moreOpen) setMoreOpen(false);
        else if (selectedId) setSelectedId(null);
        else onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, spacePopup, showContextPopup, moreOpen, selectedId, onClose]);

  if (!open) return null;

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const selectedSpace = spacesState.spaces.find((s) => s.id === selectedId) || null;

  const handleCreateSpace = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const next = createProjectSpace({ name: newName.trim(), sourceLocked: true });
    setSpacesState(next);
    setSelectedId(next.activeProjectId);
    setNewName('');
    setSpacePopup('none');
    flash('Space created');
  };

  const handlePullUrlSource = async () => {
    if (!selectedSpace || !newSourceUrl.trim()) return;
    setFetchingUrl(true);
    try {
      const res = await fetch('/api/extract-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: newSourceUrl.trim() }),
      });
      const data = await res.json();
      const text = String(data?.text || data?.content || data?.markdown || '').trim();
      if (!res.ok || !text) {
        flash(data?.error || 'Could not read that link');
        return;
      }
      const next = addSourceToProject(selectedSpace.id, {
        title: String(data?.title || newSourceUrl.trim()),
        kind: 'url',
        content: text,
        originUrl: String(data?.url || newSourceUrl.trim()),
      });
      setSpacesState(next);
      setNewSourceUrl('');
      setSpacePopup('none');
      flash('Link added');
    } catch {
      flash('Connection error');
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleUploadTextFile = async (file: File) => {
    if (!selectedSpace) return;
    try {
      const text = await file.text();
      if (!text.trim()) return;
      const next = addSourceToProject(selectedSpace.id, {
        title: file.name,
        kind: 'file',
        content: text,
      });
      setSpacesState(next);
      setSpacePopup('none');
      flash(`Added ${file.name}`);
    } catch {
      flash('Could not read file');
    }
  };

  const pageBg = isDark ? 'bg-[#09090b] text-neutral-100' : 'bg-white text-neutral-950';
  const softSurface = isDark ? 'bg-[#141417]' : 'bg-[#f4f4f5]';
  const border = isDark ? 'border-white/[0.1]' : 'border-black/[0.08]';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const popoverBg = isDark
    ? 'bg-[#16161a] border border-white/[0.12] text-neutral-100'
    : 'bg-white border border-black/[0.08] text-neutral-900';
  const primaryPill = isDark
    ? 'bg-neutral-100 text-neutral-950 hover:bg-white'
    : 'bg-neutral-950 text-white hover:bg-neutral-800';
  const pillBtn = `h-8 px-3.5 rounded-full text-[12.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
    isDark
      ? 'bg-white/[0.07] hover:bg-white/[0.12] text-neutral-200'
      : 'bg-[#f4f4f5] hover:bg-[#e4e4e7] text-neutral-800'
  }`;
  const roundedInput = `w-full h-11 px-4 rounded-2xl text-[14px] outline-none ${softSurface} ${
    isDark ? 'text-white placeholder:text-neutral-500' : 'text-neutral-950 placeholder:text-neutral-400'
  }`;
  const menuItem = `w-full h-9 px-3 rounded-xl text-left text-[13px] font-medium transition-colors cursor-pointer ${
    isDark ? 'hover:bg-white/[0.08] text-neutral-200' : 'hover:bg-neutral-100 text-neutral-800'
  }`;

  const renderedMemoryBlock = buildMemoryPromptBlock(memory);

  return (
    <div className={`fixed inset-0 z-[120] flex flex-col w-full h-[100dvh] ${pageBg}`}>
      {/* Simple rounded header */}
      <header className="shrink-0 pt-[env(safe-area-inset-top)]">
        <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              if (tab === 'spaces' && selectedSpace) setSelectedId(null);
              else onClose();
            }}
            className={pillBtn}
          >
            Back
          </button>

          {!(tab === 'spaces' && selectedSpace) ? (
            <div className={`flex items-center p-1 rounded-full ${softSurface}`}>
              {(['spaces', 'memory'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTab(t);
                    setMoreOpen(false);
                  }}
                  className={`px-4 h-7 rounded-full text-[12px] font-medium capitalize cursor-pointer transition-colors ${
                    tab === t
                      ? isDark
                        ? 'bg-neutral-100 text-neutral-950'
                        : 'bg-white text-neutral-950 shadow-sm'
                      : muted
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-[14px] font-semibold truncate">{selectedSpace.name}</span>
          )}

          <div ref={moreRef} className="relative">
            {tab === 'spaces' && !selectedSpace ? (
              <button
                type="button"
                onClick={() => setSpacePopup('create')}
                className={`h-8 px-3.5 rounded-full text-[12.5px] font-medium cursor-pointer ${primaryPill}`}
              >
                New
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                className={pillBtn}
              >
                More
              </button>
            )}

            {moreOpen && tab === 'spaces' && selectedSpace && (
              <div className={`absolute right-0 mt-2 w-48 p-2 rounded-3xl shadow-2xl z-50 flex flex-col gap-0.5 ${popoverBg}`}>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setSpacesState(
                      updateProjectSpace(selectedSpace.id, {
                        sourceLocked: !selectedSpace.sourceLocked,
                      })
                    );
                    flash(selectedSpace.sourceLocked ? 'Hybrid web enabled' : 'Source-locked');
                  }}
                  className={menuItem}
                >
                  {selectedSpace.sourceLocked ? 'Allow web too' : 'Lock to sources'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setSpacePopup('instructions');
                  }}
                  className={menuItem}
                >
                  Instructions
                </button>
                <div className={`my-1 mx-2 border-t ${border}`} />
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    const next = deleteProjectSpace(selectedSpace.id);
                    setSpacesState(next);
                    setSelectedId(null);
                    flash('Space deleted');
                  }}
                  className={menuItem}
                >
                  Delete space
                </button>
              </div>
            )}

            {moreOpen && tab === 'memory' && (
              <div className={`absolute right-0 mt-2 w-48 p-2 rounded-3xl shadow-2xl z-50 flex flex-col gap-0.5 ${popoverBg}`}>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setMemory(saveUserMemory({ ...memory, enabled: !memory.enabled }));
                    flash(memory.enabled ? 'Memory paused' : 'Memory enabled');
                  }}
                  className={menuItem}
                >
                  {memory.enabled ? 'Pause memory' : 'Enable memory'}
                </button>
                {renderedMemoryBlock && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setShowContextPopup(true);
                    }}
                    className={menuItem}
                  >
                    View context
                  </button>
                )}
                <div className={`my-1 mx-2 border-t ${border}`} />
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setMemory(clearUserMemory());
                    flash('Cleared memory');
                  }}
                  className={menuItem}
                >
                  Clear all
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 min-h-0 overflow-y-auto">
        {tab === 'spaces' ? (
          !selectedSpace ? (
            <div className="w-full max-w-xl mx-auto px-5 pt-4 pb-24 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSpacesState(setActiveProjectSpace(null));
                  flash('Using general chat');
                }}
                className={`w-full p-4 rounded-3xl text-left cursor-pointer transition-colors flex items-center justify-between gap-3 ${softSurface} hover:opacity-90`}
              >
                <div>
                  <div className="text-[14.5px] font-medium">General chat</div>
                  <div className={`text-[12.5px] mt-0.5 ${muted}`}>No source lock</div>
                </div>
                {spacesState.activeProjectId === null && (
                  <span className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${isDark ? 'bg-white/10' : 'bg-white shadow-sm'}`}>
                    Active
                  </span>
                )}
              </button>

              {spacesState.spaces.length === 0 ? (
                <div className="pt-12 text-center flex flex-col items-center gap-3">
                  <p className={`text-[14px] max-w-xs leading-relaxed ${muted}`}>
                    Group notes, links, and files into a space so chat stays grounded in your sources.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSpacePopup('create')}
                    className={`h-10 px-5 rounded-full text-[13px] font-medium cursor-pointer ${primaryPill}`}
                  >
                    Create first space
                  </button>
                </div>
              ) : (
                spacesState.spaces.map((sp) => {
                  const isActive = spacesState.activeProjectId === sp.id;
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => setSelectedId(sp.id)}
                      className={`w-full p-4 rounded-3xl text-left cursor-pointer transition-colors flex items-center justify-between gap-3 ${softSurface} hover:opacity-90`}
                    >
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-medium truncate">{sp.name}</div>
                        <div className={`text-[12.5px] mt-0.5 tabular-nums ${muted}`}>
                          {sp.sources.length} {sp.sources.length === 1 ? 'source' : 'sources'}
                        </div>
                      </div>
                      {isActive && (
                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 ${isDark ? 'bg-white/10' : 'bg-white shadow-sm'}`}>
                          Active
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <div className="w-full max-w-xl mx-auto px-5 pt-4 pb-28 flex flex-col gap-5">
              <div className="flex items-center justify-between gap-3">
                <div className={`text-[13px] tabular-nums ${muted}`}>
                  {selectedSpace.sources.length} {selectedSpace.sources.length === 1 ? 'source' : 'sources'} ·{' '}
                  {selectedSpace.sourceLocked ? 'Source-locked' : 'Hybrid web'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSpacesState(setActiveProjectSpace(selectedSpace.id));
                    flash('Active in chat');
                  }}
                  className={`h-8 px-4 rounded-full text-[12px] font-medium cursor-pointer ${
                    spacesState.activeProjectId === selectedSpace.id ? pillBtn : primaryPill
                  }`}
                >
                  {spacesState.activeProjectId === selectedSpace.id ? 'Active' : 'Use in chat'}
                </button>
              </div>

              {selectedSpace.sources.length === 0 ? (
                <div className={`p-8 rounded-3xl text-center flex flex-col items-center gap-3 ${softSurface}`}>
                  <p className={`text-[13.5px] max-w-xs leading-relaxed ${muted}`}>
                    Add notes, links, or text files to ground answers with citations.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSpacePopup('add-source')}
                    className={`h-10 px-5 rounded-full text-[13px] font-medium cursor-pointer ${primaryPill}`}
                  >
                    Add source
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {selectedSpace.sources.map((src, idx) => (
                    <div
                      key={src.id}
                      className={`p-4 rounded-3xl flex items-center justify-between gap-3 ${softSurface}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-medium truncate">
                          <span className={`font-mono text-[11px] mr-2 ${muted}`}>S{idx + 1}</span>
                          {src.title}
                        </div>
                        <div className={`text-[12px] mt-0.5 tabular-nums truncate ${muted}`}>
                          {src.wordCount.toLocaleString()} words
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSpacesState(removeSourceFromProject(selectedSpace.id, src.id))}
                        className={`h-7 px-3 rounded-full text-[11.5px] cursor-pointer ${muted} ${
                          isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'
                        }`}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        ) : (
          /* Simple cute rounded Memory view */
          <div className="w-full max-w-xl mx-auto px-5 pt-4 pb-28 flex flex-col gap-5">
            {!memory.enabled && (
              <div className={`px-4 py-2.5 rounded-2xl text-[12.5px] text-center ${softSurface} ${muted}`}>
                Memory is paused
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={memory.name}
                onChange={(e) => setMemory(saveUserMemory({ ...memory, name: e.target.value }))}
                placeholder="Your name"
                className={roundedInput}
              />
              <input
                type="text"
                value={memory.role}
                onChange={(e) => setMemory(saveUserMemory({ ...memory, role: e.target.value }))}
                placeholder="Role or field"
                className={roundedInput}
              />
              <input
                type="text"
                value={memory.goal}
                onChange={(e) => setMemory(saveUserMemory({ ...memory, goal: e.target.value }))}
                placeholder="Current goal"
                className={roundedInput}
              />
              <select
                value={memory.tone}
                onChange={(e) =>
                  setMemory(saveUserMemory({ ...memory, tone: e.target.value as UserMemoryProfile['tone'] }))
                }
                className={`${roundedInput} cursor-pointer`}
              >
                <option value="balanced">Balanced style</option>
                <option value="concise">Short &amp; direct</option>
                <option value="detailed">Detailed</option>
                <option value="friendly">Friendly</option>
                <option value="strict">Strict reviewer</option>
              </select>
            </div>

            <textarea
              value={memory.customInstructions}
              onChange={(e) =>
                setMemory(saveUserMemory({ ...memory, customInstructions: e.target.value }))
              }
              rows={3}
              placeholder="Custom instructions..."
              className={`${roundedInput} h-auto py-3.5 resize-none leading-relaxed`}
            />

            <div className="flex flex-col gap-2">
              {memory.facts.map((f) => (
                <div
                  key={f.id}
                  className={`px-4 py-3 rounded-2xl flex items-center justify-between gap-3 ${softSurface}`}
                >
                  <button
                    type="button"
                    onClick={() => setMemory(toggleMemoryFact(f.id))}
                    className={`text-left text-[13.5px] flex-1 cursor-pointer ${
                      f.enabled ? '' : 'line-through opacity-40'
                    }`}
                  >
                    {f.text}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMemory(deleteMemoryFact(f.id))}
                    className={`text-[12px] px-2 cursor-pointer ${muted}`}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Bottom rounded pill action bar */}
      <footer className="shrink-0 px-4 sm:px-6 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {toast && (
          <div className="flex justify-center mb-2">
            <span className={`px-3.5 py-1 rounded-full text-[12px] font-medium ${softSurface} ${muted}`}>
              {toast}
            </span>
          </div>
        )}

        {tab === 'spaces' && selectedSpace && selectedSpace.sources.length > 0 && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setSpacePopup('add-source')}
              className={`h-11 px-6 rounded-full text-[13.5px] font-medium shadow-sm cursor-pointer ${primaryPill}`}
            >
              Add source
            </button>
          </div>
        )}

        {tab === 'memory' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newFact.trim()) return;
              setMemory(addMemoryFact(newFact));
              setNewFact('');
              flash('Saved');
            }}
            className={`max-w-xl mx-auto h-12 pl-5 pr-1.5 rounded-full flex items-center gap-2 border ${border} ${softSurface} shadow-sm`}
          >
            <input
              type="text"
              value={newFact}
              onChange={(e) => setNewFact(e.target.value)}
              placeholder="Add something to remember..."
              className={`flex-1 min-w-0 bg-transparent text-[14px] outline-none ${
                isDark ? 'text-white placeholder:text-neutral-500' : 'text-neutral-950 placeholder:text-neutral-400'
              }`}
            />
            <button
              type="submit"
              disabled={!newFact.trim()}
              className={`h-9 px-4 rounded-full text-[12.5px] font-medium shrink-0 cursor-pointer disabled:opacity-35 ${primaryPill}`}
            >
              Save
            </button>
          </form>
        )}
      </footer>

      {/* Soft rounded popups */}
      {spacePopup === 'create' && (
        <div
          className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-4 bg-black/35 backdrop-blur-[2px]"
          onClick={() => setSpacePopup('none')}
        >
          <form
            onSubmit={handleCreateSpace}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-5 shadow-2xl flex flex-col gap-4 ${popoverBg}`}
          >
            <h2 className="text-[16px] font-semibold">New space</h2>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Name your project or class..."
              autoFocus
              className={`h-12 px-5 rounded-full text-[14px] outline-none ${softSurface}`}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSpacePopup('none')}
                className={`flex-1 h-10 rounded-full text-[13px] font-medium cursor-pointer ${softSurface}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newName.trim()}
                className={`flex-1 h-10 rounded-full text-[13px] font-medium cursor-pointer disabled:opacity-35 ${primaryPill}`}
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {spacePopup === 'add-source' && selectedSpace && (
        <div
          className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-4 bg-black/35 backdrop-blur-[2px]"
          onClick={() => setSpacePopup('none')}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl p-5 shadow-2xl flex flex-col gap-4 ${popoverBg}`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold">Add source</h2>
              <button type="button" onClick={() => setSpacePopup('none')} className={`${pillBtn} h-7 px-3 text-[12px]`}>
                Close
              </button>
            </div>

            <div className={`flex items-center p-1 rounded-full ${softSurface}`}>
              {(['note', 'link', 'file'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setAddSourceTab(t)}
                  className={`flex-1 h-7 rounded-full text-[12px] font-medium capitalize cursor-pointer transition-colors ${
                    addSourceTab === t
                      ? isDark
                        ? 'bg-neutral-100 text-neutral-950'
                        : 'bg-white text-neutral-950 shadow-sm'
                      : muted
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {addSourceTab === 'note' && (
              <div className="flex flex-col gap-2.5">
                <input
                  type="text"
                  value={newSourceTitle}
                  onChange={(e) => setNewSourceTitle(e.target.value)}
                  placeholder="Title (optional)"
                  className={roundedInput}
                />
                <textarea
                  value={newSourceText}
                  onChange={(e) => setNewSourceText(e.target.value)}
                  rows={4}
                  placeholder="Paste notes or excerpts..."
                  className={`${roundedInput} h-auto py-3 resize-none`}
                />
                <button
                  type="button"
                  disabled={!newSourceText.trim()}
                  onClick={() => {
                    const next = addSourceToProject(selectedSpace.id, {
                      title: newSourceTitle.trim() || `Note ${selectedSpace.sources.length + 1}`,
                      kind: 'paste',
                      content: newSourceText,
                    });
                    setSpacesState(next);
                    setNewSourceTitle('');
                    setNewSourceText('');
                    setSpacePopup('none');
                    flash('Note added');
                  }}
                  className={`h-10 rounded-full text-[13px] font-medium cursor-pointer disabled:opacity-35 ${primaryPill}`}
                >
                  Add note
                </button>
              </div>
            )}

            {addSourceTab === 'link' && (
              <div className="flex flex-col gap-3">
                <input
                  type="url"
                  value={newSourceUrl}
                  onChange={(e) => setNewSourceUrl(e.target.value)}
                  placeholder="Paste article or web link..."
                  className={`h-12 px-5 rounded-full text-[14px] outline-none ${softSurface}`}
                />
                <button
                  type="button"
                  disabled={fetchingUrl || !newSourceUrl.trim()}
                  onClick={handlePullUrlSource}
                  className={`h-10 rounded-full text-[13px] font-medium cursor-pointer disabled:opacity-35 ${primaryPill}`}
                >
                  {fetchingUrl ? 'Importing…' : 'Import link'}
                </button>
              </div>
            )}

            {addSourceTab === 'file' && (
              <label
                className={`h-28 rounded-3xl flex flex-col items-center justify-center gap-1 cursor-pointer ${softSurface} hover:opacity-85`}
              >
                <span className="text-[14px] font-medium">Choose a file</span>
                <span className={`text-[12px] ${muted}`}>TXT, MD, CSV, JSON</span>
                <input
                  type="file"
                  accept=".txt,.md,.csv,.json,.log,.tex"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadTextFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        </div>
      )}

      {spacePopup === 'instructions' && selectedSpace && (
        <div
          className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-4 bg-black/35 backdrop-blur-[2px]"
          onClick={() => setSpacePopup('none')}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl p-5 shadow-2xl flex flex-col gap-4 ${popoverBg}`}
          >
            <h2 className="text-[16px] font-semibold">Space instructions</h2>
            <textarea
              value={selectedSpace.instructions}
              onChange={(e) => {
                setSpacesState(updateProjectSpace(selectedSpace.id, { instructions: e.target.value }));
              }}
              rows={4}
              placeholder="How should answers use these sources?"
              className={`${roundedInput} h-auto py-3 resize-none`}
            />
            <button
              type="button"
              onClick={() => setSpacePopup('none')}
              className={`h-10 rounded-full text-[13px] font-medium cursor-pointer ${primaryPill}`}
            >
              Done
            </button>
          </div>
        </div>
      )}

      {showContextPopup && (
        <div
          className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-4 bg-black/35 backdrop-blur-[2px]"
          onClick={() => setShowContextPopup(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl p-5 shadow-2xl flex flex-col gap-4 ${popoverBg}`}
          >
            <h2 className="text-[16px] font-semibold">Sent with messages</h2>
            <pre className={`text-[12px] font-mono whitespace-pre-wrap break-words p-4 rounded-2xl max-h-64 overflow-y-auto ${softSurface}`}>
              {renderedMemoryBlock}
            </pre>
            <button
              type="button"
              onClick={() => setShowContextPopup(false)}
              className={`h-10 rounded-full text-[13px] font-medium cursor-pointer ${primaryPill}`}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
