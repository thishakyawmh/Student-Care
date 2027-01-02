const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

const ACCESS_TOKEN_KEY = 'accessToken';
const REFRESH_TOKEN_KEY = 'sc_school_refresh_token';
const USER_KEY = 'sc_school_user';

export interface SchoolAuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  realm: 'SCHOOL' | 'PLATFORM' | 'PARENT';
  schoolId?: string;
  schoolCode?: string;
  schoolName?: string;
  permissions: string[];
}

export interface SchoolSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  user: SchoolAuthUser;
}

export function getSchoolToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getStoredSchoolUser(): SchoolAuthUser | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SchoolAuthUser;
  } catch {
    return null;
  }
}

export function saveSchoolSession(session: SchoolSession): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(ACCESS_TOKEN_KEY, session.accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, session.refreshToken);
  localStorage.setItem(USER_KEY, JSON.stringify(session.user));
}

export function clearSchoolSession(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function tryRefreshSchoolToken(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
  if (!refreshToken) return null;

  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    const json = await res.json();
    if (!res.ok || !json?.success || !json?.data?.accessToken) {
      clearSchoolSession();
      return null;
    }
    saveSchoolSession(json.data as SchoolSession);
    return json.data.accessToken as string;
  } catch {
    return null;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  let token = getSchoolToken();

  const runFetch = async (bearer: string | null) =>
    fetch(`${API_BASE_URL}${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(options.headers ?? {}),
      },
    });

  let res = await runFetch(token);
  if (res.status === 401 && token) {
    const refreshed = await tryRefreshSchoolToken();
    if (refreshed) {
      token = refreshed;
      res = await runFetch(token);
    }
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error?.message || `Request failed (${res.status})`);
  }
  return json.data as T;
}

export async function loginSchoolStaff(params: {
  schoolCode?: string;
  schoolId?: string;
  email: string;
  password: string;
}): Promise<SchoolSession> {
  const session = await apiRequest<SchoolSession>('/api/v1/auth/school/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  saveSchoolSession(session);
  return session;
}

export async function logoutSchoolStaff(): Promise<void> {
  const refreshToken =
    typeof window !== 'undefined'
      ? localStorage.getItem(REFRESH_TOKEN_KEY)
      : null;

  try {
    if (refreshToken) {
      await fetch(`${API_BASE_URL}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    }
  } catch {
    // Best-effort revocation
  } finally {
    clearSchoolSession();
  }
}
