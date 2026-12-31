'use client';

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import ExamPlanCard from '@/components/exams/ExamPlanCard';
import {
  buildPlanEvents,
  calendarMonthRange,
  countEventsBeforeExamJanuary,
  examOverlapDates,
  monthMatrix,
  type PlanCalendarEvent,
} from '@/lib/examPlanCalendar';
import { mutateExamApi } from '@/lib/examClient';
import { ALERT_THEME, CALENDAR_BAR_THEME, EXAM_UI } from '@/lib/examTheme';
import { getDefaultExamYear, type StudentExamPlanView } from '@/lib/examTypes';
import type { ExamUniversityDetailFocus } from '@/components/ExamUniversityDetail';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const AUTO_SCROLL_EDGE = 72;
const AUTO_SCROLL_STEP = 14;

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const next = new Date(year, month - 1 + delta, 1);
  return { year: next.getFullYear(), month: next.getMonth() + 1 };
}

function sortPlans(plans: StudentExamPlanView[]): StudentExamPlanView[] {
  return [...plans].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const created = a.created_at.localeCompare(b.created_at);
    if (created !== 0) return created;
    return a.id.localeCompare(b.id);
  });
}

function withSequentialPriorities(plans: StudentExamPlanView[]): StudentExamPlanView[] {
  return plans.map((plan, index) => (plan.priority === index + 1 ? plan : { ...plan, priority: index + 1 }));
}

function movePlan(plans: StudentExamPlanView[], planId: string, toIndex: number): StudentExamPlanView[] {
  const from = plans.findIndex((plan) => plan.id === planId);
  if (from < 0) return plans;
  const next = [...plans];
  const [item] = next.splice(from, 1);
  next.splice(Math.min(Math.max(toIndex, 0), next.length), 0, item);
  return withSequentialPriorities(next);
}

export default function ExamMyCalendar({
  plans,
  initialMonth,
  onChanged,
  onDeleted,
  onPlansSync,
  onOpenExamDetail,
  studentId = '',
  wide = false,
}: {
  plans: StudentExamPlanView[];
  initialMonth?: string;
  onChanged: (plan: StudentExamPlanView) => void;
  onDeleted: (planId: string, nextPlans?: StudentExamPlanView[]) => void;
  onPlansSync: (plans: StudentExamPlanView[]) => void;
  onOpenExamDetail: (universityId: string, focus: ExamUniversityDetailFocus) => void;
  studentId?: string;
  wide?: boolean;
}) {
  const examYear = getDefaultExamYear();
  const sortedPlans = useMemo(() => sortPlans(plans), [plans]);
  const [draftPlans, setDraftPlans] = useState<StudentExamPlanView[] | null>(null);
  const visiblePlans = draftPlans || sortedPlans;
  const events = useMemo(() => buildPlanEvents(visiblePlans), [visiblePlans]);
  const overlapDates = useMemo(() => examOverlapDates(events), [events]);
  const baseMonths = useMemo(() => calendarMonthRange(examYear), [examYear]);
  const priorCount = useMemo(() => countEventsBeforeExamJanuary(events, examYear), [events, examYear]);
  const [extraBefore, setExtraBefore] = useState(0);
  const [selected, setSelected] = useState<PlanCalendarEvent | null>(null);
  const [draggingId, setDraggingId] = useState('');
  const [reorderError, setReorderError] = useState('');
  const dragRef = useRef<{
    id: string;
    pointerId: number;
    startPlans: StudentExamPlanView[];
    currentPlans: StudentExamPlanView[];
  } | null>(null);
  const pointerYRef = useRef(0);
  const autoScrollRef = useRef<number | null>(null);
  const dragListenersRef = useRef<{
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
  } | null>(null);

  const months = useMemo(() => {
    const first = baseMonths[0];
    const list = [...baseMonths];
    for (let i = extraBefore; i > 0; i -= 1) {
      const prev = shiftMonth(first.year, first.month, -i);
      list.unshift(prev);
    }
    return list;
  }, [baseMonths, extraBefore]);

  useEffect(() => {
    if (!initialMonth) return;
    const node = document.getElementById(`exam-month-${initialMonth}`);
    if (node) node.scrollIntoView({ block: 'start' });
  }, [initialMonth, months]);

  useEffect(() => {
    if (draggingId) return;
    setDraftPlans(null);
  }, [plans, draggingId]);

  useEffect(() => () => {
    if (autoScrollRef.current != null) window.cancelAnimationFrame(autoScrollRef.current);
    detachDragListeners();
  }, []);

  const persistOrder = async (nextPlans: StudentExamPlanView[], previousPlans: StudentExamPlanView[]) => {
    const orderedIds = nextPlans.map((plan) => plan.id);
    const previousIds = previousPlans.map((plan) => plan.id);
    if (orderedIds.join('|') === previousIds.join('|')) {
      setDraftPlans(null);
      return;
    }
    setReorderError('');
    setDraftPlans(withSequentialPriorities(nextPlans));
    onPlansSync(withSequentialPriorities(nextPlans));
    try {
      const payload = await mutateExamApi<{ plans: StudentExamPlanView[] }>(
        '/api/exams/plans/reorder',
        'PATCH',
        studentId ? { orderedIds, student_id: studentId } : { orderedIds },
      );
      if (Array.isArray(payload.plans)) {
        setDraftPlans(null);
        onPlansSync(payload.plans);
      }
    } catch (error) {
      setDraftPlans(null);
      onPlansSync(previousPlans);
      setReorderError(error instanceof Error ? error.message : '志望順位を保存できませんでした。');
    }
  };

  const stopAutoScroll = () => {
    if (autoScrollRef.current != null) {
      window.cancelAnimationFrame(autoScrollRef.current);
      autoScrollRef.current = null;
    }
  };

  const tickAutoScroll = () => {
    const y = pointerYRef.current;
    if (y < AUTO_SCROLL_EDGE) window.scrollBy(0, -AUTO_SCROLL_STEP);
    else if (y > window.innerHeight - AUTO_SCROLL_EDGE) window.scrollBy(0, AUTO_SCROLL_STEP);
    autoScrollRef.current = window.requestAnimationFrame(tickAutoScroll);
  };

  const updateDragOrder = (clientY: number) => {
    const drag = dragRef.current;
    if (!drag) return;
    const cards = drag.currentPlans
      .map((plan) => document.querySelector<HTMLElement>(`[data-plan-card-id="${plan.id}"]`))
      .filter((node): node is HTMLElement => Boolean(node));
    if (cards.length !== drag.currentPlans.length) return;
    let nextIndex = cards.length - 1;
    for (let index = 0; index < cards.length; index += 1) {
      const rect = cards[index].getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        nextIndex = index;
        break;
      }
    }
    const currentIndex = drag.currentPlans.findIndex((plan) => plan.id === drag.id);
    if (currentIndex < 0 || currentIndex === nextIndex) return;
    const nextPlans = movePlan(drag.currentPlans, drag.id, nextIndex);
    drag.currentPlans = nextPlans;
    setDraftPlans(nextPlans);
  };

  const detachDragListeners = () => {
    const listeners = dragListenersRef.current;
    if (!listeners) return;
    window.removeEventListener('pointermove', listeners.move);
    window.removeEventListener('pointerup', listeners.up);
    window.removeEventListener('pointercancel', listeners.up);
    dragListenersRef.current = null;
  };

  const finishDrag = () => {
    const drag = dragRef.current;
    stopAutoScroll();
    detachDragListeners();
    dragRef.current = null;
    setDraggingId('');
    if (!drag) return;
    void persistOrder(drag.currentPlans, drag.startPlans);
  };

  const onDragHandlePointerDown = (planId: string, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is unavailable for some synthetic or interrupted pointer streams.
    }
    const startPlans = visiblePlans;
    dragRef.current = {
      id: planId,
      pointerId: event.pointerId,
      startPlans,
      currentPlans: startPlans,
    };
    pointerYRef.current = event.clientY;
    setDraggingId(planId);
    setReorderError('');
    stopAutoScroll();
    autoScrollRef.current = window.requestAnimationFrame(tickAutoScroll);
    detachDragListeners();
    const onMove = (moveEvent: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || moveEvent.pointerId !== drag.pointerId) return;
      pointerYRef.current = moveEvent.clientY;
      updateDragOrder(moveEvent.clientY);
    };
    const onUp = (upEvent: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || upEvent.pointerId !== drag.pointerId) return;
      finishDrag();
    };
    dragListenersRef.current = { move: onMove, up: onUp };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const openDetail = (event: PlanCalendarEvent) => {
    setSelected(null);
    onOpenExamDetail(event.universityId, {
      selection: event.selectionType,
      examId: event.examId,
      detailTab: 'subjects',
    });
  };

  return (
    <div className="space-y-3">
      <section className="space-y-2">
        <div className="flex items-end justify-between gap-2 px-1">
          <h3 className="text-xs font-black text-slate-500">登録中の受験校</h3>
          {visiblePlans.length > 1 && (
            <p className="print:hidden text-[10px] font-bold text-slate-400">左端をつかんで並び替え</p>
          )}
        </div>
        {reorderError && (
          <div className={`${ALERT_THEME.dangerWarning.container} p-3 text-xs font-bold`}>{reorderError}</div>
        )}
        {visiblePlans.length === 0 && (
          <p className="py-4 text-center text-xs font-bold text-slate-500">大学詳細から方式を追加してください。</p>
        )}
        <div className="space-y-2">
          {visiblePlans.map((plan, index) => (
            <ExamPlanCard
              key={plan.id}
              plan={plan}
              displayPriority={index + 1}
              planCount={visiblePlans.length}
              dragging={draggingId === plan.id}
              studentId={studentId}
              onChanged={onChanged}
              onDeleted={onDeleted}
              onPlansSync={onPlansSync}
              onPriorityChange={(priority) => {
                const previousPlans = visiblePlans;
                const nextPlans = movePlan(previousPlans, plan.id, priority - 1);
                void persistOrder(nextPlans, previousPlans);
              }}
              onDragHandlePointerDown={(event) => onDragHandlePointerDown(plan.id, event)}
            />
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-1">
        {Object.values(CALENDAR_BAR_THEME).map((theme) => (
          <span key={theme.label} className={`rounded px-1.5 py-0.5 text-[10px] font-bold leading-tight ${theme.bar}`}>
            {theme.label}
          </span>
        ))}
      </div>

      <div className="flex items-center justify-start px-1 print:hidden">
        <button
          type="button"
          onClick={() => setExtraBefore((count) => count + 1)}
          className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-black text-slate-600"
        >
          {priorCount > 0 ? `前の月を追加（12月以前 ${priorCount}件）` : '前の月を追加'}
        </button>
      </div>

      {months.map((item) => {
        const weeks = monthMatrix(item.year, item.month);
        return (
          <section key={monthKey(item.year, item.month)} id={`exam-month-${monthKey(item.year, item.month)}`} className={`${EXAM_UI.card} p-2 print:break-inside-avoid`}>
            <p className="mb-2 text-center text-sm font-black text-slate-900">{item.year}年{item.month}月</p>
            <div className="grid grid-cols-7 gap-px text-center text-[10px] font-bold text-slate-400">
              {WEEKDAYS.map((day) => <span key={day}>{day}</span>)}
            </div>
            <div className="mt-1 space-y-px">
              {weeks.map((week, weekIndex) => (
                <div key={weekIndex} className="exam-print-avoid-break grid grid-cols-7 items-stretch gap-px print:break-inside-avoid">
                  {week.map((date, dayIndex) => {
                    const dayEvents = date ? events.filter((event) => event.date === date) : [];
                    const overlap = Boolean(date && overlapDates.has(date));
                    return (
                      <div key={`${weekIndex}-${dayIndex}`} className={wide ? 'min-h-[72px] min-w-0 rounded-md bg-slate-50 px-1 py-1' : 'min-h-[44px] min-w-0 rounded-md bg-slate-50 px-0.5 py-1'}>
                        {date && (
                          overlap ? (
                            <p className="mx-auto flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[9px] font-black text-white">
                              {Number(date.slice(8, 10))}
                            </p>
                          ) : (
                            <p className="text-center text-[10px] font-bold text-slate-600">{Number(date.slice(8, 10))}</p>
                          )
                        )}
                        <div className="mt-0.5 space-y-0.5">
                          {dayEvents.map((event) => (
                            <button
                              key={event.id}
                              type="button"
                              onClick={() => setSelected(event)}
                              className={wide
                                ? `block w-full rounded-sm px-1 py-0.5 text-left text-xs font-black leading-tight tracking-tighter whitespace-nowrap ${CALENDAR_BAR_THEME[event.barKind].bar}`
                                : `block w-full rounded-sm px-0.5 py-0.5 text-left text-[10px] font-black leading-tight tracking-tighter whitespace-nowrap ${CALENDAR_BAR_THEME[event.barKind].bar}`}
                            >
                              {event.shortLabel}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {selected && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/40 px-3 pb-20">
          <button type="button" aria-label="閉じる" className="absolute inset-0" onClick={() => setSelected(null)} />
          <div className={wide ? `${EXAM_UI.card} relative z-10 w-full max-w-xl space-y-2 p-4` : `${EXAM_UI.card} relative z-10 w-full max-w-md space-y-2 p-4`}>
            <span className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold ${CALENDAR_BAR_THEME[selected.barKind].bar}`}>
              {selected.label}
            </span>
            <p className="text-sm font-black text-slate-900">{selected.date}</p>
            <p className="text-xs font-bold leading-relaxed text-slate-700">
              {selected.universityName} / {selected.faculty}
              {selected.department ? ` / ${selected.department}` : ''} / {selected.methodName}
            </p>
            {selected.custom && (
              <p className="text-[11px] font-bold text-amber-800">カスタム日程で上書きしています。</p>
            )}
            <button
              type="button"
              onClick={() => openDetail(selected)}
              className="w-full rounded-xl bg-slate-900 px-3 py-2 text-xs font-black text-white"
            >
              この試験の詳細を見る →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
