/* ============================================================
   MODULE 5: XUẤT BIỂU MẪU IN ẤN CHUẨN (PDF / WORD / EXCEL)
   - Tùy chỉnh tiêu đề Sở GD&ĐT, Trường, Kỳ thi, Năm học, Ngày thi
   - 5 mẫu chuẩn khổ A4/A3:
     1. Danh sách thí sinh theo phòng thi (dán trước cửa)
     2. Phiếu thu bài / Ký nộp bài (Mã đề, Số tờ, Chữ ký TS & GT1/GT2)
     3. Danh sách thông báo theo lớp (kèm nút copy tin nhắn Zalo GVCN)
     4. Sơ đồ chỗ ngồi từng phòng (đúng góc nhìn đã chọn ở Bước 3)
     5. Bảng phân công coi thi của giáo viên
   - Lưu / Tải dữ liệu file JSON (kết nối website tra cứu giai đoạn 2)
   ============================================================ */

window.ExamApp = window.ExamApp || {};

window.ExamApp.module5 = (function () {
  const U = window.ExamApp.utils;
  const Store = window.ExamApp.storage;
  const M3 = window.ExamApp.module3;
  const M4 = window.ExamApp.module4;

  const REPORT_DEFS = [
    { id: 'room_list', title: '1. DS thí sinh theo phòng', desc: 'Dán trước cửa phòng thi', defaultOrient: 'portrait' },
    { id: 'submission_form', title: '2. Phiếu thu bài / Ký nộp', desc: 'Có Mã đề, Số tờ, Chữ ký TS & GT', defaultOrient: 'landscape' },
    { id: 'class_notice', title: '3. Thông báo theo từng lớp', desc: 'GVCN gửi nhóm Zalo học sinh', defaultOrient: 'portrait' },
    { id: 'seating_chart', title: '4. Sơ đồ chỗ ngồi từng phòng', desc: 'Theo góc nhìn đã chọn ở Bước 3', defaultOrient: 'landscape' },
    { id: 'proctor_table', title: '5. Bảng phân công coi thi', desc: 'Lịch coi thi & thống kê số ca GV', defaultOrient: 'landscape' },
  ];

  function buildDocHeader(meta) {
    return `
      <div class="doc-header-grid">
        <div>
          <div class="doc-org-top">${U.escapeHtml(meta.department)}</div>
          <div class="doc-org-main">${U.escapeHtml(meta.school)}</div>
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

  function getSheetClass(cfg) {
    return [
      'print-sheet',
      cfg.paperSize === 'A3' ? 'size-a3' : '',
      cfg.orientation === 'landscape' ? 'landscape' : '',
    ].filter(Boolean).join(' ');
  }

  function buildSystemFooter() {
    return `<div class="doc-system-foot">${U.escapeHtml(Store.SYSTEM_NAME)}</div>`;
  }

  function buildRoomListSheets(state) {
    const cfg = state.exportConfig;
    const meta = state.meta;
    const studentMap = {};
    state.students.forEach((s) => { studentMap[s.id] = s; });

    let rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
    if (cfg.scopeRoomId !== 'ALL') rooms = rooms.filter((r) => r.id === cfg.scopeRoomId);
    if (!rooms.length) return '<div class="alert alert-warning">Chưa có phòng thi nào để xuất. Vui lòng chia phòng ở Bước 2.</div>';

    return rooms.map((room) => {
      const list = room.studentIds.map((id) => studentMap[id]).filter(Boolean);
      return `
        <div class="${getSheetClass(cfg)}">
          ${buildDocHeader(meta)}
          <div class="doc-title">
            <h2>DANH SÁCH THÍ SINH DỰ THI</h2>
            <div class="doc-sub">${U.escapeHtml(meta.examName)} — Năm học: ${U.escapeHtml(meta.schoolYear)}</div>
          </div>
          <div class="doc-meta-row">
            <div><strong>Phòng thi:</strong> ${U.escapeHtml(room.name)} (Tầng ${room.floor})${room.comboLabel ? ` — <em>${U.escapeHtml(room.comboLabel)}</em>` : ''}</div>
            <div><strong>Ngày thi:</strong> ${U.escapeHtml(meta.examDate)}</div>
            <div><strong>Tổng số thí sinh:</strong> ${list.length}</div>
          </div>
          <table class="doc-table">
            <thead>
              <tr>
                <th style="width:42px;">STT</th>
                <th style="width:105px;">SBD</th>
                <th>Họ và tên</th>
                <th style="width:92px;">Ngày sinh</th>
                <th style="width:68px;">Lớp</th>
                <th style="width:96px;">Phòng thi</th>
                <th style="width:130px;">Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              ${list.map((s, idx) => `
                <tr>
                  <td class="text-center">${idx + 1}</td>
                  <td class="text-center fw-bold" style="font-family:'Courier New', monospace;">${U.escapeHtml(s.sbd)}</td>
                  <td class="fw-bold">${U.escapeHtml(s.fullName)}</td>
                  <td class="text-center">${U.escapeHtml(s.dob)}</td>
                  <td class="text-center">${U.escapeHtml(s.className)}</td>
                  <td class="text-center">${U.escapeHtml(room.name)}</td>
                  <td>${U.escapeHtml([s.isDisability ? 'Ưu tiên tầng 1' : '', s.note].filter(Boolean).join('; '))}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <div class="doc-signatures">
            <div></div>
            <div>
              <div style="font-style:italic; font-size:12px;">${U.escapeHtml(meta.location)}, ngày .... tháng .... năm ......</div>
              <div class="doc-sig-title">${U.escapeHtml(meta.signerTitle || 'HIỆU TRƯỞNG')}</div>
              <div class="doc-sig-note">(Ký, ghi rõ họ tên và đóng dấu)</div>
              <div class="doc-sig-space"></div>
              <div style="font-weight:bold;">${U.escapeHtml(meta.signerName || '')}</div>
            </div>
          </div>
          ${buildSystemFooter()}
        </div>
      `;
    }).join('');
  }

  function buildSubmissionFormSheets(state) {
    const cfg = state.exportConfig;
    const meta = state.meta;
    const studentMap = {};
    state.students.forEach((s) => { studentMap[s.id] = s; });

    let rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
    if (cfg.scopeRoomId !== 'ALL') rooms = rooms.filter((r) => r.id === cfg.scopeRoomId);
    if (!rooms.length) return '<div class="alert alert-warning">Chưa có phòng thi nào để xuất. Vui lòng chia phòng ở Bước 2.</div>';

    return rooms.map((room) => {
      const list = room.studentIds.map((id) => studentMap[id]).filter(Boolean);
      return `
        <div class="${getSheetClass(cfg)}">
          ${buildDocHeader(meta)}
          <div class="doc-title">
            <h2>DANH SÁCH THÍ SINH KÝ NỘP BÀI THI (PHIẾU THU BÀI)</h2>
            <div class="doc-sub">${U.escapeHtml(meta.examName)} — Năm học: ${U.escapeHtml(meta.schoolYear)}</div>
          </div>
          <div class="doc-meta-row">
            <div><strong>Phòng thi:</strong> ${U.escapeHtml(room.name)} (Tầng ${room.floor})</div>
            <div><strong>Môn thi:</strong> ....................................</div>
            <div><strong>Ngày thi:</strong> ${U.escapeHtml(meta.examDate)}</div>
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
              ${list.map((s, idx) => `
                <tr>
                  <td class="text-center tall-row">${idx + 1}</td>
                  <td class="text-center fw-bold" style="font-family:'Courier New', monospace;">${U.escapeHtml(s.sbd)}</td>
                  <td>${U.escapeHtml(s.fullName)}</td>
                  <td class="text-center">${U.escapeHtml(s.dob)}</td>
                  <td class="text-center">${U.escapeHtml(s.className)}</td>
                  <td class="text-center"></td>
                  <td class="text-center"></td>
                  <td></td>
                  <td style="font-size:11px;">${U.escapeHtml([s.isDisability ? 'Ưu tiên T1' : '', s.note].filter(Boolean).join('; '))}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <div class="doc-summary-box">
            - Tổng số thí sinh theo danh sách: <strong>${list.length}</strong> &nbsp;&nbsp;|&nbsp;&nbsp; Có mặt: .......... &nbsp;&nbsp;|&nbsp;&nbsp; Vắng: .......... (SBD vắng: ..............................................)<br/>
            - Tổng số bài thu: .......... bài &nbsp;&nbsp;|&nbsp;&nbsp; Tổng số tờ giấy thi: .......... tờ &nbsp;&nbsp;|&nbsp;&nbsp; Giấy nháp/đặc biệt: ........................................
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
    }).join('');
  }

  function buildClassNoticeData(state) {
    const roomMap = {};
    const seatPosMapByRoom = {};
    state.rooms.forEach((r) => {
      roomMap[r.id] = r;
      seatPosMapByRoom[r.id] = M3.getSeatPositionMap(r);
    });

    const byClass = new Map();
    state.students.forEach((s) => {
      const cls = s.className || 'Chưa rõ lớp';
      if (!byClass.has(cls)) byClass.set(cls, []);
      const room = s.roomId ? roomMap[s.roomId] : null;
      const seatPos = room ? (seatPosMapByRoom[room.id]?.[s.id] || '') : '';
      byClass.get(cls).push({
        ...s,
        roomName: room ? room.name : (s.isExempt ? 'Miễn thi' : 'Chưa xếp phòng'),
        floor: room ? room.floor : '',
        seatPos,
      });
    });

    for (const [cls, list] of byClass.entries()) {
      byClass.set(cls, U.sortStudentsVN(list));
    }
    return byClass;
  }

  function buildZaloMessage(meta, cls, list) {
    const lines = [
      `📢 THÔNG BÁO PHÒNG THI - LỚP ${cls}`,
      `${meta.examName} (${meta.schoolYear})`,
      `🏫 ${meta.school} | Ngày thi: ${meta.examDate}`,
      '----------------------------',
    ];
    list.forEach((s, i) => {
      if (s.isExempt) {
        lines.push(`${i + 1}. ${s.fullName} — Miễn thi`);
      } else {
        const floorInfo = s.floor ? ` (Tầng ${s.floor})` : '';
        const seatInfo = s.seatPos ? ` | ${s.seatPos}` : '';
        lines.push(`${i + 1}. ${s.fullName} | SBD: ${s.sbd || '—'} | ${s.roomName}${floorInfo}${seatInfo}`);
      }
    });
    lines.push('----------------------------');
    lines.push('Các em kiểm tra kỹ SBD, phòng thi và có mặt trước giờ thi ít nhất 15 phút!');
    return lines.join('\n');
  }

  function buildClassNoticeSheets(state) {
    const cfg = state.exportConfig;
    const meta = state.meta;
    const byClass = buildClassNoticeData(state);
    let classes = [...byClass.keys()].sort(U.compareVN);
    if (cfg.scopeClass !== 'ALL') classes = classes.filter((c) => c === cfg.scopeClass);
    if (!classes.length) return '<div class="alert alert-warning">Chưa có dữ liệu học sinh để tạo danh sách theo lớp.</div>';

    return classes.map((cls) => {
      const list = byClass.get(cls) || [];
      return `
        <div class="${getSheetClass(cfg)}">
          <div class="zalo-card-actions no-print">
            <button type="button" class="btn btn-sm btn-success m5-copy-zalo" data-class="${U.escapeHtml(cls)}">Sao chép tin nhắn Zalo lớp ${U.escapeHtml(cls)}</button>
          </div>
          ${buildDocHeader(meta)}
          <div class="doc-title">
            <h2>DANH SÁCH THÔNG BÁO PHÒNG THI — LỚP ${U.escapeHtml(cls)}</h2>
            <div class="doc-sub">${U.escapeHtml(meta.examName)} — Năm học: ${U.escapeHtml(meta.schoolYear)} • Ngày thi: ${U.escapeHtml(meta.examDate)}</div>
          </div>
          <div class="doc-meta-row">
            <div><strong>Lớp:</strong> ${U.escapeHtml(cls)}</div>
            <div><strong>Sĩ số:</strong> ${list.length} học sinh</div>
            <div><strong>Dự thi:</strong> ${list.filter((s) => !s.isExempt).length} • <strong>Miễn thi:</strong> ${list.filter((s) => s.isExempt).length}</div>
          </div>
          <table class="doc-table">
            <thead>
              <tr>
                <th style="width:40px;">STT</th>
                <th style="width:100px;">SBD</th>
                <th>Họ và tên</th>
                <th style="width:88px;">Ngày sinh</th>
                <th style="width:98px;">Phòng thi</th>
                <th style="width:130px;">Vị trí ngồi</th>
                <th style="width:120px;">Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              ${list.map((s, idx) => `
                <tr>
                  <td class="text-center">${idx + 1}</td>
                  <td class="text-center fw-bold" style="font-family:'Courier New', monospace;">${U.escapeHtml(s.isExempt ? '—' : (s.sbd || '—'))}</td>
                  <td class="fw-bold">${U.escapeHtml(s.fullName)}</td>
                  <td class="text-center">${U.escapeHtml(s.dob)}</td>
                  <td class="text-center">${U.escapeHtml(s.roomName)}${s.floor ? ` (T.${s.floor})` : ''}</td>
                  <td class="text-center" style="font-size:11.5px;">${U.escapeHtml(s.isExempt ? '—' : (s.seatPos || '—'))}</td>
                  <td style="font-size:11.5px;">${U.escapeHtml([s.isExempt ? 'Miễn thi' : '', s.isDisability ? 'Ưu tiên T1' : '', s.note].filter(Boolean).join('; '))}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <div style="font-size:11.5px; font-style:italic; margin-top:6px;">
            * GVCN gửi thông báo cho học sinh và phụ huynh; nhắc học sinh mang thẻ học sinh/CCCD, đúng dụng cụ và có mặt trước giờ thi 15 phút.
          </div>
          ${buildSystemFooter()}
        </div>
      `;
    }).join('');
  }

  function buildSeatingChartSheets(state) {
    const cfg = state.exportConfig;
    const meta = state.meta;
    const studentMap = {};
    state.students.forEach((s) => { studentMap[s.id] = s; });

    let rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
    if (cfg.scopeRoomId !== 'ALL') rooms = rooms.filter((r) => r.id === cfg.scopeRoomId);
    if (!rooms.length) return '<div class="alert alert-warning">Chưa có sơ đồ phòng thi nào. Vui lòng chia phòng ở Bước 2 &amp; kiểm tra sơ đồ ở Bước 3.</div>';

    return rooms.map((room) => `
      <div class="${getSheetClass(cfg)}">
        ${buildDocHeader(meta)}
        <div class="doc-title">
          <h2>SƠ ĐỒ CHỖ NGỒI — ${U.escapeHtml(room.name)} (TẦNG ${room.floor})</h2>
          <div class="doc-sub">${U.escapeHtml(meta.examName)} — Năm học: ${U.escapeHtml(meta.schoolYear)} • Ngày thi: ${U.escapeHtml(meta.examDate)} • Sĩ số: ${room.studentIds.length}</div>
        </div>
        ${M3.buildPrintableSeatingHTML(room, state.seatingView.viewDirection, studentMap)}
        <div class="doc-signatures" style="margin-top:12px;">
          <div style="text-align:left; font-size:11.5px;">
            <strong>Ghi chú:</strong><br/>
            - Ký hiệu ♿: Học sinh cần ưu tiên/hỗ trợ đặc biệt.<br/>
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
    `).join('');
  }

  function buildProctorTableSheets(state) {
    const cfg = state.exportConfig;
    const meta = state.meta;
    const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
    const proctors = state.proctors;
    const sessions = state.proctorConfig.sessions;
    const perRoom = Math.max(1, Math.min(2, Number(state.proctorConfig.proctorsPerRoom) || 2));
    const proctorMap = {};
    proctors.forEach((p) => { proctorMap[p.id] = p; });
    const { stats } = M4.analyzeAssignments();

    if (!rooms.length || !proctors.length) {
      return '<div class="alert alert-warning">Chưa có dữ liệu phòng thi hoặc giáo viên coi thi. Vui lòng hoàn thành Bước 2 và Bước 4.</div>';
    }

    const matrixSheet = `
      <div class="${getSheetClass(cfg)}">
        ${buildDocHeader(meta)}
        <div class="doc-title">
          <h2>BẢNG PHÂN CÔNG GIÁM THỊ COI THI</h2>
          <div class="doc-sub">${U.escapeHtml(meta.examName)} — Năm học: ${U.escapeHtml(meta.schoolYear)} • Ngày thi: ${U.escapeHtml(meta.examDate)}</div>
        </div>
        <table class="doc-table">
          <thead>
            <tr>
              <th rowspan="2" style="width:92px;">Phòng thi</th>
              <th rowspan="2" style="width:52px;">Tầng</th>
              ${sessions.map((s) => `<th colspan="${perRoom}">${U.escapeHtml(s.name)}</th>`).join('')}
            </tr>
            <tr>
              ${sessions.map(() => perRoom === 2 ? '<th>Giám thị 1</th><th>Giám thị 2</th>' : '<th>Giám thị</th>').join('')}
            </tr>
          </thead>
          <tbody>
            ${rooms.map((room) => `
              <tr>
                <td class="text-center fw-bold">${U.escapeHtml(room.name)}</td>
                <td class="text-center">${room.floor}</td>
                ${sessions.map((sess) => {
                  const arr = state.assignments?.[sess.id]?.[room.id] || [];
                  return Array.from({ length: perRoom }, (_, slot) => {
                    const p = proctorMap[arr[slot]];
                    return `<td>${U.escapeHtml(p ? p.fullName : '')}</td>`;
                  }).join('');
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="doc-signatures">
          <div>
            <div style="font-style:italic; font-size:12px; visibility:hidden;">${U.escapeHtml(meta.location)}, ngày .... tháng .... năm ......</div>
            <div class="doc-sig-title">NGƯỜI LẬP BẢNG</div>
            <div class="doc-sig-note">(Ký và ghi rõ họ tên)</div>
            <div class="doc-sig-space"></div>
            <div style="font-weight:bold;">${U.escapeHtml(meta.preparerName || '')}</div>
          </div>
          <div>
            <div style="font-style:italic; font-size:12px;">${U.escapeHtml(meta.location)}, ngày .... tháng .... năm ......</div>
            <div class="doc-sig-title">${U.escapeHtml(meta.signerTitle || 'HIỆU TRƯỞNG')}</div>
            <div class="doc-sig-note">(Ký, ghi rõ họ tên và đóng dấu)</div>
            <div class="doc-sig-space"></div>
            <div style="font-weight:bold;">${U.escapeHtml(meta.signerName || '')}</div>
          </div>
        </div>
        ${buildSystemFooter()}
      </div>
    `;

    const summarySheet = `
      <div class="${getSheetClass(cfg)}">
        ${buildDocHeader(meta)}
        <div class="doc-title">
          <h2>THỐNG KÊ SỐ CA COI THI THEO GIÁO VIÊN</h2>
          <div class="doc-sub">${U.escapeHtml(meta.examName)} — Năm học: ${U.escapeHtml(meta.schoolYear)}</div>
        </div>
        <table class="doc-table">
          <thead>
            <tr>
              <th style="width:42px;">STT</th>
              <th style="width:190px;">Họ và tên giáo viên</th>
              <th style="width:100px;">Lớp CN/dạy</th>
              <th style="width:60px;">Số ca GT1</th>
              <th style="width:60px;">Số ca GT2</th>
              <th style="width:68px;">Tổng ca</th>
              <th>Chi tiết phòng / ca coi thi</th>
            </tr>
          </thead>
          <tbody>
            ${proctors.map((p, idx) => {
              const st = stats[p.id] || { gt1: 0, gt2: 0, total: 0, items: [] };
              return `
                <tr>
                  <td class="text-center">${idx + 1}</td>
                  <td class="fw-bold">${U.escapeHtml(p.fullName)}</td>
                  <td class="text-center">${U.escapeHtml((p.teachingClasses || []).join(', '))}</td>
                  <td class="text-center">${st.gt1}</td>
                  <td class="text-center">${st.gt2}</td>
                  <td class="text-center fw-bold">${st.total}</td>
                  <td style="font-size:11px;">${U.escapeHtml(st.items.join('; '))}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
        ${buildSystemFooter()}
      </div>
    `;

    return matrixSheet + summarySheet;
  }

  function buildCurrentReportHTML() {
    const state = Store.getState();
    switch (state.exportConfig.reportType) {
      case 'room_list': return buildRoomListSheets(state);
      case 'submission_form': return buildSubmissionFormSheets(state);
      case 'class_notice': return buildClassNoticeSheets(state);
      case 'seating_chart': return buildSeatingChartSheets(state);
      case 'proctor_table': return buildProctorTableSheets(state);
      default: return buildRoomListSheets(state);
    }
  }

  /** Xuất file Excel (.xlsx) tương ứng với loại biểu mẫu đang chọn */
  function exportCurrentReportExcel() {
    const state = Store.getState();
    const type = state.exportConfig.reportType;
    const meta = state.meta;
    const studentMap = {};
    state.students.forEach((s) => { studentMap[s.id] = s; });

    try {
      const sheets = [];
      if (type === 'room_list' || type === 'submission_form') {
        const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
        if (!rooms.length) throw new Error('Chưa có phòng thi để xuất Excel.');
        rooms.forEach((room) => {
          const rows = [
            [meta.department, '', '', '', meta.school],
            [type === 'room_list' ? 'DANH SÁCH THÍ SINH DỰ THI' : 'PHIẾU THU BÀI / KÝ NỘP BÀI'],
            [`${meta.examName} - Năm học: ${meta.schoolYear} - Ngày thi: ${meta.examDate}`],
            [`Phòng thi: ${room.name} (Tầng ${room.floor})`, '', `Sĩ số: ${room.studentIds.length}`],
            [],
          ];
          if (type === 'room_list') {
            rows.push(['STT', 'SBD', 'Họ và tên', 'Ngày sinh', 'Lớp', 'Phòng thi', 'Ghi chú']);
            room.studentIds.forEach((sid, idx) => {
              const s = studentMap[sid];
              if (!s) return;
              rows.push([idx + 1, s.sbd, s.fullName, s.dob, s.className, room.name, [s.isDisability ? 'Ưu tiên tầng 1' : '', s.note].filter(Boolean).join('; ')]);
            });
            sheets.push({ name: room.name, rows, colWidths: [6, 14, 24, 13, 8, 12, 22] });
          } else {
            rows.push(['STT', 'SBD', 'Họ và tên', 'Ngày sinh', 'Lớp', 'Mã đề', 'Số tờ', 'Chữ ký thí sinh', 'Ghi chú']);
            room.studentIds.forEach((sid, idx) => {
              const s = studentMap[sid];
              if (!s) return;
              rows.push([idx + 1, s.sbd, s.fullName, s.dob, s.className, '', '', '', [s.isDisability ? 'Ưu tiên T1' : '', s.note].filter(Boolean).join('; ')]);
            });
            sheets.push({ name: room.name, rows, colWidths: [6, 14, 24, 13, 8, 10, 9, 18, 18] });
          }
        });
        U.downloadExcel(sheets, type === 'room_list' ? 'iPhongThi_Danh_Sach_Phong_Thi.xlsx' : 'iPhongThi_Phieu_Thu_Bai.xlsx');
      } else if (type === 'class_notice') {
        const byClass = buildClassNoticeData(state);
        const classes = [...byClass.keys()].sort(U.compareVN);
        if (!classes.length) throw new Error('Chưa có học sinh để xuất Excel.');
        classes.forEach((cls) => {
          const list = byClass.get(cls) || [];
          const rows = [
            [`THÔNG BÁO PHÒNG THI - LỚP ${cls}`],
            [`${meta.examName} - Năm học: ${meta.schoolYear} - Ngày thi: ${meta.examDate}`],
            [],
            ['STT', 'SBD', 'Họ và tên', 'Ngày sinh', 'Phòng thi', 'Tầng', 'Vị trí ngồi', 'Ghi chú'],
          ];
          list.forEach((s, idx) => {
            rows.push([idx + 1, s.isExempt ? '' : s.sbd, s.fullName, s.dob, s.roomName, s.floor, s.seatPos, [s.isExempt ? 'Miễn thi' : '', s.isDisability ? 'Ưu tiên T1' : '', s.note].filter(Boolean).join('; ')]);
          });
          sheets.push({ name: `Lop ${cls}`, rows, colWidths: [6, 14, 24, 13, 12, 7, 22, 18] });
        });
        U.downloadExcel(sheets, 'iPhongThi_Thong_Bao_Theo_Lop.xlsx');
      } else if (type === 'proctor_table') {
        const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
        const sessions = state.proctorConfig.sessions;
        const perRoom = Math.max(1, Math.min(2, Number(state.proctorConfig.proctorsPerRoom) || 2));
        const proctorMap = {};
        state.proctors.forEach((p) => { proctorMap[p.id] = p; });
        const { stats } = M4.analyzeAssignments();

        const header = ['Phòng thi', 'Tầng'];
        sessions.forEach((s) => {
          if (perRoom === 2) header.push(`${s.name} (GT1)`, `${s.name} (GT2)`);
          else header.push(s.name);
        });
        const rows1 = [['BẢNG PHÂN CÔNG GIÁM THỊ COI THI'], [`${meta.examName} - ${meta.schoolYear}`], [], header];
        rooms.forEach((r) => {
          const row = [r.name, r.floor];
          sessions.forEach((s) => {
            const arr = state.assignments?.[s.id]?.[r.id] || [];
            for (let slot = 0; slot < perRoom; slot++) {
              row.push(proctorMap[arr[slot]]?.fullName || '');
            }
          });
          rows1.push(row);
        });
        rows1.push([]);
        rows1.push(['NGƯỜI LẬP BẢNG', '', '', meta.signerTitle || 'HIỆU TRƯỞNG']);
        rows1.push([meta.preparerName || '', '', '', meta.signerName || '']);
        sheets.push({ name: 'PhanCongCoiThi', rows: rows1, colWidths: [14, 8, ...Array(sessions.length * perRoom).fill(22)] });

        const rows2 = [['THỐNG KÊ SỐ CA COI THI'], [], ['STT', 'Họ tên GV', 'Lớp CN/dạy', 'Số ca GT1', 'Số ca GT2', 'Tổng ca', 'Chi tiết']];
        state.proctors.forEach((p, i) => {
          const st = stats[p.id] || { gt1: 0, gt2: 0, total: 0, items: [] };
          rows2.push([i + 1, p.fullName, (p.teachingClasses || []).join(', '), st.gt1, st.gt2, st.total, st.items.join('; ')]);
        });
        sheets.push({ name: 'ThongKeGV', rows: rows2, colWidths: [6, 24, 16, 10, 10, 10, 48] });
        U.downloadExcel(sheets, 'iPhongThi_Phan_Cong_Giam_Thi.xlsx');
      } else {
        // seating_chart -> xuất dạng danh sách vị trí ngồi từng phòng
        const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
        if (!rooms.length) throw new Error('Chưa có sơ đồ phòng thi để xuất Excel.');
        rooms.forEach((r) => {
          const posMap = M3.getSeatPositionMap(r);
          const rows = [
            [`SƠ ĐỒ VỊ TRÍ NGỒI - ${r.name} (Tầng ${r.floor})`],
            [`${meta.examName} - ${meta.schoolYear}`],
            [],
            ['STT', 'SBD', 'Họ và tên', 'Lớp', 'Vị trí ngồi'],
          ];
          r.studentIds.forEach((sid, idx) => {
            const s = studentMap[sid];
            if (!s) return;
            rows.push([idx + 1, s.sbd, s.fullName, s.className, posMap[sid] || '']);
          });
          sheets.push({ name: r.name, rows, colWidths: [6, 14, 24, 8, 26] });
        });
        U.downloadExcel(sheets, 'iPhongThi_So_Do_Vi_Tri_Ngoi.xlsx');
      }
      window.ExamApp.ui.toast('Đã xuất file Excel thành công!', 'success');
    } catch (err) {
      window.ExamApp.ui.toast('Không thể xuất Excel: ' + err.message, 'error');
    }
  }

  /** Xuất trực tiếp file PDF (.pdf) bằng html2pdf.js (giữ dấu tiếng Việt); fallback sang hộp thoại In -> Lưu PDF nếu offline */
  async function exportCurrentReportPDF() {
    const state = Store.getState();
    const cfg = state.exportConfig;
    const html = buildCurrentReportHTML();
    const mapName = {
      room_list: 'iPhongThi_Danh_Sach_Phong_Thi.pdf',
      submission_form: 'iPhongThi_Phieu_Thu_Bai.pdf',
      class_notice: 'iPhongThi_Thong_Bao_Theo_Lop.pdf',
      seating_chart: 'iPhongThi_So_Do_Cho_Ngoi.pdf',
      proctor_table: 'iPhongThi_Phan_Cong_Giam_Thi.pdf',
    };
    const filename = mapName[cfg.reportType] || 'iPhongThi_Bieu_Mau.pdf';
    U.setPrintPageStyle(cfg.paperSize, cfg.orientation);

    if (typeof html2pdf === 'undefined') {
      const printArea = document.getElementById('print-area');
      printArea.innerHTML = html;
      window.ExamApp.ui.toast('Chưa tải được thư viện xuất PDF trực tiếp (offline). Đang mở hộp thoại Lưu PDF chuẩn A4/A3.', 'warning');
      setTimeout(() => window.print(), 120);
      return;
    }

    const wrapper = document.createElement('div');
    wrapper.style.position = 'fixed';
    wrapper.style.left = '-99999px';
    wrapper.style.top = '0';
    wrapper.style.width = cfg.orientation === 'landscape'
      ? (cfg.paperSize === 'A3' ? '420mm' : '297mm')
      : (cfg.paperSize === 'A3' ? '297mm' : '210mm');
    wrapper.style.background = '#ffffff';
    wrapper.innerHTML = html;
    // Chuẩn hóa kiểu dáng khi render PDF trực tiếp để giữ nguyên độ sắc nét và ngắt trang
    wrapper.querySelectorAll('.print-sheet').forEach((sheet, idx, arr) => {
      sheet.style.margin = '0';
      sheet.style.border = 'none';
      sheet.style.boxShadow = 'none';
      sheet.style.maxWidth = 'none';
      sheet.style.width = '100%';
      sheet.style.minHeight = 'auto';
      sheet.style.padding = '8mm';
      if (idx < arr.length - 1) {
        sheet.style.pageBreakAfter = 'always';
        sheet.style.breakAfter = 'page';
      }
    });
    wrapper.querySelectorAll('.zalo-card-actions').forEach((el) => el.remove());
    document.body.appendChild(wrapper);

    try {
      window.ExamApp.ui.toast(`Đang tạo file ${filename}...`, 'info');
      await html2pdf().set({
        margin: [6, 6, 6, 6],
        filename,
        image: { type: 'jpeg', quality: 0.96 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: {
          unit: 'mm',
          format: cfg.paperSize.toLowerCase(),
          orientation: cfg.orientation === 'landscape' ? 'landscape' : 'portrait',
        },
        pagebreak: { mode: ['css', 'legacy'] },
      }).from(wrapper).save();
      window.ExamApp.ui.toast(`Đã xuất thành công ${filename}!`, 'success');
    } catch (err) {
      const printArea = document.getElementById('print-area');
      printArea.innerHTML = html;
      window.ExamApp.ui.toast('Không thể tạo PDF trực tiếp, đang chuyển sang hộp thoại Lưu PDF chuẩn A4/A3.', 'warning');
      setTimeout(() => window.print(), 120);
    } finally {
      wrapper.remove();
    }
  }

  function render() {
    const panel = document.getElementById('panel-step-5');
    if (!panel) return;

    const state = Store.getState();
    const cfg = state.exportConfig;
    const meta = state.meta;
    const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
    const classes = [...new Set(state.students.map((s) => s.className).filter(Boolean))].sort(U.compareVN);

    U.setPrintPageStyle(cfg.paperSize, cfg.orientation);
    const previewHtml = buildCurrentReportHTML();

    panel.innerHTML = `
      <div class="panel-heading">
        <div>
          <h2>5. Xuất biểu mẫu in ấn chuẩn (PDF / Word / Excel)</h2>
          <p>Tùy chỉnh tiêu đề đầu trang, xem trước bản in chuẩn khổ A4/A3 rồi in trực tiếp ra PDF sắc nét hoặc xuất file Word / Excel / JSON.</p>
        </div>
        <div class="heading-actions">
          <button type="button" class="btn btn-primary" id="m5-btn-pdf">Xuất PDF (.pdf)</button>
          <button type="button" class="btn btn-soft" id="m5-btn-word">Xuất Word (.doc)</button>
          <button type="button" class="btn btn-success" id="m5-btn-excel">Xuất Excel (.xlsx)</button>
          <button type="button" class="btn" id="m5-btn-print">In (${cfg.paperSize})</button>
        </div>
      </div>

      <div class="layout-split-export">
        <!-- Cột cấu hình bên trái -->
        <div>
          <div class="card">
            <div class="card-header"><h3>Chọn biểu mẫu in ấn</h3></div>
            <div class="card-body">
              <div class="report-tabs">
                ${REPORT_DEFS.map((def) => `
                  <button type="button" class="report-tab-btn ${cfg.reportType === def.id ? 'active' : ''}" data-report="${def.id}">
                    <span>${U.escapeHtml(def.title)}</span>
                    <small>${U.escapeHtml(def.desc)}</small>
                  </button>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h3>Khổ giấy &amp; Phạm vi in</h3></div>
            <div class="card-body">
              <div class="grid-2">
                <div class="form-group">
                  <label>Khổ giấy</label>
                  <select class="form-control form-control-sm" id="m5-paper-size">
                    <option value="A4" ${cfg.paperSize === 'A4' ? 'selected' : ''}>Khổ A4</option>
                    <option value="A3" ${cfg.paperSize === 'A3' ? 'selected' : ''}>Khổ A3</option>
                  </select>
                </div>
                <div class="form-group">
                  <label>Hướng trang</label>
                  <select class="form-control form-control-sm" id="m5-orientation">
                    <option value="portrait" ${cfg.orientation === 'portrait' ? 'selected' : ''}>Dọc (Portrait)</option>
                    <option value="landscape" ${cfg.orientation === 'landscape' ? 'selected' : ''}>Ngang (Landscape)</option>
                  </select>
                </div>
              </div>
              ${['room_list', 'submission_form', 'seating_chart'].includes(cfg.reportType) ? `
                <div class="form-group" style="margin-bottom:0;">
                  <label>Chọn phòng xuất</label>
                  <select class="form-control form-control-sm" id="m5-scope-room">
                    <option value="ALL" ${cfg.scopeRoomId === 'ALL' ? 'selected' : ''}>Tất cả các phòng (${rooms.length})</option>
                    ${rooms.map((r) => `<option value="${r.id}" ${cfg.scopeRoomId === r.id ? 'selected' : ''}>Chỉ ${U.escapeHtml(r.name)}</option>`).join('')}
                  </select>
                </div>
              ` : ''}
              ${cfg.reportType === 'class_notice' ? `
                <div class="form-group" style="margin-bottom:0;">
                  <label>Chọn lớp xuất</label>
                  <select class="form-control form-control-sm" id="m5-scope-class">
                    <option value="ALL" ${cfg.scopeClass === 'ALL' ? 'selected' : ''}>Tất cả các lớp (${classes.length})</option>
                    ${classes.map((c) => `<option value="${U.escapeHtml(c)}" ${cfg.scopeClass === c ? 'selected' : ''}>Chỉ lớp ${U.escapeHtml(c)}</option>`).join('')}
                  </select>
                </div>
              ` : ''}
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h3>Tiêu đề đầu trang</h3></div>
            <div class="card-body">
              <div class="form-group">
                <label>Sở GD&amp;ĐT</label>
                <input type="text" class="form-control form-control-sm m5-meta" data-key="department" value="${U.escapeHtml(meta.department)}" />
              </div>
              <div class="form-group">
                <label>Tên trường</label>
                <input type="text" class="form-control form-control-sm m5-meta" data-key="school" value="${U.escapeHtml(meta.school)}" />
              </div>
              <div class="form-group">
                <label>Tên kỳ thi</label>
                <input type="text" class="form-control form-control-sm m5-meta" data-key="examName" value="${U.escapeHtml(meta.examName)}" />
              </div>
              <div class="grid-2">
                <div class="form-group">
                  <label>Năm học</label>
                  <input type="text" class="form-control form-control-sm m5-meta" data-key="schoolYear" value="${U.escapeHtml(meta.schoolYear)}" />
                </div>
                <div class="form-group">
                  <label>Ngày thi</label>
                  <input type="text" class="form-control form-control-sm m5-meta" data-key="examDate" value="${U.escapeHtml(meta.examDate)}" />
                </div>
              </div>
              <div class="grid-2">
                <div class="form-group">
                  <label>Địa điểm ký</label>
                  <input type="text" class="form-control form-control-sm m5-meta" data-key="location" value="${U.escapeHtml(meta.location)}" />
                </div>
                <div class="form-group">
                  <label>Chức danh ký</label>
                  <input type="text" class="form-control form-control-sm m5-meta" data-key="signerTitle" value="${U.escapeHtml(meta.signerTitle)}" />
                </div>
              </div>
              <div class="grid-2">
                <div class="form-group" style="margin-bottom:0;">
                  <label>Họ tên người lập bảng</label>
                  <input type="text" class="form-control form-control-sm m5-meta" data-key="preparerName" value="${U.escapeHtml(meta.preparerName || '')}" placeholder="Nhập tên người lập bảng..." />
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  <label>Họ tên người ký duyệt</label>
                  <input type="text" class="form-control form-control-sm m5-meta" data-key="signerName" value="${U.escapeHtml(meta.signerName || '')}" placeholder="Nhập tên Hiệu trưởng..." />
                </div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h3>Dữ liệu JSON (tương thích tra cứu)</h3></div>
            <div class="card-body" style="display:flex; flex-direction:column; gap:6px;">
              <p class="form-hint">Xuất <code>examData.json</code> và <code>schedule.json</code> để đồng bộ sang trang tra cứu phòng thi iPhongThi.</p>
              <button type="button" class="btn btn-primary" id="m5-btn-export-examdata">Xuất examData.json</button>
              <button type="button" class="btn btn-soft" id="m5-btn-export-schedule">Xuất schedule.json</button>
              <button type="button" class="btn" id="m5-btn-export-json">Lưu bản sao lưu đầy đủ (.json)</button>
              <button type="button" class="btn" id="m5-btn-import-json">Tải lại từ file JSON</button>
            </div>
          </div>
        </div>

        <!-- Cột xem trước bản in bên phải -->
        <div class="card" style="margin-bottom:0;">
          <div class="card-header">
            <h3>Xem trước bản in (${cfg.paperSize} — ${cfg.orientation === 'landscape' ? 'Ngang' : 'Dọc'})</h3>
            <span class="badge badge-blue">Mỗi phòng / lớp tự động ngắt trang riêng khi in</span>
          </div>
          <div class="card-body" style="padding:12px;">
            <div class="preview-paper-shell" id="m5-preview-container">
              ${previewHtml}
            </div>
          </div>
        </div>
      </div>
    `;

    bindEvents(panel);
  }

  function bindEvents(panel) {
    const state = Store.getState();
    const cfg = state.exportConfig;

    panel.querySelectorAll('.report-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rep = REPORT_DEFS.find((d) => d.id === btn.dataset.report);
        cfg.reportType = btn.dataset.report;
        if (rep) cfg.orientation = rep.defaultOrient;
        Store.saveState();
        render();
      });
    });

    panel.querySelector('#m5-paper-size')?.addEventListener('change', (e) => {
      cfg.paperSize = e.target.value;
      Store.saveState();
      render();
    });
    panel.querySelector('#m5-orientation')?.addEventListener('change', (e) => {
      cfg.orientation = e.target.value;
      Store.saveState();
      render();
    });
    panel.querySelector('#m5-scope-room')?.addEventListener('change', (e) => {
      cfg.scopeRoomId = e.target.value;
      Store.saveState();
      render();
    });
    panel.querySelector('#m5-scope-class')?.addEventListener('change', (e) => {
      cfg.scopeClass = e.target.value;
      Store.saveState();
      render();
    });

    panel.querySelectorAll('.m5-meta').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const key = e.target.dataset.key;
        state.meta[key] = e.target.value;
        Store.saveState();
        const container = panel.querySelector('#m5-preview-container');
        if (container) {
          container.innerHTML = buildCurrentReportHTML();
          bindZaloButtons(panel);
        }
      });
    });

    panel.querySelector('#m5-btn-pdf')?.addEventListener('click', exportCurrentReportPDF);

    panel.querySelector('#m5-btn-print')?.addEventListener('click', () => {
      const printArea = document.getElementById('print-area');
      const html = buildCurrentReportHTML();
      U.setPrintPageStyle(cfg.paperSize, cfg.orientation);
      printArea.innerHTML = html;
      setTimeout(() => window.print(), 80);
    });

    panel.querySelector('#m5-btn-word')?.addEventListener('click', () => {
      const html = buildCurrentReportHTML();
      const mapName = {
        room_list: 'iPhongThi_Danh_Sach_Phong_Thi.doc',
        submission_form: 'iPhongThi_Phieu_Thu_Bai.doc',
        class_notice: 'iPhongThi_Thong_Bao_Theo_Lop.doc',
        seating_chart: 'iPhongThi_So_Do_Cho_Ngoi.doc',
        proctor_table: 'iPhongThi_Phan_Cong_Giam_Thi.doc',
      };
      U.downloadWord(html, mapName[cfg.reportType] || 'iPhongThi_Bieu_Mau.doc', {
        paperSize: cfg.paperSize,
        orientation: cfg.orientation,
      });
      window.ExamApp.ui.toast('Đã xuất file Word (.doc)! Mở bằng Microsoft Word để chỉnh sửa/in.', 'success');
    });

    panel.querySelector('#m5-btn-excel')?.addEventListener('click', exportCurrentReportExcel);

    panel.querySelector('#m5-btn-export-examdata')?.addEventListener('click', () => {
      window.ExamApp.exportExamDataJSON();
    });
    panel.querySelector('#m5-btn-export-schedule')?.addEventListener('click', () => {
      window.ExamApp.exportScheduleJSON();
    });
    panel.querySelector('#m5-btn-export-json')?.addEventListener('click', () => {
      window.ExamApp.exportJSONFile();
    });
    panel.querySelector('#m5-btn-import-json')?.addEventListener('click', () => {
      document.getElementById('global-json-input')?.click();
    });

    bindZaloButtons(panel);
  }

  function bindZaloButtons(panel) {
    panel.querySelectorAll('.m5-copy-zalo').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cls = btn.dataset.class;
        const state = Store.getState();
        const byClass = buildClassNoticeData(state);
        const list = byClass.get(cls) || [];
        const msg = buildZaloMessage(state.meta, cls, list);
        try {
          await U.copyToClipboard(msg);
          window.ExamApp.ui.toast(`Đã sao chép tin nhắn Zalo lớp ${cls}! Dán trực tiếp vào nhóm Zalo.`, 'success');
        } catch (err) {
          window.ExamApp.ui.toast('Không thể sao chép tự động, vui lòng thử lại.', 'error');
        }
      });
    });
  }

  return { render };
})();
