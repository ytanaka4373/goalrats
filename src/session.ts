const key = 'goalrats.previewSession';
let token: string | undefined;

try { token = localStorage.getItem(key) ?? undefined; } catch { /* Storage may be unavailable in embeds. */ }

export function setSessionToken(value?: string) {
  token = value;
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch { /* The current page can still use the token. */ }
}

export function sessionHeaders() {
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}
