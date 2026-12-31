import { supabase } from '@/lib/supabase';

export async function getExamAccessToken(): Promise<string> {
  const session = await supabase.auth.getSession();
  return session.data.session?.access_token || '';
}

export async function fetchExamApi<T>(path: string): Promise<T> {
  const token = await getExamAccessToken();
  if (!token) throw new Error('ログインし直してください。');
  const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof payload?.error === 'string' ? payload.error : '入試データを取得できませんでした。');
  }
  return payload as T;
}

export function rememberExamReturn(target: 'student' | 'staff' | 'page') {
  window.sessionStorage.setItem('juku_exam_return', target);
}

export function consumeExamReturn(): 'student' | 'staff' | 'page' {
  const value = window.sessionStorage.getItem('juku_exam_return');
  window.sessionStorage.removeItem('juku_exam_return');
  if (value === 'student' || value === 'staff') return value;
  return 'page';
}
