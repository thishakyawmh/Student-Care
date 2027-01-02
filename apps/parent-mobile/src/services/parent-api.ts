import { Platform } from 'react-native';
import type {
  ChildSubjectMark,
  LinkedChild,
  ParentNotice,
  TermResult,
} from '../types/parent-types';

declare const process: { env?: Record<string, string | undefined> } | undefined;

const DEFAULT_API_BASE =
  Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';

const API_BASE_URL =
  (typeof process !== 'undefined' ? process?.env?.EXPO_PUBLIC_API_URL : undefined) ||
  DEFAULT_API_BASE;

export interface ParentAuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  realm: string;
}

export interface ParentSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  user: ParentAuthUser;
}

let activeSession: ParentSession | null = null;

export function getParentSession(): ParentSession | null {
  return activeSession;
}

export function isParentLiveSession(): boolean {
  return Boolean(activeSession?.accessToken);
}

export function clearParentSession(): void {
  activeSession = null;
}

async function tryRefreshParentToken(): Promise<string | null> {
  if (!activeSession?.refreshToken) return null;
  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: activeSession.refreshToken }),
    });
    const json = await res.json();
    if (!res.ok || !json?.success || !json?.data?.accessToken) {
      activeSession = null;
      return null;
    }
    activeSession = json.data as ParentSession;
    return activeSession.accessToken;
  } catch {
    return null;
  }
}

export async function parentApiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  let token = activeSession?.accessToken ?? null;

  const runFetch = (bearer: string | null) =>
    fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(options.headers ?? {}),
      },
    });

  let res = await runFetch(token);
  if (res.status === 401 && token) {
    const refreshed = await tryRefreshParentToken();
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

export async function loginParentAccount(
  email: string,
  password: string
): Promise<ParentSession> {
  const session = await parentApiRequest<ParentSession>('/api/v1/auth/parent/login', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
  });
  activeSession = session;
  return session;
}

export async function registerParentAccount(params: {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber?: string;
  password: string;
}): Promise<
  ParentSession & {
    requiresEmailVerification?: boolean;
    devVerificationCode?: string;
  }
> {
  return parentApiRequest<
    ParentSession & {
      requiresEmailVerification?: boolean;
      devVerificationCode?: string;
    }
  >('/api/v1/auth/parent/register', {
    method: 'POST',
    body: JSON.stringify({
      firstName: params.firstName.trim(),
      lastName: params.lastName.trim(),
      fullName: `${params.firstName.trim()} ${params.lastName.trim()}`.trim(),
      email: params.email.trim(),
      phoneNumber: params.phoneNumber?.trim() || undefined,
      password: params.password,
    }),
  });
}

export async function verifyParentEmailCode(
  email: string,
  code: string
): Promise<{ verified: boolean; email: string }> {
  return parentApiRequest<{ verified: boolean; email: string }>(
    '/api/v1/auth/parent/verify-email',
    {
      method: 'POST',
      body: JSON.stringify({ email: email.trim(), code: code.trim() }),
    }
  );
}

export async function resendParentVerificationCode(
  email: string
): Promise<{ sent: boolean; devVerificationCode?: string }> {
  return parentApiRequest<{ sent: boolean; devVerificationCode?: string }>(
    '/api/v1/auth/parent/resend-code',
    {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    }
  );
}

export async function requestParentPasswordReset(
  email: string
): Promise<{ sent: boolean; devResetCode?: string }> {
  return parentApiRequest<{ sent: boolean; devResetCode?: string }>(
    '/api/v1/auth/parent/forgot-password',
    {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    }
  );
}

export async function confirmParentPasswordReset(params: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{ reset: boolean }> {
  return parentApiRequest<{ reset: boolean }>('/api/v1/auth/parent/reset-password', {
    method: 'POST',
    body: JSON.stringify({
      email: params.email.trim(),
      code: params.code.trim(),
      newPassword: params.newPassword,
    }),
  });
}

export async function logoutParentAccount(): Promise<void> {
  const refreshToken = activeSession?.refreshToken;
  try {
    if (refreshToken) {
      await fetch(`${API_BASE_URL}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    }
  } catch {
    // Best-effort cleanup
  } finally {
    clearParentSession();
  }
}

interface ApiChildEntry {
  schoolId: string;
  schoolName: string;
  student: {
    id: string;
    admissionNo: string;
    name: string;
    section?: string | null;
    gradeName?: string | null;
  };
}

export async function fetchLinkedChildren(): Promise<LinkedChild[]> {
  const res = await parentApiRequest<{ children: ApiChildEntry[] }>(
    '/api/v1/parent/children'
  );
  return (res.children ?? []).map((item) => ({
    id: item.student.id,
    schoolId: item.schoolId,
    name: item.student.name,
    admissionNo: item.student.admissionNo,
    schoolName: item.schoolName,
    grade: item.student.gradeName || 'Grade',
    section: item.student.section || item.student.gradeName || 'Class',
    teacherName: 'Class Teacher',
    attendanceRate: 95.0,
    todayStatus: 'PRESENT',
    todayTime: 'Gate Verified',
    termAverage: 85.0,
    classRank: '-',
    marks: [],
    terms: [],
  }));
}

export async function linkChildViaApi(input: {
  schoolId: string;
  admissionNo: string;
  guardianNic: string;
}) {
  return parentApiRequest<{ schoolId: string; studentId: string }>('/api/v1/parent/link-child', {
    method: 'POST',
    body: JSON.stringify({
      schoolId: input.schoolId.trim().toLowerCase(),
      admissionNo: input.admissionNo.trim().toUpperCase(),
      guardianNic: input.guardianNic.trim(),
    }),
  });
}

export interface ApiCalendarResponse {
  summary: {
    totalDays: number;
    presentDays: number;
    absentDays: number;
    lateDays: number;
  };
  days: Array<{
    attendanceDate: string;
    status: string;
    firstInAt: string | null;
  }>;
}

export async function fetchChildMonthlyCalendar(
  studentId: string,
  schoolId: string,
  month: string
): Promise<ApiCalendarResponse> {
  return parentApiRequest<ApiCalendarResponse>(
    `/api/v1/parent/children/${encodeURIComponent(studentId)}/attendance/calendar?schoolId=${encodeURIComponent(schoolId)}&month=${encodeURIComponent(month)}`
  );
}

interface ApiResultsResponse {
  terms: Array<{
    term: string;
    results: Array<{
      subject: string;
      marks: number;
      gradeLetter: string | null;
    }>;
  }>;
}

export async function fetchChildResults(
  studentId: string,
  schoolId: string
): Promise<TermResult[]> {
  const res = await parentApiRequest<ApiResultsResponse>(
    `/api/v1/parent/children/${encodeURIComponent(studentId)}/results?schoolId=${encodeURIComponent(schoolId)}`
  );
  return (res.terms ?? []).map((t, idx) => {
    const marks: ChildSubjectMark[] = t.results.map((r) => ({
      subject: r.subject,
      marks: r.marks,
      grade: ((r.gradeLetter as ChildSubjectMark['grade']) || 'A'),
    }));
    const avg =
      marks.length > 0
        ? Math.round((marks.reduce((acc, m) => acc + m.marks, 0) / marks.length) * 10) / 10
        : 0;
    return {
      id: `api-term-${idx}`,
      label: t.term.toUpperCase(),
      year: new Date().getFullYear(),
      termNumber: idx + 1,
      average: avg,
      classRank: '-',
      marks,
    };
  });
}

interface ApiNoticesResponse {
  notices: Array<{
    id: string;
    title: string;
    body: string;
    priority: string;
    publishedAt: string | null;
    createdAt: string;
  }>;
}

export async function fetchChildNotices(
  studentId: string,
  schoolId: string,
  schoolName: string
): Promise<ParentNotice[]> {
  const res = await parentApiRequest<ApiNoticesResponse>(
    `/api/v1/parent/children/${encodeURIComponent(studentId)}/notices?schoolId=${encodeURIComponent(schoolId)}`
  );
  return (res.notices ?? []).map((n) => ({
    id: n.id,
    title: n.title,
    content: n.body,
    schoolName,
    priority: n.priority === 'URGENT' ? 'URGENT' : 'NORMAL',
    date: new Date(n.publishedAt || n.createdAt).toLocaleDateString('en-GB'),
    isRead: false,
  }));
}

