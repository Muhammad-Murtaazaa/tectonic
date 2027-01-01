'use client';

import { createContext, useContext } from 'react';

/**
 * Opt-in preview mode (later-module design previews only).
 *
 * Default false: real screens and /dev/screens keep the renderer's normal
 * behaviour, including the modal drawer focus trap. When a Page (or a
 * standalone Block) is rendered with `preview`, the screen is sample data
 * that cannot save, so:
 * - the drawer renders open for inspection but non-modal: no auto-focus,
 *   no Tab trap, no scrim, so the preview banner and nav around it stay
 *   reachable by keyboard and pointer;
 * - action controls with no handler (head / drawer / block actions and
 *   other inert buttons or links) render disabled, or aria-disabled for
 *   links, with a preview label instead of looking functional.
 * Controls with real local behaviour (tabs, search, chips, toggles,
 * fields, cart quantities) stay usable so the sample screen can still be
 * explored; they never persist anything.
 */
export const PreviewContext = createContext(false);

export function usePreview(): boolean {
  return useContext(PreviewContext);
}

/** Accessible name for an inert action shown in a preview. */
export const previewLabel = (label: string): string =>
  `${label} (preview only, not yet functional)`;

/** Tooltip explaining why an inert action is disabled in a preview. */
export const PREVIEW_TITLE = 'Preview only: this action is not yet functional.';
