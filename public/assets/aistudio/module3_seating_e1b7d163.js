/* ============================================================
   MODULE 3: THIẾT LẬP SƠ ĐỒ CHỖ NGỒI TRỰC QUAN (module3_seating.js)
   - Tùy biến số dãy bàn, số bàn/dãy, số thí sinh/bàn (1 hoặc 2)
   - Đổ thí sinh theo 3 quy tắc: Ziczac | Hàng dọc | Hàng ngang
   - Kéo thả (Drag & Drop) + Nhấp chọn để đổi chỗ thủ công giữa 2 ghế bất kỳ
   - Đảo chiều nhìn: "Góc nhìn Giám thị" vs "Góc nhìn từ cửa vào"
   - Cảnh báo cặp thí sinh cùng lớp ngồi cạnh nhau
   ============================================================ */

window.ExamApp = window.ExamApp || {};

window.ExamApp.module3 = (function () {
  const U = window.ExamApp.utils;
  const Store = window.ExamApp.storage;
  const M2 = window.ExamApp.module2;

  let selectedSwapSeatIdx = null;
  let draggedSeatIdx = null;

  /** Tìm các chỉ số ghế có thí sinh cùng lớp ngồi cùng bàn hoặc liền kề trong hàng */
  function findSameClassAdjacentSeats(room, studentMap) {
    const warnSet = new Set();
    const layout = room?.layout;
    if (!layout || !Array.isArray(layout.seats)) return warnSet;
    const { aisles, desksPerAisle, seatsPerDesk, seats } = layout;

    const getCls = (idx) => {
      const sid = seats[idx];
      if (!sid || !studentMap[sid]) return '';
      return studentMap[sid].className || '';
    };

    // 1. Cùng bàn (khi 2 em/bàn)
    if (seatsPerDesk === 2) {
      for (let a = 0; a < aisles; a++) {
        for (let d = 0; d < desksPerAisle; d++) {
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

    // 2. Ghế liền kề giữa 2 bàn sát nhau theo chiều dọc (trước - sau trong cùng dãy)
    for (let a = 0; a < aisles; a++) {
      for (let d = 0; d < desksPerAisle - 1; d++) {
        for (let sp = 0; sp < seatsPerDesk; sp++) {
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

  /** Đổi chỗ hai vị trí ghế trong phòng */
  function swapSeats(room, idxA, idxB) {
    if (!room?.layout?.seats || idxA === idxB) return;
    if (idxA < 0 || idxB < 0 || idxA >= room.layout.seats.length || idxB >= room.layout.seats.length) return;
    const arr = room.layout.seats;
    const temp = arr[idxA];
    arr[idxA] = arr[idxB];
    arr[idxB] = temp;
    Store.saveState();
  }

  /** Tạo map vị trí ngồi theo studentId để dùng trong thông báo lớp */
  function getSeatPositionMap(room) {
    const map = {};
    const layout = room?.layout;
    if (!layout || !Array.isArray(layout.seats)) return map;
    const { aisles, desksPerAisle, seatsPerDesk, seats } = layout;
    for (let a = 0; a < aisles; a++) {
      for (let d = 0; d < desksPerAisle; d++) {
        for (let sp = 0; sp < seatsPerDesk; sp++) {
          const idx = (a * desksPerAisle + d) * seatsPerDesk + sp;
          const sid = seats[idx];
          if (sid) {
            const seatTag = seatsPerDesk === 2 ? (sp === 0 ? 'Trái' : 'Phải') : 'Đơn';
            map[sid] = `Dãy ${a + 1} - Bàn ${d + 1}${seatsPerDesk === 2 ? ' (' + seatTag + ')' : ''}`;
          }
        }
      }
    }
    return map;
  }

  /** Sinh HTML sơ đồ phòng thi theo đúng góc nhìn (dùng cho cả giao diện tương tác & in ấn Module 5) */
  function buildPrintableSeatingHTML(room, viewDirection, studentMap) {
    const layout = room.layout;
    if (!layout || !Array.isArray(layout.seats)) {
      return '<p>Chưa có dữ liệu sơ đồ phòng thi.</p>';
    }
    const { aisles, desksPerAisle, seatsPerDesk, seats } = layout;
    const fillOrder = M2.buildSeatFillOrder(aisles, desksPerAisle, seatsPerDesk, layout.fillOrder);
    const orderNumMap = {};
    fillOrder.forEach((seatIdx, pos) => { orderNumMap[seatIdx] = pos + 1; });

    const isDoorView = viewDirection === 'door';
    const aisleOrder = isDoorView
      ? Array.from({ length: aisles }, (_, i) => aisles - 1 - i)
      : Array.from({ length: aisles }, (_, i) => i);
    const deskOrder = isDoorView
      ? Array.from({ length: desksPerAisle }, (_, i) => desksPerAisle - 1 - i)
      : Array.from({ length: desksPerAisle }, (_, i) => i);
    const seatPosOrder = isDoorView
      ? Array.from({ length: seatsPerDesk }, (_, i) => seatsPerDesk - 1 - i)
      : Array.from({ length: seatsPerDesk }, (_, i) => i);

    const stageRow = `
      <div class="doc-stage-row">
        ${isDoorView ? '<div class="doc-door">CỬA VÀO</div>' : '<div style="width:76px"></div>'}
        <div class="doc-stage">BỤC GIẢNG / BẢNG VIẾT</div>
        ${!isDoorView ? '<div class="doc-door">CỬA VÀO</div>' : '<div style="width:76px"></div>'}
      </div>
    `;

    const aislesHtml = `
      <div class="doc-aisles">
        ${aisleOrder.map((a) => `
          <div class="doc-aisle">
            <div class="doc-aisle-title">Dãy ${a + 1}</div>
            ${deskOrder.map((d) => `
              <div class="doc-desk">
                ${seatPosOrder.map((sp) => {
                  const idx = (a * desksPerAisle + d) * seatsPerDesk + sp;
                  const sid = seats[idx];
                  const st = sid ? studentMap[sid] : null;
                  if (!st) {
                    return `<div class="doc-seat empty">Trống (#${orderNumMap[idx] || ''})</div>`;
                  }
                  return `
                    <div class="doc-seat">
                      <div class="doc-seat-sbd">${U.escapeHtml(st.sbd)} ${st.isDisability ? '♿' : ''}</div>
                      <div class="doc-seat-name">${U.escapeHtml(st.fullName)}</div>
                      <div class="doc-seat-class">Lớp: ${U.escapeHtml(st.className)}</div>
                    </div>
                  `;
                }).join('')}
              </div>
            `).join('')}
          </div>
        `).join('')}
      </div>
    `;

    const viewLabel = isDoorView
      ? '<div style="text-align:center; font-size:11px; font-style:italic; margin-bottom:4px;">(Góc nhìn từ cửa vào / cuối phòng nhìn lên bục giảng)</div>'
      : '<div style="text-align:center; font-size:11px; font-style:italic; margin-bottom:4px;">(Góc nhìn Giám thị: từ bục giảng nhìn xuống phòng thi)</div>';

    return isDoorView
      ? viewLabel + aislesHtml + stageRow
      : viewLabel + stageRow + aislesHtml;
  }

  function render() {
    const panel = document.getElementById('panel-step-3');
    if (!panel) return;

    const state = Store.getState();
    const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
    const viewCfg = state.seatingView;
    const studentMap = {};
    state.students.forEach((s) => { studentMap[s.id] = s; });

    if (rooms.length === 0) {
      panel.innerHTML = `
        <div class="panel-heading">
          <div>
            <h2>3. Thiết lập sơ đồ chỗ ngồi trực quan</h2>
            <p>Tùy biến số dãy bàn, số bàn mỗi dãy, quy tắc đổ ziczac/dọc/ngang và kéo thả đổi chỗ trực tiếp.</p>
          </div>
        </div>
        <div class="card">
      <div class="empty-state">
        <h3>Chưa có phòng thi nào được chia</h3>
        <p>Vui lòng thực hiện chia phòng thi và đánh SBD ở <strong>Bước 2</strong> trước khi sắp xếp sơ đồ chỗ ngồi.</p>
        <button type="button" class="btn btn-primary" id="m3-go-step2">‹ Quay lại Bước 2: Chia phòng &amp; SBD</button>
      </div>
        </div>
      `;
      panel.querySelector('#m3-go-step2')?.addEventListener('click', () => window.ExamApp.goToStep(2));
      return;
    }

    if (!viewCfg.selectedRoomId || !rooms.some((r) => r.id === viewCfg.selectedRoomId)) {
      viewCfg.selectedRoomId = rooms[0].id;
    }
    const room = rooms.find((r) => r.id === viewCfg.selectedRoomId);
    if (!room.layout) {
      M2.populateRoomLayout(room);
      Store.saveState();
    }

    const layout = room.layout;
    const { aisles, desksPerAisle, seatsPerDesk, fillOrder, seats } = layout;
    const fillSequence = M2.buildSeatFillOrder(aisles, desksPerAisle, seatsPerDesk, fillOrder);
    const orderNumMap = {};
    fillSequence.forEach((seatIdx, pos) => { orderNumMap[seatIdx] = pos + 1; });

    const warnSet = findSameClassAdjacentSeats(room, studentMap);
    const totalSeats = seats.length;
    const occupied = seats.filter((id) => id && studentMap[id]).length;
    const emptyCount = totalSeats - occupied;
    const isDoorView = viewCfg.viewDirection === 'door';

    const aisleOrder = isDoorView
      ? Array.from({ length: aisles }, (_, i) => aisles - 1 - i)
      : Array.from({ length: aisles }, (_, i) => i);
    const deskOrder = isDoorView
      ? Array.from({ length: desksPerAisle }, (_, i) => desksPerAisle - 1 - i)
      : Array.from({ length: desksPerAisle }, (_, i) => i);
    const seatPosOrder = isDoorView
      ? Array.from({ length: seatsPerDesk }, (_, i) => seatsPerDesk - 1 - i)
      : Array.from({ length: seatsPerDesk }, (_, i) => i);

    const stageBarHtml = `
      <div class="room-stage-bar ${isDoorView ? 'bottom' : ''}">
        ${isDoorView ? '<div class="door-marker">CỬA VÀO</div>' : '<div style="width:76px;"></div>'}
        <div class="teacher-desk">BỤC GIẢNG / BÀN GIÁM THỊ &amp; BẢNG VIẾT</div>
        ${!isDoorView ? '<div class="door-marker">CỬA VÀO</div>' : '<div style="width:76px;"></div>'}
      </div>
    `;

    const gridHtml = `
      <div class="aisles-grid" id="m3-aisles-grid">
        ${aisleOrder.map((a) => `
          <div class="aisle-column">
            <div class="aisle-header">Dãy ${a + 1}</div>
            ${deskOrder.map((d) => `
              <div>
                <div class="desk-label-row">Bàn ${d + 1}</div>
                <div class="desk-block">
                  ${seatPosOrder.map((sp) => {
                    const idx = (a * desksPerAisle + d) * seatsPerDesk + sp;
                    const sid = seats[idx];
                    const st = sid ? studentMap[sid] : null;
                    const isWarn = st && warnSet.has(idx);
                    const isSwapSel = selectedSwapSeatIdx === idx;
                    const cls = [
                      'seat-card',
                      !st ? 'empty' : '',
                      st?.isDisability ? 'disability' : '',
                      isWarn ? 'same-class-warn' : '',
                      isSwapSel ? 'swap-selected' : '',
                    ].filter(Boolean).join(' ');

                    if (!st) {
                      return `
                        <div class="${cls}" data-seat-idx="${idx}" draggable="false" title="Ghế trống — thả thí sinh vào đây hoặc nhấp để đổi chỗ">
                          <span style="font-size:11px; font-weight:600;">Ghế trống</span>
                          <span style="font-size:10px;">#${orderNumMap[idx] || idx + 1}</span>
                        </div>
                      `;
                    }
                    return `
                      <div class="${cls}" data-seat-idx="${idx}" data-sid="${st.id}" draggable="true" title="Kéo thả hoặc nhấp để đổi chỗ — ${U.escapeHtml(st.fullName)} (${U.escapeHtml(st.className)})">
                        <div class="seat-top">
                          <span class="seat-sbd">${U.escapeHtml(st.sbd)}</span>
                          <span class="seat-order">#${orderNumMap[idx] || ''}</span>
                        </div>
                        <div class="seat-name">${U.escapeHtml(st.fullName)}</div>
                        <div class="seat-bottom">
                          <span class="seat-class">${U.escapeHtml(st.className)}</span>
                          <span class="seat-flag">${st.isDisability ? 'Ưu tiên' : (isWarn ? 'Cùng lớp' : '')}</span>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            `).join('')}
          </div>
        `).join('')}
      </div>
    `;

    panel.innerHTML = `
      <div class="panel-heading">
        <div>
          <h2>3. Thiết lập sơ đồ chỗ ngồi trực quan</h2>
          <p>Kéo thả bằng chuột (hoặc nhấp chọn 2 ghế) để đổi chỗ thủ công. Hỗ trợ đảo chiều nhìn cho Giám thị hoặc từ cửa vào.</p>
        </div>
        <div class="heading-actions">
          <button type="button" class="btn btn-sm" id="m3-btn-prev">‹ Bước 2</button>
          <button type="button" class="btn btn-primary" id="m3-btn-next">Tiếp tục: Bước 4 — Phân công giám thị ›</button>
        </div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="toolbar-group">
            <label style="font-weight:700; color:var(--primary);">Phòng thi:</label>
            <select class="form-control form-control-sm" id="m3-room-select" style="width:210px; font-weight:600;">
              ${rooms.map((r) => `<option value="${r.id}" ${r.id === room.id ? 'selected' : ''}>${U.escapeHtml(r.name)} (Tầng ${r.floor} — ${r.studentIds.length} TS)</option>`).join('')}
            </select>

            <label style="font-weight:600; color:var(--text-muted); margin-left:6px;">Dãy bàn:</label>
            <select class="form-control form-control-sm" id="m3-aisles" style="width:82px;">
              ${[2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${aisles === n ? 'selected' : ''}>${n} dãy</option>`).join('')}
            </select>

            <label style="font-weight:600; color:var(--text-muted);">Bàn/dãy:</label>
            <select class="form-control form-control-sm" id="m3-desks" style="width:86px;">
              ${[2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map((n) => `<option value="${n}" ${desksPerAisle === n ? 'selected' : ''}>${n} bàn</option>`).join('')}
            </select>

            <label style="font-weight:600; color:var(--text-muted);">HS/bàn:</label>
            <select class="form-control form-control-sm" id="m3-seats-per-desk" style="width:92px;">
              <option value="1" ${seatsPerDesk === 1 ? 'selected' : ''}>1 em/bàn</option>
              <option value="2" ${seatsPerDesk === 2 ? 'selected' : ''}>2 em/bàn</option>
            </select>

            <label style="font-weight:600; color:var(--text-muted);">Đổ ghế:</label>
            <select class="form-control form-control-sm" id="m3-fill-order" style="width:124px;">
              <option value="zigzag" ${fillOrder === 'zigzag' ? 'selected' : ''}>Ziczac</option>
              <option value="vertical" ${fillOrder === 'vertical' ? 'selected' : ''}>Hàng dọc</option>
              <option value="horizontal" ${fillOrder === 'horizontal' ? 'selected' : ''}>Hàng ngang</option>
            </select>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm btn-primary" id="m3-btn-refill">Đổ lại sơ đồ</button>
            <button type="button" class="btn btn-sm btn-soft" id="m3-btn-apply-all">Áp dụng cho tất cả phòng</button>
          </div>
        </div>

        <div class="toolbar" style="background:#fff; justify-content:space-between;">
          <div class="toolbar-group">
            <span style="font-size:12.5px; font-weight:700; color:var(--primary);">Góc nhìn:</span>
            <button type="button" class="btn btn-sm ${!isDoorView ? 'btn-primary' : ''}" id="m3-view-proctor">Góc nhìn Giám thị (từ bục giảng)</button>
            <button type="button" class="btn btn-sm ${isDoorView ? 'btn-primary' : ''}" id="m3-view-door">Góc nhìn từ cửa vào</button>
          </div>
          <div class="toolbar-group" style="font-size:12.5px;">
            <span class="badge badge-blue">Sĩ số: ${occupied} / ${totalSeats} ghế</span>
            <span class="badge badge-gray">Ghế trống: ${emptyCount}</span>
            ${warnSet.size > 0
              ? `<span class="badge badge-gray">${warnSet.size} ghế liền kề cùng lớp</span>`
              : '<span class="badge badge-teal">Không có cặp cùng lớp liền kề</span>'}
          </div>
        </div>

        <div class="card-body">
          ${selectedSwapSeatIdx !== null ? `
            <div class="alert alert-warning" style="margin-bottom:12px;">
              <span>Đang chọn ghế <strong>#${orderNumMap[selectedSwapSeatIdx] || selectedSwapSeatIdx + 1}</strong>. Hãy nhấp vào ghế thứ 2 để đổi chỗ (hoặc nhấp lại để hủy).</span>
            </div>
          ` : ''}

          <div class="seating-room-wrapper">
            ${isDoorView ? gridHtml + stageBarHtml : stageBarHtml + gridHtml}
          </div>

          <div class="legend-bar">
            <span class="legend-item"><span class="legend-swatch"></span> Thí sinh bình thường</span>
            <span class="legend-item"><span class="legend-swatch disability"></span> Ưu tiên tầng 1 (khuyết tật)</span>
            <span class="legend-item"><span class="legend-swatch warn"></span> Liền kề cùng lớp (vạch xám trái)</span>
            <span class="legend-item"><span class="legend-swatch empty"></span> Ghế trống</span>
            <span style="margin-left:auto; font-style:italic; color:var(--text-soft);">Mẹo: Kéo thả 1 thẻ ghế sang thẻ ghế khác để đổi chỗ tức thì (hoặc nhấp lần lượt 2 ghế).</span>
          </div>
        </div>
      </div>
    `;

    bindEvents(panel, room, rooms);
  }

  function bindEvents(panel, room, rooms) {
    const state = Store.getState();
    const viewCfg = state.seatingView;

    panel.querySelector('#m3-btn-prev')?.addEventListener('click', () => window.ExamApp.goToStep(2));
    panel.querySelector('#m3-btn-next')?.addEventListener('click', () => window.ExamApp.goToStep(4));

    panel.querySelector('#m3-room-select')?.addEventListener('change', (e) => {
      viewCfg.selectedRoomId = e.target.value;
      selectedSwapSeatIdx = null;
      Store.saveState();
      render();
    });

    const readLayoutInputs = () => ({
      aisles: parseInt(panel.querySelector('#m3-aisles').value, 10) || 3,
      desksPerAisle: parseInt(panel.querySelector('#m3-desks').value, 10) || 4,
      seatsPerDesk: parseInt(panel.querySelector('#m3-seats-per-desk').value, 10) || 2,
      fillOrder: panel.querySelector('#m3-fill-order').value || 'zigzag',
    });

    panel.querySelector('#m3-btn-refill')?.addEventListener('click', () => {
      const opts = readLayoutInputs();
      M2.populateRoomLayout(room, opts);
      selectedSwapSeatIdx = null;
      Store.saveState();
      render();
      window.ExamApp.ui.toast(`Đã đổ lại sơ đồ ${room.name} (${opts.fillOrder === 'zigzag' ? 'Ziczac' : opts.fillOrder === 'vertical' ? 'Hàng dọc' : 'Hàng ngang'}).`, 'success');
    });

    panel.querySelector('#m3-btn-apply-all')?.addEventListener('click', () => {
      const opts = readLayoutInputs();
      viewCfg.defaultAisles = opts.aisles;
      viewCfg.defaultDesksPerAisle = opts.desksPerAisle;
      viewCfg.defaultSeatsPerDesk = opts.seatsPerDesk;
      viewCfg.defaultFillOrder = opts.fillOrder;
      rooms.forEach((r) => M2.populateRoomLayout(r, opts));
      selectedSwapSeatIdx = null;
      Store.saveState();
      render();
      window.ExamApp.ui.toast(`Đã áp dụng bố cục & đổ lại sơ đồ cho ${rooms.length} phòng thi!`, 'success');
    });

    panel.querySelector('#m3-view-proctor')?.addEventListener('click', () => {
      viewCfg.viewDirection = 'proctor';
      Store.saveState();
      render();
    });
    panel.querySelector('#m3-view-door')?.addEventListener('click', () => {
      viewCfg.viewDirection = 'door';
      Store.saveState();
      render();
    });

    // Drag & Drop + Click-to-swap
    const seatCards = panel.querySelectorAll('.seat-card');
    seatCards.forEach((card) => {
      const idx = parseInt(card.dataset.seatIdx, 10);

      card.addEventListener('dragstart', (e) => {
        draggedSeatIdx = idx;
        card.classList.add('dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(idx));
        }
      });

      card.addEventListener('dragend', () => {
        draggedSeatIdx = null;
        panel.querySelectorAll('.seat-card').forEach((c) => c.classList.remove('dragging', 'drag-over'));
      });

      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        if (draggedSeatIdx !== null && draggedSeatIdx !== idx) {
          card.classList.add('drag-over');
        }
      });

      card.addEventListener('dragleave', () => {
        card.classList.remove('drag-over');
      });

      card.addEventListener('drop', (e) => {
        e.preventDefault();
        card.classList.remove('drag-over');
        const fromIdx = draggedSeatIdx !== null
          ? draggedSeatIdx
          : parseInt(e.dataTransfer?.getData('text/plain'), 10);
        if (isNaN(fromIdx) || fromIdx === idx) return;
        swapSeats(room, fromIdx, idx);
        selectedSwapSeatIdx = null;
        draggedSeatIdx = null;
        render();
        window.ExamApp.ui.toast('Đã đổi chỗ thành công giữa 2 vị trí!', 'success');
      });

      // Hỗ trợ nhấp chọn 2 ghế để đổi chỗ (tiện trên màn hình cảm ứng / touchpad)
      card.addEventListener('click', () => {
        if (selectedSwapSeatIdx === null) {
          selectedSwapSeatIdx = idx;
          render();
        } else if (selectedSwapSeatIdx === idx) {
          selectedSwapSeatIdx = null;
          render();
        } else {
          swapSeats(room, selectedSwapSeatIdx, idx);
          selectedSwapSeatIdx = null;
          render();
          window.ExamApp.ui.toast('Đã đổi chỗ thành công giữa 2 vị trí!', 'success');
        }
      });
    });
  }

  return {
    render,
    getSeatPositionMap,
    buildPrintableSeatingHTML,
    findSameClassAdjacentSeats,
  };
})();
