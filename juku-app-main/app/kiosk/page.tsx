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

const CAMERA_STORE_KEY = 'ylog_kiosk_camera';
const SCAN_INTERVAL_MS = 180;
const OVERLAY_MS = 2500;
const CLIENT_DEBOUNCE_MS = 3000;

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

  const [device, setDevice] = useState<Device | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState('');
  const [clock, setClock] = useState('');
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [cameraId, setCameraId] = useState('');
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [manualStudents, setManualStudents] = useState<Array<{ id: string; name: string; grade: string }>>([]);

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

  const handleScanPayload = async (payload: ScanResult) => {
    if (payload.status === 'duplicate') {
      beep('dup');
      showOverlay({ tone: 'yellow', message: '連続スキャンです（少し待ってからかざしてください）' });
      return;
    }
    if (payload.status === 'recorded' && payload.event_type === 'out') {
      beep('ok');
      showOverlay({ tone: 'blue', message: `${payload.student_name || '生徒'}さん 退室しました` });
      return;
    }
    if (payload.status === 'recorded') {
      beep('ok');
      const extra = Number(payload.awarded_points || 0) > 0 ? '（+2pt）' : '（本日の出席pt付与済み）';
      showOverlay({ tone: 'green', message: `${payload.student_name || '生徒'}さん 入室しました${extra}` });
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
    void kioskJson<{ device: Device }>('/api/kiosk/me')
      .then((payload) => setDevice(payload.device))
      .catch(() => setDevice(null))
      .finally(() => setReady(true));
    const timer = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      stopCamera();
      void wakeLockRef.current?.release();
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem(CAMERA_STORE_KEY, JSON.stringify({ facing, cameraId }));
  }, [facing, cameraId]);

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
      await startCamera();
      setStarted(true);
    } catch (startError) {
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
    stopCamera();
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
    return <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white">受付端末を確認しています...</main>;
  }

  if (!device) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-800">
        <form
          className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6"
          onSubmit={(event) => {
            event.preventDefault();
            void register();
          }}
        >
          <h1 className="text-xl font-black">受付端末トークン入力</h1>
          {error && <p className="rounded-2xl bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
          <input value={tokenInput} onChange={(event) => setTokenInput(event.target.value)} className="w-full rounded-2xl border border-slate-200 p-3 font-mono text-sm" placeholder="ylog_kiosk_..." />
          <button type="submit" className="w-full rounded-2xl bg-sky-600 py-3 text-sm font-black text-white">登録する</button>
        </form>
      </main>
    );
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-slate-950 text-white">
      <div className="absolute left-3 top-3 z-20 text-[11px] font-bold text-white/80">
        <p>{device.branch_id} / {device.device_name}</p>
        <p>{clock}</p>
      </div>
      <div className="absolute right-3 top-3 z-20 flex flex-col items-end gap-2">
        <button type="button" onClick={() => { setManualOpen(true); void searchManual(''); }} className="rounded-xl bg-white/15 px-3 py-1 text-[11px] font-black">手動打刻</button>
        <button type="button" onClick={() => { void logoutDevice(); }} className="text-[11px] font-bold text-white/70 underline">端末設定解除</button>
      </div>

      {!started ? (
        <div className="flex min-h-screen items-center justify-center p-6">
          <button type="button" onClick={() => { void startReception(); }} className="rounded-[2rem] bg-emerald-500 px-10 py-8 text-3xl font-black shadow-2xl">
            受付を開始する
          </button>
        </div>
      ) : (
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-4 pt-16">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`max-h-[70vh] w-full max-w-3xl rounded-3xl bg-black object-cover ${facing === 'front' && !cameraId ? 'scale-x-[-1]' : ''}`}
          />
          <canvas ref={canvasRef} className="hidden" />
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={() => { void switchFacing(); }} className="rounded-2xl bg-white/15 px-4 py-2 text-xs font-black">
              {facing === 'front' ? '背面カメラへ' : 'フロントカメラへ'}
            </button>
            {cameras.length > 1 && (
              <select value={cameraId} onChange={(event) => { void chooseCamera(event.target.value); }} className="rounded-2xl bg-white px-3 py-2 text-xs font-black text-slate-800">
                <option value="">自動選択</option>
                {cameras.map((camera) => (
                  <option key={camera.deviceId} value={camera.deviceId}>{camera.label}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      {error && <p className="absolute bottom-4 left-4 right-4 z-20 rounded-2xl bg-red-600 p-3 text-center text-sm font-black">{error}</p>}
      {overlay && (
        <div className={`absolute inset-0 z-30 flex items-center justify-center p-6 text-center text-3xl font-black ${overlayClass}`}>
          {overlay.message}
        </div>
      )}

      {manualOpen && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md space-y-3 rounded-3xl bg-white p-4 text-slate-800">
            <div className="flex items-center justify-between">
              <p className="text-sm font-black">手動打刻</p>
              <button type="button" onClick={() => setManualOpen(false)} className="text-xs font-black">閉じる</button>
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
