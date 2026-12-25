/**
 * Reads the user ID from an access token without checking the signature. That is fine
 * here, because the browser only uses it to notice that another person signed in.
 */
export function userIdOf(accessToken: string): string | null {
  try {
    const payload = accessToken.split('.')[1] ?? '';
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    return (JSON.parse(json) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}
