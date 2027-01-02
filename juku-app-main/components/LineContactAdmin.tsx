'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import ContactAvatar from '@/components/ContactAvatar';
import LineArchiveTab from '@/components/LineArchiveTab';
import LineBroadcastTab from '@/components/LineBroadcastTab';
import LineMergeBroadcastTab from '@/components/LineMergeBroadcastTab';
import LineTalkText from '@/components/LineTalkText';
import { LINE_GRADE_FILTERS, LINE_STATUS_VALUES, type LineKindValue } from '@/lib/lineContactMeta';
import { supabase } from '@/lib/supabase';

type LinkedStudent = {
  student_id: string;
  name: string;
  grade: string;
  branch_id: string;
  relation_type: 'student' | 'guardian';
};

type LineContact = {
  id: string;
  display_name: string;
  picture_url: string;
  admin_label: string;
  contact_type: 'external' | 'linked';
  kind: LineKindValue;
  kind_label: string;
  is_blocked: boolean;
  last_message_at: string;
  unread_count: number;
  branch_hint: string;
  status: string;
  students: LinkedStudent[];
  isLocked: boolean;
  lockedUntil: string;
  failCount: number;
};

type TimelineItem = {
  id: string;
  kind: 'chat' | 'broadcast';
  direction: 'inbound' | 'outbound' | 'broadcast';
  body: string;
  title: string;
  created_at: string;
};

type StaffTab = 'list' | 'chat' | 'broadcast' | 'merge' | 'archive';

const TABS: Array<{ id: StaffTab; label: string }> = [
  { id: 'list', label: '友だちリスト' },
  { id: 'chat', label: '1:1チャット' },
  { id: 'broadcast', label: '一斉配信' },
  { id: 'merge', label: 'CSV差し込み配信' },
];

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function contactTitle(contact: LineContact): string {
  return contact.students[0]?.name || contact.display_name || '名称未設定';
}

function relationLabel(contact: LineContact): string {
  return contact.kind_label || (contact.kind === 'guardian' ? '保護者' : contact.kind === 'student' ? '生徒' : 'その他');
}

function tabClass(id: StaffTab, active: boolean): string {
  if (id === 'list') {
    return active
      ? 'rounded-2xl bg-blue-600 px-4 py-2 text-xs font-black text-white'
      : 'rounded-2xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-black text-blue-700';
  }
  if (id === 'chat') {
    return active
      ? 'rounded-2xl bg-emerald-600 px-4 py-2 text-xs font-black text-white'
      : 'rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-black text-emerald-700';
  }
  if (id === 'broadcast') {
    return active
      ? 'rounded-2xl bg-amber-500 px-4 py-2 text-xs font-black text-white'
      : 'rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-black text-amber-700';
  }
  if (id === 'merge') {
    return active
      ? 'rounded-2xl bg-violet-600 px-4 py-2 text-xs font-black text-white'
      : 'rounded-2xl border border-violet-200 bg-violet-50 px-4 py-2 text-xs font-black text-violet-700';
  }
  return active
    ? 'rounded-2xl bg-indigo-600 px-4 py-2 text-xs font-black text-white'
    : 'rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-black text-indigo-700';
}

function formatTime(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

async function staffFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token || '';
  if (!token) throw new Error('ログインし直してください。');
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init?.body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { ...init, headers: { ...headers, ...(init?.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'LINE連絡を取得できませんでした。');
  return payload as T;
}

export default function LineContactAdmin({
  onOpenInterview,
}: {
  onOpenInterview?: () => void;
}) {
  const [tab, setTab] = useState<StaffTab>('list');

  useEffect(() => {
    const lineTab = new URLSearchParams(window.location.search).get('lineTab');
    if (lineTab === 'chat' || lineTab === 'broadcast' || lineTab === 'merge' || lineTab === 'list' || lineTab === 'archive') setTab(lineTab);
  }, []);

  const changeTab = (next: StaffTab) => {
    setTab(next);
    const params = new URLSearchParams(window.location.search);
    params.set('tab', 'line_contacts');
    params.set('lineTab', next);
    window.history.replaceState({}, '', `/?${params.toString()}`);
    void loadContacts();
    if (next === 'chat' && selectedId) void loadTimeline(selectedId, false);
  };
  const [contacts, setContacts] = useState<LineContact[]>([]);
  const [role, setRole] = useState('');
  const [viewerCampus, setViewerCampus] = useState('');
  const [campuses, setCampuses] = useState<string[]>([]);
  const [lineReady, setLineReady] = useState(true);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');
  const [keyword, setKeyword] = useState('');
  const [kind, setKind] = useState<'all' | LineKindValue>('all');
  const [statusFilter, setStatusFilter] = useState('');
  const [campus, setCampus] = useState('ALL');
  const [grade, setGrade] = useState('');
  const [includeBlocked, setIncludeBlocked] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<LineContact | null>(null);
  const [editHint, setEditHint] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [linkStudentId, setLinkStudentId] = useState('');
  const [linkRelation, setLinkRelation] = useState<'student' | 'guardian'>('student');
  const [manualLinkOpen, setManualLinkOpen] = useState(false);
  const [deleting, setDeleting] = useState<LineContact | null>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<(typeof LINE_STATUS_VALUES)[number]>('塾生');
  const draftRef = useRef<HTMLTextAreaElement | null>(null);

  const selected = contacts.find((contact) => contact.id === selectedId) || null;

  const loadContacts = useCallback(async () => {
    const params = new URLSearchParams();
    if (kind !== 'all') params.set('kind', kind);
    if (statusFilter) params.set('status', statusFilter);
    if (campus && campus !== 'ALL') params.set('campus', campus);
    if (grade) params.set('grade', grade);
    if (includeBlocked) params.set('includeBlocked', '1');
    if (unreadOnly) params.set('unread', '1');
    if (keyword) params.set('q', keyword);
    try {
      const payload = await staffFetch<{
        contacts: LineContact[];
        role: string;
        viewer_campus: string;
        campuses: string[];
        line_ready: boolean;
      }>(`/api/line/contacts?${params.toString()}`);
      const nextContacts = Array.isArray(payload.contacts) ? payload.contacts : [];
      setContacts(nextContacts);
      setCheckedIds((current) => current.filter((id) => nextContacts.some((contact) => contact.id === id)));
      const nextRole = text(payload.role);
      setRole(nextRole);
      if (nextRole !== 'admin') {
        setTab((current) => (current === 'archive' ? 'list' : current));
      }
      setViewerCampus(text(payload.viewer_campus));
      setCampuses(Array.isArray(payload.campuses) ? payload.campuses : []);
      setLineReady(payload.line_ready !== false);
      setBanner(payload.line_ready === false ? 'LINEの送信設定が未完了です。一覧の閲覧はできますが、送信はできません。' : '');
      setError('');
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : 'LINE連絡を取得できませんでした。';
      setContacts([]);
      setBanner(message);
      setError(message);
    }
  }, [campus, grade, includeBlocked, keyword, kind, statusFilter, unreadOnly]);

  const loadTimeline = useCallback(async (contactId: string, markRead: boolean) => {
    if (!contactId) {
      setTimeline([]);
      return;
    }
    try {
      const payload = await staffFetch<{ items: TimelineItem[]; contact: LineContact }>(
        `/api/line/contacts/${encodeURIComponent(contactId)}/messages${markRead ? '?markRead=1' : ''}`,
      );
      setTimeline(Array.isArray(payload.items) ? payload.items : []);
      if (payload.contact) {
        setContacts((current) => current.map((item) => (item.id === payload.contact.id ? { ...item, ...payload.contact } : item)));
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'メッセージを取得できませんでした。');
    }
  }, []);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  useEffect(() => {
    if (tab !== 'chat' || !selectedId) return;
    void loadTimeline(selectedId, true);
  }, [tab, selectedId, loadTimeline]);

  useEffect(() => {
    if (tab !== 'chat') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void loadContacts();
      if (selectedId) void loadTimeline(selectedId, false);
    }, 25000);
    return () => window.clearInterval(timer);
  }, [tab, selectedId, loadContacts, loadTimeline]);

  const openChat = (contact: LineContact) => {
    setSelectedId(contact.id);
    setTab('chat');
  };

  const openEditor = (contact: LineContact) => {
    setEditing(contact);
    setEditHint(contact.branch_hint);
    setEditStatus(contact.status);
    setLinkStudentId('');
    setLinkRelation('student');
    setManualLinkOpen(false);
  };

  const saveEditor = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await staffFetch(`/api/line/contacts/${encodeURIComponent(editing.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: editStatus,
          ...(editing.students.length === 0 ? { branch_hint: editHint } : {}),
        }),
      });
      setEditing(null);
      await loadContacts();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const addLink = async () => {
    if (!editing || !linkStudentId) return;
    setBusy(true);
    try {
      await staffFetch(`/api/line/contacts/${encodeURIComponent(editing.id)}/links`, {
        method: 'POST',
        body: JSON.stringify({ studentId: linkStudentId, relationType: linkRelation }),
      });
      setLinkStudentId('');
      await loadContacts();
      const refreshed = await staffFetch<{ contacts: LineContact[] }>('/api/line/contacts');
      const next = (refreshed.contacts || []).find((item) => item.id === editing.id) || null;
      setEditing(next);
    } catch (linkError) {
      setError(linkError instanceof Error ? linkError.message : '紐付けできませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const removeLink = async (studentId: string) => {
    if (!editing) return;
    setBusy(true);
    try {
      await staffFetch(`/api/line/contacts/${encodeURIComponent(editing.id)}/links/${encodeURIComponent(studentId)}`, {
        method: 'DELETE',
      });
      await loadContacts();
      const refreshed = await staffFetch<{ contacts: LineContact[] }>('/api/line/contacts');
      setEditing((refreshed.contacts || []).find((item) => item.id === editing.id) || null);
    } catch (unlinkError) {
      setError(unlinkError instanceof Error ? unlinkError.message : '解除できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const deleteTargetLabel = (contact: LineContact) => {
    if (contact.display_name) return contact.display_name;
    if (contact.students[0]?.name) return contact.students[0].name;
    return relationLabel(contact);
  };

  const deleteContact = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await staffFetch(`/api/line/contacts/${encodeURIComponent(deleting.id)}`, { method: 'DELETE' });
      const deletedId = deleting.id;
      setDeleting(null);
      setEditing(null);
      if (selectedId === deletedId) {
        setSelectedId('');
        setTimeline([]);
        setDraft('');
      }
      await loadContacts();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'LINE登録を削除できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const unlockContact = async (contact: LineContact) => {
    setBusy(true);
    try {
      await staffFetch(`/api/line/contacts/${encodeURIComponent(contact.id)}/unlock`, { method: 'POST' });
      await loadContacts();
    } catch (unlockError) {
      setError(unlockError instanceof Error ? unlockError.message : 'ロックを解除できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const sendMessage = async () => {
    if (!selected || !draft.trim()) return;
    setBusy(true);
    try {
      await staffFetch(`/api/line/contacts/${encodeURIComponent(selected.id)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ text: draft }),
      });
      setDraft('');
      if (draftRef.current) {
        draftRef.current.style.height = 'auto';
      }
      await loadTimeline(selected.id, false);
      await loadContacts();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : '送信できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const applyBulkStatus = async () => {
    if (checkedIds.length === 0) return;
    setBusy(true);
    try {
      await staffFetch('/api/line/contacts/status', {
        method: 'POST',
        body: JSON.stringify({ ids: checkedIds, status: bulkStatus }),
      });
      setCheckedIds([]);
      await loadContacts();
    } catch (bulkError) {
      setError(bulkError instanceof Error ? bulkError.message : 'ステータスを変更できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const resizeDraft = (element: HTMLTextAreaElement) => {
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`;
  };

  const exportCsv = async () => {
    const params = new URLSearchParams();
    params.set('format', 'csv');
    if (kind !== 'all') params.set('kind', kind);
    if (statusFilter) params.set('status', statusFilter);
    if (campus && campus !== 'ALL') params.set('campus', campus);
    if (grade) params.set('grade', grade);
    if (includeBlocked) params.set('includeBlocked', '1');
    if (unreadOnly) params.set('unread', '1');
    if (keyword) params.set('q', keyword);
    const session = await supabase.auth.getSession();
    const token = session.data.session?.access_token || '';
    const response = await fetch(`/api/line/contacts?${params.toString()}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      setError(typeof payload.error === 'string' ? payload.error : 'CSVを出力できませんでした。');
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ylog_line_contacts.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[...TABS, ...(role === 'admin' ? [{ id: 'archive' as const, label: '保管・整理' }] : [])].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => changeTab(item.id)}
            className={tabClass(item.id, tab === item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {banner && <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800">{banner}</p>}
      {error && error !== banner && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}

      {tab === 'broadcast' && (
        <LineBroadcastTab role={role} viewerCampus={viewerCampus} />
      )}

      {tab === 'merge' && (
        <LineMergeBroadcastTab role={role} viewerCampus={viewerCampus} />
      )}

      {tab === 'archive' && role === 'admin' && (
        <LineArchiveTab />
      )}

      {tab === 'list' && (
        <div className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="表示名・生徒氏名/ID"
              className="min-w-[220px] flex-1 rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold"
            />
            <select value={kind} onChange={(event) => setKind(event.target.value as 'all' | LineKindValue)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
              <option value="all">区分すべて</option>
              <option value="student">生徒</option>
              <option value="guardian">保護者</option>
              <option value="other">その他</option>
            </select>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
              <option value="">ステータスすべて</option>
              {LINE_STATUS_VALUES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            {role === 'admin' ? (
              <select value={campus} onChange={(event) => setCampus(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
                <option value="ALL">全校舎</option>
                {campuses.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            ) : (
              <span className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600">{viewerCampus || '自校舎'}</span>
            )}
            <select value={grade} onChange={(event) => setGrade(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
              <option value="">全学年</option>
              {LINE_GRADE_FILTERS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <label className="flex items-center gap-1 text-xs font-bold text-slate-600">
              <input type="checkbox" checked={includeBlocked} onChange={(event) => setIncludeBlocked(event.target.checked)} />
              ブロック表示
            </label>
            <label className="flex items-center gap-1 text-xs font-bold text-slate-600">
              <input type="checkbox" checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} />
              未読のみ
            </label>
            <button type="button" onClick={() => { void exportCsv(); }} className="rounded-2xl bg-emerald-600 px-3 py-2 text-xs font-black text-white">CSV出力</button>
          </div>

          {checkedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-blue-200 bg-blue-50 p-3">
              <p className="text-xs font-black text-blue-800">{checkedIds.length}人を選択中</p>
              <select value={bulkStatus} onChange={(event) => setBulkStatus(event.target.value as (typeof LINE_STATUS_VALUES)[number])} className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold">
                {LINE_STATUS_VALUES.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              <button type="button" disabled={busy} onClick={() => { void applyBulkStatus(); }} className="rounded-2xl bg-blue-600 px-3 py-2 text-xs font-black text-white disabled:opacity-50">
                ステータスを一括変更
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="px-2 py-2">
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={contacts.length > 0 && contacts.every((contact) => checkedIds.includes(contact.id))}
                        onChange={(event) => setCheckedIds(event.target.checked ? contacts.map((contact) => contact.id) : [])}
                      />
                      全選択
                    </label>
                  </th>
                  <th className="px-2 py-2">相手</th>
                  <th className="px-2 py-2">区分</th>
                  <th className="px-2 py-2">紐付き生徒</th>
                  <th className="px-2 py-2">校舎/学年</th>
                  <th className="px-2 py-2">ステータス</th>
                  <th className="px-2 py-2">未読</th>
                  <th className="px-2 py-2">操作</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((contact) => (
                  <tr key={contact.id} className="border-b border-slate-100 align-top">
                    <td className="px-2 py-2">
                      <input
                        type="checkbox"
                        checked={checkedIds.includes(contact.id)}
                        onChange={() => setCheckedIds((current) => (
                          current.includes(contact.id) ? current.filter((id) => id !== contact.id) : [...current, contact.id]
                        ))}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <button type="button" onClick={() => openEditor(contact)} className="flex items-center gap-2 text-left">
                        <ContactAvatar src={contact.picture_url} sizeClass="h-8 w-8" />
                        <span className="font-black text-slate-800">{contact.display_name || '名称未設定'}</span>
                      </button>
                    </td>
                    <td className="px-2 py-2">
                      <span className={contact.kind === 'other' ? 'rounded-full bg-slate-100 px-2 py-1 font-black text-slate-600' : 'rounded-full bg-emerald-50 px-2 py-1 font-black text-emerald-700'}>
                        {relationLabel(contact)}
                      </span>
                    </td>
                    <td className="px-2 py-2 font-bold text-slate-700">
                      {contact.students.length === 0 ? '—' : contact.students.map((student) => `${student.name}（${student.student_id}）`).join('、')}
                    </td>
                    <td className="px-2 py-2 font-bold text-slate-600">
                      {contact.students.length > 0
                        ? contact.students.map((student) => [student.branch_id, student.grade].filter(Boolean).join('/')).join('、')
                        : (contact.branch_hint || '未分類')}
                    </td>
                    <td className="px-2 py-2 font-bold text-slate-600">{contact.status || '—'}</td>
                    <td className="px-2 py-2 font-black text-slate-800">{contact.unread_count || ''}</td>
                    <td className="px-2 py-2">
                      <div className="flex flex-wrap gap-1">
                        {contact.isLocked && (
                          <button type="button" disabled={busy} onClick={() => { void unlockContact(contact); }} className="rounded-xl bg-amber-500 px-2 py-1 font-black text-white">ロック解除</button>
                        )}
                        <button type="button" onClick={() => openChat(contact)} className="rounded-xl bg-slate-900 px-2 py-1 font-black text-white">チャットを開く</button>
                        <button type="button" disabled={busy} onClick={() => setDeleting(contact)} className="rounded-xl border border-red-200 px-2 py-1 font-black text-red-600">このLINE登録を削除</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {contacts.length === 0 && <p className="py-6 text-center text-xs font-bold text-slate-500">表示できる友だちはいません。</p>}
          </div>
        </div>
      )}

      {tab === 'chat' && (
        <div className="grid min-h-[640px] grid-cols-[240px_260px_minmax(0,1fr)] gap-3">
          <aside className="overflow-y-auto rounded-3xl border border-slate-200 bg-white p-3">
            <input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="チャット検索"
              className="mb-2 w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold"
            />
            <div className="space-y-1">
              {contacts.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  onClick={() => setSelectedId(contact.id)}
                  className={selectedId === contact.id
                    ? 'w-full rounded-2xl bg-slate-900 px-3 py-2 text-left text-white'
                    : 'w-full rounded-2xl px-3 py-2 text-left hover:bg-slate-50'}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-black">{contactTitle(contact)}</p>
                    {contact.unread_count > 0 && <span className="rounded-full bg-emerald-500 px-1.5 text-[10px] font-black text-white">{contact.unread_count}</span>}
                  </div>
                  <p className={selectedId === contact.id ? 'text-[10px] font-bold text-slate-200' : 'text-[10px] font-bold text-slate-400'}>{formatTime(contact.last_message_at)}</p>
                </button>
              ))}
            </div>
          </aside>

          <section className="rounded-3xl border border-slate-200 bg-white p-4">
            {selected ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <ContactAvatar src={selected.picture_url} sizeClass="h-12 w-12" />
                  <div>
                    <p className="text-sm font-black text-slate-900">{selected.display_name || '名称未設定'}</p>
                    <p className="text-[11px] font-bold text-slate-500">{relationLabel(selected)}</p>
                  </div>
                </div>
                <p className="text-xs font-bold text-slate-600">ステータス: {selected.status || '未設定'}</p>
                <div className="space-y-1">
                  {selected.students.map((student) => (
                    <p key={student.student_id} className="text-xs font-bold text-slate-700">
                      {student.name} / {student.grade} / {student.branch_id} / {student.relation_type === 'guardian' ? '保護者' : '生徒'}
                    </p>
                  ))}
                </div>
                {selected.isLocked && (
                  <button type="button" disabled={busy} onClick={() => { void unlockContact(selected); }} className="rounded-2xl bg-amber-500 px-3 py-2 text-xs font-black text-white">ロック解除</button>
                )}
                <button type="button" onClick={() => openEditor(selected)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700">紐付けを編集</button>
                <button type="button" disabled={busy} onClick={() => setDeleting(selected)} className="rounded-2xl border border-red-200 px-3 py-2 text-xs font-black text-red-600">このLINE登録を削除</button>
                {onOpenInterview && (
                  <button type="button" onClick={onOpenInterview} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700">三者面談ボード</button>
                )}
              </div>
            ) : (
              <p className="text-xs font-bold text-slate-500">左の一覧から相手を選んでください。</p>
            )}
          </section>

          <section className="flex min-h-[640px] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-[#8CABD9]">
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {timeline.map((item) => {
                const outbound = item.direction === 'outbound' || item.kind === 'broadcast';
                return (
                  <div key={item.id} className={outbound ? 'flex justify-end' : 'flex items-end justify-start gap-2'}>
                    {!outbound && <ContactAvatar src={selected?.picture_url} sizeClass="h-8 w-8" />}
                    <div className="flex max-w-[min(100%,20rem)] flex-col">
                      <p className={outbound ? 'mb-0.5 self-end text-[10px] font-bold text-white/90' : 'mb-0.5 text-[10px] font-bold text-white/90'}>{formatTime(item.created_at)}</p>
                      <div className={outbound
                        ? 'relative rounded-2xl rounded-br-sm bg-[#85E249] px-3 py-2 text-[#111827] shadow-sm'
                        : 'relative rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-[#111827] shadow-sm'}
                      >
                        <span className={outbound
                          ? 'absolute -right-1 bottom-2 h-0 w-0 border-y-[6px] border-l-[8px] border-y-transparent border-l-[#85E249]'
                          : 'absolute -left-1 bottom-2 h-0 w-0 border-y-[6px] border-r-[8px] border-y-transparent border-r-white'}
                        />
                        {item.kind === 'broadcast' && <p className="mb-1 text-[10px] font-black text-slate-600">一斉配信 {item.title}</p>}
                        <LineTalkText text={item.body} className="whitespace-pre-wrap break-all text-xs font-bold text-[#111827]" />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-end gap-2 border-t border-white/40 bg-white p-3">
              <textarea
                ref={draftRef}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  resizeDraft(event.target);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder="本文を入力（Enterで改行、Ctrl+Enterで送信）"
                className="min-h-[104px] max-h-[220px] flex-1 resize-none overflow-y-auto rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold text-[#111827]"
              />
              <button
                type="button"
                disabled={busy || !selected || !lineReady}
                onClick={() => { void sendMessage(); }}
                aria-label="送信"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#85E249] text-[#111827] disabled:opacity-50"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                  <path d="M3.4 20.6 21 12 3.4 3.4 3 10.2 15 12 3 13.8z" />
                </svg>
              </button>
            </div>
          </section>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-lg space-y-3 rounded-3xl bg-white p-5">
            <p className="text-sm font-black text-slate-900">{editing.display_name || '友だち編集'}</p>
            {editing.students.length === 0 && (
              <label className="block text-xs font-bold text-slate-600">
                校舎分類
                <input
                  value={editHint}
                  onChange={(event) => setEditHint(event.target.value)}
                  disabled={role === 'teacher' && !editing.branch_hint}
                  className="mt-1 w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold"
                />
              </label>
            )}
            <label className="block text-xs font-bold text-slate-600">
              ステータス
              <select value={editStatus} onChange={(event) => setEditStatus(event.target.value)} className="mt-1 w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
                {LINE_STATUS_VALUES.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <div className="space-y-2">
              <p className="text-xs font-black text-slate-700">紐付き生徒</p>
              <p className="text-[11px] font-bold text-slate-500">「紐付けのみ解除」は生徒との連携だけ外します。LINE登録自体は残ります。</p>
              {editing.students.map((student) => (
                <div key={student.student_id} className="flex items-center justify-between rounded-2xl border border-slate-200 px-3 py-2">
                  <p className="text-xs font-bold">{student.name}（{student.student_id}）</p>
                  <button type="button" disabled={busy} onClick={() => { void removeLink(student.student_id); }} className="text-xs font-black text-red-600">紐付けのみ解除</button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setManualLinkOpen((current) => !current)}
                className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700"
              >
                ＋手動で生徒を紐付け
              </button>
              {manualLinkOpen && (
                <div className="flex gap-2">
                  <input value={linkStudentId} onChange={(event) => setLinkStudentId(event.target.value)} placeholder="生徒ID" className="flex-1 rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
                  <select value={linkRelation} onChange={(event) => setLinkRelation(event.target.value as 'student' | 'guardian')} className="rounded-2xl border border-slate-200 px-2 py-2 text-xs font-bold">
                    <option value="student">生徒</option>
                    <option value="guardian">保護者</option>
                  </select>
                  <button type="button" disabled={busy} onClick={() => { void addLink(); }} className="rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white">紐付け</button>
                </div>
              )}
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <button type="button" disabled={busy} onClick={() => setDeleting(editing)} className="rounded-2xl border border-red-200 px-3 py-2 text-xs font-black text-red-600">このLINE登録を削除</button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setEditing(null)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-600">閉じる</button>
                <button type="button" disabled={busy} onClick={() => { void saveEditor(); }} className="rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white">保存</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md space-y-3 rounded-3xl bg-white p-5">
            <p className="text-sm font-black text-slate-900">このLINE登録を削除しますか？</p>
            <p className="text-xs font-bold text-slate-600">対象: {deleteTargetLabel(deleting)}</p>
            <p className="text-xs font-bold text-slate-600">
              紐付き生徒: {deleting.students.length === 0 ? 'なし' : deleting.students.map((student) => `${student.name}（${student.student_id}）`).join('、')}
            </p>
            <p className="text-xs font-bold text-slate-600">この操作で、対象の表示名・紐付き生徒の連携・チャット履歴が削除されます。生徒マスタは削除しません。</p>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setDeleting(null)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-600">戻る</button>
              <button type="button" disabled={busy} onClick={() => { void deleteContact(); }} className="rounded-2xl bg-red-600 px-3 py-2 text-xs font-black text-white disabled:opacity-50">削除する</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
