import { createClient } from '@supabase/supabase-js';
import type { ExamState } from '../types/exam';
import { buildLookupDataPayload } from '../lib/lookupPackage';
import { sanitizeLogoDataUrl } from '../lib/storage';
import { stripAccents } from '../lib/utils';

export const SUPABASE_URL = 'https://jqbxxqngirzpufukwlxc.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_RXaLc5hm_U5a-UkNcWiXeQ_GNFTukXc';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

export const EXAM_LOOKUPS_TABLE = 'exam_lookups';

export interface PublicStudentSubject {
  mon: string;
  phong: string;
  ngay: string;
  gio: string;
}

export interface PublicStudentRecord {
  sbd: string;
  ho_ten: string;
  lop: string;
  mon_thi: PublicStudentSubject[];
}

export interface PublicTeacherRecord {
  ten_gv: string;
  ngay: string;
  buoi: string;
  nhiem_vu: string;
  ghi_chu: string;
}

export interface ExamLookupRow {
  code: string;
  school_name: string;
  exam_name: string;
  school_year: string;
  school_logo: string | null;
  student_data: PublicStudentRecord[];
  teacher_data: PublicTeacherRecord[];
}

function abbreviateSchoolName(raw: string): string {
  const cleaned = stripAccents(raw)
    .replace(/\b(truong|thpt|thcs|tieu hoc|ptth|giao duc|dao tao|chuyen)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'ipt';
  const initials = cleaned
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 5);
  return initials || 'ipt';
}

function abbreviateExamName(raw: string): string {
  const norm = stripAccents(raw);
  if (/cuoi\s*(ki|ky)\s*(1|i)\b|hk\s*(1|i)\b/.test(norm)) return 'hk1';
  if (/cuoi\s*(ki|ky)\s*(2|ii)\b|hk\s*(2|ii)\b/.test(norm)) return 'hk2';
  if (/giua\s*(ki|ky)\s*(1|i)\b|gk\s*(1|i)\b/.test(norm)) return 'gk1';
  if (/giua\s*(ki|ky)\s*(2|ii)\b|gk\s*(2|ii)\b/.test(norm)) return 'gk2';
  const slug = norm
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 4);
  return slug || 'thi';
}

function shortYearSuffix(schoolYear: string): string {
  const match = String(schoolYear || '').match(/(\d{4})/);
  if (match) return match[1].slice(2);
  return String(new Date().getFullYear()).slice(2);
}

function randomSuffix(length = 4): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  const arr = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
    for (let i = 0; i < length; i += 1) {
      out += chars[arr[i] % chars.length];
    }
  } else {
    for (let i = 0; i < length; i += 1) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  return out;
}

/**
 * Tạo mã tra cứu ngắn gọn, duy nhất (vd: nvh-hk1-26-a7k2)
 */
export function createExamCode(state: ExamState): string {
  const schoolPart = abbreviateSchoolName(state.meta.school || '');
  const examPart = abbreviateExamName(state.meta.examName || '');
  const yearPart = shortYearSuffix(state.meta.schoolYear || '');
  return `${schoolPart}-${examPart}-${yearPart}-${randomSuffix(4)}`;
}

function getDisplaySubjectName(raw: string): string {
  const norm = stripAccents(raw);
  if (norm === 'giao duc kinh te va phap luat' || norm === 'gdkt pl' || norm === 'gdktpl') {
    return 'GDKT&PL';
  }
  return raw;
}

function getDateSortKey(dateString: string): string {
  const text = String(dateString || '').trim();
  const dmy = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) return `${dmy[3]}${dmy[2].padStart(2, '0')}${dmy[1].padStart(2, '0')}`;
  const ymd = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) return `${ymd[1]}${ymd[2]}${ymd[3]}`;
  return '99999999';
}

function getTimeSortKey(timeString: string): string {
  const m = String(timeString || '').match(/(\d{1,2})\D+(\d{1,2})/);
  if (!m) return '9999';
  return `${m[1].padStart(2, '0')}${m[2].padStart(2, '0')}`;
}

/**
 * Chuyển đổi dữ liệu kỳ thi thành bản ghi công khai đưa lên Supabase.
 * TUYỆT ĐỐI KHÔNG chứa sơ đồ chỗ ngồi bí mật (layout), thông tin miễn thi/khuyết tật, ngày sinh hay mã HS nội bộ.
 */
export function buildSupabaseLookupRecord(
  state: ExamState,
  code: string,
  schoolLogoOverride?: string | null
): ExamLookupRow {
  const payload = buildLookupDataPayload(state, { inlineFloorMapImage: false });
  const schoolLogo =
    schoolLogoOverride !== undefined
      ? sanitizeLogoDataUrl(schoolLogoOverride)
      : sanitizeLogoDataUrl(state.meta.schoolLogoDataUrl);

  // 1. Dữ liệu học sinh: CHỈ gồm SBD, họ tên, lớp, môn, ngày, giờ, phòng thi
  const studentData: PublicStudentRecord[] = payload.examData.map((rec) => {
    const gradeMatch = String(rec.lop || '').trim().match(/^(10|11|12)/);
    const gradeKey = (gradeMatch ? gradeMatch[1] : '') as '10' | '11' | '12' | '';
    const gradeSchedules = gradeKey ? payload.schedule[gradeKey] || [] : [];
    const hasGradeSchedule = gradeSchedules.length > 0;

    const subjects: PublicStudentSubject[] = [];
    Object.keys(rec).forEach((key) => {
      if (key === 'sbd' || key === 'hoTen' || key === 'lop') return;
      const roomCode = String(rec[key] ?? '').trim();
      if (!roomCode) return;
      const targetNorm = stripAccents(key);
      const sch = gradeSchedules.find((item) => stripAccents(item.subject) === targetNorm);
      if (hasGradeSchedule && !sch) return;
      subjects.push({
        mon: getDisplaySubjectName(key),
        phong: roomCode,
        ngay: sch?.date || '',
        gio: sch?.time || '',
      });
    });

    subjects.sort(
      (a, b) =>
        getDateSortKey(a.ngay).localeCompare(getDateSortKey(b.ngay)) ||
        getTimeSortKey(a.gio).localeCompare(getTimeSortKey(b.gio))
    );

    return {
      sbd: String(rec.sbd || '').trim(),
      ho_ten: String(rec.hoTen || '').trim().toUpperCase(),
      lop: String(rec.lop || '').trim(),
      mon_thi: subjects,
    };
  });

  // 2. Dữ liệu giáo viên: CHỈ gồm tên GV, ngày, buổi, nhiệm vụ + ghi chú bốc thăm phòng
  const teacherData: PublicTeacherRecord[] = payload.proctorSchedule.map((row) => ({
    ten_gv: String(row.fullName || '').trim(),
    ngay: String(row.examDate || '').trim(),
    buoi: String(row.shift || row.period || '').trim(),
    nhiem_vu: String(row.dutyLabel || row.role || 'Coi thi').trim(),
    ghi_chu:
      row.note?.trim() ||
      (row.dutyLabel === 'Coi thi' ? 'Phòng coi thi bốc thăm sát giờ thi' : ''),
  }));

  return {
    code: code.trim().toLowerCase(),
    school_name: String(state.meta.school || '').trim(),
    exam_name: String(state.meta.examName || '').trim(),
    school_year: String(state.meta.schoolYear || '').trim(),
    school_logo: schoolLogo,
    student_data: studentData,
    teacher_data: teacherData,
  };
}

export async function saveExamLookupToSupabase(
  record: ExamLookupRow
): Promise<{ ok: true; data: ExamLookupRow } | { ok: false; error: string }> {
  try {
    const { error } = await supabase.from(EXAM_LOOKUPS_TABLE).insert({
      code: record.code,
      school_name: record.school_name,
      exam_name: record.exam_name,
      school_year: record.school_year,
      school_logo: sanitizeLogoDataUrl(record.school_logo),
      student_data: record.student_data,
      teacher_data: record.teacher_data,
    });

    if (error) {
      return { ok: false, error: error.message || 'Không thể lưu dữ liệu vào Supabase.' };
    }
    return { ok: true, data: record };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Lỗi kết nối Supabase.',
    };
  }
}

export async function fetchExamLookupFromSupabase(
  code: string
): Promise<{ ok: true; data: ExamLookupRow } | { ok: false; error: string }> {
  const cleanCode = String(code || '').trim().toLowerCase();
  if (!cleanCode) {
    return { ok: false, error: 'Thiếu mã tra cứu trên đường dẫn.' };
  }
  try {
    const { data, error } = await supabase
      .from(EXAM_LOOKUPS_TABLE)
      .select('code, school_name, exam_name, school_year, school_logo, student_data, teacher_data')
      .eq('code', cleanCode)
      .limit(1)
      .maybeSingle();

    if (error) {
      return { ok: false, error: error.message || 'Lỗi truy vấn Supabase.' };
    }
    if (!data) {
      return { ok: false, error: `Không tìm thấy dữ liệu cho mã "${cleanCode}".` };
    }

    return {
      ok: true,
      data: {
        code: String(data.code || cleanCode),
        school_name: String(data.school_name || ''),
        exam_name: String(data.exam_name || ''),
        school_year: String(data.school_year || ''),
        school_logo: sanitizeLogoDataUrl(data.school_logo),
        student_data: Array.isArray(data.student_data)
          ? (data.student_data as PublicStudentRecord[])
          : [],
        teacher_data: Array.isArray(data.teacher_data)
          ? (data.teacher_data as PublicTeacherRecord[])
          : [],
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Không thể kết nối máy chủ tra cứu.',
    };
  }
}

export function buildPublicLookupLinks(examCode: string): {
  studentUrl: string;
  teacherUrl: string;
} {
  const clean = encodeURIComponent(examCode.trim().toLowerCase());
  if (typeof window === 'undefined') {
    return {
      studentUrl: `#/hs/${clean}`,
      teacherUrl: `#/gv/${clean}`,
    };
  }
  const base = `${window.location.origin}${window.location.pathname}`;
  return {
    studentUrl: `${base}#/hs/${clean}`,
    teacherUrl: `${base}#/gv/${clean}`,
  };
}
