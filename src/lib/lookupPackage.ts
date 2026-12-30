import JSZip from 'jszip';
import type { ExamState, FloorMapFileKind, FloorMapSheetPreview, Room } from '../types/exam';
import {
  DEFAULT_SCHOOL_LOGO_PATH,
  SYSTEM_NAME,
  buildGradeScheduleJSON,
  computeEndTime,
  formatSessionLabel,
  parseSubjectsList,
  type GradeScheduleMap,
} from './storage';
import { getSafeFloorMapArchiveName, hasActiveFloorMap } from './floorMap';
import { autoAssignShiftProctors, getShiftKey } from './proctorEngine';
import { createDefaultAutoScheduleConfig, generateAutoSchedule } from './subjectRooms';

export interface PublicExamDataRecord {
  sbd: string;
  hoTen: string;
  lop: string;
  [subjectUpper: string]: string;
}

export interface PublicProctorScheduleRow {
  proctorId: string;
  fullName: string;
  role: string;
  examDate: string;
  period: string;
  shift: string;
  dutyCode: string;
  dutyLabel: string;
  note: string;
}

export interface PublicFloorMap {
  fileName: string;
  fileType: string;
  fileKind: FloorMapFileKind;
  fileRef?: string;
  fileDataUrl?: string;
  pdfPageImages?: string[];
  pdfPageFiles?: string[];
  excelSheets?: FloorMapSheetPreview[];
  note?: string;
}

export interface LookupDataPayload {
  system: string;
  version: string;
  generatedAt: string;
  meta: {
    department: string;
    school: string;
    examName: string;
    schoolYear: string;
    examDate: string;
    location: string;
    hasCustomLogo: boolean;
    logoFile: string;
  };
  schedule: GradeScheduleMap;
  sessions: Array<{
    id: string;
    slotLabel: string;
    subject: string;
    examDate: string;
    period: string;
    startTime: string;
    endTime: string;
    durationMin: number;
    comboFilter: string;
    label: string;
  }>;
  examData: PublicExamDataRecord[];
  proctors: Array<{
    id: string;
    fullName: string;
  }>;
  proctorSchedule: PublicProctorScheduleRow[];
  floorMap?: PublicFloorMap;
  signers: {
    preparerName: string;
    signerTitle: string;
    signerSubTitle: string;
    signerName: string;
  };
}

function extractRoomCode(roomName: string): string {
  const m = String(roomName || '').match(/(\d+)/);
  if (m) return m[1].padStart(2, '0');
  return String(roomName || '').trim();
}

export function buildPublicExamDataArray(state: ExamState): PublicExamDataRecord[] {
  const roomMap = new Map<string, Room>();
  state.rooms.forEach((r) => roomMap.set(r.id, r));

  // Xây dựng ánh xạ studentId -> { "TOÁN": "01", "VẬT LÍ": "03", ... } từ kế hoạch phòng riêng từng môn
  const perSubjectStudentRooms = new Map<string, Record<string, string>>();
  if (Array.isArray(state.subjectRoomPlans) && state.subjectRoomPlans.length > 0) {
    state.subjectRoomPlans.forEach((plan) => {
      const subjKey = plan.subject.trim().toUpperCase();
      plan.rooms.forEach((rm) => {
        const code = String(rm.roomNumber).padStart(2, '0');
        rm.studentIds.forEach((sid) => {
          if (!perSubjectStudentRooms.has(sid)) perSubjectStudentRooms.set(sid, {});
          perSubjectStudentRooms.get(sid)![subjKey] = code;
        });
      });
    });
  }

  const sessionSubjects = [
    ...new Set(
      (state.proctorConfig.sessions || [])
        .map((s) => (s.subject || '').trim().toUpperCase())
        .filter(Boolean)
    ),
  ];

  // Chỉ xuất SBD, Họ tên IN HOA, Lớp và ánh xạ Môn -> Số phòng (KHÔNG xuất sơ đồ chỗ ngồi)
  const records: PublicExamDataRecord[] = [];
  state.students.forEach((s) => {
    if (s.isExempt) return;
    const planRooms = perSubjectStudentRooms.get(s.id);
    const room = s.roomId ? roomMap.get(s.roomId) : undefined;
    if (!planRooms && !room) return;

    const rec: PublicExamDataRecord = {
      sbd: s.sbd || '',
      hoTen: (s.fullName || '').trim().toUpperCase(),
      lop: (s.className || '').trim(),
    };

    if (planRooms && Object.keys(planRooms).length > 0) {
      Object.entries(planRooms).forEach(([subjUpper, code]) => {
        rec[subjUpper] = code;
      });
    } else if (room) {
      const roomCode = extractRoomCode(room.name);
      const subList = parseSubjectsList(s.subjectCombo);
      const upperSet = new Set<string>(subList.map((sub) => sub.toUpperCase()));
      if (upperSet.size === 0) {
        sessionSubjects.forEach((sub) => upperSet.add(sub));
      }
      if (upperSet.size === 0) {
        upperSet.add('PHÒNG THI');
      }
      upperSet.forEach((subjUpper) => {
        rec[subjUpper] = roomCode;
      });
    }

    records.push(rec);
  });

  return records;
}

function buildPublicFloorMap(
  state: ExamState,
  opts: { inlineFile: boolean }
): PublicFloorMap | undefined {
  const fm = state.floorMap;
  if (!hasActiveFloorMap(fm) || !fm) return undefined;

  const out: PublicFloorMap = {
    fileName: fm.fileName || 'so-do-phong-thi',
    fileType: fm.fileType || 'application/octet-stream',
    fileKind: fm.fileKind || 'other',
    ...(fm.excelSheets && fm.excelSheets.length > 0 ? { excelSheets: fm.excelSheets } : {}),
    ...(fm.note?.trim() ? { note: fm.note.trim() } : {}),
  };
  if (fm.pdfPageImages && fm.pdfPageImages.length > 0) {
    if (opts.inlineFile) {
      out.pdfPageImages = fm.pdfPageImages;
    } else {
      out.pdfPageFiles = fm.pdfPageImages.map((_, i) => `floor-map-page-${i + 1}.jpg`);
    }
  }
  if (fm.fileDataUrl) {
    if (opts.inlineFile) {
      out.fileDataUrl = fm.fileDataUrl;
    } else {
      out.fileRef = getSafeFloorMapArchiveName(fm);
    }
  }
  return out;
}

export function buildLookupDataPayload(
  state: ExamState,
  opts: { inlineFloorMapImage?: boolean } = {}
): LookupDataPayload {
  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const proctorMap = new Map(state.proctors.map((p) => [p.id, p]));
  const activeRooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);

  const schedule = buildGradeScheduleJSON(state);

  // Nếu dữ liệu cũ trong trình duyệt bị sót lịch thi của một vài môn đã chia phòng,
  // tự bù lịch thi đầy đủ (giữ nguyên các môn đã có giờ thi người dùng chỉnh tay)
  if (Array.isArray(state.subjectRoomPlans) && state.subjectRoomPlans.length > 0) {
    const missingPlan = state.subjectRoomPlans.some((plan) => {
      const list = schedule[plan.grade] || [];
      const target = plan.subject.trim().toUpperCase();
      return !list.some((item) => item.subject.trim().toUpperCase() === target);
    });
    if (missingPlan) {
      const fallbackCfg = state.autoScheduleConfig || createDefaultAutoScheduleConfig(24);
      const { entries: generated } = generateAutoSchedule(state.subjectRoomPlans, fallbackCfg, {
        gradeShifts: state.roomConfig.gradeShifts,
        shiftRoomRanges: state.roomConfig.shiftRoomRanges,
      });
      generated.forEach((entry) => {
        const list = schedule[entry.grade];
        if (!list) return;
        const target = entry.subject.trim().toUpperCase();
        if (list.some((item) => item.subject.trim().toUpperCase() === target)) return;
        const handout = String(entry.handoutTime || entry.startTime || '').trim();
        const hm = handout.match(/^(\d{1,2})\s*[g:]\s*(\d{2})$/i);
        const timeLabel = hm ? `${Number.parseInt(hm[1], 10)} giờ ${hm[2]}` : handout;
        list.push({
          subject: target,
          date: entry.date,
          time: timeLabel,
        });
      });
    }
  }

  const examData = buildPublicExamDataArray(state);

  const sessions = (state.proctorConfig.sessions || []).map((s) => {
    const endTime = s.endTime?.trim() || computeEndTime(s.startTime, s.durationMin);
    return {
      id: s.id,
      slotLabel: s.slotLabel,
      subject: s.subject,
      examDate: s.examDate,
      period: s.period,
      startTime: s.startTime,
      endTime,
      durationMin: s.durationMin,
      comboFilter: s.comboFilter || 'ALL',
      label: formatSessionLabel({ ...s, endTime }),
    };
  });

  const proctorSchedule: PublicProctorScheduleRow[] = [];
  const shiftPlan =
    state.shiftProctorPlan &&
    state.shiftProctorPlan.dates.length > 0 &&
    state.shiftProctorPlan.rows.length > 0
      ? state.shiftProctorPlan
      : autoAssignShiftProctors(
          state.proctors || [],
          state.autoSchedule || [],
          state.shiftProctorConfig
        );

  shiftPlan.rows.forEach((row) => {
    if (row.mergedTask) {
      proctorSchedule.push({
        proctorId: row.proctorId,
        fullName: row.fullName,
        role: row.role,
        examDate: 'Tất cả ngày thi',
        period: 'Sáng & Chiều',
        shift: 'Sáng & Chiều',
        dutyCode: row.role,
        dutyLabel: row.mergedTask,
        note: '',
      });
      return;
    }

    shiftPlan.dates.forEach((dateStr) => {
      (['Sáng', 'Chiều'] as const).forEach((period) => {
        const mark = row.marks[getShiftKey(dateStr, period)];
        if (!mark) return;
        const dutyLabel =
          mark === 'ĐH'
            ? 'ĐH (Điều hành)'
            : mark === 'HĐ'
              ? 'HĐ (Hành lang)'
              : row.role === 'Thư ký'
                ? 'Thư ký'
                : 'Coi thi';
        proctorSchedule.push({
          proctorId: row.proctorId,
          fullName: row.fullName,
          role: row.role,
          examDate: dateStr,
          period,
          shift: period,
          dutyCode: mark,
          dutyLabel,
          note: dutyLabel === 'Coi thi' ? 'Phòng coi thi bốc thăm sát giờ thi' : '',
        });
      });
    });
  });

  return {
    system: SYSTEM_NAME,
    version: state.version,
    generatedAt: new Date().toISOString(),
    meta: {
      department: state.meta.department || '',
      school: state.meta.school || '',
      examName: state.meta.examName || '',
      schoolYear: state.meta.schoolYear || '',
      examDate: state.meta.examDate || '',
      location: state.meta.location || '',
      hasCustomLogo: Boolean(state.meta.schoolLogoDataUrl),
      logoFile: 'logo.png',
    },
    schedule,
    sessions,
    examData,
    proctors: state.proctors.map((p) => ({ id: p.id, fullName: p.fullName })),
    proctorSchedule,
    floorMap: buildPublicFloorMap(state, { inlineFile: Boolean(opts.inlineFloorMapImage) }),
    signers: {
      preparerName: state.meta.preparerName || '',
      signerTitle: state.meta.signerTitle || 'HIỆU TRƯỞNG',
      signerSubTitle: state.meta.signerSubTitle || '',
      signerName: state.meta.signerName || '',
    },
  };
}

// ============================================================
// PORTAL HỌC SINH (bám sát mẫu index_57a5dc59 / style_4e7c21ef
// KHÔNG chứa sơ đồ chỗ ngồi / KHÔNG roomPlans.json)
// ============================================================
const STUDENT_CSS = `:root {
  --primary: #0b5ed7;
  --primary-dark: #084298;
  --card: #ffffff;
  --muted: #64748b;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  padding: 20px 14px;
  font-family: Inter, 'Be Vietnam Pro', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
  background: linear-gradient(135deg, #e0f2fe, #f8fafc);
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #0f172a;
}

.app {
  max-width: 560px;
  width: 100%;
  background: var(--card);
  border-radius: 22px;
  box-shadow: 0 25px 50px rgba(0, 0, 0, 0.14);
  padding: 28px;
}

.header {
  display: flex;
  gap: 14px;
  margin-bottom: 20px;
  align-items: center;
}

.logo {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  background: #e0e7ff;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
}

.logo img {
  width: 46px;
  height: 46px;
  object-fit: contain;
}

.title h1 {
  margin: 0;
  font-size: 20px;
  line-height: 1.25;
  color: #0f172a;
}

.title p {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 13px;
}

.title .exam-name {
  margin: 4px 0 0;
  color: var(--primary-dark);
  font-size: 13px;
  font-weight: 600;
}

.search-box {
  display: flex;
  gap: 10px;
}

.search-box input {
  flex: 1;
  min-width: 0;
  padding: 14px;
  border-radius: 12px;
  border: 1px solid #c7d2fe;
  font-size: 14px;
  font-family: inherit;
}

.search-box input:focus {
  outline: none;
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(11, 94, 215, 0.15);
}

.search-box button {
  padding: 14px 22px;
  border-radius: 12px;
  border: none;
  background: var(--primary);
  color: #ffffff;
  font-weight: 600;
  font-size: 14px;
  cursor: pointer;
  white-space: nowrap;
}

.search-box button:hover {
  background: var(--primary-dark);
}

.hint {
  font-size: 13px;
  color: var(--muted);
  margin: 10px 0 14px;
}

.card {
  border: 1px solid #e5e7eb;
  border-radius: 18px;
  padding: 18px;
  background: #ffffff;
}

.badge {
  display: inline-block;
  padding: 6px 14px;
  border-radius: 999px;
  background: #dbeafe;
  color: #084298;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 10px;
}

.student-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin: 6px 0 18px;
}

.student-heading h2 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  color: #0f172a;
}

.class-badge {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 999px;
  background: #e0f2fe;
  color: #075985;
  font-size: 12px;
  font-weight: 600;
}

.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 18px;
  row-gap: 16px;
  align-items: start;
}

.item {
  min-width: 0;
  font-size: 14px;
  overflow-wrap: anywhere;
  padding: 10px 12px;
  border-radius: 12px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
}

.item span {
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
}

.exam-time {
  margin-top: 6px;
  line-height: 1.55;
  font-size: 13px;
  color: #334155;
}

.exam-note {
  margin-top: 14px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1e40af;
  font-size: 12.5px;
  line-height: 1.5;
}

.not-found {
  text-align: center;
  color: #dc2626;
  padding: 12px;
  font-size: 14px;
}

.duplicate-card {
  padding: 22px;
}

.duplicate-heading {
  text-align: center;
  margin-bottom: 18px;
}

.duplicate-heading h2 {
  margin: 0 0 8px;
  color: #172033;
  font-size: 19px;
  line-height: 1.45;
}

.duplicate-heading p {
  margin: 0;
  color: #64748b;
  font-size: 13.5px;
}

.student-choices {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.student-choice {
  width: 100%;
  padding: 16px 14px;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  background: #ffffff;
  color: #172033;
  font-family: inherit;
  text-align: center;
  cursor: pointer;
  transition: background 0.2s, border-color 0.2s;
}

.student-choice:hover {
  background: #f8fbff;
  border-color: #93c5fd;
}

.choice-name {
  display: block;
  margin-bottom: 8px;
  font-size: 16px;
  font-weight: 700;
}

.choice-details {
  display: flex;
  justify-content: center;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  color: #475569;
  font-size: 13.5px;
}

.choice-separator {
  color: #94a3b8;
}

.portal-links {
  margin-top: 16px;
  text-align: center;
  font-size: 12.5px;
}

.portal-links a {
  color: var(--primary);
  text-decoration: none;
  font-weight: 600;
}

.portal-links a:hover {
  text-decoration: underline;
}

.footer {
  text-align: center;
  font-size: 12px;
  color: var(--muted);
  margin-top: 18px;
}

.floor-map-toggle-wrap {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}

.floor-map-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 0;
  border: none;
  background: transparent;
  color: #0b5ed7;
  font-size: 12.5px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
}

.floor-map-toggle-btn:hover {
  text-decoration: underline;
}

.floor-map-panel {
  margin-top: 10px;
  border: 1px solid #cbd5e1;
  border-radius: 14px;
  background: #ffffff;
  padding: 12px;
}

.floor-map-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.floor-map-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 700;
  color: #0b5ed7;
}

.fm-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.fm-action-link {
  font-size: 12px;
  font-weight: 600;
  color: #0b5ed7;
  text-decoration: none;
}

.fm-action-link:hover {
  text-decoration: underline;
}

.fm-custom-img {
  width: 100%;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  display: block;
  background: #ffffff;
}

.fm-pdf-pages {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.fm-pdf-page-label {
  font-size: 11.5px;
  font-weight: 600;
  color: #64748b;
  margin-bottom: 4px;
}

.fm-pdf-hint {
  margin-top: 8px;
  font-size: 12px;
  color: #64748b;
  text-align: center;
}

.fm-sheet-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.fm-sheet-tab {
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #334155;
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
}

.fm-sheet-tab.active {
  border-color: #0b5ed7;
  background: #0b5ed7;
  color: #ffffff;
}

.fm-table-wrap {
  max-height: 440px;
  overflow: auto;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
}

.fm-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.fm-table td {
  border: 1px solid #e2e8f0;
  padding: 6px 8px;
  white-space: nowrap;
}

.fm-table tr:first-child td {
  background: #eff6ff;
  font-weight: 700;
  color: #0f172a;
}

.fm-table tr:nth-child(even) td {
  background: #f8fafc;
}

.fm-file-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid #dbeafe;
  background: #f8fafc;
  font-size: 12.5px;
  color: #334155;
}

.fm-note {
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  font-size: 12px;
  color: #334155;
}

@media (max-width: 480px) {
  .app {
    padding: 16px 12px;
  }
  .card {
    padding: 16px 12px;
  }
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 10px;
    row-gap: 10px;
  }
  .item {
    padding: 9px 10px;
    font-size: 12.5px;
  }
  .item span {
    font-size: 11px;
  }
  .exam-time {
    font-size: 11.5px;
    line-height: 1.45;
  }
  .exam-note {
    font-size: 11.5px;
    padding: 9px 10px;
  }
  .search-box {
    flex-direction: row;
    align-items: stretch;
    gap: 8px;
  }
  .search-box input {
    padding: 12px 12px;
    font-size: 13.5px;
  }
  .search-box button {
    padding: 12px 16px;
    font-size: 13.5px;
    flex-shrink: 0;
  }
}
`;

const STUDENT_JS = `let data = [];
let examSchedule = { "10": [], "11": [], "12": [] };
let publicFloorMap = null;
let activeRoomCodes = new Set();
let floorMapOpen = false;
let floorMapSheetIdx = 0;
let floorMapBlobUrl = null;

function resolveFloorMapSrc() {
  if (!publicFloorMap) return "";
  if (publicFloorMap.fileDataUrl) {
    if (publicFloorMap.fileKind === "pdf") {
      if (!floorMapBlobUrl) {
        try {
          const comma = publicFloorMap.fileDataUrl.indexOf(",");
          if (comma > 0) {
            const b64 = publicFloorMap.fileDataUrl.slice(comma + 1);
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            floorMapBlobUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
          }
        } catch (e) {
          floorMapBlobUrl = null;
        }
      }
      return floorMapBlobUrl || publicFloorMap.fileDataUrl;
    }
    return publicFloorMap.fileDataUrl;
  }
  return publicFloorMap.fileRef ? ("./" + publicFloorMap.fileRef) : "";
}

function normalizeRoomCode(raw) {
  const s = String(raw || "").trim().toUpperCase();
  const m = s.match(/(\\d+)/);
  if (m) return String(Number.parseInt(m[1], 10)).padStart(2, "0");
  return s;
}

function renderFloorMapSection() {
  const wrap = document.getElementById("floorMapWrap");
  if (!wrap) return;
  const pdfPages = publicFloorMap
    ? ((publicFloorMap.pdfPageImages && publicFloorMap.pdfPageImages.length)
      ? publicFloorMap.pdfPageImages
      : ((publicFloorMap.pdfPageFiles && publicFloorMap.pdfPageFiles.length)
        ? publicFloorMap.pdfPageFiles.map(f => "./" + f)
        : []))
    : [];
  const hasContent = publicFloorMap && (pdfPages.length > 0 || publicFloorMap.fileDataUrl || publicFloorMap.fileRef || (publicFloorMap.excelSheets && publicFloorMap.excelSheets.length));
  if (!hasContent) {
    wrap.innerHTML = "";
    return;
  }

  let bodyHTML = "";
  if (floorMapOpen) {
    const src = publicFloorMap.fileDataUrl || (publicFloorMap.fileRef ? ("./" + publicFloorMap.fileRef) : "");
    const downloadHref = src;
    const fname = publicFloorMap.fileName || "so-do-phong-thi";
    const kind = publicFloorMap.fileKind || "other";
    const openLink = (src && kind === "image")
      ? '<a class="fm-action-link" href="' + escapeHTML(src) + '" target="_blank" rel="noopener noreferrer">Mở toàn màn hình</a>'
      : '';
    const dlLink = downloadHref
      ? '<a class="fm-action-link" href="' + escapeHTML(downloadHref) + '" download="' + escapeHTML(fname) + '">' + (kind === "pdf" ? "Tải PDF gốc" : "Tải tệp") + '</a>'
      : '';

    let contentHTML = "";
    if (kind === "image" && src) {
      contentHTML = '<img class="fm-custom-img" src="' + escapeHTML(src) + '" alt="Sơ đồ phòng thi" />';
    } else if (kind === "pdf" && pdfPages.length > 0) {
      contentHTML = '<div class="fm-pdf-pages">' + pdfPages.map((pSrc, idx) =>
        '<div>' +
        (pdfPages.length > 1 ? '<div class="fm-pdf-page-label">Trang ' + (idx + 1) + ' / ' + pdfPages.length + '</div>' : '') +
        '<img class="fm-custom-img" src="' + escapeHTML(pSrc) + '" alt="Sơ đồ phòng thi - Trang ' + (idx + 1) + '" />' +
        '</div>'
      ).join("") + '</div>';
    } else if (kind === "excel" && publicFloorMap.excelSheets && publicFloorMap.excelSheets.length) {
      const sheets = publicFloorMap.excelSheets;
      const idx = Math.min(floorMapSheetIdx, sheets.length - 1);
      const sheet = sheets[idx];
      const tabsHTML = sheets.length > 1
        ? '<div class="fm-sheet-tabs">' + sheets.map((s, i) => '<button type="button" class="fm-sheet-tab' + (i === idx ? ' active' : '') + '" data-sheet-idx="' + i + '">' + escapeHTML(s.name) + '</button>').join("") + '</div>'
        : '';
      const rowsHTML = (sheet.rows || []).map(row => '<tr>' + row.map(cell => '<td>' + escapeHTML(cell) + '</td>').join("") + '</tr>').join("");
      contentHTML = tabsHTML + '<div class="fm-table-wrap"><table class="fm-table"><tbody>' + rowsHTML + '</tbody></table></div>';
    } else {
      contentHTML = '<div class="fm-file-card"><span><strong>' + escapeHTML(fname) + '</strong></span>' +
        (downloadHref ? '<a class="fm-action-link" href="' + escapeHTML(downloadHref) + '" download="' + escapeHTML(fname) + '">Tải tệp xuống để xem →</a>' : '') +
        '</div>';
    }

    const noteHTML = publicFloorMap.note ? '<div class="fm-note"><strong>Ghi chú:</strong> ' + escapeHTML(publicFloorMap.note) + '</div>' : "";
    bodyHTML = '<div class="floor-map-panel">' +
      '<div class="floor-map-head">' +
      '<h3 class="floor-map-title">Sơ đồ phòng thi</h3>' +
      '<div class="fm-actions">' + openLink + dlLink + '</div>' +
      '</div>' +
      contentHTML +
      noteHTML +
      '</div>';
  }

  wrap.innerHTML =
    '<div class="floor-map-toggle-wrap">' +
    '<button type="button" id="toggleFloorMapBtn" class="floor-map-toggle-btn">' +
    (floorMapOpen ? '↓ Ẩn sơ đồ phòng thi' : '→ Sơ đồ phòng thi') +
    '</button>' +
    '</div>' +
    bodyHTML;

  const btn = document.getElementById("toggleFloorMapBtn");
  if (btn) {
    btn.addEventListener("click", () => {
      floorMapOpen = !floorMapOpen;
      renderFloorMapSection();
    });
  }
  wrap.querySelectorAll("[data-sheet-idx]").forEach(el => {
    el.addEventListener("click", () => {
      floorMapSheetIdx = Number(el.getAttribute("data-sheet-idx")) || 0;
      renderFloorMapSection();
    });
  });
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .trim()
    .toLowerCase()
    .replace(/\\s+/g, " ");
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function getDisplaySubjectName(key) {
  const norm = normalizeText(key);
  if (norm === "giao duc kinh te va phap luat" || norm === "gdkt&pl" || norm === "gdktpl") {
    return "GDKT&PL";
  }
  return key;
}

function getSubjectSchedule(subjectName, className) {
  const gradeMatch = String(className || "").trim().match(/^(10|11|12)/);
  if (!gradeMatch) return null;
  const grade = gradeMatch[1];
  const schedules = examSchedule[grade] || [];
  const target = normalizeText(subjectName);
  return schedules.find(item => normalizeText(item.subject) === target) || null;
}

function formatDate(dateString) {
  if (!dateString) return "Chưa cập nhật";
  const match = String(dateString).match(/^(\\d{4})-(\\d{2})-(\\d{2})$/);
  if (!match) return dateString;
  return match[3] + "/" + match[2] + "/" + match[1];
}

function getDateSortKey(dateString) {
  const text = String(dateString || "").trim();
  let match = text.match(/^(\\d{1,2})\\/(\\d{1,2})\\/(\\d{4})$/);
  if (match) return match[3] + match[2].padStart(2, "0") + match[1].padStart(2, "0");
  match = text.match(/^(\\d{4})-(\\d{2})-(\\d{2})$/);
  if (match) return match[1] + match[2] + match[3];
  return "99999999";
}

function getTimeSortKey(timeString) {
  const match = String(timeString || "").match(/(\\d{1,2})\\D+(\\d{1,2})/);
  if (!match) return "9999";
  return match[1].padStart(2, "0") + match[2].padStart(2, "0");
}

function applyMeta(meta) {
  if (!meta) return;
  const schoolEl = document.getElementById("schoolName");
  const examEl = document.getElementById("examName");
  if (schoolEl && meta.school) schoolEl.textContent = meta.school;
  if (examEl && meta.examName) examEl.textContent = meta.examName;
}

async function loadExamData() {
  const result = document.getElementById("result");
  if (window.__IPHONGTHI_DATA__) {
    const payload = window.__IPHONGTHI_DATA__;
    data = Array.isArray(payload.examData) ? payload.examData : [];
    examSchedule = payload.schedule || { "10": [], "11": [], "12": [] };
    publicFloorMap = payload.floorMap || null;
    applyMeta(payload.meta);
    renderFloorMapSection();
    return;
  }

  try {
    const res = await fetch("./data.json", { cache: "no-store" });
    if (res.ok) {
      const payload = await res.json();
      if (Array.isArray(payload.examData)) {
        data = payload.examData;
        examSchedule = payload.schedule || { "10": [], "11": [], "12": [] };
        publicFloorMap = payload.floorMap || null;
        applyMeta(payload.meta);
        renderFloorMapSection();
        return;
      }
    }
  } catch (e) {
    // Fallback to examData.json + schedule.json
  }

  try {
    const [studentRes, schedRes] = await Promise.all([
      fetch("./examData.json", { cache: "no-store" }),
      fetch("./schedule.json", { cache: "no-store" })
    ]);
    if (!studentRes.ok || !schedRes.ok) throw new Error("Không đọc được file dữ liệu");
    const [studentJSON, scheduleJSON] = await Promise.all([studentRes.json(), schedRes.json()]);
    data = Array.isArray(studentJSON) ? studentJSON : (studentJSON.examData || []);
    examSchedule = scheduleJSON || { "10": [], "11": [], "12": [] };
  } catch (error) {
    if (result) {
      result.innerHTML = '<div class="not-found">Không đọc được dữ liệu học sinh hoặc lịch thi. Hãy đặt các tệp trong cùng thư mục trên máy chủ web.</div>';
    }
  }
}

function showStudentResult(student) {
  const result = document.getElementById("result");
  if (!result || !student) return;

  const gradeMatch = String(student.lop || "").trim().match(/^(10|11|12)/);
  const gradeSchedules = gradeMatch ? (examSchedule[gradeMatch[1]] || []) : [];
  const hasGradeSchedule = gradeSchedules.length > 0;

  const subjects = [];
  for (const key in student) {
    if (["sbd", "hoTen", "lop"].includes(key)) continue;
    const room = String(student[key] ?? "").trim();
    if (!room) continue;
    const schedule = getSubjectSchedule(key, student.lop);
    if (hasGradeSchedule && !schedule) continue;
    subjects.push({
      key,
      room,
      displayName: getDisplaySubjectName(key),
      schedule
    });
  }

  subjects.sort((a, b) =>
    getDateSortKey(a.schedule && a.schedule.date).localeCompare(getDateSortKey(b.schedule && b.schedule.date)) ||
    getTimeSortKey(a.schedule && a.schedule.time).localeCompare(getTimeSortKey(b.schedule && b.schedule.time))
  );

  activeRoomCodes = new Set(subjects.map(s => normalizeRoomCode(s.room)).filter(Boolean));
  renderFloorMapSection();

  let subjectHTML = "";
  for (const subject of subjects) {
    const scheduleHTML = subject.schedule
      ? '<div class="exam-time">📅 ' + escapeHTML(formatDate(subject.schedule.date)) + '<br>🕒 ' + escapeHTML(subject.schedule.time || "Chưa cập nhật") + '</div>'
      : "";
    subjectHTML +=
      '<div class="item">' +
      '<span>' + escapeHTML(subject.displayName) + '</span><br>' +
      '<strong>📍 Phòng ' + escapeHTML(subject.room) + '</strong>' +
      scheduleHTML +
      '</div>';
  }

  if (!subjectHTML) {
    subjectHTML = '<div class="not-found">Chưa có thông tin phòng thi của học sinh này.</div>';
  }

  const noteHTML = subjects.length > 0
    ? '<div class="exam-note"><strong>Lưu ý:</strong> Giờ ở trên là giờ phát đề, thí sinh vui lòng có mặt trước 30 phút để tập trung trước khi phát đề.</div>'
    : "";

  result.innerHTML =
    '<div class="card">' +
    '<div class="badge">SBD ' + escapeHTML(student.sbd) + '</div>' +
    '<div class="student-heading">' +
    '<h2>' + escapeHTML(String(student.hoTen || "").toUpperCase()) + '</h2>' +
    '<span class="class-badge">' + escapeHTML(student.lop || "") + '</span>' +
    '</div>' +
    '<div class="grid">' + subjectHTML + '</div>' +
    noteHTML +
    '</div>';
}

function showStudentChoices(students) {
  const result = document.getElementById("result");
  if (!result) return;

  result.innerHTML =
    '<div class="card duplicate-card">' +
    '<div class="duplicate-heading">' +
    '<h2>🔎 Tìm thấy ' + students.length + ' thí sinh trùng / gần giống họ tên</h2>' +
    '<p>Vui lòng chọn đúng SBD và lớp học của bạn.</p>' +
    '</div>' +
    '<div class="student-choices">' +
    students.slice(0, 15).map((student, index) =>
      '<button type="button" class="student-choice" data-student-index="' + index + '">' +
      '<div class="choice-info">' +
      '<strong class="choice-name">' + escapeHTML(String(student.hoTen || "").toUpperCase()) + '</strong>' +
      '<div class="choice-details">' +
      '<span>SBD: ' + escapeHTML(student.sbd || "Chưa có") + '</span>' +
      '<span class="choice-separator">·</span>' +
      '<span>Lớp ' + escapeHTML(student.lop || "Chưa có") + '</span>' +
      '</div>' +
      '</div>' +
      '</button>'
    ).join("") +
    '</div>' +
    '</div>';

  result.querySelectorAll(".student-choice").forEach(button => {
    button.addEventListener("click", () => {
      const idx = Number(button.getAttribute("data-student-index"));
      if (students[idx]) showStudentResult(students[idx]);
    });
  });
}

function search() {
  const input = document.getElementById("searchInput");
  const result = document.getElementById("result");
  if (!input || !result) return;

  const query = input.value.trim();
  result.innerHTML = "";
  activeRoomCodes = new Set();
  renderFloorMapSection();

  if (!query) {
    result.innerHTML = '<div class="not-found">Vui lòng nhập số báo danh hoặc họ và tên.</div>';
    return;
  }

  if (data.length === 0) {
    result.innerHTML = '<div class="not-found">Dữ liệu chưa sẵn sàng. Vui lòng thử lại sau.</div>';
    return;
  }

  const normalizedQuery = normalizeText(query);

  // 1. Ưu tiên khớp chính xác SBD
  const bySbd = data.find(st => normalizeText(st.sbd) === normalizedQuery);
  if (bySbd) {
    showStudentResult(bySbd);
    return;
  }

  // 2. Khớp chính xác Họ và tên (không phân biệt dấu / hoa thường)
  const exactMatches = data.filter(st => normalizeText(st.hoTen) === normalizedQuery);
  if (exactMatches.length === 1) {
    showStudentResult(exactMatches[0]);
    return;
  }
  if (exactMatches.length > 1) {
    showStudentChoices(exactMatches);
    return;
  }

  // 3. Gợi ý khớp một phần họ tên / SBD
  const partialMatches = data.filter(st =>
    normalizeText(st.hoTen).includes(normalizedQuery) ||
    normalizeText(st.sbd).includes(normalizedQuery)
  );
  if (partialMatches.length === 1) {
    showStudentResult(partialMatches[0]);
    return;
  }
  if (partialMatches.length > 1) {
    showStudentChoices(partialMatches);
    return;
  }

  result.innerHTML = '<div class="not-found">Không tìm thấy học sinh phù hợp.<br>Hãy kiểm tra lại SBD hoặc họ và tên.</div>';
}

const searchInput = document.getElementById("searchInput");
const searchBtn = document.getElementById("searchBtn");
if (searchBtn) searchBtn.addEventListener("click", search);
if (searchInput) searchInput.addEventListener("keydown", e => { if (e.key === "Enter") search(); });

loadExamData();
`;

// ============================================================
// PORTAL GIÁO VIÊN (giao-vien.html + teacher.css + teacher.js)
// Đồng bộ ngôn ngữ thiết kế sáng, tra cứu theo tên/mã + lọc Ngày/Buổi/Phòng
// ============================================================
const TEACHER_CSS = `:root {
  --primary: #0b5ed7;
  --primary-dark: #084298;
  --card: #ffffff;
  --muted: #64748b;
  --border: #e2e8f0;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  padding: 20px 14px;
  font-family: Inter, 'Be Vietnam Pro', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
  background: linear-gradient(135deg, #e0f2fe, #f8fafc);
  min-height: 100vh;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  color: #0f172a;
}

.app {
  max-width: 720px;
  width: 100%;
  background: var(--card);
  border-radius: 22px;
  box-shadow: 0 25px 50px rgba(0, 0, 0, 0.14);
  padding: 28px;
  margin: 12px 0;
}

.header {
  display: flex;
  gap: 14px;
  margin-bottom: 20px;
  align-items: center;
}

.logo {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  background: #e0e7ff;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
}

.logo img {
  width: 46px;
  height: 46px;
  object-fit: contain;
}

.title h1 {
  margin: 0;
  font-size: 20px;
  line-height: 1.25;
}

.title p {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 13px;
}

.title .exam-name {
  margin: 4px 0 0;
  color: var(--primary-dark);
  font-size: 13px;
  font-weight: 600;
}

.search-box {
  display: flex;
  gap: 10px;
}

.search-box input {
  flex: 1;
  min-width: 0;
  padding: 13px 14px;
  border-radius: 12px;
  border: 1px solid #c7d2fe;
  font-size: 14px;
  font-family: inherit;
}

.search-box input:focus {
  outline: none;
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(11, 94, 215, 0.15);
}

.search-box button {
  padding: 13px 20px;
  border-radius: 12px;
  border: none;
  background: var(--primary);
  color: #fff;
  font-weight: 600;
  font-size: 14px;
  cursor: pointer;
  white-space: nowrap;
}

.search-box button:hover {
  background: var(--primary-dark);
}

.filters {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
}

.filters select {
  width: 100%;
  padding: 9px 10px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: #f8fafc;
  font-size: 13px;
  font-family: inherit;
  color: #0f172a;
}

.hint {
  font-size: 12.5px;
  color: var(--muted);
  margin: 10px 0 14px;
}

.card {
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 18px;
  margin-top: 12px;
  background: #fff;
}

.gv-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 14px;
}

.gv-name {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  color: #0f172a;
}

.badge {
  display: inline-block;
  padding: 5px 12px;
  border-radius: 999px;
  background: #dbeafe;
  color: #084298;
  font-size: 12px;
  font-weight: 600;
}

.session-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.session-item {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px 14px;
  background: #f8fafc;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px 14px;
  align-items: center;
}

.session-main {
  min-width: 0;
}

.session-subject {
  font-size: 14.5px;
  font-weight: 700;
  color: #0f172a;
}

.session-meta {
  font-size: 13px;
  color: #334155;
  margin-top: 3px;
  line-height: 1.45;
}

.session-note {
  font-size: 11.5px;
  color: #64748b;
  margin-top: 4px;
}

.role-pill {
  padding: 5px 12px;
  border-radius: 999px;
  background: #e0f2fe;
  color: #075985;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

.not-found {
  text-align: center;
  color: #dc2626;
  padding: 14px;
  font-size: 14px;
}

.portal-links {
  margin-top: 16px;
  text-align: center;
  font-size: 12.5px;
}

.portal-links a {
  color: var(--primary);
  text-decoration: none;
  font-weight: 600;
}

.portal-links a:hover {
  text-decoration: underline;
}

.footer {
  text-align: center;
  font-size: 12px;
  color: var(--muted);
  margin-top: 18px;
}

.floor-map-toggle-wrap {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}

.floor-map-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 0;
  border: none;
  background: transparent;
  color: #0b5ed7;
  font-size: 12.5px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
}

.floor-map-toggle-btn:hover { text-decoration: underline; }

.floor-map-panel {
  margin-top: 10px;
  border: 1px solid #cbd5e1;
  border-radius: 14px;
  background: #ffffff;
  padding: 12px;
}

.floor-map-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.floor-map-title { margin: 0; font-size: 13.5px; font-weight: 700; color: #0b5ed7; }
.fm-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.fm-action-link { font-size: 12px; font-weight: 600; color: #0b5ed7; text-decoration: none; }
.fm-action-link:hover { text-decoration: underline; }
.fm-custom-img { width: 100%; border-radius: 10px; border: 1px solid #e2e8f0; display: block; background: #ffffff; }
.fm-pdf-pages { display: flex; flex-direction: column; gap: 10px; }
.fm-pdf-page-label { font-size: 11.5px; font-weight: 600; color: #64748b; margin-bottom: 4px; }
.fm-pdf-hint { margin-top: 8px; font-size: 12px; color: #64748b; text-align: center; }
.fm-sheet-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.fm-sheet-tab { border: 1px solid #cbd5e1; background: #ffffff; color: #334155; border-radius: 6px; padding: 4px 10px; font-size: 12px; font-weight: 600; font-family: inherit; cursor: pointer; }
.fm-sheet-tab.active { border-color: #0b5ed7; background: #0b5ed7; color: #ffffff; }
.fm-table-wrap { max-height: 440px; overflow: auto; border: 1px solid #cbd5e1; border-radius: 8px; }
.fm-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.fm-table td { border: 1px solid #e2e8f0; padding: 6px 8px; white-space: nowrap; }
.fm-table tr:first-child td { background: #eff6ff; font-weight: 700; color: #0f172a; }
.fm-table tr:nth-child(even) td { background: #f8fafc; }
.fm-file-card { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px; border-radius: 10px; border: 1px solid #dbeafe; background: #f8fafc; font-size: 12.5px; color: #334155; }
.fm-note { margin-top: 10px; padding: 8px 10px; border-radius: 8px; background: #f8fafc; border: 1px solid #e2e8f0; font-size: 12px; color: #334155; }

@media (max-width: 560px) {
  .app { padding: 20px 16px; }
  .search-box { flex-direction: row; align-items: stretch; gap: 8px; }
  .search-box input { padding: 12px 12px; font-size: 13.5px; }
  .search-box button { padding: 12px 16px; font-size: 13.5px; flex-shrink: 0; }
  .filters { grid-template-columns: 1fr; }
  .session-item { grid-template-columns: 1fr; }
}
`;

const TEACHER_JS = `let payload = null;
let rows = [];
let publicFloorMap = null;
let floorMapOpen = false;
let floorMapSheetIdx = 0;
let floorMapBlobUrl = null;

function resolveFloorMapSrc() {
  if (!publicFloorMap) return "";
  if (publicFloorMap.fileDataUrl) {
    if (publicFloorMap.fileKind === "pdf") {
      if (!floorMapBlobUrl) {
        try {
          const comma = publicFloorMap.fileDataUrl.indexOf(",");
          if (comma > 0) {
            const b64 = publicFloorMap.fileDataUrl.slice(comma + 1);
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            floorMapBlobUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
          }
        } catch (e) {
          floorMapBlobUrl = null;
        }
      }
      return floorMapBlobUrl || publicFloorMap.fileDataUrl;
    }
    return publicFloorMap.fileDataUrl;
  }
  return publicFloorMap.fileRef ? ("./" + publicFloorMap.fileRef) : "";
}

function renderFloorMapSection() {
  const wrap = document.getElementById("floorMapWrap");
  if (!wrap) return;
  const pdfPages = publicFloorMap
    ? ((publicFloorMap.pdfPageImages && publicFloorMap.pdfPageImages.length)
      ? publicFloorMap.pdfPageImages
      : ((publicFloorMap.pdfPageFiles && publicFloorMap.pdfPageFiles.length)
        ? publicFloorMap.pdfPageFiles.map(f => "./" + f)
        : []))
    : [];
  const hasContent = publicFloorMap && (pdfPages.length > 0 || publicFloorMap.fileDataUrl || publicFloorMap.fileRef || (publicFloorMap.excelSheets && publicFloorMap.excelSheets.length));
  if (!hasContent) {
    wrap.innerHTML = "";
    return;
  }

  let bodyHTML = "";
  if (floorMapOpen) {
    const src = publicFloorMap.fileDataUrl || (publicFloorMap.fileRef ? ("./" + publicFloorMap.fileRef) : "");
    const downloadHref = src;
    const fname = publicFloorMap.fileName || "so-do-phong-thi";
    const kind = publicFloorMap.fileKind || "other";
    const openLink = (src && kind === "image")
      ? '<a class="fm-action-link" href="' + escapeHTML(src) + '" target="_blank" rel="noopener noreferrer">Mở toàn màn hình</a>'
      : '';
    const dlLink = downloadHref
      ? '<a class="fm-action-link" href="' + escapeHTML(downloadHref) + '" download="' + escapeHTML(fname) + '">' + (kind === "pdf" ? "Tải PDF gốc" : "Tải tệp") + '</a>'
      : '';

    let contentHTML = "";
    if (kind === "image" && src) {
      contentHTML = '<img class="fm-custom-img" src="' + escapeHTML(src) + '" alt="Sơ đồ phòng thi" />';
    } else if (kind === "pdf" && pdfPages.length > 0) {
      contentHTML = '<div class="fm-pdf-pages">' + pdfPages.map((pSrc, idx) =>
        '<div>' +
        (pdfPages.length > 1 ? '<div class="fm-pdf-page-label">Trang ' + (idx + 1) + ' / ' + pdfPages.length + '</div>' : '') +
        '<img class="fm-custom-img" src="' + escapeHTML(pSrc) + '" alt="Sơ đồ phòng thi - Trang ' + (idx + 1) + '" />' +
        '</div>'
      ).join("") + '</div>';
    } else if (kind === "excel" && publicFloorMap.excelSheets && publicFloorMap.excelSheets.length) {
      const sheets = publicFloorMap.excelSheets;
      const idx = Math.min(floorMapSheetIdx, sheets.length - 1);
      const sheet = sheets[idx];
      const tabsHTML = sheets.length > 1
        ? '<div class="fm-sheet-tabs">' + sheets.map((s, i) => '<button type="button" class="fm-sheet-tab' + (i === idx ? ' active' : '') + '" data-sheet-idx="' + i + '">' + escapeHTML(s.name) + '</button>').join("") + '</div>'
        : '';
      const rowsHTML = (sheet.rows || []).map(row => '<tr>' + row.map(cell => '<td>' + escapeHTML(cell) + '</td>').join("") + '</tr>').join("");
      contentHTML = tabsHTML + '<div class="fm-table-wrap"><table class="fm-table"><tbody>' + rowsHTML + '</tbody></table></div>';
    } else {
      contentHTML = '<div class="fm-file-card"><span><strong>' + escapeHTML(fname) + '</strong></span>' +
        (downloadHref ? '<a class="fm-action-link" href="' + escapeHTML(downloadHref) + '" download="' + escapeHTML(fname) + '">Tải tệp xuống để xem →</a>' : '') +
        '</div>';
    }

    const noteHTML = publicFloorMap.note ? '<div class="fm-note"><strong>Ghi chú:</strong> ' + escapeHTML(publicFloorMap.note) + '</div>' : "";
    bodyHTML = '<div class="floor-map-panel">' +
      '<div class="floor-map-head">' +
      '<h3 class="floor-map-title">Sơ đồ phòng thi</h3>' +
      '<div class="fm-actions">' + openLink + dlLink + '</div>' +
      '</div>' +
      contentHTML +
      noteHTML +
      '</div>';
  }

  wrap.innerHTML =
    '<div class="floor-map-toggle-wrap">' +
    '<button type="button" id="toggleFloorMapBtn" class="floor-map-toggle-btn">' +
    (floorMapOpen ? '↓ Ẩn sơ đồ phòng thi' : '→ Sơ đồ phòng thi') +
    '</button>' +
    '</div>' +
    bodyHTML;

  const btn = document.getElementById("toggleFloorMapBtn");
  if (btn) {
    btn.addEventListener("click", () => {
      floorMapOpen = !floorMapOpen;
      renderFloorMapSection();
    });
  }
  wrap.querySelectorAll("[data-sheet-idx]").forEach(el => {
    el.addEventListener("click", () => {
      floorMapSheetIdx = Number(el.getAttribute("data-sheet-idx")) || 0;
      renderFloorMapSection();
    });
  });
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .trim()
    .toLowerCase()
    .replace(/\\s+/g, " ");
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function populateSelect(id, values, placeholder) {
  const sel = document.getElementById(id);
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">' + escapeHTML(placeholder) + '</option>' +
    values.map(v => '<option value="' + escapeHTML(v) + '">' + escapeHTML(v) + '</option>').join("");
  if (values.includes(cur)) sel.value = cur;
}

function initData(data) {
  payload = data;
  rows = Array.isArray(data.proctorSchedule) ? data.proctorSchedule : [];
  publicFloorMap = data.floorMap || null;
  if (data.meta) {
    const sEl = document.getElementById("schoolName");
    const eEl = document.getElementById("examName");
    if (sEl && data.meta.school) sEl.textContent = data.meta.school;
    if (eEl && data.meta.examName) eEl.textContent = data.meta.examName;
  }

  const dates = [...new Set(rows.map(r => r.examDate).filter(Boolean))];
  const periods = [...new Set(rows.map(r => r.shift || r.period).filter(Boolean))];
  populateSelect("filterDate", dates, "Tất cả ngày thi");
  populateSelect("filterPeriod", periods, "Tất cả buổi");
  renderFloorMapSection();
}

function renderResults() {
  const q = normalizeText((document.getElementById("searchInput") || {}).value || "");
  const fDate = (document.getElementById("filterDate") || {}).value || "";
  const fPeriod = (document.getElementById("filterPeriod") || {}).value || "";
  const out = document.getElementById("result");
  if (!out) return;

  if (!payload || !rows.length) {
    out.innerHTML = '<div class="not-found">Chưa có dữ liệu phân công coi thi.</div>';
    return;
  }

  if (!q && !fDate && !fPeriod) {
    out.innerHTML = '<p class="hint" style="text-align:center">Nhập tên giáo viên hoặc chọn bộ lọc Ngày / Buổi để xem lịch coi thi.</p>';
    return;
  }

  const filtered = rows.filter(r => {
    if (fDate && r.examDate !== fDate) return false;
    if (fPeriod && (r.shift || r.period) !== fPeriod) return false;
    if (q && !normalizeText((r.fullName || "") + " " + (r.proctorId || "")).includes(q)) return false;
    return true;
  });

  const byTeacher = new Map();
  filtered.forEach(r => {
    const cleanName = String(r.fullName || "").trim();
    if (!cleanName) return;
    const key = r.proctorId || normalizeText(cleanName);
    if (!byTeacher.has(key)) byTeacher.set(key, { name: cleanName, role: r.role || "Giám thị", items: [] });
    byTeacher.get(key).items.push(r);
  });

  if (byTeacher.size === 0) {
    out.innerHTML = '<div class="not-found">Không tìm thấy lịch coi thi phù hợp.</div>';
    return;
  }

  const cards = [];
  byTeacher.forEach(info => {
    const itemsHTML = info.items.map(row => {
      return '<div class="session-item">' +
        '<div class="session-main">' +
        '<div class="session-subject">' + escapeHTML(row.examDate || "—") + ' · Buổi ' + escapeHTML(row.shift || row.period || "—") + '</div>' +
        '<div class="session-meta">' +
        'Nhiệm vụ: <strong>' + escapeHTML(row.dutyLabel || row.role || "Coi thi") + '</strong>' +
        '</div>' +
        (row.note ? '<div class="session-note">' + escapeHTML(row.note) + '</div>' : '') +
        '</div>' +
        '<div class="role-pill">' + escapeHTML(row.dutyCode || row.role || "x") + '</div>' +
        '</div>';
    }).join("");

    cards.push(
      '<div class="card">' +
      '<div class="gv-header">' +
      '<h2 class="gv-name">' + escapeHTML(info.name) + '</h2>' +
      '<span class="badge">' + info.items.length + ' buổi</span>' +
      '</div>' +
      '<div class="session-list">' + itemsHTML + '</div>' +
      '</div>'
    );
  });

  out.innerHTML = cards.join("");
}

async function boot() {
  if (window.__IPHONGTHI_DATA__) {
    initData(window.__IPHONGTHI_DATA__);
    return;
  }
  try {
    const res = await fetch("./data.json", { cache: "no-store" });
    if (!res.ok) throw new Error("fetch failed");
    initData(await res.json());
  } catch (e) {
    const out = document.getElementById("result");
    if (out) out.innerHTML = '<div class="not-found">Không đọc được file data.json. Hãy đặt giao-vien.html và data.json cùng thư mục trên máy chủ web.</div>';
  }
}

document.getElementById("searchBtn")?.addEventListener("click", renderResults);
document.getElementById("searchInput")?.addEventListener("keydown", e => { if (e.key === "Enter") renderResults(); });
["filterDate", "filterPeriod", "filterRoom"].forEach(id => {
  document.getElementById(id)?.addEventListener("change", renderResults);
});

boot();
`;

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildStudentHtmlDocument(
  state: ExamState,
  options: { inlinePayload?: LookupDataPayload; logoSrc: string; includeCrossLink?: boolean }
): string {
  const school = escapeHtml(state.meta.school || 'TRƯỜNG THPT');
  const examName = escapeHtml(state.meta.examName || 'KỲ THI');
  const styleTag = options.inlinePayload
    ? `<style>${STUDENT_CSS}</style>`
    : `<link rel="stylesheet" href="./style.css" />`;
  const scriptTags = options.inlinePayload
    ? `<script>window.__IPHONGTHI_DATA__ = ${JSON.stringify(options.inlinePayload).replace(/</g, '\\u003c')};</script><script>${STUDENT_JS}</script>`
    : `<script src="./script.js"></script>`;
  const crossLink = options.includeCrossLink
    ? `<div class="portal-links"><a href="./giao-vien.html">Chuyển sang trang tra cứu lịch coi thi (Giáo viên) →</a></div>`
    : '';

  return `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>HỆ THỐNG TRA CỨU PHÒNG THI - ${school}</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
    ${styleTag}
  </head>
  <body>
    <div class="app">
      <div class="header">
        <div class="logo">
          <img src="${escapeHtml(options.logoSrc)}" alt="Logo trường" />
        </div>
        <div class="title">
          <h1>HỆ THỐNG TRA CỨU PHÒNG THI</h1>
          <p id="schoolName">${school}</p>
          <p class="exam-name" id="examName">${examName}</p>
        </div>
      </div>

      <div class="search-box">
        <input id="searchInput" type="text" placeholder="Nhập số báo danh hoặc họ và tên" autocomplete="off" />
        <button id="searchBtn" type="button">Tra cứu</button>
      </div>

      <div class="hint">Gợi ý: Nhập số báo danh hoặc họ và tên học sinh (không cần dấu).</div>

      <div id="result"></div>
      <div id="floorMapWrap"></div>
      ${crossLink}
      <div class="footer">${SYSTEM_NAME}</div>
    </div>
    ${scriptTags}
  </body>
</html>
`;
}

function buildTeacherHtmlDocument(
  state: ExamState,
  options: { inlinePayload?: LookupDataPayload; logoSrc: string; includeCrossLink?: boolean }
): string {
  const school = escapeHtml(state.meta.school || 'TRƯỜNG THPT');
  const examName = escapeHtml(state.meta.examName || 'KỲ THI');
  const styleTag = options.inlinePayload
    ? `<style>${TEACHER_CSS}</style>`
    : `<link rel="stylesheet" href="./teacher.css" />`;
  const scriptTags = options.inlinePayload
    ? `<script>window.__IPHONGTHI_DATA__ = ${JSON.stringify(options.inlinePayload).replace(/</g, '\\u003c')};</script><script>${TEACHER_JS}</script>`
    : `<script src="./teacher.js"></script>`;
  const crossLink = options.includeCrossLink
    ? `<div class="portal-links"><a href="./index.html">← Quay lại trang tra cứu phòng thi (Học sinh)</a></div>`
    : '';

  return `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>TRA CỨU LỊCH COI THI - ${school}</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
    ${styleTag}
  </head>
  <body>
    <div class="app">
      <div class="header">
        <div class="logo">
          <img src="${escapeHtml(options.logoSrc)}" alt="Logo trường" />
        </div>
        <div class="title">
          <h1>TRA CỨU LỊCH COI THI</h1>
          <p id="schoolName">${school}</p>
          <p class="exam-name" id="examName">${examName}</p>
        </div>
      </div>

      <div class="search-box">
        <input id="searchInput" type="text" placeholder="Nhập tên giáo viên hoặc mã GV" autocomplete="off" />
        <button id="searchBtn" type="button">Tra cứu</button>
      </div>

      <div class="filters" style="grid-template-columns: 1fr 1fr;">
        <select id="filterDate"><option value="">Tất cả ngày thi</option></select>
        <select id="filterPeriod"><option value="">Tất cả buổi</option></select>
      </div>

      <div class="hint">Gợi ý: Nhập họ tên giáo viên (không cần dấu) hoặc lọc theo ngày, buổi. Phòng coi thi bốc thăm sát giờ thi.</div>

      <div id="result"></div>
      <div id="floorMapWrap"></div>
      ${crossLink}
      <div class="footer">${SYSTEM_NAME}</div>
    </div>
    ${scriptTags}
  </body>
</html>
`;
}

function resolvePreviewLogoSrc(state: ExamState): string {
  if (state.meta.schoolLogoDataUrl) return state.meta.schoolLogoDataUrl;
  if (typeof window !== 'undefined' && window.location?.href) {
    try {
      return new URL(DEFAULT_SCHOOL_LOGO_PATH, window.location.href).href;
    } catch {
      return DEFAULT_SCHOOL_LOGO_PATH;
    }
  }
  return DEFAULT_SCHOOL_LOGO_PATH;
}

export function buildLookupPackageFiles(state: ExamState): {
  dataPayload: LookupDataPayload;
  files: {
    'index.html': string;
    'style.css': string;
    'script.js': string;
    'giao-vien.html': string;
    'teacher.css': string;
    'teacher.js': string;
    'examData.json': string;
    'schedule.json': string;
    'data.json': string;
  };
} {
  const dataPayload = buildLookupDataPayload(state);
  return {
    dataPayload,
    files: {
      'index.html': buildStudentHtmlDocument(state, {
        logoSrc: './logo.png',
        includeCrossLink: true,
      }),
      'style.css': STUDENT_CSS,
      'script.js': STUDENT_JS,
      'giao-vien.html': buildTeacherHtmlDocument(state, {
        logoSrc: './logo.png',
        includeCrossLink: true,
      }),
      'teacher.css': TEACHER_CSS,
      'teacher.js': TEACHER_JS,
      'examData.json': JSON.stringify(dataPayload.examData, null, 2),
      'schedule.json': JSON.stringify(dataPayload.schedule, null, 2),
      'data.json': JSON.stringify(dataPayload, null, 2),
    },
  };
}

export function buildStudentPreviewHtml(state: ExamState): string {
  const payload = buildLookupDataPayload(state, { inlineFloorMapImage: true });
  return buildStudentHtmlDocument(state, {
    inlinePayload: payload,
    logoSrc: resolvePreviewLogoSrc(state),
    includeCrossLink: false,
  });
}

export function buildTeacherPreviewHtml(state: ExamState): string {
  const payload = buildLookupDataPayload(state, { inlineFloorMapImage: true });
  return buildTeacherHtmlDocument(state, {
    inlinePayload: payload,
    logoSrc: resolvePreviewLogoSrc(state),
    includeCrossLink: false,
  });
}

// Giữ tương thích tên cũ
export const buildStandalonePreviewHtml = buildStudentPreviewHtml;

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const b64 = dataUrl.slice(commaIdx + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function downloadLookupPackageZip(state: ExamState): Promise<string> {
  const { dataPayload, files } = buildLookupPackageFiles(state);
  const zip = new JSZip();

  (Object.keys(files) as Array<keyof typeof files>).forEach((name) => {
    zip.file(name, files[name]);
  });

  // Đóng gói kèm tệp sơ đồ phòng thi gốc và các ảnh trang PDF đã render (nếu có)
  if (hasActiveFloorMap(state.floorMap)) {
    if (state.floorMap?.fileDataUrl && dataPayload.floorMap?.fileRef) {
      const fmBytes = dataUrlToUint8Array(state.floorMap.fileDataUrl);
      if (fmBytes) zip.file(dataPayload.floorMap.fileRef, fmBytes);
    }
    if (state.floorMap?.pdfPageImages?.length && dataPayload.floorMap?.pdfPageFiles?.length) {
      state.floorMap.pdfPageImages.forEach((imgUrl, idx) => {
        const name = dataPayload.floorMap?.pdfPageFiles?.[idx];
        const imgBytes = dataUrlToUint8Array(imgUrl);
        if (name && imgBytes) zip.file(name, imgBytes);
      });
    }
  }

  // Đóng gói kèm logo.png (ảnh tải lên hoặc logo mặc định)
  if (state.meta.schoolLogoDataUrl) {
    const bytes = dataUrlToUint8Array(state.meta.schoolLogoDataUrl);
    if (bytes) zip.file('logo.png', bytes);
  } else {
    try {
      const resp = await fetch(DEFAULT_SCHOOL_LOGO_PATH);
      if (resp.ok) {
        const arrBuf = await resp.arrayBuffer();
        zip.file('logo.png', arrBuf);
      }
    } catch {
      // Ignore if offline or logo unavailable
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
    d.getDate()
  ).padStart(2, '0')}`;
  const filename = `iPhongThi_WebTraCuu_${stamp}.zip`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
