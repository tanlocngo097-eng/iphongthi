import type {
  ExamState,
  FillOrder,
  GradeShiftsMap,
  Room,
  RoomConfig,
  RoomLayout,
  SessionPeriod,
  Student,
} from '../types/exam';
import { DEFAULT_GRADE_SHIFTS, extractGradeFromClassName } from './storage';
import {
  assignFixedGradeSbds,
  combineSeed,
  compareStudentsByNameRule,
  fisherYatesShuffle,
} from './subjectRooms';
import { compareVN, sortStudentsVN, uid } from './utils';

function isValidFixedGradeSbd(sbd: string | undefined): boolean {
  return /^(10|11|12|99)\d{4,}$/.test(String(sbd || '').trim());
}

function getGradeShifts(cfg: RoomConfig): GradeShiftsMap {
  return {
    '10': cfg.gradeShifts?.['10'] === 'Sáng' ? 'Sáng' : cfg.gradeShifts?.['10'] === 'Chiều' ? 'Chiều' : DEFAULT_GRADE_SHIFTS['10'],
    '11': cfg.gradeShifts?.['11'] === 'Chiều' ? 'Chiều' : cfg.gradeShifts?.['11'] === 'Sáng' ? 'Sáng' : DEFAULT_GRADE_SHIFTS['11'],
    '12': cfg.gradeShifts?.['12'] === 'Chiều' ? 'Chiều' : cfg.gradeShifts?.['12'] === 'Sáng' ? 'Sáng' : DEFAULT_GRADE_SHIFTS['12'],
  };
}

function getStudentPreferredShift(student: Student, gradeShifts: GradeShiftsMap): SessionPeriod {
  const g = extractGradeFromClassName(student.className);
  if (g) return gradeShifts[g];
  return 'Sáng';
}

function getDominantShiftForRoom(
  room: Room,
  studentMap: Record<string, Student>,
  gradeShifts: GradeShiftsMap
): SessionPeriod {
  let sang = 0;
  let chieu = 0;
  room.studentIds.forEach((sid) => {
    const s = studentMap[sid];
    if (!s) return;
    if (getStudentPreferredShift(s, gradeShifts) === 'Chiều') chieu += 1;
    else sang += 1;
  });
  return chieu > sang ? 'Chiều' : 'Sáng';
}

function slotMeta(slotIdx: number): { shift: SessionPeriod; sessionSlot: string } {
  const shift: SessionPeriod = slotIdx % 2 === 0 ? 'Sáng' : 'Chiều';
  const round = Math.floor(slotIdx / 2) + 1;
  return { shift, sessionSlot: `Ca ${round}` };
}

function orderGroupStudents(
  students: Student[],
  cfg: RoomConfig,
  groupSalt = ''
): Student[] {
  if (cfg.randomShuffle) {
    return fisherYatesShuffle(
      students,
      combineSeed(cfg.randomShuffleSeed || 1, groupSalt || 'default')
    );
  }
  const criteria = cfg.criteria;
  const sortType = cfg.sortType === 'last_letter' ? 'last_letter' : 'first_letter';
  const dir = cfg.sortDirection || 'asc';

  const baseSort = (list: Student[]) => {
    const arr = [...list].sort((a, b) => compareStudentsByNameRule(a, b, sortType));
    return dir === 'desc' ? arr.reverse() : arr;
  };

  if (cfg.rule === 'mixed' || criteria?.antiCheatSpread) {
    return interleaveByClass(baseSort(students));
  }
  return baseSort(students);
}

export function buildSbd(
  cfg: RoomConfig,
  roomIdx: number,
  idxInRoom: number,
  globalIdx: number
): string {
  const digits = Math.max(4, Math.min(8, Number(cfg.sbdDigits) || 4));
  const start = Math.max(1, Number(cfg.sbdStart) || 1);
  if (cfg.sbdMode === 'per_room') {
    const num = String(start + idxInRoom).padStart(digits, '0');
    return `${String(roomIdx + 1).padStart(2, '0')}${num}`;
  }
  const num = String(start + globalIdx).padStart(digits, '0');
  return num;
}

export function previewSbdRange(cfg: RoomConfig, eligibleCount: number): {
  first: string;
  last: string;
} {
  const total = Math.max(1, eligibleCount);
  const first = buildSbd(cfg, 0, 0, 0);
  const last =
    cfg.sbdMode === 'per_room'
      ? `${buildSbd(cfg, 0, Math.min(23, total - 1), 0)} | P02: ${buildSbd(cfg, 1, 0, 0)}`
      : buildSbd(cfg, 0, 0, total - 1);
  return { first, last };
}

export function buildSeatFillOrder(
  aisles: number,
  desksPerAisle: number,
  seatsPerDesk: number,
  fillOrder: FillOrder
): number[] {
  const order: number[] = [];
  if (fillOrder === 'vertical') {
    for (let a = 0; a < aisles; a += 1) {
      for (let d = 0; d < desksPerAisle; d += 1) {
        for (let sp = 0; sp < seatsPerDesk; sp += 1) {
          order.push((a * desksPerAisle + d) * seatsPerDesk + sp);
        }
      }
    }
  } else if (fillOrder === 'horizontal') {
    for (let d = 0; d < desksPerAisle; d += 1) {
      for (let a = 0; a < aisles; a += 1) {
        for (let sp = 0; sp < seatsPerDesk; sp += 1) {
          order.push((a * desksPerAisle + d) * seatsPerDesk + sp);
        }
      }
    }
  } else if (fillOrder === 'zigzag_row') {
    // Ziczac theo hàng ngang (hình rắn qua từng hàng bàn): bàn chẵn trái→phải, bàn lẻ phải→trái
    for (let d = 0; d < desksPerAisle; d += 1) {
      if (d % 2 === 0) {
        for (let a = 0; a < aisles; a += 1) {
          for (let sp = 0; sp < seatsPerDesk; sp += 1) {
            order.push((a * desksPerAisle + d) * seatsPerDesk + sp);
          }
        }
      } else {
        for (let a = aisles - 1; a >= 0; a -= 1) {
          for (let sp = seatsPerDesk - 1; sp >= 0; sp -= 1) {
            order.push((a * desksPerAisle + d) * seatsPerDesk + sp);
          }
        }
      }
    }
  } else {
    // Ziczac theo dãy (hình rắn qua từng cột): dãy chẵn từ bục giảng xuống, dãy lẻ từ cuối lên
    for (let a = 0; a < aisles; a += 1) {
      if (a % 2 === 0) {
        for (let d = 0; d < desksPerAisle; d += 1) {
          for (let sp = 0; sp < seatsPerDesk; sp += 1) {
            order.push((a * desksPerAisle + d) * seatsPerDesk + sp);
          }
        }
      } else {
        for (let d = desksPerAisle - 1; d >= 0; d -= 1) {
          for (let sp = seatsPerDesk - 1; sp >= 0; sp -= 1) {
            order.push((a * desksPerAisle + d) * seatsPerDesk + sp);
          }
        }
      }
    }
  }
  return order;
}

function avoidSameClassOrder(
  studentIds: string[],
  studentMap: Record<string, Student>
): string[] {
  const byClass = new Map<string, string[]>();
  studentIds.forEach((id) => {
    const cls = studentMap[id]?.className || 'KHAC';
    if (!byClass.has(cls)) byClass.set(cls, []);
    byClass.get(cls)!.push(id);
  });
  const buckets = [...byClass.entries()]
    .map(([cls, list]) => ({ cls, list, idx: 0 }))
    .sort((a, b) => compareVN(a.cls, b.cls));
  const out: string[] = [];
  let lastCls = '';
  while (out.length < studentIds.length) {
    const avail = buckets.filter((b) => b.idx < b.list.length);
    if (!avail.length) break;
    avail.sort((a, b) => {
      const remA = a.list.length - a.idx;
      const remB = b.list.length - b.idx;
      if (remB !== remA) return remB - remA;
      return compareVN(a.cls, b.cls);
    });
    const pick = avail.find((b) => b.cls !== lastCls) || avail[0];
    out.push(pick.list[pick.idx]);
    pick.idx += 1;
    lastCls = pick.cls;
  }
  return out;
}

export function buildRoomLayout(
  room: Room,
  defaults: {
    aisles: number;
    desksPerAisle: number;
    seatsPerDesk: number;
    fillOrder: FillOrder;
    avoidSameClassAdjacent?: boolean;
    studentMap?: Record<string, Student>;
  }
): RoomLayout {
  const aisles = Math.max(1, Math.min(8, Number(defaults.aisles) || 3));
  const seatsPerDesk = defaults.seatsPerDesk === 1 ? 1 : 2;
  const fillOrder: FillOrder = defaults.fillOrder || 'zigzag';
  let desksPerAisle = Math.max(1, Math.min(16, Number(defaults.desksPerAisle) || 4));
  const count = (room.studentIds || []).length;

  while (aisles * desksPerAisle * seatsPerDesk < count) {
    desksPerAisle += 1;
  }

  const orderedIds =
    defaults.avoidSameClassAdjacent && defaults.studentMap
      ? avoidSameClassOrder(room.studentIds || [], defaults.studentMap)
      : room.studentIds || [];

  const totalSeats = aisles * desksPerAisle * seatsPerDesk;
  const seats: Array<string | null> = new Array(totalSeats).fill(null);
  const order = buildSeatFillOrder(aisles, desksPerAisle, seatsPerDesk, fillOrder);
  for (let i = 0; i < count; i += 1) {
    if (order[i] !== undefined) {
      seats[order[i]] = orderedIds[i];
    }
  }

  return { aisles, desksPerAisle, seatsPerDesk, fillOrder, seats };
}

function interleaveByClass(students: Student[]): Student[] {
  const byClass = new Map<string, Student[]>();
  students.forEach((s) => {
    const k = s.className || 'KHAC';
    if (!byClass.has(k)) byClass.set(k, []);
    byClass.get(k)!.push(s);
  });

  const buckets = [...byClass.entries()]
    .map(([cls, list]) => ({ cls, list: sortStudentsVN(list), idx: 0 }))
    .sort((a, b) => compareVN(a.cls, b.cls));

  const result: Student[] = [];
  let lastCls: string | null = null;
  while (result.length < students.length) {
    const available = buckets.filter((b) => b.idx < b.list.length);
    if (!available.length) break;
    available.sort((a, b) => {
      const remA = a.list.length - a.idx;
      const remB = b.list.length - b.idx;
      if (remB !== remA) return remB - remA;
      return compareVN(a.cls, b.cls);
    });
    const pick = available.find((b) => b.cls !== lastCls) || available[0];
    result.push(pick.list[pick.idx]);
    pick.idx += 1;
    lastCls = pick.cls;
  }
  return result;
}

export interface AllocationResult {
  nextState: ExamState;
  assignedCount: number;
  activeRoomsCount: number;
  unplacedCount: number;
  warnings: string[];
  ruleName: string;
}

/**
 * Thuật toán chia phòng thi & đánh SBD thông minh:
 * - alphabet: A-B-C nối tiếp toàn khối
 * - mixed: trộn đan xen các lớp chống quay cóp
 * - combo: xếp chung phòng cho HS khác lớp có cùng môn / tổ hợp thi tập trung
 * - Luôn ưu tiên phòng Tầng 1 cho HS gắn thẻ Khuyết tật khi bật prioritizeFloor1
 */
export function runRoomAllocation(
  state: ExamState,
  options: { balanceEvenly?: boolean } = {}
): AllocationResult {
  const cfg = state.roomConfig;
  const gradeShifts = getGradeShifts(cfg);
  const availableCapRooms = Math.max(0, Math.floor(Number(cfg.availableRoomCount) || 0));
  const students = state.students.map((s) => ({ ...s, roomId: '', sbd: '' }));
  const eligible = students.filter((s) => !s.isExempt);
  const warnings: string[] = [];

  if (eligible.length === 0) {
    return {
      nextState: state,
      assignedCount: 0,
      activeRoomsCount: 0,
      unplacedCount: 0,
      warnings: ['Không có học sinh đủ điều kiện dự thi để chia phòng.'],
      ruleName: '',
    };
  }

  const studentMap: Record<string, Student> = {};
  students.forEach((s) => {
    studentMap[s.id] = s;
  });

  // ==============================================================
  // NHÁNH 1: Có giới hạn "Số phòng thi hiện có" -> Tự động xếp theo
  // ca Sáng/Chiều từng khối và dời ca khi vượt sức chứa phòng/ca
  // ==============================================================
  if (availableCapRooms > 0) {
    const baseCap = Math.max(
      1,
      Number(cfg.maxPerRoom) || Number(state.rooms[0]?.capacity) || 24
    );
    const existingFloor1Count = state.rooms
      .slice(0, availableCapRooms)
      .filter((r) => Number(r.floor) === 1).length;
    const defaultFloor1Count =
      existingFloor1Count > 0
        ? Math.min(availableCapRooms, existingFloor1Count)
        : Math.min(
            availableCapRooms,
            Math.max(2, Math.ceil(eligible.filter((s) => s.isDisability).length / baseCap) || 1)
          );

    const getPhysTemplate = (physIdx: number) => {
      const existing = state.rooms[physIdx];
      return {
        capacity: Math.max(1, Number(existing?.capacity) || baseCap),
        floor: existing
          ? Number(existing.floor) || (physIdx < defaultFloor1Count ? 1 : 2)
          : physIdx < defaultFloor1Count
            ? 1
            : 2,
      };
    };

    const usedPerSlot = new Map<number, number>();
    const allocatedRooms: Room[] = [];
    const overflowStats = new Map<string, { rooms: number; students: number }>();

    const nextSlotForPreferred = (prefSlot: number): number => {
      let s = prefSlot;
      while ((usedPerSlot.get(s) || 0) >= availableCapRooms) {
        s += 1;
      }
      return s;
    };

    const createRoomInSlot = (
      slotIdx: number,
      prefShift: SessionPeriod,
      preferFloor1: boolean,
      gradeTag = '',
      forcedRoomNumber?: number
    ): Room => {
      const actualSlot = nextSlotForPreferred(slotIdx);
      const { shift, sessionSlot } = slotMeta(actualSlot);
      const usedIdx = usedPerSlot.get(actualSlot) || 0;
      usedPerSlot.set(actualSlot, usedIdx + 1);

      let physIdx = usedIdx;
      if (preferFloor1 && defaultFloor1Count > 0) {
        physIdx = usedIdx % availableCapRooms;
      }
      const tpl = getPhysTemplate(physIdx);
      const overflowed = actualSlot !== slotIdx || shift !== prefShift;
      const roomNum = forcedRoomNumber && forcedRoomNumber > 0 ? forcedRoomNumber : usedIdx + 1;
      const tag = gradeTag ? `K${gradeTag} · ${shift}` : shift;
      const room: Room = {
        id: uid('room'),
        name: `Phòng ${String(roomNum).padStart(2, '0')} (${tag}${actualSlot >= 2 ? ` · ${sessionSlot}` : ''})`,
        floor: preferFloor1 ? 1 : tpl.floor,
        capacity: tpl.capacity,
        comboLabel: '',
        studentIds: [],
        layout: null,
        shift,
        sessionSlot,
        overflowed,
      };
      allocatedRooms.push(room);
      return room;
    };

    const placeChunkList = (
      pool: Student[],
      prefShift: SessionPeriod,
      comboLabel: string,
      gradeTag = ''
    ) => {
      if (pool.length === 0) return;
      const prefSlot = prefShift === 'Chiều' ? 1 : 0;
      const dis = cfg.prioritizeFloor1 ? pool.filter((s) => s.isDisability) : [];
      const norm = cfg.prioritizeFloor1 ? pool.filter((s) => !s.isDisability) : pool;
      const ordered = orderGroupStudents(dis, cfg).concat(orderGroupStudents(norm, cfg));

      const rangeCfg =
        gradeTag === '10' || gradeTag === '11' || gradeTag === '12'
          ? cfg.shiftRoomRanges?.[prefShift]?.[gradeTag]
          : undefined;
      const startNum = rangeCfg?.from && rangeCfg.from > 0 ? Math.floor(rangeCfg.from) : undefined;

      const totalForGroup = ordered.length;
      const roomsNeeded = Math.max(1, Math.ceil(totalForGroup / baseCap));
      const baseEach = options.balanceEvenly ? Math.floor(totalForGroup / roomsNeeded) : baseCap;
      const remainder = options.balanceEvenly ? totalForGroup % roomsNeeded : 0;

      let ptr = 0;
      for (let r = 0; r < roomsNeeded && ptr < totalForGroup; r += 1) {
        const needF1 = cfg.prioritizeFloor1 && ordered[ptr].isDisability;
        const room = createRoomInSlot(
          prefSlot,
          prefShift,
          needF1,
          gradeTag,
          startNum !== undefined ? startNum + r : undefined
        );
        const cap = Math.max(1, room.capacity);
        let take = cap;
        if (options.balanceEvenly) {
          const isExtra =
            cfg.remainderPlacement === 'end'
              ? r >= roomsNeeded - remainder
              : r < remainder;
          take = Math.min(cap, baseEach + (isExtra ? 1 : 0));
        }
        const chunk = ordered.slice(ptr, ptr + take);
        room.comboLabel = comboLabel;
        room.studentIds = (cfg.rule === 'alphabet' ? sortStudentsVN(chunk) : chunk).map((s) => s.id);
        ptr += chunk.length;

        if (room.overflowed) {
          const key = `${prefShift}→${room.shift} (${room.sessionSlot})`;
          const prev = overflowStats.get(key) || { rooms: 0, students: 0 };
          overflowStats.set(key, { rooms: prev.rooms + 1, students: prev.students + chunk.length });
        }
      }
      // Nếu còn dư do sức chứa phòng lẻ nhỏ hơn baseCap
      while (ptr < totalForGroup) {
        const room = createRoomInSlot(prefSlot, prefShift, false);
        const chunk = ordered.slice(ptr, ptr + Math.max(1, room.capacity));
        room.comboLabel = comboLabel;
        room.studentIds = chunk.map((s) => s.id);
        ptr += chunk.length;
        if (room.overflowed) {
          const key = `${prefShift}→${room.shift} (${room.sessionSlot})`;
          const prev = overflowStats.get(key) || { rooms: 0, students: 0 };
          overflowStats.set(key, { rooms: prev.rooms + 1, students: prev.students + chunk.length });
        }
      }
    };

    const byShift: Record<SessionPeriod, Student[]> = { Sáng: [], Chiều: [] };
    eligible.forEach((s) => {
      byShift[getStudentPreferredShift(s, gradeShifts)].push(s);
    });

    interface PendingGroup {
      pool: Student[];
      prefShift: SessionPeriod;
      comboLabel: string;
      gradeTag: string;
    }

    const buildGroupsForShift = (shift: SessionPeriod): PendingGroup[] => {
      const shiftStudents = byShift[shift];
      if (!shiftStudents.length) return [];

      // TUYỆT ĐỐI TÁCH RIÊNG TỪNG KHỐI (không bao giờ trộn 10A với 12A trong cùng 1 phòng!)
      const byGrade = new Map<string, Student[]>();
      if (cfg.criteria?.separateGrades !== false) {
        shiftStudents.forEach((s) => {
          const g = extractGradeFromClassName(s.className) || 'KHAC';
          if (!byGrade.has(g)) byGrade.set(g, []);
          byGrade.get(g)!.push(s);
        });
      } else {
        byGrade.set('', shiftStudents);
      }

      const orderedGrades = [...byGrade.keys()].sort((a, b) => Number(a || 99) - Number(b || 99));
      const out: PendingGroup[] = [];

      orderedGrades.forEach((gradeTag) => {
        const gStudents = byGrade.get(gradeTag)!;
        if (cfg.rule === 'combo') {
          const comboGroups = new Map<string, Student[]>();
          gStudents.forEach((s) => {
            const key = s.subjectCombo?.trim() || 'Chưa phân tổ hợp';
            if (!comboGroups.has(key)) comboGroups.set(key, []);
            comboGroups.get(key)!.push(s);
          });
          const sortedCombos = [...comboGroups.keys()].sort(compareVN);
          if (cfg.prioritizeFloor1) {
            sortedCombos.sort((a, b) => {
              const disA = comboGroups.get(a)!.some((s) => s.isDisability) ? 1 : 0;
              const disB = comboGroups.get(b)!.some((s) => s.isDisability) ? 1 : 0;
              if (disB !== disA) return disB - disA;
              return compareVN(a, b);
            });
          }
          sortedCombos.forEach((comboName) => {
            out.push({
              pool: comboGroups.get(comboName)!,
              prefShift: shift,
              comboLabel: gradeTag ? `Khối ${gradeTag} · ${comboName}` : comboName,
              gradeTag,
            });
          });
        } else {
          out.push({
            pool: gStudents,
            prefShift: shift,
            comboLabel: gradeTag ? `Khối ${gradeTag}` : '',
            gradeTag,
          });
        }
      });
      return out;
    };

    // Pass 1: Xếp trước vào đúng ca ưu tiên của từng buổi (giữ riêng từng khối!)
    const overflowQueue: PendingGroup[] = [];
    (['Sáng', 'Chiều'] as SessionPeriod[]).forEach((shift) => {
      const prefSlot = shift === 'Chiều' ? 1 : 0;
      const groups = buildGroupsForShift(shift);
      groups.forEach((grp) => {
        const dis = cfg.prioritizeFloor1 ? grp.pool.filter((s) => s.isDisability) : [];
        const norm = cfg.prioritizeFloor1 ? grp.pool.filter((s) => !s.isDisability) : grp.pool;
        const ordered = orderGroupStudents(dis, cfg).concat(orderGroupStudents(norm, cfg));
        const usedNow = usedPerSlot.get(prefSlot) || 0;
        const freeRoomsInPref = Math.max(0, availableCapRooms - usedNow);
        if (freeRoomsInPref === 0) {
          overflowQueue.push({ ...grp, pool: ordered });
          return;
        }
        const totalForGroup = ordered.length;
        const maxTakeInPref = freeRoomsInPref * baseCap;
        if (totalForGroup <= maxTakeInPref) {
          placeChunkList(ordered, shift, grp.comboLabel, grp.gradeTag);
        } else {
          const stayPool = ordered.slice(0, maxTakeInPref);
          const overflowPool = ordered.slice(maxTakeInPref);
          placeChunkList(stayPool, shift, grp.comboLabel, grp.gradeTag);
          overflowQueue.push({ ...grp, pool: overflowPool });
        }
      });
    });

    // Pass 2: Tự động dời phần dư sang buổi/ca kế tiếp (vẫn giữ riêng từng khối!)
    overflowQueue.forEach((grp) => {
      placeChunkList(grp.pool, grp.prefShift, grp.comboLabel, grp.gradeTag);
    });

    if (overflowStats.size > 0) {
      overflowStats.forEach((st, label) => {
        warnings.push(
          `Vượt ${availableCapRooms} phòng/ca: hệ thống đã tự động dời ${st.rooms} phòng (${st.students} thí sinh) theo hướng ${label}.`
        );
      });
    }

    // Đảm bảo SBD gốc cố định theo khối (100001…, 110001…, 120001…) không tiền tố
    const needsFixedSbd = students.some((s) => !s.isExempt && !isValidFixedGradeSbd(s.sbd));
    if (needsFixedSbd) {
      const assigned = assignFixedGradeSbds(students, {
        sortType: cfg.sortType,
        sortDirection: cfg.sortDirection,
        byName: cfg.criteria?.byName,
        byCode: cfg.criteria?.byCode,
      }).students;
      assigned.forEach((st) => {
        if (studentMap[st.id]) studentMap[st.id].sbd = st.sbd;
      });
    }

    let globalIdx = 0;
    allocatedRooms.forEach((room) => {
      room.studentIds.forEach((sid) => {
        const s = studentMap[sid];
        if (!s) return;
        s.roomId = room.id;
        globalIdx += 1;
      });
      room.layout = buildRoomLayout(room, {
        aisles: state.seatingView.defaultAisles,
        desksPerAisle: state.seatingView.defaultDesksPerAisle,
        seatsPerDesk: state.seatingView.defaultSeatsPerDesk,
        fillOrder: state.seatingView.defaultFillOrder,
        avoidSameClassAdjacent: state.seatingView.avoidSameClassAdjacent !== false,
        studentMap,
      });
    });

    const firstActive = allocatedRooms.find((r) => r.studentIds.length > 0);
    const ruleName =
      cfg.rule === 'alphabet'
        ? 'Nối tiếp A-B-C'
        : cfg.rule === 'mixed'
          ? 'Trộn lớp chống quay cóp'
          : 'Cùng môn/tổ hợp thi tập trung';

    return {
      nextState: {
        ...state,
        students,
        rooms: allocatedRooms,
        seatingView: {
          ...state.seatingView,
          selectedRoomId: firstActive?.id || '',
        },
      },
      assignedCount: globalIdx,
      activeRoomsCount: allocatedRooms.filter((r) => r.studentIds.length > 0).length,
      unplacedCount: 0,
      warnings,
      ruleName: `${ruleName} · tối đa ${availableCapRooms} phòng/ca`,
    };
  }

  let rooms: Room[] = state.rooms.map((r) => ({
    ...r,
    comboLabel: '',
    studentIds: [],
    overflowed: false,
  }));

  if (rooms.length === 0) {
    const cap = 24;
    const needed = Math.max(1, Math.ceil(eligible.length / cap));
    rooms = Array.from({ length: needed }, (_, i) => ({
      id: uid('room'),
      name: `Phòng ${String(i + 1).padStart(2, '0')}`,
      floor: i < Math.min(2, needed) ? 1 : 2,
      capacity: cap,
      comboLabel: '',
      studentIds: [],
      layout: null,
    }));
  }

  const totalCap = rooms.reduce((sum, r) => sum + Math.max(1, Number(r.capacity) || 1), 0);
  let targets = rooms.map((r) => Math.max(1, Number(r.capacity) || 24));

  if (options.balanceEvenly) {
    if (totalCap < eligible.length) {
      const avgCap = Math.max(10, Math.round(totalCap / rooms.length) || 24);
      while (
        rooms.reduce((sum, r) => sum + Math.max(1, Number(r.capacity) || 1), 0) < eligible.length
      ) {
        rooms.push({
          id: uid('room'),
          name: `Phòng ${String(rooms.length + 1).padStart(2, '0')}`,
          floor: 2,
          capacity: avgCap,
          comboLabel: '',
          studentIds: [],
          layout: null,
        });
      }
    }
    targets = new Array(rooms.length).fill(0);
    const totalRooms = rooms.length;
    const baseEach = Math.floor(eligible.length / totalRooms);
    const remainder = eligible.length % totalRooms;
    const orderIdx =
      cfg.remainderPlacement === 'end'
        ? Array.from({ length: totalRooms }, (_, i) => totalRooms - 1 - i)
        : Array.from({ length: totalRooms }, (_, i) => i);

    let remaining = eligible.length;
    // Phân bổ phần cơ bản đều trước (giới hạn theo sức chứa từng phòng)
    for (let i = 0; i < totalRooms && remaining > 0; i += 1) {
      const cap = Math.max(1, Number(rooms[i].capacity) || 24);
      const give = Math.min(cap, baseEach);
      targets[i] = give;
      remaining -= give;
    }
    // Dồn phần dư (+1 HS/phòng) về đầu hoặc cuối theo cấu hình remainderPlacement
    for (let k = 0; k < remainder && remaining > 0; k += 1) {
      const idx = orderIdx[k];
      const cap = Math.max(1, Number(rooms[idx].capacity) || 24);
      if (targets[idx] < cap) {
        targets[idx] += 1;
        remaining -= 1;
      }
    }
    // Nếu còn dư do một số phòng nhỏ đã chạm trần sức chứa, tiếp tục lấp vòng qua các phòng còn chỗ
    while (remaining > 0) {
      let progressed = false;
      for (const idx of orderIdx) {
        if (remaining <= 0) break;
        const cap = Math.max(1, Number(rooms[idx].capacity) || 24);
        if (targets[idx] < cap) {
          targets[idx] += 1;
          remaining -= 1;
          progressed = true;
        }
      }
      if (!progressed) break;
    }
  }

  const floor1Exists = rooms.some((r) => Number(r.floor) === 1);
  let unplaced: Student[] = [];

  if (cfg.rule === 'combo') {
    const comboGroups = new Map<string, Student[]>();
    eligible.forEach((s) => {
      const key = s.subjectCombo?.trim() || 'Chưa phân tổ hợp';
      if (!comboGroups.has(key)) comboGroups.set(key, []);
      comboGroups.get(key)!.push(s);
    });
    const sortedCombos = [...comboGroups.keys()].sort(compareVN);

    // Xếp các nhóm có học sinh khuyết tật trước để ưu tiên lấy phòng Tầng 1
    if (cfg.prioritizeFloor1 && floor1Exists) {
      sortedCombos.sort((a, b) => {
        const disA = comboGroups.get(a)!.some((s) => s.isDisability) ? 1 : 0;
        const disB = comboGroups.get(b)!.some((s) => s.isDisability) ? 1 : 0;
        if (disB !== disA) return disB - disA;
        return compareVN(a, b);
      });
    }

    const usedRoomIndices = new Set<number>();
    const pickNextRoom = (preferFloor1: boolean): number => {
      if (preferFloor1) {
        const f1 = rooms.findIndex((r, idx) => !usedRoomIndices.has(idx) && Number(r.floor) === 1);
        if (f1 >= 0) return f1;
      } else if (cfg.prioritizeFloor1) {
        const nonF1 = rooms.findIndex(
          (r, idx) => !usedRoomIndices.has(idx) && Number(r.floor) !== 1
        );
        if (nonF1 >= 0) return nonF1;
      }
      return rooms.findIndex((_, idx) => !usedRoomIndices.has(idx));
    };

    sortedCombos.forEach((comboName) => {
      // Đan xen các lớp trong cùng 1 tổ hợp thi tập trung (sau khi giữ HS khuyết tật ở đầu để vào Tầng 1)
      const groupAll = comboGroups.get(comboName)!;
      const dis = cfg.prioritizeFloor1 ? groupAll.filter((s) => s.isDisability) : [];
      const norm = cfg.prioritizeFloor1 ? groupAll.filter((s) => !s.isDisability) : groupAll;
      const groupOrdered = sortStudentsVN(dis).concat(sortStudentsVN(norm));

      let ptr = 0;
      while (ptr < groupOrdered.length) {
        const needFloor1 = cfg.prioritizeFloor1 && groupOrdered[ptr].isDisability;
        let rIdx = pickNextRoom(needFloor1);
        if (rIdx === -1 && options.balanceEvenly) {
          const avgCap = Math.max(
            10,
            Math.round(
              rooms.reduce((sum, r) => sum + (Number(r.capacity) || 24), 0) /
                Math.max(1, rooms.length)
            ) || 24
          );
          rooms.push({
            id: uid('room'),
            name: `Phòng ${String(rooms.length + 1).padStart(2, '0')}`,
            floor: 2,
            capacity: avgCap,
            comboLabel: '',
            studentIds: [],
            layout: null,
          });
          rIdx = rooms.length - 1;
        }
        if (rIdx === -1) {
          unplaced = unplaced.concat(groupOrdered.slice(ptr));
          break;
        }
        usedRoomIndices.add(rIdx);
        const room = rooms[rIdx];
        const cap = Math.max(1, Number(room.capacity) || 24);
        const remCount = groupOrdered.length - ptr;
        const roomsForGroup = Math.ceil(remCount / cap);
        const take = Math.min(cap, Math.ceil(remCount / roomsForGroup));
        const chunk = sortStudentsVN(groupOrdered.slice(ptr, ptr + take));
        room.comboLabel = comboName;
        room.studentIds = chunk.map((s) => s.id);
        ptr += take;
      }
    });

    if (cfg.prioritizeFloor1 && !floor1Exists && eligible.some((s) => s.isDisability)) {
      warnings.push(
        'Chưa có phòng nào được đặt là Tầng 1 nên học sinh khuyết tật chưa thể ưu tiên tầng 1.'
      );
    }
    if (unplaced.length > 0) {
      warnings.push(
        `Thiếu phòng để tách riêng từng môn/tổ hợp thi tập trung (${unplaced.length} HS chưa được xếp). Hãy thêm phòng hoặc nhấn "Chia đều tự động".`
      );
    }
  } else {
    let ordered = cfg.rule === 'mixed' ? interleaveByClass(eligible) : sortStudentsVN(eligible);
    let disabilityPool: Student[] = [];
    if (cfg.prioritizeFloor1) {
      disabilityPool = ordered.filter((s) => s.isDisability);
      ordered = ordered.filter((s) => !s.isDisability);
    }

    const buckets: Student[][] = rooms.map(() => []);

    if (disabilityPool.length > 0) {
      if (!floor1Exists) {
        warnings.push(
          'Chưa có phòng nào được đặt là Tầng 1 nên học sinh khuyết tật tạm xếp theo thứ tự thường.'
        );
        ordered = disabilityPool.concat(ordered);
      } else {
        const f1Indices = rooms
          .map((r, idx) => (Number(r.floor) === 1 ? idx : -1))
          .filter((i) => i >= 0);
        let f1Ptr = 0;
        disabilityPool.forEach((s) => {
          let placed = false;
          for (let attempt = 0; attempt < f1Indices.length; attempt += 1) {
            const idx = f1Indices[(f1Ptr + attempt) % f1Indices.length];
            if (buckets[idx].length < targets[idx]) {
              buckets[idx].push(s);
              f1Ptr = (f1Ptr + attempt + 1) % f1Indices.length;
              placed = true;
              break;
            }
          }
          if (!placed) {
            ordered.unshift(s);
            warnings.push(
              `Phòng tầng 1 đã đầy, học sinh "${s.fullName}" tạm xếp phòng tầng khác.`
            );
          }
        });
      }
    }

    let cursor = 0;
    for (let i = 0; i < rooms.length && cursor < ordered.length; i += 1) {
      while (buckets[i].length < targets[i] && cursor < ordered.length) {
        buckets[i].push(ordered[cursor]);
        cursor += 1;
      }
    }

    if (cursor < ordered.length) {
      unplaced = ordered.slice(cursor);
      warnings.push(
        `Tổng sức chứa (${totalCap}) nhỏ hơn sĩ số dự thi (${eligible.length}). Còn ${unplaced.length} HS chưa được xếp phòng.`
      );
    }

    rooms.forEach((r, idx) => {
      const list = cfg.rule === 'alphabet' ? sortStudentsVN(buckets[idx]) : buckets[idx];
      r.studentIds = list.map((s) => s.id);
    });
  }

  // Giữ nguyên SBD gốc cố định theo khối (100001…, 110001…, 120001…), gắn nhãn ca/buổi & dựng sơ đồ ghế
  const needsFixedSbd = students.some((s) => !s.isExempt && !isValidFixedGradeSbd(s.sbd));
  if (needsFixedSbd) {
    const assigned = assignFixedGradeSbds(students, {
      sortType: cfg.sortType,
      sortDirection: cfg.sortDirection,
      byName: cfg.criteria?.byName,
      byCode: cfg.criteria?.byCode,
    }).students;
    assigned.forEach((st) => {
      if (studentMap[st.id]) studentMap[st.id].sbd = st.sbd;
    });
  }

  let globalIdx = 0;
  rooms.forEach((room) => {
    room.studentIds.forEach((sid) => {
      const s = studentMap[sid];
      if (!s) return;
      s.roomId = room.id;
      globalIdx += 1;
    });
    if (room.studentIds.length > 0) {
      room.shift = getDominantShiftForRoom(room, studentMap, gradeShifts);
      room.sessionSlot = 'Ca 1';
      room.overflowed = false;
    }
    room.layout = buildRoomLayout(room, {
      aisles: state.seatingView.defaultAisles,
      desksPerAisle: state.seatingView.defaultDesksPerAisle,
      seatsPerDesk: state.seatingView.defaultSeatsPerDesk,
      fillOrder: state.seatingView.defaultFillOrder,
    });
  });

  // Chọn phòng đầu tiên CÓ thí sinh cho Bước 3
  const firstActive = rooms.find((r) => r.studentIds.length > 0);
  const currentSelValid = rooms.some(
    (r) => r.id === state.seatingView.selectedRoomId && r.studentIds.length > 0
  );

  const ruleName =
    cfg.rule === 'alphabet'
      ? 'Nối tiếp A-B-C'
      : cfg.rule === 'mixed'
        ? 'Trộn lớp chống quay cóp'
        : 'Cùng môn/tổ hợp thi tập trung';

  return {
    nextState: {
      ...state,
      students,
      rooms,
      seatingView: {
        ...state.seatingView,
        selectedRoomId: currentSelValid
          ? state.seatingView.selectedRoomId
          : firstActive?.id || '',
      },
    },
    assignedCount: globalIdx,
    activeRoomsCount: rooms.filter((r) => r.studentIds.length > 0).length,
    unplacedCount: unplaced.length,
    warnings,
    ruleName,
  };
}

export function regenerateSbdsOnly(state: ExamState): ExamState {
  const cfg = state.roomConfig;
  const { students } = assignFixedGradeSbds(state.students, {
    sortType: cfg.sortType,
    sortDirection: cfg.sortDirection,
    byName: cfg.criteria?.byName,
    byCode: cfg.criteria?.byCode,
  });
  return { ...state, students };
}

/** Chuyển thí sinh giữa 2 phòng nhưng giữ nguyên vị trí ghế của các thí sinh khác */
export function moveStudentBetweenRooms(
  state: ExamState,
  studentId: string,
  fromRoomId: string,
  toRoomId: string
): ExamState {
  if (fromRoomId === toRoomId) return state;

  const rooms = state.rooms.map((r) => {
    if (r.id === fromRoomId) {
      const nextIds = r.studentIds.filter((id) => id !== studentId);
      const nextLayout = r.layout
        ? {
            ...r.layout,
            seats: r.layout.seats.map((id) => (id === studentId ? null : id)),
          }
        : null;
      return { ...r, studentIds: nextIds, layout: nextLayout };
    }
    if (r.id === toRoomId) {
      const nextIds = r.studentIds.includes(studentId)
        ? r.studentIds
        : [...r.studentIds, studentId];
      let nextLayout = r.layout ? { ...r.layout, seats: [...r.layout.seats] } : null;
      if (nextLayout) {
        const emptyIdx = nextLayout.seats.indexOf(null);
        if (emptyIdx >= 0) {
          nextLayout.seats[emptyIdx] = studentId;
        } else {
          nextLayout = buildRoomLayout(
            { ...r, studentIds: nextIds },
            {
              aisles: nextLayout.aisles,
              desksPerAisle: nextLayout.desksPerAisle + 1,
              seatsPerDesk: nextLayout.seatsPerDesk,
              fillOrder: nextLayout.fillOrder,
            }
          );
        }
      } else {
        nextLayout = buildRoomLayout(
          { ...r, studentIds: nextIds },
          {
            aisles: state.seatingView.defaultAisles,
            desksPerAisle: state.seatingView.defaultDesksPerAisle,
            seatsPerDesk: state.seatingView.defaultSeatsPerDesk,
            fillOrder: state.seatingView.defaultFillOrder,
          }
        );
      }
      return { ...r, studentIds: nextIds, layout: nextLayout };
    }
    return r;
  });

  const students = state.students.map((s) =>
    s.id === studentId ? { ...s, roomId: toRoomId } : s
  );

  return regenerateSbdsOnly({ ...state, rooms, students });
}

/** Tìm các chỉ số ghế có thí sinh cùng lớp ngồi cùng bàn hoặc trước-sau liền kề */
export function findSameClassAdjacentSeats(
  room: Room | undefined,
  studentMap: Record<string, Student>
): Set<number> {
  const warnSet = new Set<number>();
  const layout = room?.layout;
  if (!layout || !Array.isArray(layout.seats)) return warnSet;
  const { aisles, desksPerAisle, seatsPerDesk, seats } = layout;

  const getCls = (idx: number) => {
    const sid = seats[idx];
    if (!sid || !studentMap[sid]) return '';
    return studentMap[sid].className || '';
  };

  if (seatsPerDesk === 2) {
    for (let a = 0; a < aisles; a += 1) {
      for (let d = 0; d < desksPerAisle; d += 1) {
        const i1 = (a * desksPerAisle + d) * 2;
        const i2 = i1 + 1;
        const c1 = getCls(i1);
        const c2 = getCls(i2);
        if (c1 && c2 && c1 === c2) {
          warnSet.add(i1);
          warnSet.add(i2);
        }
      }
    }
  }

  for (let a = 0; a < aisles; a += 1) {
    for (let d = 0; d < desksPerAisle - 1; d += 1) {
      for (let sp = 0; sp < seatsPerDesk; sp += 1) {
        const i1 = (a * desksPerAisle + d) * seatsPerDesk + sp;
        const i2 = (a * desksPerAisle + d + 1) * seatsPerDesk + sp;
        const c1 = getCls(i1);
        const c2 = getCls(i2);
        if (c1 && c2 && c1 === c2) {
          warnSet.add(i1);
          warnSet.add(i2);
        }
      }
    }
  }

  return warnSet;
}

/** Tự động hoán đổi nhẹ trong phòng để giảm thiểu tối đa cặp thí sinh cùng lớp ngồi liền kề */
export function optimizeSeatingNoAdjacentClass(
  room: Room,
  studentMap: Record<string, Student>
): { nextLayout: RoomLayout; before: number; after: number } {
  if (!room.layout) {
    throw new Error('Phòng chưa có sơ đồ chỗ ngồi.');
  }
  const layout: RoomLayout = {
    ...room.layout,
    seats: [...room.layout.seats],
  };
  const before = findSameClassAdjacentSeats({ ...room, layout }, studentMap).size;
  if (before === 0) {
    return { nextLayout: layout, before: 0, after: 0 };
  }

  const maxPasses = 40;
  for (let pass = 0; pass < maxPasses; pass += 1) {
    const currentWarn = findSameClassAdjacentSeats({ ...room, layout }, studentMap);
    if (currentWarn.size === 0) break;

    let improved = false;
    const warnIndices = [...currentWarn];
    for (const i of warnIndices) {
      const sidA = layout.seats[i];
      if (!sidA || studentMap[sidA]?.isDisability) continue;

      let bestJ = -1;
      let bestScore = currentWarn.size;

      for (let j = 0; j < layout.seats.length; j += 1) {
        if (i === j) continue;
        const sidB = layout.seats[j];
        if (!sidB || studentMap[sidB]?.isDisability) continue;
        if (studentMap[sidA]?.className === studentMap[sidB]?.className) continue;

        // Thử hoán đổi
        const tmp = layout.seats[i];
        layout.seats[i] = layout.seats[j];
        layout.seats[j] = tmp;
        const nextSize = findSameClassAdjacentSeats({ ...room, layout }, studentMap).size;
        // Hoàn trả
        layout.seats[j] = layout.seats[i];
        layout.seats[i] = tmp;

        if (nextSize < bestScore) {
          bestScore = nextSize;
          bestJ = j;
        }
      }

      if (bestJ >= 0) {
        const tmp = layout.seats[i];
        layout.seats[i] = layout.seats[bestJ];
        layout.seats[bestJ] = tmp;
        improved = true;
        break;
      }
    }
    if (!improved) break;
  }

  const after = findSameClassAdjacentSeats({ ...room, layout }, studentMap).size;
  return { nextLayout: layout, before, after };
}

export function getSeatPositionMap(room: Room): Record<string, string> {
  const map: Record<string, string> = {};
  const layout = room?.layout;
  if (!layout || !Array.isArray(layout.seats)) return map;
  const { aisles, desksPerAisle, seatsPerDesk, seats } = layout;
  for (let a = 0; a < aisles; a += 1) {
    for (let d = 0; d < desksPerAisle; d += 1) {
      for (let sp = 0; sp < seatsPerDesk; sp += 1) {
        const idx = (a * desksPerAisle + d) * seatsPerDesk + sp;
        const sid = seats[idx];
        if (sid) {
          const seatTag = seatsPerDesk === 2 ? (sp === 0 ? 'Trái' : 'Phải') : '';
          map[sid] = `Dãy ${a + 1} - Bàn ${d + 1}${seatTag ? ` (${seatTag})` : ''}`;
        }
      }
    }
  }
  return map;
}
