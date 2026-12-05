/** An opaque page cursor as encodeCursor writes it. */
export const CURSOR = /^[A-Za-z0-9_-]{1,300}$/;
/** An instant with an explicit offset: never a bare date. */
export const INSTANT = /(Z|[+-]\d{2}:\d{2})$/;
