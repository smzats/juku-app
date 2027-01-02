'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type StaffRole = 'admin' | 'teacher';

async function staffFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token || '';
  if (!token) throw new Error('ログインし直してください。');
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init?.body && !(init.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { ...init, headers: { ...headers, ...(init?.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '出退・ポイントを取得できませんでした。');
  return payload as T;
}

async function staffDownload(path: string): Promise<Blob> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token || '';
  if (!token) throw new Error('ログインし直してください。');
  const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(typeof payload.error === 'string' ? payload.error : 'CSVを書き出せませんでした。');
  }
  return response.blob();
}

function formatSeen(value: string | null): string {
  if (!value) return '未通信';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '未通信';
  return date.toLocaleString('ja-JP');
}

function formatIssuedAt(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '';
  return `${pick('year')}/${pick('month')}/${pick('day')} ${pick('hour')}:${pick('minute')}`;
}

function monthJstNow(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}

function formatJst(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
}

async function compressRewardPhoto(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const maxSide = 960;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('画像を処理できませんでした。');
  context.drawImage(bitmap, 0, 0, width, height);
  const mime = file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((next) => (next ? resolve(next) : reject(new Error('画像を圧縮できませんでした。'))), mime, 0.82);
  });
  const ext = mime === 'image/webp' ? 'webp' : 'jpg';
  return new File([blob], `reward.${ext}`, { type: mime });
}

function RewardThumb({ src }: { src: string }) {
  if (src) {
    return <img src={src} alt="" className="h-14 w-14 rounded-2xl object-cover" />;
  }
  return <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-[10px] font-black text-slate-400">写真なし</div>;
}

export default function AttendancePointAdmin({ role, campus }: { role: StaffRole; campus: string }) {
  const [tab, setTab] = useState<'logs' | 'points' | 'csv' | 'kiosk' | 'rewards' | 'rewardItems'>('logs');
  const [branchId, setBranchId] = useState(role === 'teacher' ? campus : 'ALL');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [date, setDate] = useState('');
  const [logQuery, setLogQuery] = useState('');
  const [logs, setLogs] = useState<Array<{ id: string; student_id: string; student_name: string; event_type: string; scanned_at: string; source: string }>>([]);
  const [manualId, setManualId] = useState('');
  const [notifyGuardians, setNotifyGuardians] = useState(true);

  const [roster, setRoster] = useState<Array<{ id: string; name: string; grade: string; branch_id: string; balance: number }>>([]);
  const [rosterQuery, setRosterQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [history, setHistory] = useState<Array<{ id: string; delta: number; title: string; created_at: string }>>([]);
  const [delta, setDelta] = useState('');
  const [category, setCategory] = useState('adjustment');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');

  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ insert_count: number; skip_count: number; error_count: number; total_delta: number; rows: Array<{ rowNumber: number; studentId: string; action: string; error?: string; delta: number }> } | null>(null);
  const [batches, setBatches] = useState<Array<{ id: string; filename: string; row_count: number; total_delta: number; created_at: string }>>([]);

  const [devices, setDevices] = useState<Array<{ id: string; branch_id: string; device_name: string; is_active: boolean; last_seen_at: string | null; created_at: string }>>([]);
  const [deviceName, setDeviceName] = useState('受付1号機');
  const [issuedToken, setIssuedToken] = useState('');

  const [rewardMonth, setRewardMonth] = useState(monthJstNow);
  const [rewardStatus, setRewardStatus] = useState('');
  const [rewardQuery, setRewardQuery] = useState('');
  const [rewardSummary, setRewardSummary] = useState({ count: 0, total_points: 0, requested: 0, ordered: 0, delivered: 0 });
  const [redemptions, setRedemptions] = useState<Array<{
    id: string;
    requested_at: string;
    branch_id: string;
    grade: string;
    student_id: string;
    student_name: string;
    item_name_snapshot: string;
    item_code_snapshot: string;
    cost_points_snapshot: number;
    status: string;
    student_note: string;
    teacher_note: string;
  }>>([]);
  const [rewardItems, setRewardItems] = useState<Array<{
    id: string;
    name: string;
    description: string;
    cost_points: number;
    display_order: number;
    is_open: boolean;
    stock_note: string;
    item_code: string;
    image_url: string;
  }>>([]);
  const [canEditItems, setCanEditItems] = useState(false);
  const [itemName, setItemName] = useState('');
  const [itemDescription, setItemDescription] = useState('');
  const [itemCost, setItemCost] = useState('');
  const [itemOrder, setItemOrder] = useState('0');
  const [itemStock, setItemStock] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [itemImageUrl, setItemImageUrl] = useState('');
  const [itemImageBusy, setItemImageBusy] = useState(false);
  const [editingItemId, setEditingItemId] = useState('');

  const campusQuery = `branch_id=${encodeURIComponent(branchId)}`;

  const loadLogs = async () => {
    const payload = await staffFetch<{ date: string; logs: typeof logs }>(`/api/admin/attendance/logs?${campusQuery}&date=${encodeURIComponent(date)}&q=${encodeURIComponent(logQuery)}`);
    setDate(payload.date);
    setLogs(payload.logs || []);
  };

  const loadRoster = async (studentId = selectedStudentId) => {
    const payload = await staffFetch<{ roster: typeof roster; history: typeof history }>(`/api/admin/points/roster?${campusQuery}&q=${encodeURIComponent(rosterQuery)}${studentId ? `&student_id=${encodeURIComponent(studentId)}` : ''}`);
    setRoster(payload.roster || []);
    setHistory(payload.history || []);
  };

  const loadDevices = async () => {
    const payload = await staffFetch<{ devices: typeof devices }>(`/api/admin/kiosk-devices?${campusQuery}`);
    setDevices(payload.devices || []);
  };

  const loadBatches = async () => {
    const payload = await staffFetch<{ batches: typeof batches }>('/api/admin/points/import-csv');
    setBatches(payload.batches || []);
  };

  const loadRedemptions = async () => {
    const params = new URLSearchParams();
    if (rewardMonth) params.set('month', rewardMonth);
    if (rewardStatus) params.set('status', rewardStatus);
    params.set('branchId', branchId);
    if (rewardQuery) params.set('q', rewardQuery);
    const payload = await staffFetch<{ month: string; summary: typeof rewardSummary; redemptions: typeof redemptions }>(`/api/admin/rewards/redemptions?${params.toString()}`);
    setRewardMonth(payload.month);
    setRewardSummary(payload.summary);
    setRedemptions(payload.redemptions || []);
  };

  const loadRewardItems = async () => {
    const payload = await staffFetch<{ items: typeof rewardItems; can_edit: boolean }>('/api/admin/rewards/items');
    setRewardItems(payload.items || []);
    setCanEditItems(payload.can_edit === true);
  };

  useEffect(() => {
    setError('');
    const run = async () => {
      try {
        if (tab === 'logs') await loadLogs();
        if (tab === 'points') await loadRoster();
        if (tab === 'csv') await loadBatches();
        if (tab === 'kiosk') await loadDevices();
        if (tab === 'rewards') await loadRedemptions();
        if (tab === 'rewardItems') await loadRewardItems();
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : '読み込みに失敗しました。');
      }
    };
    void run();
  }, [tab, branchId]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['logs', 'points', 'csv', 'kiosk', 'rewards', 'rewardItems'] as const).map((item) => (
          <button key={item} type="button" onClick={() => { setTab(item); setNotice(''); setIssuedToken(''); }} className={tab === item ? 'rounded-2xl bg-sky-600 px-3 py-2 text-xs font-black text-white' : 'rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black'}>
            {item === 'logs' ? '出退ログ' : item === 'points' ? 'ポイント個別入力' : item === 'csv' ? 'ポイントCSV一括' : item === 'kiosk' ? '受付端末管理' : item === 'rewards' ? '交換申請管理' : '商品マスタ'}
          </button>
        ))}
        {role === 'admin' && (
          <select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black">
            <option value="ALL">全校舎</option>
            <option value="本川越校">本川越校</option>
            <option value="所沢校">所沢校</option>
            <option value="ＥＸ校">ＥＸ校</option>
          </select>
        )}
      </div>
      {error && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
      {notice && <p className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-bold text-emerald-700">{notice}</p>}

      {tab === 'logs' && (
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap gap-2">
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
            <input value={logQuery} onChange={(event) => setLogQuery(event.target.value)} placeholder="生徒検索" className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
            <button type="button" onClick={() => { void loadLogs().catch((loadError) => setError(loadError.message)); }} className="rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white">絞り込み</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <input value={manualId} onChange={(event) => setManualId(event.target.value)} placeholder="代理打刻する独自ID" className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
            <label className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black">
              <input type="checkbox" checked={notifyGuardians} onChange={(event) => setNotifyGuardians(event.target.checked)} />
              保護者にプッシュ通知を送る
            </label>
            <button
              type="button"
              onClick={() => {
                void staffFetch('/api/admin/attendance/manual', { method: 'POST', body: JSON.stringify({ studentId: manualId, notifyGuardians }) })
                  .then(() => { setNotice('代理打刻しました。'); return loadLogs(); })
                  .catch((manualError) => setError(manualError.message));
              }}
              className="rounded-2xl bg-emerald-600 px-3 py-2 text-xs font-black text-white"
            >
              手動代理打刻
            </button>
          </div>
          <div className="space-y-2">
            {logs.length === 0 && <p className="py-4 text-center text-xs font-bold text-slate-500">この日の出退記録はありません</p>}
            {logs.map((item) => (
              <div key={item.id} className="flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2 text-xs font-bold">
                <span>{item.student_name} / {item.student_id} / {item.event_type === 'out' ? '退室' : '入室'} / {item.source === 'manual' ? '手動' : 'QR'}</span>
                <span>{item.scanned_at ? new Date(item.scanned_at).toLocaleTimeString('ja-JP') : ''}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'points' && (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2 rounded-3xl border border-slate-200 bg-white p-4">
            <div className="flex gap-2">
              <input value={rosterQuery} onChange={(event) => setRosterQuery(event.target.value)} placeholder="生徒検索" className="flex-1 rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
              <button type="button" onClick={() => { void loadRoster().catch((loadError) => setError(loadError.message)); }} className="rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white">検索</button>
            </div>
            {roster.map((student) => (
              <button
                key={student.id}
                type="button"
                onClick={() => { setSelectedStudentId(student.id); void loadRoster(student.id).catch((loadError) => setError(loadError.message)); }}
                className={selectedStudentId === student.id ? 'w-full rounded-2xl bg-sky-50 p-3 text-left text-xs font-black' : 'w-full rounded-2xl bg-slate-50 p-3 text-left text-xs font-black'}
              >
                {student.name} / {student.id} / {student.balance}pt
              </button>
            ))}
          </div>
          <div className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-black">加減算</p>
            <input value={delta} onChange={(event) => setDelta(event.target.value)} placeholder="ポイント増減（負数可）" className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
            <select value={category} onChange={(event) => setCategory(event.target.value)} className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
              <option value="course">講習参加</option>
              <option value="referral">友人紹介</option>
              <option value="bonus">特典</option>
              <option value="adjustment">手動補正</option>
            </select>
            <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="タイトル" className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
            <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="メモ" className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
            <button
              type="button"
              onClick={() => {
                void staffFetch('/api/admin/points/adjust', {
                  method: 'POST',
                  body: JSON.stringify({ studentId: selectedStudentId, delta, category, title, note }),
                }).then(() => { setNotice('ポイントを登録しました。'); return loadRoster(selectedStudentId); })
                  .catch((adjustError) => setError(adjustError.message));
              }}
              className="w-full rounded-2xl bg-emerald-600 py-2 text-xs font-black text-white"
            >
              登録する
            </button>
            <div className="space-y-2">
              {history.map((item) => (
                <div key={item.id} className="flex justify-between rounded-2xl bg-slate-50 px-3 py-2 text-xs font-bold">
                  <span>{item.title}</span>
                  <span>{item.delta > 0 ? `+${item.delta}` : item.delta}pt</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {tab === 'csv' && (
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <button
            type="button"
            onClick={() => {
              void staffDownload(`/api/admin/points/csv-template?${campusQuery}`)
                .then((blob) => {
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = 'point-template.csv';
                  link.click();
                  URL.revokeObjectURL(url);
                })
                .catch((downloadError) => setError(downloadError.message));
            }}
            className="rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white"
          >
            テンプレートCSV書き出し
          </button>
          <input type="file" accept=".csv,text/csv" onChange={(event) => setCsvFile(event.target.files?.[0] || null)} className="block text-xs font-bold" />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                if (!csvFile) return;
                const form = new FormData();
                form.set('mode', 'preview');
                form.set('file', csvFile);
                void staffFetch<typeof preview>('/api/admin/points/import-csv', { method: 'POST', body: form })
                  .then((payload) => setPreview(payload))
                  .catch((previewError) => setError(previewError.message));
              }}
              className="rounded-2xl bg-sky-600 px-3 py-2 text-xs font-black text-white"
            >
              プレビュー
            </button>
            <button
              type="button"
              onClick={() => {
                if (!csvFile) return;
                const form = new FormData();
                form.set('mode', 'commit');
                form.set('file', csvFile);
                void staffFetch<typeof preview>('/api/admin/points/import-csv', { method: 'POST', body: form })
                  .then((payload) => { setPreview(payload); setNotice('一括反映しました。'); return loadBatches(); })
                  .catch((commitError) => setError(commitError.message));
              }}
              className="rounded-2xl bg-emerald-600 px-3 py-2 text-xs font-black text-white"
            >
              一括反映
            </button>
          </div>
          {preview && (
            <div className="space-y-2 text-xs font-bold">
              <p>反映予定 {preview.insert_count}件 / スキップ {preview.skip_count}件 / エラー {preview.error_count}件 / 合計 {preview.total_delta}pt</p>
              {preview.rows.filter((row) => row.action !== 'insert').map((row) => (
                <p key={`${row.rowNumber}-${row.studentId}`}>{row.rowNumber}行目 {row.studentId} : {row.action === 'skip' ? 'スキップ' : row.error}</p>
              ))}
            </div>
          )}
          <div className="space-y-2">
            <p className="text-xs font-black">取り込み履歴</p>
            {batches.map((batch) => (
              <p key={batch.id} className="rounded-2xl bg-slate-50 px-3 py-2 text-xs font-bold">{batch.filename} / {batch.row_count}件 / {batch.total_delta}pt</p>
            ))}
          </div>
        </section>
      )}

      {tab === 'kiosk' && (
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap gap-2">
            {role === 'admin' && (
              <select value={branchId === 'ALL' ? '本川越校' : branchId} onChange={(event) => setBranchId(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black">
                <option value="本川越校">本川越校</option>
                <option value="所沢校">所沢校</option>
                <option value="ＥＸ校">ＥＸ校</option>
              </select>
            )}
            <input value={deviceName} onChange={(event) => setDeviceName(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" placeholder="受付1号機" />
            <button
              type="button"
              onClick={() => {
                const issueBranch = role === 'teacher' ? campus : (branchId === 'ALL' ? '本川越校' : branchId);
                const duplicate = devices.some((device) => device.is_active && device.branch_id === issueBranch && device.device_name === deviceName);
                if (duplicate && !window.confirm(`同じ校舎に有効な「${deviceName}」が既にあります。このまま発行しますか？`)) return;
                void staffFetch<{ token: string }>('/api/admin/kiosk-devices', {
                  method: 'POST',
                  body: JSON.stringify({ branchId: issueBranch, deviceName }),
                }).then((payload) => { setIssuedToken(payload.token); setNotice('端末トークンを発行しました。この画面で1回だけ表示します。'); return loadDevices(); })
                  .catch((issueError) => setError(issueError.message));
              }}
              className="rounded-2xl bg-emerald-600 px-3 py-2 text-xs font-black text-white"
            >
              新規発行
            </button>
          </div>
          {issuedToken && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
              <p className="text-[11px] font-black text-amber-900">ワンタイム表示トークン</p>
              <p className="mt-1 break-all font-mono text-xs font-black">{issuedToken}</p>
              <button type="button" onClick={() => { void navigator.clipboard.writeText(issuedToken); }} className="mt-2 rounded-xl border border-amber-300 px-2 py-1 text-[11px] font-black">コピー</button>
            </div>
          )}
          <div className="space-y-2">
            {devices.map((device) => (
              <div key={device.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3 py-3 text-xs font-bold">
                <div>
                  <p className="text-sm font-black">{device.device_name}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2">
                    <span className={device.is_active ? 'rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-800' : 'rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-black text-slate-600'}>
                      {device.is_active ? '有効' : '失効済み'}
                    </span>
                    <span>{device.branch_id} / 最終通信 {formatSeen(device.last_seen_at)}</span>
                  </p>
                  <p className="mt-1 text-[10px] font-bold text-slate-500">発行 {formatIssuedAt(device.created_at)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {device.is_active ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.confirm(`「${device.device_name}」を失効しますか？`)) return;
                        void staffFetch<{ device: { is_active: boolean } }>(`/api/admin/kiosk-devices/${device.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: false }) })
                          .then((payload) => {
                            if (payload.device?.is_active) throw new Error('失効を反映できませんでした。');
                            return loadDevices();
                          })
                          .catch((patchError) => setError(patchError.message));
                      }}
                      className="rounded-xl border border-slate-200 px-3 py-1 text-[11px] font-black"
                    >
                      失効する
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          void staffFetch(`/api/admin/kiosk-devices/${device.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: true }) })
                            .then(() => loadDevices())
                            .catch((patchError) => setError(patchError.message));
                        }}
                        className="rounded-xl border border-slate-200 px-3 py-1 text-[11px] font-black"
                      >
                        有効に戻す
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!window.confirm(`失効済みの「${device.device_name}」を削除しますか？過去の出退ログは残ります。`)) return;
                          void staffFetch(`/api/admin/kiosk/devices/${device.id}`, { method: 'DELETE' })
                            .then(() => loadDevices())
                            .catch((deleteError) => setError(deleteError.message));
                        }}
                        className="rounded-xl border border-red-200 px-3 py-1 text-[11px] font-black text-red-700"
                      >
                        削除
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'rewards' && (
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-[11px] font-bold text-amber-900">
            ※取消・自動返還はありません。在庫切れ等で返還する場合は『ポイント個別入力』で手動 +pt（調整）し、教師メモに記録してください。
          </p>
          <div className="flex flex-wrap gap-2">
            <input type="month" value={rewardMonth} onChange={(event) => setRewardMonth(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
            <select value={rewardStatus} onChange={(event) => setRewardStatus(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black">
              <option value="">全ステータス</option>
              <option value="requested">申請中</option>
              <option value="ordered">発注済</option>
              <option value="delivered">渡し済</option>
            </select>
            <input value={rewardQuery} onChange={(event) => setRewardQuery(event.target.value)} placeholder="氏名・独自ID" className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
            <button type="button" onClick={() => { void loadRedemptions().catch((loadError) => setError(loadError.message)); }} className="rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white">絞り込み</button>
            <button
              type="button"
              onClick={() => {
                const params = new URLSearchParams();
                if (rewardMonth) params.set('month', rewardMonth);
                if (rewardStatus) params.set('status', rewardStatus);
                params.set('branchId', branchId);
                if (rewardQuery) params.set('q', rewardQuery);
                void staffDownload(`/api/admin/rewards/redemptions/export-csv?${params.toString()}`)
                  .then((blob) => {
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = `ylog_rewards_${rewardMonth || 'month'}.csv`;
                    link.click();
                    URL.revokeObjectURL(url);
                  })
                  .catch((downloadError) => setError(downloadError.message));
              }}
              className="rounded-2xl bg-sky-600 px-3 py-2 text-xs font-black text-white"
            >
              この条件でCSV書き出し
            </button>
          </div>
          <p className="text-xs font-black">件数 {rewardSummary.count} / 合計 {rewardSummary.total_points}pt / 申請中 {rewardSummary.requested} / 発注済 {rewardSummary.ordered} / 渡し済 {rewardSummary.delivered}</p>
          <div className="space-y-2">
            {redemptions.length === 0 && <p className="py-4 text-center text-xs font-bold text-slate-500">この条件の交換申請はありません</p>}
            {redemptions.map((item) => (
              <article key={item.id} className="space-y-2 rounded-2xl bg-slate-50 p-3 text-xs font-bold">
                <p>{formatJst(item.requested_at)} / {item.branch_id} / {item.grade} / {item.student_id} / {item.student_name}</p>
                <p>{item.item_code_snapshot ? `${item.item_code_snapshot} / ` : ''}{item.item_name_snapshot} / {item.cost_points_snapshot}pt</p>
                {item.student_note && <p className="text-slate-500">生徒メモ: {item.student_note}</p>}
                <div className="flex flex-wrap gap-2">
                  <select
                    value={item.status}
                    onChange={(event) => {
                      const next = event.target.value;
                      if (!window.confirm('ステータスを変更します。取消やポイント返還はできません。よろしいですか？')) {
                        void loadRedemptions();
                        return;
                      }
                      void staffFetch(`/api/admin/rewards/redemptions/${item.id}`, { method: 'PATCH', body: JSON.stringify({ status: next, teacher_note: item.teacher_note }) })
                        .then(() => loadRedemptions())
                        .catch((patchError) => setError(patchError.message));
                    }}
                    className="rounded-xl border border-slate-200 px-2 py-1 text-xs font-black"
                  >
                    <option value="requested">申請中</option>
                    <option value="ordered">発注済</option>
                    <option value="delivered">渡し済</option>
                  </select>
                  <input
                    value={item.teacher_note}
                    onChange={(event) => setRedemptions((current) => current.map((row) => (row.id === item.id ? { ...row, teacher_note: event.target.value } : row)))}
                    placeholder="教師メモ"
                    className="min-w-40 flex-1 rounded-xl border border-slate-200 px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void staffFetch(`/api/admin/rewards/redemptions/${item.id}`, { method: 'PATCH', body: JSON.stringify({ teacher_note: item.teacher_note }) })
                        .then(() => { setNotice('教師メモを保存しました。'); return loadRedemptions(); })
                        .catch((patchError) => setError(patchError.message));
                    }}
                    className="rounded-xl bg-slate-900 px-3 py-1 text-[11px] font-black text-white"
                  >
                    メモ保存
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {tab === 'rewardItems' && (
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold text-slate-500">
            {canEditItems ? '商品の追加・編集ができます。受付停止しても過去申請の商品名・ポイントは変わりません。' : '商品マスタの変更は管理者のみです。閲覧はできます。'}
          </p>
          {canEditItems && (
            <div className="grid gap-2 md:grid-cols-2">
              <label className="block text-[11px] font-black text-slate-600">
                商品名
                <input value={itemName} onChange={(event) => setItemName(event.target.value)} placeholder="商品名" className="mt-1 w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
              </label>
              <label className="block text-[11px] font-black text-slate-600">
                必要ポイント（正の整数）
                <input value={itemCost} onChange={(event) => setItemCost(event.target.value)} placeholder="必要pt（正の整数）" className="mt-1 w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
              </label>
              <label className="block text-[11px] font-black text-slate-600">
                表示順（小さい順）
                <input value={itemOrder} onChange={(event) => setItemOrder(event.target.value)} placeholder="表示順" className="mt-1 w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
              </label>
              <label className="block text-[11px] font-black text-slate-600">
                商品コード（任意・例：G-001）
                <input value={itemCode} onChange={(event) => setItemCode(event.target.value.slice(0, 32))} placeholder="G-001" className="mt-1 w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
              </label>
              <label className="block text-[11px] font-black text-slate-600 md:col-span-2">
                説明
                <textarea value={itemDescription} onChange={(event) => setItemDescription(event.target.value)} placeholder="説明" className="mt-1 w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" rows={2} />
              </label>
              <div className="space-y-2 md:col-span-2">
                <p className="text-[11px] font-black text-slate-600">商品写真（任意）</p>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={itemImageBusy}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    setItemImageBusy(true);
                    void compressRewardPhoto(file)
                      .then((compressed) => {
                        const form = new FormData();
                        form.set('file', compressed);
                        return staffFetch<{ image_url: string }>('/api/admin/rewards/upload-image', { method: 'POST', body: form });
                      })
                      .then((payload) => setItemImageUrl(payload.image_url || ''))
                      .catch((uploadError) => setError(uploadError.message))
                      .finally(() => setItemImageBusy(false));
                  }}
                  className="block text-xs font-bold"
                />
                <div className="flex items-center gap-3">
                  <RewardThumb src={itemImageUrl} />
                  {itemImageUrl && (
                    <button type="button" onClick={() => setItemImageUrl('')} className="rounded-xl border border-slate-200 px-3 py-1 text-[11px] font-black">写真を外す</button>
                  )}
                  {itemImageBusy && <p className="text-[11px] font-bold text-slate-500">写真をアップロードしています。</p>}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const body = {
                    name: itemName,
                    description: itemDescription,
                    cost_points: Number(itemCost),
                    display_order: Number(itemOrder),
                    stock_note: itemStock,
                    item_code: itemCode,
                    image_url: itemImageUrl,
                    is_open: true,
                  };
                  const request = editingItemId
                    ? staffFetch(`/api/admin/rewards/items/${editingItemId}`, { method: 'PATCH', body: JSON.stringify(body) })
                    : staffFetch('/api/admin/rewards/items', { method: 'POST', body: JSON.stringify(body) });
                  void request
                    .then(() => {
                      setNotice(editingItemId ? '商品を更新しました。' : '商品を追加しました。');
                      setEditingItemId('');
                      setItemName('');
                      setItemDescription('');
                      setItemCost('');
                      setItemOrder('0');
                      setItemStock('');
                      setItemCode('');
                      setItemImageUrl('');
                      return loadRewardItems();
                    })
                    .catch((saveError) => setError(saveError.message));
                }}
                className="rounded-2xl bg-emerald-600 px-3 py-2 text-xs font-black text-white md:col-span-2"
              >
                {editingItemId ? '商品を更新する' : '商品を追加する'}
              </button>
            </div>
          )}
          <div className="space-y-2">
            {rewardItems.map((item) => (
              <article key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 p-3 text-xs font-bold">
                <div className="flex items-center gap-3">
                  <RewardThumb src={item.image_url} />
                  <div>
                    <p className="text-sm font-black">{item.display_order}. {item.item_code ? `${item.item_code} / ` : ''}{item.name} / {item.cost_points}pt / {item.is_open ? '受付中' : '受付停止'}</p>
                    {item.stock_note && <p className="text-slate-500">{item.stock_note}</p>}
                  </div>
                </div>
                {canEditItems && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingItemId(item.id);
                        setItemName(item.name);
                        setItemDescription(item.description);
                        setItemCost(String(item.cost_points));
                        setItemOrder(String(item.display_order));
                        setItemStock(item.stock_note);
                        setItemCode(item.item_code || '');
                        setItemImageUrl(item.image_url || '');
                      }}
                      className="rounded-xl border border-slate-200 px-3 py-1 text-[11px] font-black"
                    >
                      編集
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void staffFetch(`/api/admin/rewards/items/${item.id}`, { method: 'PATCH', body: JSON.stringify({ is_open: !item.is_open }) })
                          .then(() => loadRewardItems())
                          .catch((patchError) => setError(patchError.message));
                      }}
                      className="rounded-xl border border-slate-200 px-3 py-1 text-[11px] font-black"
                    >
                      {item.is_open ? '受付停止' : '受付再開'}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
