import { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Trash2 } from 'lucide-react';
import type { AutoScheduleConfig, AutoScheduleEntry, ExamState, GradeKey, SessionPeriod } from '../types/exam';
import {
  ALL_MANAGED_SUBJECTS,
  DEFAULT_COMPULSORY_SUBJECTS,
  DEFAULT_SUBJECT_DURATIONS,
  convertAutoScheduleToSessions,
  createDefaultAutoScheduleConfig,
  formatMinutesToG,
  generateAutoSchedule,
  generateSubjectRoomPlans,
  getSubjectDisplayShort,
  getVietnameseWeekday,
  parseTimeToMinutes,
} from '../lib/subjectRooms';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function AutoSchedulePanel({ state, updateState, onNotify }: Props) {
  const cfg: AutoScheduleConfig = useMemo(() => {
    const base = createDefaultAutoScheduleConfig(state.roomConfig.availableRoomCount || 24);
    return {
      ...base,
      ...(state.autoScheduleConfig || {}),
      subjectDurations: {
        ...DEFAULT_SUBJECT_DURATIONS,
        ...(state.autoScheduleConfig?.subjectDurations || {}),
      },
    };
  }, [state.autoScheduleConfig, state.roomConfig.availableRoomCount]);

  const entries = state.autoSchedule || [];
  const [gradeFilter, setGradeFilter] = useState<'ALL' | GradeKey>('ALL');
  const [warnings, setWarnings] = useState<string[]>([]);

  const patchConfig = (patch: Partial<AutoScheduleConfig>) => {
    updateState((prev) => ({
      ...prev,
      autoScheduleConfig: {
        ...cfg,
        ...patch,
      },
    }));
  };

  const handleGenerateSchedule = () => {
    let workingPlans = state.subjectRoomPlans || [];
    let updatedStudents = state.students;

    if (workingPlans.length === 0) {
      const eligible = state.students.filter((s) => !s.isExempt);
      if (!eligible.length) {
        onNotify('Chưa có học sinh dự thi để xếp lịch thi tự động.', 'warning');
        return;
      }
      const generated = generateSubjectRoomPlans(state.students, {
        maxPerRoom: 24,
        floor1Rooms: 2,
        remainderPlacement: state.roomConfig.remainderPlacement,
        compulsorySubjects: state.compulsorySubjects || DEFAULT_COMPULSORY_SUBJECTS,
        classComboMatrix: state.classComboMatrix,
      });
      workingPlans = generated.plans;
      updatedStudents = generated.students;
    }

    const res = generateAutoSchedule(workingPlans, cfg);
    setWarnings(res.warnings);

    updateState((prev) => ({
      ...prev,
      students: updatedStudents,
      subjectRoomPlans: workingPlans,
      autoScheduleConfig: cfg,
      autoSchedule: res.entries,
    }));

    if (res.warnings.length > 0) {
      onNotify(res.warnings[0], 'warning');
    } else {
      onNotify(
        `Đã gợi ý lịch thi tự động cho ${res.entries.length} môn/khối (không trùng HS, không vượt ${cfg.availableRooms} phòng/ca).`,
        'success'
      );
    }
  };

  const updateEntry = (id: string, patch: Partial<AutoScheduleEntry>) => {
    const lead = Math.max(0, Math.floor(cfg.handoutLeadMin ?? 5));
    updateState((prev) => ({
      ...prev,
      autoSchedule: (prev.autoSchedule || []).map((row) => {
        if (row.id !== id) return row;
        const next: AutoScheduleEntry = { ...row, ...patch };
        if ('date' in patch) {
          next.weekday = getVietnameseWeekday(next.date);
        }
        if ('startTime' in patch || 'durationMin' in patch) {
          const stMin = parseTimeToMinutes(next.startTime);
          if (stMin !== null) {
            next.handoutTime = formatMinutesToG(Math.max(0, stMin - lead));
            next.endTime = formatMinutesToG(stMin + Math.max(15, Number(next.durationMin) || 45));
          }
        } else if ('handoutTime' in patch) {
          const hoMin = parseTimeToMinutes(next.handoutTime);
          if (hoMin !== null) {
            const stMin = hoMin + lead;
            next.startTime = formatMinutesToG(stMin);
            next.endTime = formatMinutesToG(stMin + Math.max(15, Number(next.durationMin) || 45));
          }
        }
        return next;
      }),
    }));
  };

  const handleApplyToSessions = () => {
    if (!entries.length) {
      onNotify('Chưa có lịch thi gợi ý để áp dụng.', 'warning');
      return;
    }
    const sessions = convertAutoScheduleToSessions(entries);
    updateState((prev) => ({
      ...prev,
      proctorConfig: {
        ...prev.proctorConfig,
        sessions,
      },
    }));
    onNotify(
      `Đã đồng bộ ${sessions.length} ca thi sang bảng Lịch thi, phân công giám thị và schedule.json.`,
      'success'
    );
  };

  const filteredEntries = useMemo(() => {
    if (gradeFilter === 'ALL') return entries;
    return entries.filter((e) => e.grade === gradeFilter);
  }, [entries, gradeFilter]);

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            Gợi ý Lịch thi tự động (chuẩn Thông báo 327-TB-THPTNVH)
          </h3>
          <p className="mt-0.5 text-[12px] text-[#64748b]">
            Tự tách ca Sáng/Chiều so le theo khối, tránh trùng HS cùng ca, tôn trọng tổng số phòng khả dụng và tự cộng giờ phát đề (−{cfg.handoutLeadMin} phút) / thu bài.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {entries.length > 0 && (
            <button
              type="button"
              onClick={handleApplyToSessions}
              className="btn btn-sm btn-accent whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Áp dụng vào Lịch coi thi
            </button>
          )}
          <button
            type="button"
            onClick={handleGenerateSchedule}
            className="btn btn-sm btn-primary whitespace-nowrap"
          >
            <CalendarClock className="h-3.5 w-3.5" />
            Gợi ý Lịch thi tự động
          </button>
        </div>
      </div>

      <div className="p-3.5">
        {/* Thông số đầu vào */}
        <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-7">
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">Từ ngày</label>
            <input
              type="date"
              className="form-control form-control-sm tabular-nums"
              value={cfg.startDate}
              onChange={(e) => patchConfig({ startDate: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">Đến ngày</label>
            <input
              type="date"
              className="form-control form-control-sm tabular-nums"
              value={cfg.endDate}
              onChange={(e) => patchConfig({ endDate: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">
              Ca Sáng / ngày
            </label>
            <input
              type="number"
              min={1}
              max={4}
              className="form-control form-control-sm text-center tabular-nums"
              value={cfg.morningSlots}
              onChange={(e) =>
                patchConfig({ morningSlots: Math.max(1, Math.min(4, Number(e.target.value) || 2)) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">
              Ca Chiều / ngày
            </label>
            <input
              type="number"
              min={0}
              max={4}
              className="form-control form-control-sm text-center tabular-nums"
              value={cfg.afternoonSlots}
              onChange={(e) =>
                patchConfig({ afternoonSlots: Math.max(0, Math.min(4, Number(e.target.value) || 0)) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">
              Môn tối đa/ngày/khối
            </label>
            <input
              type="number"
              min={1}
              max={6}
              className="form-control form-control-sm text-center tabular-nums"
              value={cfg.maxSubjectsPerDayPerGrade}
              onChange={(e) =>
                patchConfig({
                  maxSubjectsPerDayPerGrade: Math.max(1, Math.min(6, Number(e.target.value) || 2)),
                })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">
              Số phòng khả dụng
            </label>
            <input
              type="number"
              min={1}
              max={200}
              className="form-control form-control-sm text-center tabular-nums"
              value={cfg.availableRooms}
              onChange={(e) =>
                patchConfig({ availableRooms: Math.max(1, Number(e.target.value) || 24) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">
              Phát đề trước (phút)
            </label>
            <input
              type="number"
              min={0}
              max={30}
              className="form-control form-control-sm text-center tabular-nums"
              value={cfg.handoutLeadMin}
              onChange={(e) =>
                patchConfig({ handoutLeadMin: Math.max(0, Number(e.target.value) || 0) })
              }
            />
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[#f8fafc] px-3 py-2 text-[12.5px]">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={cfg.staggerGrades}
              onChange={(e) => patchConfig({ staggerGrades: e.target.checked })}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>
              Xếp so le <strong>Khối 11 (Sáng)</strong> và <strong>Khối 10 (Chiều)</strong> để tối ưu phòng &amp; giám thị
            </span>
          </label>
          <span className="text-[12px] text-[#64748b] tabular-nums">
            Nguồn phòng: {(state.subjectRoomPlans || []).length} danh sách môn
          </span>
        </div>

        {/* Cấu hình thời gian làm bài từng môn */}
        <details className="mb-3 rounded-md border border-[var(--border)] bg-white">
          <summary className="cursor-pointer px-3 py-2 text-[12.5px] font-semibold text-[var(--primary)]">
            Cấu hình thời gian làm bài cho từng môn (Toán/Văn 90p · Ngoại ngữ 50p · Các môn khác 45p)
          </summary>
          <div className="grid grid-cols-2 gap-2 border-t border-[var(--border)] p-3 sm:grid-cols-3 lg:grid-cols-4">
            {ALL_MANAGED_SUBJECTS.map((sub) => (
              <div key={sub} className="flex items-center justify-between gap-2 text-[12px]">
                <span className="truncate text-[#334155]" title={sub}>
                  {getSubjectDisplayShort(sub)}
                </span>
                <input
                  type="number"
                  min={15}
                  max={180}
                  step={5}
                  className="form-control form-control-sm w-16 text-center tabular-nums"
                  value={cfg.subjectDurations[sub] ?? DEFAULT_SUBJECT_DURATIONS[sub] ?? 45}
                  onChange={(e) =>
                    patchConfig({
                      subjectDurations: {
                        ...cfg.subjectDurations,
                        [sub]: Math.max(15, Number.parseInt(e.target.value, 10) || 45),
                      },
                    })
                  }
                />
              </div>
            ))}
          </div>
        </details>

        {warnings.length > 0 && (
          <div className="notice-bar notice-bar-danger mb-3">
            {warnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </div>
        )}

        {/* Bảng kết quả lịch thi tự động (cho phép chỉnh sửa trực tiếp) */}
        {entries.length > 0 && (
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', '10', '11', '12'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGradeFilter(g)}
                    className={`rounded border px-2.5 py-1 text-[12px] font-medium ${
                      gradeFilter === g
                        ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                        : 'border-[var(--border)] bg-white text-[#334155] hover:bg-[#f4f7fb]'
                    }`}
                  >
                    {g === 'ALL' ? `Tất cả (${entries.length})` : `Khối ${g} (${entries.filter((e) => e.grade === g).length})`}
                  </button>
                ))}
              </div>
              <span className="text-[11.5px] text-[#64748b]">
                Sửa trực tiếp giờ phát đề / bắt đầu / số phút để tự cập nhật giờ thu bài
              </span>
            </div>

            <div className="overflow-x-auto rounded-md border border-[var(--border)]">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="w-32">Ngày / Thứ</th>
                    <th className="w-24 text-center">Buổi</th>
                    <th className="w-16 text-center">Khối</th>
                    <th className="min-w-[140px]">Môn kiểm tra</th>
                    <th className="w-20 text-center">Phút</th>
                    <th className="w-24 text-center">Phát đề</th>
                    <th className="w-24 text-center">Bắt đầu</th>
                    <th className="w-24 text-center">Thu bài</th>
                    <th className="w-20 text-center">Số P</th>
                    <th className="w-28">Ghi chú</th>
                    <th className="w-11 text-center">Xóa</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEntries.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <input
                          type="text"
                          className="form-control form-control-sm tabular-nums"
                          value={row.date}
                          onChange={(e) => updateEntry(row.id, { date: e.target.value })}
                        />
                        <div className="mt-0.5 text-[10.5px] text-[#64748b]">{row.weekday}</div>
                      </td>
                      <td>
                        <select
                          className="form-control form-control-sm"
                          value={row.period}
                          onChange={(e) =>
                            updateEntry(row.id, { period: e.target.value as SessionPeriod })
                          }
                        >
                          <option value="Sáng">Sáng</option>
                          <option value="Chiều">Chiều</option>
                        </select>
                      </td>
                      <td className="text-center font-semibold text-[var(--primary)]">
                        K{row.grade}
                      </td>
                      <td className="font-medium text-[#0f172a]">
                        {getSubjectDisplayShort(row.subject)}
                      </td>
                      <td>
                        <input
                          type="number"
                          min={15}
                          max={180}
                          className="form-control form-control-sm text-center tabular-nums"
                          value={row.durationMin}
                          onChange={(e) =>
                            updateEntry(row.id, {
                              durationMin: Math.max(15, Number.parseInt(e.target.value, 10) || 45),
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="form-control form-control-sm text-center font-mono tabular-nums"
                          value={row.handoutTime}
                          onChange={(e) => updateEntry(row.id, { handoutTime: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="form-control form-control-sm text-center font-mono tabular-nums"
                          value={row.startTime}
                          onChange={(e) => updateEntry(row.id, { startTime: e.target.value })}
                        />
                      </td>
                      <td className="text-center font-mono text-[12.5px] font-semibold text-[var(--primary)] tabular-nums">
                        {row.endTime}
                      </td>
                      <td className="text-center font-semibold tabular-nums">{row.roomCount}</td>
                      <td>
                        <input
                          type="text"
                          className="form-control form-control-sm"
                          value={row.note || ''}
                          placeholder="Đề trường"
                          onChange={(e) => updateEntry(row.id, { note: e.target.value })}
                        />
                      </td>
                      <td className="text-center">
                        <button
                          type="button"
                          onClick={() =>
                            updateState((prev) => ({
                              ...prev,
                              autoSchedule: (prev.autoSchedule || []).filter((x) => x.id !== row.id),
                            }))
                          }
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border)] bg-white text-[#b91c1c] hover:bg-[#fef2f2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
