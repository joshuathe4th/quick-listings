// The public copy is served from the live/ folder of the same site, so both share
// one browser origin. Separate storage names keep their data apart on one device.
export const LIVE = location.pathname.includes('/live/');
export const DB_NAME = LIVE ? 'quick-listings-live' : 'quick-listings';
export const storageKey = (name) => (LIVE ? 'live.' : '') + name;
