/* ============================================================
   TRA CỨU NHANH PHÒNG THI (lookup.js)
   Giữ tương thích các ID: #searchInput, #searchBtn, #result
   và định dạng examData.json, schedule.json
   ============================================================ */

window.ExamApp = window.ExamApp || {};

window.ExamApp.lookup = (function () {
  const U = window.ExamApp.utils;
  const Store = window.ExamApp.storage;

  let externalExamData = null;
  let externalScheduleData = null;

  /** Chuẩn hóa danh sách thí sinh từ cả dữ liệu sống hoặc examData.json (object/array) */
  function getLookupRecords() {
    if (externalExamData) {
      const list = Array.isArray(externalExamData)
        ? externalExamData
        : (Array.isArray(externalExamData.students) ? externalExamData.students : (Array.isArray(externalExamData.lookupIndex) ? externalExamData.lookupIndex : []));
      return list.map((item) => ({
        sbd: item.sbd || '',
        studentCode: item.studentCode || item.maHS || '',
        fullName: item.fullName || item.hoTen || item.name || '',
        dob: item.dob || item.ngaySinh || '',
        className: item.className || item.lop || '',
        subjectCombo: item.subjectCombo || item.toHop || '',
        roomName: item.roomName || item.room || item.phongThi || '',
        floor: item.floor ?? item.tang ?? '',
        seat: item.seat || item.viTri || '',
        note: item.note || item.ghiChu || '',
        isExempt: Boolean(item.isExempt),
      }));
    }
    return Store.buildExamDataJSON().students;
  }

  /** Chuẩn hóa danh sách ca thi từ schedule.json hoặc state */
  function getScheduleSessions() {
    if (externalScheduleData) {
      return Array.isArray(externalScheduleData)
        ? externalScheduleData
        : (Array.isArray(externalScheduleData.sessions) ? externalScheduleData.sessions : []);
    }
    return Store.buildScheduleJSON().sessions;
  }

  function performSearch() {
    const input = document.getElementById('searchInput');
    const resultEl = document.getElementById('result');
    const clearBtn = document.getElementById('lookupClearBtn');
    if (!input || !resultEl) return;

    const raw = U.normalizeSpaces(input.value);
    if (!raw) {
      resultEl.hidden = true;
      resultEl.innerHTML = '';
      if (clearBtn) clearBtn.hidden = true;
      return;
    }

    const q = U.stripAccents(raw);
    const records = getLookupRecords();
    const sessions = getScheduleSessions();

    if (!records.length) {
      resultEl.hidden = false;
      if (clearBtn) clearBtn.hidden = false;
      resultEl.innerHTML = '<div class="text-muted">Chưa có dữ liệu thí sinh. Hãy nhập danh sách ở Bước 1 hoặc nạp <code>examData.json</code>.</div>';
      return;
    }

    const matches = records.filter((r) => {
      const hay = U.stripAccents(`${r.sbd} ${r.studentCode} ${r.fullName} ${r.className} ${r.roomName}`);
      return hay.includes(q);
    });

    resultEl.hidden = false;
    if (clearBtn) clearBtn.hidden = false;

    if (!matches.length) {
      resultEl.innerHTML = `<div class="text-danger">Không tìm thấy thí sinh nào khớp với "<strong>${U.escapeHtml(raw)}</strong>".</div>`;
      return;
    }

    const shown = matches.slice(0, 30);
    const sessionNames = sessions.map((s) => s.name).filter(Boolean);

    resultEl.innerHTML = `
      <div style="font-size:12px; color:var(--text-muted); margin-bottom:6px;">
        Tìm thấy <strong>${matches.length}</strong> kết quả${matches.length > 30 ? ' (hiển thị 30 dòng đầu)' : ''}${sessionNames.length ? ` • Lịch thi: ${U.escapeHtml(sessionNames.join(' | '))}` : ''}
      </div>
      <div class="table-wrap" style="max-height:240px; border:1px solid var(--border); border-radius:4px;">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:105px;">SBD</th>
              <th>Họ và tên</th>
              <th class="text-center" style="width:70px;">Lớp</th>
              <th class="text-center" style="width:92px;">Ngày sinh</th>
              <th class="text-center" style="width:100px;">Phòng thi</th>
              <th class="text-center" style="width:62px;">Tầng</th>
              <th>Vị trí ngồi</th>
              <th>Tổ hợp / Ghi chú</th>
            </tr>
          </thead>
          <tbody>
            ${shown.map((r) => `
              <tr class="${r.isExempt ? 'row-exempt' : ''}">
                <td class="font-mono" style="color:var(--primary);">${U.escapeHtml(r.isExempt ? 'Miễn thi' : (r.sbd || '—'))}</td>
                <td class="fw-semi">${U.escapeHtml(r.fullName)}</td>
                <td class="text-center">${U.escapeHtml(r.className || '—')}</td>
                <td class="text-center">${U.escapeHtml(r.dob || '—')}</td>
                <td class="text-center fw-bold">${U.escapeHtml(r.roomName || 'Chưa xếp')}</td>
                <td class="text-center">${r.floor !== '' ? U.escapeHtml(r.floor) : '—'}</td>
                <td>${U.escapeHtml(r.seat || '—')}</td>
                <td style="font-size:11.5px;">${U.escapeHtml([r.subjectCombo, r.note].filter(Boolean).join(' • ') || '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function updateSourceLabel() {
    const label = document.getElementById('lookupSourceLabel');
    if (!label) return;
    if (externalExamData) {
      label.textContent = externalScheduleData
        ? 'Nguồn: examData.json + schedule.json'
        : 'Nguồn: examData.json';
    } else {
      label.textContent = 'Nguồn: dữ liệu hiện tại';
    }
  }

  /** Tự động thử nạp examData.json / schedule.json nếu có sẵn cạnh index.html khi chạy qua HTTP */
  async function tryAutoloadStaticJson() {
    if (!location.protocol.startsWith('http')) return;
    try {
      const res = await fetch('./examData.json', { cache: 'no-store' });
      if (res.ok) {
        externalExamData = await res.json();
      }
    } catch (_) {
      // Không có file tĩnh đi kèm -> dùng dữ liệu localStorage bình thường
    }
    try {
      const res2 = await fetch('./schedule.json', { cache: 'no-store' });
      if (res2.ok) {
        externalScheduleData = await res2.json();
      }
    } catch (_) {
      // Tùy chọn
    }
    updateSourceLabel();
  }

  function init() {
    const input = document.getElementById('searchInput');
    const btn = document.getElementById('searchBtn');
    const clearBtn = document.getElementById('lookupClearBtn');
    const resultEl = document.getElementById('result');

    btn?.addEventListener('click', performSearch);
    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') performSearch();
    });
    clearBtn?.addEventListener('click', () => {
      if (input) input.value = '';
      if (resultEl) { resultEl.hidden = true; resultEl.innerHTML = ''; }
      clearBtn.hidden = true;
    });

    updateSourceLabel();
    tryAutoloadStaticJson();
  }

  function clearExternalData() {
    externalExamData = null;
    externalScheduleData = null;
    updateSourceLabel();
  }

  return {
    init,
    performSearch,
    clearExternalData,
  };
})();
