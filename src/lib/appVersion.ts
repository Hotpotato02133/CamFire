/**
 * Build label baked in at build time. CI sets VITE_APP_VERSION (e.g. "0.1.12 · b4fa4e8")
 * so you can confirm on the phone exactly which commit an installed APK was built from.
 */
export const APP_VERSION: string = (import.meta.env.VITE_APP_VERSION as string | undefined) || 'dev';
