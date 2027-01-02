/** Small client-side signals shared by the shell, the tour and pages. */
export const TOUR_EVENT = 'tectonic:tour';
export const PINS_EVENT = 'tectonic:pins-changed';
const OPEN_NEW_KEY = 'tectonic:open-new';

/** Ask the next page to open its "New" form once it has loaded. */
export function openNewOnNextPage() {
  try { sessionStorage.setItem(OPEN_NEW_KEY, String(Date.now())); } catch { /* private mode */ }
}
/** True once, within 10 seconds of openNewOnNextPage. */
export function takeOpenNew(): boolean {
  try {
    const v = Number(sessionStorage.getItem(OPEN_NEW_KEY) || 0);
    sessionStorage.removeItem(OPEN_NEW_KEY);
    return Date.now() - v < 10000;
  } catch { return false; }
}
export const startTour = () => window.dispatchEvent(new Event(TOUR_EVENT));
