const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

const ACCESS_TOKEN_KEY = 'sc_platform_access_token';
const REFRESH_TOKEN_KEY = 'sc_platform_refresh_token';
const USER_KEY = 'sc_platform_user';

export interface PlatformAuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  realm: 'PLATFORM' | 'SCHOOL' | 'PARENT';
  permissions: string[];
}

export interface PlatformSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  user: PlatformAuthUser;
}

export function getPlatformToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getStoredPlatformUser(): PlatformAuthUser | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PlatformAuthUser;
  } catch {
    return null;
  }
}

export function savePlatformSession(session: PlatformSession): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(ACCESS_TOKEN_KEY, session.accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, session.refreshToken);
  localStorage.setItem(USER_KEY, JSON.stringify(session.user));
}

export function clearPlatformSession(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function tryRefreshPlatformToken(): Promise<string | null> {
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
      clearPlatformSession();
      return null;
    }
    savePlatformSession(json.data as PlatformSession);
    return json.data.accessToken as string;
  } catch {
    return null;
  }
}

export async function platformApiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  let token = getPlatformToken();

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
    const refreshed = await tryRefreshPlatformToken();
    if (refreshed) {
      token = refreshed;
      res = await runFetch(token);
    }
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error?.message || `API request failed (${res.status})`);
  }
  return json.data as T;
}

export async function loginPlatformAdmin(
  email: string,
  password: string
): Promise<PlatformSession> {
  const session = await platformApiRequest<PlatformSession>(
    '/api/v1/auth/platform/login',
    {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }
  );
  savePlatformSession(session);
  return session;
}

export async function loginSchoolPortalFromUnified(params: {
  schoolCode?: string;
  schoolId?: string;
  email: string;
  password: string;
}): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/v1/auth/school/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success || !json?.data?.accessToken) {
    throw new Error(json?.error?.message || `School sign-in failed (${res.status})`);
  }

  const session = json.data as {
    accessToken: string;
    refreshToken: string;
    user: Record<string, unknown>;
  };

  if (typeof window !== 'undefined') {
    localStorage.setItem('accessToken', session.accessToken);
    localStorage.setItem('sc_school_refresh_token', session.refreshToken);
    localStorage.setItem('sc_school_user', JSON.stringify(session.user));
  }
}

export async function logoutPlatformAdmin(): Promise<void> {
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
    // Best-effort server revocation
  } finally {
    clearPlatformSession();
  }
}

export interface RawPlatformSchool {
  id: string;
  code: string;
  name: string;
  province?: string;
  district?: string;
  address?: string;
  contactEmail: string;
  contactPhone: string;
  principalName?: string;
  totalStudents?: number;
  totalTeachers?: number;
  totalClassrooms?: number;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function mapApiSchoolStatus(status?: string): 'Active' | 'Pending' | 'Suspended' {
  if (status === 'PENDING_PROVISION' || status === 'Pending') return 'Pending';
  if (status === 'SUSPENDED' || status === 'ARCHIVED' || status === 'Suspended') return 'Suspended';
  return 'Active';
}

export function mapRawSchoolToUi(raw: RawPlatformSchool) {
  return {
    id: raw.id,
    code: raw.code,
    name: raw.name,
    type: 'Public',
    category: 'Registered School',
    province: raw.province || 'Western',
    district: raw.district || 'Colombo',
    zone: raw.district || 'Central Zone',
    division: raw.district || 'Central',
    address: raw.address || '',
    principalName: raw.principalName || 'Assigned Principal',
    contactEmail: raw.contactEmail,
    contactPhone: raw.contactPhone,
    totalStudents: raw.totalStudents ?? 0,
    totalTeachers: raw.totalTeachers ?? 0,
    totalClassrooms: raw.totalClassrooms ?? 0,
    status: mapApiSchoolStatus(raw.status),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

