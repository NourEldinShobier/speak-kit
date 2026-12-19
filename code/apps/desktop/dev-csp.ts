import type { Plugin } from "vite-plus";

/**
 * The pages' Content-Security-Policy allows scripts from the page's own origin only. The dev server adds one inline script
 * (React Fast Refresh) to every page, so `pnpm dev` pages allow inline scripts. Built pages keep the strict policy.
 */
export const allowInlineScripts = (html: string): string => html.replace(/(<meta\s[^>]*Content-Security-Policy[^>]*?script-src\s)/i, "$1'unsafe-inline' ");

export const devCsp = (): Plugin => ({
  name: "speakkit-dev-csp",
  apply: "serve",
  transformIndexHtml: { order: "pre", handler: allowInlineScripts },
});
