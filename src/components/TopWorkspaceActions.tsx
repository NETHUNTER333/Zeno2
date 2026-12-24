import React from 'react';

interface WorkspaceActionButtonProps {
  isDark: boolean;
  onClick: () => void;
}

export const StudySpaceButton: React.FC<WorkspaceActionButtonProps> = ({
  isDark,
  onClick,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`pointer-events-auto h-8 px-3.5 rounded-full border inline-flex items-center gap-1.5 text-[12px] font-medium tracking-[-0.01em] transition-colors cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.97] ${
        isDark
          ? 'bg-[#09090b] hover:bg-white/[0.07] border-white/[0.12] text-neutral-200'
          : 'bg-white hover:bg-black/[0.04] border-black/[0.1] text-neutral-900'
      }`}
      title="Open Study Space"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="w-3.5 h-3.5 shrink-0 opacity-75"
        aria-hidden="true"
      >
        <path d="M12 6.5C10.2 5 7.4 4.5 4.2 5.2a1.2 1.2 0 0 0-1 1.18v10.6a1.1 1.1 0 0 0 1.32 1.08c2.9-.56 5.45-.1 7.48 1.44 2.03-1.54 4.58-2 7.48-1.44a1.1 1.1 0 0 0 1.32-1.08V6.38a1.2 1.2 0 0 0-1-1.18C16.6 4.5 13.8 5 12 6.5Z" />
        <path d="M12 6.5V19.5" />
      </svg>
      <span>Study</span>
    </button>
  );
};

export const NewChatButton: React.FC<WorkspaceActionButtonProps> = ({
  isDark,
  onClick,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`pointer-events-auto size-8 p-2 rounded-full border inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 active:scale-[0.97] ${
        isDark
          ? 'bg-[#09090b] hover:bg-white/[0.07] border-white/[0.12] text-neutral-200'
          : 'bg-white hover:bg-black/[0.04] border-black/[0.1] text-neutral-900'
      }`}
      title="New chat"
      aria-label="New chat"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="w-3.5 h-3.5 opacity-80"
        aria-hidden="true"
      >
        <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
        <path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z" />
      </svg>
    </button>
  );
};
