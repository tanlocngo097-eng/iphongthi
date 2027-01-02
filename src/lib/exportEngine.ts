import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas-pro';
import type {
  ExamMeta,
  ExamState,
  ExcelSheetDef,
  PaperSize,
  Orientation,
  Proctor,
  ReportType,
  Room,
  Student,
  SubjectRoom,
  SubjectRoomPlan,
} from '../types/exam';
import { buildRoomLayout, buildSeatFillOrder, getSeatPositionMap } from './allocation';
import {
  autoAssignShiftProctors,
  getShiftKey,
} from './proctorEngine';
import { SYSTEM_NAME, formatSessionLabel } from './storage';
import {
  buildGroupedOfficialScheduleRows,
  buildOfficialScheduleNoticeHTML,
  buildPrintableSubjectRoomHTML,
} from './subjectRooms';
import {
  compareVN,
  downloadExcel,
  downloadWord,
  escapeHtml,
  setPrintPageStyle,
  sortStudentsVN,
} from './utils';

export const REPORT_DEFS: Array<{
  id: ReportType;
  title: string;
  desc: string;
  defaultOrient: Orientation;
}> = [
  {
    id: 'room_list',
    title: '1. DS thí sinh theo phòng',
    desc: 'Mẫu niêm yết trắng đen chuẩn A4',
    defaultOrient: 'portrait',
  },
  {
    id: 'submission_form',
    title: '2. Phiếu thu bài / Ký nộp',
    desc: 'Gắn sẵn Môn thi, Mã đề, Chữ ký TS & GT',
    defaultOrient: 'landscape',
  },
  {
    id: 'seating_chart',
    title: '3. Sơ đồ chỗ ngồi (bí mật)',
    desc: 'Theo quy tắc bí mật ở Bước 6',
    defaultOrient: 'landscape',
  },
  {
    id: 'proctor_table',
    title: '4. Bảng phân công coi thi',
    desc: 'Theo buổi / ca (không gắn phòng trước)',
    defaultOrient: 'landscape',
  },
  {
    id: 'exam_schedule',
    title: '5. Lịch thi',
    desc: 'Mẫu thông báo A4 dọc (tách Khối 12 & Khối 10–11)',
    defaultOrient: 'portrait',
  },
];

function getSheetClass(paperSize: PaperSize, orientation: Orientation): string {
  return [
    'print-sheet',
    paperSize === 'A3' ? 'size-a3' : '',
    orientation === 'landscape' ? 'landscape' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function buildDocHeader(meta: ExamMeta): string {
  return `
    <div class="doc-header-grid">
      <div>
        <div class="doc-org-top">${escapeHtml(meta.department)}</div>
        <div class="doc-org-main">${escapeHtml(meta.school)}</div>
        <span class="doc-underline"></span>
      </div>
      <div>
        <div class="doc-org-main">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
        <div style="font-weight:bold; font-size:12.5px;">Độc lập - Tự do - Hạnh phúc</div>
        <span class="doc-underline" style="width:130px;"></span>
      </div>
    </div>
  `;
}

function buildSystemFooter(): string {
  return `<div class="doc-system-foot">${escapeHtml(SYSTEM_NAME)}</div>`;
}

function getFullSignerTitleText(meta: ExamMeta): string {
  return [meta.signerTitle || 'HIỆU TRƯỞNG', meta.signerSubTitle || '']
    .map((x) => x.trim())
    .filter(Boolean)
    .join(' / ');
}

function buildDualSignatureBlock(meta: ExamMeta): string {
  const mainTitle = escapeHtml(meta.signerTitle || 'HIỆU TRƯỞNG');
  const subTitle = meta.signerSubTitle?.trim()
    ? `<div class="doc-sig-title" style="font-size:12px;">${escapeHtml(meta.signerSubTitle.trim())}</div>`
    : '';
  return `
    <div class="doc-signatures">
      <div>
        <div style="font-style:italic; font-size:12px; visibility:hidden;">${escapeHtml(meta.location)}, ngày .... tháng .... năm ......</div>
        <div class="doc-sig-title">NGƯỜI LẬP BẢNG</div>
        <div class="doc-sig-note">(Ký và ghi rõ họ tên)</div>
        <div class="doc-sig-space"></div>
        <div style="font-weight:bold;">${escapeHtml(meta.preparerName || '')}</div>
      </div>
      <div>
        <div style="font-style:italic; font-size:12px;">${escapeHtml(meta.location)}, ngày .... tháng .... năm ......</div>
        <div class="doc-sig-title">${mainTitle}</div>
        ${subTitle}
        <div class="doc-sig-note">(Ký, ghi rõ họ tên và đóng dấu)</div>
        <div class="doc-sig-space"></div>
        <div style="font-weight:bold;">${escapeHtml(meta.signerName || '')}</div>
      </div>
    </div>
  `;
}

export function buildPrintableSeatingHTML(
  room: Room,
  viewDirection: 'proctor' | 'door',
  studentMap: Record<string, Student>
): string {
  const layout = room.layout;
  if (!layout || !Array.isArray(layout.seats)) {
    return '<p>Chưa có dữ liệu sơ đồ phòng thi.</p>';
  }
  const { aisles, desksPerAisle, seatsPerDesk, seats } = layout;
  const fillOrder = buildSeatFillOrder(aisles, desksPerAisle, seatsPerDesk, layout.fillOrder);
  const orderNumMap: Record<number, number> = {};
  fillOrder.forEach((seatIdx, pos) => {
    orderNumMap[seatIdx] = pos + 1;
  });

  // Luôn hiển thị góc nhìn từ dưới lớp nhìn lên bảng: BỤC GIẢNG ở trên giữa, không gắn CỬA VÀO,
  // thứ tự Dãy 1 → 2 → 3 → 4 từ trái sang phải, Bàn 1 gần bảng nhất ở trên.
  void viewDirection;
  const aisleOrder = Array.from({ length: aisles }, (_, i) => i);
  const deskOrder = Array.from({ length: desksPerAisle }, (_, i) => i);
  const seatPosOrder = Array.from({ length: seatsPerDesk }, (_, i) => i);

  const stageRow = `
    <div class="doc-stage-row centered">
      <div class="doc-stage">BỤC GIẢNG / BẢNG VIẾT</div>
    </div>
  `;

  const isCompact = aisles >= 5 || (aisles >= 4 && seatsPerDesk >= 2);
  const aislesHtml = `
    <div class="doc-aisles${isCompact ? ' compact' : ''}">
      ${aisleOrder
        .map(
          (a) => `
        <div class="doc-aisle">
          <div class="doc-aisle-title">Dãy ${a + 1}</div>
          ${deskOrder
            .map(
              (d) => `
            <div class="doc-desk">
              ${seatPosOrder
                .map((sp) => {
                  const idx = (a * desksPerAisle + d) * seatsPerDesk + sp;
                  const sid = seats[idx];
                  const st = sid ? studentMap[sid] : null;
                  if (!st) {
                    return `<div class="doc-seat empty"><div class="doc-seat-empty-text">Trống (#${orderNumMap[idx] || ''})</div></div>`;
                  }
                  const nameLen = (st.fullName || '').trim().length;
                  const nameSizeClass =
                    nameLen >= 24 ? ' name-xs' : nameLen >= 19 ? ' name-sm' : '';
                  return `
                    <div class="doc-seat split">
                      <div class="doc-seat-sbd-cell">
                        <div class="doc-seat-sbd">${escapeHtml(st.sbd)}</div>
                      </div>
                      <div class="doc-seat-info-cell">
                        <div class="doc-seat-name${nameSizeClass}">${escapeHtml(st.fullName)}</div>
                        <div class="doc-seat-class">${escapeHtml(st.className)}</div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
            )
            .join('')}
        </div>
      `
        )
        .join('')}
    </div>
  `;

  const viewLabel = '<div class="doc-view-caption">(Góc nhìn từ dưới lớp nhìn lên bảng)</div>';

  return viewLabel + stageRow + aislesHtml;
}

function getScopedRooms(state: ExamState): Room[] {
  let rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
  if (state.exportConfig.scopeRoomId !== 'ALL') {
    rooms = rooms.filter((r) => r.id === state.exportConfig.scopeRoomId);
  }
  return rooms;
}

function parseDMYTimestamp(ddmmyyyy: string): number {
  const m = String(ddmmyyyy || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return 0;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
}

function isoToDMY(iso?: string): string {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

export function getExamDatesSorted(state: ExamState): string[] {
  const set = new Set<string>();
  (state.autoSchedule || []).forEach((e) => {
    const d = (e.date || '').trim();
    if (d) set.add(d);
  });
  return [...set].sort((a, b) => parseDMYTimestamp(a) - parseDMYTimestamp(b));
}

export function getExamDateRangeLabel(state: ExamState): string {
  const dates = getExamDatesSorted(state);
  if (dates.length === 1) return dates[0];
  if (dates.length >= 2) return `${dates[0]} – ${dates[dates.length - 1]}`;
  const start = isoToDMY(state.autoScheduleConfig?.startDate);
  const end = isoToDMY(state.autoScheduleConfig?.endDate);
  if (start && end) return start === end ? start : `${start} – ${end}`;
  if (start) return start;
  return state.meta.examDate || '';
}

function lookupScheduleMeta(state: ExamState, grade: string, subject: string) {
  const entry = (state.autoSchedule || []).find(
    (e) => e.grade === grade && e.subject === subject
  );
  if (!entry) {
    return {
      date: getExamDateRangeLabel(state),
      period: '',
      timeLabel: '',
    };
  }
  return {
    date: `${entry.date}${entry.weekday ? ` (${entry.weekday})` : ''}`,
    period: entry.period,
    timeLabel:
      entry.handoutTime && entry.endTime
        ? `Phát đề ${entry.handoutTime} · Thi ${entry.startTime}–${entry.endTime} (${entry.durationMin}')`
        : `${entry.startTime} (${entry.durationMin}')`,
  };
}

function buildExcelSheetName(raw: string, used: Set<string>): string {
  const cleaned = raw.replace(/[:\\/?*[\]]/g, '').trim().slice(0, 31) || 'Sheet';
  let name = cleaned;
  let counter = 1;
  while (used.has(name)) {
    const suffix = `_${counter}`;
    name = `${cleaned.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    counter += 1;
  }
  used.add(name);
  return name;
}

function formatDepartmentLine(raw: string | undefined): string {
  return (raw || 'SỞ GIÁO DỤC VÀ ĐÀO TẠO')
    .replace(/GD\s*&\s*ĐT/gi, 'GIÁO DỤC VÀ ĐÀO TẠO')
    .toUpperCase();
}

function extractRoomNumberLabel(roomName: string, fallbackIdx: number): string {
  const m = String(roomName || '').match(/(\d+)\s*$/);
  const num = m ? Number.parseInt(m[1], 10) : fallbackIdx;
  return String(num).padStart(2, '0');
}

function buildNiemYetSheetHTML(
  meta: ExamMeta,
  roomNumberLabel: string,
  subjectLabel: string,
  list: Student[]
): string {
  const dept = formatDepartmentLine(meta.department);
  const school = (meta.school || '').toUpperCase();
  const cleanYear = (meta.schoolYear || '').replace(/\s*-\s*/g, '-').toUpperCase();
  const examLine = `${(meta.examName || 'KIỂM TRA').toUpperCase()} - NĂM HỌC ${cleanYear}`;
  const subj = (subjectLabel || '').trim().toUpperCase();

  return `
    <div class="print-sheet niemyet-sheet">
      <div class="niemyet-header">
        <div class="niemyet-col-left">
          <div class="niemyet-dept">${escapeHtml(dept)}</div>
          <div class="niemyet-school">${escapeHtml(school)}</div>
          <div class="niemyet-exam">${escapeHtml(examLine)}</div>
        </div>
        <div class="niemyet-col-right">
          <div class="niemyet-title">DANH SÁCH NIÊM YẾT</div>
          <div class="niemyet-room">Phòng số: <strong>${escapeHtml(roomNumberLabel)}</strong></div>
          <div class="niemyet-subject">Môn: ${escapeHtml(subj)}</div>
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
        <tbody>
          ${list
            .map(
              (s, idx) => `
            <tr>
              <td class="nm-center">${idx + 1}</td>
              <td class="nm-center">${escapeHtml(s.sbd)}</td>
              <td class="nm-name">${escapeHtml(s.fullName)}</td>
              <td class="nm-center">${escapeHtml(s.className)}</td>
              <td></td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      <div class="niemyet-footer-count">Danh sách có ${list.length} thí sinh dự thi</div>
    </div>
  `;
}

function buildRoomListSheets(state: ExamState): string {
  const { exportConfig: cfg, meta } = state;
  const studentMap: Record<string, Student> = {};
  state.students.forEach((s) => {
    studentMap[s.id] = s;
  });

  const scopeGrade = cfg.scopeGrade || 'ALL';
  const scopeSubject = cfg.scopeSubject || 'ALL';

  // Ưu tiên danh sách phòng đã tách độc lập theo từng MÔN -> từng KHỐI, chuẩn mẫu PDF niem-yet_chung_12.pdf
  const plans = state.subjectRoomPlans || [];
  if (plans.length > 0) {
    const sheets: string[] = [];
    plans.forEach((plan) => {
      if (scopeGrade !== 'ALL' && plan.grade !== scopeGrade) return;
      if (scopeSubject !== 'ALL' && plan.subject !== scopeSubject) return;
      plan.rooms.forEach((room) => {
        if (cfg.scopeRoomId !== 'ALL' && room.id !== cfg.scopeRoomId && room.roomName !== cfg.scopeRoomId) {
          return;
        }
        const list = room.studentIds.map((id) => studentMap[id]).filter(Boolean);
        const roomNum = String(room.roomNumber).padStart(2, '0');
        sheets.push(buildNiemYetSheetHTML(meta, roomNum, plan.subject, list));
      });
    });
    if (sheets.length > 0) return sheets.join('');
    return '<div class="export-empty">Không có danh sách phòng thi nào khớp bộ lọc Khối / Môn / Phòng đã chọn.</div>';
  }

  const rooms = getScopedRooms(state);
  if (!rooms.length) {
    return '<div class="export-empty">Chưa có phòng thi nào để xuất. Vui lòng chạy tự động ở Bước 4.</div>';
  }

  return rooms
    .map((room, rIdx) => {
      const list = room.studentIds.map((id) => studentMap[id]).filter(Boolean);
      const roomNum = extractRoomNumberLabel(room.name, rIdx + 1);
      const fallbackSubject =
        room.comboLabel || (state.compulsorySubjects || []).join(', ');
      return buildNiemYetSheetHTML(meta, roomNum, fallbackSubject, list);
    })
    .join('');
}

function buildSubmissionFormSheets(state: ExamState): string {
  const { exportConfig: cfg, meta } = state;
  const studentMap: Record<string, Student> = {};
  state.students.forEach((s) => {
    studentMap[s.id] = s;
  });

  const scopeGrade = cfg.scopeGrade || 'ALL';
  const scopeSubject = cfg.scopeSubject || 'ALL';

  // Gắn trực tiếp Môn thi, Khối và Ngày/Giờ thi vào Phiếu thu bài khi đã chia phòng theo từng môn
  const plans = state.subjectRoomPlans || [];
  if (plans.length > 0) {
    const sheets: string[] = [];
    plans.forEach((plan) => {
      if (scopeGrade !== 'ALL' && plan.grade !== scopeGrade) return;
      if (scopeSubject !== 'ALL' && plan.subject !== scopeSubject) return;
      const sch = lookupScheduleMeta(state, plan.grade, plan.subject);
      plan.rooms.forEach((room) => {
        if (cfg.scopeRoomId !== 'ALL' && room.id !== cfg.scopeRoomId && room.roomName !== cfg.scopeRoomId) {
          return;
        }
        const list = room.studentIds.map((id) => studentMap[id]).filter(Boolean);
        sheets.push(`
          <div class="${getSheetClass(cfg.paperSize, cfg.orientation)}">
            ${buildDocHeader(meta)}
            <div class="doc-title">
              <h2>DANH SÁCH THÍ SINH KÝ NỘP BÀI THI (PHIẾU THU BÀI)</h2>
              <div class="doc-sub">${escapeHtml(meta.examName)} — Năm học: ${escapeHtml(meta.schoolYear)}</div>
            </div>
            <div class="doc-meta-row">
              <div><strong>Môn thi:</strong> ${escapeHtml(plan.subject)} (Khối ${escapeHtml(plan.grade)})</div>
              <div><strong>Phòng thi:</strong> ${escapeHtml(room.roomName)}</div>
              <div><strong>Ngày thi:</strong> ${escapeHtml(sch.date)}${sch.period ? ` · ${escapeHtml(sch.period)}` : ''}</div>
              <div><strong>Sĩ số:</strong> ${list.length}</div>
            </div>
            <table class="doc-table">
              <thead>
                <tr>
                  <th style="width:36px;">STT</th>
                  <th style="width:96px;">SBD</th>
                  <th>Họ và tên</th>
                  <th style="width:86px;">Ngày sinh</th>
                  <th style="width:58px;">Lớp</th>
                  <th style="width:68px;">Mã đề</th>
                  <th style="width:72px;">Số tờ giấy thi</th>
                  <th style="width:125px;">Chữ ký thí sinh</th>
                  <th style="width:110px;">Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                ${list
                  .map(
                    (s, idx) => `
                  <tr>
                    <td class="text-center tall-row">${idx + 1}</td>
                    <td class="text-center fw-bold" style="font-family:'Courier New', monospace;">${escapeHtml(s.sbd)}</td>
                    <td>${escapeHtml(s.fullName)}</td>
                    <td class="text-center">${escapeHtml(s.dob)}</td>
                    <td class="text-center">${escapeHtml(s.className)}</td>
                    <td class="text-center"></td>
                    <td class="text-center"></td>
                    <td></td>
                    <td style="font-size:11px;">${escapeHtml(s.note || '')}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
            <div class="doc-summary-box">
              - Tổng số thí sinh theo danh sách: <strong>${list.length}</strong> &nbsp;|&nbsp; Có mặt: ........ &nbsp;|&nbsp; Vắng: ........ (SBD vắng: ....................................)<br/>
              - Tổng số bài thu: ........ bài &nbsp;|&nbsp; Tổng số tờ giấy thi: ........ tờ &nbsp;|&nbsp; Giấy nháp/ghi nhận khác: ..............................
            </div>
            <div class="doc-signatures">
              <div>
                <div class="doc-sig-title">GIÁM THỊ 1</div>
                <div class="doc-sig-note">(Ký và ghi rõ họ tên)</div>
              </div>
              <div>
                <div class="doc-sig-title">GIÁM THỊ 2</div>
                <div class="doc-sig-note">(Ký và ghi rõ họ tên)</div>
              </div>
            </div>
            ${buildSystemFooter()}
          </div>
        `);
      });
    });
    if (sheets.length > 0) return sheets.join('');
    return '<div class="export-empty">Không có phiếu thu bài nào khớp bộ lọc Khối / Môn / Phòng đã chọn.</div>';
  }

  const rooms = getScopedRooms(state);
  if (!rooms.length) {
    return '<div class="export-empty">Chưa có phòng thi nào để xuất. Vui lòng chạy tự động ở Bước 4.</div>';
  }

  return rooms
    .map((room) => {
      const list = room.studentIds.map((id) => studentMap[id]).filter(Boolean);
      return `
        <div class="${getSheetClass(cfg.paperSize, cfg.orientation)}">
          ${buildDocHeader(meta)}
          <div class="doc-title">
            <h2>DANH SÁCH THÍ SINH KÝ NỘP BÀI THI (PHIẾU THU BÀI)</h2>
            <div class="doc-sub">${escapeHtml(meta.examName)} — Năm học: ${escapeHtml(meta.schoolYear)}</div>
          </div>
          <div class="doc-meta-row">
            <div><strong>Phòng thi:</strong> ${escapeHtml(room.name)}</div>
            <div><strong>Môn thi:</strong> ..............................</div>
            <div><strong>Ngày thi:</strong> ${escapeHtml(getExamDateRangeLabel(state))}</div>
            <div><strong>Sĩ số:</strong> ${list.length}</div>
          </div>
          <table class="doc-table">
            <thead>
              <tr>
                <th style="width:36px;">STT</th>
                <th style="width:96px;">SBD</th>
                <th>Họ và tên</th>
                <th style="width:86px;">Ngày sinh</th>
                <th style="width:58px;">Lớp</th>
                <th style="width:68px;">Mã đề</th>
                <th style="width:72px;">Số tờ giấy thi</th>
                <th style="width:125px;">Chữ ký thí sinh</th>
                <th style="width:110px;">Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map(
                  (s, idx) => `
                <tr>
                  <td class="text-center tall-row">${idx + 1}</td>
                  <td class="text-center fw-bold" style="font-family:'Courier New', monospace;">${escapeHtml(s.sbd)}</td>
                  <td>${escapeHtml(s.fullName)}</td>
                  <td class="text-center">${escapeHtml(s.dob)}</td>
                  <td class="text-center">${escapeHtml(s.className)}</td>
                  <td class="text-center"></td>
                  <td class="text-center"></td>
                  <td></td>
                  <td style="font-size:11px;">${escapeHtml(s.note || '')}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
          <div class="doc-summary-box">
            - Tổng số thí sinh theo danh sách: <strong>${list.length}</strong> &nbsp;|&nbsp; Có mặt: ........ &nbsp;|&nbsp; Vắng: ........ (SBD vắng: ....................................)<br/>
            - Tổng số bài thu: ........ bài &nbsp;|&nbsp; Tổng số tờ giấy thi: ........ tờ &nbsp;|&nbsp; Giấy nháp/ghi nhận khác: ..............................
          </div>
          <div class="doc-signatures">
            <div>
              <div class="doc-sig-title">GIÁM THỊ 1</div>
              <div class="doc-sig-note">(Ký và ghi rõ họ tên)</div>
              <div class="doc-sig-space"></div>
            </div>
            <div>
              <div class="doc-sig-title">GIÁM THỊ 2</div>
              <div class="doc-sig-note">(Ký và ghi rõ họ tên)</div>
              <div class="doc-sig-space"></div>
            </div>
          </div>
          ${buildSystemFooter()}
        </div>
      `;
    })
    .join('');
}

interface SeatingChartItem {
  id: string;
  roomObj: Room;
  cleanRoomName: string;
  examDate: string;
  period: string;
  startTime: string;
  endTime: string;
  grade: string;
  subject: string;
  roomNumber: number;
  sortDateTs: number;
  sortPeriod: number;
  sortTime: string;
}

function stripRoomSuffix(name: string): string {
  return String(name || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || name;
}

function buildSeatingChartItems(
  state: ExamState,
  studentMap: Record<string, Student>
): SeatingChartItem[] {
  const { exportConfig: cfg, seatingView } = state;
  const scopeGrade = cfg.scopeGrade || 'ALL';
  const scopeSubject = cfg.scopeSubject || 'ALL';
  const plans = state.subjectRoomPlans || [];

  if (plans.length > 0) {
    const items: SeatingChartItem[] = [];
    plans.forEach((plan) => {
      if (scopeGrade !== 'ALL' && plan.grade !== scopeGrade) return;
      if (scopeSubject !== 'ALL' && plan.subject !== scopeSubject) return;
      const entry = (state.autoSchedule || []).find(
        (e) => e.grade === plan.grade && e.subject === plan.subject
      );
      const examDate = (entry?.date || '').trim() || getExamDateRangeLabel(state);
      const period = (entry?.period || '').trim();
      const startTime = (entry?.startTime || '').trim();
      const endTime = (entry?.endTime || '').trim();
      const sortDateTs = parseDMYTimestamp(entry?.date || '');
      const sortPeriod = period === 'Chiều' ? 1 : 0;
      const sortTime = startTime;

      (plan.rooms || []).forEach((rm) => {
        if ((rm.studentIds?.length || 0) === 0) return;
        if (cfg.scopeRoomId !== 'ALL' && rm.id !== cfg.scopeRoomId) return;
        const cleanRoomName = `Phòng ${String(rm.roomNumber).padStart(2, '0')}`;
        const baseRoom: Room = {
          id: rm.id,
          name: cleanRoomName,
          floor: rm.floor || 1,
          capacity: rm.capacity || 24,
          comboLabel: plan.subject,
          studentIds: rm.studentIds || [],
          layout: null,
        };
        const hasSavedLayout =
          rm.layout && Array.isArray(rm.layout.seats) && rm.layout.seats.length > 0;
        const layout = hasSavedLayout
          ? rm.layout!
          : buildRoomLayout(baseRoom, {
              aisles: seatingView.defaultAisles,
              desksPerAisle: seatingView.defaultDesksPerAisle,
              seatsPerDesk: seatingView.defaultSeatsPerDesk,
              fillOrder: seatingView.defaultFillOrder,
              avoidSameClassAdjacent: seatingView.avoidSameClassAdjacent,
              studentMap,
            });
        items.push({
          id: rm.id,
          roomObj: { ...baseRoom, layout },
          cleanRoomName,
          examDate,
          period,
          startTime,
          endTime,
          grade: plan.grade,
          subject: plan.subject,
          roomNumber: rm.roomNumber,
          sortDateTs,
          sortPeriod,
          sortTime,
        });
      });
    });

    items.sort((a, b) => {
      if (a.sortDateTs !== b.sortDateTs) return a.sortDateTs - b.sortDateTs;
      if (a.sortPeriod !== b.sortPeriod) return a.sortPeriod - b.sortPeriod;
      if (a.sortTime !== b.sortTime) return a.sortTime.localeCompare(b.sortTime);
      if (a.grade !== b.grade) return a.grade.localeCompare(b.grade);
      if (a.subject !== b.subject) return a.subject.localeCompare(b.subject, 'vi');
      return a.roomNumber - b.roomNumber;
    });
    return items;
  }

  return getScopedRooms(state).map((room, idx) => ({
    id: room.id,
    roomObj: room,
    cleanRoomName: stripRoomSuffix(room.name),
    examDate: getExamDateRangeLabel(state),
    period: room.shift || '',
    startTime: '',
    endTime: '',
    grade: '',
    subject: room.comboLabel || '',
    roomNumber: idx + 1,
    sortDateTs: 0,
    sortPeriod: 0,
    sortTime: '',
  }));
}

function formatSeatingExamMetaLine(item: SeatingChartItem): string {
  const parts: string[] = [];
  if (item.examDate) parts.push(`Ngày thi: ${item.examDate}`);
  if (item.period) parts.push(`Ca ${item.period}`);
  if (item.startTime && item.endTime) {
    parts.push(`Giờ phát đề: ${item.startTime} – Kết thúc: ${item.endTime}`);
  } else if (item.startTime) {
    parts.push(`Giờ phát đề: ${item.startTime}`);
  } else if (item.endTime) {
    parts.push(`Giờ kết thúc: ${item.endTime}`);
  }
  return parts.join(' • ');
}

function buildSeatingChartSheets(state: ExamState): string {
  const { exportConfig: cfg, meta } = state;
  const studentMap: Record<string, Student> = {};
  state.students.forEach((s) => {
    studentMap[s.id] = s;
  });

  const items = buildSeatingChartItems(state, studentMap);
  if (!items.length) {
    return '<div class="export-empty">Chưa có sơ đồ phòng thi nào. Vui lòng chạy tự động ở Bước 5 & kiểm tra sơ đồ ở Bước 6.</div>';
  }

  return items
    .map((item) => {
      const metaLine = formatSeatingExamMetaLine(item);
      const roomLabel = /^Phòng\s+/i.test(item.cleanRoomName)
        ? item.cleanRoomName.replace(/^Phòng\s+/i, 'Phòng: ')
        : `Phòng: ${String(item.roomNumber).padStart(2, '0')}`;
      const subjRaw = (item.subject || '').trim();
      const gradeRaw = (item.grade || '').trim();
      const subjectWithGrade =
        subjRaw && gradeRaw && !new RegExp(`\\b${gradeRaw}$`).test(subjRaw)
          ? `${subjRaw} ${gradeRaw}`
          : subjRaw;
      const badgeLines = subjectWithGrade
        ? `<div class="doc-seating-badge-subject">Môn: ${escapeHtml(subjectWithGrade)}</div><div class="doc-seating-badge-room">${escapeHtml(roomLabel)}</div>`
        : `<div class="doc-seating-badge-room">${escapeHtml(roomLabel)}</div>`;
      return `
      <div class="${getSheetClass(cfg.paperSize, cfg.orientation)}">
        ${buildDocHeader(meta)}
        <div class="doc-seating-title-row">
          <div class="doc-seating-title-spacer"></div>
          <div class="doc-seating-title-center">
            <h2>SƠ ĐỒ CHỖ NGỒI</h2>
            ${metaLine ? `<div class="doc-sub">${escapeHtml(metaLine)}</div>` : ''}
          </div>
          <div class="doc-seating-title-right">
            <div class="doc-seating-room-badge">${badgeLines}</div>
          </div>
        </div>
        ${buildPrintableSeatingHTML(item.roomObj, 'proctor', studentMap)}
        <div class="doc-signatures" style="margin-top:12px;">
          <div style="text-align:left; font-size:11.5px;">
            <strong>Ghi chú:</strong><br/>
            - Giám thị kiểm tra đúng vị trí ngồi &amp; SBD trước khi phát đề.
          </div>
          <div>
            <div class="doc-sig-title">GIÁM THỊ COI THI</div>
            <div class="doc-sig-note">(Ký và ghi rõ họ tên)</div>
            <div class="doc-sig-space" style="height:40px;"></div>
          </div>
        </div>
        ${buildSystemFooter()}
      </div>
    `;
    })
    .join('');
}

function formatDayMonthShort(ddmmyyyy: string): string {
  const m = String(ddmmyyyy || '').match(/^(\d{1,2})\/(\d{1,2})\/\d{4}$/);
  if (m) return `${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}`;
  return ddmmyyyy;
}

function buildProctorTableTitle(meta: ExamMeta): string {
  const rawExam = (meta.examName || '').trim().toUpperCase();
  const cleanExam = rawExam
    .replace(/^KỲ THI KIỂM TRA\s+/i, '')
    .replace(/^KIỂM TRA\s+/i, '');
  const cleanYear = (meta.schoolYear || '').replace(/\s*-\s*/g, '-').toUpperCase();
  return `BẢNG PHÂN CÔNG ĐIỀU HÀNH VÀ GIÁM THỊ COI KIỂM TRA${
    cleanExam ? ` ${cleanExam}` : ''
  }${cleanYear ? ` - NĂM HỌC ${cleanYear}` : ''}`;
}

function resolveShiftProctorPlan(state: ExamState) {
  if (state.shiftProctorPlan && state.shiftProctorPlan.dates.length > 0 && state.shiftProctorPlan.rows.length > 0) {
    return state.shiftProctorPlan;
  }
  return autoAssignShiftProctors(
    state.proctors || [],
    state.autoSchedule || [],
    state.shiftProctorConfig
  );
}

function buildProctorTableSheets(state: ExamState): string {
  const { exportConfig: cfg, meta } = state;
  const plan = resolveShiftProctorPlan(state);

  if (!plan.dates.length || !plan.rows.length) {
    return '<div class="export-empty">Chưa có bảng phân công coi thi theo buổi/ca. Vui lòng nhập danh sách GV ở Bước 1 và chạy tự động ở Bước 4.</div>';
  }

  const schoolUpper = (meta.school || '').toUpperCase();
  const titleText = buildProctorTableTitle(meta);
  const totalShiftCols = plan.dates.length * 2;

  const headerHtml = `
    <thead>
      <tr>
        <th rowspan="2" class="pp-peach" style="width:36px;">STT</th>
        <th rowspan="2" class="pp-peach" style="width:170px;">Họ tên</th>
        <th rowspan="2" class="pp-peach" style="width:76px;">Nhiệm vụ</th>
        ${plan.dates
          .map(
            (d, i) =>
              `<th colspan="2" class="${i % 2 === 0 ? 'pp-blue-a' : 'pp-blue-b'}">Ngày ${escapeHtml(
                formatDayMonthShort(d)
              )}</th>`
          )
          .join('')}
        <th rowspan="2" class="pp-peach" style="width:52px;">Số buổi</th>
      </tr>
      <tr>
        ${plan.dates
          .map((_, i) => {
            const cls = i % 2 === 0 ? 'pp-blue-a' : 'pp-blue-b';
            return `<th class="${cls}" style="width:46px;">Sáng</th><th class="${cls}" style="width:46px;">Chiều</th>`;
          })
          .join('')}
      </tr>
    </thead>
  `;

  const renderRow = (r: (typeof plan.rows)[number]) => {
    if (r.mergedTask) {
      return `
        <tr>
          <td class="pp-center">${r.stt}</td>
          <td>${escapeHtml(r.fullName)}</td>
          <td class="pp-center">${escapeHtml(r.role)}</td>
          <td colspan="${totalShiftCols}" class="pp-center">${escapeHtml(r.mergedTask)}</td>
          <td class="pp-center"></td>
        </tr>
      `;
    }
    const cells = plan.dates
      .map((d) => {
        const mMark = r.marks[getShiftKey(d, 'Sáng')] || '';
        const aMark = r.marks[getShiftKey(d, 'Chiều')] || '';
        const clsM = mMark === 'HĐ' ? 'pp-center pp-bold' : 'pp-center';
        const clsA = aMark === 'HĐ' ? 'pp-center pp-bold' : 'pp-center';
        return `<td class="${clsM}">${escapeHtml(mMark)}</td><td class="${clsA}">${escapeHtml(aMark)}</td>`;
      })
      .join('');
    return `
      <tr>
        <td class="pp-center">${r.stt}</td>
        <td>${escapeHtml(r.fullName)}</td>
        <td class="pp-center">${escapeHtml(r.role)}</td>
        ${cells}
        <td class="pp-center pp-bold">${r.totalShifts || ''}</td>
      </tr>
    `;
  };

  const renderSummaryRow = (label: string, field: 'dh' | 'coi' | 'hd') => {
    const cells = plan.dates
      .map((d) => {
        const tM = plan.totals[getShiftKey(d, 'Sáng')]?.[field] ?? 0;
        const tA = plan.totals[getShiftKey(d, 'Chiều')]?.[field] ?? 0;
        return `<td class="pp-center">${tM || ''}</td><td class="pp-center">${tA || ''}</td>`;
      })
      .join('');
    return `
      <tr class="pp-summary">
        <td></td>
        <td colspan="2">${escapeHtml(label)}</td>
        ${cells}
        <td></td>
      </tr>
    `;
  };

  // Chia trang ~26 dòng / trang A4 ngang để khớp đúng bố cục PDF 3 trang đính kèm
  const pageSize = 26;
  const chunks: Array<typeof plan.rows> = [];
  for (let i = 0; i < plan.rows.length; i += pageSize) {
    chunks.push(plan.rows.slice(i, i + pageSize));
  }

  return chunks
    .map((chunk, cIdx) => {
      const isFirst = cIdx === 0;
      const isLast = cIdx === chunks.length - 1;
      return `
        <div class="${getSheetClass(cfg.paperSize, cfg.orientation)} proctor-pdf-sheet">
          ${
            isFirst
              ? `
                <div class="proctor-pdf-school"><span>${escapeHtml(schoolUpper)}</span></div>
                <div class="proctor-pdf-title">${escapeHtml(titleText)}</div>
              `
              : ''
          }
          <table class="proctor-pdf-table">
            ${headerHtml}
            <tbody>
              ${chunk.map(renderRow).join('')}
              ${
                isLast
                  ? renderSummaryRow('Số Phó CT điều hành', 'dh') +
                    renderSummaryRow('Số giám thị coi', 'coi') +
                    renderSummaryRow('Số giám thị HĐ', 'hd')
                  : ''
              }
            </tbody>
          </table>
          ${
            isLast
              ? `
                <div class="proctor-pdf-sig">
                  <div class="proctor-pdf-sig-box">
                    <div class="proctor-pdf-sig-title">Người lập bảng</div>
                    <div class="proctor-pdf-sig-space"></div>
                    <div class="proctor-pdf-sig-name">${escapeHtml(meta.preparerName || '')}</div>
                  </div>
                </div>
              `
              : ''
          }
        </div>
      `;
    })
    .join('');
}

function buildExamScheduleSheets(state: ExamState): string {
  const { exportConfig: cfg, meta } = state;
  const entries = state.autoSchedule || [];
  if (entries.length === 0) {
    const sessions = state.proctorConfig.sessions || [];
    if (sessions.length === 0) {
      return '<div class="export-empty">Chưa có lịch thi nào để xuất. Vui lòng chạy tự động ở Bước 4.</div>';
    }
    return `
      <div class="${getSheetClass(cfg.paperSize, cfg.orientation)}">
        ${buildDocHeader(meta)}
        <div class="doc-title">
          <h2>LỊCH THI CHI TIẾT</h2>
          <div class="doc-sub">${escapeHtml(meta.examName)} — Năm học: ${escapeHtml(meta.schoolYear)}</div>
        </div>
        <table class="doc-table">
          <thead>
            <tr>
              <th style="width:42px;">STT</th>
              <th style="width:110px;">Ngày thi</th>
              <th style="width:70px;">Buổi</th>
              <th style="width:70px;">Ca</th>
              <th>Môn thi</th>
              <th style="width:90px;">Bắt đầu</th>
              <th style="width:90px;">Thời gian</th>
            </tr>
          </thead>
          <tbody>
            ${sessions
              .map(
                (s, idx) => `
              <tr>
                <td class="text-center">${idx + 1}</td>
                <td class="text-center">${escapeHtml(s.examDate || getExamDateRangeLabel(state))}</td>
                <td class="text-center">${escapeHtml(s.period || 'Sáng')}</td>
                <td class="text-center">${escapeHtml(s.slotLabel || `Ca ${idx + 1}`)}</td>
                <td class="fw-bold">${escapeHtml(s.subject || s.name)}</td>
                <td class="text-center">${escapeHtml(s.startTime || '')}</td>
                <td class="text-center">${escapeHtml(s.durationMin || '')} phút</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
        ${buildDualSignatureBlock(meta)}
        ${buildSystemFooter()}
      </div>
    `;
  }

  return `
    <div class="${getSheetClass(cfg.paperSize, cfg.orientation)} sched-doc-sheet">
      ${buildOfficialScheduleNoticeHTML(meta, entries)}
    </div>
  `;
}

export function buildReportHTML(state: ExamState): string {
  switch (state.exportConfig.reportType) {
    case 'room_list':
      return buildRoomListSheets(state);
    case 'submission_form':
      return buildSubmissionFormSheets(state);
    case 'seating_chart':
      return buildSeatingChartSheets(state);
    case 'proctor_table':
      return buildProctorTableSheets(state);
    case 'exam_schedule':
      return buildExamScheduleSheets(state);
    default:
      return buildRoomListSheets(state);
  }
}

function getReportFilename(type: ReportType, ext: string): string {
  const map: Record<ReportType, string> = {
    room_list: `iPhongThi_Danh_Sach_Niem_Yet.${ext}`,
    submission_form: `iPhongThi_Phieu_Thu_Bai.${ext}`,
    seating_chart: `iPhongThi_So_Do_Cho_Ngoi.${ext}`,
    proctor_table: `iPhongThi_Phan_Cong_Giam_Thi.${ext}`,
    exam_schedule: `iPhongThi_Lich_Thi.${ext}`,
  };
  return map[type] || `iPhongThi_Bieu_Mau.${ext}`;
}

export function exportReportWord(state: ExamState): string {
  const html = buildReportHTML(state);
  const filename = getReportFilename(state.exportConfig.reportType, 'doc');
  downloadWord(html, filename, {
    paperSize: state.exportConfig.paperSize,
    orientation: state.exportConfig.orientation,
  });
  return filename;
}

export function exportReportExcel(state: ExamState): string {
  const type = state.exportConfig.reportType;
  const meta = state.meta;
  const studentMap: Record<string, Student> = {};
  state.students.forEach((s) => {
    studentMap[s.id] = s;
  });

  const sheets: ExcelSheetDef[] = [];

  if (type === 'room_list' || type === 'submission_form') {
    const usedSheetNames = new Set<string>();
    const plans = state.subjectRoomPlans || [];
    const scopeGrade = state.exportConfig.scopeGrade || 'ALL';
    const scopeSubject = state.exportConfig.scopeSubject || 'ALL';
    if (plans.length > 0) {
      plans.forEach((plan) => {
        if (scopeGrade !== 'ALL' && plan.grade !== scopeGrade) return;
        if (scopeSubject !== 'ALL' && plan.subject !== scopeSubject) return;
        const sch = lookupScheduleMeta(state, plan.grade, plan.subject);
        plan.rooms.forEach((room) => {
          if (
            state.exportConfig.scopeRoomId !== 'ALL' &&
            room.id !== state.exportConfig.scopeRoomId &&
            room.roomName !== state.exportConfig.scopeRoomId
          ) {
            return;
          }
          const rows: ExcelSheetDef['rows'] = [
            [meta.department, '', '', '', meta.school],
            [
              type === 'room_list'
                ? 'DANH SÁCH THÍ SINH PHÒNG THI'
                : 'PHIẾU THU BÀI / KÝ NỘP BÀI',
            ],
            [`${meta.examName} - Năm học: ${meta.schoolYear} - Ngày thi: ${sch.date}`],
            [
              `Môn thi: ${plan.subject} (Khối ${plan.grade})`,
              '',
              `Phòng thi: ${room.roomName}`,
              '',
              `Sĩ số: ${room.studentIds.length}`,
            ],
            sch.timeLabel ? [`Buổi: ${sch.period} - ${sch.timeLabel}`] : [],
          ];
          if (type === 'room_list') {
            const roomNum = String(room.roomNumber).padStart(2, '0');
            const nmRows: ExcelSheetDef['rows'] = [
              [formatDepartmentLine(meta.department), '', '', 'DANH SÁCH NIÊM YẾT'],
              [meta.school.toUpperCase(), '', '', `Phòng số: ${roomNum}`],
              [`${meta.examName.toUpperCase()} - NĂM HỌC ${meta.schoolYear.toUpperCase()}`, '', '', `Môn: ${plan.subject.toUpperCase()}`],
              [],
              ['STT', 'SBD', 'Họ và tên thí sinh', 'Lớp', 'Ghi chú'],
            ];
            room.studentIds.forEach((sid, idx) => {
              const s = studentMap[sid];
              if (!s) return;
              nmRows.push([idx + 1, s.sbd, s.fullName.toUpperCase(), s.className, '']);
            });
            nmRows.push([]);
            nmRows.push([`Danh sách có ${room.studentIds.length} thí sinh dự thi`]);
            const tabName = buildExcelSheetName(
              `${plan.subject.slice(0, 12)}_K${plan.grade}_P${roomNum}`,
              usedSheetNames
            );
            sheets.push({ name: tabName, rows: nmRows, colWidths: [6, 12, 30, 10, 20] });
          } else {
            rows.push([
              'STT',
              'SBD',
              'Họ và tên',
              'Ngày sinh',
              'Lớp',
              'Mã đề',
              'Số tờ',
              'Chữ ký thí sinh',
              'Ghi chú',
            ]);
            room.studentIds.forEach((sid, idx) => {
              const s = studentMap[sid];
              if (!s) return;
              rows.push([
                idx + 1,
                s.sbd,
                s.fullName,
                s.dob,
                s.className,
                '',
                '',
                '',
                s.note || '',
              ]);
            });
            rows.push([]);
            rows.push(['', 'GIÁM THỊ 1', '', '', '', '', '', 'GIÁM THỊ 2']);
            rows.push([]);
            rows.push([SYSTEM_NAME]);
            const tabName = buildExcelSheetName(
              `${plan.subject.slice(0, 12)}_K${plan.grade}_P${String(room.roomNumber).padStart(2, '0')}`,
              usedSheetNames
            );
            sheets.push({
              name: tabName,
              rows,
              colWidths: [6, 12, 24, 13, 8, 10, 9, 18, 18],
            });
          }
        });
      });
    } else {
      const rooms = getScopedRooms(state);
      if (!rooms.length) throw new Error('Chưa có phòng thi nào để xuất Excel.');
      rooms.forEach((room) => {
        const rows: ExcelSheetDef['rows'] = [
          [meta.department, '', '', '', meta.school],
          [
            type === 'room_list'
              ? 'DANH SÁCH THÍ SINH DỰ THI'
              : 'PHIẾU THU BÀI / KÝ NỘP BÀI',
          ],
          [`${meta.examName} - Năm học: ${meta.schoolYear} - Ngày thi: ${getExamDateRangeLabel(state)}`],
          [`Phòng thi: ${room.name}`, '', `Sĩ số: ${room.studentIds.length}`],
          [],
        ];
        if (type === 'room_list') {
          const roomNum = extractRoomNumberLabel(room.name, 1);
          const fallbackSubj = (room.comboLabel || (state.compulsorySubjects || []).join(', ')).toUpperCase();
          const nmRows: ExcelSheetDef['rows'] = [
            [formatDepartmentLine(meta.department), '', '', 'DANH SÁCH NIÊM YẾT'],
            [meta.school.toUpperCase(), '', '', `Phòng số: ${roomNum}`],
            [`${meta.examName.toUpperCase()} - NĂM HỌC ${meta.schoolYear.toUpperCase()}`, '', '', `Môn: ${fallbackSubj}`],
            [],
            ['STT', 'SBD', 'Họ và tên thí sinh', 'Lớp', 'Ghi chú'],
          ];
          room.studentIds.forEach((sid, idx) => {
            const s = studentMap[sid];
            if (!s) return;
            nmRows.push([idx + 1, s.sbd, s.fullName.toUpperCase(), s.className, '']);
          });
          nmRows.push([]);
          nmRows.push([`Danh sách có ${room.studentIds.length} thí sinh dự thi`]);
          sheets.push({
            name: buildExcelSheetName(room.name, usedSheetNames),
            rows: nmRows,
            colWidths: [6, 12, 30, 10, 20],
          });
        } else {
          rows.push([
            'STT',
            'SBD',
            'Họ và tên',
            'Ngày sinh',
            'Lớp',
            'Mã đề',
            'Số tờ',
            'Chữ ký thí sinh',
            'Ghi chú',
          ]);
          room.studentIds.forEach((sid, idx) => {
            const s = studentMap[sid];
            if (!s) return;
            rows.push([
              idx + 1,
              s.sbd,
              s.fullName,
              s.dob,
              s.className,
              '',
              '',
              '',
              s.note || '',
            ]);
          });
          rows.push([]);
          rows.push(['', 'GIÁM THỊ 1', '', '', '', '', '', 'GIÁM THỊ 2']);
          rows.push([]);
          rows.push([SYSTEM_NAME]);
          sheets.push({
            name: buildExcelSheetName(room.name, usedSheetNames),
            rows,
            colWidths: [6, 14, 24, 13, 8, 10, 9, 18, 18],
          });
        }
      });
    }
  } else if (type === 'proctor_table') {
    const plan = resolveShiftProctorPlan(state);
    if (!plan.dates.length || !plan.rows.length) {
      throw new Error('Chưa có bảng phân công coi thi theo buổi/ca để xuất Excel.');
    }
    const headerRow1: (string | number)[] = ['STT', 'Họ tên', 'Nhiệm vụ'];
    const headerRow2: (string | number)[] = ['', '', ''];
    const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [
      { s: { r: 3, c: 0 }, e: { r: 4, c: 0 } },
      { s: { r: 3, c: 1 }, e: { r: 4, c: 1 } },
      { s: { r: 3, c: 2 }, e: { r: 4, c: 2 } },
    ];
    plan.dates.forEach((d, idx) => {
      const startCol = 3 + idx * 2;
      headerRow1.push(`Ngày ${formatDayMonthShort(d)}`, '');
      headerRow2.push('Sáng', 'Chiều');
      merges.push({ s: { r: 3, c: startCol }, e: { r: 3, c: startCol + 1 } });
    });
    const lastCol = 3 + plan.dates.length * 2;
    headerRow1.push('Số buổi');
    headerRow2.push('');
    merges.push({ s: { r: 3, c: lastCol }, e: { r: 4, c: lastCol } });

    const rows1: ExcelSheetDef['rows'] = [
      [(meta.school || '').toUpperCase()],
      [buildProctorTableTitle(meta)],
      [],
      headerRow1,
      headerRow2,
    ];

    plan.rows.forEach((r) => {
      const rowIdx = rows1.length;
      if (r.mergedTask) {
        const arr: (string | number)[] = [r.stt, r.fullName, r.role, r.mergedTask];
        for (let k = 1; k < plan.dates.length * 2; k += 1) arr.push('');
        arr.push('');
        rows1.push(arr);
        merges.push({ s: { r: rowIdx, c: 3 }, e: { r: rowIdx, c: lastCol - 1 } });
      } else {
        const arr: (string | number)[] = [r.stt, r.fullName, r.role];
        plan.dates.forEach((d) => {
          arr.push(r.marks[getShiftKey(d, 'Sáng')] || '');
          arr.push(r.marks[getShiftKey(d, 'Chiều')] || '');
        });
        arr.push(r.totalShifts || '');
        rows1.push(arr);
      }
    });

    const pushSummary = (label: string, field: 'dh' | 'coi' | 'hd') => {
      const arr: (string | number)[] = ['', label, ''];
      plan.dates.forEach((d) => {
        arr.push(plan.totals[getShiftKey(d, 'Sáng')]?.[field] || '');
        arr.push(plan.totals[getShiftKey(d, 'Chiều')]?.[field] || '');
      });
      arr.push('');
      rows1.push(arr);
    };
    pushSummary('Số Phó CT điều hành', 'dh');
    pushSummary('Số giám thị coi', 'coi');
    pushSummary('Số giám thị HĐ', 'hd');
    rows1.push([]);
    const sigRow1: (string | number)[] = Array(lastCol + 1).fill('');
    sigRow1[Math.max(0, lastCol - 2)] = 'Người lập bảng';
    rows1.push(sigRow1);
    rows1.push([]);
    const sigRow2: (string | number)[] = Array(lastCol + 1).fill('');
    sigRow2[Math.max(0, lastCol - 2)] = meta.preparerName || '';
    rows1.push(sigRow2);

    sheets.push({
      name: 'PhanCongCoiThi',
      rows: rows1,
      colWidths: [6, 26, 12, ...Array(plan.dates.length * 2).fill(9), 10],
      merges,
    });
  } else if (type === 'exam_schedule') {
    const entries = state.autoSchedule || [];
    if (!entries.length && !state.proctorConfig.sessions.length) {
      throw new Error('Chưa có lịch thi nào để xuất Excel.');
    }
    const rows: ExcelSheetDef['rows'] = [
      [formatDepartmentLine(meta.department), '', '', '', 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM'],
      [meta.school.toUpperCase(), '', '', '', 'Độc lập - Tự do - Hạnh phúc'],
      [],
      ['THÔNG BÁO'],
      [`Về việc Lịch ${meta.examName} năm học ${(meta.schoolYear || '').replace(/\s*[-–—]\s*/g, '-').trim()}`],
      [],
    ];

    if (entries.length) {
      const g12Rows = buildGroupedOfficialScheduleRows(
        entries.filter((e) => e.grade === '12'),
        { includeGradeSuffix: false }
      );
      const g1011Rows = buildGroupedOfficialScheduleRows(
        entries.filter((e) => e.grade === '10' || e.grade === '11'),
        { includeGradeSuffix: true }
      );
      const show1011Note = g1011Rows.some(
        (r) => r.note && r.note.toLowerCase() !== 'đề trường'
      );

      let secIdx = 1;
      if (g12Rows.length > 0) {
        rows.push([`${secIdx}. Lịch kiểm tra Khối 12`]);
        rows.push([
          'Ngày/Thứ',
          'Buổi',
          'Môn kiểm tra',
          'Thời gian làm bài',
          'Giờ phát đề',
          'Giờ bắt đầu làm bài',
          'Giờ thu bài',
          'Ghi chú',
        ]);
        g12Rows.forEach((r) => {
          rows.push([
            `${r.date}${r.weekday ? ` (${r.weekday})` : ''}`,
            r.period,
            r.subjectLabel,
            `${r.durationMin} phút`,
            r.handoutTime,
            r.startTime,
            r.endTime,
            r.note,
          ]);
        });
        rows.push([]);
        secIdx += 1;
      }

      if (g1011Rows.length > 0) {
        rows.push([
          `${secIdx}. Lịch kiểm tra Khối 10 và Khối 11${show1011Note ? '' : ' (Đề trường)'}`,
        ]);
        rows.push(
          show1011Note
            ? [
                'Ngày/Thứ',
                'Buổi',
                'Môn kiểm tra',
                'Thời gian làm bài',
                'Giờ phát đề',
                'Giờ bắt đầu làm bài',
                'Giờ thu bài',
                'Ghi chú',
              ]
            : [
                'Ngày/Thứ',
                'Buổi',
                'Môn kiểm tra',
                'Thời gian làm bài',
                'Giờ phát đề',
                'Giờ bắt đầu làm bài',
                'Giờ thu bài',
              ]
        );
        g1011Rows.forEach((r) => {
          const baseRow = [
            `${r.date}${r.weekday ? ` (${r.weekday})` : ''}`,
            r.period,
            r.subjectLabel,
            `${r.durationMin} phút`,
            r.handoutTime,
            r.startTime,
            r.endTime,
          ];
          rows.push(show1011Note ? [...baseRow, r.note] : baseRow);
        });
      }
    } else {
      rows.push(['STT', 'Ngày thi', 'Buổi', 'Ca', 'Môn thi', 'Bắt đầu', 'Thời gian (phút)']);
      state.proctorConfig.sessions.forEach((s, idx) => {
        rows.push([
          idx + 1,
          s.examDate || getExamDateRangeLabel(state),
          s.period || 'Sáng',
          s.slotLabel || `Ca ${idx + 1}`,
          s.subject || s.name,
          s.startTime || '',
          s.durationMin || '',
        ]);
      });
    }

    rows.push([]);
    rows.push(['Nơi nhận:', '', '', '', '', getFullSignerTitleText(meta)]);
    rows.push(['- Học sinh, CMHS;']);
    rows.push(['- GV, NV toàn trường;']);
    rows.push(['- Lưu: VT', '', '', '', '', meta.signerName || '']);
    sheets.push({
      name: 'LichThi',
      rows,
      colWidths: entries.length ? [22, 9, 24, 16, 12, 16, 12, 15] : [6, 13, 8, 9, 24, 12, 16],
    });
  } else {
    const items = buildSeatingChartItems(state, studentMap);
    if (!items.length) throw new Error('Chưa có sơ đồ phòng thi để xuất Excel.');
    const usedSeatingSheetNames = new Set<string>();
    items.forEach((item) => {
      const posMap = getSeatPositionMap(item.roomObj);
      const roomLabel = /^Phòng\s+/i.test(item.cleanRoomName)
        ? item.cleanRoomName.replace(/^Phòng\s+/i, 'Phòng: ')
        : `Phòng: ${String(item.roomNumber).padStart(2, '0')}`;
      const subjRaw = (item.subject || '').trim();
      const gradeRaw = (item.grade || '').trim();
      const subjectWithGrade =
        subjRaw && gradeRaw && !new RegExp(`\\b${gradeRaw}$`).test(subjRaw)
          ? `${subjRaw} ${gradeRaw}`
          : subjRaw;
      const rows: ExcelSheetDef['rows'] = [
        ['SƠ ĐỒ CHỖ NGỒI', '', '', '', subjectWithGrade ? `Môn: ${subjectWithGrade} - ${roomLabel}` : roomLabel],
        [formatSeatingExamMetaLine(item)],
        [],
        ['STT', 'SBD', 'Họ và tên', 'Lớp', 'Vị trí ngồi'],
      ];
      item.roomObj.studentIds.forEach((sid, idx) => {
        const s = studentMap[sid];
        if (!s) return;
        rows.push([idx + 1, s.sbd, s.fullName, s.className, posMap[sid] || '']);
      });
      rows.push([]);
      rows.push(['Ghi chú: Giám thị kiểm tra đúng vị trí ngồi & SBD trước khi phát đề.', '', '', '', 'GIÁM THỊ COI THI']);
      rows.push([]);
      rows.push([SYSTEM_NAME]);
      const rawTab = item.subject
        ? `${item.subject.slice(0, 12)}_K${item.grade}_P${String(item.roomNumber).padStart(2, '0')}`
        : item.cleanRoomName;
      sheets.push({
        name: buildExcelSheetName(rawTab, usedSeatingSheetNames),
        rows,
        colWidths: [6, 14, 24, 8, 26],
      });
    });
  }

  const filename = getReportFilename(type, 'xlsx');
  downloadExcel(sheets, filename);
  return filename;
}

/**
 * Xuất PDF (.pdf) trực tiếp hoàn toàn offline trên trình duyệt bằng html2canvas-pro + jsPDF.
 * - Mỗi `.print-sheet` (mỗi phòng / mỗi lớp) tự động ngắt sang trang PDF riêng.
 * - Nếu 1 sheet dài hơn 1 trang giấy thì tự cắt sang trang tiếp theo với lề gọn gàng.
 * - Dùng font tiếng Việt đầy đủ dấu + màu hex chuẩn.
 */
export async function exportReportPDF(state: ExamState): Promise<string> {
  const { paperSize, orientation, reportType } = state.exportConfig;
  const html = buildReportHTML(state);
  const filename = getReportFilename(reportType, 'pdf');

  if (html.includes('class="export-empty"')) {
    throw new Error('Chưa có dữ liệu biểu mẫu để xuất PDF.');
  }

  const pageWidthMm =
    paperSize === 'A3'
      ? orientation === 'landscape'
        ? 420
        : 297
      : orientation === 'landscape'
        ? 297
        : 210;
  const pageHeightMm =
    paperSize === 'A3'
      ? orientation === 'landscape'
        ? 297
        : 420
      : orientation === 'landscape'
        ? 210
        : 297;

  const marginMm = 8;
  const contentWidthMm = pageWidthMm - marginMm * 2;
  const contentHeightMm = pageHeightMm - marginMm * 2;

  const container = document.createElement('div');
  container.className = 'pdf-render-sandbox';
  container.style.position = 'fixed';
  container.style.left = '-100000px';
  container.style.top = '0';
  container.style.width = `${pageWidthMm}mm`;
  container.style.background = '#ffffff';
  container.style.color = '#000000';
  container.style.zIndex = '-1';
  container.innerHTML = html;

  container.querySelectorAll<HTMLElement>('.print-sheet').forEach((sheet) => {
    sheet.style.margin = '0';
    sheet.style.border = 'none';
    sheet.style.boxShadow = 'none';
    sheet.style.maxWidth = 'none';
    sheet.style.width = `${pageWidthMm}mm`;
    sheet.style.minHeight = 'auto';
    sheet.style.padding = sheet.classList.contains('niemyet-sheet')
      ? '7mm 11mm'
      : sheet.classList.contains('proctor-pdf-sheet')
        ? '8mm 10mm'
        : `${marginMm}mm`;
    sheet.style.background = '#ffffff';
    sheet.style.overflow = 'visible';
  });

  document.body.appendChild(container);

  try {
    const sheets = Array.from(container.querySelectorAll<HTMLElement>('.print-sheet'));
    if (!sheets.length) {
      throw new Error('Không tìm thấy trang biểu mẫu để xuất PDF.');
    }

    const pdf = new jsPDF({
      orientation: orientation === 'landscape' ? 'landscape' : 'portrait',
      unit: 'mm',
      format: paperSize.toLowerCase(),
      compress: true,
    });

    let hasAddedPage = false;

    for (const sheet of sheets) {
      const canvas = await html2canvas(sheet, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });

      const imgWidthMm = pageWidthMm;
      const imgHeightMm = (canvas.height * imgWidthMm) / canvas.width;

      // Trường hợp thường: 1 phòng/lớp nằm gọn trong 1 trang PDF (hoặc co nhẹ nếu vượt < 6%)
      if (imgHeightMm <= pageHeightMm * 1.06) {
        if (hasAddedPage) pdf.addPage();
        hasAddedPage = true;
        const fitRatio = imgHeightMm > pageHeightMm ? pageHeightMm / imgHeightMm : 1;
        const drawW = imgWidthMm * fitRatio;
        const drawH = imgHeightMm * fitRatio;
        const offsetX = (pageWidthMm - drawW) / 2;
        const imgData = canvas.toDataURL('image/jpeg', 0.95);
        pdf.addImage(imgData, 'JPEG', offsetX, 0, drawW, drawH);
      } else {
        // Trường hợp bảng rất dài: cắt thành nhiều trang giữ nguyên chiều rộng & lề
        const pageSlicePx = Math.floor((canvas.width * contentHeightMm) / contentWidthMm);
        let yPx = 0;
        while (yPx < canvas.height) {
          const sliceHeightPx = Math.min(pageSlicePx, canvas.height - yPx);
          const sliceCanvas = document.createElement('canvas');
          sliceCanvas.width = canvas.width;
          sliceCanvas.height = sliceHeightPx;
          const ctx = sliceCanvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
            ctx.drawImage(
              canvas,
              0,
              yPx,
              canvas.width,
              sliceHeightPx,
              0,
              0,
              canvas.width,
              sliceHeightPx
            );
          }
          const sliceHeightMm = (sliceHeightPx * contentWidthMm) / canvas.width;
          if (hasAddedPage) pdf.addPage();
          hasAddedPage = true;
          pdf.addImage(
            sliceCanvas.toDataURL('image/jpeg', 0.95),
            'JPEG',
            marginMm,
            marginMm,
            contentWidthMm,
            sliceHeightMm
          );
          yPx += sliceHeightPx;
        }
      }
    }

    pdf.save(filename);
    return filename;
  } finally {
    container.remove();
  }
}

export function triggerNativePrint(state: ExamState): void {
  setPrintPageStyle(state.exportConfig.paperSize, state.exportConfig.orientation);
  const printArea = document.getElementById('print-area');
  if (!printArea) return;
  printArea.innerHTML = buildReportHTML(state);
  setTimeout(() => window.print(), 90);
}

/**
 * Xuất PDF (.pdf) danh sách niêm yết theo phòng / cả môn / cả khối (A4 dọc, hoàn toàn offline).
 */
export async function exportSubjectRoomsPDF(
  meta: ExamMeta,
  items: Array<{ plan: SubjectRoomPlan; rooms: SubjectRoom[] }>,
  students: Student[],
  filename: string
): Promise<string> {
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const sheetsHtml = items
    .flatMap(({ plan, rooms }) =>
      rooms.map((room) => buildPrintableSubjectRoomHTML(meta, plan, room, studentMap))
    )
    .join('');

  if (!sheetsHtml.trim()) {
    throw new Error('Không có phòng thi nào để xuất PDF.');
  }

  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const marginMm = 8;
  const contentWidthMm = pageWidthMm - marginMm * 2;
  const contentHeightMm = pageHeightMm - marginMm * 2;

  const container = document.createElement('div');
  container.className = 'pdf-render-sandbox';
  container.style.position = 'fixed';
  container.style.left = '-100000px';
  container.style.top = '0';
  container.style.width = `${pageWidthMm}mm`;
  container.style.background = '#ffffff';
  container.style.color = '#000000';
  container.style.zIndex = '-1';
  container.innerHTML = sheetsHtml;

  container.querySelectorAll<HTMLElement>('.print-sheet').forEach((sheet) => {
    sheet.style.margin = '0';
    sheet.style.border = 'none';
    sheet.style.boxShadow = 'none';
    sheet.style.maxWidth = 'none';
    sheet.style.width = `${pageWidthMm}mm`;
    sheet.style.minHeight = 'auto';
    sheet.style.padding = '7mm 11mm';
    sheet.style.background = '#ffffff';
    sheet.style.overflow = 'visible';
  });

  document.body.appendChild(container);

  try {
    const sheets = Array.from(container.querySelectorAll<HTMLElement>('.print-sheet'));
    if (!sheets.length) {
      throw new Error('Không tìm thấy trang danh sách niêm yết để xuất PDF.');
    }

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    let hasAddedPage = false;
    for (const sheet of sheets) {
      const canvas = await html2canvas(sheet, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });

      const imgWidthMm = pageWidthMm;
      const imgHeightMm = (canvas.height * imgWidthMm) / canvas.width;

      if (imgHeightMm <= pageHeightMm * 1.06) {
        if (hasAddedPage) pdf.addPage();
        hasAddedPage = true;
        const fitRatio = imgHeightMm > pageHeightMm ? pageHeightMm / imgHeightMm : 1;
        const drawW = imgWidthMm * fitRatio;
        const drawH = imgHeightMm * fitRatio;
        const offsetX = (pageWidthMm - drawW) / 2;
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', offsetX, 0, drawW, drawH);
      } else {
        const pageSlicePx = Math.floor((canvas.width * contentHeightMm) / contentWidthMm);
        let yPx = 0;
        while (yPx < canvas.height) {
          const sliceHeightPx = Math.min(pageSlicePx, canvas.height - yPx);
          const sliceCanvas = document.createElement('canvas');
          sliceCanvas.width = canvas.width;
          sliceCanvas.height = sliceHeightPx;
          const ctx = sliceCanvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
            ctx.drawImage(
              canvas,
              0,
              yPx,
              canvas.width,
              sliceHeightPx,
              0,
              0,
              canvas.width,
              sliceHeightPx
            );
          }
          const sliceHeightMm = (sliceHeightPx * contentWidthMm) / canvas.width;
          if (hasAddedPage) pdf.addPage();
          hasAddedPage = true;
          pdf.addImage(
            sliceCanvas.toDataURL('image/jpeg', 0.95),
            'JPEG',
            marginMm,
            marginMm,
            contentWidthMm,
            sliceHeightMm
          );
          yPx += sliceHeightPx;
        }
      }
    }

    pdf.save(filename);
    return filename;
  } finally {
    container.remove();
  }
}
