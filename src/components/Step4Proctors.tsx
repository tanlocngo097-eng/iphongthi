import { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ExamSession, ExamState, Proctor, SessionPeriod } from '../types/exam';
import {
  analyzeProctorAssignments,
  autoAssignProctors,
  getRoomsForSession,
} from '../lib/proctorEngine';
import { getSampleProctors } from '../lib/sampleData';
import {
  computeDurationMinutes,
  computeEndTime,
  createDefaultSessions,
  createSessionsFromSubjects,
  formatSessionLabel,
  getTickedSubjectsFromState,
} from '../lib/storage';
import {
  normalizeSpaces,
  parseClassList,
  parsePastedTable,
  readSpreadsheetFile,
  sanitizeProctorName,
  stripAccents,
  uid,
} from '../lib/utils';
import { AutoSchedulePanel } from './AutoSchedulePanel';
import { Modal, type ConfirmRequest } from './ToastAndModal';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onConfirm: (req: ConfirmRequest) => void;
  onGoStep: (step: number) => void;
}

export function Step4Proctors({
  state,
  updateState,
  onNotify,
  onConfirm,
  onGoStep,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);

  const [gvModalOpen, setGvModalOpen] = useState(false);
  const [editingGv, setEditingGv] = useState<Proctor | null>(null);
  const [gvDraft, setGvDraft] = useState({
    fullName: '',
    teachingClassesText: '',
    maxSessions: 0,
  });

  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteMode, setPasteMode] = useState<'append' | 'replace'>('append');
  const [assignView, setAssignView] = useState<'cards' | 'table'>('cards');
  const [selectedSessId, setSelectedSessId] = useState<string>(
    () => state.proctorConfig.sessions[0]?.id || ''
  );

  const activeRooms = useMemo(
    () => state.rooms.filter((r) => (r.studentIds?.length || 0) > 0),
    [state.rooms]
  );
  const tickedSubjects = useMemo(() => getTickedSubjectsFromState(state), [state]);
  const availableCombos = useMemo(() => {
    const set = new Set<string>();
    activeRooms.forEach((r) => {
      if (r.comboLabel) set.add(r.comboLabel);
    });
    tickedSubjects.forEach((sub) => set.add(sub));
    state.subjectCombos.forEach((cb) => set.add(cb));
    return [...set];
  }, [activeRooms, tickedSubjects, state.subjectCombos]);

  const perRoom: 1 | 2 = state.proctorConfig.proctorsPerRoom === 1 ? 1 : 2;
  const sessions = state.proctorConfig.sessions;

  const sessionAllowedIds = useMemo(
    () =>
      sessions.map(
        (sess) => new Set(getRoomsForSession(activeRooms, sess.comboFilter).map((r) => r.id))
      ),
    [sessions, activeRooms]
  );

  const analysis = useMemo(() => analyzeProctorAssignments(state), [state]);
  const totalSlots = useMemo(
    () =>
      sessions.reduce(
        (sum, sess) => sum + getRoomsForSession(activeRooms, sess.comboFilter).length * perRoom,
        0
      ),
    [sessions, activeRooms, perRoom]
  );
  const filledSlots = Object.values(analysis.stats).reduce((sum, st) => sum + st.total, 0);

  const updateSessionField = (sessId: string, patch: Partial<ExamSession>) => {
    updateState((prev) => ({
      ...prev,
      proctorConfig: {
        ...prev.proctorConfig,
        sessions: prev.proctorConfig.sessions.map((x) => {
          if (x.id !== sessId) return x;
          const next: ExamSession = { ...x, ...patch };
          if ('endTime' in patch && patch.endTime !== undefined) {
            const diff = computeDurationMinutes(next.startTime, patch.endTime);
            if (diff !== null && diff > 0) {
              next.durationMin = diff;
            }
          } else if ('startTime' in patch || 'durationMin' in patch) {
            next.endTime = computeEndTime(next.startTime, next.durationMin);
          } else if (!next.endTime) {
            next.endTime = computeEndTime(next.startTime, next.durationMin);
          }
          next.name = formatSessionLabel(next);
          return next;
        }),
      },
    }));
  };

  const handleAutoAssign = () => {
    if (!activeRooms.length) {
      onNotify('Chưa có phòng thi nào được chia (vui lòng hoàn thành Bước 2).', 'warning');
      return;
    }
    if (!state.proctors.length) {
      onNotify('Chưa có danh sách giáo viên coi thi. Hãy thêm, nhập file hoặc nạp GV mẫu.', 'warning');
      return;
    }
    const res = autoAssignProctors(state);
    updateState((prev) => ({ ...prev, assignments: res.assignments }));

    if (res.emptySlots > 0) {
      onNotify(
        `Đã phân công xong nhưng thiếu GV cho ${res.emptySlots} vị trí (cần tối thiểu ${activeRooms.length * perRoom} GV/ca).`,
        'warning'
      );
    } else if (res.classOverlapCount > 0) {
      onNotify(
        `Đã phân công cân bằng ca. Lưu ý tham khảo: ${res.classOverlapCount} vị trí có lớp GV đang dạy/CN do phòng trộn nhiều lớp.`,
        'info'
      );
    } else if (res.overMaxCount > 0) {
      onNotify(
        `Đã phân công tự động tránh trùng lớp (${res.overMaxCount} vị trí vượt định mức số ca tối đa).`,
        'info'
      );
    } else {
      onNotify(
        'Đã phân công tự động thành công: không trùng ca, không trùng lớp dạy/CN và đã cân bằng số ca.',
        'success'
      );
    }
  };

  const handleLoadSampleProctors = () => {
    const doLoad = () => {
      updateState((prev) => ({
        ...prev,
        proctors: getSampleProctors(),
        assignments: {},
      }));
      onNotify('Đã nạp 90 giáo viên coi thi mẫu.', 'success');
    };
    if (state.proctors.length > 0) {
      onConfirm({
        title: 'Nạp danh sách giáo viên mẫu',
        message: 'Thay thế danh sách giáo viên hiện tại bằng 90 giáo viên mẫu?',
        confirmLabel: 'Thay thế',
        onConfirm: doLoad,
      });
    } else {
      doLoad();
    }
  };

  const parseProctorRows = (rows: unknown[][]): Proctor[] => {
    const list: Proctor[] = [];
    rows.forEach((r, idx) => {
      if (!r || !r.length) return;
      const col0 = normalizeSpaces(r[0]);
      const col1 = normalizeSpaces(r[1]);
      // Nếu dòng đầu là tiêu đề thì bỏ qua
      const norm0 = stripAccents(col0);
      if (
        idx === 0 &&
        (norm0 === 'stt' ||
          norm0.includes('ho ten') ||
          norm0.includes('ho va ten') ||
          norm0.includes('giao vien'))
      ) {
        return;
      }
      // Hỗ trợ file có cột STT đứng đầu (cột 0 toàn số, cột 1 là tên GV)
      const hasStt = /^\d+$/.test(col0) && col1.length > 1;
      const rawName = hasStt ? col1 : col0;
      const cleanName = sanitizeProctorName(rawName);
      if (!cleanName) return;
      const classCell = hasStt ? String(r[2] ?? '') : String(r[1] ?? '');
      const maxCell = hasStt ? String(r[3] ?? '') : String(r[2] ?? '');
      list.push({
        id: uid('gv'),
        fullName: cleanName,
        teachingClasses: parseClassList(classCell),
        maxSessions: Math.max(0, Number.parseInt(maxCell, 10) || 0),
      });
    });
    return list;
  };

  const handleImportProctorFile = async (file: File) => {
    try {
      const wb = await readSpreadsheetFile(file);
      const rows = wb.sheets[wb.sheetNames[0]] || [];
      const list = parseProctorRows(rows);
      if (!list.length) {
        onNotify('Không tìm thấy dòng giáo viên hợp lệ trong file.', 'warning');
        return;
      }
      updateState((prev) => ({
        ...prev,
        proctors: prev.proctors.concat(list),
      }));
      onNotify(`Đã nhập ${list.length} giáo viên coi thi (dữ liệu tách riêng khỏi HS).`, 'success');
    } catch (err) {
      onNotify(
        `Lỗi đọc file giáo viên: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  };

  const handleConfirmPasteProctors = () => {
    const rows = parsePastedTable(pasteText);
    const list = parseProctorRows(rows);
    if (!list.length) {
      onNotify('Không tìm thấy dòng giáo viên hợp lệ.', 'warning');
      return;
    }
    updateState((prev) => ({
      ...prev,
      proctors: pasteMode === 'replace' ? list : prev.proctors.concat(list),
      assignments: pasteMode === 'replace' ? {} : prev.assignments,
    }));
    setPasteModalOpen(false);
    setPasteText('');
    onNotify(`Đã nhập ${list.length} giáo viên coi thi.`, 'success');
  };

  const openAddGvModal = () => {
    setEditingGv(null);
    setGvDraft({ fullName: '', teachingClassesText: '', maxSessions: 0 });
    setGvModalOpen(true);
  };

  const openEditGvModal = (p: Proctor) => {
    setEditingGv(p);
    setGvDraft({
      fullName: p.fullName,
      teachingClassesText: (p.teachingClasses || []).join(', '),
      maxSessions: p.maxSessions || 0,
    });
    setGvModalOpen(true);
  };

  const handleSaveGv = () => {
    const cleanName = sanitizeProctorName(gvDraft.fullName);
    if (!cleanName) {
      onNotify('Vui lòng nhập họ tên giáo viên.', 'warning');
      return;
    }
    const teachingClasses = parseClassList(gvDraft.teachingClassesText);
    const maxSessions = Math.max(0, Number(gvDraft.maxSessions) || 0);

    updateState((prev) => ({
      ...prev,
      proctors: editingGv
        ? prev.proctors.map((x) =>
            x.id === editingGv.id
              ? { ...x, fullName: cleanName, teachingClasses, maxSessions }
              : x
          )
        : [
            ...prev.proctors,
            { id: uid('gv'), fullName: cleanName, teachingClasses, maxSessions },
          ],
    }));
    setGvModalOpen(false);
    onNotify(editingGv ? 'Đã cập nhật giáo viên.' : 'Đã thêm giáo viên.', 'success');
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="notice-bar mb-0">
        <div className="min-w-0">
          <p className="font-medium text-[var(--primary)]">
            Dữ liệu giáo viên tách biệt hoàn toàn khỏi học sinh. Ghi chú trùng lớp chỉ để tham khảo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onGoStep(3)}
            className="btn btn-sm"
          >
            <ChevronLeft className="h-4 w-4" />
            Quay lại
          </button>
          <button
            type="button"
            onClick={handleAutoAssign}
            disabled={!activeRooms.length || !state.proctors.length}
            className="btn btn-accent btn-sm"
          >
            Phân công tự động
          </button>
          <button
            type="button"
            onClick={() => onGoStep(5)}
            disabled={state.proctors.length > 0 && filledSlots === 0}
            title={
              state.proctors.length > 0 && filledSlots === 0
                ? 'Hãy nhấn Phân công tự động hoặc xếp ít nhất 1 giám thị trước khi tiếp tục'
                : 'Chuyển sang bước Xuất biểu mẫu in'
            }
            className="btn btn-primary btn-sm"
          >
            Tiếp tục: Xuất biểu mẫu
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="stats-strip">
        <div className="stat-cell">
          <span className="stat-label">Giáo viên coi thi</span>
          <span className="stat-value">{state.proctors.length}</span>
          <span className="stat-note">
            Cần tối thiểu {activeRooms.length * perRoom} GV/ca
          </span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Số ca thi</span>
          <span className="stat-value">{sessions.length}</span>
          <span className="stat-note">{perRoom} giám thị / phòng</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Tiến độ phân công</span>
          <span className="stat-value text-[var(--primary)]">
            {filledSlots} / {totalSlots}
          </span>
          <span className="stat-note">{activeRooms.length} phòng đang thi</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Trùng ca thi (lỗi)</span>
          <span
            className={`stat-value ${
              analysis.hardConflictCount > 0 ? 'text-[#b91c1c]' : 'text-[var(--accent)]'
            }`}
          >
            {analysis.hardConflictCount}
          </span>
          <span className="stat-note">
            {analysis.classOverlapRefCount > 0
              ? `Tham khảo trùng lớp: ${analysis.classOverlapRefCount} ô`
              : 'Không có ghi chú trùng lớp'}
          </span>
        </div>
      </div>

      {/* Vertical single-column flow: A. GV -> B. Lịch thi chi tiết -> C. Bảng phân công */}
      <div className="flex flex-col gap-5">
        <div className="card">
          <div className="card-header">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              A. Danh sách giáo viên coi thi ({state.proctors.length}) — tách biệt khỏi Học sinh
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={openAddGvModal}
                className="btn btn-sm btn-soft whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm GV
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="btn btn-sm whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                Excel/CSV
              </button>
              <button
                type="button"
                onClick={() => setPasteModalOpen(true)}
                className="btn btn-sm whitespace-nowrap"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                Dán DS
              </button>
              <button
                type="button"
                onClick={handleLoadSampleProctors}
                className="btn btn-sm whitespace-nowrap"
              >
                GV mẫu
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleImportProctorFile(f);
                }}
              />
            </div>
          </div>

          {state.proctors.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="mb-3 text-[13px] text-[#475569]">
                Chưa có danh sách giáo viên coi thi.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={handleLoadSampleProctors}
                  className="btn btn-sm btn-accent"
                >
                  Nạp 90 GV mẫu
                </button>
                <button
                  type="button"
                  onClick={() => setPasteModalOpen(true)}
                  className="btn btn-sm btn-primary"
                >
                  Dán từ Excel
                </button>
              </div>
            </div>
          ) : (
            <div className="max-h-72 overflow-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="w-10 text-center">#</th>
                    <th>Họ và tên giáo viên</th>
                    <th>Lớp CN / dạy (tham khảo)</th>
                    <th className="w-16 text-center">Tối đa</th>
                    <th className="w-16 text-center">Đã xếp</th>
                    <th className="w-20 text-center">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {state.proctors.map((p, i) => {
                    const st = analysis.stats[p.id] || { total: 0, gt1: 0, gt2: 0 };
                    const over = p.maxSessions > 0 && st.total > p.maxSessions;
                    return (
                      <tr key={p.id}>
                        <td className="text-center text-[#64748b] tabular-nums">{i + 1}</td>
                        <td className="font-medium text-[#0f172a]">{p.fullName}</td>
                        <td className="text-[12px] text-[#475569]">
                          {p.teachingClasses.length > 0
                            ? p.teachingClasses.join(', ')
                            : 'Không ràng buộc'}
                        </td>
                        <td className="text-center tabular-nums">
                          {p.maxSessions > 0 ? p.maxSessions : '∞'}
                        </td>
                        <td
                          className={`text-center font-semibold tabular-nums ${
                            over ? 'text-[#334155]' : 'text-[var(--primary)]'
                          }`}
                          title={`GT1: ${st.gt1}, GT2: ${st.gt2}`}
                        >
                          {st.total}
                        </td>
                        <td className="text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditGvModal(p)}
                              title="Sửa"
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border)] bg-white text-[#334155] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                updateState((prev) => {
                                  const nextAssign: ExamState['assignments'] = {};
                                  Object.entries(prev.assignments).forEach(([sessId, roomObj]) => {
                                    nextAssign[sessId] = {};
                                    Object.entries(roomObj).forEach(([rid, arr]) => {
                                      nextAssign[sessId][rid] = arr.map((id) =>
                                        id === p.id ? '' : id
                                      );
                                    });
                                  });
                                  return {
                                    ...prev,
                                    proctors: prev.proctors.filter((x) => x.id !== p.id),
                                    assignments: nextAssign,
                                  };
                                });
                              }}
                              title="Xóa"
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border)] bg-white text-[#b91c1c] hover:border-[#b91c1c] hover:bg-[#fef2f2]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <AutoSchedulePanel
          state={state}
          updateState={updateState}
          onNotify={onNotify}
        />

        {/* B. Lịch thi chi tiết theo ngày / buổi / ca / môn thi */}
        <div className="card">
          <div className="card-header">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              B. Lịch thi chi tiết (theo Ngày / Buổi / Ca / Môn thi)
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              {tickedSubjects.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const generated = createSessionsFromSubjects(
                      state.meta.examDate,
                      tickedSubjects
                    );
                    updateState((prev) => ({
                      ...prev,
                      proctorConfig: { ...prev.proctorConfig, sessions: generated },
                      assignments: {},
                    }));
                    onNotify(
                      `Đã đồng bộ ${generated.length} ca thi từ các môn đã tick: ${tickedSubjects.join(', ')}.`,
                      'success'
                    );
                  }}
                  className="btn btn-sm btn-accent whitespace-nowrap"
                >
                  Tạo lịch theo môn đã tick ({tickedSubjects.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const defaults = createDefaultSessions(state.meta.examDate);
                  updateState((prev) => ({
                    ...prev,
                    proctorConfig: { ...prev.proctorConfig, sessions: defaults },
                  }));
                  onNotify('Đã nạp lịch thi mẫu (Ngữ văn, Toán, Tiếng Anh).', 'success');
                }}
                className="btn btn-sm whitespace-nowrap"
              >
                Tạo lịch thi mẫu
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = sessions.length + 1;
                  const startTime = next % 2 === 0 ? '13:30' : '07:30';
                  const durationMin = 90;
                  const newSess: ExamSession = {
                    id: uid('ca'),
                    examDate: state.meta.examDate,
                    period: next % 2 === 0 ? 'Chiều' : 'Sáng',
                    slotLabel: `Ca ${next}`,
                    subject: '',
                    startTime,
                    endTime: computeEndTime(startTime, durationMin),
                    durationMin,
                    comboFilter: 'ALL',
                    name: '',
                  };
                  newSess.name = formatSessionLabel(newSess);
                  updateState((prev) => ({
                    ...prev,
                    proctorConfig: {
                      ...prev.proctorConfig,
                      sessions: [...prev.proctorConfig.sessions, newSess],
                    },
                  }));
                }}
                className="btn btn-sm btn-soft whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm ca / môn thi
              </button>
            </div>
          </div>
          <div className="p-3.5">
            <div className="mb-3 flex flex-wrap items-center gap-5 text-[13px]">
              <span className="font-semibold text-[var(--primary)]">Số giám thị / phòng:</span>
              {([1, 2] as const).map((n) => (
                <label key={n} className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="m4-per-room"
                    checked={perRoom === n}
                    onChange={() =>
                      updateState((prev) => ({
                        ...prev,
                        proctorConfig: { ...prev.proctorConfig, proctorsPerRoom: n },
                      }))
                    }
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                  <span>{n === 1 ? '1 giám thị' : '2 giám thị (GT1 & GT2)'}</span>
                </label>
              ))}
            </div>

            {tickedSubjects.length > 0 && (
              <p className="mb-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2 text-[12.5px] text-[var(--text-muted)]">
                <strong className="text-[var(--primary)]">Môn đã tick từ ma trận lớp:</strong>{' '}
                {tickedSubjects.join(', ')}
              </p>
            )}

            <datalist id="ticked-subjects-list">
              {tickedSubjects.map((sub) => (
                <option key={sub} value={sub} />
              ))}
            </datalist>

            <div className="overflow-x-auto rounded-md border border-[var(--border)]">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="w-10 text-center">#</th>
                    <th className="w-28">Ngày thi</th>
                    <th className="w-24">Buổi</th>
                    <th className="w-20">Ca</th>
                    <th className="min-w-[165px]">Môn thi cụ thể</th>
                    <th className="w-[84px]">Giờ BĐ</th>
                    <th className="w-[84px]">Giờ KT</th>
                    <th className="w-[70px] text-center">Phút</th>
                    <th className="min-w-[155px]">Áp dụng phòng</th>
                    <th className="w-12 text-center">Xóa</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s, idx) => (
                    <tr key={s.id}>
                      <td className="text-center font-medium text-[#64748b] tabular-nums">
                        {idx + 1}
                      </td>
                      <td>
                        <input
                          type="text"
                          className="form-control form-control-sm tabular-nums"
                          value={s.examDate}
                          placeholder="dd/mm/yyyy"
                          onChange={(e) =>
                            updateSessionField(s.id, { examDate: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <select
                          className="form-control form-control-sm"
                          value={s.period}
                          onChange={(e) =>
                            updateSessionField(s.id, {
                              period: e.target.value as SessionPeriod,
                            })
                          }
                        >
                          <option value="Sáng">Sáng</option>
                          <option value="Chiều">Chiều</option>
                        </select>
                      </td>
                      <td>
                        <input
                          type="text"
                          className="form-control form-control-sm"
                          value={s.slotLabel}
                          placeholder="Ca 1"
                          onChange={(e) =>
                            updateSessionField(s.id, { slotLabel: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          list="ticked-subjects-list"
                          className="form-control form-control-sm"
                          value={s.subject}
                          placeholder={
                            tickedSubjects[0] ? `VD: ${tickedSubjects[0]}...` : 'VD: Ngữ văn, Toán, Vật lí...'
                          }
                          onChange={(e) =>
                            updateSessionField(s.id, { subject: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="form-control form-control-sm tabular-nums"
                          value={s.startTime}
                          placeholder="07:30"
                          onChange={(e) =>
                            updateSessionField(s.id, { startTime: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="form-control form-control-sm tabular-nums"
                          value={s.endTime || computeEndTime(s.startTime, s.durationMin)}
                          placeholder="09:00"
                          onChange={(e) =>
                            updateSessionField(s.id, { endTime: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={15}
                          max={300}
                          className="form-control form-control-sm text-center tabular-nums"
                          value={s.durationMin}
                          onChange={(e) =>
                            updateSessionField(s.id, {
                              durationMin: Math.max(15, Number.parseInt(e.target.value, 10) || 60),
                            })
                          }
                        />
                      </td>
                      <td>
                        <select
                          className="form-control form-control-sm"
                          value={s.comboFilter || 'ALL'}
                          onChange={(e) =>
                            updateSessionField(s.id, { comboFilter: e.target.value })
                          }
                        >
                          <option value="ALL">Tất cả phòng</option>
                          {availableCombos.map((cb) => (
                            <option key={cb} value={cb}>
                              {cb}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="text-center">
                        <button
                          type="button"
                          disabled={sessions.length <= 1}
                          onClick={() => {
                            updateState((prev) => {
                              const nextAssign = { ...prev.assignments };
                              delete nextAssign[s.id];
                              return {
                                ...prev,
                                proctorConfig: {
                                  ...prev.proctorConfig,
                                  sessions: prev.proctorConfig.sessions.filter(
                                    (x) => x.id !== s.id
                                  ),
                                },
                                assignments: nextAssign,
                              };
                            });
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border)] bg-white text-[#b91c1c] hover:border-[#b91c1c] hover:bg-[#fef2f2] disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2.5 text-[12px] leading-relaxed text-[#64748b]">
              Nhập <strong>Giờ BĐ</strong> và <strong>Giờ KT</strong> (hoặc số phút, hệ thống tự đồng bộ hai chiều) để cập nhật sang Bước 2, biểu mẫu in và gói web tra cứu (<span className="font-mono">data.json</span>) ở Bước 6.
            </p>
          </div>
        </div>
      </div>

      {/* Assignment matrix / compact card view */}
      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            C. Kết quả phân công coi thi ({filledSlots}/{totalSlots} vị trí)
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-white">
              <button
                type="button"
                onClick={() => setAssignView('cards')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium transition-colors ${
                  assignView === 'cards'
                    ? 'bg-[var(--primary)] text-white'
                    : 'text-[#334155] hover:bg-[#f4f6f9]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Thẻ
              </button>
              <button
                type="button"
                onClick={() => setAssignView('table')}
                className={`inline-flex items-center gap-1 border-l border-[var(--border)] px-2.5 py-1 text-[12px] font-medium transition-colors ${
                  assignView === 'table'
                    ? 'bg-[var(--primary)] text-white'
                    : 'text-[#334155] hover:bg-[#f4f6f9]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                Bảng
              </button>
            </div>
            <button
              type="button"
              className="btn btn-sm whitespace-nowrap"
              onClick={() =>
                onConfirm({
                  title: 'Xóa kết quả phân công',
                  message: 'Xóa toàn bộ kết quả phân công giám thị hiện tại?',
                  confirmLabel: 'Xóa',
                  danger: true,
                  onConfirm: () => {
                    updateState((prev) => ({ ...prev, assignments: {} }));
                    onNotify('Đã xóa kết quả phân công giám thị.', 'warning');
                  },
                })
              }
            >
              Xóa kết quả xếp
            </button>
            <button
              type="button"
              disabled={!activeRooms.length || !state.proctors.length}
              onClick={handleAutoAssign}
              className="btn btn-sm btn-accent whitespace-nowrap"
            >
              Xếp lại ngẫu nhiên
            </button>
          </div>
        </div>

        {!activeRooms.length ? (
          <div className="p-5 text-[13px] text-[#475569]">
            Vui lòng hoàn thành chia phòng thi ở <strong>Bước 2</strong> trước khi phân công giám
            thị.
          </div>
        ) : assignView === 'cards' ? (
          (() => {
            const activeSessIdx = Math.max(
              0,
              sessions.findIndex((s) => s.id === selectedSessId)
            );
            const activeSess = sessions[activeSessIdx];
            if (!activeSess) {
              return (
                <div className="p-5 text-[13px] text-[#475569]">
                  Chưa có ca thi nào. Hãy thêm ca thi ở mục B phía trên.
                </div>
              );
            }
            const allowedSet = sessionAllowedIds[activeSessIdx] || new Set<string>();
            const sessRooms = activeRooms.filter((r) => allowedSet.has(r.id));
            return (
              <div className="p-3.5">
                {/* Session switcher tabs */}
                <div className="mb-3.5 flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-3">
                  {sessions.map((s, idx) => {
                    const isSelected = idx === activeSessIdx;
                    const sAllowed = sessionAllowedIds[idx] || new Set<string>();
                    const sRooms = activeRooms.filter((r) => sAllowed.has(r.id));
                    const sTotal = sRooms.length * perRoom;
                    let sFilled = 0;
                    sRooms.forEach((rm) => {
                      const arr = state.assignments?.[s.id]?.[rm.id] || [];
                      for (let slot = 0; slot < perRoom; slot++) {
                        if (arr[slot]) sFilled += 1;
                      }
                    });
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedSessId(s.id)}
                        className={`rounded-md border px-3 py-1.5 text-left text-[12.5px] transition-colors ${
                          isSelected
                            ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                            : 'border-[var(--border)] bg-white text-[#1e293b] hover:bg-[#f4f6f9]'
                        }`}
                      >
                        <div className="font-semibold">
                          {s.slotLabel || `Ca ${idx + 1}`}
                          {s.subject ? ` · ${s.subject}` : ''}
                        </div>
                        <div
                          className={`text-[11px] tabular-nums ${
                            isSelected ? 'text-[#dbeafe]' : 'text-[#64748b]'
                          }`}
                        >
                          {s.examDate ? `${s.examDate} · ` : ''}
                          {s.period} · {s.startTime}–{s.endTime || computeEndTime(s.startTime, s.durationMin)} · {sFilled}/{sTotal} GT
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#475569]">
                  <span>
                    Đang hiển thị:{' '}
                    <strong className="text-[var(--primary)]">
                      {formatSessionLabel(activeSess)}
                    </strong>{' '}
                    ({sessRooms.length} phòng thi)
                  </span>
                  <span className="text-[#64748b]">
                    Lưu ý: Ghi chú trùng lớp chỉ để tham khảo, dữ liệu GV tách riêng khỏi HS.
                  </span>
                </div>

                {sessRooms.length === 0 ? (
                  <div className="rounded-md border border-dashed border-[var(--border-strong)] p-6 text-center text-[13px] text-[#64748b]">
                    Không có phòng thi nào thuộc ca/tổ hợp này.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                    {sessRooms.map((room) => {
                      const assigned = state.assignments?.[activeSess.id]?.[room.id] || [];
                      return (
                        <div
                          key={`${activeSess.id}-${room.id}`}
                          className="rounded-md border border-[var(--border)] bg-white p-3"
                        >
                          <div className="mb-2 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--primary)]">{room.name}</div>
                              <div className="truncate text-[11.5px] text-[#64748b]">
                                Tầng {room.floor} · {room.studentIds.length} HS
                                {room.comboLabel ? ` · ${room.comboLabel}` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-col gap-2">
                            {Array.from({ length: perRoom }, (_, slot) => {
                              const pid = assigned[slot] || '';
                              const diag = analysis.cellDiagnostics[activeSess.id]?.[room.id]?.[
                                slot
                              ] || { hardErrors: [], classNotes: [] };
                              const hasHardError = diag.hardErrors.length > 0;
                              return (
                                <div key={slot}>
                                  <div className="flex items-center gap-2">
                                    <span className="w-9 shrink-0 text-[11.5px] font-semibold text-[#475569]">
                                      {perRoom === 2 ? `GT${slot + 1}` : 'GT'}
                                    </span>
                                    <select
                                      className={`form-control form-control-sm min-w-0 flex-1 ${
                                        hasHardError ? 'border-[#b91c1c] bg-[#fef2f2]' : ''
                                      }`}
                                      value={pid}
                                      onChange={(e) => {
                                        const nextPid = e.target.value;
                                        updateState((prev) => {
                                          const sessObj = {
                                            ...(prev.assignments[activeSess.id] || {}),
                                          };
                                          const arr = [...(sessObj[room.id] || [])];
                                          arr[slot] = nextPid;
                                          sessObj[room.id] = arr;
                                          return {
                                            ...prev,
                                            assignments: {
                                              ...prev.assignments,
                                              [activeSess.id]: sessObj,
                                            },
                                          };
                                        });
                                      }}
                                    >
                                      <option value="">— Chưa xếp —</option>
                                      {state.proctors.map((p) => (
                                        <option key={p.id} value={p.id}>
                                          {p.fullName}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  {hasHardError && (
                                    <div className="mt-0.5 pl-11 text-[11px] font-medium text-[#b91c1c]">
                                      {diag.hardErrors.join(' · ')}
                                    </div>
                                  )}
                                  {diag.classNotes.length > 0 && (
                                    <div className="mt-0.5 pl-11 text-[11px] text-[#64748b]">
                                      {diag.classNotes.join(' · ')}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="min-w-[130px]">Phòng thi</th>
                  {sessions.map((s) => (
                    <th
                      key={s.id}
                      colSpan={perRoom}
                      className="border-l border-[var(--border-strong)] text-center"
                    >
                      {formatSessionLabel(s)}
                    </th>
                  ))}
                </tr>
                <tr>
                  <th />
                  {sessions.map((s) =>
                    perRoom === 2 ? (
                      <th
                        key={`${s.id}-g1`}
                        className="border-l border-[var(--border-strong)] text-center text-[11px]"
                      >
                        GT 1
                      </th>
                    ) : (
                      <th
                        key={`${s.id}-g1`}
                        className="border-l border-[var(--border-strong)] text-center text-[11px]"
                      >
                        Giám thị
                      </th>
                    )
                  ).flatMap((th, i) =>
                    perRoom === 2
                      ? [
                          th,
                          <th key={`${sessions[i].id}-g2`} className="text-center text-[11px]">
                            GT 2
                          </th>,
                        ]
                      : [th]
                  )}
                </tr>
              </thead>
              <tbody>
                {activeRooms.map((room) => (
                  <tr key={room.id}>
                    <td className="align-top">
                      <div className="font-semibold text-[var(--primary)]">{room.name}</div>
                      <div className="text-[11.5px] text-[#64748b]">Tầng {room.floor}</div>
                    </td>
                    {sessions.map((sess, sIdx) => {
                      const isAllowed = sessionAllowedIds[sIdx]?.has(room.id) ?? true;
                      if (!isAllowed) {
                        return (
                          <td
                            key={`${sess.id}-${room.id}-skip`}
                            colSpan={perRoom}
                            className="border-l border-[var(--border-strong)] bg-[#f8fafc] text-center text-[12px] text-[#64748b]"
                          >
                            Không thi ca này
                          </td>
                        );
                      }
                      const assigned = state.assignments?.[sess.id]?.[room.id] || [];
                      return Array.from({ length: perRoom }, (_, slot) => {
                        const pid = assigned[slot] || '';
                        const diag = analysis.cellDiagnostics[sess.id]?.[room.id]?.[slot] || {
                          hardErrors: [],
                          classNotes: [],
                        };
                        const hasHardError = diag.hardErrors.length > 0;
                        return (
                          <td
                            key={`${sess.id}-${room.id}-${slot}`}
                            className={`min-w-[168px] align-top ${
                              slot === 0 ? 'border-l border-[var(--border-strong)]' : ''
                            }`}
                          >
                            <select
                              className={`form-control form-control-sm ${
                                hasHardError ? 'border-[#b91c1c] bg-[#fef2f2]' : ''
                              }`}
                              value={pid}
                              onChange={(e) => {
                                const nextPid = e.target.value;
                                updateState((prev) => {
                                  const sessObj = { ...(prev.assignments[sess.id] || {}) };
                                  const arr = [...(sessObj[room.id] || [])];
                                  arr[slot] = nextPid;
                                  sessObj[room.id] = arr;
                                  return {
                                    ...prev,
                                    assignments: { ...prev.assignments, [sess.id]: sessObj },
                                  };
                                });
                              }}
                            >
                              <option value="">— Chưa xếp —</option>
                              {state.proctors.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.fullName}
                                </option>
                              ))}
                            </select>
                            {hasHardError && (
                              <div className="mt-1 text-[11px] font-medium text-[#b91c1c]">
                                {diag.hardErrors.join(' · ')}
                              </div>
                            )}
                            {diag.classNotes.length > 0 && (
                              <div className="mt-1 text-[11px] text-[#64748b]">
                                {diag.classNotes.join(' · ')}
                              </div>
                            )}
                          </td>
                        );
                      });
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Thêm / Sửa GV */}
      <Modal
        open={gvModalOpen}
        title={editingGv ? 'Chỉnh sửa giáo viên coi thi' : 'Thêm giáo viên coi thi'}
        onClose={() => setGvModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setGvModalOpen(false)}>
              Hủy
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSaveGv}>
              Lưu
            </button>
          </>
        }
      >
        <div className="form-group">
          <label>Họ và tên giáo viên *</label>
          <input
            type="text"
            className="form-control"
            value={gvDraft.fullName}
            onChange={(e) => setGvDraft((p) => ({ ...p, fullName: e.target.value }))}
            placeholder="VD: Nguyễn Minh Tuấn"
          />
          <span className="mt-1 text-[11.5px] text-[#64748b]">
            Chỉ lưu họ tên giáo viên, không gắn mã hoặc tên lớp trong ngoặc vuông.
          </span>
        </div>
        <div className="form-group">
          <label>Lớp chủ nhiệm / đang dạy (tham khảo, cách nhau bằng dấu phẩy)</label>
          <input
            type="text"
            className="form-control"
            value={gvDraft.teachingClassesText}
            onChange={(e) => setGvDraft((p) => ({ ...p, teachingClassesText: e.target.value }))}
            placeholder="VD: 12A1, 12A3"
          />
        </div>
        <div className="form-group mb-0">
          <label>Số ca coi thi tối đa (để 0 nếu không giới hạn)</label>
          <input
            type="number"
            min={0}
            max={20}
            className="form-control tabular-nums"
            value={gvDraft.maxSessions}
            onChange={(e) =>
              setGvDraft((p) => ({
                ...p,
                maxSessions: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
              }))
            }
          />
        </div>
      </Modal>

      {/* Modal: Dán DS GV */}
      <Modal
        open={pasteModalOpen}
        title="Dán danh sách giáo viên từ Excel / Sheets"
        onClose={() => setPasteModalOpen(false)}
        wide
        footer={
          <>
            <button type="button" className="btn" onClick={() => setPasteModalOpen(false)}>
              Hủy
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleConfirmPasteProctors}
            >
              Nhập danh sách
            </button>
          </>
        }
      >
        <div className="mb-3 rounded-md border border-[var(--border)] bg-[#f4f6f9] p-3 text-[12.5px] text-[#334155]">
          Mỗi dòng 1 giáo viên theo thứ tự:{' '}
          <span className="font-mono text-[12px]">Họ tên | Lớp CN / dạy (tùy chọn) | Số ca tối đa</span>
          . Dữ liệu giáo viên được tự động làm sạch và lưu tách biệt khỏi học sinh.
        </div>
        <textarea
          className="form-control min-h-[180px] font-mono text-[12.5px]"
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder={'Nguyễn Minh Tuấn\t12A1\t3\nTrần Thị Bích Ngọc\t12A2, 12A3\t2\nDương Minh Hải\t\t3'}
        />
        <div className="mt-3 flex flex-wrap items-center gap-5 text-[13px]">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="radio"
              name="gvPasteMode"
              checked={pasteMode === 'append'}
              onChange={() => setPasteMode('append')}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Nối thêm</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="radio"
              name="gvPasteMode"
              checked={pasteMode === 'replace'}
              onChange={() => setPasteMode('replace')}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Thay thế danh sách cũ</span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
