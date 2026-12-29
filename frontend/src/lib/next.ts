/**
 * Where to go after signing in. Only paths inside this app are allowed, so ?next= can't send
 * the user to another site ("//evil.com" and "/\evil.com" are both treated as other hosts).
 */
export function safeNext(raw: string | null) {
  return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\") ? raw : "/dashboard";
}
