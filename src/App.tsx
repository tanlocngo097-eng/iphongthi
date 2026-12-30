import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ExamState } from './types/exam';
import { buildStudentPreviewHtml, buildTeacherPreviewHtml } from './lib/lookupPackage';
import {
  SYSTEM_NAME,
  clearPersistedState,
  loadPersistedState,
  persistState,
} from './lib/storage';
import { parseTimeToMinutes } from './lib/subjectRooms';
import { uid } from './lib/utils';
import { Step1Students } from './components/Step1Students';
import { Step2Config } from './components/Step2Config';
import { Step3ScheduleConfig } from './components/Step3ScheduleConfig';
import { StepFloorMap } from './components/StepFloorMap';
import { Step3AutoRules } from './components/Step3AutoRules';
import { Step4SecretSeating } from './components/Step4SecretSeating';
import { Step6ScheduleReview } from './components/Step6ScheduleReview';
import { Step5Export } from './components/Step5Export';
import { Step6DataSummary } from './components/Step6DataSummary';
import { PublicLookupView } from './components/PublicLookupView';
import {
  ConfirmModal,
  ToastStack,
  type ConfirmRequest,
  type ToastMessage,
  type ToastType,
} from './components/ToastAndModal';

type HashLookupRoute =
  | { mode: 'student' | 'teacher'; code: string }
  | null;

function parseHashLookupRoute(hashValue: string): HashLookupRoute {
  const cleaned = String(hashValue || '').trim();
  const match = cleaned.match(/^#\/(hs|gv)\/([^/?#]+)(?:[/?#].*)?$/i);
  if (!match) return null;
  const mode = match[1].toLowerCase() === 'hs' ? 'student' : 'teacher';
  try {
    return { mode, code: decodeURIComponent(match[2]).trim() };
  } catch {
    return { mode, code: match[2].trim() };
  }
}

const STEP_TITLES: Record<number, string> = {
  1: 'Nhập dữ liệu',
  2: 'Chọn môn thi',
  3: 'Phòng, ca & lịch thi',
  4: 'Sơ đồ phòng thi',
  5: 'Quy tắc chia phòng & ưu tiên',
  6: 'Sơ đồ phòng thi & chỗ ngồi (bí mật)',
  7: 'Tùy chỉnh lịch thi & ghi chú',
  8: 'Xuất biểu mẫu hành chính',
  9: 'Sinh link tra cứu',
};

function getMaxUnlockedStep(state: ExamState): number {
  const eligibleCount = state.students.filter((s) => !s.isExempt).length;
  if (eligibleCount === 0) return 1;

  const activeRoomsCount = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0).length;
  const hasPlans = (state.subjectRoomPlans?.length || 0) > 0;
  if (activeRoomsCount === 0 || !hasPlans) return 5;

  return 9;
}

export default function App() {
  const [hashRoute, setHashRoute] = useState<HashLookupRoute>(() =>
    typeof window !== 'undefined' ? parseHashLookupRoute(window.location.hash) : null
  );

  useEffect(() => {
    const handleHashChange = () => {
      setHashRoute(parseHashLookupRoute(window.location.hash));
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const lookupViewMode = useMemo<'none' | 'student' | 'teacher'>(() => {
    if (typeof window === 'undefined') return 'none';
    const v = new URLSearchParams(window.location.search).get('view');
    if (v === 'tra-cuu-gv') return 'teacher';
    if (v === 'tra-cuu-hs' || v === 'tra-cuu') return 'student';
    return 'none';
  }, []);
  const isStandaloneLookup = hashRoute !== null || lookupViewMode !== 'none';

  const [state, setState] = useState<ExamState>(() => {
    const loaded = loadPersistedState();
    const maxStep = getMaxUnlockedStep(loaded);
    if (loaded.currentStep > maxStep) {
      return { ...loaded, currentStep: maxStep };
    }
    return loaded;
  });
  const [saveLabel, setSaveLabel] = useState('Đã lưu tạm');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const latestStateRef = useRef<ExamState>(state);
  latestStateRef.current = state;

  const notify = useCallback((message: string, type: ToastType = 'info') => {
    const id = uid('toast');
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const quotaWarnedRef = useRef(false);

  // Lưu bền vững có debounce 250ms để thao tác với 1.000 HS mượt mà không lag
  useEffect(() => {
    if (isStandaloneLookup) return;
    const timer = window.setTimeout(() => {
      const res = persistState(state);
      if (res.ok) {
        quotaWarnedRef.current = false;
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        const ss = String(now.getSeconds()).padStart(2, '0');
        setSaveLabel(`Đã lưu ${hh}:${mm}:${ss}`);
      } else if (!quotaWarnedRef.current) {
        quotaWarnedRef.current = true;
        setSaveLabel('Bộ nhớ trình duyệt đầy');
        notify(
          'Không thể lưu thêm vào localStorage. Vui lòng xuất gói web tra cứu ở Bước 9 để sao lưu dữ liệu.',
          'error'
        );
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [state, notify, isStandaloneLookup]);

  // Đảm bảo lưu ngay khi người dùng đóng/tải lại tab
  useEffect(() => {
    if (isStandaloneLookup) return;
    const handleUnload = () => {
      persistState(latestStateRef.current);
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => window.removeEventListener('beforeunload', handleUnload);
  }, [isStandaloneLookup]);

  const updateState = useCallback((updater: (prev: ExamState) => ExamState) => {
    setState((prev) => updater(prev));
  }, []);

  const maxUnlocked = useMemo(() => getMaxUnlockedStep(state), [state]);

  // Điều hướng tuần tự: cho phép Quay lại bất kỳ lúc nào; chỉ tiến sang bước kế khi đủ điều kiện
  const goToStep = useCallback(
    (step: number, options?: { force?: boolean }) => {
      const clamped = Math.max(1, Math.min(9, step));
      setState((prev) => {
        const current = prev.currentStep;
        if (clamped < current) {
          return { ...prev, currentStep: clamped };
        }
        const unlocked = getMaxUnlockedStep(prev);
        if (options?.force) {
          return { ...prev, currentStep: clamped };
        }
        if (clamped > unlocked) {
          const msg =
            unlocked === 1
              ? 'Vui lòng nhập danh sách học sinh (hoặc nạp dữ liệu mẫu) trước khi sang bước tiếp theo.'
              : 'Vui lòng chạy tự động chia phòng & xếp lịch ở Bước 5 trước khi sang bước tiếp theo.';
          notify(msg, 'warning');
          return prev;
        }
        return { ...prev, currentStep: clamped };
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [notify]
  );

  const handleReset = () => {
    setConfirmRequest({
      title: 'Làm mới toàn bộ dữ liệu',
      message:
        'Xóa toàn bộ dữ liệu đã lưu tạm trên trình duyệt (học sinh, phòng thi, sơ đồ, giám thị) và bắt đầu lại từ đầu?',
      confirmLabel: 'Xóa & làm mới',
      danger: true,
      onConfirm: () => {
        setState(clearPersistedState());
        notify('Đã làm mới toàn bộ dữ liệu.', 'warning');
      },
    });
  };

  // Thống kê tối giản cho thanh tiến độ (không tạo tab nhảy cóc 1–5)
  const totalStudents = state.students.length;
  const eligibleStudents = useMemo(
    () => state.students.filter((s) => !s.isExempt).length,
    [state.students]
  );
  const activeRoomsCount = useMemo(
    () => state.rooms.filter((r) => (r.studentIds?.length || 0) > 0).length,
    [state.rooms]
  );
  const totalSubjectRoomLists = useMemo(() => {
    const plans = state.subjectRoomPlans || [];
    if (plans.length > 0) {
      return plans.reduce(
        (sum, plan) =>
          sum + (plan.rooms || []).filter((rm) => (rm.studentIds?.length || 0) > 0).length,
        0
      );
    }
    return activeRoomsCount;
  }, [state.subjectRoomPlans, activeRoomsCount]);
  const peakPhysicalRoomsPerShift = useMemo(() => {
    const entries = state.autoSchedule || [];
    if (entries.length > 0) {
      const byShift = new Map<string, Array<{ start: number; end: number; rooms: number }>>();
      entries.forEach((e) => {
        const key = `${e.date}__${e.period}`;
        const start = parseTimeToMinutes(e.startTime);
        const end = parseTimeToMinutes(e.endTime);
        const rooms = Number(e.roomCount) || 0;
        if (!byShift.has(key)) byShift.set(key, []);
        byShift.get(key)!.push({
          start: start ?? 0,
          end:
            end !== null && start !== null && end > start
              ? end
              : (start ?? 0) + (e.durationMin || 45),
          rooms,
        });
      });

      let peak = 0;
      byShift.forEach((intervals) => {
        const events: Array<{ t: number; delta: number }> = [];
        intervals.forEach((iv) => {
          events.push({ t: iv.start, delta: iv.rooms });
          events.push({ t: iv.end, delta: -iv.rooms });
        });
        events.sort((a, b) => (a.t !== b.t ? a.t - b.t : a.delta - b.delta));
        let cur = 0;
        events.forEach((ev) => {
          cur += ev.delta;
          if (cur > peak) peak = cur;
        });
      });
      if (peak > 0) return peak;
    }

    const plans = state.subjectRoomPlans || [];
    if (plans.length > 0) {
      return Math.max(0, ...plans.map((p) => (p.rooms || []).length));
    }
    return activeRoomsCount;
  }, [state.autoSchedule, state.subjectRoomPlans, activeRoomsCount]);
  const progressPct = Math.round((state.currentStep / 9) * 100);
  const currentStepTitle = STEP_TITLES[state.currentStep] || STEP_TITLES[1];

  const standaloneLookupHtml = useMemo(() => {
    if (lookupViewMode === 'teacher') return buildTeacherPreviewHtml(state);
    if (lookupViewMode === 'student') return buildStudentPreviewHtml(state);
    return '';
  }, [lookupViewMode, state]);

  // Chế độ link tra cứu công khai qua hash routing (#/hs/:code và #/gv/:code) đọc từ Supabase
  if (hashRoute) {
    return <PublicLookupView mode={hashRoute.mode} code={hashRoute.code} />;
  }

  // Chế độ 2 link tra cứu độc lập cũ (?view=tra-cuu-hs và ?view=tra-cuu-gv)
  if (lookupViewMode !== 'none') {
    return (
      <iframe
        title={
          lookupViewMode === 'teacher'
            ? 'Tra cứu lịch coi thi giáo viên - iPhongThi'
            : 'Tra cứu phòng thi học sinh - iPhongThi'
        }
        srcDoc={standaloneLookupHtml}
        className="h-screen w-screen border-0 bg-white"
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Header trắng tối giản: chỉ giữ tên thương hiệu chữ và nút Làm mới */}
      <header className="app-header no-print">
        <div className="app-header-inner">
          <div className="app-brand">
            <h1 className="app-brand-title">iPhongThi</h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="btn btn-header btn-header-danger"
              title="Xóa toàn bộ dữ liệu để bắt đầu mới"
            >
              Làm mới
            </button>
          </div>
        </div>
      </header>

      {/* Main Content — Wizard khóa tuần tự, bố cục 1 cột dọc thoáng mắt */}
      <main className="app-main no-print">
        {/* Khối tiêu đề chính & chỉ báo tiến độ tối giản (không nhảy cóc 1–5) */}
        <section aria-label="Tiến độ thực hiện" className="step-hero">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[var(--text-soft)] tabular-nums">
                Bước {state.currentStep} / 9 · {saveLabel}
              </p>
              <h2 className="step-hero-title mt-1">{currentStepTitle}</h2>
              <p className="step-hero-meta tabular-nums">
                {totalStudents} học sinh
                {eligibleStudents !== totalStudents ? ` (${eligibleStudents} dự thi)` : ''}
                {' · '}
                {totalSubjectRoomLists} danh sách phòng thi &amp; sơ đồ chỗ ngồi
                {totalSubjectRoomLists > 0 && peakPhysicalRoomsPerShift > 0
                  ? ` (${peakPhysicalRoomsPerShift} phòng/ca)`
                  : ''}
                {' · '}
                {state.proctors.length} giáo viên coi thi
                {' · '}
                Đã mở khóa tới bước {maxUnlocked}
              </p>
            </div>
          </div>
          <div className="wizard-progress-track" aria-hidden="true">
            <div className="wizard-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </section>

        <div className="flex flex-col gap-5">
          {state.currentStep === 1 && (
            <Step1Students
              state={state}
              updateState={updateState}
              onNotify={notify}
              onConfirm={setConfirmRequest}
              onGoStep={goToStep}
            />
          )}
          {state.currentStep === 2 && (
            <Step2Config
              state={state}
              updateState={updateState}
              onNotify={notify}
              onGoStep={goToStep}
            />
          )}
          {state.currentStep === 3 && (
            <Step3ScheduleConfig
              state={state}
              updateState={updateState}
              onNotify={notify}
              onGoStep={goToStep}
            />
          )}
          {state.currentStep === 4 && (
            <StepFloorMap
              state={state}
              updateState={updateState}
              onNotify={notify}
              onGoStep={goToStep}
            />
          )}
          {state.currentStep === 5 && (
            <Step3AutoRules
              state={state}
              updateState={updateState}
              onNotify={notify}
              onGoStep={goToStep}
            />
          )}
          {state.currentStep === 6 && (
            <Step4SecretSeating
              state={state}
              updateState={updateState}
              onNotify={notify}
              onGoStep={goToStep}
            />
          )}
          {state.currentStep === 7 && (
            <Step6ScheduleReview
              state={state}
              updateState={updateState}
              onGoStep={goToStep}
            />
          )}
          {state.currentStep === 8 && (
            <Step5Export
              state={state}
              updateState={updateState}
              onNotify={notify}
              onGoStep={goToStep}
            />
          )}
          {state.currentStep === 9 && (
            <Step6DataSummary
              state={state}
              onNotify={notify}
              onGoStep={goToStep}
            />
          )}
        </div>
      </main>

      {/* Footer chuẩn tên hệ thống */}
      <footer className="app-footer no-print">
        <div className="app-footer-inner">
          <span>{SYSTEM_NAME}</span>
          <span>Excel (.xlsx/.csv) · Word (.doc) · PDF (.pdf) · Web tra cứu (.zip)</span>
        </div>
      </footer>

      {/* Confirm modal & Toast stack */}
      <ConfirmModal request={confirmRequest} onClose={() => setConfirmRequest(null)} />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {/* Vùng in ấn chuẩn khổ A4/A3 (chỉ hiện khi gọi window.print()) */}
      <div id="print-area" className="print-only" />
    </div>
  );
}
