/* ============================================================
   MODULE 2: CẤU HÌNH & CHIA PHÒNG THI THÔNG MINH (module2_rooms.js)
   - Khai báo số lượng phòng, tên phòng, tầng, sức chứa tối đa
   - Nút "Chia đều tự động"
   - 3 quy tắc xếp: Nối tiếp A-B-C | Trộn lớp | Theo môn tự chọn
   - Ưu tiên học sinh khuyết tật vào phòng Tầng 1
   - Tự động đánh Số báo danh (SBD) liên tục hoặc đánh lại theo phòng
   ============================================================ */

window.ExamApp = window.ExamApp || {};

window.ExamApp.module2 = (function () {
  const U = window.ExamApp.utils;
  const Store = window.ExamApp.storage;

  let activePreviewRoomId = '';

  function formatRoomPrefix(index) {
    return String(index + 1).padStart(2, '0');
  }

  /** Tạo mã SBD theo cấu hình */
  function buildSbd(cfg, roomIdx, idxInRoom, globalIdx) {
    const prefix = cfg.sbdPrefix || '';
    const digits = Math.max(2, Math.min(8, parseInt(cfg.sbdDigits, 10) || 4));
    const start = Math.max(0, parseInt(cfg.sbdStart, 10) || 1);
    if (cfg.sbdMode === 'per_room') {
      const num = String(start + idxInRoom).padStart(digits, '0');
      if (cfg.includeRoomInSbd) {
        return `${prefix}P${formatRoomPrefix(roomIdx)}_${num}`;
      }
      return `${prefix}${num}`;
    }
    const num = String(start + globalIdx).padStart(digits, '0');
    return `${prefix}${num}`;
  }

  /** Tự tạo danh sách phòng mặc định nếu chưa có */
  function ensureRoomsExist(defaultCap) {
    const state = Store.getState();
    if (state.rooms.length > 0) return;
    const eligible = state.students.filter((s) => !s.isExempt).length;
    const cap = defaultCap || 24;
    const needed = Math.max(1, Math.ceil(Math.max(eligible, 1) / cap));
    for (let i = 0; i < needed; i++) {
      const floor = i < Math.min(2, needed) ? 1 : 2;
      state.rooms.push({
        id: U.uid('room'),
        name: `Phòng ${String(i + 1).padStart(2, '0')}`,
        floor,
        capacity: cap,
        comboLabel: '',
        studentIds: [],
        layout: null,
      });
    }
  }

  /** Sắp xếp đan xen các lớp để hạn chế tối đa hai học sinh cùng lớp ngồi cạnh nhau */
  function interleaveByClass(students) {
    const byClass = new Map();
    students.forEach((s) => {
      const k = s.className || 'KHAC';
      if (!byClass.has(k)) byClass.set(k, []);
      byClass.get(k).push(s);
    });
    // Trong từng lớp, giữ thứ tự chuẩn tiếng Việt
    const buckets = [];
    for (const [cls, list] of byClass.entries()) {
      buckets.push({ cls, list: U.sortStudentsVN(list), idx: 0 });
    }
    buckets.sort((a, b) => U.compareVN(a.cls, b.cls));

    const result = [];
    let lastCls = null;
    while (result.length < students.length) {
      // Chọn lớp còn nhiều thí sinh nhất và khác lớp ngay trước đó
      const available = buckets.filter((b) => b.idx < b.list.length);
      if (!available.length) break;
      available.sort((a, b) => {
        const remA = a.list.length - a.idx;
        const remB = b.list.length - b.idx;
        if (remB !== remA) return remB - remA;
        return U.compareVN(a.cls, b.cls);
      });
      let pick = available.find((b) => b.cls !== lastCls);
      if (!pick) pick = available[0];
      result.push(pick.list[pick.idx]);
      pick.idx += 1;
      lastCls = pick.cls;
    }
    return result;
  }

  /** Tính thứ tự đổ thí sinh vào mảng ghế của phòng */
  function buildSeatFillOrder(aisles, desksPerAisle, seatsPerDesk, fillOrder) {
    // Đánh chỉ số ghế cố định: index = (aisle * desksPerAisle + desk) * seatsPerDesk + seatPos
    // trong đó aisle: 0..aisles-1 (trái->phải), desk: 0..desksPerAisle-1 (trên xuống dưới từ bục giảng)
    const order = [];
    if (fillOrder === 'vertical') {
      for (let a = 0; a < aisles; a++) {
        for (let d = 0; d < desksPerAisle; d++) {
          for (let sp = 0; sp < seatsPerDesk; sp++) {
            order.push((a * desksPerAisle + d) * seatsPerDesk + sp);
          }
        }
      }
    } else if (fillOrder === 'horizontal') {
      for (let d = 0; d < desksPerAisle; d++) {
        for (let a = 0; a < aisles; a++) {
          for (let sp = 0; sp < seatsPerDesk; sp++) {
            order.push((a * desksPerAisle + d) * seatsPerDesk + sp);
          }
        }
      }
    } else {
      // ziczac theo dãy (dãy chẵn đi từ trên xuống, dãy lẻ đi từ dưới lên)
      for (let a = 0; a < aisles; a++) {
        if (a % 2 === 0) {
          for (let d = 0; d < desksPerAisle; d++) {
            for (let sp = 0; sp < seatsPerDesk; sp++) {
              order.push((a * desksPerAisle + d) * seatsPerDesk + sp);
            }
          }
        } else {
          for (let d = desksPerAisle - 1; d >= 0; d--) {
            for (let sp = 0; sp < seatsPerDesk; sp++) {
              order.push((a * desksPerAisle + d) * seatsPerDesk + sp);
            }
          }
        }
      }
    }
    return order;
  }

  /** Đổ danh sách học sinh của 1 phòng vào layout ghế */
  function populateRoomLayout(room, opts) {
    const viewCfg = Store.getState().seatingView;
    const aisles = Math.max(1, parseInt(opts?.aisles ?? room.layout?.aisles ?? viewCfg.defaultAisles, 10) || 3);
    const seatsPerDesk = Math.max(1, Math.min(2, parseInt(opts?.seatsPerDesk ?? room.layout?.seatsPerDesk ?? viewCfg.defaultSeatsPerDesk, 10) || 2));
    const fillOrder = opts?.fillOrder ?? room.layout?.fillOrder ?? viewCfg.defaultFillOrder ?? 'zigzag';
    let desksPerAisle = Math.max(1, parseInt(opts?.desksPerAisle ?? room.layout?.desksPerAisle ?? viewCfg.defaultDesksPerAisle, 10) || 4);

    // Tự động tăng số bàn mỗi dãy nếu chưa đủ chỗ ngồi cho sĩ số phòng
    const count = (room.studentIds || []).length;
    while (aisles * desksPerAisle * seatsPerDesk < count) {
      desksPerAisle += 1;
    }

    const totalSeats = aisles * desksPerAisle * seatsPerDesk;
    const seats = new Array(totalSeats).fill(null);
    const order = buildSeatFillOrder(aisles, desksPerAisle, seatsPerDesk, fillOrder);
    for (let i = 0; i < count; i++) {
      if (order[i] !== undefined) {
        seats[order[i]] = room.studentIds[i];
      }
    }

    room.layout = {
      aisles,
      desksPerAisle,
      seatsPerDesk,
      fillOrder,
      seats,
    };
  }

  /** Thực thi thuật toán chia phòng thi & đánh SBD */
  function runAllocation(options) {
    const opts = options || {};
    const state = Store.getState();
    const cfg = state.roomConfig;
    const eligible = state.students.filter((s) => !s.isExempt);

    if (eligible.length === 0) {
      window.ExamApp.ui.toast('Không có học sinh đủ điều kiện dự thi để chia phòng.', 'warning');
      return false;
    }

    if (state.rooms.length === 0) {
      ensureRoomsExist(24);
    }

    // Reset gán cũ
    state.students.forEach((s) => {
      s.roomId = '';
      s.sbd = '';
    });
    state.rooms.forEach((r) => {
      r.studentIds = [];
      r.comboLabel = '';
    });

    const studentMap = {};
    eligible.forEach((s) => { studentMap[s.id] = s; });

    const rooms = state.rooms;
    const floor1Rooms = rooms.filter((r) => Number(r.floor) === 1);
    const totalCap = rooms.reduce((sum, r) => sum + Math.max(1, Number(r.capacity) || 1), 0);

    // Tính hạn mức mục tiêu cho từng phòng
    let targets = rooms.map((r) => Math.max(1, Number(r.capacity) || 24));
    if (opts.balanceEvenly) {
      if (totalCap < eligible.length) {
        // Tự động mở thêm phòng nếu thiếu sức chứa
        const avgCap = Math.max(10, Math.round(totalCap / rooms.length) || 24);
        while (rooms.reduce((sum, r) => sum + Math.max(1, Number(r.capacity) || 1), 0) < eligible.length) {
          rooms.push({
            id: U.uid('room'),
            name: `Phòng ${String(rooms.length + 1).padStart(2, '0')}`,
            floor: 2,
            capacity: avgCap,
            comboLabel: '',
            studentIds: [],
            layout: null,
          });
        }
      }
      // Chia đều số học sinh trên các phòng hiện có (giới hạn theo sức chứa từng phòng)
      targets = new Array(rooms.length).fill(0);
      let remaining = eligible.length;
      while (remaining > 0) {
        let progressed = false;
        for (let i = 0; i < rooms.length && remaining > 0; i++) {
          const cap = Math.max(1, Number(rooms[i].capacity) || 24);
          if (targets[i] < cap) {
            targets[i] += 1;
            remaining -= 1;
            progressed = true;
          }
        }
        if (!progressed) break;
      }
    }

    const warnings = [];
    let unplaced = [];

    if (cfg.rule === 'combo') {
      // ---- QUY TẮC 3: XẾP THEO MÔN TỰ CHỌN / TỔ HỢP ----
      const comboGroups = new Map();
      eligible.forEach((s) => {
        const key = s.subjectCombo || 'Chưa phân tổ hợp';
        if (!comboGroups.has(key)) comboGroups.set(key, []);
        comboGroups.get(key).push(s);
      });
      const sortedCombos = [...comboGroups.keys()].sort(U.compareVN);

      // Ưu tiên phòng tầng 1 cho nhóm có học sinh khuyết tật nếu bật
      const usedRoomIndices = new Set();
      const pickNextRoom = (preferFloor1) => {
        if (preferFloor1) {
          const f1 = rooms.findIndex((r, idx) => !usedRoomIndices.has(idx) && Number(r.floor) === 1);
          if (f1 >= 0) return f1;
        } else if (cfg.prioritizeFloor1) {
          // Giữ lại phòng tầng 1 cho các nhóm/chunk thực sự có học sinh khuyết tật
          const nonF1 = rooms.findIndex((r, idx) => !usedRoomIndices.has(idx) && Number(r.floor) !== 1);
          if (nonF1 >= 0) return nonF1;
        }
        return rooms.findIndex((r, idx) => !usedRoomIndices.has(idx));
      };

      sortedCombos.forEach((comboName) => {
        let groupStudents = U.sortStudentsVN(comboGroups.get(comboName));
        if (cfg.prioritizeFloor1) {
          // Đưa học sinh khuyết tật lên đầu nhóm để vào phòng tầng 1 trước
          const dis = groupStudents.filter((s) => s.isDisability);
          const norm = groupStudents.filter((s) => !s.isDisability);
          groupStudents = dis.concat(norm);
        }

        let ptr = 0;
        while (ptr < groupStudents.length) {
          const needFloor1 = cfg.prioritizeFloor1 && groupStudents[ptr].isDisability;
          let rIdx = pickNextRoom(needFloor1);
          if (rIdx === -1 && opts.balanceEvenly) {
            // Ở chế độ "Chia đều tự động", tự động mở thêm phòng nếu thiếu để tách đủ tổ hợp môn
            const avgCap = Math.max(10, Math.round(rooms.reduce((s, r) => s + (Number(r.capacity) || 24), 0) / Math.max(1, rooms.length)) || 24);
            rooms.push({
              id: U.uid('room'),
              name: `Phòng ${String(rooms.length + 1).padStart(2, '0')}`,
              floor: 2,
              capacity: avgCap,
              comboLabel: '',
              studentIds: [],
              layout: null,
            });
            rIdx = rooms.length - 1;
          }
          if (rIdx === -1) {
            // Hết phòng đã khai báo -> báo cảnh báo và gom còn lại vào unplaced
            unplaced = unplaced.concat(groupStudents.slice(ptr));
            break;
          }
          usedRoomIndices.add(rIdx);
          const room = rooms[rIdx];
          const cap = Math.max(1, Number(room.capacity) || 24);
          // Nếu nhóm còn ít hơn hoặc vừa bằng phòng -> lấy hết, ngược lại chia đều cho số phòng còn cần
          const remCount = groupStudents.length - ptr;
          const roomsForGroup = Math.ceil(remCount / cap);
          const take = Math.min(cap, Math.ceil(remCount / roomsForGroup));
          const chunk = U.sortStudentsVN(groupStudents.slice(ptr, ptr + take));
          room.comboLabel = comboName;
          room.studentIds = chunk.map((s) => s.id);
          ptr += take;
        }
      });

      if (unplaced.length > 0) {
        warnings.push(`Thiếu phòng để tách riêng từng tổ hợp môn (${unplaced.length} HS chưa xếp được). Hãy thêm phòng ở bảng bên trên.`);
      }
    } else {
      // ---- QUY TẮC 1: A-B-C HOẶC QUY TẮC 2: TRỘN LỚP ----
      let ordered = cfg.rule === 'mixed'
        ? interleaveByClass(eligible)
        : U.sortStudentsVN(eligible);

      // Tách HS khuyết tật để ưu tiên xếp vào phòng tầng 1
      let disabilityPool = [];
      if (cfg.prioritizeFloor1) {
        disabilityPool = ordered.filter((s) => s.isDisability);
        ordered = ordered.filter((s) => !s.isDisability);
      }

      // Khởi tạo danh sách rỗng cho từng phòng
      const buckets = rooms.map(() => []);

      // Xếp học sinh khuyết tật vào tầng 1 trước
      if (disabilityPool.length > 0) {
        if (floor1Rooms.length === 0) {
          warnings.push('Chưa có phòng nào được đặt là Tầng 1 nên học sinh khuyết tật chưa được ưu tiên tầng 1.');
          ordered = disabilityPool.concat(ordered);
        } else {
          let f1Ptr = 0;
          const f1Indices = rooms.map((r, idx) => (Number(r.floor) === 1 ? idx : -1)).filter((i) => i >= 0);
          disabilityPool.forEach((s) => {
            let placed = false;
            for (let attempt = 0; attempt < f1Indices.length; attempt++) {
              const idx = f1Indices[(f1Ptr + attempt) % f1Indices.length];
              if (buckets[idx].length < targets[idx]) {
                buckets[idx].push(s);
                f1Ptr = (f1Ptr + attempt + 1) % f1Indices.length;
                placed = true;
                break;
              }
            }
            if (!placed) {
              ordered.unshift(s);
              warnings.push(`Phòng tầng 1 đã đầy, học sinh khuyết tật "${s.fullName}" tạm xếp phòng khác.`);
            }
          });
        }
      }

      // Đổ phần còn lại vào từng phòng theo mục tiêu targets
      let cursor = 0;
      for (let i = 0; i < rooms.length && cursor < ordered.length; i++) {
        while (buckets[i].length < targets[i] && cursor < ordered.length) {
          buckets[i].push(ordered[cursor]);
          cursor += 1;
        }
      }

      // Nếu vẫn còn học sinh chưa xếp (do thiếu sức chứa)
      if (cursor < ordered.length) {
        unplaced = ordered.slice(cursor);
        warnings.push(`Tổng sức chứa (${totalCap}) nhỏ hơn số thí sinh dự thi (${eligible.length}). Còn ${unplaced.length} HS chưa được xếp phòng!`);
      }

      // Trong từng phòng: nếu A-B-C thì giữ sắp xếp VN, nếu Trộn lớp thì giữ thứ tự đan xen (chỉ xếp lại HS khuyết tật vào vị trí đầu nếu muốn)
      rooms.forEach((r, idx) => {
        const list = cfg.rule === 'alphabet' ? U.sortStudentsVN(buckets[idx]) : buckets[idx];
        r.studentIds = list.map((s) => s.id);
      });
    }

    // Đánh SBD và tạo sơ đồ ghế mặc định cho từng phòng
    let globalIdx = 0;
    rooms.forEach((room, rIdx) => {
      room.studentIds.forEach((sid, idxInRoom) => {
        const s = studentMap[sid];
        if (!s) return;
        s.roomId = room.id;
        s.sbd = buildSbd(cfg, rIdx, idxInRoom, globalIdx);
        globalIdx += 1;
      });
      populateRoomLayout(room, {
        aisles: state.seatingView.defaultAisles,
        desksPerAisle: state.seatingView.defaultDesksPerAisle,
        seatsPerDesk: state.seatingView.defaultSeatsPerDesk,
        fillOrder: state.seatingView.defaultFillOrder,
      });
    });

    if (!activePreviewRoomId && rooms.length) {
      activePreviewRoomId = rooms[0].id;
    } else if (!rooms.some((r) => r.id === activePreviewRoomId)) {
      activePreviewRoomId = rooms[0]?.id || '';
    }
    if (!rooms.some((r) => r.id === state.seatingView.selectedRoomId)) {
      state.seatingView.selectedRoomId = rooms[0]?.id || '';
    }

    Store.saveState();
    window.ExamApp.refreshStepper();

    if (warnings.length) {
      window.ExamApp.ui.toast(warnings[0], 'warning');
    } else {
      const ruleName = cfg.rule === 'alphabet' ? 'Nối tiếp A-B-C' : cfg.rule === 'mixed' ? 'Trộn lớp' : 'Theo môn tự chọn';
      window.ExamApp.ui.toast(`Đã chia ${globalIdx} thí sinh vào ${rooms.filter((r) => r.studentIds.length > 0).length} phòng (${ruleName}) & đánh SBD!`, 'success');
    }
    return true;
  }

  /** Cập nhật lại SBD (không đổi phòng) */
  function regenerateSbdsOnly() {
    const state = Store.getState();
    const cfg = state.roomConfig;
    const studentMap = {};
    state.students.forEach((s) => { studentMap[s.id] = s; });

    let globalIdx = 0;
    state.rooms.forEach((room, rIdx) => {
      (room.studentIds || []).forEach((sid, idxInRoom) => {
        const s = studentMap[sid];
        if (!s) return;
        s.sbd = buildSbd(cfg, rIdx, idxInRoom, globalIdx);
        globalIdx += 1;
      });
    });
    Store.saveState();
  }

  function renderSbdPreviewText() {
    const state = Store.getState();
    const cfg = state.roomConfig;
    const total = Math.max(1, state.students.filter((s) => !s.isExempt).length);
    const first = buildSbd(cfg, 0, 0, 0);
    const last = cfg.sbdMode === 'per_room'
      ? `${buildSbd(cfg, 0, Math.min(23, total - 1), 0)} | P2: ${buildSbd(cfg, 1, 0, 0)}`
      : buildSbd(cfg, 0, 0, total - 1);
    return { first, last };
  }

  function render() {
    const panel = document.getElementById('panel-step-2');
    if (!panel) return;

    const state = Store.getState();
    const cfg = state.roomConfig;
    const eligible = state.students.filter((s) => !s.isExempt);
    const exempt = state.students.filter((s) => s.isExempt);
    const disabilityCount = eligible.filter((s) => s.isDisability).length;
    const totalCap = state.rooms.reduce((sum, r) => sum + (Number(r.capacity) || 0), 0);
    const assignedCount = state.rooms.reduce((sum, r) => sum + (r.studentIds?.length || 0), 0);
    const activeRooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);
    const sbdPrev = renderSbdPreviewText();
    const studentMap = {};
    state.students.forEach((s) => { studentMap[s.id] = s; });

    if (activePreviewRoomId && !state.rooms.some((r) => r.id === activePreviewRoomId)) {
      activePreviewRoomId = state.rooms[0]?.id || '';
    }
    const previewRoom = state.rooms.find((r) => r.id === activePreviewRoomId) || state.rooms[0] || null;

    panel.innerHTML = `
      <div class="panel-heading">
        <div>
          <h2>2. Cấu hình &amp; Chia phòng thi thông minh</h2>
          <p>Khai báo số phòng, sức chứa, chọn quy tắc xếp phòng và tự động đánh Số báo danh (SBD). Hệ thống tự động loại trừ học sinh miễn thi và ưu tiên học sinh khuyết tật vào tầng 1.</p>
        </div>
        <div class="heading-actions">
          <button type="button" class="btn btn-accent" id="m2-btn-even" ${eligible.length === 0 ? 'disabled' : ''}>Chia đều tự động</button>
          <button type="button" class="btn btn-primary" id="m2-btn-allocate" ${eligible.length === 0 ? 'disabled' : ''}>Thực hiện chia phòng &amp; SBD</button>
        </div>
      </div>

      ${eligible.length === 0 ? `
        <div class="alert alert-warning">
          <div>Chưa có học sinh đủ điều kiện dự thi. Vui lòng quay lại <strong>Bước 1</strong> để nhập danh sách hoặc nạp dữ liệu mẫu.</div>
        </div>
      ` : ''}

      <div class="stats-grid">
        <div class="stat-card green">
          <span class="stat-label">Thí sinh dự thi</span>
          <span class="stat-value">${eligible.length}</span>
          <span class="stat-note">Miễn thi: ${exempt.length} em • Khuyết tật: ${disabilityCount} em</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Số phòng đã khai báo</span>
          <span class="stat-value">${state.rooms.length}</span>
          <span class="stat-note">Phòng tầng 1: ${state.rooms.filter((r) => Number(r.floor) === 1).length}</span>
        </div>
        <div class="stat-card ${totalCap < eligible.length && state.rooms.length > 0 ? 'red' : 'teal'}">
          <span class="stat-label">Tổng sức chứa</span>
          <span class="stat-value">${totalCap}</span>
          <span class="stat-note">${totalCap >= eligible.length ? `Dư ${totalCap - eligible.length} chỗ` : `Thiếu ${eligible.length - totalCap} chỗ`}</span>
        </div>
        <div class="stat-card purple">
          <span class="stat-label">Đã xếp phòng</span>
          <span class="stat-value">${assignedCount} / ${eligible.length}</span>
          <span class="stat-note">${activeRooms.length} phòng có thí sinh</span>
        </div>
      </div>

      <div class="grid-2">
        <!-- Cột trái: Quy tắc xếp phòng & SBD -->
        <div class="card">
          <div class="card-header"><h3>Quy tắc xếp phòng &amp; Số báo danh</h3></div>
          <div class="card-body">
            <label style="font-size:12.5px; font-weight:700; color:var(--primary); display:block; margin-bottom:8px;">Chọn quy tắc chia phòng:</label>
            <div class="rule-cards">
              <label class="rule-card ${cfg.rule === 'alphabet' ? 'selected' : ''}">
                <input type="radio" name="m2-rule" value="alphabet" ${cfg.rule === 'alphabet' ? 'checked' : ''} />
                <span class="rule-title">A-B-C nối tiếp</span>
                <span class="rule-desc">Gom toàn khối, sắp theo Tên → Họ đệm → Lớp rồi xếp lần lượt vào phòng.</span>
              </label>
              <label class="rule-card ${cfg.rule === 'mixed' ? 'selected' : ''}">
                <input type="radio" name="m2-rule" value="mixed" ${cfg.rule === 'mixed' ? 'checked' : ''} />
                <span class="rule-title">Trộn lớp chống quay cóp</span>
                <span class="rule-desc">Đan xen các lớp khác nhau để hạn chế tối đa hai em cùng lớp ngồi cạnh.</span>
              </label>
              <label class="rule-card ${cfg.rule === 'combo' ? 'selected' : ''}">
                <input type="radio" name="m2-rule" value="combo" ${cfg.rule === 'combo' ? 'checked' : ''} />
                <span class="rule-title">Theo môn tự chọn</span>
                <span class="rule-desc">Gom nhóm thí sinh cùng tổ hợp môn GDPT 2018 vào cùng phòng/cùng ca.</span>
              </label>
            </div>

            <div style="margin-bottom:14px;">
              <label class="inline-check">
                <input type="checkbox" id="m2-prioritize-f1" ${cfg.prioritizeFloor1 ? 'checked' : ''} />
                <span>Ưu tiên xếp học sinh gắn thẻ <strong>Khuyết tật</strong> vào các phòng <strong>Tầng 1</strong></span>
              </label>
            </div>

            <hr style="border:none; border-top:1px solid var(--border); margin:14px 0;" />

            <label style="font-size:12.5px; font-weight:700; color:var(--primary); display:block; margin-bottom:8px;">Cấu hình đánh Số báo danh (SBD):</label>
            <div class="grid-3">
              <div class="form-group">
                <label>Tiền tố SBD</label>
                <input type="text" class="form-control form-control-sm" id="m2-sbd-prefix" value="${U.escapeHtml(cfg.sbdPrefix)}" placeholder="VD: K12_ hoặc 26" />
              </div>
              <div class="form-group">
                <label>Số chữ số</label>
                <select class="form-control form-control-sm" id="m2-sbd-digits">
                  ${[3, 4, 5, 6].map((d) => `<option value="${d}" ${Number(cfg.sbdDigits) === d ? 'selected' : ''}>${d} chữ số</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label>Bắt đầu từ số</label>
                <input type="number" min="0" class="form-control form-control-sm" id="m2-sbd-start" value="${Number(cfg.sbdStart) || 1}" />
              </div>
            </div>
            <div class="form-row" style="gap:18px; margin-bottom:10px;">
              <label class="inline-check">
                <input type="radio" name="m2-sbd-mode" value="continuous" ${cfg.sbdMode === 'continuous' ? 'checked' : ''} />
                <span>Liên tục toàn khối</span>
              </label>
              <label class="inline-check">
                <input type="radio" name="m2-sbd-mode" value="per_room" ${cfg.sbdMode === 'per_room' ? 'checked' : ''} />
                <span>Đánh lại theo từng phòng</span>
              </label>
              ${cfg.sbdMode === 'per_room' ? `
                <label class="inline-check">
                  <input type="checkbox" id="m2-sbd-incl-room" ${cfg.includeRoomInSbd ? 'checked' : ''} />
                  <span>Gắn mã phòng (P01_, P02_...)</span>
                </label>
              ` : ''}
            </div>
            <div class="sbd-preview" id="m2-sbd-preview">
              <div><span class="label">SBD đầu:</span> <strong>${U.escapeHtml(sbdPrev.first)}</strong></div>
              <div><span class="label">SBD cuối / mẫu:</span> <strong>${U.escapeHtml(sbdPrev.last)}</strong></div>
            </div>
          </div>
        </div>

        <!-- Cột phải: Khai báo phòng thi -->
        <div class="card">
          <div class="card-header">
            <h3>Khai báo danh sách phòng thi</h3>
            <button type="button" class="btn btn-sm btn-soft" id="m2-btn-add-room">+ Thêm 1 phòng</button>
          </div>
          <div class="card-body">
            <div class="form-row" style="background:var(--surface-subtle); padding:10px 12px; border-radius:8px; border:1px solid var(--border); margin-bottom:12px;">
              <div class="form-group" style="margin-bottom:0; width:82px;">
                <label>Số phòng</label>
                <input type="number" min="1" max="100" class="form-control form-control-sm" id="m2-gen-count" value="${state.rooms.length || Math.max(1, Math.ceil(eligible.length / 24))}" />
              </div>
              <div class="form-group" style="margin-bottom:0; width:90px;">
                <label>Sức chứa</label>
                <input type="number" min="1" max="200" class="form-control form-control-sm" id="m2-gen-cap" value="24" />
              </div>
              <div class="form-group" style="margin-bottom:0; width:100px;">
                <label>Số phòng T.1</label>
                <input type="number" min="0" max="50" class="form-control form-control-sm" id="m2-gen-f1" value="2" />
              </div>
              <div class="form-group" style="margin-bottom:0; flex:1; min-width:110px;">
                <label>Tiền tố tên</label>
                <input type="text" class="form-control form-control-sm" id="m2-gen-prefix" value="Phòng " />
              </div>
              <button type="button" class="btn btn-sm btn-primary" id="m2-btn-gen-rooms">Tạo nhanh</button>
            </div>

            ${state.rooms.length === 0 ? `
              <div class="text-center text-muted" style="padding:26px;">
                Chưa có phòng thi. Nhấn <strong>"Tạo nhanh"</strong> hoặc <strong>"Chia đều tự động"</strong> để tạo danh sách phòng.
              </div>
            ` : `
              <div class="table-wrap" style="max-height:270px; border:1px solid var(--border); border-radius:8px;">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th class="text-center" style="width:42px">#</th>
                      <th>Tên phòng</th>
                      <th class="text-center" style="width:105px">Tầng</th>
                      <th class="text-center" style="width:95px">Sức chứa</th>
                      <th class="text-center" style="width:82px">Đã xếp</th>
                      <th class="text-center" style="width:52px">Xóa</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.rooms.map((r, idx) => `
                      <tr>
                        <td class="text-center text-muted">${idx + 1}</td>
                        <td><input type="text" class="form-control form-control-sm m2-room-name" data-id="${r.id}" value="${U.escapeHtml(r.name)}" /></td>
                        <td>
                          <select class="form-control form-control-sm m2-room-floor" data-id="${r.id}">
                            ${[1, 2, 3, 4, 5].map((fl) => `<option value="${fl}" ${Number(r.floor) === fl ? 'selected' : ''}>Tầng ${fl}</option>`).join('')}
                          </select>
                        </td>
                        <td><input type="number" min="1" max="200" class="form-control form-control-sm text-center m2-room-cap" data-id="${r.id}" value="${Number(r.capacity) || 24}" /></td>
                        <td class="text-center fw-bold ${((r.studentIds?.length || 0) > (Number(r.capacity) || 24)) ? 'text-danger' : 'text-success'}">${r.studentIds?.length || 0}</td>
                        <td class="text-center"><button type="button" class="btn btn-sm btn-icon btn-danger m2-room-del" data-id="${r.id}" title="Xóa phòng">×</button></td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
              <div class="form-hint" style="margin-top:8px;">Mẹo: Có thể chỉnh riêng từng phòng (VD: phòng 1–10 chứa 24 em, phòng 11 chứa 20 em).</div>
            `}
          </div>
        </div>
      </div>

      <!-- Kết quả chia phòng -->
      ${assignedCount > 0 ? `
        <div class="card">
          <div class="card-header">
            <h3>Kết quả phân phòng (${activeRooms.length} phòng đang sử dụng)</h3>
            <div class="toolbar-group">
              <button type="button" class="btn btn-sm" id="m2-btn-prev">‹ Bước 1</button>
              <button type="button" class="btn btn-sm btn-primary" id="m2-btn-next">Tiếp tục: Bước 3 — Sơ đồ chỗ ngồi ›</button>
            </div>
          </div>
          <div class="card-body">
            <div class="room-grid-summary">
              ${state.rooms.map((r) => {
                const list = (r.studentIds || []).map((id) => studentMap[id]).filter(Boolean);
                const cap = Math.max(1, Number(r.capacity) || 24);
                const pct = Math.min(100, Math.round((list.length / cap) * 100));
                const classCounts = {};
                let disCount = 0;
                list.forEach((s) => {
                  classCounts[s.className || '?'] = (classCounts[s.className || '?'] || 0) + 1;
                  if (s.isDisability) disCount++;
                });
                const isActive = previewRoom && previewRoom.id === r.id;
                const classSummaryText = Object.keys(classCounts).sort(U.compareVN)
                  .map((c) => `${U.escapeHtml(c)} (${classCounts[c]})`)
                  .join(', ');
                return `
                  <div class="room-summary-card ${isActive ? 'active-room' : ''}">
                    <div class="room-summary-top">
                      <span class="room-name-title">${U.escapeHtml(r.name)}</span>
                      <span class="badge ${Number(r.floor) === 1 ? 'badge-teal' : 'badge-gray'}">Tầng ${r.floor}</span>
                    </div>
                    <div style="font-size:12.5px; display:flex; justify-content:space-between; gap:6px;">
                      <span>Sĩ số: <strong>${list.length}</strong> / ${cap}</span>
                      ${list.length ? `<span class="font-mono" style="font-size:11.5px; color:var(--primary);">${U.escapeHtml(list[0].sbd)} – ${U.escapeHtml(list[list.length - 1].sbd)}</span>` : '<span class="text-muted">Trống</span>'}
                    </div>
                    <div class="capacity-bar">
                      <div class="capacity-fill ${list.length > cap ? 'over' : list.length === cap ? 'full' : ''}" style="width:${pct}%"></div>
                    </div>
                    ${r.comboLabel ? `<div class="room-meta-line"><strong>Tổ hợp:</strong> ${U.escapeHtml(r.comboLabel)}</div>` : ''}
                    ${disCount ? `<div class="room-meta-line" style="color:var(--teal-800);"><strong>Ưu tiên Tầng 1:</strong> ${disCount} HS khuyết tật</div>` : ''}
                    <div class="room-meta-line"><strong>Lớp:</strong> ${classSummaryText || '—'}</div>
                    <div style="display:flex; gap:6px; margin-top:auto; padding-top:4px;">
                      <button type="button" class="btn btn-sm m2-view-room" data-id="${r.id}" style="flex:1;">Xem DS</button>
                      <button type="button" class="btn btn-sm btn-soft m2-open-seat" data-id="${r.id}" style="flex:1;" ${list.length === 0 ? 'disabled' : ''}>Sơ đồ ›</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>

            ${previewRoom && (previewRoom.studentIds?.length || 0) > 0 ? `
              <div style="margin-top:18px; border-top:1px solid var(--border); padding-top:14px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
                  <h4 style="color:var(--primary); font-size:14.5px;">Danh sách thí sinh: ${U.escapeHtml(previewRoom.name)} (Tầng ${previewRoom.floor}) — ${previewRoom.studentIds.length} thí sinh</h4>
                  <span class="form-hint">Có thể chuyển nhanh thí sinh sang phòng khác nếu cần điều chỉnh thủ công.</span>
                </div>
                <div class="table-wrap" style="max-height:320px; border:1px solid var(--border); border-radius:8px;">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th class="text-center" style="width:45px">STT</th>
                        <th class="text-center" style="width:110px">SBD</th>
                        <th>Họ và tên</th>
                        <th class="text-center" style="width:95px">Ngày sinh</th>
                        <th class="text-center" style="width:74px">Lớp</th>
                        <th>Tổ hợp môn</th>
                        <th>Ghi chú</th>
                        <th style="width:155px">Chuyển phòng</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${previewRoom.studentIds.map((sid, i) => {
                        const s = studentMap[sid];
                        if (!s) return '';
                        return `
                          <tr class="${s.isDisability ? 'row-disability' : ''}">
                            <td class="text-center text-muted">${i + 1}</td>
                            <td class="text-center font-mono" style="color:var(--primary);">${U.escapeHtml(s.sbd)}</td>
                            <td class="fw-semi">${U.escapeHtml(s.fullName)}</td>
                            <td class="text-center">${U.escapeHtml(s.dob)}</td>
                            <td class="text-center"><span class="badge badge-blue">${U.escapeHtml(s.className)}</span></td>
                            <td style="font-size:12px;">${U.escapeHtml(s.subjectCombo || '—')}</td>
                            <td style="font-size:12px;">${s.isDisability ? '<span class="badge badge-teal">Tầng 1</span> ' : ''}${U.escapeHtml(s.note)}</td>
                            <td>
                              <select class="form-control form-control-sm m2-move-student" data-sid="${s.id}" data-from="${previewRoom.id}">
                                ${state.rooms.map((rm) => `<option value="${rm.id}" ${rm.id === previewRoom.id ? 'selected' : ''}>${U.escapeHtml(rm.name)} (${rm.studentIds?.length || 0}/${rm.capacity})</option>`).join('')}
                              </select>
                            </td>
                          </tr>
                        `;
                      }).join('')}
                    </tbody>
                  </table>
                </div>
              </div>
            ` : ''}
          </div>
        </div>
      ` : ''}
    `;

    bindEvents(panel);
  }

  function bindEvents(panel) {
    const state = Store.getState();
    const cfg = state.roomConfig;

    panel.querySelector('#m2-btn-prev')?.addEventListener('click', () => window.ExamApp.goToStep(1));
    panel.querySelector('#m2-btn-next')?.addEventListener('click', () => window.ExamApp.goToStep(3));

    panel.querySelector('#m2-btn-allocate')?.addEventListener('click', () => {
      runAllocation({ balanceEvenly: false });
      render();
    });
    panel.querySelector('#m2-btn-even')?.addEventListener('click', () => {
      runAllocation({ balanceEvenly: true });
      render();
    });

    // Quy tắc xếp phòng
    panel.querySelectorAll('input[name="m2-rule"]').forEach((radio) => {
      radio.addEventListener('change', (e) => {
        cfg.rule = e.target.value;
        Store.saveState();
        render();
      });
    });

    panel.querySelector('#m2-prioritize-f1')?.addEventListener('change', (e) => {
      cfg.prioritizeFloor1 = e.target.checked;
      Store.saveState();
    });

    // SBD config
    const refreshSbd = () => {
      if (state.rooms.some((r) => (r.studentIds?.length || 0) > 0)) {
        regenerateSbdsOnly();
      } else {
        Store.saveState();
      }
      const prev = renderSbdPreviewText();
      const box = panel.querySelector('#m2-sbd-preview');
      if (box) {
        box.innerHTML = `<div><span class="label">SBD đầu:</span> <strong>${U.escapeHtml(prev.first)}</strong></div><div><span class="label">SBD cuối / mẫu:</span> <strong>${U.escapeHtml(prev.last)}</strong></div>`;
      }
    };

    panel.querySelector('#m2-sbd-prefix')?.addEventListener('input', (e) => {
      cfg.sbdPrefix = e.target.value;
      refreshSbd();
    });
    panel.querySelector('#m2-sbd-digits')?.addEventListener('change', (e) => {
      cfg.sbdDigits = parseInt(e.target.value, 10) || 4;
      refreshSbd();
      render();
    });
    panel.querySelector('#m2-sbd-start')?.addEventListener('change', (e) => {
      cfg.sbdStart = Math.max(0, parseInt(e.target.value, 10) || 1);
      refreshSbd();
      render();
    });
    panel.querySelectorAll('input[name="m2-sbd-mode"]').forEach((r) => {
      r.addEventListener('change', (e) => {
        cfg.sbdMode = e.target.value;
        refreshSbd();
        render();
      });
    });
    panel.querySelector('#m2-sbd-incl-room')?.addEventListener('change', (e) => {
      cfg.includeRoomInSbd = e.target.checked;
      refreshSbd();
      render();
    });

    // Tạo nhanh danh sách phòng
    panel.querySelector('#m2-btn-gen-rooms')?.addEventListener('click', () => {
      const count = Math.max(1, Math.min(100, parseInt(panel.querySelector('#m2-gen-count').value, 10) || 1));
      const cap = Math.max(1, Math.min(200, parseInt(panel.querySelector('#m2-gen-cap').value, 10) || 24));
      const f1Count = Math.max(0, parseInt(panel.querySelector('#m2-gen-f1').value, 10) || 0);
      const prefix = panel.querySelector('#m2-gen-prefix').value || 'Phòng ';

      state.rooms = [];
      state.assignments = {};
      state.students.forEach((s) => { s.roomId = ''; s.sbd = ''; });
      for (let i = 0; i < count; i++) {
        state.rooms.push({
          id: U.uid('room'),
          name: `${prefix}${String(i + 1).padStart(2, '0')}`,
          floor: i < f1Count ? 1 : 2,
          capacity: cap,
          comboLabel: '',
          studentIds: [],
          layout: null,
        });
      }
      activePreviewRoomId = state.rooms[0]?.id || '';
      Store.saveState();
      render();
      window.ExamApp.refreshStepper();
      window.ExamApp.ui.toast(`Đã tạo ${count} phòng thi (sức chứa ${cap} em/phòng).`, 'success');
    });

    // Thêm 1 phòng
    panel.querySelector('#m2-btn-add-room')?.addEventListener('click', () => {
      const nextNum = state.rooms.length + 1;
      const room = {
        id: U.uid('room'),
        name: `Phòng ${String(nextNum).padStart(2, '0')}`,
        floor: nextNum <= 2 ? 1 : 2,
        capacity: 24,
        comboLabel: '',
        studentIds: [],
        layout: null,
      };
      state.rooms.push(room);
      Store.saveState();
      render();
      window.ExamApp.refreshStepper();
    });

    // Sửa thông tin từng phòng
    panel.querySelectorAll('.m2-room-name').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const rm = state.rooms.find((r) => r.id === e.target.dataset.id);
        if (rm) {
          rm.name = U.normalizeSpaces(e.target.value) || rm.name;
          Store.saveState();
          render();
        }
      });
    });
    panel.querySelectorAll('.m2-room-floor').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const rm = state.rooms.find((r) => r.id === e.target.dataset.id);
        if (rm) {
          rm.floor = parseInt(e.target.value, 10) || 1;
          Store.saveState();
          render();
        }
      });
    });
    panel.querySelectorAll('.m2-room-cap').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const rm = state.rooms.find((r) => r.id === e.target.dataset.id);
        if (rm) {
          rm.capacity = Math.max(1, parseInt(e.target.value, 10) || 24);
          Store.saveState();
          render();
        }
      });
    });
    panel.querySelectorAll('.m2-room-del').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rm = state.rooms.find((r) => r.id === btn.dataset.id);
        if (!rm) return;
        if ((rm.studentIds?.length || 0) > 0 && !confirm(`Xóa "${rm.name}" đang có ${rm.studentIds.length} thí sinh?`)) return;
        (rm.studentIds || []).forEach((sid) => {
          const st = state.students.find((x) => x.id === sid);
          if (st) { st.roomId = ''; st.sbd = ''; }
        });
        state.rooms = state.rooms.filter((r) => r.id !== rm.id);
        Store.saveState();
        render();
        window.ExamApp.refreshStepper();
      });
    });

    // Xem danh sách phòng / nhảy sang sơ đồ
    panel.querySelectorAll('.m2-view-room').forEach((btn) => {
      btn.addEventListener('click', () => {
        activePreviewRoomId = btn.dataset.id;
        render();
      });
    });
    panel.querySelectorAll('.m2-open-seat').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.seatingView.selectedRoomId = btn.dataset.id;
        Store.saveState();
        window.ExamApp.goToStep(3);
      });
    });

    // Chuyển thủ công thí sinh sang phòng khác
    panel.querySelectorAll('.m2-move-student').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const sid = e.target.dataset.sid;
        const fromId = e.target.dataset.from;
        const toId = e.target.value;
        if (fromId === toId) return;
        const fromRoom = state.rooms.find((r) => r.id === fromId);
        const toRoom = state.rooms.find((r) => r.id === toId);
        const st = state.students.find((x) => x.id === sid);
        if (!fromRoom || !toRoom || !st) return;

        fromRoom.studentIds = fromRoom.studentIds.filter((id) => id !== sid);
        toRoom.studentIds.push(sid);
        st.roomId = toRoom.id;
        populateRoomLayout(fromRoom);
        populateRoomLayout(toRoom);
        regenerateSbdsOnly();
        render();
        window.ExamApp.ui.toast(`Đã chuyển ${st.fullName} từ ${fromRoom.name} sang ${toRoom.name}.`, 'success');
      });
    });
  }

  return {
    render,
    runAllocation,
    populateRoomLayout,
    buildSeatFillOrder,
  };
})();
