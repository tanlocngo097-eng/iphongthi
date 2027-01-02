import type {
  ExamSession,
  ExamState,
  GradeKey,
  GradeShiftsMap,
  LookupRecord,
  Proctor,
  Room,
  SessionPeriod,
  Student,
} from '../types/exam';
import { hydrateFloorMap } from './floorMap';
import { compareVN, sanitizeProctorName } from './utils';

export const SYSTEM_NAME = 'Hệ thống iPhongThi - Quản lí và tra cứu phòng thi';
export const STORAGE_KEY = 'iphongthi_v1';
export const LEGACY_KEY = 'nvh_exam_manager_v1';
export const SCHEMA_VERSION = '1.2.0';
export const DEFAULT_SCHOOL_LOGO_PATH = './assets/aistudio/logo_9a3e6046.png';
export const MAX_SCHOOL_LOGO_SIDE = 160;

const SAFE_LOGO_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function sanitizeLogoDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return SAFE_LOGO_DATA_URL_RE.test(trimmed) ? trimmed : null;
}

export function resizeImageDataUrl(
  src: string,
  maxSide = MAX_SCHOOL_LOGO_SIDE
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const naturalW = img.naturalWidth || img.width || 1;
        const naturalH = img.naturalHeight || img.height || 1;
        const scale = Math.min(1, maxSide / Math.max(naturalW, naturalH));
        const w = Math.max(1, Math.round(naturalW * scale));
        const h = Math.max(1, Math.round(naturalH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const webp = canvas.toDataURL('image/webp', 0.85);
        const png = canvas.toDataURL('image/png');
        const chosen =
          webp.startsWith('data:image/webp;base64,') && webp.length < png.length
            ? webp
            : png;
        resolve(chosen);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Failed to decode logo image'));
    img.src = src;
  });
}

export function resizeLogoFileToDataUrl(
  file: File,
  maxSide = MAX_SCHOOL_LOGO_SIDE
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Empty image data'));
        return;
      }
      resizeImageDataUrl(src, maxSide).then(resolve, reject);
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

export const DEFAULT_GRADE_SHIFTS: GradeShiftsMap = {
  '10': 'Chiều',
  '11': 'Sáng',
  '12': 'Sáng',
};

export function extractGradeFromClassName(className: string | undefined | null): GradeKey | null {
  const m = String(className || '').trim().match(/^(10|11|12)/);
  return m ? (m[1] as GradeKey) : null;
}

export function formatVietnameseTime(timeStr: string | undefined | null): string {
  const raw = String(timeStr || '').trim();
  if (!raw) return 'Chưa cập nhật';
  const hm = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!hm) return raw;
  const h = Number.parseInt(hm[1], 10);
  const m = hm[2];
  return `${h} giờ ${m}`;
}

export const DEFAULT_COMBOS: string[] = [
  'KHTN 1 (Lý-Hóa-Sinh)',
  'KHTN 2 (Lý-Hóa-Tin)',
  'KHXH 1 (Sử-Địa-GDKTPL)',
  'KHXH 2 (Sử-Địa-CN)',
];

export interface ExamSubjectDef {
  key: string;
  label: string;
  shortLabel: string;
  defaultMin: number;
}

export const EXAM_SUBJECTS: ExamSubjectDef[] = [
  { key: 'Toán', label: 'Toán', shortLabel: 'Toán', defaultMin: 90 },
  { key: 'Ngữ văn', label: 'Ngữ văn', shortLabel: 'Văn', defaultMin: 120 },
  { key: 'Vật lí', label: 'Vật lí', shortLabel: 'Lý', defaultMin: 50 },
  { key: 'Hóa học', label: 'Hóa học', shortLabel: 'Hóa', defaultMin: 50 },
  { key: 'Sinh học', label: 'Sinh học', shortLabel: 'Sinh', defaultMin: 50 },
  { key: 'Lịch sử', label: 'Lịch sử', shortLabel: 'Sử', defaultMin: 50 },
  { key: 'Địa lí', label: 'Địa lí', shortLabel: 'Địa', defaultMin: 50 },
  { key: 'Tiếng Anh', label: 'Tiếng Anh', shortLabel: 'Anh', defaultMin: 60 },
  {
    key: 'Giáo dục Kinh tế và Pháp luật',
    label: 'Giáo dục Kinh tế và Pháp luật',
    shortLabel: 'KTPL',
    defaultMin: 50,
  },
  { key: 'Tin học', label: 'Tin học', shortLabel: 'Tin', defaultMin: 50 },
  { key: 'Công nghệ', label: 'Công nghệ', shortLabel: 'CN', defaultMin: 50 },
];

const SUBJECT_ORDER_MAP = new Map<string, number>(
  EXAM_SUBJECTS.map((s, idx) => [s.key, idx])
);

const SUBJECT_ALIASES: Record<string, string> = {
  toan: 'Toán',
  van: 'Ngữ văn',
  'ngu van': 'Ngữ văn',
  ly: 'Vật lí',
  li: 'Vật lí',
  'vat ly': 'Vật lí',
  'vat li': 'Vật lí',
  hoa: 'Hóa học',
  'hoa hoc': 'Hóa học',
  sinh: 'Sinh học',
  'sinh hoc': 'Sinh học',
  su: 'Lịch sử',
  'lich su': 'Lịch sử',
  dia: 'Địa lí',
  'dia ly': 'Địa lí',
  'dia li': 'Địa lí',
  anh: 'Tiếng Anh',
  'tieng anh': 'Tiếng Anh',
  gdktpl: 'Giáo dục Kinh tế và Pháp luật',
  'gdkt&pl': 'Giáo dục Kinh tế và Pháp luật',
  'giao duc kinh te va phap luat': 'Giáo dục Kinh tế và Pháp luật',
  tin: 'Tin học',
  'tin hoc': 'Tin học',
  cn: 'Công nghệ',
  'cong nghe': 'Công nghệ',
  'am nhac': 'Âm nhạc',
  'mi thuat': 'Mĩ thuật',
  'my thuat': 'Mĩ thuật',
  'tieng phap': 'Tiếng Pháp',
  'ngoai ngu phap': 'Tiếng Pháp',
  phap: 'Tiếng Pháp',
  'tieng trung': 'Tiếng Trung',
  'tieng nhat': 'Tiếng Nhật',
  'tieng han': 'Tiếng Hàn',
  'tieng duc': 'Tiếng Đức',
  'tieng nga': 'Tiếng Nga',
  gdqp: 'Giáo dục quốc phòng và an ninh',
  gdqpan: 'Giáo dục quốc phòng và an ninh',
  'gdqp-an': 'Giáo dục quốc phòng và an ninh',
  'giao duc quoc phong': 'Giáo dục quốc phòng và an ninh',
  'giao duc quoc phong va an ninh': 'Giáo dục quốc phòng và an ninh',
  gdtc: 'Giáo dục thể chất',
  'the duc': 'Giáo dục thể chất',
  'giao duc the chat': 'Giáo dục thể chất',
  gddp: 'Giáo dục địa phương',
  'giao duc dia phuong': 'Giáo dục địa phương',
  hdtn: 'Hoạt động trải nghiệm',
  'hoat dong trai nghiem': 'Hoạt động trải nghiệm',
  'hoat dong trai nghiem huong nghiep': 'Hoạt động trải nghiệm',
};

const NON_SUBJECT_TOKEN_RE =
  /^(khtn|khxh|ban|nhom|to hop|chua phan|tat ca|all|mien|khong|none|n\/a|ghi chu|lop|khoi|chuyen|he phap|hs phap|uu tien|tang \d|phong \d|ca \d|dot \d)\b/;

function normalizeToken(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalizeSubjectName(raw: string): string {
  const clean = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  if (SUBJECT_ORDER_MAP.has(clean)) return clean;
  const alias = SUBJECT_ALIASES[normalizeToken(clean)];
  return alias || clean;
}

export function parseSubjectsList(raw: string | undefined | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const found = new Map<string, string>();
  const addKnown = (canonical: string) => {
    const key = normalizeToken(canonical);
    if (!found.has(key)) found.set(key, canonical);
  };

  const addMapped = (token: string, allowCustom: boolean) => {
    const clean = token.trim().replace(/^[-•*+]\s*/, '');
    if (!clean) return;
    if (SUBJECT_ORDER_MAP.has(clean)) {
      addKnown(clean);
      return;
    }
    const norm = normalizeToken(clean);
    if (!norm) return;
    const alias = SUBJECT_ALIASES[norm];
    if (alias) {
      addKnown(alias);
      return;
    }
    if (
      allowCustom &&
      clean.length >= 2 &&
      clean.length <= 50 &&
      !/^\d+$/.test(norm) &&
      !NON_SUBJECT_TOKEN_RE.test(norm) &&
      /\p{L}/u.test(clean)
    ) {
      if (!found.has(norm)) found.set(norm, clean);
    }
  };

  // Tự động tách cả định dạng cũ dạng "KHTN 1 (Lý-Hóa-Sinh)" — trong ngoặc chỉ nhận tên môn chuẩn/viết tắt
  const parenMatches = trimmed.matchAll(/\(([^)]+)\)/g);
  for (const m of parenMatches) {
    m[1].split(/[-,/;|]+/).forEach((tok) => addMapped(tok, false));
  }
  // Tách định dạng danh sách môn dạng "Toán, Ngữ văn, Vật lí, Âm nhạc, Mĩ thuật..."
  trimmed
    .replace(/\([^)]*\)/g, '')
    .split(/[,;|]+/)
    .forEach((tok) => addMapped(tok, true));

  return [...found.values()].sort((a, b) => {
    const oa = SUBJECT_ORDER_MAP.get(a) ?? 999;
    const ob = SUBJECT_ORDER_MAP.get(b) ?? 999;
    if (oa !== ob) return oa - ob;
    return a.localeCompare(b, 'vi');
  });
}

export function formatSubjectsList(subjects: Iterable<string>): string {
  const unique = new Set<string>();
  for (const s of subjects) {
    const clean = s.trim();
    if (clean) unique.add(clean);
  }
  return [...unique]
    .sort((a, b) => (SUBJECT_ORDER_MAP.get(a) ?? 999) - (SUBJECT_ORDER_MAP.get(b) ?? 999))
    .join(', ');
}

export function getTickedSubjectsFromState(state: Pick<ExamState, 'classComboMatrix' | 'students'>): string[] {
  const found = new Set<string>();
  Object.values(state.classComboMatrix || {}).forEach((val) => {
    parseSubjectsList(val).forEach((s) => found.add(s));
  });
  (state.students || []).forEach((st) => {
    parseSubjectsList(st.subjectCombo).forEach((s) => found.add(s));
  });
  return [...found].sort(
    (a, b) => (SUBJECT_ORDER_MAP.get(a) ?? 999) - (SUBJECT_ORDER_MAP.get(b) ?? 999)
  );
}

export function computeEndTime(startTime: string, durationMin: number): string {
  const m = String(startTime || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const hh = Number.parseInt(m[1], 10);
  const mm = Number.parseInt(m[2], 10);
  if (Number.isNaN(hh) || Number.isNaN(mm) || hh > 23 || mm > 59) return '';
  const total = hh * 60 + mm + Math.max(0, Number(durationMin) || 0);
  const outH = Math.floor(total / 60) % 24;
  const outM = total % 60;
  return `${String(outH).padStart(2, '0')}:${String(outM).padStart(2, '0')}`;
}

export function computeDurationMinutes(startTime: string, endTime: string): number | null {
  const s = String(startTime || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  const e = String(endTime || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!s || !e) return null;
  const sMin = Number.parseInt(s[1], 10) * 60 + Number.parseInt(s[2], 10);
  const eMin = Number.parseInt(e[1], 10) * 60 + Number.parseInt(e[2], 10);
  const diff = eMin - sMin;
  return diff >= 10 && diff <= 480 ? diff : null;
}

export function createSessionsFromSubjects(baseDate: string, subjects: string[]): ExamSession[] {
  const list = subjects.length > 0 ? subjects : ['Ngữ văn', 'Toán', 'Tiếng Anh'];
  return list.map((subj, idx) => {
    const def = EXAM_SUBJECTS.find((x) => x.key === subj);
    const period: SessionPeriod = idx % 2 === 0 ? 'Sáng' : 'Chiều';
    const startTime = period === 'Sáng' ? '07:30' : '13:30';
    const durationMin = def?.defaultMin ?? 60;
    const endTime = computeEndTime(startTime, durationMin);
    const session: ExamSession = {
      id: `ca_${idx + 1}`,
      examDate: baseDate,
      period,
      slotLabel: `Ca ${idx + 1}`,
      subject: subj,
      startTime,
      endTime,
      durationMin,
      comboFilter: 'ALL',
      name: '',
    };
    session.name = formatSessionLabel(session);
    return session;
  });
}

export const SIGNER_ROLE_PRESETS = [
  { label: 'Hiệu trưởng', title: 'HIỆU TRƯỞNG', subTitle: '' },
  { label: 'Ký thay Hiệu trưởng (Phó HT)', title: 'KT. HIỆU TRƯỞNG', subTitle: 'PHÓ HIỆU TRƯỞNG' },
  { label: 'Thừa lệnh Hiệu trưởng', title: 'TL. HIỆU TRƯỞNG', subTitle: 'PHÓ HIỆU TRƯỞNG' },
  { label: 'Chủ tịch Hội đồng thi', title: 'CHỦ TỊCH HỘI ĐỒNG THI', subTitle: '' },
];

export function formatSessionLabel(
  s: Pick<ExamSession, 'examDate' | 'period' | 'slotLabel' | 'subject' | 'startTime' | 'endTime' | 'durationMin'>
): string {
  const parts: string[] = [];
  if (s.slotLabel?.trim()) parts.push(s.slotLabel.trim());
  if (s.subject?.trim()) parts.push(s.subject.trim());
  const timeParts: string[] = [];
  if (s.period) timeParts.push(s.period);
  if (s.examDate?.trim()) timeParts.push(s.examDate.trim());
  const start = s.startTime?.trim() || '';
  const end = s.endTime?.trim() || (start && s.durationMin ? computeEndTime(start, s.durationMin) : '');
  if (start && end) timeParts.push(`${start}–${end}`);
  else if (start) timeParts.push(start);
  if (timeParts.length) {
    return `${parts.join(' - ') || 'Ca thi'} (${timeParts.join(' · ')})`;
  }
  return parts.join(' - ') || 'Ca thi';
}

function hydrateSession(
  raw: Partial<ExamSession> & { id?: string; name?: string },
  idx: number,
  fallbackDate: string
): ExamSession {
  const rawName = String(raw.name || '');
  const inferredPeriod: SessionPeriod =
    raw.period === 'Chiều' || /chiều/i.test(rawName) ? 'Chiều' : 'Sáng';
  const slotMatch = rawName.match(/ca\s*\d+/i);
  const inferredSlot =
    raw.slotLabel || (slotMatch ? slotMatch[0].replace(/^ca/i, 'Ca') : `Ca ${idx + 1}`);
  let inferredSubject = raw.subject || '';
  if (!inferredSubject && rawName) {
    const afterDash = rawName.split('-').slice(1).join('-').trim();
    inferredSubject = afterDash.replace(/\([^)]*\)/g, '').trim();
  }
  const examDate = raw.examDate || fallbackDate;
  const startTime = raw.startTime || (inferredPeriod === 'Sáng' ? '07:30' : '13:30');
  const durationMin = Math.max(15, Number(raw.durationMin) || 90);
  const endTime = raw.endTime?.trim() || computeEndTime(startTime, durationMin);
  const comboFilter = raw.comboFilter || 'ALL';

  const session: ExamSession = {
    id: raw.id || `ca_${idx + 1}`,
    examDate,
    period: inferredPeriod,
    slotLabel: inferredSlot,
    subject: inferredSubject || `Môn thi ${idx + 1}`,
    startTime,
    endTime,
    durationMin,
    comboFilter,
    name: raw.name || '',
  };
  session.name = formatSessionLabel(session);
  return session;
}

export function createDefaultSessions(baseDate: string): ExamSession[] {
  const list: Array<Omit<ExamSession, 'name'>> = [
    {
      id: 'ca_1',
      examDate: baseDate,
      period: 'Sáng',
      slotLabel: 'Ca 1',
      subject: 'Ngữ văn',
      startTime: '07:30',
      endTime: '09:30',
      durationMin: 120,
      comboFilter: 'ALL',
    },
    {
      id: 'ca_2',
      examDate: baseDate,
      period: 'Chiều',
      slotLabel: 'Ca 2',
      subject: 'Toán',
      startTime: '13:30',
      endTime: '15:00',
      durationMin: 90,
      comboFilter: 'ALL',
    },
    {
      id: 'ca_3',
      examDate: baseDate,
      period: 'Sáng',
      slotLabel: 'Ca 3',
      subject: 'Tiếng Anh',
      startTime: '07:30',
      endTime: '08:30',
      durationMin: 60,
      comboFilter: 'ALL',
    },
  ];
  return list.map((s) => ({ ...s, name: formatSessionLabel(s) }));
}

export function createDefaultState(): ExamState {
  const today = new Date();
  const dd = String(today.getDate()).padStart(2, '0');
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const yyyy = today.getFullYear();
  const dateStr = `${dd}/${mm}/${yyyy}`;

  return {
    version: SCHEMA_VERSION,
    currentStep: 1,
    meta: {
      systemName: SYSTEM_NAME,
      department: 'SỞ GD&ĐT TP. CẦN THƠ',
      school: 'TRƯỜNG THPT NGUYỄN VIỆT HỒNG',
      examName: 'KIỂM TRA CUỐI KỲ I',
      schoolYear: `${yyyy} - ${yyyy + 1}`,
      examDate: dateStr,
      location: 'Cần Thơ',
      preparerName: '',
      signerTitle: 'HIỆU TRƯỞNG',
      signerSubTitle: '',
      signerName: '',
      schoolLogoDataUrl: '',
    },
    subjectCombos: [...DEFAULT_COMBOS],
    classComboMatrix: {},
    students: [],
    rooms: [],
    roomConfig: {
      rule: 'mixed',
      sbdPrefix: '',
      sbdDigits: 4,
      sbdMode: 'continuous',
      sbdStart: 1,
      includeRoomInSbd: false,
      prioritizeFloor1: true,
      remainderPlacement: 'start',
      availableRoomCount: 24,
      maxPerRoom: 24,
      gradeShifts: { ...DEFAULT_GRADE_SHIFTS },
      shiftRoomRanges: {},
      sortType: 'first_letter',
      sortDirection: 'asc',
      randomShuffle: false,
      criteria: {
        byName: true,
        byCode: false,
        antiCheatSpread: true,
        prioritizeFloor1: true,
        separateGrades: true,
        separateFrench: true,
      },
      autoAssignProctors: true,
    },
    seatingView: {
      selectedRoomId: '',
      viewDirection: 'proctor',
      defaultAisles: 4,
      defaultDesksPerAisle: 6,
      defaultSeatsPerDesk: 1,
      defaultFillOrder: 'zigzag',
      avoidSameClassAdjacent: true,
    },
    proctors: [],
    proctorConfig: {
      proctorsPerRoom: 2,
      sessions: createDefaultSessions(dateStr),
    },
    assignments: {},
    exportConfig: {
      reportType: 'room_list',
      paperSize: 'A4',
      orientation: 'portrait',
      scopeRoomId: 'ALL',
      scopeClass: 'ALL',
      showNotesInNotice: true,
    },
    compulsorySubjects: ['Toán', 'Ngữ văn', 'Lịch sử', 'Tiếng Anh'],
    subjectRoomPlans: [],
    autoSchedule: [],
    updatedAt: new Date().toISOString(),
  };
}

const VALID_PROCTOR_ROLES = new Set(['Phó CT', 'Thư ký', 'Khảo thí', 'Phách', 'Giám thị']);

function hydrateProctors(raw: unknown): Proctor[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const rawRole = typeof item.role === 'string' ? item.role.trim() : '';
      const role = VALID_PROCTOR_ROLES.has(rawRole)
        ? (rawRole as Proctor['role'])
        : undefined;
      const note = typeof item.note === 'string' ? item.note.trim() : undefined;
      return {
        id:
          typeof item.id === 'string' && item.id
            ? item.id
            : `gv_${Math.random().toString(36).slice(2, 8)}`,
        fullName: sanitizeProctorName(String(item.fullName ?? '')),
        teachingClasses: Array.isArray(item.teachingClasses)
          ? [...new Set(item.teachingClasses.map((c) => String(c).trim().toUpperCase()).filter(Boolean))]
          : [],
        maxSessions: Math.max(0, Number(item.maxSessions) || 0),
        ...(role ? { role } : {}),
        ...(note ? { note } : {}),
      };
    })
    .filter((p) => p.fullName.length > 0);
}

function sanitizeLoadedStudentSbds(rawStudents: Student[]): Student[] {
  if (rawStudents.length === 0) return rawStudents;
  const hasBadSbd = rawStudents.some((s) => {
    const val = (s.sbd || '').trim();
    return val.length > 0 && !/^(10|11|12|99)\d{4,}$/.test(val);
  });
  if (!hasBadSbd) return rawStudents;

  const cloned = rawStudents.map((s) => ({ ...s }));
  const groups: Record<GradeKey | 'other', Student[]> = {
    '10': [],
    '11': [],
    '12': [],
    other: [],
  };
  cloned.forEach((s) => {
    if (s.isExempt) {
      s.sbd = '';
      return;
    }
    const g = extractGradeFromClassName(s.className);
    groups[g || 'other'].push(s);
  });
  const sortGroup = (list: Student[]) =>
    [...list].sort(
      (a, b) =>
        compareVN(a.firstName || '', b.firstName || '') ||
        compareVN(a.lastName || '', b.lastName || '') ||
        compareVN(a.fullName || '', b.fullName || '') ||
        compareVN(a.className || '', b.className || '')
    );
  (['10', '11', '12'] as GradeKey[]).forEach((g) => {
    sortGroup(groups[g]).forEach((st, idx) => {
      st.sbd = `${g}${String(idx + 1).padStart(4, '0')}`;
    });
  });
  sortGroup(groups.other).forEach((st, idx) => {
    st.sbd = `99${String(idx + 1).padStart(4, '0')}`;
  });
  return cloned;
}

function mergeState(parsed: Partial<ExamState>): ExamState {
  const base = createDefaultState();
  const examDate = parsed.meta?.examDate || base.meta.examDate;
  const rawSessions = parsed.proctorConfig?.sessions;
  const sessions =
    Array.isArray(rawSessions) && rawSessions.length
      ? rawSessions.map((s, idx) => hydrateSession(s, idx, examDate))
      : base.proctorConfig.sessions;

  const rawReportType = String(parsed.exportConfig?.reportType || 'room_list');
  const safeReportType: ExamState['exportConfig']['reportType'] =
    rawReportType === 'submission_form' ||
    rawReportType === 'seating_chart' ||
    rawReportType === 'proctor_table' ||
    rawReportType === 'exam_schedule' ||
    rawReportType === 'room_list'
      ? rawReportType
      : 'room_list';

  return {
    ...base,
    ...parsed,
    currentStep: Math.max(1, Math.min(9, Number(parsed.currentStep) || 1)),
    meta: {
      ...base.meta,
      ...(parsed.meta || {}),
      systemName: SYSTEM_NAME,
      examName:
        typeof parsed.meta?.examName === 'string' && parsed.meta.examName.trim()
          ? parsed.meta.examName.replace(/^KỲ THI KIỂM TRA\s+/i, 'KIỂM TRA ')
          : base.meta.examName,
      preparerName: parsed.meta?.preparerName ?? '',
      signerTitle: parsed.meta?.signerTitle || 'HIỆU TRƯỞNG',
      signerSubTitle: parsed.meta?.signerSubTitle ?? '',
      signerName: parsed.meta?.signerName ?? '',
      schoolLogoDataUrl: typeof parsed.meta?.schoolLogoDataUrl === 'string' ? parsed.meta.schoolLogoDataUrl : '',
    },
    roomConfig: {
      ...base.roomConfig,
      ...(parsed.roomConfig || {}),
      sbdPrefix: '',
      includeRoomInSbd: false,
      remainderPlacement: parsed.roomConfig?.remainderPlacement === 'end' ? 'end' : 'start',
      availableRoomCount: Math.max(0, Number(parsed.roomConfig?.availableRoomCount) || 24),
      maxPerRoom: Math.max(4, Number(parsed.roomConfig?.maxPerRoom) || 24),
      gradeShifts: {
        '10': parsed.roomConfig?.gradeShifts?.['10'] === 'Sáng' ? 'Sáng' : parsed.roomConfig?.gradeShifts?.['10'] === 'Chiều' ? 'Chiều' : DEFAULT_GRADE_SHIFTS['10'],
        '11': parsed.roomConfig?.gradeShifts?.['11'] === 'Chiều' ? 'Chiều' : parsed.roomConfig?.gradeShifts?.['11'] === 'Sáng' ? 'Sáng' : DEFAULT_GRADE_SHIFTS['11'],
        '12': parsed.roomConfig?.gradeShifts?.['12'] === 'Chiều' ? 'Chiều' : parsed.roomConfig?.gradeShifts?.['12'] === 'Sáng' ? 'Sáng' : DEFAULT_GRADE_SHIFTS['12'],
      },
      shiftRoomRanges:
        parsed.roomConfig?.shiftRoomRanges && typeof parsed.roomConfig.shiftRoomRanges === 'object'
          ? parsed.roomConfig.shiftRoomRanges
          : {},
      sortType: parsed.roomConfig?.sortType === 'last_letter' ? 'last_letter' : 'first_letter',
      sortDirection: parsed.roomConfig?.sortDirection === 'desc' ? 'desc' : 'asc',
      randomShuffle: Boolean(parsed.roomConfig?.randomShuffle),
      ...(typeof parsed.roomConfig?.randomShuffleSeed === 'number' &&
      Number.isFinite(parsed.roomConfig.randomShuffleSeed)
        ? { randomShuffleSeed: parsed.roomConfig.randomShuffleSeed }
        : {}),
      criteria: {
        byName: parsed.roomConfig?.criteria?.byName !== false,
        byCode: Boolean(parsed.roomConfig?.criteria?.byCode),
        antiCheatSpread: parsed.roomConfig?.criteria?.antiCheatSpread !== false,
        prioritizeFloor1: parsed.roomConfig?.criteria?.prioritizeFloor1 !== false,
        separateGrades: parsed.roomConfig?.criteria?.separateGrades !== false,
        separateFrench: parsed.roomConfig?.criteria?.separateFrench !== false,
      },
      autoAssignProctors: parsed.roomConfig?.autoAssignProctors !== false,
    },
    seatingView: {
      ...base.seatingView,
      ...(parsed.seatingView || {}),
      avoidSameClassAdjacent: parsed.seatingView?.avoidSameClassAdjacent !== false,
    },
    proctorConfig: {
      ...base.proctorConfig,
      ...(parsed.proctorConfig || {}),
      proctorsPerRoom: parsed.proctorConfig?.proctorsPerRoom === 1 ? 1 : 2,
      sessions,
    },
    exportConfig: {
      ...base.exportConfig,
      ...(parsed.exportConfig || {}),
      reportType: safeReportType,
    },
    shiftProctorConfig:
      parsed.shiftProctorConfig && typeof parsed.shiftProctorConfig === 'object'
        ? parsed.shiftProctorConfig
        : undefined,
    shiftProctorPlan:
      parsed.shiftProctorPlan && typeof parsed.shiftProctorPlan === 'object'
        ? parsed.shiftProctorPlan
        : undefined,
    subjectCombos:
      Array.isArray(parsed.subjectCombos) && parsed.subjectCombos.length
        ? parsed.subjectCombos
        : [...DEFAULT_COMBOS],
    classComboMatrix:
      parsed.classComboMatrix && typeof parsed.classComboMatrix === 'object'
        ? parsed.classComboMatrix
        : {},
    students: Array.isArray(parsed.students) ? sanitizeLoadedStudentSbds(parsed.students) : [],
    rooms: Array.isArray(parsed.rooms) ? parsed.rooms : [],
    proctors: hydrateProctors(parsed.proctors),
    assignments:
      parsed.assignments && typeof parsed.assignments === 'object' ? parsed.assignments : {},
    compulsorySubjects:
      Array.isArray(parsed.compulsorySubjects) && parsed.compulsorySubjects.length > 0
        ? parsed.compulsorySubjects
        : ['Toán', 'Ngữ văn', 'Lịch sử', 'Tiếng Anh'],
    customSubjects: Array.isArray(parsed.customSubjects)
      ? parsed.customSubjects.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : [],
    subjectRoomPlans: Array.isArray(parsed.subjectRoomPlans) ? parsed.subjectRoomPlans : [],
    autoScheduleConfig: parsed.autoScheduleConfig || undefined,
    autoSchedule: Array.isArray(parsed.autoSchedule) ? parsed.autoSchedule : [],
    floorMap: hydrateFloorMap(parsed.floorMap),
  };
}

export function loadPersistedState(): ExamState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw) as Partial<ExamState>;
    return mergeState(parsed);
  } catch {
    return createDefaultState();
  }
}

export function persistState(state: ExamState): { ok: boolean; error?: string } {
  try {
    const next: ExamState = { ...state, updatedAt: new Date().toISOString() };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return { ok: true };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Không thể lưu dữ liệu vào bộ nhớ trình duyệt.';
    return { ok: false, error: msg };
  }
}

export function clearPersistedState(): ExamState {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    // Ignore storage errors
  }
  return createDefaultState();
}

export function buildSeatLabelMap(room: Room): Record<string, string> {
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
          const side = seatsPerDesk === 2 ? (sp === 0 ? 'Trái' : 'Phải') : '';
          map[sid] = `Dãy ${a + 1} - Bàn ${d + 1}${side ? ` (${side})` : ''}`;
        }
      }
    }
  }
  return map;
}

export function buildExamDataJSON(state: ExamState): {
  system: string;
  version: string;
  exportedAt: string;
  meta: ExamState['meta'];
  students: LookupRecord[];
} {
  const roomMap: Record<string, Room> = {};
  state.rooms.forEach((r) => {
    roomMap[r.id] = r;
  });

  // Tuyệt đối không xuất sơ đồ chỗ ngồi / vị trí ghế ra JSON tra cứu công khai
  const records: LookupRecord[] = state.students.map((s) => {
    const room = s.roomId ? roomMap[s.roomId] : null;
    const noteText = s.note || '';
    return {
      sbd: s.isExempt ? '' : s.sbd || '',
      studentCode: s.studentCode || '',
      fullName: s.fullName || '',
      dob: s.dob || '',
      className: s.className || '',
      subjectCombo: s.subjectCombo || '',
      roomName: room ? room.name : s.isExempt ? 'Miễn thi' : '',
      floor: '',
      note: noteText,
      isExempt: Boolean(s.isExempt),
    };
  });

  return {
    system: SYSTEM_NAME,
    version: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    meta: state.meta,
    students: records,
  };
}

export interface GradeScheduleEntry {
  subject: string;
  date: string;
  time: string;
}

export type GradeScheduleMap = Record<GradeKey, GradeScheduleEntry[]>;

function shiftStartTimeForGrade(baseStart: string, preferredShift: SessionPeriod): string {
  const m = String(baseStart || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return preferredShift === 'Chiều' ? '13 giờ 25' : '7 giờ 25';
  let hh = Number.parseInt(m[1], 10);
  const mm = m[2];
  if (preferredShift === 'Chiều' && hh < 12) {
    hh += 6;
    if (hh < 13) hh = 13;
  } else if (preferredShift === 'Sáng' && hh >= 12) {
    hh -= 6;
    if (hh < 7) hh = 7;
  }
  return `${hh} giờ ${mm}`;
}

export function buildGradeScheduleJSON(state: ExamState): GradeScheduleMap {
  const out: GradeScheduleMap = { '10': [], '11': [], '12': [] };

  // Ưu tiên lịch thi tự động / chỉnh sửa theo từng khối (đúng chuẩn PDF 327-TB-THPTNVH)
  if (Array.isArray(state.autoSchedule) && state.autoSchedule.length > 0) {
    state.autoSchedule.forEach((entry) => {
      if (!out[entry.grade]) return;
      const handout = String(entry.handoutTime || entry.startTime || '').trim();
      const hm = handout.match(/^(\d{1,2})\s*[g:]\s*(\d{2})$/i);
      const timeLabel = hm ? `${Number.parseInt(hm[1], 10)} giờ ${hm[2]}` : handout;
      out[entry.grade].push({
        subject: entry.subject.toUpperCase(),
        date: entry.date,
        time: timeLabel,
      });
    });
    return out;
  }

  const gradeShifts: GradeShiftsMap = {
    ...DEFAULT_GRADE_SHIFTS,
    ...(state.roomConfig.gradeShifts || {}),
  };

  const grades: GradeKey[] = ['10', '11', '12'];
  const sessions = state.proctorConfig.sessions || [];
  const subjectsByGrade: Record<GradeKey, Set<string>> = {
    '10': new Set(),
    '11': new Set(),
    '12': new Set(),
  };

  const compulsoryFallback =
    Array.isArray(state.compulsorySubjects) && state.compulsorySubjects.length > 0
      ? state.compulsorySubjects
      : ['Toán', 'Ngữ văn', 'Lịch sử', 'Tiếng Anh'];

  state.students.forEach((st) => {
    const g = extractGradeFromClassName(st.className);
    if (!g) return;
    compulsoryFallback.forEach((subj) => subjectsByGrade[g].add(subj));
    const clsCombo = state.classComboMatrix?.[st.className];
    if (clsCombo) parseSubjectsList(clsCombo).forEach((subj) => subjectsByGrade[g].add(subj));
    parseSubjectsList(st.subjectCombo).forEach((subj) => subjectsByGrade[g].add(subj));
  });

  grades.forEach((grade) => {
    const preferred = gradeShifts[grade];
    const seen = new Set<string>();
    const gradeSubjects = subjectsByGrade[grade];

    sessions.forEach((sess) => {
      const subj = (sess.subject || '').trim();
      if (!subj) return;
      const upper = subj.toUpperCase();
      if (seen.has(upper)) return;
      // Nếu khối có dữ liệu môn đã tick, ưu tiên đúng môn khối đó học; nếu chưa có thì giữ tất cả
      if (gradeSubjects.size > 0) {
        const matches = [...gradeSubjects].some((x) => x.toUpperCase() === upper);
        if (!matches) return;
      }
      seen.add(upper);
      const timeText =
        sess.period === preferred
          ? formatVietnameseTime(sess.startTime)
          : shiftStartTimeForGrade(sess.startTime, preferred);
      out[grade].push({
        subject: upper,
        date: sess.examDate || state.meta.examDate || '',
        time: timeText,
      });
    });

    // Bổ sung các môn đã tick của khối nếu chưa có trong danh sách ca thi
    gradeSubjects.forEach((subj) => {
      const upper = subj.toUpperCase();
      if (seen.has(upper)) return;
      seen.add(upper);
      out[grade].push({
        subject: upper,
        date: state.meta.examDate || '',
        time: preferred === 'Chiều' ? '13 giờ 25' : '7 giờ 25',
      });
    });
  });

  return out;
}

export function buildScheduleJSON(state: ExamState) {
  const proctorMap: Record<string, Proctor> = {};
  state.proctors.forEach((p) => {
    proctorMap[p.id] = p;
  });
  const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);

  const sessions = state.proctorConfig.sessions.map((sess) => {
    const scopedRooms =
      sess.comboFilter && sess.comboFilter !== 'ALL'
        ? rooms.filter((r) => !r.comboLabel || r.comboLabel === sess.comboFilter)
        : rooms;
    return {
      id: sess.id,
      name: formatSessionLabel(sess),
      examDate: sess.examDate,
      period: sess.period,
      slotLabel: sess.slotLabel,
      subject: sess.subject,
      startTime: sess.startTime,
      durationMin: sess.durationMin,
      comboFilter: sess.comboFilter || 'ALL',
      rooms: scopedRooms.map((room) => {
        const assigned = state.assignments?.[sess.id]?.[room.id] || [];
        return {
          roomId: room.id,
          roomName: room.name,
          floor: '',
          comboLabel: room.comboLabel || '',
          proctors: assigned
            .map((pid) => proctorMap[pid]?.fullName || '')
            .filter(Boolean),
        };
      }),
    };
  });

  return {
    system: SYSTEM_NAME,
    version: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    meta: state.meta,
    sessions,
  };
}

export function buildExportJSON(state: ExamState) {
  return {
    app: 'IPHONGTHI',
    system: SYSTEM_NAME,
    version: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    meta: state.meta,
    subjectCombos: state.subjectCombos,
    classComboMatrix: state.classComboMatrix,
    roomConfig: state.roomConfig,
    seatingView: state.seatingView,
    students: state.students,
    rooms: state.rooms,
    proctors: state.proctors,
    proctorConfig: state.proctorConfig,
    assignments: state.assignments,
    exportConfig: state.exportConfig,
    floorMap: state.floorMap,
    lookupIndex: buildExamDataJSON(state).students,
    schedule: buildScheduleJSON(state),
  };
}

export function parseImportedJSONObject(obj: unknown): ExamState {
  if (!obj || typeof obj !== 'object') {
    throw new Error('File JSON không hợp lệ.');
  }
  const rec = obj as Partial<ExamState>;
  if (!Array.isArray(rec.students)) {
    throw new Error('File JSON không đúng định dạng dữ liệu của Hệ thống iPhongThi.');
  }
  return mergeState(rec);
}
