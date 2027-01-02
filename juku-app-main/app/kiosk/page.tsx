'use client';

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

type Device = { id: string; branch_id: string; device_name: string };
type ScanResult = {
  status?: string;
  student_name?: string;
  event_type?: string;
  awarded_points?: number;
  error?: string;
};
type CameraOption = { deviceId: string; label: string };
type Overlay = { tone: 'green' | 'blue' | 'yellow' | 'red'; message: string };
type TodayLog = {
  id: string;
  scannedAt: string;
  eventType: 'in' | 'out';
  grade: string;
  studentName: string;
  isManual: boolean;
  deviceName: string;
};
type TodayPayload = {
  summary: { inCount: number; outCount: number; uniqueStudentCount: number };
  logs: TodayLog[];
};

const CAMERA_STORE_KEY = 'ylog_kiosk_camera';
const HISTORY_STORE_KEY = 'ylog_kiosk_history_visible';
const SCAN_INTERVAL_MS = 180;
const OVERLAY_MS = 2500;
const CLIENT_DEBOUNCE_MS = 3000;
const HISTORY_POLL_MS = 60000;
const HISTORY_AUTO_CLOSE_SEC = 60;

async function kioskJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'include', ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '受付端末を操作できませんでした。');
  return payload as T;
}

function beep(kind: 'ok' | 'dup' | 'err') {
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = kind === 'ok' ? 880 : kind === 'dup' ? 520 : 220;
    gain.gain.value = 0.08;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.18);
    oscillator.onended = () => { void context.close(); };
  } catch {
    /* 効果音が使えなくても受付は続ける */
  }
}

function jstParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '';
  return {
    hour: pick('hour').padStart(2, '0'),
    minute: pick('minute').padStart(2, '0'),
    second: pick('second').padStart(2, '0'),
    dateLabel: `${pick('year')}年${pick('month')}月${pick('day')}日（${pick('weekday')}）`,
  };
}

function formatLogTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false });
}

export default function KioskPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const overlayTimerRef = useRef<number | null>(null);
  const lastTokenRef = useRef<{ token: string; at: number }>({ token: '', at: 0 });
  const scanningRef = useRef(false);
  const overlayRef = useRef(false);
  const scanFrameRef = useRef<() => Promise<void>>(async () => undefined);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const historyOpenRef = useRef(false);
  const historyCloseTimerRef = useRef<number | null>(null);
  const historyTickTimerRef = useRef<number | null>(null);

  const [device, setDevice] = useState<Device | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState('');
  const [clock, setClock] = useState(jstParts());
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [cameraId, setCameraId] = useState('');
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [manualStudents, setManualStudents] = useState<Array<{ id: string; name: string; grade: string }>>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyRemain, setHistoryRemain] = useState(HISTORY_AUTO_CLOSE_SEC);
  const [today, setToday] = useState<TodayPayload>({ summary: { inCount: 0, outCount: 0, uniqueStudentCount: 0 }, logs: [] });

  const showOverlay = (next: Overlay) => {
    overlayRef.current = true;
    setOverlay(next);
    if (overlayTimerRef.current) window.clearTimeout(overlayTimerRef.current);
    overlayTimerRef.current = window.setTimeout(() => {
      overlayRef.current = false;
      setOverlay(null);
    }, OVERLAY_MS);
  };

  const stopCamera = () => {
    if (scanTimerRef.current) window.clearInterval(scanTimerRef.current);
    scanTimerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const requestWakeLock = async () => {
    try {
      if (!('wakeLock' in navigator)) return;
      wakeLockRef.current = await navigator.wakeLock.request('screen');
    } catch {
      /* 非対応でも継続 */
    }
  };

  const refreshCameras = async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const next = devices
        .filter((item) => item.kind === 'videoinput')
        .map((item, index) => ({ deviceId: item.deviceId, label: item.label || `カメラ${index + 1}` }));
      setCameras(next);
    } catch {
      setCameras([]);
    }
  };

  const startCamera = async (nextFacing = facing, nextCameraId = cameraId) => {
    stopCamera();
    const video: MediaTrackConstraints = {
      width: { ideal: 960 },
      height: { ideal: 540 },
    };
    if (nextCameraId) video.deviceId = { exact: nextCameraId };
    else video.facingMode = nextFacing === 'front' ? 'user' : 'environment';
    const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
    }
    await refreshCameras();
    scanTimerRef.current = window.setInterval(() => { void scanFrameRef.current(); }, SCAN_INTERVAL_MS);
  };

  const clearHistoryTimers = () => {
    if (historyCloseTimerRef.current) window.clearTimeout(historyCloseTimerRef.current);
    if (historyTickTimerRef.current) window.clearInterval(historyTickTimerRef.current);
    historyCloseTimerRef.current = null;
    historyTickTimerRef.current = null;
  };

  const closeHistory = () => {
    historyOpenRef.current = false;
    clearHistoryTimers();
    setHistoryOpen(false);
    setHistoryRemain(HISTORY_AUTO_CLOSE_SEC);
    setToday((current) => ({ summary: current.summary, logs: [] }));
  };

  const loadToday = async (includeLogs = historyOpenRef.current) => {
    try {
      const payload = await kioskJson<TodayPayload>('/api/kiosk/today-logs');
      setToday({
        summary: payload.summary || { inCount: 0, outCount: 0, uniqueStudentCount: 0 },
        logs: includeLogs ? (payload.logs || []) : [],
      });
    } catch {
      /* 履歴取得失敗でも受付は続ける */
    }
  };

  const openHistory = async () => {
    historyOpenRef.current = true;
    setHistoryOpen(true);
    setHistoryRemain(HISTORY_AUTO_CLOSE_SEC);
    clearHistoryTimers();
    await loadToday(true);
    const openedAt = Date.now();
    historyTickTimerRef.current = window.setInterval(() => {
      const left = Math.max(0, HISTORY_AUTO_CLOSE_SEC - Math.floor((Date.now() - openedAt) / 1000));
      setHistoryRemain(left);
    }, 250);
    historyCloseTimerRef.current = window.setTimeout(() => {
      closeHistory();
    }, HISTORY_AUTO_CLOSE_SEC * 1000);
  };

  const handleScanPayload = async (payload: ScanResult) => {
    if (payload.status === 'duplicate') {
      beep('dup');
      showOverlay({ tone: 'yellow', message: '連続スキャンです（少し待ってからかざしてください）' });
      return;
    }
    if (payload.status === 'recorded' && payload.event_type === 'out') {
      beep('ok');
      showOverlay({ tone: 'blue', message: `${payload.student_name || '生徒'}さん 退室しました` });
      void loadToday();
      return;
    }
    if (payload.status === 'recorded') {
      beep('ok');
      const extra = Number(payload.awarded_points || 0) > 0 ? '（+2pt）' : '（本日の出席pt付与済み）';
      showOverlay({ tone: 'green', message: `${payload.student_name || '生徒'}さん 入室しました${extra}` });
      void loadToday();
    }
  };

  const submitToken = async (qrToken: string) => {
    const now = Date.now();
    if (qrToken === lastTokenRef.current.token && now - lastTokenRef.current.at < CLIENT_DEBOUNCE_MS) return;
    if (scanningRef.current) return;
    scanningRef.current = true;
    lastTokenRef.current = { token: qrToken, at: now };
    try {
      const payload = await kioskJson<ScanResult>('/api/kiosk/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrToken }),
      });
      await handleScanPayload(payload);
    } catch (scanError) {
      beep('err');
      showOverlay({ tone: 'red', message: scanError instanceof Error ? scanError.message : '通信エラーです' });
    } finally {
      scanningRef.current = false;
    }
  };

  const scanFrame = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2 || overlayRef.current) return;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) return;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    context.drawImage(video, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    const decoded = jsQR(image.data, width, height);
    const token = decoded?.data?.trim() || '';
    if (token) await submitToken(token);
  };
  scanFrameRef.current = scanFrame;

  useEffect(() => {
    const stored = window.localStorage.getItem(CAMERA_STORE_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as { facing?: 'front' | 'back'; cameraId?: string };
        if (parsed.facing === 'back' || parsed.facing === 'front') setFacing(parsed.facing);
        if (parsed.cameraId) setCameraId(parsed.cameraId);
      } catch {
        /* 保存値が壊れていても初期値で続ける */
      }
    }
    window.localStorage.removeItem(HISTORY_STORE_KEY);
    void kioskJson<{ device: Device }>('/api/kiosk/me')
      .then((payload) => setDevice(payload.device))
      .catch(() => setDevice(null))
      .finally(() => setReady(true));
    const timer = window.setInterval(() => setClock(jstParts()), 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      stopCamera();
      clearHistoryTimers();
      void wakeLockRef.current?.release();
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem(CAMERA_STORE_KEY, JSON.stringify({ facing, cameraId }));
  }, [facing, cameraId]);

  useEffect(() => {
    if (!device) return;
    void loadToday(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadToday();
    }, HISTORY_POLL_MS);
    return () => window.clearInterval(timer);
  }, [device]);

  useEffect(() => {
    if (!historyOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeHistory();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [historyOpen]);

  const register = async () => {
    setError('');
    try {
      const payload = await kioskJson<{ device: Device }>('/api/kiosk/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenInput }),
      });
      setDevice(payload.device);
      setTokenInput('');
    } catch (registerError) {
      setError(registerError instanceof Error ? registerError.message : '登録できませんでした。');
    }
  };

  const startReception = async () => {
    setError('');
    try {
      beep('ok');
      await requestWakeLock();
      try {
        if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      } catch {
        /* フルスクリーン拒否でも継続 */
      }
      setStarted(true);
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => resolve());
      });
      await startCamera();
    } catch (startError) {
      stopCamera();
      setStarted(false);
      setError(startError instanceof Error ? startError.message : 'カメラを開始できませんでした。');
    }
  };

  const switchFacing = async () => {
    const next = facing === 'front' ? 'back' : 'front';
    setFacing(next);
    setCameraId('');
    if (started) {
      try { await startCamera(next, ''); } catch (switchError) {
        setError(switchError instanceof Error ? switchError.message : 'カメラを切り替えできませんでした。');
      }
    }
  };

  const chooseCamera = async (nextId: string) => {
    setCameraId(nextId);
    if (started) {
      try { await startCamera(facing, nextId); } catch (switchError) {
        setError(switchError instanceof Error ? switchError.message : 'カメラを切り替えできませんでした。');
      }
    }
  };

  const logoutDevice = async () => {
    if (!window.confirm('この端末の登録を解除しますか？')) return;
    stopCamera();
    closeHistory();
    await fetch('/api/kiosk/logout', { method: 'POST', credentials: 'include' });
    setStarted(false);
    setDevice(null);
  };

  const searchManual = async (query: string) => {
    setManualQuery(query);
    try {
      const payload = await kioskJson<{ students: Array<{ id: string; name: string; grade: string }> }>(`/api/kiosk/students?q=${encodeURIComponent(query)}`);
      setManualStudents(payload.students || []);
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : '生徒を検索できませんでした。');
    }
  };

  const punchManual = async (studentId: string) => {
    try {
      const payload = await kioskJson<ScanResult>('/api/kiosk/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId }),
      });
      setManualOpen(false);
      await handleScanPayload(payload);
    } catch (manualError) {
      beep('err');
      showOverlay({ tone: 'red', message: manualError instanceof Error ? manualError.message : '手動打刻できませんでした。' });
    }
  };

  const overlayClass = overlay?.tone === 'green'
    ? 'bg-emerald-500'
    : overlay?.tone === 'blue'
      ? 'bg-sky-600'
      : overlay?.tone === 'yellow'
        ? 'bg-amber-400 text-slate-900'
        : 'bg-red-600';

  if (!ready) {
    return <main className="flex min-h-screen items-center justify-center bg-slate-100 text-slate-600">受付端末を確認しています...</main>;
  }

  if (!device) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-sky-50/60 to-slate-100 p-4 text-slate-900">
        <form
          className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm"
          onSubmit={(event) => {
            event.preventDefault();
            void register();
          }}
        >
          <h1 className="text-xl font-black">受付端末トークン入力</h1>
          {error && <p className="rounded-2xl bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
          <input value={tokenInput} onChange={(event) => setTokenInput(event.target.value)} className="w-full rounded-2xl border border-slate-200 p-3 font-mono text-sm" placeholder="ylog_kiosk_..." />
          <button type="submit" className="w-full rounded-2xl bg-sky-600 py-3 text-sm font-black text-white hover:bg-sky-700">登録する</button>
        </form>
      </main>
    );
  }

  return (
    <main className="relative min-h-screen bg-gradient-to-br from-slate-100 via-sky-50/60 to-slate-100 text-slate-900 lg:h-screen lg:overflow-hidden">
      <header className="flex items-center justify-between gap-4 border-b border-slate-200/90 bg-white px-4 py-3 shadow-sm lg:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <img src="/logo.png" alt="Y Log" className="h-10 w-10 shrink-0 rounded-xl object-contain" />
          <div className="min-w-0">
            <p className="truncate text-sm font-black text-slate-900">{device.branch_id} / {device.device_name}</p>
            <p className="mt-1 inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-black text-emerald-700">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              受付中
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 pr-1">
          <button type="button" onClick={() => { setManualOpen(true); void searchManual(''); }} className="shrink-0 whitespace-nowrap rounded-2xl bg-sky-600 px-4 py-2 text-xs font-black text-white hover:bg-sky-700">
            手動打刻
          </button>
          <button type="button" onClick={() => { void logoutDevice(); }} className="shrink-0 whitespace-nowrap rounded-2xl border border-slate-300 bg-white px-4 py-2 text-xs font-black text-slate-600 hover:bg-slate-50">
            端末解除
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 px-4 py-4 lg:h-[calc(100vh-4.5rem)] lg:grid-cols-[1.45fr_0.9fr] lg:gap-5 lg:px-5">
        <section className="flex min-h-0 flex-col rounded-2xl border border-slate-200/90 bg-white p-3 shadow-sm lg:p-4">
          <div className="relative min-h-[280px] flex-1 overflow-hidden rounded-xl bg-slate-900">
            {!started && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900 p-6">
                <button type="button" onClick={() => { void startReception(); }} className="rounded-[2rem] bg-emerald-500 px-10 py-8 text-3xl font-black text-white shadow-2xl hover:bg-emerald-600">
                  受付を開始する
                </button>
              </div>
            )}
            <video
              ref={videoRef}
              playsInline
              muted
              className={`h-[42vh] w-full bg-slate-900 object-cover lg:h-full ${facing === 'front' && !cameraId ? 'scale-x-[-1]' : ''}`}
            />
            {started && (
              <div className="pointer-events-none absolute inset-0">
                <span className="absolute left-4 top-4 h-10 w-10 border-l-4 border-t-4 border-sky-200" />
                <span className="absolute right-4 top-4 h-10 w-10 border-r-4 border-t-4 border-sky-200" />
                <span className="absolute bottom-16 left-4 h-10 w-10 border-b-4 border-l-4 border-white" />
                <span className="absolute bottom-16 right-4 h-10 w-10 border-b-4 border-r-4 border-white" />
                <span className="absolute left-8 right-8 top-1/2 h-px bg-sky-200/70" />
                <p className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-slate-900/70 px-4 py-1 text-[11px] font-black text-white">
                  QRコードを枠内にかざしてください
                </p>
              </div>
            )}
          </div>
          <canvas ref={canvasRef} className="hidden" />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => { void switchFacing(); }} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-black text-slate-700 hover:bg-slate-100">
              カメラ切替（前面 / 背面）
            </button>
            {cameras.length > 1 && (
              <select value={cameraId} onChange={(event) => { void chooseCamera(event.target.value); }} className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-800">
                <option value="">自動選択</option>
                {cameras.map((camera) => (
                  <option key={camera.deviceId} value={camera.deviceId}>{camera.label}</option>
                ))}
              </select>
            )}
            <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-black text-slate-600">3分以内の連続スキャンは自動防止</span>
          </div>
        </section>

        <section className="flex min-h-0 flex-col gap-4">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 text-center shadow-sm">
            <p className="text-5xl font-black tracking-tight text-slate-900 tabular-nums lg:text-6xl">
              {clock.hour}:{clock.minute}<span className="ml-1 text-2xl text-sky-600">:{clock.second}</span>
            </p>
            <p className="mt-2 text-sm font-bold text-slate-500">{clock.dateLabel}</p>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-black text-slate-900">本日の受付</p>
              <button type="button" onClick={() => { void loadToday(false); }} className="rounded-xl border border-slate-200 px-3 py-1 text-[11px] font-black text-slate-600 hover:bg-slate-50">
                更新
              </button>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-emerald-50 px-2 py-4 text-center">
                <p className="text-[11px] font-black text-emerald-700">入室</p>
                <p className="mt-1 text-3xl font-black tabular-nums text-emerald-600">{today.summary.inCount}</p>
              </div>
              <div className="rounded-2xl bg-sky-50 px-2 py-4 text-center">
                <p className="text-[11px] font-black text-sky-700">退室</p>
                <p className="mt-1 text-3xl font-black tabular-nums text-sky-600">{today.summary.outCount}</p>
              </div>
              <div className="rounded-2xl bg-slate-100 px-2 py-4 text-center">
                <p className="text-[11px] font-black text-slate-600">人数</p>
                <p className="mt-1 text-3xl font-black tabular-nums text-slate-700">{today.summary.uniqueStudentCount}</p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
            <button type="button" onClick={() => { void openHistory(); }} className="w-full rounded-2xl bg-sky-600 py-4 text-sm font-black text-white hover:bg-sky-700">
              本日の履歴を見る
            </button>
            <p className="mt-2 text-center text-[11px] font-bold text-slate-500">押したときだけ表示・60秒で自動的に閉じます</p>
          </div>
        </section>
      </div>

      {error && <p className="mx-4 mb-4 rounded-2xl bg-red-600 p-3 text-center text-sm font-black text-white lg:mx-5">{error}</p>}
      {overlay && (
        <div className={`absolute inset-0 z-30 flex items-center justify-center p-6 text-center text-3xl font-black ${overlayClass}`}>
          {overlay.message}
        </div>
      )}

      {historyOpen && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeHistory();
          }}
        >
          <div className="flex max-h-[86vh] w-full max-w-lg flex-col rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-black text-slate-900">本日の受付履歴</p>
                <p className="mt-1 text-[11px] font-bold text-slate-500">あと {historyRemain} 秒で自動で閉じます</p>
              </div>
              <button type="button" onClick={() => closeHistory()} className="shrink-0 whitespace-nowrap rounded-xl border border-slate-200 px-3 py-1 text-xs font-black text-slate-600">
                閉じる
              </button>
            </div>
            <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
              {today.logs.length === 0 && <p className="py-10 text-center text-xs font-bold text-slate-500">本日の受付はまだありません</p>}
              {today.logs.map((item) => (
                <div key={item.id} className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800">
                  <div>
                    <p>{formatLogTime(item.scannedAt)} / {item.grade} / {item.studentName}</p>
                    <p className="text-[10px] font-bold text-slate-500">{item.deviceName || '手動打刻'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.isManual && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-800">手動</span>}
                    <span className={item.eventType === 'out' ? 'rounded-full bg-sky-600 px-2 py-0.5 text-[10px] font-black text-white' : 'rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-black text-white'}>
                      {item.eventType === 'out' ? '退室' : '入室'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {manualOpen && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 text-slate-800 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-black">手動打刻</p>
              <button type="button" onClick={() => setManualOpen(false)} className="text-xs font-black text-slate-600">閉じる</button>
            </div>
            <input value={manualQuery} onChange={(event) => { void searchManual(event.target.value); }} className="w-full rounded-2xl border border-slate-200 p-3 text-sm" placeholder="独自ID・氏名" />
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {manualStudents.map((student) => (
                <button key={student.id} type="button" onClick={() => { void punchManual(student.id); }} className="w-full rounded-2xl bg-slate-50 p-3 text-left text-xs font-black">
                  {student.name} / {student.id} / {student.grade}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
