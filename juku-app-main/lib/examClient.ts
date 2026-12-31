import { supabase } from '@/lib/supabase';

export async function getExamAccessToken(): Promise<string> {
  const session = await supabase.auth.getSession();
  return session.data.session?.access_token || '';
}

export async function fetchExamApi<T>(path: string): Promise<T> {
  return sendExamApi<T>(path, 'GET');
}

export async function downloadExamCsv(path: string): Promise<{ blob: Blob; filename: string; rowCount: number }> {
  const token = await getExamAccessToken();
  if (!token) throw new Error('ログインし直してください。');
  const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(typeof payload?.error === 'string' ? payload.error : 'CSVを出力できませんでした。');
  }
  const disposition = response.headers.get('Content-Disposition') || '';
  const utfName = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const asciiName = disposition.match(/filename="([^"]+)"/);
  return {
    blob: await response.blob(),
    filename: utfName ? decodeURIComponent(utfName[1]) : (asciiName?.[1] || 'ylog_exam_results.csv'),
    rowCount: Number(response.headers.get('X-Exam-Csv-Rows') || '0') || 0,
  };
}

export async function mutateExamApi<T>(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
): Promise<T> {
  return sendExamApi<T>(path, method, body);
}

async function sendExamApi<T>(path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  const token = await getExamAccessToken();
  if (!token) throw new Error('ログインし直してください。');
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof payload?.error === 'string' ? payload.error : '入試データを取得できませんでした。');
  }
  return payload as T;
}

export type ExamHubTab = 'search' | 'calendar' | 'subjects';

export type ExamReturnState = {
  target: 'student' | 'staff' | 'page';
  examTab: ExamHubTab;
  examMonth: string;
};

const EXAM_RETURN_KEY = 'juku_exam_return_state';

export function examHubHref(examTab: ExamHubTab = 'search', examMonth = ''): string {
  const params = new URLSearchParams();
  params.set('tab', 'exams');
  params.set('examTab', examTab);
  if (examMonth) params.set('examMonth', examMonth);
  return `/?${params.toString()}`;
}

export function rememberExamReturn(target: 'student' | 'staff' | 'page', examTab: ExamHubTab = 'search', examMonth = '') {
  const state: ExamReturnState = { target, examTab, examMonth };
  window.sessionStorage.setItem('juku_exam_return', target);
  window.sessionStorage.setItem(EXAM_RETURN_KEY, JSON.stringify(state));
  if (target === 'student' || target === 'staff') {
    window.history.replaceState({}, '', examHubHref(examTab, examMonth));
  }
}

export function consumeExamReturn(): ExamReturnState {
  const raw = window.sessionStorage.getItem(EXAM_RETURN_KEY);
  window.sessionStorage.removeItem(EXAM_RETURN_KEY);
  window.sessionStorage.removeItem('juku_exam_return');
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<ExamReturnState>;
      const target = parsed.target === 'student' || parsed.target === 'staff' ? parsed.target : 'page';
      const examTab = parsed.examTab === 'calendar' || parsed.examTab === 'subjects' ? parsed.examTab : 'search';
      return { target, examTab, examMonth: typeof parsed.examMonth === 'string' ? parsed.examMonth : '' };
    } catch {
      return { target: 'page', examTab: 'search', examMonth: '' };
    }
  }
  return { target: 'page', examTab: 'search', examMonth: '' };
}

export function readExamHubQuery(): { tab: boolean; examTab: ExamHubTab; examMonth: string } {
  if (typeof window === 'undefined') return { tab: false, examTab: 'search', examMonth: '' };
  const params = new URLSearchParams(window.location.search);
  const examTabRaw = params.get('examTab');
  const examTab: ExamHubTab = examTabRaw === 'calendar' || examTabRaw === 'subjects' ? examTabRaw : 'search';
  return {
    tab: params.get('tab') === 'exams' || examTabRaw === 'search' || examTabRaw === 'calendar' || examTabRaw === 'subjects',
    examTab,
    examMonth: params.get('examMonth') || '',
  };
}

export function queryOpensExamHub(search = typeof window === 'undefined' ? '' : window.location.search): boolean {
  const params = new URLSearchParams(search);
  const examTab = params.get('examTab');
  return params.get('tab') === 'exams' || examTab === 'search' || examTab === 'calendar' || examTab === 'subjects';
}
