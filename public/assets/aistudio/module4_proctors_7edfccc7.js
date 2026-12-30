/* ============================================================
   MODULE 4: PHÂN CÔNG GIÁM THỊ (module4_proctors.js)
   - Nhập / dán danh sách GV (Họ tên, Lớp CN/đang dạy, Số ca tối đa)
   - Phân công tự động 1 hoặc 2 giám thị mỗi phòng theo từng ca
   - Ràng buộc: KHÔNG xếp GV coi đúng lớp đang dạy/CN, cân bằng số ca
   - Cho phép chỉnh sửa thủ công kèm cảnh báo xung đột trực tiếp
   ============================================================ */

window.ExamApp = window.ExamApp || {};

window.ExamApp.module4 = (function () {
  const U = window.ExamApp.utils;
  const Store = window.ExamApp.storage;

  /** Lấy tập hợp các lớp có học sinh trong 1 phòng thi */
  function getRoomClassSet(room, studentMap) {
    const set = new Set();
    (room.studentIds || []).forEach((sid) => {
      const st = studentMap[sid];
      if (st && st.className) set.add(st.className.toUpperCase());
    });
    return set;
  }

  /** Kiểm tra GV có dạy/chủ nhiệm lớp nào trong phòng không */
  function getClassConflicts(proctor, roomClassSet) {
    if (!proctor || !Array.isArray(proctor.teachingClasses)) return [];
    return proctor.teachingClasses.filter((cls) => roomClassSet.has(cls.toUpperCase()));
  }

  /** Thuật toán phân công tự động cân bằng số ca và tránh lớp dạy/CN */
  function runAutoAssign() {
    const state = Store.getState();
    const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
    const proctors = state.proctors;
    const cfg = state.proctorConfig;
    const perRoom = Math.max(1, Math.min(2, Number(cfg.proctorsPerRoom) || 2));

    if (!rooms.length) {
      window.ExamApp.ui.toast('Chưa có phòng thi nào được chia (vui lòng làm Bước 2 trước).', 'warning');
      return;
    }
    if (!proctors.length) {
      window.ExamApp.ui.toast('Chưa có danh sách giáo viên coi thi. Hãy thêm, dán hoặc nạp GV mẫu!', 'warning');
      return;
    }

    const studentMap = {};
    state.students.forEach((s) => { studentMap[s.id] = s; });

    // Tính số ca đã phân công cho mỗi GV
    const loadCount = {};
    proctors.forEach((p) => { loadCount[p.id] = 0; });

    const newAssignments = {};
    let classConflictFallbackCount = 0;
    let overMaxCount = 0;
    let emptySlots = 0;

    cfg.sessions.forEach((sess) => {
      newAssignments[sess.id] = {};
      const usedInSession = new Set();
      // Xáo trộn thứ tự phòng để tăng độ ngẫu nhiên công bằng
      const shuffledRooms = U.shuffle(rooms);

      shuffledRooms.forEach((room) => {
        const roomClasses = getRoomClassSet(room, studentMap);
        const slotProctors = [];

        for (let slot = 0; slot < perRoom; slot++) {
          // Ứng viên chưa trùng ca trong cùng buổi thi
          const freeCandidates = proctors.filter((p) => !usedInSession.has(p.id));
          if (!freeCandidates.length) {
            slotProctors.push('');
            emptySlots += 1;
            continue;
          }

          const hasCapacity = (p) => {
            const max = Number(p.maxSessions);
            return !max || max <= 0 || loadCount[p.id] < max;
          };
          const noClassConflict = (p) => getClassConflicts(p, roomClasses).length === 0;

          // Mức ưu tiên 1: không trùng lớp dạy/CN VÀ còn dưới số ca tối đa
          let pool = freeCandidates.filter((p) => noClassConflict(p) && hasCapacity(p));
          // Mức ưu tiên 2: không trùng lớp dạy/CN (chấp nhận vượt số ca tối đa nếu thiếu GV)
          if (!pool.length) {
            pool = freeCandidates.filter(noClassConflict);
            if (pool.length) overMaxCount += 1;
          }
          // Mức ưu tiên 3: còn dưới số ca tối đa (khi phòng trộn quá nhiều lớp nên không còn GV hoàn toàn rảnh lớp)
          if (!pool.length) {
            pool = freeCandidates.filter(hasCapacity);
            if (pool.length) classConflictFallbackCount += 1;
          }
          // Mức ưu tiên 4: bất kỳ GV nào rảnh trong ca
          if (!pool.length) {
            pool = freeCandidates;
            classConflictFallbackCount += 1;
            overMaxCount += 1;
          }

          // Cân bằng số ca: chọn ngẫu nhiên trong nhóm GV có ít ca nhất hiện tại
          const minLoad = Math.min(...pool.map((p) => loadCount[p.id]));
          const leastLoaded = pool.filter((p) => loadCount[p.id] === minLoad);
          const chosen = leastLoaded[Math.floor(Math.random() * leastLoaded.length)];

          slotProctors.push(chosen.id);
          usedInSession.add(chosen.id);
          loadCount[chosen.id] += 1;
        }

        newAssignments[sess.id][room.id] = slotProctors;
      });
    });

    state.assignments = newAssignments;
    Store.saveState();
    render();
    window.ExamApp.refreshStepper();

    if (emptySlots > 0) {
      window.ExamApp.ui.toast(`Đã phân công xong nhưng thiếu GV cho ${emptySlots} vị trí (cần tối thiểu ${rooms.length * perRoom} GV/ca).`, 'warning');
    } else if (classConflictFallbackCount > 0) {
      window.ExamApp.ui.toast(`Đã phân công cân bằng ca! Lưu ý: có ${classConflictFallbackCount} vị trí buộc phải xếp trùng lớp do phòng trộn nhiều lớp (đã tô đỏ để Thầy/Cô kiểm tra).`, 'warning');
    } else if (overMaxCount > 0) {
      window.ExamApp.ui.toast(`Đã phân công tự động tránh 100% lớp dạy/CN (${overMaxCount} vị trí vượt định mức số ca tối đa).`, 'warning');
    } else {
      window.ExamApp.ui.toast('Đã phân công tự động thành công: không trùng lớp dạy/CN và đã cân bằng số ca!', 'success');
    }
  }

  /** Phân tích thống kê & xung đột hiện tại */
  function analyzeAssignments() {
    const state = Store.getState();
    const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
    const proctorMap = {};
    state.proctors.forEach((p) => { proctorMap[p.id] = p; });
    const studentMap = {};
    state.students.forEach((s) => { studentMap[s.id] = s; });
    const roomClassSets = {};
    rooms.forEach((r) => { roomClassSets[r.id] = getRoomClassSet(r, studentMap); });

    const stats = {};
    state.proctors.forEach((p) => {
      stats[p.id] = { gt1: 0, gt2: 0, total: 0, items: [] };
    });

    // cellConflicts[sessionId][roomId][slot] = array of strings
    const cellConflicts = {};
    let totalConflicts = 0;

    state.proctorConfig.sessions.forEach((sess) => {
      cellConflicts[sess.id] = {};
      const sessCounts = {};
      rooms.forEach((room) => {
        const assigned = state.assignments?.[sess.id]?.[room.id] || [];
        assigned.forEach((pid) => {
          if (pid) sessCounts[pid] = (sessCounts[pid] || 0) + 1;
        });
      });

      rooms.forEach((room) => {
        cellConflicts[sess.id][room.id] = [];
        const assigned = state.assignments?.[sess.id]?.[room.id] || [];
        const perRoom = Math.max(1, Math.min(2, Number(state.proctorConfig.proctorsPerRoom) || 2));
        for (let slot = 0; slot < perRoom; slot++) {
          const pid = assigned[slot] || '';
          const errs = [];
          if (pid && proctorMap[pid]) {
            const p = proctorMap[pid];
            if (sessCounts[pid] > 1) errs.push('Trùng ca thi');
            const cList = getClassConflicts(p, roomClassSets[room.id]);
            if (cList.length) errs.push(`Có HS lớp ${cList.join(', ')}`);
            if (stats[pid]) {
              if (slot === 0) stats[pid].gt1 += 1;
              else stats[pid].gt2 += 1;
              stats[pid].total += 1;
              stats[pid].items.push(`${sess.name} • ${room.name} (GT${slot + 1})`);
            }
          }
          cellConflicts[sess.id][room.id][slot] = errs;
          if (errs.length) totalConflicts += 1;
        }
      });
    });

    return { stats, cellConflicts, totalConflicts, roomClassSets };
  }

  function render() {
    const panel = document.getElementById('panel-step-4');
    if (!panel) return;

    const state = Store.getState();
    const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
    const proctors = state.proctors;
    const cfg = state.proctorConfig;
    const perRoom = Math.max(1, Math.min(2, Number(cfg.proctorsPerRoom) || 2));
    const { stats, cellConflicts, totalConflicts, roomClassSets } = analyzeAssignments();

    const totalSlots = rooms.length * cfg.sessions.length * perRoom;
    const filledSlots = Object.values(stats).reduce((sum, st) => sum + st.total, 0);

    panel.innerHTML = `
      <div class="panel-heading">
        <div>
          <h2>4. Phân công giám thị (Tiện ích mở rộng)</h2>
          <p>Nhập/dán danh sách giáo viên, cấu hình số ca thi và phân công tự động tránh lớp giáo viên đang dạy/chủ nhiệm, đồng thời cân bằng số ca.</p>
        </div>
        <div class="heading-actions">
          <button type="button" class="btn btn-accent" id="m4-btn-auto" ${!rooms.length || !proctors.length ? 'disabled' : ''}>Phân công tự động</button>
          <button type="button" class="btn btn-primary" id="m4-btn-next">Tiếp tục: Bước 5 — Xuất biểu mẫu in ›</button>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <span class="stat-label">Tổng giáo viên coi thi</span>
          <span class="stat-value">${proctors.length}</span>
          <span class="stat-note">Cần tối thiểu ${rooms.length * perRoom} GV/ca</span>
        </div>
        <div class="stat-card green">
          <span class="stat-label">Số ca thi</span>
          <span class="stat-value">${cfg.sessions.length}</span>
          <span class="stat-note">${perRoom} giám thị / phòng</span>
        </div>
        <div class="stat-card purple">
          <span class="stat-label">Tiến độ phân công</span>
          <span class="stat-value">${filledSlots} / ${totalSlots}</span>
          <span class="stat-note">${rooms.length} phòng đang thi</span>
        </div>
        <div class="stat-card ${totalConflicts > 0 ? 'red' : 'teal'}">
          <span class="stat-label">Cảnh báo xung đột</span>
          <span class="stat-value">${totalConflicts}</span>
          <span class="stat-note">${totalConflicts === 0 ? 'Hợp lệ, không trùng ca/lớp' : 'Cần kiểm tra các ô tô đỏ'}</span>
        </div>
      </div>

      <div class="grid-2">
        <!-- Cột trái: Danh sách giáo viên -->
        <div class="card">
          <div class="card-header">
            <h3>Danh sách giáo viên coi thi (${proctors.length})</h3>
            <div class="toolbar-group">
              <button type="button" class="btn btn-sm btn-soft" id="m4-btn-add-gv">+ Thêm GV</button>
              <button type="button" class="btn btn-sm" id="m4-btn-paste-gv">Dán DS</button>
              <button type="button" class="btn btn-sm" id="m4-btn-sample-gv">GV mẫu</button>
            </div>
          </div>
          <div class="card-body" style="padding:0;">
            ${proctors.length === 0 ? `
              <div class="empty-state" style="padding:24px 16px;">
                <p>Chưa có danh sách giáo viên coi thi.</p>
                <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
                  <button type="button" class="btn btn-sm btn-accent" id="m4-empty-sample">Nạp 16 GV mẫu</button>
                  <button type="button" class="btn btn-sm btn-primary" id="m4-empty-paste">Dán từ Excel</button>
                </div>
              </div>
            ` : `
              <div class="table-wrap" style="max-height:310px;">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th class="text-center" style="width:40px">#</th>
                      <th>Họ và tên</th>
                      <th>Lớp CN / đang dạy</th>
                      <th class="text-center" style="width:74px">Tối đa</th>
                      <th class="text-center" style="width:66px">Đã xếp</th>
                      <th class="text-center" style="width:66px">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${proctors.map((p, i) => {
                      const st = stats[p.id] || { total: 0, gt1: 0, gt2: 0 };
                      const over = p.maxSessions > 0 && st.total > p.maxSessions;
                      return `
                        <tr class="${over ? 'row-conflict' : ''}">
                          <td class="text-center text-muted">${i + 1}</td>
                          <td class="fw-semi">${U.escapeHtml(p.fullName)}</td>
                          <td class="text-muted" style="font-size:12px;">
                            ${(p.teachingClasses || []).length
                              ? U.escapeHtml(p.teachingClasses.join(', '))
                              : '<span class="text-soft">Không ràng buộc</span>'}
                          </td>
                          <td class="text-center">${p.maxSessions > 0 ? p.maxSessions : '∞'}</td>
                          <td class="text-center fw-bold ${over ? 'text-danger' : 'text-success'}" title="GT1: ${st.gt1}, GT2: ${st.gt2}">${st.total}</td>
                          <td class="text-center">
                            <button type="button" class="btn btn-sm btn-icon m4-gv-edit" data-id="${p.id}" title="Sửa">Sửa</button>
                            <button type="button" class="btn btn-sm btn-icon btn-danger m4-gv-del" data-id="${p.id}" title="Xóa">×</button>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        </div>

        <!-- Cột phải: Cấu hình ca thi -->
        <div class="card">
          <div class="card-header">
            <h3>Cấu hình ca thi &amp; số giám thị</h3>
            <button type="button" class="btn btn-sm btn-soft" id="m4-btn-add-sess">+ Thêm ca thi</button>
          </div>
          <div class="card-body">
            <div class="form-row" style="margin-bottom:14px; gap:18px;">
              <span style="font-weight:700; color:var(--primary); font-size:13px;">Số giám thị / phòng:</span>
              <label class="inline-check"><input type="radio" name="m4-per-room" value="1" ${perRoom === 1 ? 'checked' : ''} /><span>1 giám thị</span></label>
              <label class="inline-check"><input type="radio" name="m4-per-room" value="2" ${perRoom === 2 ? 'checked' : ''} /><span>2 giám thị (GT1 &amp; GT2)</span></label>
            </div>
            <div class="table-wrap" style="max-height:220px; border:1px solid var(--border); border-radius:8px;">
              <table class="data-table">
                <thead>
                  <tr>
                    <th class="text-center" style="width:45px">#</th>
                    <th>Tên ca thi / Môn thi / Buổi</th>
                    <th class="text-center" style="width:60px">Xóa</th>
                  </tr>
                </thead>
                <tbody>
                  ${cfg.sessions.map((s, idx) => `
                    <tr>
                      <td class="text-center fw-bold text-muted">${idx + 1}</td>
                      <td><input type="text" class="form-control form-control-sm m4-sess-name" data-id="${s.id}" value="${U.escapeHtml(s.name)}" /></td>
                      <td class="text-center">
                        <button type="button" class="btn btn-sm btn-icon btn-danger m4-sess-del" data-id="${s.id}" ${cfg.sessions.length <= 1 ? 'disabled' : ''}>×</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
            <div class="form-hint" style="margin-top:8px;">
              Gợi ý: Nếu ở Bước 2 chọn chế độ <strong>Trộn lớp</strong> khiến phòng nào cũng có đủ cả 5 lớp, hệ thống sẽ ưu tiên giảm thiểu trùng ca &amp; cân bằng số ca và đánh dấu đỏ những ô có lớp GV dạy để Thầy/Cô biết.
            </div>
          </div>
        </div>
      </div>

      <!-- Bảng phân công chi tiết -->
      <div class="card">
        <div class="card-header">
          <h3>Bảng phân công coi thi (chỉnh sửa thủ công trực tiếp trên ô)</h3>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="m4-btn-clear-assign">Xóa kết quả xếp</button>
            <button type="button" class="btn btn-sm btn-accent" id="m4-btn-auto-2" ${!rooms.length || !proctors.length ? 'disabled' : ''}>Xếp lại ngẫu nhiên</button>
          </div>
        </div>
        ${!rooms.length ? `
          <div class="card-body"><div class="alert alert-warning" style="margin:0;">Vui lòng hoàn thành chia phòng thi ở <strong>Bước 2</strong> trước khi phân công giám thị.</div></div>
        ` : `
          <div class="table-wrap no-max-h">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="min-width:140px;">Phòng thi</th>
                  ${cfg.sessions.map((s) => `<th colspan="${perRoom}" class="text-center" style="border-left:1.5px solid var(--border-strong);">${U.escapeHtml(s.name)}</th>`).join('')}
                </tr>
                <tr>
                  <th></th>
                  ${cfg.sessions.map(() => perRoom === 2
                    ? `<th class="text-center" style="border-left:1.5px solid var(--border-strong); font-size:11.5px;">GT 1</th><th class="text-center" style="font-size:11.5px;">GT 2</th>`
                    : `<th class="text-center" style="border-left:1.5px solid var(--border-strong); font-size:11.5px;">Giám thị</th>`
                  ).join('')}
                </tr>
              </thead>
              <tbody>
                ${rooms.map((room) => `
                    <tr>
                      <td>
                        <div class="fw-bold" style="color:var(--primary);">${U.escapeHtml(room.name)}</div>
                        <div class="text-soft" style="font-size:11.5px;">Tầng ${room.floor}</div>
                      </td>
                      ${cfg.sessions.map((sess) => {
                        const assigned = state.assignments?.[sess.id]?.[room.id] || [];
                        return Array.from({ length: perRoom }, (_, slot) => {
                          const pid = assigned[slot] || '';
                          const errs = cellConflicts[sess.id]?.[room.id]?.[slot] || [];
                          return `
                            <td style="${slot === 0 ? 'border-left:1.5px solid var(--border-strong);' : ''} vertical-align:top;">
                              <select class="proctor-select ${errs.length ? 'conflict' : ''} m4-assign-sel" data-sess="${sess.id}" data-room="${room.id}" data-slot="${slot}">
                                <option value="">— Chưa xếp —</option>
                                ${proctors.map((p) => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${U.escapeHtml(p.fullName)}</option>`).join('')}
                              </select>
                              ${errs.length ? `<div class="proctor-warn-note">${U.escapeHtml(errs.join(' • '))}</div>` : ''}
                            </td>
                          `;
                        }).join('');
                      }).join('')}
                    </tr>
                  `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    bindEvents(panel);
  }

  function bindEvents(panel) {
    const state = Store.getState();
    const cfg = state.proctorConfig;

    panel.querySelector('#m4-btn-next')?.addEventListener('click', () => window.ExamApp.goToStep(5));
    panel.querySelector('#m4-btn-auto')?.addEventListener('click', runAutoAssign);
    panel.querySelector('#m4-btn-auto-2')?.addEventListener('click', runAutoAssign);

    const loadSampleProctors = () => {
      if (state.proctors.length && !confirm('Thay thế danh sách giáo viên hiện tại bằng 16 giáo viên mẫu?')) return;
      state.proctors = window.ExamApp.sampleData.getSampleProctors();
      state.assignments = {};
      Store.saveState();
      render();
      window.ExamApp.refreshStepper();
      window.ExamApp.ui.toast('Đã nạp 16 giáo viên coi thi mẫu.', 'success');
    };
    panel.querySelector('#m4-btn-sample-gv')?.addEventListener('click', loadSampleProctors);
    panel.querySelector('#m4-empty-sample')?.addEventListener('click', loadSampleProctors);

    panel.querySelector('#m4-btn-add-gv')?.addEventListener('click', () => openProctorModal(null));
    panel.querySelector('#m4-btn-paste-gv')?.addEventListener('click', openPasteProctorsModal);
    panel.querySelector('#m4-empty-paste')?.addEventListener('click', openPasteProctorsModal);

    panel.querySelectorAll('.m4-gv-edit').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = state.proctors.find((x) => x.id === btn.dataset.id);
        if (p) openProctorModal(p);
      });
    });
    panel.querySelectorAll('.m4-gv-del').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.proctors = state.proctors.filter((x) => x.id !== btn.dataset.id);
        Object.values(state.assignments || {}).forEach((sessObj) => {
          Object.keys(sessObj).forEach((rid) => {
            sessObj[rid] = (sessObj[rid] || []).map((id) => (id === btn.dataset.id ? '' : id));
          });
        });
        Store.saveState();
        render();
        window.ExamApp.refreshStepper();
      });
    });

    // Số GT / phòng
    panel.querySelectorAll('input[name="m4-per-room"]').forEach((r) => {
      r.addEventListener('change', (e) => {
        cfg.proctorsPerRoom = parseInt(e.target.value, 10) || 2;
        Store.saveState();
        render();
      });
    });

    // Thêm / sửa / xóa ca thi
    panel.querySelector('#m4-btn-add-sess')?.addEventListener('click', () => {
      const next = cfg.sessions.length + 1;
      cfg.sessions.push({ id: U.uid('ca'), name: `Ca ${next} - Môn thi ${next}` });
      Store.saveState();
      render();
    });
    panel.querySelectorAll('.m4-sess-name').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const s = cfg.sessions.find((x) => x.id === e.target.dataset.id);
        if (s) {
          s.name = U.normalizeSpaces(e.target.value) || s.name;
          Store.saveState();
          render();
        }
      });
    });
    panel.querySelectorAll('.m4-sess-del').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (cfg.sessions.length <= 1) return;
        const id = btn.dataset.id;
        cfg.sessions = cfg.sessions.filter((x) => x.id !== id);
        delete state.assignments[id];
        Store.saveState();
        render();
      });
    });

    panel.querySelector('#m4-btn-clear-assign')?.addEventListener('click', () => {
      if (!confirm('Xóa toàn bộ kết quả phân công giám thị hiện tại?')) return;
      state.assignments = {};
      Store.saveState();
      render();
      window.ExamApp.ui.toast('Đã xóa kết quả phân công.', 'warning');
    });

    // Chỉnh sửa thủ công trực tiếp trên ô dropdown
    panel.querySelectorAll('.m4-assign-sel').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const sessId = e.target.dataset.sess;
        const roomId = e.target.dataset.room;
        const slot = parseInt(e.target.dataset.slot, 10);
        if (!state.assignments[sessId]) state.assignments[sessId] = {};
        if (!Array.isArray(state.assignments[sessId][roomId])) state.assignments[sessId][roomId] = [];
        state.assignments[sessId][roomId][slot] = e.target.value;
        Store.saveState();
        render();
      });
    });
  }

  function openProctorModal(proctor) {
    const state = Store.getState();
    const isEdit = Boolean(proctor);
    const p = proctor || { fullName: '', teachingClasses: [], maxSessions: 0 };

    const modal = window.ExamApp.ui.openModal(
      isEdit ? 'Chỉnh sửa giáo viên coi thi' : 'Thêm giáo viên coi thi',
      `
        <div class="form-group">
          <label>Họ và tên giáo viên *</label>
          <input type="text" class="form-control" id="gv-name" value="${U.escapeHtml(p.fullName)}" placeholder="VD: Nguyễn Minh Tuấn" />
        </div>
        <div class="form-group">
          <label>Lớp chủ nhiệm / Lớp đang dạy (ngăn cách bằng dấu phẩy)</label>
          <input type="text" class="form-control" id="gv-classes" value="${U.escapeHtml((p.teachingClasses || []).join(', '))}" placeholder="VD: 12A1, 12A3 (để trống nếu không dạy khối này)" />
        </div>
        <div class="form-group">
          <label>Số ca coi thi tối đa (để 0 nếu không giới hạn)</label>
          <input type="number" min="0" max="20" class="form-control" id="gv-max" value="${Number(p.maxSessions) || 0}" />
        </div>
      `,
      '<button type="button" class="btn" data-close-modal>Hủy</button><button type="button" class="btn btn-primary" id="btn-save-gv">Lưu</button>'
    );

    modal.querySelector('#btn-save-gv').addEventListener('click', () => {
      const fullName = U.normalizeSpaces(modal.querySelector('#gv-name').value);
      if (!fullName) {
        window.ExamApp.ui.toast('Vui lòng nhập họ tên giáo viên.', 'warning');
        return;
      }
      const teachingClasses = U.parseClassList(modal.querySelector('#gv-classes').value);
      const maxSessions = Math.max(0, parseInt(modal.querySelector('#gv-max').value, 10) || 0);
      if (isEdit) {
        proctor.fullName = fullName;
        proctor.teachingClasses = teachingClasses;
        proctor.maxSessions = maxSessions;
      } else {
        state.proctors.push({ id: U.uid('gv'), fullName, teachingClasses, maxSessions });
      }
      Store.saveState();
      window.ExamApp.ui.closeModal();
      render();
      window.ExamApp.refreshStepper();
      window.ExamApp.ui.toast(isEdit ? 'Đã cập nhật giáo viên.' : 'Đã thêm giáo viên.', 'success');
    });
  }

  function openPasteProctorsModal() {
    const modal = window.ExamApp.ui.openModal(
      'Dán danh sách giáo viên từ Excel / Sheets',
      `
        <div class="alert alert-info">
          <div>Mỗi dòng 1 giáo viên theo thứ tự cột: <code>Họ tên | Lớp CN / đang dạy (vd: 12A1, 12A2) | Số ca tối đa (tùy chọn)</code>.</div>
        </div>
        <textarea class="form-control" id="gv-paste-ta" style="min-height:180px; font-family:Consolas, monospace;" placeholder="Nguyễn Minh Tuấn	12A1	3
Trần Thị Bích Ngọc	12A2, 12A3	2
Dương Minh Hải		3"></textarea>
        <div class="form-row" style="margin-top:10px; gap:18px;">
          <label class="inline-check"><input type="radio" name="gv-paste-mode" value="append" checked /><span>Nối thêm</span></label>
          <label class="inline-check"><input type="radio" name="gv-paste-mode" value="replace" /><span>Thay thế danh sách cũ</span></label>
        </div>
      `,
      '<button type="button" class="btn" data-close-modal>Hủy</button><button type="button" class="btn btn-primary" id="btn-do-paste-gv">Nhập danh sách</button>',
      true
    );

    modal.querySelector('#btn-do-paste-gv').addEventListener('click', () => {
      const rows = U.parsePastedTable(modal.querySelector('#gv-paste-ta').value);
      if (!rows.length) {
        window.ExamApp.ui.toast('Vui lòng dán dữ liệu giáo viên.', 'warning');
        return;
      }
      const mode = modal.querySelector('input[name="gv-paste-mode"]:checked').value;
      const list = [];
      rows.forEach((r, idx) => {
        const name = U.normalizeSpaces(r[0]);
        if (!name) return;
        const nameNorm = U.stripAccents(name);
        if (idx === 0 && (nameNorm.includes('ho ten') || nameNorm.includes('ho va ten') || nameNorm.includes('giao vien'))) return;
        list.push({
          id: U.uid('gv'),
          fullName: name,
          teachingClasses: U.parseClassList(r[1] || ''),
          maxSessions: Math.max(0, parseInt(r[2], 10) || 0),
        });
      });
      if (!list.length) {
        window.ExamApp.ui.toast('Không tìm thấy dòng giáo viên hợp lệ.', 'warning');
        return;
      }
      const state = Store.getState();
      state.proctors = mode === 'replace' ? list : state.proctors.concat(list);
      if (mode === 'replace') state.assignments = {};
      Store.saveState();
      window.ExamApp.ui.closeModal();
      render();
      window.ExamApp.refreshStepper();
      window.ExamApp.ui.toast(`Đã nhập ${list.length} giáo viên coi thi.`, 'success');
    });
  }

  return {
    render,
    analyzeAssignments,
    runAutoAssign,
  };
})();
