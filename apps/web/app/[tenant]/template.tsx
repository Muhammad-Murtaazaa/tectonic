import type { ReactNode } from 'react';

/** A template remounts on every navigation, so the page-enter motion in Shell replays. */
export default function Template({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
