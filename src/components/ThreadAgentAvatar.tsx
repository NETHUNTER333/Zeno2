import React from 'react';
import Avatar, { type AvatarShape, type AvatarVariant } from '@winkfold/avatars';

interface ThreadAgentAvatarProps {
  /** Agent display name or ID used to deterministically generate its avatar. */
  name: string;
  size?: number;
  variant?: AvatarVariant;
  shape?: AvatarShape;
  interactive?: boolean;
  animated?: boolean;
  className?: string;
}

/**
 * Deterministic SVG avatar powered by @winkfold/avatars,
 * used exclusively for agents inside the Threads workspace.
 * Defaults to static rendering (motion="off", interactive=false) for smooth 60fps mobile scrolling.
 */
export const ThreadAgentAvatar: React.FC<ThreadAgentAvatarProps> = React.memo(({
  name,
  size = 24,
  variant = 'blocks',
  shape = 'circle',
  interactive = false,
  animated = false,
  className,
}) => {
  const seed = (name || 'Agent').trim() || 'Agent';

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 overflow-hidden leading-none ${
        shape === 'circle' ? 'rounded-full' : shape === 'squircle' ? 'rounded-lg' : 'rounded-sm'
      } ${className ?? ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <Avatar
        name={seed}
        size={size}
        variant={variant}
        shape={shape}
        motion={animated ? 'auto' : 'off'}
        interactive={interactive}
      />
    </span>
  );
});

ThreadAgentAvatar.displayName = 'ThreadAgentAvatar';

export default ThreadAgentAvatar;
