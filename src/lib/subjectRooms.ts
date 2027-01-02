import type {
  AllocationDirection,
  AllocationSortType,
  AutoScheduleConfig,
  AutoScheduleEntry,
  ExamMeta,
  ExamSession,
  GradeKey,
  GradeShiftRoomRanges,
  GradeShiftsMap,
  RemainderPlacement,
  SessionPeriod,
  Student,
  SubjectRoom,
  SubjectRoomPlan,
} from '../types/exam';
import {
  extractGradeFromClassName,
  formatSessionLabel,
  parseSubjectsList,
} from './storage';
import { isOtherForeignLanguageLabel, parseStudentNoteTags } from './noteTags';
import { compareVN, sortStudentsVN, stripAccents, uid } from './utils';

export const DEFAULT_COMPULSORY_SUBJECTS: string[] = ['Toán', 'Ngữ văn', 'Lịch sử', 'Tiếng Anh'];

export const KNOWN_NOTE_FOREIGN_LANGUAGES: string[] = [
  'Tiếng Pháp',
  'Tiếng Trung',
  'Tiếng Nhật',
  'Tiếng Hàn',
  'Tiếng Đức',
  'Tiếng Nga',
];

export const DEFAULT_SUBJECT_DURATIONS: Record<string, number> = {
  'Toán': 90,
  'Ngữ văn': 90,
  'Tiếng Anh': 50,
  'Tiếng Pháp': 50,
  'Tiếng Trung': 50,
  'Tiếng Nhật': 50,
  'Tiếng Hàn': 50,
  'Tiếng Đức': 50,
  'Tiếng Nga': 50,
  'Vật lí': 45,
  'Hóa học': 45,
  'Sinh học': 45,
  'Lịch sử': 45,
  'Địa lí': 45,
  'Giáo dục Kinh tế và Pháp luật': 45,
  'Tin học': 45,
  'Công nghệ': 45,
};

export const ALL_MANAGED_SUBJECTS: string[] = [
  'Ngữ văn',
  'Toán',
  'Tiếng Anh',
  'Tiếng Pháp',
  'Lịch sử',
  'Vật lí',
  'Hóa học',
  'Sinh học',
  'Địa lí',
  'Giáo dục Kinh tế và Pháp luật',
  'Tin học',
  'Công nghệ',
];

export function createDefaultAutoScheduleConfig(availableRooms = 24): AutoScheduleConfig {
  return {
    startDate: '2026-12-26',
    endDate: '2026-12-31',
    morningSlots: 2,
    afternoonSlots: 2,
    maxSubjectsPerDayPerGrade: 2,
    availableRooms: Math.max(1, availableRooms || 24),
    staggerGrades: true,
    handoutLeadMin: 5,
    subjectDurations: { ...DEFAULT_SUBJECT_DURATIONS },
    deptExamKeys: [],
    skipSundays: true,
  };
}

export function makeDeptExamKey(grade: GradeKey, subject: string): string {
  return `${grade}::${subject}`;
}

export function isDeptExamSubject(
  config: Pick<AutoScheduleConfig, 'deptExamKeys'> | undefined,
  grade: GradeKey,
  subject: string
): boolean {
  const keys = config?.deptExamKeys;
  if (!Array.isArray(keys) || keys.length === 0) return false;
  return keys.includes(makeDeptExamKey(grade, subject));
}

export function getSubjectDisplayShort(subject: string): string {
  if (subject === 'Giáo dục Kinh tế và Pháp luật') return 'GDKTPL';
  return subject;
}

export function formatMinutesToG(totalMin: number): string {
  const norm = ((totalMin % 1440) + 1440) % 1440;
  const hh = String(Math.floor(norm / 60)).padStart(2, '0');
  const mm = String(norm % 60).padStart(2, '0');
  return `${hh}g${mm}`;
}

export function formatMinutesToColon(totalMin: number): string {
  const norm = ((totalMin % 1440) + 1440) % 1440;
  const hh = String(Math.floor(norm / 60)).padStart(2, '0');
  const mm = String(norm % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function parseTimeToMinutes(raw: string | undefined | null): number | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2})\s*[g:hH]\s*(\d{1,2})$/) || s.match(/(\d{1,2})\s*giờ\s*(\d{1,2})/i);
  if (!m) return null;
  const hh = Number.parseInt(m[1], 10);
  const mm = Number.parseInt(m[2], 10);
  if (Number.isNaN(hh) || Number.isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

export function isoToDisplayDate(iso: string): string {
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function displayDateToIso(ddmmyyyy: string): string {
  const m = String(ddmmyyyy || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return ddmmyyyy;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

const WEEKDAYS_VN = [
  'Chủ Nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
];

export function getVietnameseWeekday(dateStr: string): string {
  const iso = dateStr.includes('/') ? displayDateToIso(dateStr) : dateStr;
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(dt.getTime()) ? '' : WEEKDAYS_VN[dt.getDay()];
}

function listDatesInclusive(startIso: string, endIso: string, skipSundays = true): string[] {
  const s = startIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const e = endIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!s || !e) return [];
  const cur = new Date(Number(s[1]), Number(s[2]) - 1, Number(s[3]));
  const end = new Date(Number(e[1]), Number(e[2]) - 1, Number(e[3]));
  if (cur.getTime() > end.getTime()) return [];
  const out: string[] = [];
  let safety = 0;
  while (cur.getTime() <= end.getTime() && safety < 60) {
    if (!skipSundays || cur.getDay() !== 0) {
      const yyyy = cur.getFullYear();
      const mm = String(cur.getMonth() + 1).padStart(2, '0');
      const dd = String(cur.getDate()).padStart(2, '0');
      out.push(`${yyyy}-${mm}-${dd}`);
    }
    cur.setDate(cur.getDate() + 1);
    safety += 1;
  }
  return out;
}

/**
 * Kiểm tra học sinh có cần ưu tiên phòng Tầng 1 (áp dụng cho TẤT CẢ các môn thi).
 */
export function studentNeedsGroundFloor(s: Student): boolean {
  return Boolean(
    s.isDisability || s.needsGroundFloor || parseStudentNoteTags(s.note || '').needsGroundFloor
  );
}

/**
 * Quét cột Ghi chú (hoặc tổ hợp) để nhận diện TẤT CẢ các nhãn ngoại ngữ ngoài Tiếng Anh
 * (vd: Tiếng Pháp, T.Pháp, Pháp, Tiếng Trung, Tiếng Hoa, Tiếng Nhật, Tiếng Hàn, Tiếng Đức, Tiếng Nga...)
 */
export function detectNoteForeignLanguages(rawText: string): string[] {
  return parseStudentNoteTags(rawText || '').otherLanguages;
}

function getStudentNoteOtherLanguages(
  student: Student,
  customNormSet: Set<string>
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const add = (label: string) => {
    const key = stripAccents(label);
    if (!key || key === 'tieng anh' || customNormSet.has(key) || seen.has(key)) return;
    seen.add(key);
    result.push(label);
  };
  (student.otherLanguages || []).forEach(add);
  parseStudentNoteTags(student.note || '').otherLanguages.forEach(add);
  parseStudentNoteTags(student.subjectCombo || '').otherLanguages.forEach(add);
  return result;
}

function getStudentNoteExtraSubjects(student: Student): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const add = (label: string) => {
    const key = stripAccents(label);
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(label);
  };
  (student.extraSubjects || []).forEach(add);
  parseStudentNoteTags(student.note || '').extraSubjects.forEach(add);
  return result;
}

export function getDetectedNoteForeignLanguagesFromStudents(
  students: Student[],
  excludedCustomSubjects: string[] = []
): string[] {
  const excluded = new Set(excludedCustomSubjects.map((s) => stripAccents(s)));
  const found = new Map<string, string>();
  (students || []).forEach((s) => {
    if (s.isExempt) return;
    const langs = [
      ...(s.otherLanguages || []),
      ...parseStudentNoteTags(s.note || '').otherLanguages,
    ];
    langs.forEach((lang) => {
      const key = stripAccents(lang);
      if (key && !excluded.has(key) && !found.has(key)) {
        found.set(key, lang);
      }
    });
  });
  return [...found.values()];
}

function getForeignLanguageShortLabel(subject: string): string {
  const clean = String(subject || '').trim();
  if (clean.toLowerCase().startsWith('tiếng ')) {
    return clean.slice(6).trim();
  }
  return getSubjectDisplayShort(clean);
}

/**
 * Lấy danh sách môn thực tế 1 học sinh sẽ dự thi (bắt buộc + môn tự chọn + TẤT CẢ ngoại ngữ & môn riêng từ Ghi chú)
 */
export function getStudentExamSubjects(
  student: Student,
  compulsorySubjects: string[],
  classComboMatrix?: Record<string, string>,
  separateNoteLanguages = true,
  customIndependentSubjects: string[] = []
): Set<string> {
  const customNormSet = new Set(customIndependentSubjects.map((s) => stripAccents(s)));
  const set = new Set<string>(compulsorySubjects);
  // Hợp nhất môn bắt buộc + tổ hợp theo lớp + ghi đè riêng của học sinh để không bao giờ bị sót môn
  const classCombo = classComboMatrix?.[student.className] || '';
  if (classCombo) {
    parseSubjectsList(classCombo).forEach((sub) => set.add(sub));
  }
  const studentCombo = student.subjectCombo?.trim() || '';
  if (studentCombo) {
    parseSubjectsList(studentCombo).forEach((sub) => set.add(sub));
  }

  // Luôn bổ sung TẤT CẢ môn riêng khác từ cột Ghi chú (không return sớm bỏ sót môn thứ 2, thứ 3)
  getStudentNoteExtraSubjects(student).forEach((sub) => set.add(sub));

  // Luồng A: áp dụng cho TẤT CẢ ngoại ngữ ghi trong cột Ghi chú (không nằm trong "+ Thêm môn")
  if (separateNoteLanguages) {
    const detected = getStudentNoteOtherLanguages(student, customNormSet);
    if (detected.length > 0) {
      // Tách khỏi danh sách phòng Tiếng Anh (không bao giờ xếp trùng cả 2 phòng)
      set.delete('Tiếng Anh');
      detected.forEach((lang) => set.add(lang));
      return set;
    }
  }

  if (compulsorySubjects.includes('Tiếng Anh') || set.has('Tiếng Anh')) {
    set.add('Tiếng Anh');
  }
  return set;
}

export function splitStudentNameParts(s: Student): {
  givenName: string;
  surname: string;
  middleName: string;
  lastChar: string;
} {
  let givenName = (s.firstName || '').trim();
  let lastPart = (s.lastName || '').trim();
  if (!givenName && s.fullName) {
    const tokens = s.fullName.trim().split(/\s+/).filter(Boolean);
    givenName = tokens.length > 0 ? tokens[tokens.length - 1] : '';
    if (!lastPart && tokens.length > 1) {
      lastPart = tokens.slice(0, -1).join(' ');
    }
  }
  const lastTokens = lastPart ? lastPart.split(/\s+/).filter(Boolean) : [];
  const surname = lastTokens[0] || '';
  const middleName = lastTokens.slice(1).join(' ');
  const chars = Array.from(givenName);
  const lastChar = chars.length > 0 ? chars[chars.length - 1] : '';
  return { givenName, surname, middleName, lastChar };
}

export function compareStudentsByNameRule(
  a: Student,
  b: Student,
  sortType: AllocationSortType = 'first_letter'
): number {
  const pa = splitStudentNameParts(a);
  const pb = splitStudentNameParts(b);

  if (sortType === 'last_letter') {
    const lastCharCmp = compareVN(pa.lastChar, pb.lastChar);
    if (lastCharCmp !== 0) return lastCharCmp;
  }

  // Sắp xếp chính (hoặc phụ khi trùng ký tự cuối): Tên -> Họ -> Tên đệm
  const givenCmp = compareVN(pa.givenName, pb.givenName);
  if (givenCmp !== 0) return givenCmp;
  const surnameCmp = compareVN(pa.surname, pb.surname);
  if (surnameCmp !== 0) return surnameCmp;
  const middleCmp = compareVN(pa.middleName, pb.middleName);
  if (middleCmp !== 0) return middleCmp;
  const fullCmp = compareVN(a.fullName || '', b.fullName || '');
  if (fullCmp !== 0) return fullCmp;
  return compareVN(a.className || '', b.className || '');
}

export function combineSeed(baseSeed: number, salt: string): number {
  let h = (Math.floor(baseSeed) || 1) >>> 0;
  for (let i = 0; i < salt.length; i += 1) {
    h = Math.imul(h ^ salt.charCodeAt(i), 2654435761) >>> 0;
  }
  return h || 1;
}

export function fisherYatesShuffle<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let state = (seed >>> 0) || 1;
  const nextRand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function sortByRule(
  list: Student[],
  sortType: AllocationSortType = 'first_letter',
  direction: AllocationDirection = 'asc',
  _prioritizeByName = true,
  _prioritizeByCode = false
): Student[] {
  const base = [...list].sort((a, b) => compareStudentsByNameRule(a, b, sortType));
  return direction === 'desc' ? base.reverse() : base;
}

function interleaveStudentsByClass(students: Student[]): Student[] {
  const byClass = new Map<string, Student[]>();
  students.forEach((s) => {
    const k = s.className || 'KHAC';
    if (!byClass.has(k)) byClass.set(k, []);
    byClass.get(k)!.push(s);
  });
  const buckets = [...byClass.entries()]
    .map(([cls, list]) => ({ cls, list, idx: 0 }))
    .sort((a, b) => compareVN(a.cls, b.cls));

  const out: Student[] = [];
  let lastCls = '';
  while (out.length < students.length) {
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

/**
 * Gán 1 SBD gốc cố định duy nhất cho từng học sinh trong từng Khối:
 * - Sắp xếp A-Z Tiếng Việt theo Tên -> Họ đệm -> Lớp
 * - Khối 10: 100001, 100002, ...
 * - Khối 11: 110001, 110002, ...
 * - Khối 12: 120001, 120002, ...
 */
export function assignFixedGradeSbds(
  students: Student[],
  opts: {
    sortType?: AllocationSortType;
    sortDirection?: AllocationDirection;
    byName?: boolean;
    byCode?: boolean;
  } = {}
): {
  students: Student[];
  gradeRanges: Record<GradeKey, { count: number; first: string; last: string }>;
} {
  const next = students.map((s) => ({ ...s }));
  const byGrade: Record<GradeKey | 'other', Student[]> = {
    '10': [],
    '11': [],
    '12': [],
    other: [],
  };

  next.forEach((s) => {
    if (s.isExempt) {
      s.sbd = '';
      return;
    }
    const g = extractGradeFromClassName(s.className);
    byGrade[g || 'other'].push(s);
  });

  const gradeRanges: Record<GradeKey, { count: number; first: string; last: string }> = {
    '10': { count: 0, first: '', last: '' },
    '11': { count: 0, first: '', last: '' },
    '12': { count: 0, first: '', last: '' },
  };

  const sortType: AllocationSortType =
    opts.sortType === 'last_letter' ? 'last_letter' : 'first_letter';
  const dir = opts.sortDirection || 'asc';

  (['10', '11', '12'] as GradeKey[]).forEach((g) => {
    const sorted = sortByRule(
      byGrade[g],
      sortType,
      dir,
      opts.byName !== false,
      Boolean(opts.byCode)
    );
    sorted.forEach((st, idx) => {
      st.sbd = `${g}${String(idx + 1).padStart(4, '0')}`;
    });
    if (sorted.length > 0) {
      gradeRanges[g] = {
        count: sorted.length,
        first: sorted[0].sbd,
        last: sorted[sorted.length - 1].sbd,
      };
    }
  });

  sortByRule(byGrade.other, sortType, dir, opts.byName !== false, Boolean(opts.byCode)).forEach(
    (st, idx) => {
      st.sbd = `99${String(idx + 1).padStart(4, '0')}`;
    }
  );

  return { students: next, gradeRanges };
}

export interface GenerateSubjectPlansOptions {
  maxPerRoom?: number;
  floor1Rooms?: number;
  remainderPlacement?: RemainderPlacement;
  compulsorySubjects?: string[];
  classComboMatrix?: Record<string, string>;
  sortType?: AllocationSortType;
  sortDirection?: AllocationDirection;
  randomShuffle?: boolean;
  randomShuffleSeed?: number;
  byName?: boolean;
  byCode?: boolean;
  antiCheatSpread?: boolean;
  prioritizeFloor1?: boolean;
  separateFrench?: boolean;
  customSubjects?: string[];
  separateNoteLanguageSchedule?: boolean;
  gradeShifts?: GradeShiftsMap;
  shiftRoomRanges?: GradeShiftRoomRanges;
  accessibleRoomNumbers?: number[];
}

/**
 * Chia phòng thi RIÊNG BIỆT theo Khối -> Từng môn thi (đúng chuẩn GDPT 2018 & PDF NVH):
 * - Cấp SBD gốc cố định theo khối (100001..., 110001..., 120001...)
 * - Tuyệt đối không trộn lẫn học sinh khác khối trong cùng 1 phòng
 * - Giữ nguyên thứ tự SBD tăng dần (hoặc áp dụng xen kẽ lớp nếu bật chống quay cóp)
 * - Chia đều sĩ số từng phòng (VD: 497 HS / 24 -> 14 phòng × 24 HS + 7 phòng × 23 HS)
 * - Tách riêng Tiếng Anh & Tiếng Pháp (đánh tiếp số phòng cho Tiếng Pháp để thi cùng ca)
 * - Tôn trọng khoảng phòng theo ca nếu người dùng nhập (VD: Sáng K11 1–14, K12 15–24)
 */
export function generateSubjectRoomPlans(
  rawStudents: Student[],
  options: GenerateSubjectPlansOptions = {}
): {
  students: Student[];
  plans: SubjectRoomPlan[];
  gradeRanges: Record<GradeKey, { count: number; first: string; last: string }>;
} {
  const maxPerRoom = Math.max(4, Math.min(200, Math.floor(options.maxPerRoom || 24)));
  const floor1Rooms = Math.max(0, Math.floor(options.floor1Rooms ?? 2));
  const separateFrench = options.separateFrench !== false;
  const prioritizeFloor1 = options.prioritizeFloor1 !== false;
  const sortType: AllocationSortType =
    options.sortType === 'last_letter' ? 'last_letter' : 'first_letter';
  const sortDirection: AllocationDirection = options.sortDirection || 'asc';
  const randomShuffle = Boolean(options.randomShuffle);
  const randomShuffleSeed =
    typeof options.randomShuffleSeed === 'number' && Number.isFinite(options.randomShuffleSeed)
      ? options.randomShuffleSeed
      : 1;
  const byName = true;
  const byCode = false;

  const compulsory =
    options.compulsorySubjects && options.compulsorySubjects.length > 0
      ? options.compulsorySubjects
      : DEFAULT_COMPULSORY_SUBJECTS;
  const compulsorySet = new Set(compulsory);

  // 1. Gán SBD gốc cố định theo từng khối (không trộn khối)
  const { students, gradeRanges } = assignFixedGradeSbds(rawStudents, {
    sortType,
    sortDirection,
    byName,
    byCode,
  });
  const eligible = students.filter((s) => !s.isExempt);

  const separateNoteLangSchedule = Boolean(options.separateNoteLanguageSchedule);
  const customSubjects = options.customSubjects || [];
  const customNormSet = new Set(customSubjects.map((s) => stripAccents(s)));

  // 2. QUÉT TOÀN BỘ danh sách môn thi: bất kỳ môn nào có ít nhất 1 lớp / 1 HS tick chọn đều được đưa vào
  const detectedSubjects = new Set<string>(compulsory);
  Object.values(options.classComboMatrix || {}).forEach((raw) => {
    parseSubjectsList(raw).forEach((sub) => detectedSubjects.add(sub));
  });
  const studentSubjectsMap = new Map<string, Set<string>>();
  const noteForeignLangSet = new Set<string>();

  eligible.forEach((st) => {
    const noteLangs = getStudentNoteOtherLanguages(st, customNormSet);
    if (separateFrench) {
      noteLangs.forEach((lang) => noteForeignLangSet.add(lang));
    }
    const subs = getStudentExamSubjects(
      st,
      compulsory,
      options.classComboMatrix,
      separateFrench,
      customSubjects
    );
    studentSubjectsMap.set(st.id, subs);
    subs.forEach((sub) => detectedSubjects.add(sub));
  });

  // Thứ tự môn chuẩn: môn bắt buộc trước -> Tiếng Anh -> Ngoại ngữ ghi chú (Luồng A) -> lựa chọn -> môn tự thêm (Luồng B)
  const orderedSubjects = [...detectedSubjects].sort((a, b) => {
    const idxA = ALL_MANAGED_SUBJECTS.indexOf(a);
    const idxB = ALL_MANAGED_SUBJECTS.indexOf(b);
    const noteA = noteForeignLangSet.has(a);
    const noteB = noteForeignLangSet.has(b);
    if (a === 'Tiếng Anh' && noteB) return -1;
    if (b === 'Tiếng Anh' && noteA) return 1;
    if (idxA >= 0 && idxB >= 0) return idxA - idxB;
    if (idxA >= 0) return -1;
    if (idxB >= 0) return 1;
    if (noteA !== noteB) return noteA ? -1 : 1;
    return compareVN(a, b);
  });

  // Ghi nhớ số phòng đã dùng cho nhóm Ngoại ngữ (Tiếng Anh + Luồng A nối tiếp) theo từng khối
  const pairedForeignRoomCountByGrade: Record<GradeKey, number> = {
    '10': 0,
    '11': 0,
    '12': 0,
  };

  const plans: SubjectRoomPlan[] = [];
  const grades: GradeKey[] = ['10', '11', '12'];

  // 3. VÒNG LẶP TUẦN TỰ: Từng MÔN (A -> B -> C...) -> Từng KHỐI (10 -> 11 -> 12)
  orderedSubjects.forEach((subject) => {
    // Lọc toàn bộ thí sinh ĐĂNG KÝ THI môn hiện tại
    const registeredForSubject = eligible.filter((st) =>
      studentSubjectsMap.get(st.id)?.has(subject)
    );
    if (registeredForSubject.length === 0) return;

    const isCustomIndependent = customNormSet.has(stripAccents(subject));
    const isNoteForeignLang =
      separateFrench && !isCustomIndependent && noteForeignLangSet.has(subject);

    // Tách riêng tuyệt đối theo Khối 10, Khối 11, Khối 12 (KHÔNG trộn khối!)
    grades.forEach((grade) => {
      const gradePool = registeredForSubject.filter(
        (st) => extractGradeFromClassName(st.className) === grade
      );
      if (gradePool.length === 0) return;

      // Xác định số phòng bắt đầu độc lập cho (Môn, Khối) này
      const prefPeriod: SessionPeriod =
        options.gradeShifts?.[grade] || (grade === '10' ? 'Chiều' : 'Sáng');
      const configuredRange = options.shiftRoomRanges?.[prefPeriod]?.[grade];
      const baseStartRoom =
        configuredRange?.from && configuredRange.from > 0 ? Math.floor(configuredRange.from) : 1;

      // Luồng A mặc định (chung ca Ngoại ngữ với Tiếng Anh) -> đánh số phòng nối tiếp ngay sau phòng cuối của Tiếng Anh (+ ngoại ngữ ghi chú trước đó).
      // Luồng A tách lịch riêng HOẶC Luồng B (+ Thêm môn) -> đánh lại số phòng độc lập từ Phòng 01 (baseStartRoom).
      const startRoomNumber =
        isNoteForeignLang && !separateNoteLangSchedule
          ? baseStartRoom + (pairedForeignRoomCountByGrade[grade] || 0)
          : baseStartRoom;

      // Sắp xếp theo đúng quy tắc Bước 5 (kiểu chia, chiều chia, đa tiêu chí ưu tiên)
      const dis = prioritizeFloor1 ? gradePool.filter((s) => studentNeedsGroundFloor(s)) : [];
      const norm = prioritizeFloor1 ? gradePool.filter((s) => !studentNeedsGroundFloor(s)) : gradePool;

      const sortGroup = (arr: Student[], bucketTag: string) => {
        if (randomShuffle) {
          // Xáo trộn Fisher–Yates cố định theo seed trong từng cặp (Khối + Môn) — tuyệt đối không trộn khác khối/môn
          return fisherYatesShuffle(
            arr,
            combineSeed(randomShuffleSeed, `${grade}::${subject}::${bucketTag}`)
          );
        }
        const sorted = sortByRule(arr, sortType, sortDirection, byName, byCode);
        if (options.antiCheatSpread) {
          return interleaveStudentsByClass(sorted);
        }
        return sorted;
      };

      const orderedPool = [...sortGroup(dis, 'dis'), ...sortGroup(norm, 'norm')];
      const total = orderedPool.length;
      const roomCount = Math.max(1, Math.ceil(total / maxPerRoom));

      const rooms: SubjectRoom[] = [];
      const accessibleSet = new Set(options.accessibleRoomNumbers || []);
      const defaultRoomNums = Array.from({ length: roomCount }, (_, idx) => startRoomNumber + idx);
      let roomNumberSequence = defaultRoomNums;
      if (prioritizeFloor1 && dis.length > 0 && accessibleSet.size > 0) {
        const disRoomsNeeded = Math.max(1, Math.ceil(dis.length / maxPerRoom));
        const inRangeAccessible = defaultRoomNums.filter((n) => accessibleSet.has(n));
        if (inRangeAccessible.length > 0) {
          const pickedAccessible = inRangeAccessible.slice(0, disRoomsNeeded);
          const pickedSet = new Set(pickedAccessible);
          const others = defaultRoomNums.filter((n) => !pickedSet.has(n));
          roomNumberSequence = [...pickedAccessible, ...others];
        }
      }

      let cursor = 0;
      for (let i = 0; i < roomCount; i += 1) {
        // Lấp đầy tối đa từng phòng từ phòng đầu đến cuối; chỉ để phòng cuối chứa phần lẻ
        const take = Math.min(maxPerRoom, Math.max(0, total - cursor));
        const chunk = orderedPool.slice(cursor, cursor + take);
        cursor += take;

        const roomNumber = roomNumberSequence[i] ?? startRoomNumber + i;
        const sbdsInRoom = chunk.map((x) => x.sbd).filter(Boolean).sort(compareVN);
        const firstSbd = sbdsInRoom[0] || '';
        const lastSbd = sbdsInRoom[sbdsInRoom.length - 1] || '';
        const isFloor1 =
          accessibleSet.size > 0 ? accessibleSet.has(roomNumber) : i < floor1Rooms;

        rooms.push({
          id: uid('sr'),
          roomNumber,
          roomName: `Phòng ${String(roomNumber).padStart(2, '0')}`,
          floor: isFloor1 ? 1 : 2,
          capacity: maxPerRoom,
          studentIds: chunk.map((x) => x.id),
          sbdRange:
            firstSbd && lastSbd
              ? firstSbd === lastSbd
                ? `SBD ${firstSbd}`
                : `Từ SBD ${firstSbd} đến SBD ${lastSbd}`
              : '—',
        });
      }

      if (subject === 'Tiếng Anh') {
        pairedForeignRoomCountByGrade[grade] = roomCount;
      } else if (isNoteForeignLang && !separateNoteLangSchedule) {
        pairedForeignRoomCountByGrade[grade] = (pairedForeignRoomCountByGrade[grade] || 0) + roomCount;
      }

      plans.push({
        id: `plan_${stripAccents(subject).replace(/\s+/g, '_')}_${grade}`,
        grade,
        subject,
        isCompulsory: compulsorySet.has(subject),
        ...(isNoteForeignLang ? { isNoteForeignLang: true } : {}),
        totalStudents: total,
        rooms,
      });
    });
  });

  return { students, plans, gradeRanges };
}

export interface ScheduleProposal {
  id: string;
  kind:
    | 'change_shift'
    | 'allow_opposite_for_unscheduled'
    | 'extend_end_date'
    | 'increase_rooms'
    | 'increase_max_per_day';
  title: string;
  description: string;
  remainingAfter: number;
  payload: {
    grade?: GradeKey;
    newShift?: SessionPeriod;
    newEndDate?: string;
    newAvailableRooms?: number;
    newMaxPerDay?: number;
  };
}

export interface UnscheduledPlanDetail {
  planId: string;
  grade: GradeKey;
  subject: string;
  roomCount: number;
  lockedShift: SessionPeriod;
  reason: string;
}

export interface AutoScheduleResult {
  entries: AutoScheduleEntry[];
  warnings: string[];
  unscheduled: UnscheduledPlanDetail[];
  proposals: ScheduleProposal[];
}

function addDaysIsoLocal(iso: string, days: number): string {
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  dt.setDate(dt.getDate() + days);
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Thuật toán Gợi ý & Xếp lịch thi tự động:
 * - TUYỆT ĐỐI KHÔNG tự đổi ca đã quy định của từng khối (Sáng giữ Sáng, Chiều giữ Chiều) trừ khi người dùng xác nhận đề xuất
 * - CHO PHÉP TÁI SỬ DỤNG PHÒNG THI khi 2 môn KHÔNG trùng khung thời gian (kể cả cùng buổi, sau tối thiểu 30 phút thu bài → phát đề)
 * - Khóa chặt khung giờ Sáng 07:00–11:30, Chiều 13:00–17:00 và đúng khoảng ngày [startDate, endDate]
 * - Khi không xếp đủ: báo rõ lý do từng môn bị vướng + đưa ra các đề xuất đã mô phỏng để người dùng tự quyết định
 */
export function generateAutoSchedule(
  plans: SubjectRoomPlan[],
  config: AutoScheduleConfig,
  extra?: {
    gradeShifts?: GradeShiftsMap;
    shiftRoomRanges?: GradeShiftRoomRanges;
    strictGradeShifts?: boolean;
    allowOppositeShiftForFallback?: boolean;
    buildProposals?: boolean;
    customSubjects?: string[];
  }
): AutoScheduleResult {
  const warnings: string[] = [];
  if (plans.length === 0) {
    return {
      entries: [],
      warnings: ['Chưa có dữ liệu chia phòng theo từng môn. Hãy chạy tự động ở Bước 5 trước.'],
      unscheduled: [],
      proposals: [],
    };
  }

  const dates = listDatesInclusive(config.startDate, config.endDate, config.skipSundays !== false);
  if (dates.length === 0) {
    return {
      entries: [],
      warnings: ['Khoảng ngày thi không hợp lệ hoặc không còn ngày nào sau khi bỏ qua Chủ Nhật.'],
      unscheduled: [],
      proposals: [],
    };
  }

  const morningSlots = Math.max(1, Math.min(4, Math.floor(config.morningSlots || 2)));
  const afternoonSlots = Math.max(0, Math.min(4, Math.floor(config.afternoonSlots || 2)));
  const maxPerDayPerGrade = Math.max(1, Math.min(6, Math.floor(config.maxSubjectsPerDayPerGrade || 2)));
  const availableRooms = Math.max(1, Math.floor(config.availableRooms || 24));
  const lead = Math.max(0, Math.floor(config.handoutLeadMin ?? 5));
  const allowOppositeFallback = Boolean(extra?.allowOppositeShiftForFallback);
  const strictGradeShifts = extra?.strictGradeShifts !== false && !allowOppositeFallback;
  const separateNoteLang = Boolean(config.separateNoteLanguageSchedule);
  const customNormSet = new Set((extra?.customSubjects || []).map((s) => stripAccents(s)));

  interface SlotBucket {
    key: string;
    dateIso: string;
    dateDisplay: string;
    weekday: string;
    period: SessionPeriod;
    slotIndex: number; // 1..N
    usedRooms: number;
    startMin: number;
    endMin: number;
    studentIds: Set<string>;
    gradesInSlot: Set<GradeKey>;
    occupiedRoomNums: Set<number>;
    hasExplicitRangeOccupant: boolean;
  }

  const slots: SlotBucket[] = [];
  dates.forEach((dateIso) => {
    const dateDisplay = isoToDisplayDate(dateIso);
    const weekday = getVietnameseWeekday(dateIso);
    for (let i = 1; i <= morningSlots; i += 1) {
      slots.push({
        key: `${dateIso}_S_${i}`,
        dateIso,
        dateDisplay,
        weekday,
        period: 'Sáng',
        slotIndex: i,
        usedRooms: 0,
        startMin: 0,
        endMin: 0,
        studentIds: new Set(),
        gradesInSlot: new Set(),
        occupiedRoomNums: new Set(),
        hasExplicitRangeOccupant: false,
      });
    }
    for (let i = 1; i <= afternoonSlots; i += 1) {
      slots.push({
        key: `${dateIso}_C_${i}`,
        dateIso,
        dateDisplay,
        weekday,
        period: 'Chiều',
        slotIndex: i,
        usedRooms: 0,
        startMin: 0,
        endMin: 0,
        studentIds: new Set(),
        gradesInSlot: new Set(),
        occupiedRoomNums: new Set(),
        hasExplicitRangeOccupant: false,
      });
    }
  });

  // Đánh dấu tập học sinh cho từng plan để kiểm tra không trùng lịch thi
  const planStudentSets = new Map<string, Set<string>>();
  plans.forEach((p) => {
    const s = new Set<string>();
    p.rooms.forEach((rm) => rm.studentIds.forEach((id) => s.add(id)));
    planStudentSets.set(p.id, s);
  });

  // Đếm số môn đã xếp theo (dateIso, grade)
  const dailyGradeCount = new Map<string, number>();
  const getDailyCount = (dateIso: string, grade: GradeKey) =>
    dailyGradeCount.get(`${dateIso}_${grade}`) || 0;

  // Sắp xếp môn ưu tiên xếp trước: môn bắt buộc / dài phút (Văn, Toán, Ngoại ngữ) -> môn lựa chọn đông -> ít
  const orderedPlans = [...plans].sort((a, b) => {
    const prio = (p: SubjectRoomPlan) => {
      const isNoteLang = Boolean(p.isNoteForeignLang) && !customNormSet.has(stripAccents(p.subject));
      if (p.subject === 'Ngữ văn') return 1;
      if (p.subject === 'Tiếng Anh') return 2;
      if (isNoteLang && !separateNoteLang) return 3;
      if (p.subject === 'Toán') return 4;
      if (p.isCompulsory) return 5;
      return 6;
    };
    const pa = prio(a);
    const pb = prio(b);
    if (pa !== pb) return pa - pb;
    if (b.rooms.length !== a.rooms.length) return b.rooms.length - a.rooms.length;
    return Number(b.grade) - Number(a.grade);
  });

  const preferredPeriodForGrade = (grade: GradeKey): SessionPeriod | 'ANY' => {
    if (extra?.gradeShifts?.[grade]) return extra.gradeShifts[grade];
    if (!config.staggerGrades) return 'ANY';
    if (grade === '11') return 'Sáng';
    if (grade === '10') return 'Chiều';
    return 'ANY';
  };

  // Đếm tổng số môn theo từng khối để rải đều tuyệt đối qua TẤT CẢ ngày thi
  const totalPlansByGrade: Record<GradeKey, number> = { '10': 0, '11': 0, '12': 0 };
  plans.forEach((p) => {
    totalPlansByGrade[p.grade] = (totalPlansByGrade[p.grade] || 0) + 1;
  });
  const idealDailyCap = (grade: GradeKey) =>
    Math.min(
      maxPerDayPerGrade,
      Math.max(1, Math.ceil((totalPlansByGrade[grade] || 1) / Math.max(1, dates.length)))
    );

  // Giới hạn số phòng theo khoảng phòng ca nếu người dùng có nhập
  const getGradeRange = (period: SessionPeriod, grade: GradeKey) => {
    const r = extra?.shiftRoomRanges?.[period]?.[grade];
    if (r?.from && r?.to && r.to >= r.from) {
      return { from: r.from, to: r.to, limit: Math.floor(r.to - r.from + 1) };
    }
    return null;
  };

  // Để ghép Tiếng Anh & Tiếng Pháp cùng ca khi cùng khối
  const placedPlanSlot = new Map<string, SlotBucket>();
  const entries: AutoScheduleEntry[] = [];
  const unscheduled: SubjectRoomPlan[] = [];
  const unscheduledDetails: UnscheduledPlanDetail[] = [];

  // Quy định khung giờ thi chặt chẽ & khoảng cách giữa 2 môn
  const MORNING_WINDOW_START = 7 * 60; // 07:00
  const MORNING_WINDOW_END = 11 * 60 + 30; // 11:30
  const AFTERNOON_WINDOW_START = 13 * 60; // 13:00
  const AFTERNOON_WINDOW_END = 17 * 60; // 17:00
  const MIN_BREAK_BETWEEN_EXAMS = 30; // Từ giờ thu bài môn 1 -> giờ phát đề môn 2 tối thiểu 30 phút

  const getWindowForPeriod = (period: SessionPeriod) =>
    period === 'Sáng'
      ? { start: MORNING_WINDOW_START, end: MORNING_WINDOW_END }
      : { start: AFTERNOON_WINDOW_START, end: AFTERNOON_WINDOW_END };

  // Tính thời gian hợp lệ (phát đề / bắt đầu / thu bài) nằm TRỌN trong khung giờ buổi
  // và cách giờ thu bài của mọi ca trước đó trong cùng buổi ít nhất 30 phút
  const computeFeasibleTiming = (
    slot: SlotBucket,
    duration: number
  ): { handoutMin: number; startMin: number; endMin: number } | null => {
    const win = getWindowForPeriod(slot.period);
    if (slot.startMin > 0) {
      const startMin = slot.startMin;
      const handoutMin = startMin - lead;
      const endMin = startMin + duration;
      if (handoutMin < win.start || endMin > win.end) return null;
      const laterOccupied = slots.filter(
        (sl) =>
          sl !== slot &&
          sl.dateIso === slot.dateIso &&
          sl.period === slot.period &&
          sl.startMin > slot.startMin
      );
      if (laterOccupied.length > 0) {
        const earliestNextHandout = Math.min(...laterOccupied.map((sl) => sl.startMin - lead));
        if (endMin + MIN_BREAK_BETWEEN_EXAMS > earliestNextHandout) return null;
      }
      return { handoutMin, startMin, endMin };
    }

    const otherOccupied = slots.filter(
      (sl) =>
        sl !== slot &&
        sl.dateIso === slot.dateIso &&
        sl.period === slot.period &&
        sl.endMin > 0
    );

    let earliestHandout = win.start;
    if (otherOccupied.length > 0) {
      const latestEnd = Math.max(...otherOccupied.map((sl) => sl.endMin));
      earliestHandout = Math.max(earliestHandout, latestEnd + MIN_BREAK_BETWEEN_EXAMS);
    }

    const handoutMin = Math.ceil(earliestHandout / 5) * 5;
    const startMin = handoutMin + lead;
    const endMin = startMin + duration;

    if (handoutMin < win.start || endMin > win.end) return null;
    return { handoutMin, startMin, endMin };
  };

  // Tạo thêm ca nối tiếp NGAY TRONG khoảng ngày đã chọn để TÁI SỬ DỤNG PHÒNG TRỐNG sau khi môn trước thi xong + nghỉ >= 30 phút.
  // TUYỆT ĐỐI KHÔNG tự thêm ngày ngoài [startDate, endDate] và KHÔNG tự nhảy sang ca đối diện khi strictGradeShifts = true!
  const addExtraSlotInExistingDates = (
    grade: GradeKey,
    duration: number,
    neededRooms: number,
    planStudents: Set<string>,
    allowedPeriods: SessionPeriod[],
    enforceDailyCap: boolean
  ): SlotBucket | null => {
    const sortedDates = [...dates].sort((a, b) => {
      const da = getDailyCount(a, grade);
      const db = getDailyCount(b, grade);
      if (da !== db) return da - db;
      return a.localeCompare(b);
    });

    for (const dateIso of sortedDates) {
      if (enforceDailyCap && getDailyCount(dateIso, grade) >= maxPerDayPerGrade) continue;
      for (const period of allowedPeriods) {
        if (period === 'Chiều' && afternoonSlots <= 0 && strictGradeShifts) continue;
        const rangeInfo = getGradeRange(period, grade);
        if (rangeInfo && neededRooms > rangeInfo.limit) continue;
        const existingInPeriod = slots.filter(
          (sl) => sl.dateIso === dateIso && sl.period === period
        );
        const nextIdx =
          existingInPeriod.length > 0
            ? Math.max(...existingInPeriod.map((sl) => sl.slotIndex)) + 1
            : 1;
        // Ca mới nối tiếp có occupiedRoomNums rỗng => TÁI SỬ DỤNG toàn bộ phòng đã trống sau môn trước!
        const probe: SlotBucket = {
          key: `${dateIso}_${period === 'Sáng' ? 'S' : 'C'}_${nextIdx}`,
          dateIso,
          dateDisplay: isoToDisplayDate(dateIso),
          weekday: getVietnameseWeekday(dateIso),
          period,
          slotIndex: nextIdx,
          usedRooms: 0,
          startMin: 0,
          endMin: 0,
          studentIds: new Set(),
          gradesInSlot: new Set(),
          occupiedRoomNums: new Set(),
          hasExplicitRangeOccupant: false,
        };
        if (
          probe.usedRooms + neededRooms <= availableRooms &&
          ![...planStudents].some((sid) => probe.studentIds.has(sid)) &&
          computeFeasibleTiming(probe, duration) !== null
        ) {
          slots.push(probe);
          return probe;
        }
      }
    }
    return null;
  };

  // Theo dõi các môn ngoại ngữ ghi chú buộc phải tách sang khung giờ khác vì có HS thi nhiều ngoại ngữ cùng lúc
  const splitDueToStudentOverlap: string[] = [];

  orderedPlans.forEach((plan) => {
    const duration = Math.max(
      15,
      Math.floor(
        config.subjectDurations[plan.subject] ??
          DEFAULT_SUBJECT_DURATIONS[plan.subject] ??
          (isOtherForeignLanguageLabel(plan.subject) ? 50 : 45)
      )
    );
    const neededRooms = plan.rooms.length;
    const planRoomNums = plan.rooms.map((rm) => rm.roomNumber);
    const planStudents = planStudentSets.get(plan.id)!;
    const pref = preferredPeriodForGrade(plan.grade);
    const lockedShift: SessionPeriod = pref === 'Chiều' ? 'Chiều' : 'Sáng';

    const isCustomIndependent = customNormSet.has(stripAccents(plan.subject));
    const isFlowANoteLang = Boolean(plan.isNoteForeignLang) && !isCustomIndependent;
    const mustPairWithEnglish = isFlowANoteLang && !separateNoteLang;
    const mustAvoidEnglishSlot = (isFlowANoteLang && separateNoteLang) || isCustomIndependent;

    const engPlanForGrade = orderedPlans.find(
      (p) => p.grade === plan.grade && p.subject === 'Tiếng Anh'
    );
    const engSlotForGrade = engPlanForGrade ? placedPlanSlot.get(engPlanForGrade.id) || null : null;

    // Luồng A mặc định: đặt ngoại ngữ ghi chú CHUNG BUỔI Ngoại ngữ với Tiếng Anh của cùng khối
    // (đánh số phòng nối tiếp ngay sau phòng Tiếng Anh cuối cùng, không trùng HS & không trùng số phòng)
    let chosen: SlotBucket | null = null;
    let pairedWithEnglishSlot = false;
    if (mustPairWithEnglish && engSlotForGrade) {
      if (!strictGradeShifts || pref === 'ANY' || engSlotForGrade.period === pref) {
        let overlap = false;
        planStudents.forEach((id) => {
          if (engSlotForGrade.studentIds.has(id)) overlap = true;
        });
        const roomCollision = planRoomNums.some((rn) => engSlotForGrade.occupiedRoomNums.has(rn));
        if (overlap) {
          splitDueToStudentOverlap.push(`${plan.subject} (K${plan.grade})`);
        } else if (
          !roomCollision &&
          computeFeasibleTiming(engSlotForGrade, duration) !== null
        ) {
          chosen = engSlotForGrade;
          pairedWithEnglishSlot = true;
          if (engSlotForGrade.usedRooms + neededRooms > availableRooms) {
            warnings.push(
              `Khối ${plan.grade}: Môn ${plan.subject} (${neededRooms} phòng: ${plan.rooms
                .map((r) => r.roomName)
                .join(', ')}) được xếp chung buổi Ngoại ngữ với Tiếng Anh nên cần chuẩn bị tổng cộng ${
                engSlotForGrade.usedRooms + neededRooms
              } phòng trong ca này.`
            );
          }
        }
      }
    }

    const canFitInSlot = (
      slot: SlotBucket,
      dailyCapLimit: number,
      checkPeriod: boolean,
      respectRange: boolean
    ): boolean => {
      if (checkPeriod && pref !== 'ANY' && slot.period !== pref) return false;
      // Luồng A (khi bật tách lịch riêng) & Luồng B (+ Thêm môn): TUYỆT ĐỐI KHÔNG trùng ca/giờ với Tiếng Anh của khối đó
      if (
        mustAvoidEnglishSlot &&
        engSlotForGrade &&
        (slot === engSlotForGrade ||
          (slot.dateIso === engSlotForGrade.dateIso &&
            slot.period === engSlotForGrade.period &&
            slot.startMin > 0 &&
            slot.startMin === engSlotForGrade.startMin))
      ) {
        return false;
      }
      if (dailyCapLimit > 0 && getDailyCount(slot.dateIso, plan.grade) >= dailyCapLimit) {
        return false;
      }
      const rangeInfo = getGradeRange(slot.period, plan.grade);
      if (respectRange && rangeInfo && neededRooms > rangeInfo.limit) return false;
      if (slot.usedRooms + neededRooms > availableRooms) return false;
      // Nếu có quy định khoảng phòng cụ thể (VD: P.01–14) thì 2 môn thi CÙNG LÚC không được đè chung số phòng;
      // muốn dùng lại P.01–14 thì phải ở ca nối tiếp sau khi môn trước đã thi xong + 30 phút!
      if (
        slot.usedRooms > 0 &&
        (Boolean(rangeInfo) || slot.hasExplicitRangeOccupant) &&
        planRoomNums.some((rn) => slot.occupiedRoomNums.has(rn))
      ) {
        return false;
      }
      // Kiểm tra không trùng bất kỳ thí sinh nào trong cùng ca thi
      for (const sid of planStudents) {
        if (slot.studentIds.has(sid)) return false;
      }
      // BẮT BUỘC nằm trong khung giờ buổi (Sáng 07:00–11:30, Chiều 13:00–17:00)
      // và cách giờ thu bài môn trước tối thiểu 30 phút
      if (computeFeasibleTiming(slot, duration) === null) return false;
      return true;
    };

    const pickBest = (
      dailyCapLimit: number,
      checkPeriod: boolean,
      respectRange: boolean
    ): SlotBucket | null => {
      const candidates = slots.filter((sl) =>
        canFitInSlot(sl, dailyCapLimit, checkPeriod, respectRange)
      );
      if (!candidates.length) return null;
      candidates.sort((a, b) => {
        const da = getDailyCount(a.dateIso, plan.grade);
        const db = getDailyCount(b.dateIso, plan.grade);
        if (da !== db) return da - db;
        // Ưu tiên tái sử dụng slot trống trước để rải đều khung giờ
        if (a.usedRooms !== b.usedRooms) return a.usedRooms - b.usedRooms;
        if (a.dateIso !== b.dateIso) return a.dateIso.localeCompare(b.dateIso);
        if (a.period !== b.period) return a.period === 'Sáng' ? -1 : 1;
        return a.slotIndex - b.slotIndex;
      });
      return candidates[0];
    };

    const lockedPeriods: SessionPeriod[] =
      pref === 'Sáng'
        ? ['Sáng']
        : pref === 'Chiều'
          ? ['Chiều']
          : afternoonSlots > 0
            ? ['Sáng', 'Chiều']
            : ['Sáng'];

    const spreadCap = idealDailyCap(plan.grade);

    // 1. Luôn thử trong ĐÚNG CA ĐÃ QUY ĐỊNH trước (ưu tiên rải đều các ngày, tôn trọng khoảng phòng & số môn/ngày)
    if (!chosen) chosen = pickBest(spreadCap, true, true);
    if (!chosen) chosen = pickBest(maxPerDayPerGrade, true, true);

    // 2. Thử mở thêm ca nối tiếp NGAY TRONG CÙNG BUỔI ĐÃ QUY ĐỊNH để TÁI SỬ DỤNG các phòng đã trống
    if (!chosen) {
      chosen = addExtraSlotInExistingDates(
        plan.grade,
        duration,
        neededRooms,
        planStudents,
        lockedPeriods,
        true
      );
    }

    // 3. Nếu vẫn vướng maxPerDayPerGrade nhưng còn khoảng trống thời gian trong buổi khóa, thử bỏ giới hạn mềm spreadCap trong ĐÚNG ca khóa (chỉ khi người dùng chưa khóa quá chặt? Ta tôn trọng maxPerDayPerGrade để báo rõ lý do!)
    // 4. CHỈ khi người dùng đã bấm ĐỒNG Ý đề xuất mượn ca đối diện (allowOppositeFallback = true) thì mới thử sang ca đối diện!
    if (!chosen && !strictGradeShifts) {
      if (!chosen) chosen = pickBest(spreadCap, false, true);
      if (!chosen) chosen = pickBest(maxPerDayPerGrade, false, true);
      if (!chosen) chosen = pickBest(0, false, false);
      if (!chosen) {
        const oppPeriods: SessionPeriod[] =
          pref === 'Sáng'
            ? afternoonSlots > 0
              ? ['Sáng', 'Chiều']
              : ['Sáng']
            : pref === 'Chiều'
              ? ['Chiều', 'Sáng']
              : ['Sáng', 'Chiều'];
        chosen = addExtraSlotInExistingDates(
          plan.grade,
          duration,
          neededRooms,
          planStudents,
          oppPeriods,
          false
        );
      }
    }

    if (!chosen) {
      unscheduled.push(plan);
      const rangeInfo = getGradeRange(lockedShift, plan.grade);
      let reason = '';
      if (neededRooms > availableRooms) {
        reason = `Cần ${neededRooms} phòng nhưng tổng số phòng khả dụng chỉ có ${availableRooms} phòng.`;
      } else if (rangeInfo && neededRooms > rangeInfo.limit) {
        reason = `Cần ${neededRooms} phòng nhưng khoảng phòng ca ${lockedShift} quy định cho Khối ${plan.grade} (${rangeInfo.from}–${rangeInfo.to}) chỉ có ${rangeInfo.limit} phòng.`;
      } else if (dates.every((d) => getDailyCount(d, plan.grade) >= maxPerDayPerGrade)) {
        reason = `Khối ${plan.grade} đã đạt tối đa ${maxPerDayPerGrade} môn/ngày trên cả ${dates.length} ngày thi.`;
      } else if (lockedShift === 'Chiều' && afternoonSlots <= 0) {
        reason = `Khối ${plan.grade} đang đặt Ca Chiều nhưng số ca Chiều/ngày đang bằng 0.`;
      } else {
        reason = `Hết khung giờ hợp lệ trong Ca ${lockedShift} (${lockedShift === 'Sáng' ? '07:00–11:30' : '13:00–17:00'}, nghỉ ≥ 30 phút giữa 2 môn) dù đã tái sử dụng lại phòng trống sau khi môn trước kết thúc.`;
      }
      unscheduledDetails.push({
        planId: plan.id,
        grade: plan.grade,
        subject: plan.subject,
        roomCount: neededRooms,
        lockedShift,
        reason,
      });
      return;
    }

    const timing = computeFeasibleTiming(chosen, duration);
    if (!timing) {
      unscheduled.push(plan);
      unscheduledDetails.push({
        planId: plan.id,
        grade: plan.grade,
        subject: plan.subject,
        roomCount: neededRooms,
        lockedShift,
        reason: `Không đủ thời lượng ${duration} phút nằm gọn trong khung giờ Ca ${lockedShift}.`,
      });
      return;
    }

    const { handoutMin, startMin, endMin } = timing;
    const planHasExplicitRange = Boolean(getGradeRange(chosen.period, plan.grade));

    chosen.usedRooms += neededRooms;
    chosen.startMin = startMin;
    chosen.endMin = Math.max(chosen.endMin, endMin);
    chosen.gradesInSlot.add(plan.grade);
    planRoomNums.forEach((rn) => chosen!.occupiedRoomNums.add(rn));
    if (planHasExplicitRange) chosen.hasExplicitRangeOccupant = true;
    planStudents.forEach((id) => chosen!.studentIds.add(id));
    if (!pairedWithEnglishSlot) {
      dailyGradeCount.set(
        `${chosen.dateIso}_${plan.grade}`,
        getDailyCount(chosen.dateIso, plan.grade) + 1
      );
    }
    placedPlanSlot.set(plan.id, chosen);

    entries.push({
      id: uid('sch'),
      date: chosen.dateDisplay,
      weekday: chosen.weekday,
      period: chosen.period,
      slotIndex: chosen.slotIndex,
      grade: plan.grade,
      subject: plan.subject,
      durationMin: duration,
      handoutTime: formatMinutesToG(handoutMin),
      startTime: formatMinutesToG(startMin),
      endTime: formatMinutesToG(endMin),
      roomCount: neededRooms,
      note: isDeptExamSubject(config, plan.grade, plan.subject) ? 'Đề Sở' : 'Đề trường',
    });
  });

  if (splitDueToStudentOverlap.length > 0) {
    warnings.push(
      `Có thí sinh đăng ký nhiều ngoại ngữ/môn riêng cùng lúc nên hệ thống đã tách lịch khác giờ cho ${splitDueToStudentOverlap.join(', ')} để không trùng giờ thi.`
    );
  }

  // Sắp xếp lại lịch theo Ngày -> Buổi -> Khối -> Giờ bắt đầu
  entries.sort((a, b) => {
    const da = displayDateToIso(a.date);
    const db = displayDateToIso(b.date);
    if (da !== db) return da.localeCompare(db);
    if (a.period !== b.period) return a.period === 'Sáng' ? -1 : 1;
    const sa = parseTimeToMinutes(a.startTime) || 0;
    const sb = parseTimeToMinutes(b.startTime) || 0;
    if (sa !== sb) return sa - sb;
    return Number(b.grade) - Number(a.grade);
  });

  const proposals: ScheduleProposal[] = [];

  if (unscheduled.length > 0) {
    const startDisplay = isoToDisplayDate(config.startDate);
    const endDisplay = isoToDisplayDate(config.endDate);
    const totalNeededRoomsTop2 = [...orderedPlans]
      .map((p) => p.rooms.length)
      .sort((a, b) => b - a);
    const minParallelRooms =
      totalNeededRoomsTop2.length >= 2 ? totalNeededRoomsTop2[0] + totalNeededRoomsTop2[1] : 0;

    const maxRoomsSinglePlan = Math.max(0, ...unscheduled.map((p) => p.rooms.length));
    const roomTooSmallForAny = maxRoomsSinglePlan > availableRooms;
    const cannotRunParallel = minParallelRooms > availableRooms;

    warnings.push(
      `Không thể xếp đủ lịch trong khoảng ${startDisplay} – ${endDisplay} (${dates.length} ngày khả dụng${config.skipSundays !== false ? ', đã bỏ Chủ Nhật' : ''}) khi giữ đúng ca thi đã quy định. Hệ thống TUYỆT ĐỐI KHÔNG tự ý đổi ca. Còn ${unscheduled.length}/${orderedPlans.length} môn chưa xếp được: ${unscheduled
        .map((p) => `${p.subject} (K${p.grade}, ${p.rooms.length}P)`)
        .join(', ')}.`
    );

    if (roomTooSmallForAny) {
      warnings.push(
        `Thiếu phòng: Có môn cần ${maxRoomsSinglePlan} phòng nhưng bạn chỉ khai báo ${availableRooms} phòng khả dụng.`
      );
    } else if (cannotRunParallel) {
      warnings.push(
        `Phòng thi song song: ${availableRooms} phòng khả dụng nhỏ hơn tổng phòng của 2 khối thi cùng lúc (tối thiểu ${minParallelRooms} phòng), nên hệ thống đã tự xếp nối tiếp để tái sử dụng lại phòng trống sau khi môn trước thi xong (nghỉ ≥ 30 phút), nhưng vẫn không đủ khung giờ trong ${dates.length} ngày.`
      );
    }

    // Chỉ mô phỏng tạo danh sách đề xuất khi không phải đang chạy bên trong mô phỏng
    if (extra?.buildProposals !== false && strictGradeShifts) {
      const simBaseExtra = {
        ...extra,
        buildProposals: false,
      };

      // Đề xuất 1: Thử chuyển riêng từng khối đang kẹt sang ca đối diện
      const stuckGrades = [...new Set(unscheduled.map((p) => p.grade))];
      stuckGrades.forEach((g) => {
        const curShift = preferredPeriodForGrade(g);
        if (curShift === 'ANY') return;
        const targetShift: SessionPeriod = curShift === 'Sáng' ? 'Chiều' : 'Sáng';
        const nextShifts: GradeShiftsMap = {
          ...(extra?.gradeShifts || { '10': 'Chiều', '11': 'Sáng', '12': 'Sáng' }),
          [g]: targetShift,
        };
        const simCfg: AutoScheduleConfig = {
          ...config,
          afternoonSlots: targetShift === 'Chiều' ? Math.max(1, config.afternoonSlots) : config.afternoonSlots,
        };
        const sim = generateAutoSchedule(plans, simCfg, {
          ...simBaseExtra,
          gradeShifts: nextShifts,
          strictGradeShifts: true,
        });
        if (sim.unscheduled.length < unscheduled.length) {
          proposals.push({
            id: `prop_shift_${g}_${targetShift}`,
            kind: 'change_shift',
            title: `Chuyển Khối ${g} từ Ca ${curShift} sang Ca ${targetShift}`,
            description:
              sim.unscheduled.length === 0
                ? `Giữ nguyên các khối khác, chỉ chuyển Khối ${g} sang Ca ${targetShift} sẽ xếp đủ ${orderedPlans.length}/${orderedPlans.length} môn đúng khung giờ & nghỉ 30 phút.`
                : `Giảm số môn chưa xếp được từ ${unscheduled.length} xuống còn ${sim.unscheduled.length} môn.`,
            remainingAfter: sim.unscheduled.length,
            payload: { grade: g, newShift: targetShift },
          });
        }
      });

      // Đề xuất 2: Giữ ca mặc định của tất cả các khối, chỉ cho phép mượn ca đối diện cho RIÊNG các môn bị kẹt
      const simBorrow = generateAutoSchedule(plans, {
        ...config,
        afternoonSlots: Math.max(1, config.afternoonSlots),
      }, {
        ...simBaseExtra,
        strictGradeShifts: false,
        allowOppositeShiftForFallback: true,
      });
      if (simBorrow.unscheduled.length < unscheduled.length) {
        proposals.push({
          id: 'prop_borrow_opposite',
          kind: 'allow_opposite_for_unscheduled',
          title: 'Cho phép mượn ca đối diện cho riêng các môn chưa xếp được',
          description:
            simBorrow.unscheduled.length === 0
              ? `Giữ tối đa các môn đúng ca đã quy định, chỉ chuyển phần bị kẹt (${unscheduled.length} môn) sang ca còn lại để xếp đủ ${orderedPlans.length}/${orderedPlans.length} môn.`
              : `Giảm số môn chưa xếp được từ ${unscheduled.length} xuống còn ${simBorrow.unscheduled.length} môn.`,
          remainingAfter: simBorrow.unscheduled.length,
          payload: {},
        });
      }

      // Đề xuất 3: Mở rộng ngày kết thúc (tìm số ngày ít nhất cần thêm)
      for (let extraDays = 1; extraDays <= 7; extraDays += 1) {
        const candidateEnd = addDaysIsoLocal(config.endDate, extraDays);
        const simExt = generateAutoSchedule(
          plans,
          { ...config, endDate: candidateEnd },
          { ...simBaseExtra, strictGradeShifts: true }
        );
        if (simExt.unscheduled.length === 0) {
          const validDays = listDatesInclusive(
            config.startDate,
            candidateEnd,
            config.skipSundays !== false
          ).length;
          proposals.push({
            id: `prop_end_${candidateEnd}`,
            kind: 'extend_end_date',
            title: `Mở rộng ngày thi đến ${isoToDisplayDate(candidateEnd)}`,
            description: `Giữ nguyên toàn bộ ca thi đã quy định, chỉ thêm thời gian (tổng ${validDays} ngày thi) sẽ xếp đủ ${orderedPlans.length}/${orderedPlans.length} môn.`,
            remainingAfter: 0,
            payload: { newEndDate: candidateEnd },
          });
          break;
        }
      }

      // Đề xuất 4: Tăng số phòng khả dụng (nếu thiếu phòng song song hoặc thiếu phòng cho 1 môn)
      const targetRooms = Math.max(maxRoomsSinglePlan, minParallelRooms);
      if (targetRooms > availableRooms) {
        const simRooms = generateAutoSchedule(
          plans,
          { ...config, availableRooms: targetRooms },
          { ...simBaseExtra, strictGradeShifts: true }
        );
        if (simRooms.unscheduled.length < unscheduled.length) {
          proposals.push({
            id: `prop_rooms_${targetRooms}`,
            kind: 'increase_rooms',
            title: `Tăng tổng số phòng khả dụng lên ${targetRooms} phòng`,
            description:
              simRooms.unscheduled.length === 0
                ? `Giữ nguyên ca thi & khoảng ngày thi, đủ ${targetRooms} phòng để 2 khối thi song song và xếp đủ ${orderedPlans.length}/${orderedPlans.length} môn.`
                : `Giảm số môn chưa xếp được từ ${unscheduled.length} xuống còn ${simRooms.unscheduled.length} môn.`,
            remainingAfter: simRooms.unscheduled.length,
            payload: { newAvailableRooms: targetRooms },
          });
        }
      }

      // Đề xuất 5: Tăng giới hạn số môn/ngày/khối nếu đang bị kẹt do maxPerDayPerGrade
      if (maxPerDayPerGrade < 5) {
        const simMax = generateAutoSchedule(
          plans,
          { ...config, maxSubjectsPerDayPerGrade: maxPerDayPerGrade + 1 },
          { ...simBaseExtra, strictGradeShifts: true }
        );
        if (simMax.unscheduled.length < unscheduled.length) {
          proposals.push({
            id: `prop_max_per_day_${maxPerDayPerGrade + 1}`,
            kind: 'increase_max_per_day',
            title: `Tăng tối đa lên ${maxPerDayPerGrade + 1} môn/ngày/khối`,
            description:
              simMax.unscheduled.length === 0
                ? `Giữ nguyên ca thi & khoảng ngày, tăng giới hạn môn/ngày sẽ xếp đủ ${orderedPlans.length}/${orderedPlans.length} môn.`
                : `Giảm số môn chưa xếp được từ ${unscheduled.length} xuống còn ${simMax.unscheduled.length} môn.`,
            remainingAfter: simMax.unscheduled.length,
            payload: { newMaxPerDay: maxPerDayPerGrade + 1 },
          });
        }
      }

      // Ưu tiên đề xuất giải quyết đủ 100% lên trước
      proposals.sort((a, b) => a.remainingAfter - b.remainingAfter);
    }
  }

  return { entries, warnings, unscheduled: unscheduledDetails, proposals };
}

/**
 * Chuyển kết quả lịch thi tự động sang `ExamSession[]` để dùng cho phân công giám thị & gói web tra cứu
 */
export function convertAutoScheduleToSessions(entries: AutoScheduleEntry[]): ExamSession[] {
  return entries.map((e, idx) => {
    const startMin = parseTimeToMinutes(e.startTime) ?? (e.period === 'Sáng' ? 450 : 810);
    const endMin = parseTimeToMinutes(e.endTime) ?? startMin + e.durationMin;
    const session: ExamSession = {
      id: `ca_auto_${idx + 1}`,
      examDate: e.date,
      period: e.period,
      slotLabel: `Ca ${e.slotIndex} (K${e.grade})`,
      subject: e.subject,
      startTime: formatMinutesToColon(startMin),
      endTime: formatMinutesToColon(endMin),
      durationMin: e.durationMin,
      comboFilter: 'ALL',
      grade: e.grade,
      handoutTime: e.handoutTime,
      roomCount: e.roomCount,
      name: '',
    };
    session.name = formatSessionLabel(session);
    return session;
  });
}

function esc(value: string | number | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Dựng HTML in danh sách niêm yết phòng thi đúng chuẩn PDF "niem-yet_chung_12.pdf"
 */
export function buildPrintableSubjectRoomHTML(
  meta: ExamMeta,
  plan: SubjectRoomPlan,
  room: SubjectRoom,
  studentMap: Map<string, Student>
): string {
  const dept = (meta.department || 'SỞ GIÁO DỤC VÀ ĐÀO TẠO')
    .replace(/GD\s*&\s*ĐT/gi, 'GIÁO DỤC VÀ ĐÀO TẠO')
    .toUpperCase();
  const school = (meta.school || '').toUpperCase();
  const cleanYear = (meta.schoolYear || '').replace(/\s*-\s*/g, '-').toUpperCase();
  const examLine = `${(meta.examName || 'KIỂM TRA').toUpperCase()} - NĂM HỌC ${cleanYear}`;
  const roomNum = String(room.roomNumber).padStart(2, '0');
  const subjectText = (plan.subject || '').toUpperCase();

  const rowsHtml = room.studentIds
    .map((sid, idx) => {
      const st = studentMap.get(sid);
      if (!st) return '';
      return `
        <tr>
          <td class="nm-center">${idx + 1}</td>
          <td class="nm-center">${esc(st.sbd)}</td>
          <td class="nm-name">${esc(st.fullName)}</td>
          <td class="nm-center">${esc(st.className)}</td>
          <td></td>
        </tr>
      `;
    })
    .join('');

  return `
    <div class="print-sheet niemyet-sheet">
      <div class="niemyet-header">
        <div class="niemyet-col-left">
          <div class="niemyet-dept">${esc(dept)}</div>
          <div class="niemyet-school">${esc(school)}</div>
          <div class="niemyet-exam">${esc(examLine)}</div>
        </div>
        <div class="niemyet-col-right">
          <div class="niemyet-title">DANH SÁCH NIÊM YẾT</div>
          <div class="niemyet-room">Phòng số: <strong>${esc(roomNum)}</strong></div>
          <div class="niemyet-subject">Môn: ${esc(subjectText)}</div>
        </div>
      </div>

      <table class="niemyet-table">
        <thead>
          <tr>
            <th style="width:42px;">STT</th>
            <th style="width:84px;">SBD</th>
            <th>Họ và tên thí sinh</th>
            <th style="width:68px;">Lớp</th>
            <th style="width:140px;">Ghi chú</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="niemyet-footer-count">Danh sách có ${room.studentIds.length} thí sinh dự thi</div>
    </div>
  `;
}

export function triggerPrintSubjectRooms(
  meta: ExamMeta,
  plan: SubjectRoomPlan,
  rooms: SubjectRoom[],
  students: Student[]
): void {
  const printArea = document.getElementById('print-area');
  if (!printArea) return;
  const studentMap = new Map(students.map((s) => [s.id, s]));
  printArea.innerHTML = rooms
    .map((rm) => buildPrintableSubjectRoomHTML(meta, plan, rm, studentMap))
    .join('');

  let styleEl = document.getElementById('dynamic-page-style') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'dynamic-page-style';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = '@page { size: A4 portrait; margin: 12mm; }';
  window.print();
}

interface DisplayScheduleRow {
  date: string;
  weekday: string;
  period: SessionPeriod;
  grade: GradeKey;
  subjectLabel: string;
  durationMin: number;
  handoutTime: string;
  startTime: string;
  endTime: string;
  note: string;
}

export function buildGroupedOfficialScheduleRows(
  entries: AutoScheduleEntry[],
  options: { includeGradeSuffix: boolean }
): DisplayScheduleRow[] {
  const sorted = [...entries].sort((a, b) => {
    const da = displayDateToIso(a.date);
    const db = displayDateToIso(b.date);
    if (da !== db) return da.localeCompare(db);
    if (a.period !== b.period) return a.period === 'Sáng' ? -1 : 1;
    const sa = parseTimeToMinutes(a.startTime) || 0;
    const sb = parseTimeToMinutes(b.startTime) || 0;
    if (sa !== sb) return sa - sb;
    if (Number(b.grade) !== Number(a.grade)) return Number(b.grade) - Number(a.grade);
    return compareVN(a.subject, b.subject);
  });

  // Gom Tiếng Anh & mọi ngoại ngữ khác xếp cùng ngày, cùng buổi, cùng giờ, cùng khối thành "Ngoại ngữ (Anh, Pháp, Trung...)" / "Ngoại ngữ 11"
  const grouped: DisplayScheduleRow[] = [];
  const used = new Set<number>();
  const isForeignLangSubject = (subj: string) =>
    subj === 'Tiếng Anh' || KNOWN_NOTE_FOREIGN_LANGUAGES.includes(subj);

  for (let i = 0; i < sorted.length; i += 1) {
    if (used.has(i)) continue;
    const cur = sorted[i];
    if (isForeignLangSubject(cur.subject)) {
      const partners: AutoScheduleEntry[] = [cur];
      const partnerIndices: number[] = [i];
      for (let j = i + 1; j < sorted.length; j += 1) {
        if (used.has(j)) continue;
        const other = sorted[j];
        if (
          isForeignLangSubject(other.subject) &&
          !partners.some((p) => p.subject === other.subject) &&
          other.grade === cur.grade &&
          other.date === cur.date &&
          other.period === cur.period &&
          other.startTime === cur.startTime &&
          other.endTime === cur.endTime
        ) {
          partners.push(other);
          partnerIndices.push(j);
        }
      }
      if (partners.length > 1) {
        partnerIndices.forEach((idx) => used.add(idx));
        const uniqueNotes = [
          ...new Set(partners.map((p) => (p.note || 'Đề trường').trim()).filter(Boolean)),
        ];
        const shortList = partners
          .sort((a, b) => (a.subject === 'Tiếng Anh' ? -1 : b.subject === 'Tiếng Anh' ? 1 : compareVN(a.subject, b.subject)))
          .map((p) => getForeignLanguageShortLabel(p.subject))
          .join(', ');
        grouped.push({
          date: cur.date,
          weekday: cur.weekday,
          period: cur.period,
          grade: cur.grade,
          subjectLabel: options.includeGradeSuffix
            ? `Ngoại ngữ ${cur.grade}`
            : `Ngoại ngữ (${shortList})`,
          durationMin: cur.durationMin,
          handoutTime: cur.handoutTime,
          startTime: cur.startTime,
          endTime: cur.endTime,
          note: uniqueNotes.join(', '),
        });
        continue;
      }
    }
    used.add(i);
    const shortSubj = getSubjectDisplayShort(cur.subject);
    grouped.push({
      date: cur.date,
      weekday: cur.weekday,
      period: cur.period,
      grade: cur.grade,
      subjectLabel: options.includeGradeSuffix ? `${shortSubj} ${cur.grade}` : shortSubj,
      durationMin: cur.durationMin,
      handoutTime: cur.handoutTime,
      startTime: cur.startTime,
      endTime: cur.endTime,
      note: (cur.note || 'Đề trường').trim(),
    });
  }

  return grouped;
}

function buildOfficialScheduleTableHTML(
  rows: DisplayScheduleRow[],
  showNoteCol: boolean
): string {
  // Tính rowspan cho Ngày/Thứ và Buổi giống mẫu thông báo chính thức
  const dateSpans: number[] = new Array(rows.length).fill(0);
  const periodSpans: number[] = new Array(rows.length).fill(0);

  let i = 0;
  while (i < rows.length) {
    let j = i + 1;
    while (j < rows.length && rows[j].date === rows[i].date) j += 1;
    dateSpans[i] = j - i;

    let p = i;
    while (p < j) {
      let q = p + 1;
      while (q < j && rows[q].period === rows[p].period) q += 1;
      periodSpans[p] = q - p;
      p = q;
    }
    i = j;
  }

  const bodyHtml = rows
    .map((r, idx) => {
      const dateCell =
        dateSpans[idx] > 0
          ? `<td class="sched-doc-center sched-doc-date" rowspan="${dateSpans[idx]}"><strong>${esc(r.date)}</strong>${r.weekday ? `<br/><strong>(${esc(r.weekday)})</strong>` : ''}</td>`
          : '';
      const periodCell =
        periodSpans[idx] > 0
          ? `<td class="sched-doc-center" rowspan="${periodSpans[idx]}">${esc(r.period)}</td>`
          : '';
      const noteCell = showNoteCol
        ? `<td class="sched-doc-center">${esc(r.note)}</td>`
        : '';
      return `
        <tr>
          ${dateCell}
          ${periodCell}
          <td class="sched-doc-center">${esc(r.subjectLabel)}</td>
          <td class="sched-doc-center">${esc(r.durationMin)} phút</td>
          <td class="sched-doc-center">${esc(r.handoutTime)}</td>
          <td class="sched-doc-center">${esc(r.startTime)}</td>
          <td class="sched-doc-center">${esc(r.endTime)}</td>
          ${noteCell}
        </tr>
      `;
    })
    .join('');

  return `
    <table class="sched-doc-table">
      <thead>
        <tr>
          <th style="width:16%;">Ngày/Thứ</th>
          <th style="width:9%;">Buổi</th>
          <th style="width:${showNoteCol ? '20%' : '23%'};">Môn kiểm tra</th>
          <th style="width:12%;">Thời<br/>gian<br/>làm bài</th>
          <th style="width:10%;">Giờ<br/>phát<br/>đề</th>
          <th style="width:11%;">Giờ bắt<br/>đầu<br/>làm bài</th>
          <th style="width:10%;">Giờ<br/>thu<br/>bài</th>
          ${showNoteCol ? '<th style="width:12%;">Ghi chú</th>' : ''}
        </tr>
      </thead>
      <tbody>${bodyHtml}</tbody>
    </table>
  `;
}

export function buildOfficialScheduleNoticeHTML(
  meta: ExamMeta,
  entries: AutoScheduleEntry[]
): string {
  const dept = (meta.department || 'SỞ GD&ĐT').trim().toUpperCase();
  const school = (meta.school || '').trim().toUpperCase();
  const cleanYear = (meta.schoolYear || '').replace(/\s*[-–—]\s*/g, '-').trim();
  const examNameRaw = (meta.examName || 'Lịch kiểm tra').trim();
  const examLine = cleanYear
    ? `Về việc Lịch ${examNameRaw} năm học ${cleanYear}`
    : `Về việc Lịch ${examNameRaw}`;

  const dateMatch = (meta.examDate || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const place = (meta.location || '').trim() || 'Cần Thơ';
  const signDateLine = dateMatch
    ? `${place}, ngày ${dateMatch[1].padStart(2, '0')} tháng ${dateMatch[2].padStart(2, '0')} năm ${dateMatch[3]}`
    : `${place}, ngày ..... tháng ..... năm .........`;

  const g12Entries = entries.filter((e) => e.grade === '12');
  const g1011Entries = entries.filter((e) => e.grade === '10' || e.grade === '11');

  const g12Rows = buildGroupedOfficialScheduleRows(g12Entries, { includeGradeSuffix: false });
  const g1011Rows = buildGroupedOfficialScheduleRows(g1011Entries, { includeGradeSuffix: true });

  const hasNonSchoolNoteIn1011 = g1011Rows.some(
    (r) => r.note && r.note.toLowerCase() !== 'đề trường'
  );

  let sectionNum = 1;
  const sectionsHtml: string[] = [];

  if (g12Rows.length > 0) {
    sectionsHtml.push(`
      <div class="sched-doc-section">
        <div class="sched-doc-section-title">${sectionNum}. Lịch kiểm tra Khối 12</div>
        ${buildOfficialScheduleTableHTML(g12Rows, true)}
      </div>
    `);
    sectionNum += 1;
  }

  if (g1011Rows.length > 0) {
    const titleSuffix = hasNonSchoolNoteIn1011 ? '' : ' (Đề trường)';
    sectionsHtml.push(`
      <div class="sched-doc-section">
        <div class="sched-doc-section-title">${sectionNum}. Lịch kiểm tra Khối 10 và Khối 11${titleSuffix}</div>
        ${buildOfficialScheduleTableHTML(g1011Rows, hasNonSchoolNoteIn1011)}
      </div>
    `);
  }

  const signerTitle = (meta.signerTitle || 'HIỆU TRƯỞNG').trim().toUpperCase();
  const signerSub = (meta.signerSubTitle || '').trim().toUpperCase();
  const signerName = (meta.signerName || '').trim();

  return `
    <div class="sched-doc-header">
      <div class="sched-doc-header-left">
        <div class="sched-doc-dept">${esc(dept)}</div>
        <div class="sched-doc-school">${esc(school)}</div>
        <div class="sched-doc-docno">Số: ........../TB-THPT</div>
      </div>
      <div class="sched-doc-header-right">
        <div class="sched-doc-nation">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
        <div class="sched-doc-motto">Độc lập - Tự do - Hạnh phúc</div>
        <span class="sched-doc-rule"></span>
        <div class="sched-doc-date-line">${esc(signDateLine)}</div>
      </div>
    </div>

    <div class="sched-doc-title-block">
      <div class="sched-doc-title-main">THÔNG BÁO</div>
      <div class="sched-doc-title-sub">${esc(examLine)}</div>
      <span class="sched-doc-title-rule"></span>
    </div>

    ${sectionsHtml.join('')}

    <div class="sched-doc-footer">
      <div class="sched-doc-recipients">
        <div class="sched-doc-recipients-title">Nơi nhận:</div>
        <div>- Học sinh, CMHS;</div>
        <div>- GV, NV toàn trường;</div>
        <div>- Lưu: VT</div>
      </div>
      <div class="sched-doc-signer">
        <div class="sched-doc-signer-title">${esc(signerTitle)}</div>
        ${signerSub ? `<div class="sched-doc-signer-sub">${esc(signerSub)}</div>` : ''}
        <div class="sched-doc-signer-space"></div>
        ${signerName ? `<div class="sched-doc-signer-name">${esc(signerName)}</div>` : ''}
      </div>
    </div>
  `;
}

export function triggerPrintAutoSchedule(
  meta: ExamMeta,
  entries: AutoScheduleEntry[]
): void {
  const printArea = document.getElementById('print-area');
  if (!printArea) return;
  printArea.innerHTML = `<div class="print-sheet sched-doc-sheet">${buildOfficialScheduleNoticeHTML(meta, entries)}</div>`;
  let styleEl = document.getElementById('dynamic-page-style') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'dynamic-page-style';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = '@page { size: A4 portrait; margin: 12mm; }';
  window.print();
}
