let memoryToken: string | null = null;
let unauthorizedHandler: ((message: string) => void) | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setUnauthorizedHandler(handler: ((message: string) => void) | null): void {
  unauthorizedHandler = handler;
}

const AUTH_FORM_PATHS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/admin-claim',
  '/api/auth/password-reset/complete',
  '/api/auth/guest',
  '/api/auth/me',
];

export async function apiFetch<T = any>(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs, ...fetchOptions } = options;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'byb-client',
    ...(fetchOptions.headers as Record<string, string> | undefined),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  const controller = typeof timeoutMs === 'number' && timeoutMs > 0 ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...fetchOptions,
      headers,
      signal: controller ? controller.signal : fetchOptions.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      if (!res.ok) {
        throw new Error(`Request failed (${res.status})`);
      }
      return (await res.text()) as unknown as T;
    }
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error || `Request failed (${res.status})`;
      if (res.status === 401 && !AUTH_FORM_PATHS.some((p) => url.startsWith(p))) {
        memoryToken = null;
        unauthorizedHandler?.(msg);
      }
      const err = new Error(msg) as Error & {
        status?: number;
        payload?: any;
      };
      err.status = res.status;
      err.payload = data;
      throw err;
    }
    return data as T;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

// Offline study materials & draft cache (strictly non-auth, non-secret local cache)
const OFFLINE_MATERIALS_KEY = 'byb_offline_materials_v1';
const OFFLINE_DRAFTS_KEY = 'byb_offline_drafts_v1';

export interface OfflineMaterial {
  id: string;
  title: string;
  subject: string;
  content: string;
  savedAt: string;
}

export function getOfflineMaterials(): OfflineMaterial[] {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_MATERIALS_KEY) || '[]');
  } catch {
    return [];
  }
}

export function saveOfflineMaterial(item: OfflineMaterial): OfflineMaterial[] {
  const current = getOfflineMaterials().filter((m) => m.id !== item.id);
  const next = [item, ...current].slice(0, 40);
  try {
    localStorage.setItem(OFFLINE_MATERIALS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export interface OfflineDraft {
  assignmentId: string;
  contentText: string;
  worksheetAnswers: Record<string, string>;
  attachmentName?: string;
  expectedVersion?: number;
  savedAt: string;
}

export function getOfflineDraft(assignmentId: string): OfflineDraft | null {
  try {
    const all = JSON.parse(localStorage.getItem(OFFLINE_DRAFTS_KEY) || '{}') as Record<string, OfflineDraft>;
    return all[assignmentId] ?? null;
  } catch {
    return null;
  }
}

export function saveOfflineDraft(draft: OfflineDraft): void {
  try {
    const all = JSON.parse(localStorage.getItem(OFFLINE_DRAFTS_KEY) || '{}') as Record<string, OfflineDraft>;
    all[draft.assignmentId] = draft;
    localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
}

export function clearOfflineDraft(assignmentId: string): void {
  try {
    const all = JSON.parse(localStorage.getItem(OFFLINE_DRAFTS_KEY) || '{}') as Record<string, OfflineDraft>;
    delete all[assignmentId];
    localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}
