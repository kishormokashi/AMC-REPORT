/** Makes text safe to put inside an HTML email. */
export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Says what to fix when Gmail itself refuses the login. */
export const mailError = (error: unknown, fallback: string): string =>
  (error as { code?: string } | null)?.code === "EAUTH"
    ? "Gmail refused the login. Check GMAIL_USER and GMAIL_APP_PASSWORD in the server settings."
    : fallback;
