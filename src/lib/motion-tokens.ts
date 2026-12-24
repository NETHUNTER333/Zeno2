// Motion tokens adapted from TUFFUI (https://tuffui.com)
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

export const spring = {
  type: 'spring',
  stiffness: 520,
  damping: 38,
  mass: 0.8,
} as const;

export const drawerSpring = {
  type: 'spring',
  stiffness: 420,
  damping: 38,
  mass: 0.9,
} as const;

export const enter = {
  duration: 0.22,
  ease: EASE_OUT,
} as const;

export const exit = {
  duration: 0.14,
  ease: EASE_OUT,
} as const;

export const instant = {
  duration: 0,
} as const;
