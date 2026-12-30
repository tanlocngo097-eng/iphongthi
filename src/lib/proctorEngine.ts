import type {
  AssignmentsMap,
  AutoScheduleEntry,
  ExamState,
  Proctor,
  ProctorDutyRole,
  ProctorShiftMark,
  Room,
  SessionPeriod,
  ShiftProctorAssignmentRow,
  ShiftProctorConfig,
  ShiftProctorPlan,
  Student,
} from '../types/exam';
import { formatSessionLabel, parseSubjectsList } from './storage';
import { shuffle } from './utils';

export const DEFAULT_SHIFT_PROCTOR_CONFIG: ShiftProctorConfig = {
  deputyPerShift: 2,
  proctorsPerShift: 18,
  corridorPerShift: 1,
  secretaryPerShift: 1,
  examOfficeCount: 0,
  codingCount: 0,
};

export function getShiftKey(dateDisplay: string, period: SessionPeriod): string {
  return `${dateDisplay}_${period}`;
}

function parseDisplayDateTs(ddmmyyyy: string): number {
  const m = String(ddmmyyyy || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return 0;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
}

/**
 * Tự động phân công giám thị theo BUỔI / CA (không gắn sẵn vào phòng thi cụ thể).
 * Khớp mẫu bảng phân công thực tế:
 * - Phó CT điều hành: ký hiệu "ĐH"
 * - Thư ký: ký hiệu "x"
 * - Khảo thí / Phách: gộp ô ngang ghi nhiệm vụ ("Chuẩn bị ấn chỉ, phách", "In sao đề", "Phách")
 * - Giám thị coi: ký hiệu "x"
 * - Giám thị hành lang / HĐ: ký hiệu "HĐ"
 */
export function autoAssignShiftProctors(
  proctors: Proctor[],
  autoSchedule: AutoScheduleEntry[],
  rawConfig?: Partial<ShiftProctorConfig>
): ShiftProctorPlan {
  const cfg: ShiftProctorConfig = {
    ...DEFAULT_SHIFT_PROCTOR_CONFIG,
    ...(rawConfig || {}),
  };

  // Lấy danh sách ngày thi duy nhất theo thứ tự tăng dần
  const activeShifts: Record<string, { morning: boolean; afternoon: boolean }> = {};
  (autoSchedule || []).forEach((e) => {
    const d = (e.date || '').trim();
    if (!d) return;
    if (!activeShifts[d]) activeShifts[d] = { morning: false, afternoon: false };
    if (e.period === 'Chiều') activeShifts[d].afternoon = true;
    else activeShifts[d].morning = true;
  });

  const dates = Object.keys(activeShifts).sort(
    (a, b) => parseDisplayDateTs(a) - parseDisplayDateTs(b)
  );

  const shiftSlots: Array<{ date: string; period: SessionPeriod; key: string }> = [];
  dates.forEach((d) => {
    if (activeShifts[d].morning) {
      shiftSlots.push({ date: d, period: 'Sáng', key: getShiftKey(d, 'Sáng') });
    }
    if (activeShifts[d].afternoon) {
      shiftSlots.push({ date: d, period: 'Chiều', key: getShiftKey(d, 'Chiều') });
    }
  });

  const totals: Record<string, { dh: number; coi: number; hd: number }> = {};
  dates.forEach((d) => {
    totals[getShiftKey(d, 'Sáng')] = { dh: 0, coi: 0, hd: 0 };
    totals[getShiftKey(d, 'Chiều')] = { dh: 0, coi: 0, hd: 0 };
  });

  if (proctors.length === 0 || shiftSlots.length === 0) {
    return { dates, activeShifts, rows: [], totals };
  }

  const deputyPerShift = Math.max(0, Math.floor(cfg.deputyPerShift || 0));
  const secretaryPerShift = Math.max(0, Math.floor(cfg.secretaryPerShift || 0));
  const corridorPerShift = Math.max(0, Math.floor(cfg.corridorPerShift || 0));
  const proctorsPerShift = Math.max(0, Math.floor(cfg.proctorsPerShift || 0));
  const examOfficeReq = Math.max(0, Math.floor(cfg.examOfficeCount || 0));
  const codingReq = Math.max(0, Math.floor(cfg.codingCount || 0));

  const nShifts = shiftSlots.length;
  const totalGv = proctors.length;
  const hasExplicitRoles = proctors.some((p) => Boolean(p.role));

  let deputyPool: Proctor[] = [];
  let secretaryPool: Proctor[] = [];
  let examOfficePool: Proctor[] = [];
  let codingPool: Proctor[] = [];
  let proctorPool: Proctor[] = [];

  if (hasExplicitRoles) {
    // Ưu tiên đúng cột Nhiệm vụ đã nhập từ Excel / CSV
    deputyPool = proctors.filter((p) => p.role === 'Phó CT');
    secretaryPool = proctors.filter((p) => p.role === 'Thư ký');
    examOfficePool = proctors.filter((p) => p.role === 'Khảo thí');
    codingPool = proctors.filter((p) => p.role === 'Phách');
    proctorPool = proctors.filter((p) => !p.role || p.role === 'Giám thị');
  } else {
    let cursor = 0;

    // Chia pool vai trò hợp lý theo số ca thực tế (giữ đủ người để rải đều ~3–4 buổi/GV)
    const deputyPoolSize =
      deputyPerShift > 0
        ? Math.min(totalGv - cursor, Math.max(deputyPerShift, Math.ceil((deputyPerShift * nShifts) / 3)))
        : 0;
    deputyPool = proctors.slice(cursor, cursor + deputyPoolSize);
    cursor += deputyPoolSize;

    const secretaryPoolSize =
      secretaryPerShift > 0
        ? Math.min(
            totalGv - cursor,
            Math.max(secretaryPerShift, Math.ceil((secretaryPerShift * nShifts) / 3.5))
          )
        : 0;
    secretaryPool = proctors.slice(cursor, cursor + secretaryPoolSize);
    cursor += secretaryPoolSize;

    const examOfficeSize = Math.min(totalGv - cursor, examOfficeReq);
    examOfficePool = proctors.slice(cursor, cursor + examOfficeSize);
    cursor += examOfficeSize;

    const codingSize = Math.min(totalGv - cursor, codingReq);
    codingPool = proctors.slice(cursor, cursor + codingSize);
    cursor += codingSize;

    // Phần còn lại đảm nhiệm Giám thị coi [x] & Giám thị hành lang [HĐ]
    proctorPool = proctors.slice(cursor);
  }

  const loadTotal = new Map<string, number>();
  const loadMorning = new Map<string, number>();
  const loadAfternoon = new Map<string, number>();
  const loadHd = new Map<string, number>();
  const marksMap = new Map<string, Record<string, ProctorShiftMark>>();

  proctors.forEach((p) => {
    loadTotal.set(p.id, 0);
    loadMorning.set(p.id, 0);
    loadAfternoon.set(p.id, 0);
    loadHd.set(p.id, 0);
    marksMap.set(p.id, {});
  });

  const pickLeastLoaded = (
    pool: Proctor[],
    need: number,
    period: SessionPeriod,
    usedInShift: Set<string>,
    preferLowHd = false
  ): Proctor[] => {
    if (need <= 0 || pool.length === 0) return [];
    const chosen: Proctor[] = [];
    for (let k = 0; k < need; k += 1) {
      const avail = pool.filter((p) => !usedInShift.has(p.id));
      if (avail.length === 0) break;
      const shuffled = shuffle(avail);
      shuffled.sort((a, b) => {
        if (preferLowHd) {
          const hdDiff = (loadHd.get(a.id) || 0) - (loadHd.get(b.id) || 0);
          if (hdDiff !== 0) return hdDiff;
        }
        const totDiff = (loadTotal.get(a.id) || 0) - (loadTotal.get(b.id) || 0);
        if (totDiff !== 0) return totDiff;
        const pLoadA = period === 'Sáng' ? loadMorning.get(a.id) || 0 : loadAfternoon.get(a.id) || 0;
        const pLoadB = period === 'Sáng' ? loadMorning.get(b.id) || 0 : loadAfternoon.get(b.id) || 0;
        return pLoadA - pLoadB;
      });
      const pick = shuffled[0];
      chosen.push(pick);
      usedInShift.add(pick.id);
    }
    return chosen;
  };

  const applyMark = (p: Proctor, shiftKey: string, period: SessionPeriod, mark: ProctorShiftMark) => {
    const m = marksMap.get(p.id);
    if (!m) return;
    m[shiftKey] = mark;
    loadTotal.set(p.id, (loadTotal.get(p.id) || 0) + 1);
    if (period === 'Sáng') loadMorning.set(p.id, (loadMorning.get(p.id) || 0) + 1);
    else loadAfternoon.set(p.id, (loadAfternoon.get(p.id) || 0) + 1);
    if (mark === 'HĐ') loadHd.set(p.id, (loadHd.get(p.id) || 0) + 1);
  };

  shiftSlots.forEach((slot) => {
    const usedInShift = new Set<string>();

    // 1. Phó CT điều hành [ĐH]
    const deputies = pickLeastLoaded(deputyPool, deputyPerShift, slot.period, usedInShift);
    deputies.forEach((p) => applyMark(p, slot.key, slot.period, 'ĐH'));
    totals[slot.key].dh = deputies.length;

    // 2. Thư ký [x]
    const secretaries = pickLeastLoaded(secretaryPool, secretaryPerShift, slot.period, usedInShift);
    secretaries.forEach((p) => applyMark(p, slot.key, slot.period, 'x'));

    // 3. Giám thị hành lang [HĐ]
    const corridors = pickLeastLoaded(proctorPool, corridorPerShift, slot.period, usedInShift, true);
    corridors.forEach((p) => applyMark(p, slot.key, slot.period, 'HĐ'));
    totals[slot.key].hd = corridors.length;

    // 4. Giám thị coi [x]
    const invigilators = pickLeastLoaded(proctorPool, proctorsPerShift, slot.period, usedInShift);
    invigilators.forEach((p) => applyMark(p, slot.key, slot.period, 'x'));
    totals[slot.key].coi = invigilators.length;
  });

  const rows: ShiftProctorAssignmentRow[] = [];
  let stt = 1;

  const pushRoleRows = (
    pool: Proctor[],
    role: ProctorDutyRole,
    getMergedTask?: (p: Proctor, idx: number) => string | undefined
  ) => {
    pool.forEach((p, idx) => {
      const mergedTask = getMergedTask ? getMergedTask(p, idx) : undefined;
      const marks = marksMap.get(p.id) || {};
      const totalShifts = mergedTask
        ? 0
        : Object.values(marks).filter((v) => v === 'ĐH' || v === 'x' || v === 'HĐ').length;
      rows.push({
        stt: stt++,
        proctorId: p.id,
        fullName: p.fullName,
        role,
        mergedTask,
        marks,
        totalShifts,
      });
    });
  };

  pushRoleRows(deputyPool, 'Phó CT');
  pushRoleRows(secretaryPool, 'Thư ký');
  pushRoleRows(examOfficePool, 'Khảo thí', (p, idx) =>
    p.note && p.note.trim() ? p.note.trim() : idx === 1 ? 'In sao đề' : 'Chuẩn bị ấn chỉ, phách'
  );
  pushRoleRows(codingPool, 'Phách', (p) => (p.note && p.note.trim() ? p.note.trim() : 'Phách'));
  pushRoleRows(proctorPool, 'Giám thị');

  return { dates, activeShifts, rows, totals };
}

export function getRoomClassSet(
  room: Room,
  studentMap: Record<string, Student>
): Set<string> {
  const set = new Set<string>();
  (room.studentIds || []).forEach((sid) => {
    const st = studentMap[sid];
    if (st && st.className) set.add(st.className.toUpperCase());
  });
  return set;
}

export function getClassConflicts(
  proctor: Proctor | undefined,
  roomClassSet: Set<string>
): string[] {
  if (!proctor || !Array.isArray(proctor.teachingClasses)) return [];
  return proctor.teachingClasses.filter((cls) => roomClassSet.has(cls.toUpperCase()));
}

export interface ProctorCellDiagnostic {
  hardErrors: string[]; // Trùng ca thi (lỗi bắt buộc phải sửa)
  classNotes: string[]; // Trùng lớp CN/dạy (chỉ để tham khảo)
}

export interface ProctorStatsItem {
  gt1: number;
  gt2: number;
  total: number;
  items: string[];
}

export interface ProctorAnalysis {
  stats: Record<string, ProctorStatsItem>;
  cellDiagnostics: Record<string, Record<string, ProctorCellDiagnostic[]>>;
  hardConflictCount: number;
  classOverlapRefCount: number;
  roomClassSets: Record<string, Set<string>>;
}

export function getRoomsForSession(
  rooms: Room[],
  comboFilter?: string,
  grade?: string
): Room[] {
  let active = rooms.filter((r) => (r.studentIds?.length || 0) > 0);
  if (grade && (grade === '10' || grade === '11' || grade === '12')) {
    const byGrade = active.filter(
      (r) =>
        (r.comboLabel && r.comboLabel.includes(`Khối ${grade}`)) ||
        (r.name && r.name.includes(`K${grade}`))
    );
    if (byGrade.length > 0) active = byGrade;
  }
  if (!comboFilter || comboFilter === 'ALL') return active;
  return active.filter((r) => {
    if (!r.comboLabel) return true;
    if (r.comboLabel === comboFilter) return true;
    return parseSubjectsList(r.comboLabel).includes(comboFilter);
  });
}

export function analyzeProctorAssignments(state: ExamState): ProctorAnalysis {
  const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
  const proctorMap: Record<string, Proctor> = {};
  state.proctors.forEach((p) => {
    proctorMap[p.id] = p;
  });
  const studentMap: Record<string, Student> = {};
  state.students.forEach((s) => {
    studentMap[s.id] = s;
  });
  const roomClassSets: Record<string, Set<string>> = {};
  rooms.forEach((r) => {
    roomClassSets[r.id] = getRoomClassSet(r, studentMap);
  });

  const stats: Record<string, ProctorStatsItem> = {};
  state.proctors.forEach((p) => {
    stats[p.id] = { gt1: 0, gt2: 0, total: 0, items: [] };
  });

  const cellDiagnostics: Record<string, Record<string, ProctorCellDiagnostic[]>> = {};
  let hardConflictCount = 0;
  let classOverlapRefCount = 0;
  const perRoom: 1 | 2 = state.proctorConfig.proctorsPerRoom === 1 ? 1 : 2;

  state.proctorConfig.sessions.forEach((sess) => {
    const sessRooms = getRoomsForSession(rooms, sess.comboFilter);
    const sessRoomIds = new Set(sessRooms.map((r) => r.id));
    cellDiagnostics[sess.id] = {};
    const sessCounts: Record<string, number> = {};
    sessRooms.forEach((room) => {
      const assigned = state.assignments?.[sess.id]?.[room.id] || [];
      assigned.slice(0, perRoom).forEach((pid) => {
        if (pid) sessCounts[pid] = (sessCounts[pid] || 0) + 1;
      });
    });

    const label = formatSessionLabel(sess);

    rooms.forEach((room) => {
      cellDiagnostics[sess.id][room.id] = [];
      if (!sessRoomIds.has(room.id)) return;
      const assigned = state.assignments?.[sess.id]?.[room.id] || [];
      for (let slot = 0; slot < perRoom; slot += 1) {
        const pid = assigned[slot] || '';
        const hardErrors: string[] = [];
        const classNotes: string[] = [];

        if (pid && proctorMap[pid]) {
          const p = proctorMap[pid];
          if (sessCounts[pid] > 1) {
            hardErrors.push('Trùng ca thi');
          }
          const overlaps = getClassConflicts(p, roomClassSets[room.id]);
          if (overlaps.length > 0) {
            classNotes.push(`Tham khảo: có HS ${overlaps.join(', ')}`);
          }
          if (stats[pid]) {
            if (slot === 0) stats[pid].gt1 += 1;
            else stats[pid].gt2 += 1;
            stats[pid].total += 1;
            stats[pid].items.push(`${label} · ${room.name} (GT${slot + 1})`);
          }
        }
        cellDiagnostics[sess.id][room.id][slot] = { hardErrors, classNotes };
        if (hardErrors.length > 0) hardConflictCount += 1;
        if (classNotes.length > 0) classOverlapRefCount += 1;
      }
    });
  });

  return {
    stats,
    cellDiagnostics,
    hardConflictCount,
    classOverlapRefCount,
    roomClassSets,
  };
}

export interface AutoAssignResult {
  assignments: AssignmentsMap;
  emptySlots: number;
  classOverlapCount: number;
  overMaxCount: number;
}

export function autoAssignProctors(state: ExamState): AutoAssignResult {
  const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
  const proctors = state.proctors;
  const perRoom: 1 | 2 = state.proctorConfig.proctorsPerRoom === 1 ? 1 : 2;
  const studentMap: Record<string, Student> = {};
  state.students.forEach((s) => {
    studentMap[s.id] = s;
  });

  const loadCount: Record<string, number> = {};
  proctors.forEach((p) => {
    loadCount[p.id] = 0;
  });

  const assignments: AssignmentsMap = {};
  let emptySlots = 0;
  let classOverlapCount = 0;
  let overMaxCount = 0;

  state.proctorConfig.sessions.forEach((sess) => {
    assignments[sess.id] = {};
    const usedInSession = new Set<string>();
    const sessRooms = shuffle(getRoomsForSession(rooms, sess.comboFilter, sess.grade));

    sessRooms.forEach((room) => {
      const roomClasses = getRoomClassSet(room, studentMap);
      const slotProctors: string[] = [];

      for (let slot = 0; slot < perRoom; slot += 1) {
        const freeCandidates = proctors.filter((p) => !usedInSession.has(p.id));
        if (freeCandidates.length === 0) {
          slotProctors.push('');
          emptySlots += 1;
          continue;
        }

        const hasCap = (p: Proctor) => !p.maxSessions || p.maxSessions <= 0 || loadCount[p.id] < p.maxSessions;
        const noOverlap = (p: Proctor) => getClassConflicts(p, roomClasses).length === 0;

        let pool = freeCandidates.filter((p) => noOverlap(p) && hasCap(p));
        if (!pool.length) {
          pool = freeCandidates.filter(noOverlap);
          if (pool.length) overMaxCount += 1;
        }
        if (!pool.length) {
          pool = freeCandidates.filter(hasCap);
          if (pool.length) classOverlapCount += 1;
        }
        if (!pool.length) {
          pool = freeCandidates;
          classOverlapCount += 1;
          overMaxCount += 1;
        }

        const minLoad = Math.min(...pool.map((p) => loadCount[p.id]));
        const leastLoaded = pool.filter((p) => loadCount[p.id] === minLoad);
        const chosen = leastLoaded[Math.floor(Math.random() * leastLoaded.length)];

        slotProctors.push(chosen.id);
        usedInSession.add(chosen.id);
        loadCount[chosen.id] += 1;
      }

      assignments[sess.id][room.id] = slotProctors;
    });
  });

  return { assignments, emptySlots, classOverlapCount, overMaxCount };
}
