/* ============================================================
   MODULE 1: QUẢN LÝ DỮ LIỆU ĐẦU VÀO (module1_students.js)
   - Nhập file Excel/CSV (SMAS, vnEdu) hoặc dán trực tiếp từ Excel/Sheets
   - Tự động tách "Họ đệm" và "Tên", sắp xếp chuẩn localeCompare('vi')
   - Lọc, tìm kiếm, gắn thẻ Miễn thi / Khuyết tật / Tổ hợp môn GDPT 2018
   - Nút "Nạp dữ liệu mẫu" (~100 học sinh + 16 GV mẫu)
   ============================================================ */

window.ExamApp = window.ExamApp || {};

window.ExamApp.module1 = (function () {
  const U = window.ExamApp.utils;
  const Store = window.ExamApp.storage;

  let filters = {
    search: '',
    className: 'ALL',
    combo: 'ALL',
    special: 'ALL', // ALL | NORMAL | DISABILITY | EXEMPT
  };
  let selectedIds = new Set();

  function getFilteredStudents() {
    const state = Store.getState();
    const q = U.stripAccents(filters.search);
    return state.students.filter((s) => {
      if (filters.className !== 'ALL' && s.className !== filters.className) return false;
      if (filters.combo !== 'ALL') {
        if (filters.combo === '__EMPTY__') {
          if (s.subjectCombo) return false;
        } else if (s.subjectCombo !== filters.combo) {
          return false;
        }
      }
      if (filters.special === 'EXEMPT' && !s.isExempt) return false;
      if (filters.special === 'DISABILITY' && !s.isDisability) return false;
      if (filters.special === 'NORMAL' && (s.isExempt || s.isDisability)) return false;
      if (q) {
        const hay = U.stripAccents(`${s.fullName} ${s.studentCode} ${s.className} ${s.subjectCombo} ${s.note} ${s.sbd}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getUniqueClasses() {
    const state = Store.getState();
    return [...new Set(state.students.map((s) => s.className).filter(Boolean))].sort(U.compareVN);
  }

  /** Tách tên khối từ tên lớp (VD: "12A1" -> "12", "10C2" -> "10") */
  function getGradeFromClass(cls) {
    const m = String(cls || '').match(/^(\d{1,2})/);
    return m ? m[1] : '';
  }

  /** Áp dụng tổ hợp môn từ Ma trận theo lớp (giữ nguyên override nếu onlyEmpty=true) */
  function applyClassComboToStudents(className, combo, onlyEmpty) {
    const state = Store.getState();
    if (!state.classComboMatrix) state.classComboMatrix = {};
    state.classComboMatrix[className] = combo;
    let count = 0;
    state.students.forEach((s) => {
      if (s.className !== className) return;
      if (onlyEmpty && s.subjectCombo) return;
      s.subjectCombo = combo;
      count += 1;
    });
    Store.saveState();
    return count;
  }

  /** Áp dụng hàng loạt tổ hợp môn theo khối (VD: toàn bộ lớp 12) */
  function applyGradeComboToStudents(grade, combo, onlyEmpty) {
    const state = Store.getState();
    if (!state.classComboMatrix) state.classComboMatrix = {};
    let count = 0;
    const classes = getUniqueClasses().filter((c) => grade === 'ALL' || getGradeFromClass(c) === grade);
    classes.forEach((cls) => {
      count += applyClassComboToStudents(cls, combo, onlyEmpty);
    });
    return { classCount: classes.length, studentCount: count };
  }

  function sortAndSave(silent) {
    const state = Store.getState();
    state.students = U.sortStudentsVN(state.students);
    Store.saveState();
    if (!silent) {
      window.ExamApp.ui.toast('Đã sắp xếp theo bảng chữ cái tiếng Việt (Tên → Họ đệm → Lớp).', 'success');
    }
  }

  function render() {
    const panel = document.getElementById('panel-step-1');
    if (!panel) return;

    const state = Store.getState();
    const all = state.students;
    const filtered = getFilteredStudents();
    const classes = getUniqueClasses();
    const exemptCount = all.filter((s) => s.isExempt).length;
    const disabilityCount = all.filter((s) => s.isDisability).length;
    const eligibleCount = all.length - exemptCount;
    const activeCombos = [...new Set(all.map((s) => s.subjectCombo).filter(Boolean))];
    const allFilteredSelected = filtered.length > 0 && filtered.every((s) => selectedIds.has(s.id));

    panel.innerHTML = `
      <div class="panel-heading">
        <div>
          <h2>1. Quản lý dữ liệu đầu vào (Import &amp; Làm sạch dữ liệu)</h2>
          <p>Tải file Excel/CSV từ SMAS, vnEdu hoặc dán trực tiếp danh sách học sinh. Hệ thống tự tách <strong>Họ đệm</strong>, <strong>Tên</strong> và sắp xếp chuẩn tiếng Việt (A, Ă, Â, B, C, Đ…).</p>
        </div>
        <div class="heading-actions">
          <button type="button" class="btn btn-accent" id="m1-btn-sample">Nạp dữ liệu mẫu (100 HS)</button>
          <button type="button" class="btn btn-primary" id="m1-btn-import-excel">Tải Excel / CSV</button>
          <button type="button" class="btn btn-soft" id="m1-btn-paste">Dán từ Excel / Sheets</button>
          <input type="file" id="m1-file-input" accept=".xlsx,.xls,.csv" hidden />
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <span class="stat-label">Tổng học sinh</span>
          <span class="stat-value">${all.length}</span>
          <span class="stat-note">${classes.length} lớp khác nhau</span>
        </div>
        <div class="stat-card green">
          <span class="stat-label">Đủ điều kiện dự thi</span>
          <span class="stat-value">${eligibleCount}</span>
          <span class="stat-note">Sẽ được xếp phòng &amp; SBD</span>
        </div>
        <div class="stat-card teal">
          <span class="stat-label">Học sinh khuyết tật</span>
          <span class="stat-value">${disabilityCount}</span>
          <span class="stat-note">Ưu tiên xếp phòng tầng 1</span>
        </div>
        <div class="stat-card red">
          <span class="stat-label">Miễn thi</span>
          <span class="stat-value">${exemptCount}</span>
          <span class="stat-note">Loại khỏi phòng thi</span>
        </div>
        <div class="stat-card purple">
          <span class="stat-label">Tổ hợp môn (GDPT 2018)</span>
          <span class="stat-value">${activeCombos.length}</span>
          <span class="stat-note">Trên tổng ${state.subjectCombos.length} nhóm cấu hình</span>
        </div>
      </div>

      ${all.length > 0 && classes.length > 0 ? (() => {
        const grades = [...new Set(classes.map(getGradeFromClass).filter(Boolean))].sort(U.compareVN);
        const classCounts = {};
        all.forEach((s) => {
          classCounts[s.className || ''] = (classCounts[s.className || ''] || 0) + 1;
        });
        const matrix = state.classComboMatrix || {};
        return `
          <details class="card matrix-card" open>
            <summary class="card-header" style="cursor:pointer; user-select:none; list-style:none;">
              <h3>Ma trận tổ hợp môn theo lớp (${classes.length} lớp)</h3>
              <span class="form-hint">Áp dụng nhanh theo lớp hoặc cả khối — vẫn ghi đè riêng từng HS trong bảng</span>
            </summary>
            <div class="card-body">
              <div class="form-row" style="margin-bottom:10px; align-items:center; padding-bottom:8px; border-bottom:1px solid var(--border);">
                <span style="font-size:12px; font-weight:700; color:var(--primary);">Áp dụng theo khối:</span>
                <select class="form-control form-control-sm" id="m1-matrix-grade" style="width:120px;">
                  <option value="ALL">Tất cả khối</option>
                  ${grades.map((g) => `<option value="${U.escapeHtml(g)}">Khối ${U.escapeHtml(g)}</option>`).join('')}
                </select>
                <select class="form-control form-control-sm" id="m1-matrix-grade-combo" style="width:220px;">
                  <option value="">— Chọn tổ hợp —</option>
                  ${state.subjectCombos.map((cb) => `<option value="${U.escapeHtml(cb)}">${U.escapeHtml(cb)}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-sm btn-primary" id="m1-matrix-apply-grade">Áp dụng cho khối</button>
                <label class="inline-check" style="font-size:12px;">
                  <input type="checkbox" id="m1-matrix-only-empty" />
                  <span>Chỉ gắn cho HS chưa có tổ hợp</span>
                </label>
              </div>
              <div class="matrix-grid">
                ${classes.map((cls) => `
                  <div class="matrix-item">
                    <span class="matrix-class">${U.escapeHtml(cls)}</span>
                    <select class="form-control form-control-sm m1-matrix-cls-sel" data-cls="${U.escapeHtml(cls)}" title="Tổ hợp mặc định lớp ${U.escapeHtml(cls)}">
                      <option value="">— Mặc định —</option>
                      ${state.subjectCombos.map((cb) => `<option value="${U.escapeHtml(cb)}" ${matrix[cls] === cb ? 'selected' : ''}>${U.escapeHtml(cb)}</option>`).join('')}
                    </select>
                    <span class="matrix-count">${classCounts[cls] || 0} HS</span>
                  </div>
                `).join('')}
              </div>
            </div>
          </details>
        `;
      })() : ''}

      <div class="card">
        <div class="toolbar">
          <div class="toolbar-group">
            <input type="text" class="form-control form-control-sm" id="m1-search" style="width:210px" placeholder="Tìm tên, lớp, mã HS, ghi chú..." value="${U.escapeHtml(filters.search)}" />
            <select class="form-control form-control-sm" id="m1-filter-class" style="width:120px">
              <option value="ALL">Tất cả lớp</option>
              ${classes.map((c) => `<option value="${U.escapeHtml(c)}" ${filters.className === c ? 'selected' : ''}>Lớp ${U.escapeHtml(c)}</option>`).join('')}
            </select>
            <select class="form-control form-control-sm" id="m1-filter-combo" style="width:185px">
              <option value="ALL">Tất cả tổ hợp môn</option>
              <option value="__EMPTY__" ${filters.combo === '__EMPTY__' ? 'selected' : ''}>— Chưa gắn tổ hợp —</option>
              ${state.subjectCombos.map((cb) => `<option value="${U.escapeHtml(cb)}" ${filters.combo === cb ? 'selected' : ''}>${U.escapeHtml(cb)}</option>`).join('')}
            </select>
            <select class="form-control form-control-sm" id="m1-filter-special" style="width:150px">
              <option value="ALL" ${filters.special === 'ALL' ? 'selected' : ''}>Mọi trạng thái</option>
              <option value="NORMAL" ${filters.special === 'NORMAL' ? 'selected' : ''}>Dự thi bình thường</option>
              <option value="DISABILITY" ${filters.special === 'DISABILITY' ? 'selected' : ''}>Khuyết tật (tầng 1)</option>
              <option value="EXEMPT" ${filters.special === 'EXEMPT' ? 'selected' : ''}>Miễn thi</option>
            </select>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="m1-btn-add">+ Thêm HS</button>
            <button type="button" class="btn btn-sm" id="m1-btn-combos">Quản lý tổ hợp</button>
            <button type="button" class="btn btn-sm" id="m1-btn-sort">Sắp xếp A-B-C (vi)</button>
            <button type="button" class="btn btn-sm" id="m1-btn-template">File mẫu Excel</button>
            ${all.length ? '<button type="button" class="btn btn-sm btn-danger" id="m1-btn-clear">Xóa DS</button>' : ''}
          </div>
        </div>

        ${selectedIds.size > 0 ? `
          <div class="bulk-bar">
            <span>Đã chọn <strong>${selectedIds.size}</strong> học sinh</span>
            <div class="toolbar-group">
              <select class="form-control form-control-sm" id="m1-bulk-combo" style="width:190px">
                <option value="">-- Gắn tổ hợp hàng loạt --</option>
                ${state.subjectCombos.map((cb) => `<option value="${U.escapeHtml(cb)}">${U.escapeHtml(cb)}</option>`).join('')}
                <option value="__CLEAR__">(Bỏ gắn tổ hợp)</option>
              </select>
              <button type="button" class="btn btn-sm btn-soft" id="m1-bulk-apply-combo">Áp dụng</button>
              <button type="button" class="btn btn-sm" id="m1-bulk-disability">Gắn/Bỏ Khuyết tật</button>
              <button type="button" class="btn btn-sm" id="m1-bulk-exempt">Gắn/Bỏ Miễn thi</button>
              <button type="button" class="btn btn-sm btn-danger" id="m1-bulk-delete">Xóa đã chọn</button>
              <button type="button" class="btn btn-sm" id="m1-bulk-clear">Bỏ chọn</button>
            </div>
          </div>
        ` : ''}

        ${all.length === 0 ? `
          <div class="empty-state">
            <h3>Chưa có danh sách học sinh</h3>
            <p>Thầy/Cô có thể tải file Excel (.xlsx, .xls, .csv) theo mẫu SMAS/vnEdu, dán trực tiếp từ Excel/Google Sheets, hoặc nạp thử <strong>100 học sinh mẫu</strong>.</p>
            <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
              <button type="button" class="btn btn-accent" id="m1-empty-sample">Nạp dữ liệu mẫu (100 HS)</button>
              <button type="button" class="btn btn-primary" id="m1-empty-excel">Tải file Excel / CSV</button>
              <button type="button" class="btn" id="m1-empty-paste">Dán từ Excel / Sheets</button>
            </div>
          </div>
        ` : `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="text-center" style="width:36px">
                    <input type="checkbox" id="m1-check-all" ${allFilteredSelected ? 'checked' : ''} title="Chọn tất cả đang lọc" />
                  </th>
                  <th class="text-center" style="width:46px">STT</th>
                  <th style="width:100px">Mã HS</th>
                  <th>Họ đệm</th>
                  <th>Tên ▲</th>
                  <th class="text-center" style="width:100px">Ngày sinh</th>
                  <th class="text-center" style="width:62px">GT</th>
                  <th class="text-center" style="width:74px">Lớp</th>
                  <th style="width:190px">Tổ hợp / Môn tự chọn</th>
                  <th style="width:190px">Thẻ đặc biệt</th>
                  <th>Ghi chú</th>
                  <th class="text-center col-actions">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.length === 0 ? `
                  <tr><td colspan="12" class="text-center text-muted" style="padding:28px;">Không tìm thấy học sinh phù hợp bộ lọc hiện tại.</td></tr>
                ` : filtered.map((s, idx) => {
                  const rowCls = [
                    s.isExempt ? 'row-exempt' : '',
                    !s.isExempt && s.isDisability ? 'row-disability' : '',
                    selectedIds.has(s.id) ? 'row-selected' : '',
                  ].filter(Boolean).join(' ');
                  return `
                    <tr class="${rowCls}" data-id="${s.id}">
                      <td class="text-center">
                        <input type="checkbox" class="m1-row-check" data-id="${s.id}" ${selectedIds.has(s.id) ? 'checked' : ''} />
                      </td>
                      <td class="text-center text-muted">${idx + 1}</td>
                      <td class="font-mono" style="font-size:12px;">${U.escapeHtml(s.studentCode || '—')}</td>
                      <td>${U.escapeHtml(s.lastName)}</td>
                      <td class="fw-bold" style="color:${s.isExempt ? '#94a3b8' : 'var(--primary)'};">${U.escapeHtml(s.firstName)}</td>
                      <td class="text-center">${U.escapeHtml(s.dob || '')}</td>
                      <td class="text-center">${U.escapeHtml(s.gender || '')}</td>
                      <td class="text-center"><span class="badge badge-blue">${U.escapeHtml(s.className || '—')}</span></td>
                      <td>
                        <select class="form-control form-control-sm m1-inline-combo" data-id="${s.id}">
                          <option value="">— Chưa chọn —</option>
                          ${state.subjectCombos.map((cb) => `<option value="${U.escapeHtml(cb)}" ${s.subjectCombo === cb ? 'selected' : ''}>${U.escapeHtml(cb)}</option>`).join('')}
                          ${s.subjectCombo && !state.subjectCombos.includes(s.subjectCombo) ? `<option value="${U.escapeHtml(s.subjectCombo)}" selected>${U.escapeHtml(s.subjectCombo)}</option>` : ''}
                        </select>
                      </td>
                      <td>
                        <div style="display:flex; gap:4px; flex-wrap:wrap;">
                          <button type="button" class="tag-toggle ${s.isDisability ? 'active-disability' : ''}" data-action="toggle-disability" data-id="${s.id}" title="Ưu tiên xếp phòng tầng 1">Khuyết tật</button>
                          <button type="button" class="tag-toggle ${s.isExempt ? 'active-exempt' : ''}" data-action="toggle-exempt" data-id="${s.id}" title="Loại khỏi danh sách xếp phòng thi">Miễn thi</button>
                        </div>
                      </td>
                      <td style="max-width:170px; font-size:12px;" class="text-muted">${U.escapeHtml(s.note || '')}</td>
                      <td class="text-center col-actions">
                        <button type="button" class="btn btn-sm btn-icon" data-action="edit" data-id="${s.id}" title="Sửa">Sửa</button>
                        <button type="button" class="btn btn-sm btn-icon btn-danger" data-action="delete" data-id="${s.id}" title="Xóa">×</button>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
          <div class="toolbar" style="border-top:1px solid var(--border); border-bottom:none;">
            <span class="text-muted" style="font-size:12.5px;">
              Đang hiển thị <strong>${filtered.length}</strong> / <strong>${all.length}</strong> học sinh • Đã sắp xếp chuẩn tiếng Việt: <em>Tên → Họ đệm → Lớp</em>.
            </span>
            <button type="button" class="btn btn-primary" id="m1-btn-next">Tiếp tục: Bước 2 — Chia phòng &amp; SBD ›</button>
          </div>
        `}
      </div>
    `;

    bindEvents(panel);
  }

  function bindEvents(panel) {
    const fileInput = panel.querySelector('#m1-file-input');
    const triggerExcel = () => fileInput && fileInput.click();

    panel.querySelector('#m1-btn-sample')?.addEventListener('click', handleLoadSample);
    panel.querySelector('#m1-empty-sample')?.addEventListener('click', handleLoadSample);
    panel.querySelector('#m1-btn-import-excel')?.addEventListener('click', triggerExcel);
    panel.querySelector('#m1-empty-excel')?.addEventListener('click', triggerExcel);
    panel.querySelector('#m1-btn-paste')?.addEventListener('click', openPasteModal);
    panel.querySelector('#m1-empty-paste')?.addEventListener('click', openPasteModal);
    panel.querySelector('#m1-btn-add')?.addEventListener('click', () => openStudentModal(null));
    panel.querySelector('#m1-btn-combos')?.addEventListener('click', openCombosModal);
    panel.querySelector('#m1-btn-template')?.addEventListener('click', downloadSampleExcelTemplate);
    panel.querySelector('#m1-btn-sort')?.addEventListener('click', () => {
      sortAndSave(false);
      render();
      window.ExamApp.refreshStepper();
    });
    panel.querySelector('#m1-btn-clear')?.addEventListener('click', () => {
      if (!confirm('Xóa toàn bộ danh sách học sinh và kết quả chia phòng hiện tại?')) return;
      const state = Store.getState();
      state.students = [];
      state.rooms = [];
      state.assignments = {};
      selectedIds.clear();
      Store.saveState();
      render();
      window.ExamApp.refreshStepper();
      window.ExamApp.ui.toast('Đã xóa danh sách học sinh.', 'warning');
    });
    panel.querySelector('#m1-btn-next')?.addEventListener('click', () => window.ExamApp.goToStep(2));

    // Ma trận tổ hợp môn theo lớp / theo khối
    panel.querySelector('#m1-matrix-apply-grade')?.addEventListener('click', () => {
      const grade = panel.querySelector('#m1-matrix-grade')?.value || 'ALL';
      const combo = panel.querySelector('#m1-matrix-grade-combo')?.value || '';
      const onlyEmpty = Boolean(panel.querySelector('#m1-matrix-only-empty')?.checked);
      if (!combo) {
        window.ExamApp.ui.toast('Vui lòng chọn tổ hợp môn trước khi áp dụng cho khối.', 'warning');
        return;
      }
      const res = applyGradeComboToStudents(grade, combo, onlyEmpty);
      render();
      window.ExamApp.ui.toast(`Đã áp dụng "${combo}" cho ${res.classCount} lớp (${res.studentCount} HS).`, 'success');
    });

    panel.querySelectorAll('.m1-matrix-cls-sel').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const cls = e.target.dataset.cls;
        const combo = e.target.value;
        const onlyEmpty = Boolean(panel.querySelector('#m1-matrix-only-empty')?.checked);
        const count = applyClassComboToStudents(cls, combo, onlyEmpty);
        render();
        window.ExamApp.ui.toast(
          combo ? `Đã cập nhật tổ hợp lớp ${cls} (${count} HS).` : `Đã bỏ mặc định tổ hợp lớp ${cls}.`,
          'success'
        );
      });
    });

    // File input handler
    fileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const result = await U.readSpreadsheetFile(file);
        openImportMapperModal(result, file.name);
      } catch (err) {
        window.ExamApp.ui.toast('Lỗi đọc file: ' + err.message, 'error');
      }
    });

    // Filters
    const searchInput = panel.querySelector('#m1-search');
    searchInput?.addEventListener('input', (e) => {
      filters.search = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const next = document.getElementById('m1-search');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
    panel.querySelector('#m1-filter-class')?.addEventListener('change', (e) => {
      filters.className = e.target.value;
      render();
    });
    panel.querySelector('#m1-filter-combo')?.addEventListener('change', (e) => {
      filters.combo = e.target.value;
      render();
    });
    panel.querySelector('#m1-filter-special')?.addEventListener('change', (e) => {
      filters.special = e.target.value;
      render();
    });

    // Select all checkbox
    panel.querySelector('#m1-check-all')?.addEventListener('change', (e) => {
      const filtered = getFilteredStudents();
      if (e.target.checked) {
        filtered.forEach((s) => selectedIds.add(s.id));
      } else {
        filtered.forEach((s) => selectedIds.delete(s.id));
      }
      render();
    });

    // Row checkboxes
    panel.querySelectorAll('.m1-row-check').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const id = e.target.dataset.id;
        if (e.target.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        render();
      });
    });

    // Inline combo select
    panel.querySelectorAll('.m1-inline-combo').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const s = Store.getState().students.find((x) => x.id === e.target.dataset.id);
        if (!s) return;
        s.subjectCombo = e.target.value;
        Store.saveState();
        window.ExamApp.ui.toast(`Đã cập nhật tổ hợp cho ${s.fullName}.`, 'success');
      });
    });

    // Row actions
    panel.querySelectorAll('[data-action="toggle-disability"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = Store.getState().students.find((x) => x.id === btn.dataset.id);
        if (!s) return;
        s.isDisability = !s.isDisability;
        Store.saveState();
        render();
      });
    });
    panel.querySelectorAll('[data-action="toggle-exempt"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = Store.getState().students.find((x) => x.id === btn.dataset.id);
        if (!s) return;
        s.isExempt = !s.isExempt;
        if (s.isExempt) {
          s.roomId = '';
          s.sbd = '';
        }
        Store.saveState();
        render();
        window.ExamApp.refreshStepper();
      });
    });
    panel.querySelectorAll('[data-action="edit"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = Store.getState().students.find((x) => x.id === btn.dataset.id);
        if (s) openStudentModal(s);
      });
    });
    panel.querySelectorAll('[data-action="delete"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const state = Store.getState();
        const s = state.students.find((x) => x.id === btn.dataset.id);
        if (!s) return;
        if (!confirm(`Xóa học sinh "${s.fullName}" (lớp ${s.className})?`)) return;
        state.students = state.students.filter((x) => x.id !== s.id);
        state.rooms.forEach((r) => {
          r.studentIds = (r.studentIds || []).filter((id) => id !== s.id);
          if (r.layout && Array.isArray(r.layout.seats)) {
            r.layout.seats = r.layout.seats.map((id) => (id === s.id ? null : id));
          }
        });
        selectedIds.delete(s.id);
        Store.saveState();
        render();
        window.ExamApp.refreshStepper();
        window.ExamApp.ui.toast('Đã xóa học sinh.', 'warning');
      });
    });

    // Bulk bar actions
    panel.querySelector('#m1-bulk-apply-combo')?.addEventListener('click', () => {
      const val = panel.querySelector('#m1-bulk-combo')?.value;
      if (!val) {
        window.ExamApp.ui.toast('Vui lòng chọn tổ hợp cần gắn.', 'warning');
        return;
      }
      const state = Store.getState();
      state.students.forEach((s) => {
        if (selectedIds.has(s.id)) s.subjectCombo = val === '__CLEAR__' ? '' : val;
      });
      Store.saveState();
      render();
      window.ExamApp.ui.toast(`Đã cập nhật tổ hợp cho ${selectedIds.size} học sinh.`, 'success');
    });
    panel.querySelector('#m1-bulk-disability')?.addEventListener('click', () => {
      const state = Store.getState();
      const targets = state.students.filter((s) => selectedIds.has(s.id));
      const allOn = targets.every((s) => s.isDisability);
      targets.forEach((s) => { s.isDisability = !allOn; });
      Store.saveState();
      render();
      window.ExamApp.ui.toast(`${allOn ? 'Đã bỏ gắn' : 'Đã gắn'} thẻ Khuyết tật cho ${targets.length} HS.`, 'success');
    });
    panel.querySelector('#m1-bulk-exempt')?.addEventListener('click', () => {
      const state = Store.getState();
      const targets = state.students.filter((s) => selectedIds.has(s.id));
      const allOn = targets.every((s) => s.isExempt);
      targets.forEach((s) => {
        s.isExempt = !allOn;
        if (s.isExempt) { s.roomId = ''; s.sbd = ''; }
      });
      Store.saveState();
      render();
      window.ExamApp.refreshStepper();
      window.ExamApp.ui.toast(`${allOn ? 'Đã bỏ gắn' : 'Đã gắn'} thẻ Miễn thi cho ${targets.length} HS.`, 'success');
    });
    panel.querySelector('#m1-bulk-delete')?.addEventListener('click', () => {
      if (!confirm(`Xóa ${selectedIds.size} học sinh đã chọn?`)) return;
      const state = Store.getState();
      state.students = state.students.filter((s) => !selectedIds.has(s.id));
      selectedIds.clear();
      Store.saveState();
      render();
      window.ExamApp.refreshStepper();
      window.ExamApp.ui.toast('Đã xóa các học sinh đã chọn.', 'warning');
    });
    panel.querySelector('#m1-bulk-clear')?.addEventListener('click', () => {
      selectedIds.clear();
      render();
    });
  }

  /** Nạp 100 học sinh mẫu + 16 GV coi thi mẫu */
  function handleLoadSample() {
    const state = Store.getState();
    if (state.students.length > 0) {
      if (!confirm('Nạp dữ liệu mẫu sẽ thay thế danh sách hiện tại bằng 100 học sinh mẫu (5 lớp) và 16 giáo viên mẫu. Tiếp tục?')) return;
    }
    state.students = window.ExamApp.sampleData.getSampleStudents();
    state.proctors = window.ExamApp.sampleData.getSampleProctors();
    state.rooms = [];
    state.assignments = {};
    selectedIds.clear();
    filters = { search: '', className: 'ALL', combo: 'ALL', special: 'ALL' };
    Store.saveState();
    render();
    window.ExamApp.refreshStepper();
    window.ExamApp.ui.toast('Đã nạp 100 học sinh mẫu (5 lớp 12A1–12A5) và 16 giáo viên mẫu!', 'success');
  }

  /** Tải file Excel mẫu chuẩn SMAS / vnEdu */
  function downloadSampleExcelTemplate() {
    try {
      const rows = [
        ['STT', 'Mã HS', 'Họ và tên', 'Ngày sinh', 'Giới tính', 'Lớp', 'Tổ hợp môn', 'Ghi chú'],
        [1, 'NVH001', 'Nguyễn Hoài An', '12/03/2009', 'Nam', '12A1', 'KHTN 1 (Lý-Hóa-Sinh)', ''],
        [2, 'NVH002', 'Trần Ngọc Ánh', '25/07/2009', 'Nữ', '12A1', 'KHTN 2 (Lý-Hóa-Tin)', ''],
        [3, 'NVH003', 'Lê Minh Ân', '04/11/2009', 'Nam', '12A2', 'KHXH 1 (Sử-Địa-GDKTPL)', 'Khuyết tật'],
        [4, 'NVH004', 'Đỗ Tiến Đạt', '21/08/2009', 'Nam', '12A3', 'KHXH 2 (Sử-Địa-CN)', 'Miễn thi'],
      ];
      U.downloadExcel([{ name: 'DanhSachHS', rows, colWidths: [6, 12, 24, 14, 10, 8, 24, 18] }], 'iPhongThi_Mau_Danh_Sach_HS.xlsx');
      window.ExamApp.ui.toast('Đã tải xuống file mẫu Excel.', 'success');
    } catch (err) {
      window.ExamApp.ui.toast(err.message, 'error');
    }
  }

  /** Mở modal Dán trực tiếp từ Excel / Google Sheets */
  function openPasteModal() {
    const bodyHtml = `
      <div class="alert alert-info">
        <div>
          <strong>Hướng dẫn nhanh:</strong> Chọn và copy (Ctrl+C) các dòng trong Excel / Google Sheets / SMAS / vnEdu rồi dán (Ctrl+V) vào ô dưới đây. Hỗ trợ tự động nhận diện dòng tiêu đề hoặc dán không có tiêu đề theo thứ tự: <code>Họ tên | Ngày sinh | Lớp | Giới tính | Tổ hợp | Ghi chú</code>.
        </div>
      </div>
      <div class="form-group">
        <label for="paste-textarea">Dữ liệu sao chép từ Excel / Google Sheets</label>
        <textarea id="paste-textarea" class="form-control" style="min-height:190px; font-family:Consolas, monospace; font-size:12.5px;" placeholder="Nguyễn Văn An	12/03/2009	12A1	Nam	KHTN 1 (Lý-Hóa-Sinh)
Trần Thị Bình	25/07/2009	12A1	Nữ	KHTN 2 (Lý-Hóa-Tin)"></textarea>
      </div>
      <div class="form-row">
        <label class="inline-check">
          <input type="checkbox" id="paste-has-header" checked />
          <span>Tự nhận diện nếu dòng đầu là tiêu đề cột</span>
        </label>
      </div>
      <div class="form-row" style="margin-top:10px;">
        <label class="inline-check">
          <input type="radio" name="paste-mode" value="append" checked />
          <span>Nối thêm vào danh sách hiện có</span>
        </label>
        <label class="inline-check">
          <input type="radio" name="paste-mode" value="replace" />
          <span>Thay thế toàn bộ danh sách hiện tại</span>
        </label>
      </div>
      <div id="paste-preview" style="margin-top:12px;"></div>
    `;

    const footerHtml = `
      <button type="button" class="btn" data-close-modal>Hủy</button>
      <button type="button" class="btn btn-primary" id="btn-confirm-paste">Kiểm tra cột &amp; Nhập</button>
    `;

    const modal = window.ExamApp.ui.openModal('Dán danh sách từ Excel / Google Sheets', bodyHtml, footerHtml, true);
    const ta = modal.querySelector('#paste-textarea');
    const preview = modal.querySelector('#paste-preview');

    ta.addEventListener('input', () => {
      const rows = U.parsePastedTable(ta.value);
      if (!rows.length) {
        preview.innerHTML = '';
        return;
      }
      preview.innerHTML = `<span class="badge badge-green">Đã nhận diện ${rows.length} dòng × tối đa ${Math.max(...rows.map((r) => r.length))} cột</span>`;
    });

    modal.querySelector('#btn-confirm-paste').addEventListener('click', () => {
      const rows = U.parsePastedTable(ta.value);
      if (!rows.length) {
        window.ExamApp.ui.toast('Vui lòng dán dữ liệu trước khi nhập.', 'warning');
        return;
      }
      const mode = modal.querySelector('input[name="paste-mode"]:checked').value;
      const autoHeader = modal.querySelector('#paste-has-header').checked;
      window.ExamApp.ui.closeModal();
      openImportMapperModal({ sheetNames: ['Dữ liệu dán'], sheets: { 'Dữ liệu dán': rows } }, 'Dữ liệu dán', mode, autoHeader);
    });
  }

  /** Modal ánh xạ cột linh hoạt cho cả Excel/CSV và dữ liệu dán */
  function openImportMapperModal(workbookData, sourceLabel, defaultMode, defaultAutoHeader) {
    const sheetNames = workbookData.sheetNames;
    let activeSheet = sheetNames[0];
    let rows = workbookData.sheets[activeSheet] || [];

    // Tự động tìm dòng tiêu đề trong 10 dòng đầu
    function detectHeaderRowIdx(sheetRows) {
      for (let i = 0; i < Math.min(10, sheetRows.length); i++) {
        if (U.looksLikeHeaderRow(sheetRows[i])) return i;
      }
      return -1;
    }

    let headerRowIdx = defaultAutoHeader === false ? -1 : detectHeaderRowIdx(rows);
    const colCount = Math.max(1, ...rows.slice(0, 30).map((r) => r.length));

    function buildInitialMapping() {
      if (headerRowIdx >= 0 && rows[headerRowIdx]) {
        return U.detectStudentColumnMapping(rows[headerRowIdx]);
      }
      // Mặc định thông minh nếu không có tiêu đề
      return {
        studentCode: -1,
        fullName: 0,
        lastName: -1,
        firstName: -1,
        dob: colCount > 1 ? 1 : -1,
        className: colCount > 2 ? 2 : -1,
        gender: colCount > 3 ? 3 : -1,
        subjectCombo: colCount > 4 ? 4 : -1,
        note: colCount > 5 ? 5 : -1,
      };
    }

    let mapping = buildInitialMapping();

    function renderMapperContent(modal) {
      const sampleRow = rows[headerRowIdx >= 0 ? headerRowIdx + 1 : 0] || [];
      const headerRow = headerRowIdx >= 0 ? (rows[headerRowIdx] || []) : [];

      const colOptions = (selectedIdx) => {
        let html = `<option value="-1" ${selectedIdx === -1 ? 'selected' : ''}>— Không dùng —</option>`;
        for (let i = 0; i < colCount; i++) {
          const label = headerRow[i] ? `Cột ${i + 1}: ${headerRow[i]}` : `Cột ${i + 1} (${String(sampleRow[i] ?? '').slice(0, 18)})`;
          html += `<option value="${i}" ${selectedIdx === i ? 'selected' : ''}>${U.escapeHtml(label)}</option>`;
        }
        return html;
      };

      const dataStart = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
      const previewRows = rows.slice(dataStart, dataStart + 5);

      modal.querySelector('#mapper-content').innerHTML = `
        <div class="grid-2" style="margin-bottom:10px;">
          ${sheetNames.length > 1 ? `
            <div class="form-group">
              <label>Chọn sheet Excel</label>
              <select class="form-control form-control-sm" id="map-sheet">
                ${sheetNames.map((n) => `<option value="${U.escapeHtml(n)}" ${n === activeSheet ? 'selected' : ''}>${U.escapeHtml(n)}</option>`).join('')}
              </select>
            </div>
          ` : ''}
          <div class="form-group">
            <label>Dòng tiêu đề</label>
            <select class="form-control form-control-sm" id="map-header-row">
              <option value="-1" ${headerRowIdx === -1 ? 'selected' : ''}>Không có tiêu đề (dữ liệu từ dòng 1)</option>
              ${rows.slice(0, 10).map((r, i) => `<option value="${i}" ${headerRowIdx === i ? 'selected' : ''}>Dòng ${i + 1}: ${U.escapeHtml(r.slice(0, 4).join(' | ').slice(0, 50))}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="grid-3">
          <div class="form-group"><label>Họ và tên (ghép sẵn)</label><select class="form-control form-control-sm map-field" data-field="fullName">${colOptions(mapping.fullName)}</select></div>
          <div class="form-group"><label>Họ đệm (nếu tách cột)</label><select class="form-control form-control-sm map-field" data-field="lastName">${colOptions(mapping.lastName)}</select></div>
          <div class="form-group"><label>Tên (nếu tách cột)</label><select class="form-control form-control-sm map-field" data-field="firstName">${colOptions(mapping.firstName)}</select></div>
          <div class="form-group"><label>Lớp</label><select class="form-control form-control-sm map-field" data-field="className">${colOptions(mapping.className)}</select></div>
          <div class="form-group"><label>Ngày sinh</label><select class="form-control form-control-sm map-field" data-field="dob">${colOptions(mapping.dob)}</select></div>
          <div class="form-group"><label>Giới tính</label><select class="form-control form-control-sm map-field" data-field="gender">${colOptions(mapping.gender)}</select></div>
          <div class="form-group"><label>Mã học sinh</label><select class="form-control form-control-sm map-field" data-field="studentCode">${colOptions(mapping.studentCode)}</select></div>
          <div class="form-group"><label>Tổ hợp / Môn tự chọn</label><select class="form-control form-control-sm map-field" data-field="subjectCombo">${colOptions(mapping.subjectCombo)}</select></div>
          <div class="form-group"><label>Ghi chú (tự nhận Khuyết tật / Miễn thi)</label><select class="form-control form-control-sm map-field" data-field="note">${colOptions(mapping.note)}</select></div>
        </div>

        <div class="form-row" style="margin: 6px 0 12px;">
          <label class="inline-check"><input type="radio" name="map-mode" value="replace" ${defaultMode === 'replace' ? 'checked' : ''} /><span>Thay thế danh sách hiện tại</span></label>
          <label class="inline-check"><input type="radio" name="map-mode" value="append" ${defaultMode !== 'replace' ? 'checked' : ''} /><span>Nối thêm vào danh sách hiện có</span></label>
        </div>

        <div style="font-size:12px; font-weight:700; color:var(--primary); margin-bottom:6px;">Xem trước ${previewRows.length} dòng đầu (tổng khoảng ${Math.max(0, rows.length - dataStart)} dòng dữ liệu):</div>
        <div class="table-wrap" style="max-height:200px; border:1px solid var(--border); border-radius:6px;">
          <table class="data-table">
            <thead><tr><th>#</th>${Array.from({ length: colCount }, (_, i) => `<th>Cột ${i + 1}</th>`).join('')}</tr></thead>
            <tbody>
              ${previewRows.map((r, ri) => `<tr><td>${dataStart + ri + 1}</td>${Array.from({ length: colCount }, (_, ci) => `<td>${U.escapeHtml(r[ci] instanceof Date ? U.formatDateVN(r[ci]) : (r[ci] ?? ''))}</td>`).join('')}</tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;

      modal.querySelector('#map-sheet')?.addEventListener('change', (e) => {
        activeSheet = e.target.value;
        rows = workbookData.sheets[activeSheet] || [];
        headerRowIdx = detectHeaderRowIdx(rows);
        mapping = buildInitialMapping();
        renderMapperContent(modal);
      });
      modal.querySelector('#map-header-row')?.addEventListener('change', (e) => {
        headerRowIdx = parseInt(e.target.value, 10);
        mapping = buildInitialMapping();
        renderMapperContent(modal);
      });
      modal.querySelectorAll('.map-field').forEach((sel) => {
        sel.addEventListener('change', (e) => {
          mapping[e.target.dataset.field] = parseInt(e.target.value, 10);
        });
      });
    }

    const modal = window.ExamApp.ui.openModal(
      `Ghép cột dữ liệu — ${sourceLabel}`,
      '<div id="mapper-content"></div>',
      '<button type="button" class="btn" data-close-modal>Hủy</button><button type="button" class="btn btn-primary" id="btn-do-import">Xác nhận nhập &amp; Sắp xếp</button>',
      true
    );
    renderMapperContent(modal);

    modal.querySelector('#btn-do-import').addEventListener('click', () => {
      if (mapping.fullName === -1 && mapping.firstName === -1 && mapping.lastName === -1) {
        window.ExamApp.ui.toast('Vui lòng chọn ít nhất cột "Họ và tên" (hoặc "Họ đệm" + "Tên").', 'warning');
        return;
      }
      const mode = modal.querySelector('input[name="map-mode"]:checked')?.value || 'append';
      const dataStart = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
      const imported = [];
      const state = Store.getState();

      for (let i = dataStart; i < rows.length; i++) {
        const r = rows[i];
        if (!r || r.every((cell) => String(cell ?? '').trim() === '')) continue;

        let rawName = '';
        if (mapping.fullName >= 0) {
          rawName = U.normalizeSpaces(r[mapping.fullName]);
        } else {
          const ho = mapping.lastName >= 0 ? U.normalizeSpaces(r[mapping.lastName]) : '';
          const ten = mapping.firstName >= 0 ? U.normalizeSpaces(r[mapping.firstName]) : '';
          rawName = U.joinVietnameseName(ho, ten);
        }
        if (!rawName) continue;

        // Bỏ qua dòng tổng kết phổ biến trong SMAS/vnEdu
        const nameLower = U.stripAccents(rawName);
        if (nameLower.startsWith('tong cong') || nameLower.startsWith('tong so')) continue;

        const split = U.splitVietnameseName(rawName);
        const note = mapping.note >= 0 ? U.normalizeSpaces(r[mapping.note]) : '';
        const noteNorm = U.stripAccents(note);
        const comboRaw = mapping.subjectCombo >= 0 ? U.normalizeSpaces(r[mapping.subjectCombo]) : '';
        if (comboRaw && !state.subjectCombos.includes(comboRaw)) {
          state.subjectCombos.push(comboRaw);
        }

        imported.push({
          id: U.uid('hs'),
          studentCode: mapping.studentCode >= 0 ? U.normalizeSpaces(r[mapping.studentCode]) : '',
          fullName: split.fullName,
          lastName: split.lastName,
          firstName: split.firstName,
          dob: mapping.dob >= 0 ? U.formatDateVN(r[mapping.dob]) : '',
          gender: mapping.gender >= 0 ? U.normalizeSpaces(r[mapping.gender]) : '',
          className: mapping.className >= 0 ? U.normalizeSpaces(r[mapping.className]).toUpperCase() : '',
          subjectCombo: comboRaw,
          note,
          isExempt: noteNorm.includes('mien thi') || noteNorm.includes('bao luu'),
          isDisability: noteNorm.includes('khuyet tat') || noteNorm.includes('tang 1'),
          roomId: '',
          sbd: '',
        });
      }

      if (!imported.length) {
        window.ExamApp.ui.toast('Không có dòng học sinh hợp lệ nào để nhập.', 'warning');
        return;
      }

      if (mode === 'replace') {
        state.students = imported;
        state.rooms = [];
        state.assignments = {};
        selectedIds.clear();
      } else {
        state.students = state.students.concat(imported);
      }

      sortAndSave(true);
      window.ExamApp.ui.closeModal();
      render();
      window.ExamApp.refreshStepper();
      window.ExamApp.ui.toast(`Đã nhập ${imported.length} học sinh và sắp xếp chuẩn tiếng Việt!`, 'success');
    });
  }

  /** Modal thêm / sửa học sinh thủ công */
  function openStudentModal(student) {
    const state = Store.getState();
    const isEdit = Boolean(student);
    const s = student || {
      studentCode: '', fullName: '', dob: '', gender: 'Nam', className: '', subjectCombo: '', note: '', isDisability: false, isExempt: false,
    };

    const bodyHtml = `
      <div class="grid-2">
        <div class="form-group">
          <label>Họ và tên *</label>
          <input type="text" class="form-control" id="st-fullname" value="${U.escapeHtml(s.fullName)}" placeholder="Ví dụ: Nguyễn Minh Ân" />
        </div>
        <div class="form-group">
          <label>Lớp *</label>
          <input type="text" class="form-control" id="st-class" value="${U.escapeHtml(s.className)}" placeholder="Ví dụ: 12A1" />
        </div>
        <div class="form-group">
          <label>Mã học sinh</label>
          <input type="text" class="form-control" id="st-code" value="${U.escapeHtml(s.studentCode)}" placeholder="VD: NVH26001" />
        </div>
        <div class="form-group">
          <label>Ngày sinh</label>
          <input type="text" class="form-control" id="st-dob" value="${U.escapeHtml(s.dob)}" placeholder="dd/mm/yyyy" />
        </div>
        <div class="form-group">
          <label>Giới tính</label>
          <select class="form-control" id="st-gender">
            <option value="Nam" ${s.gender === 'Nam' ? 'selected' : ''}>Nam</option>
            <option value="Nữ" ${s.gender === 'Nữ' ? 'selected' : ''}>Nữ</option>
            <option value="" ${!s.gender ? 'selected' : ''}>Khác / Trống</option>
          </select>
        </div>
        <div class="form-group">
          <label>Tổ hợp môn (GDPT 2018)</label>
          <select class="form-control" id="st-combo">
            <option value="">— Chưa chọn —</option>
            ${state.subjectCombos.map((cb) => `<option value="${U.escapeHtml(cb)}" ${s.subjectCombo === cb ? 'selected' : ''}>${U.escapeHtml(cb)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group">
        <label>Ghi chú</label>
        <input type="text" class="form-control" id="st-note" value="${U.escapeHtml(s.note)}" placeholder="Ví dụ: Khiếm thị nhẹ, ngồi bàn đầu..." />
      </div>
      <div class="form-row" style="gap:20px;">
        <label class="inline-check"><input type="checkbox" id="st-disability" ${s.isDisability ? 'checked' : ''} /><span>Khuyết tật (ưu tiên xếp tầng 1)</span></label>
        <label class="inline-check"><input type="checkbox" id="st-exempt" ${s.isExempt ? 'checked' : ''} /><span>Miễn thi (không xếp phòng)</span></label>
      </div>
    `;

    const modal = window.ExamApp.ui.openModal(
      isEdit ? 'Chỉnh sửa thông tin học sinh' : 'Thêm học sinh mới',
      bodyHtml,
      '<button type="button" class="btn" data-close-modal>Hủy</button><button type="button" class="btn btn-primary" id="btn-save-student">Lưu</button>'
    );

    modal.querySelector('#btn-save-student').addEventListener('click', () => {
      const rawName = U.normalizeSpaces(modal.querySelector('#st-fullname').value);
      const className = U.normalizeSpaces(modal.querySelector('#st-class').value).toUpperCase();
      if (!rawName) {
        window.ExamApp.ui.toast('Vui lòng nhập Họ và tên học sinh.', 'warning');
        return;
      }
      const split = U.splitVietnameseName(rawName);
      const updated = {
        studentCode: U.normalizeSpaces(modal.querySelector('#st-code').value),
        fullName: split.fullName,
        lastName: split.lastName,
        firstName: split.firstName,
        dob: U.formatDateVN(modal.querySelector('#st-dob').value),
        gender: modal.querySelector('#st-gender').value,
        className,
        subjectCombo: modal.querySelector('#st-combo').value,
        note: U.normalizeSpaces(modal.querySelector('#st-note').value),
        isDisability: modal.querySelector('#st-disability').checked,
        isExempt: modal.querySelector('#st-exempt').checked,
      };
      if (isEdit) {
        Object.assign(student, updated);
        if (student.isExempt) { student.roomId = ''; student.sbd = ''; }
      } else {
        state.students.push({ id: U.uid('hs'), ...updated, roomId: '', sbd: '' });
      }
      sortAndSave(true);
      window.ExamApp.ui.closeModal();
      render();
      window.ExamApp.refreshStepper();
      window.ExamApp.ui.toast(isEdit ? 'Đã cập nhật thông tin học sinh.' : 'Đã thêm học sinh mới.', 'success');
    });
  }

  /** Modal quản lý danh sách tổ hợp môn tự chọn (GDPT 2018) */
  function openCombosModal() {
    const state = Store.getState();
    const modal = window.ExamApp.ui.openModal(
      'Quản lý danh sách Tổ hợp / Môn tự chọn (GDPT 2018)',
      `
        <p class="text-muted" style="font-size:13px; margin-bottom:10px;">Mỗi dòng là một tổ hợp môn hoặc nhóm môn tự chọn (ví dụ: <em>KHTN 1 (Lý-Hóa-Sinh)</em>, <em>KHXH 1 (Sử-Địa-GDKTPL)</em>).</p>
        <textarea id="combos-textarea" class="form-control" style="min-height:170px;">${U.escapeHtml(state.subjectCombos.join('\n'))}</textarea>
      `,
      '<button type="button" class="btn" data-close-modal>Hủy</button><button type="button" class="btn btn-primary" id="btn-save-combos">Lưu danh sách</button>'
    );
    modal.querySelector('#btn-save-combos').addEventListener('click', () => {
      const lines = modal.querySelector('#combos-textarea').value
        .split('\n')
        .map((l) => U.normalizeSpaces(l))
        .filter(Boolean);
      state.subjectCombos = [...new Set(lines)];
      Store.saveState();
      window.ExamApp.ui.closeModal();
      render();
      window.ExamApp.ui.toast('Đã cập nhật danh sách tổ hợp môn.', 'success');
    });
  }

  return { render };
})();
