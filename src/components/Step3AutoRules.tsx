import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Shuffle, Sparkles } from 'lucide-react';
import type {
  AllocationCriteria,
  AllocationDirection,
  AllocationSortType,
  AutoScheduleConfig,
  ExamState,
  GradeShiftsMap,
  ShiftProctorConfig,
} from '../types/exam';
import { runRoomAllocation } from '../lib/allocation';
import {
  DEFAULT_SHIFT_PROCTOR_CONFIG,
  autoAssignShiftProctors,
} from '../lib/proctorEngine';
import { DEFAULT_GRADE_SHIFTS } from '../lib/storage';
import {
  DEFAULT_COMPULSORY_SUBJECTS,
  DEFAULT_SUBJECT_DURATIONS,
  type ScheduleProposal,
  type UnscheduledPlanDetail,
  convertAutoScheduleToSessions,
  createDefaultAutoScheduleConfig,
  generateAutoSchedule,
  generateSubjectRoomPlans,
} from '../lib/subjectRooms';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onGoStep: (step: number) => void;
}

const DEFAULT_CRITERIA: AllocationCriteria = {
  byName: true,
  byCode: false,
  antiCheatSpread: true,
  prioritizeFloor1: true,
  separateGrades: true,
  separateFrench: true,
};

export function Step3AutoRules({ state, updateState, onNotify, onGoStep }: Props) {
  const cfg = state.roomConfig;
  const criteria: AllocationCriteria = useMemo(
    () => ({
      ...DEFAULT_CRITERIA,
      ...(cfg.criteria || {}),
    }),
    [cfg.criteria]
  );
  const sortType: AllocationSortType = cfg.sortType === 'last_letter' ? 'last_letter' : 'first_letter';
  const sortDirection: AllocationDirection = cfg.sortDirection || 'asc';
  const randomShuffle = Boolean(cfg.randomShuffle);
  const randomShuffleSeed =
    typeof cfg.randomShuffleSeed === 'number' &&
    Number.isFinite(cfg.randomShuffleSeed) &&
    cfg.randomShuffleSeed > 0
      ? Math.floor(cfg.randomShuffleSeed)
      : 1;
  const autoProctor = cfg.autoAssignProctors !== false;
  const shiftCfg: ShiftProctorConfig = useMemo(
    () => ({
      ...DEFAULT_SHIFT_PROCTOR_CONFIG,
      ...(state.shiftProctorConfig || {}),
    }),
    [state.shiftProctorConfig]
  );
  const [warnings, setWarnings] = useState<string[]>([]);
  const [unscheduledList, setUnscheduledList] = useState<UnscheduledPlanDetail[]>([]);
  const [proposals, setProposals] = useState<ScheduleProposal[]>([]);

  const patchShiftCfg = (patch: Partial<ShiftProctorConfig>) => {
    updateState((prev) => ({
      ...prev,
      shiftProctorConfig: {
        ...DEFAULT_SHIFT_PROCTOR_CONFIG,
        ...(prev.shiftProctorConfig || {}),
        ...patch,
      },
    }));
  };

  const patchCfg = (patch: Partial<ExamState['roomConfig']>) => {
    updateState((prev) => ({
      ...prev,
      roomConfig: {
        ...prev.roomConfig,
        ...patch,
      },
    }));
  };

  const toggleCriteria = (key: keyof AllocationCriteria) => {
    patchCfg({
      criteria: {
        ...criteria,
        [key]: !criteria[key],
      },
      prioritizeFloor1: key === 'prioritizeFloor1' ? !criteria[key] : criteria.prioritizeFloor1,
    });
  };

  const createNewShuffleSeed = () => Math.floor(Math.random() * 2147483646) + 1;

  const executeAutoSchedule = (overrides?: {
    gradeShifts?: GradeShiftsMap;
    endDate?: string;
    availableRooms?: number;
    maxSubjectsPerDayPerGrade?: number;
    allowOppositeShiftForFallback?: boolean;
    approvedLabel?: string;
    randomShuffle?: boolean;
    randomShuffleSeed?: number;
  }) => {
    const eligible = state.students.filter((s) => !s.isExempt);
    if (eligible.length === 0) {
      onNotify('Chưa có học sinh dự thi. Hãy quay lại Bước 1 để nhập dữ liệu.', 'warning');
      return;
    }

    const gradeShifts: GradeShiftsMap = {
      ...DEFAULT_GRADE_SHIFTS,
      ...(cfg.gradeShifts || {}),
      ...(overrides?.gradeShifts || {}),
    };
    const maxPerRoom = Math.max(4, Number(cfg.maxPerRoom) || 24);
    const availableRooms = Math.max(
      1,
      Number(overrides?.availableRooms ?? cfg.availableRoomCount) || 24
    );
    const compulsory = state.compulsorySubjects?.length
      ? state.compulsorySubjects
      : DEFAULT_COMPULSORY_SUBJECTS;
    const effectiveRandomShuffle = overrides?.randomShuffle ?? randomShuffle;
    const effectiveRandomShuffleSeed =
      overrides?.randomShuffleSeed ??
      (effectiveRandomShuffle
        ? cfg.randomShuffleSeed && cfg.randomShuffleSeed > 0
          ? Math.floor(cfg.randomShuffleSeed)
          : createNewShuffleSeed()
        : randomShuffleSeed);

    // 1. Sinh SBD cố định theo khối & chia phòng riêng theo từng Khối -> Môn thi (tách khối bắt buộc)
    const effectiveCriteria: AllocationCriteria = {
      ...criteria,
      separateGrades: true,
      separateFrench: true,
      byName: true,
      byCode: false,
    };

    const customSubjects = state.customSubjects || [];
    const separateNoteLanguageSchedule = Boolean(
      state.autoScheduleConfig?.separateNoteLanguageSchedule
    );

    const { students: sbdStudents, plans } = generateSubjectRoomPlans(state.students, {
      compulsorySubjects: compulsory,
      customSubjects,
      classComboMatrix: state.classComboMatrix,
      maxPerRoom,
      floor1Rooms: Math.max(
        2,
        Math.ceil(Math.max(eligible.filter((s) => s.isDisability).length, 1) / maxPerRoom)
      ),
      remainderPlacement: cfg.remainderPlacement,
      sortType,
      sortDirection,
      randomShuffle: effectiveRandomShuffle,
      randomShuffleSeed: effectiveRandomShuffleSeed,
      byName: effectiveCriteria.byName,
      byCode: effectiveCriteria.byCode,
      antiCheatSpread: effectiveCriteria.antiCheatSpread,
      prioritizeFloor1: effectiveCriteria.prioritizeFloor1,
      separateFrench: true,
      separateNoteLanguageSchedule,
      gradeShifts,
      shiftRoomRanges: cfg.shiftRoomRanges,
    });

    // 2. Tạo danh sách phòng tách riêng từng khối (không bao giờ trộn 10A với 12A)
    const preState: ExamState = {
      ...state,
      students: sbdStudents,
      roomConfig: {
        ...cfg,
        rule: effectiveCriteria.antiCheatSpread ? 'mixed' : 'alphabet',
        prioritizeFloor1: effectiveCriteria.prioritizeFloor1,
        availableRoomCount: availableRooms,
        maxPerRoom,
        gradeShifts,
        criteria: effectiveCriteria,
        sortType,
        sortDirection,
        randomShuffle: effectiveRandomShuffle,
        randomShuffleSeed: effectiveRandomShuffleSeed,
        autoAssignProctors: autoProctor,
      },
      subjectRoomPlans: plans,
    };

    const alloc = runRoomAllocation(preState, { balanceEvenly: false });

    // 3. Tự động xếp lịch thi — KHÓA CỨNG CA từng khối & TÁI SỬ DỤNG PHÒNG khi không trùng khung giờ
    const baseSchedCfg = createDefaultAutoScheduleConfig(availableRooms);
    const schedCfg: AutoScheduleConfig = {
      ...baseSchedCfg,
      ...(state.autoScheduleConfig || {}),
      availableRooms,
      endDate: overrides?.endDate ?? (state.autoScheduleConfig?.endDate || baseSchedCfg.endDate),
      maxSubjectsPerDayPerGrade:
        overrides?.maxSubjectsPerDayPerGrade ??
        (state.autoScheduleConfig?.maxSubjectsPerDayPerGrade ?? baseSchedCfg.maxSubjectsPerDayPerGrade),
      subjectDurations: {
        ...DEFAULT_SUBJECT_DURATIONS,
        ...(state.autoScheduleConfig?.subjectDurations || {}),
      },
    };

    const schedResult = generateAutoSchedule(plans, schedCfg, {
      gradeShifts,
      shiftRoomRanges: cfg.shiftRoomRanges,
      strictGradeShifts: !overrides?.allowOppositeShiftForFallback,
      allowOppositeShiftForFallback: Boolean(overrides?.allowOppositeShiftForFallback),
      customSubjects,
    });

    // Lọc cảnh báo dời ca cũ từ bộ phẳng allocation.ts để không gây hiểu lầm là lịch thi tự đổi ca
    const filteredAllocWarnings = alloc.warnings.filter((w) => !/tự động dời/i.test(w));

    // Nếu còn môn chưa xếp được theo đúng ca/quy định: KHÔNG tự ý đổi ca và KHÔNG lưu đè lịch thiếu
    if (schedResult.unscheduled.length > 0) {
      setWarnings([...filteredAllocWarnings, ...schedResult.warnings]);
      setUnscheduledList(schedResult.unscheduled);
      setProposals(schedResult.proposals);
      onNotify(
        `Chưa xếp đủ lịch cho ${schedResult.unscheduled.length} môn theo đúng ca đã quy định (hệ thống KHÔNG tự ý đổi ca). Vui lòng xem lý do và chọn đề xuất bên dưới.`,
        'warning'
      );
      return;
    }

    const { entries, warnings: schedWarnings } = schedResult;
    const sessions = convertAutoScheduleToSessions(entries);

    const parseDmyTs = (d: string) => {
      const m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime() : 0;
    };
    const sortedDates = [...new Set(entries.map((e) => e.date).filter(Boolean))].sort(
      (a, b) => parseDmyTs(a) - parseDmyTs(b)
    );
    const syncedExamDate =
      sortedDates.length >= 2
        ? `${sortedDates[0]} – ${sortedDates[sortedDates.length - 1]}`
        : sortedDates[0] || alloc.nextState.meta.examDate;

    let nextState: ExamState = {
      ...alloc.nextState,
      meta: {
        ...alloc.nextState.meta,
        examDate: syncedExamDate,
      },
      roomConfig: {
        ...alloc.nextState.roomConfig,
        gradeShifts,
        availableRoomCount: availableRooms,
        randomShuffle: effectiveRandomShuffle,
        randomShuffleSeed: effectiveRandomShuffleSeed,
      },
      subjectRoomPlans: plans,
      autoScheduleConfig: schedCfg,
      autoSchedule: entries,
      shiftProctorConfig: shiftCfg,
      shiftProctorPlan: undefined,
      proctorConfig: {
        ...state.proctorConfig,
        sessions,
      },
      assignments: {}, // Không gắn sẵn GV vào phòng thi cụ thể (bốc thăm sát giờ thi)
    };

    const allWarnings = [...filteredAllocWarnings, ...schedWarnings];
    let assignedProctorMsg = '';

    // 4. Tự động phân công giám thị theo BUỔI / CA (không gắn phòng trước)
    if (autoProctor && state.proctors.length > 0 && entries.length > 0) {
      const plan = autoAssignShiftProctors(state.proctors, entries, shiftCfg);
      nextState = {
        ...nextState,
        shiftProctorPlan: plan,
      };
      const totalDutyMarks = plan.rows.reduce((sum, r) => sum + (r.totalShifts || 0), 0);
      assignedProctorMsg = ` · Đã phân công ${plan.rows.length} GV (${totalDutyMarks} lượt buổi)`;
    }

    setUnscheduledList([]);
    setProposals([]);
    setWarnings(allWarnings);
    updateState(() => nextState);

    const uniqueDays = new Set(entries.map((e) => e.date)).size;
    const prefix = overrides?.approvedLabel
      ? `Đã áp dụng đề xuất (${overrides.approvedLabel}) — `
      : 'Hoàn tất tự động: ';
    onNotify(
      `${prefix}${alloc.activeRoomsCount} phòng, ${plans.length} môn/khối, rải đều ${uniqueDays} ngày (${entries.length} ca thi)${assignedProctorMsg}.`,
      allWarnings.length > 0 ? 'warning' : 'success'
    );
  };

  const handleRunAuto = () => {
    executeAutoSchedule();
  };

  const handleToggleRandomShuffle = () => {
    if (!randomShuffle) {
      const seedToUse =
        cfg.randomShuffleSeed && cfg.randomShuffleSeed > 0
          ? Math.floor(cfg.randomShuffleSeed)
          : createNewShuffleSeed();
      patchCfg({
        randomShuffle: true,
        randomShuffleSeed: seedToUse,
      });
    } else {
      patchCfg({ randomShuffle: false });
    }
  };

  const handleReshuffle = () => {
    const nextSeed = createNewShuffleSeed();
    if (hasResult) {
      executeAutoSchedule({
        randomShuffle: true,
        randomShuffleSeed: nextSeed,
        approvedLabel: 'Xáo trộn lại ngẫu nhiên',
      });
    } else {
      patchCfg({
        randomShuffle: true,
        randomShuffleSeed: nextSeed,
      });
      onNotify('Đã tạo mã xáo trộn mới. Bấm "Chạy tự động" để áp dụng vào danh sách phòng thi.', 'info');
    }
  };

  const handleApplyProposal = (prop: ScheduleProposal) => {
    if (prop.kind === 'change_shift' && prop.payload.grade && prop.payload.newShift) {
      executeAutoSchedule({
        gradeShifts: {
          ...DEFAULT_GRADE_SHIFTS,
          ...(cfg.gradeShifts || {}),
          [prop.payload.grade]: prop.payload.newShift,
        },
        approvedLabel: `Chuyển Khối ${prop.payload.grade} sang ca ${prop.payload.newShift}`,
      });
      return;
    }
    if (prop.kind === 'allow_opposite_for_unscheduled') {
      executeAutoSchedule({
        allowOppositeShiftForFallback: true,
        approvedLabel: 'Mượn ca đối diện chỉ cho các môn bị kẹt',
      });
      return;
    }
    if (prop.kind === 'extend_end_date' && prop.payload.newEndDate) {
      executeAutoSchedule({
        endDate: prop.payload.newEndDate,
        approvedLabel: `Mở rộng ngày kết thúc đến ${prop.payload.newEndDate}`,
      });
      return;
    }
    if (prop.kind === 'increase_rooms' && prop.payload.newAvailableRooms) {
      executeAutoSchedule({
        availableRooms: prop.payload.newAvailableRooms,
        approvedLabel: `Tăng lên ${prop.payload.newAvailableRooms} phòng thi`,
      });
      return;
    }
    if (prop.kind === 'increase_max_per_day' && prop.payload.newMaxPerDay) {
      executeAutoSchedule({
        maxSubjectsPerDayPerGrade: prop.payload.newMaxPerDay,
        approvedLabel: `Tăng giới hạn lên ${prop.payload.newMaxPerDay} môn/ngày/khối`,
      });
    }
  };

  const hasResult = (state.subjectRoomPlans?.length || 0) > 0 && (state.autoSchedule?.length || 0) > 0;
  const uniqueDatesCount = useMemo(
    () => new Set((state.autoSchedule || []).map((e) => e.date)).size,
    [state.autoSchedule]
  );
  const assignedProctorCount = useMemo(
    () => (state.shiftProctorPlan?.rows || []).reduce((sum, r) => sum + (r.totalShifts || 0), 0),
    [state.shiftProctorPlan]
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="notice-bar mb-0">
        <div className="min-w-0">
          <p className="font-medium text-[var(--primary)]">
            Hệ thống giữ nguyên ca thi từng khối (KHÔNG tự ý đổi ca) và tự tái sử dụng phòng trống khi các môn không trùng giờ (nghỉ ≥ 30 phút). Nếu thiếu chỗ, hệ thống sẽ báo rõ lý do và chờ bạn xác nhận đề xuất.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onGoStep(4)} className="btn btn-sm">
            <ChevronLeft className="h-4 w-4" />
            Quay lại
          </button>
          <button
            type="button"
            disabled={!hasResult}
            onClick={() => onGoStep(6)}
            className="btn btn-primary btn-sm disabled:opacity-50"
          >
            Tiếp tục: Sơ đồ chỗ ngồi
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            1. Kiểu chia &amp; Chiều chia
          </h3>
        </div>
        <div
          className={`grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 transition-opacity ${
            randomShuffle ? 'pointer-events-none select-none opacity-45' : ''
          }`}
          aria-disabled={randomShuffle}
        >
          <div className="flex flex-col gap-2">
            <span className="text-[12.5px] font-semibold text-[#334155]">Kiểu chia chính</span>
            <label className="flex cursor-pointer items-start gap-2 text-[13.5px]">
              <input
                type="radio"
                name="sortType"
                disabled={randomShuffle}
                checked={sortType === 'first_letter'}
                onChange={() => patchCfg({ sortType: 'first_letter' })}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
              />
              <span>Theo chữ cái đầu tiên trong Tên (A–Z tiếng Việt: Tên → Họ → Tên đệm)</span>
            </label>
            <label className="flex cursor-pointer items-start gap-2 text-[13.5px]">
              <input
                type="radio"
                name="sortType"
                disabled={randomShuffle}
                checked={sortType === 'last_letter'}
                onChange={() => patchCfg({ sortType: 'last_letter' })}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
              />
              <span>
                Theo chữ cái cuối cùng trong Tên (A–Z tiếng Việt: ký tự cuối của Tên; trùng thì xếp phụ theo Tên → Họ → Tên đệm)
              </span>
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[12.5px] font-semibold text-[#334155]">Chiều chia</span>
            <label className="flex cursor-pointer items-center gap-2 text-[13.5px]">
              <input
                type="radio"
                name="sortDirection"
                disabled={randomShuffle}
                checked={sortDirection === 'asc'}
                onChange={() => patchCfg({ sortDirection: 'asc' })}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              Từ đầu đến cuối (A → Z / tăng dần)
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[13.5px]">
              <input
                type="radio"
                name="sortDirection"
                disabled={randomShuffle}
                checked={sortDirection === 'desc'}
                onChange={() => patchCfg({ sortDirection: 'desc' })}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              Từ cuối đến đầu (Z → A / giảm dần)
            </label>
          </div>
        </div>
        <div className="border-t border-[var(--border)] bg-[#f8fafc] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleRandomShuffle}
              aria-pressed={randomShuffle}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-semibold transition-colors ${
                randomShuffle
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                  : 'border-[#cbd5e1] bg-white text-[#1e293b] hover:border-[var(--primary)] hover:text-[var(--primary)]'
              }`}
            >
              <span aria-hidden="true" className="text-[12px] leading-none">
                ▴
              </span>
              <span>Chia xáo trộn ngẫu nhiên</span>
            </button>
            {randomShuffle && (
              <button
                type="button"
                onClick={handleReshuffle}
                className="btn btn-sm"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Xáo trộn lại
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[12px] text-[#64748b]">
            Không xáo trộn giữa các khối và các môn thi.
          </p>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            2. Tiêu chí chống gian lận &amp; ưu tiên
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-2.5 p-4">
          <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[var(--border)] bg-white px-3.5 py-2.5 text-[13.5px]">
            <input
              type="checkbox"
              checked={criteria.antiCheatSpread}
              onChange={() => toggleCriteria('antiCheatSpread')}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Giãn cách / trộn xen kẽ lớp chống quay cóp</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[var(--border)] bg-white px-3.5 py-2.5 text-[13.5px]">
            <input
              type="checkbox"
              checked={criteria.prioritizeFloor1}
              onChange={() => toggleCriteria('prioritizeFloor1')}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Ưu tiên phòng Tầng 1 cho HS khó khăn trong di chuyển</span>
          </label>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            3. Phân công coi thi theo buổi / ca (không gắn phòng trước)
          </h3>
          <span className="text-[12px] text-[#64748b]">Phòng coi thi bốc thăm sát giờ thi</span>
        </div>
        <div className="flex flex-col gap-3.5 p-4 text-[13.5px]">
          <label className="flex cursor-pointer items-center gap-2 font-medium text-[#0f172a]">
            <input
              type="checkbox"
              checked={autoProctor}
              onChange={(e) => patchCfg({ autoAssignProctors: e.target.checked })}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>
              Tự động rải đều buổi Sáng / Chiều theo ngày thi ({state.proctors.length} GV đã nhập)
            </span>
          </label>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="form-group mb-0">
              <label className="text-[12px]">Phó CT ĐH [ĐH] / ca</label>
              <input
                type="number"
                min={0}
                max={20}
                className="form-control form-control-sm tabular-nums"
                value={shiftCfg.deputyPerShift}
                onChange={(e) =>
                  patchShiftCfg({ deputyPerShift: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                }
              />
            </div>
            <div className="form-group mb-0">
              <label className="text-[12px]">Giám thị coi [x] / ca</label>
              <input
                type="number"
                min={0}
                max={200}
                className="form-control form-control-sm tabular-nums"
                value={shiftCfg.proctorsPerShift}
                onChange={(e) =>
                  patchShiftCfg({ proctorsPerShift: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                }
              />
            </div>
            <div className="form-group mb-0">
              <label className="text-[12px]">Giám thị HĐ [HĐ] / ca</label>
              <input
                type="number"
                min={0}
                max={20}
                className="form-control form-control-sm tabular-nums"
                value={shiftCfg.corridorPerShift}
                onChange={(e) =>
                  patchShiftCfg({ corridorPerShift: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                }
              />
            </div>
            <div className="form-group mb-0">
              <label className="text-[12px]">Thư ký [x] / ca</label>
              <input
                type="number"
                min={0}
                max={20}
                className="form-control form-control-sm tabular-nums"
                value={shiftCfg.secretaryPerShift}
                onChange={(e) =>
                  patchShiftCfg({ secretaryPerShift: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                }
              />
            </div>
            <div className="form-group mb-0">
              <label className="text-[12px]">Số GV Khảo thí</label>
              <input
                type="number"
                min={0}
                max={20}
                className="form-control form-control-sm tabular-nums"
                value={shiftCfg.examOfficeCount}
                onChange={(e) =>
                  patchShiftCfg({ examOfficeCount: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                }
              />
            </div>
            <div className="form-group mb-0">
              <label className="text-[12px]">Số GV Phách</label>
              <input
                type="number"
                min={0}
                max={20}
                className="form-control form-control-sm tabular-nums"
                value={shiftCfg.codingCount}
                onChange={(e) =>
                  patchShiftCfg({ codingCount: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                }
              />
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => onGoStep(4)} className="btn">
          <ChevronLeft className="h-4 w-4" />
          Quay lại
        </button>
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" onClick={handleRunAuto} className="btn btn-accent">
            <Sparkles className="h-4 w-4" />
            Chạy tự động: Chia phòng, Xếp lịch &amp; Phân công GV
          </button>
          <button
            type="button"
            disabled={!hasResult}
            onClick={() => onGoStep(6)}
            className="btn btn-primary disabled:opacity-50"
          >
            Tiếp tục: Sơ đồ chỗ ngồi
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Chỉ hiện tóm tắt số lượng gọn nhẹ (ẩn hoàn toàn bảng danh sách trung gian) */}
      {hasResult && (
        <div className="stats-strip">
          <div className="stat-cell">
            <span className="stat-label">Kế hoạch Khối / Môn</span>
            <span className="stat-value text-[var(--primary)]">{state.subjectRoomPlans?.length || 0}</span>
            <span className="stat-note">Không bỏ sót môn thi</span>
          </div>
          <div className="stat-cell">
            <span className="stat-label">Ngày thi đã rải đều</span>
            <span className="stat-value text-[var(--accent)]">{uniqueDatesCount} ngày</span>
            <span className="stat-note">{state.autoSchedule?.length || 0} ca thi không trùng lặp</span>
          </div>
          <div className="stat-cell">
            <span className="stat-label">Phòng thi (tách khối)</span>
            <span className="stat-value text-[var(--primary)]">
              {state.rooms.filter((r) => (r.studentIds?.length || 0) > 0).length}
            </span>
            <span className="stat-note">Xem/in chi tiết ở Bước 8</span>
          </div>
          <div className="stat-cell">
            <span className="stat-label">Phân công giám thị</span>
            <span className="stat-value text-[var(--accent)]">{assignedProctorCount} lượt</span>
            <span className="stat-note">Đã ẩn danh sách trung gian</span>
          </div>
        </div>
      )}

      {(unscheduledList.length > 0 || warnings.length > 0) && (
        <div className="rounded-xl border border-[#f59e0b]/60 bg-[#fffbeb] p-4 text-[13px] leading-relaxed text-[#78350f]">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#d97706]" />
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-[#78350f]">
                {unscheduledList.length > 0
                  ? 'Không thể xếp đủ lịch theo quy định hiện tại (Hệ thống KHÔNG tự ý đổi ca)'
                  : 'Cảnh báo lịch thi / Lý do chưa xếp được theo đúng yêu cầu:'}
              </div>
              {unscheduledList.length > 0 && (
                <p className="mt-0.5 text-[12.5px] text-[#92400e]">
                  Hệ thống giữ nguyên ca thi đã cài đặt và chưa lưu đè lịch thiếu. Vui lòng xem chi tiết bên dưới và chọn một đề xuất nếu bạn đồng ý áp dụng.
                </p>
              )}
            </div>
          </div>

          {unscheduledList.length > 0 && (
            <div className="mt-3 rounded-lg border border-[#fde68a] bg-white p-3">
              <div className="mb-2 text-[12.5px] font-semibold text-[#92400e]">
                1. Các môn chưa xếp được ({unscheduledList.length} môn)
              </div>
              <div className="flex flex-col gap-1.5">
                {unscheduledList.map((item) => (
                  <div
                    key={item.planId}
                    className="flex flex-col gap-0.5 rounded-md border border-[#fef3c7] bg-[#fffdf5] px-3 py-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
                  >
                    <div className="shrink-0 font-semibold text-[#0f172a]">
                      {item.subject}{' '}
                      <span className="font-normal text-[#475569]">
                        (K{item.grade}, {item.roomCount}P, khóa Ca {item.lockedShift})
                      </span>
                    </div>
                    <div className="text-[12.5px] text-[#92400e]">{item.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="mt-3 rounded-lg border border-[#fde68a] bg-white/80 p-3 text-[#92400e]">
              <div className="mb-1.5 text-[12.5px] font-semibold text-[#78350f]">
                {unscheduledList.length > 0 ? '2. Đang vướng / Thiếu chỗ nào' : 'Chi tiết'}
              </div>
              {warnings.map((w, i) => (
                <p key={i} className="mt-1 first:mt-0">
                  • {w}
                </p>
              ))}
            </div>
          )}

          {proposals.length > 0 && (
            <div className="mt-3 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] p-3">
              <div className="mb-2 text-[12.5px] font-semibold text-[var(--primary)]">
                3. Đề xuất chỉnh sửa để bạn xác nhận (chỉ áp dụng khi bấm Đồng ý)
              </div>
              <div className="grid grid-cols-1 gap-2.5">
                {proposals.map((prop) => {
                  const solvedAll = prop.remainingAfter === 0;
                  return (
                    <div
                      key={prop.id}
                      className="flex flex-col gap-2.5 rounded-lg border border-[#dbeafe] bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#0f172a]">{prop.title}</span>
                          {solvedAll ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#dcfce7] px-2 py-0.5 text-[11.5px] font-semibold text-[#166534]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Đủ 100%
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md bg-[#fef3c7] px-2 py-0.5 text-[11.5px] font-semibold text-[#92400e]">
                              Còn {prop.remainingAfter} môn
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[12.5px] text-[#475569]">{prop.description}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleApplyProposal(prop)}
                        className="btn btn-primary btn-sm shrink-0 self-start sm:self-center"
                      >
                        Đồng ý &amp; Áp dụng
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => onGoStep(3)}
              className="btn btn-sm"
            >
              <ChevronLeft className="h-4 w-4" />
              Quay lại chỉnh ở Bước 3
            </button>
            <button
              type="button"
              onClick={() => {
                setWarnings([]);
                setUnscheduledList([]);
                setProposals([]);
              }}
              className="btn btn-sm"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
