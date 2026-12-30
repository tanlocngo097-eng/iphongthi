/* ============================================================
   QUẢN LÝ TRẠNG THÁI & LƯU TRỮ LOCALSTORAGE / JSON (storage.js)
   Hệ thống iPhongThi - Quản lí và tra cứu phòng thi
   Hỗ trợ xuất/nhập JSON đầy đủ, examData.json và schedule.json
   ============================================================ */

window.ExamApp = window.ExamApp || {};

window.ExamApp.storage = (function () {
  const SYSTEM_NAME = 'Hệ thống iPhongThi - Quản lí và tra cứu phòng thi';
  const STORAGE_KEY = 'iphongthi_v1';
  const LEGACY_KEY = 'nvh_exam_manager_v1';
  const SCHEMA_VERSION = '1.0.0';

  const DEFAULT_COMBOS = [
    'KHTN 1 (Lý-Hóa-Sinh)',
    'KHTN 2 (Lý-Hóa-Tin)',
    'KHXH 1 (Sử-Địa-GDKTPL)',
    'KHXH 2 (Sử-Địa-CN)',
  ];

  function createDefaultState() {
    const today = new Date();
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const yyyy = today.getFullYear();

    return {
      version: SCHEMA_VERSION,
      currentStep: 1,
      meta: {
        systemName: SYSTEM_NAME,
        department: 'SỞ GD&ĐT TP. CẦN THƠ',
        school: 'TRƯỜNG THPT NGUYỄN VIỆT HỒNG',
        examName: 'KỲ THI KIỂM TRA GIỮA HỌC KỲ II',
        schoolYear: `${yyyy} - ${yyyy + 1}`,
        examDate: `${dd}/${mm}/${yyyy}`,
        location: 'Cần Thơ',
        preparerName: '',
        signerTitle: 'HIỆU TRƯỞNG',
        signerName: '',
      },
      subjectCombos: [...DEFAULT_COMBOS],
      // Ma trận tổ hợp môn mặc định theo lớp: { "12A1": "KHTN 1 (Lý-Hóa-Sinh)", ... }
      classComboMatrix: {},
      students: [],
      rooms: [],
      roomConfig: {
        rule: 'mixed',
        sbdPrefix: 'NVH_',
        sbdDigits: 4,
        sbdMode: 'continuous',
        sbdStart: 1,
        prioritizeFloor1: true,
      },
      seatingView: {
        selectedRoomId: '',
        viewDirection: 'proctor',
        defaultAisles: 3,
        defaultDesksPerAisle: 4,
        defaultSeatsPerDesk: 2,
        defaultFillOrder: 'zigzag',
      },
      proctors: [],
      proctorConfig: {
        proctorsPerRoom: 2,
        sessions: [
          { id: 'ca_1', name: 'Ca 1 - Ngữ văn (Sáng ngày 1)' },
          { id: 'ca_2', name: 'Ca 2 - Toán (Chiều ngày 1)' },
          { id: 'ca_3', name: 'Ca 3 - Tiếng Anh / Tự chọn (Sáng ngày 2)' },
        ],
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
      updatedAt: new Date().toISOString(),
    };
  }

  let state = createDefaultState();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
      if (!raw) {
        state = createDefaultState();
        return state;
      }
      const parsed = JSON.parse(raw);
      const base = createDefaultState();
      state = {
        ...base,
        ...parsed,
        meta: { ...base.meta, ...(parsed.meta || {}), systemName: SYSTEM_NAME },
        roomConfig: { ...base.roomConfig, ...(parsed.roomConfig || {}) },
        seatingView: { ...base.seatingView, ...(parsed.seatingView || {}) },
        proctorConfig: {
          ...base.proctorConfig,
          ...(parsed.proctorConfig || {}),
          sessions: Array.isArray(parsed.proctorConfig?.sessions) && parsed.proctorConfig.sessions.length
            ? parsed.proctorConfig.sessions
            : base.proctorConfig.sessions,
        },
        exportConfig: { ...base.exportConfig, ...(parsed.exportConfig || {}) },
        subjectCombos: Array.isArray(parsed.subjectCombos) && parsed.subjectCombos.length
          ? parsed.subjectCombos
          : [...DEFAULT_COMBOS],
        classComboMatrix: parsed.classComboMatrix && typeof parsed.classComboMatrix === 'object' ? parsed.classComboMatrix : {},
        students: Array.isArray(parsed.students) ? parsed.students : [],
        rooms: Array.isArray(parsed.rooms) ? parsed.rooms : [],
        proctors: Array.isArray(parsed.proctors) ? parsed.proctors : [],
        assignments: parsed.assignments && typeof parsed.assignments === 'object' ? parsed.assignments : {},
      };
    } catch (err) {
      console.warn('Không thể khôi phục dữ liệu từ localStorage:', err);
      state = createDefaultState();
    }
    return state;
  }

  function saveState() {
    try {
      state.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      const badge = document.getElementById('save-status');
      if (badge) {
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        const ss = String(now.getSeconds()).padStart(2, '0');
        badge.innerHTML = `<span class="save-dot"></span><span>Đã lưu ${hh}:${mm}:${ss}</span>`;
      }
      return true;
    } catch (err) {
      console.warn('Lỗi lưu localStorage:', err);
      return false;
    }
  }

  function getState() {
    return state;
  }

  function resetState() {
    state = createDefaultState();
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_KEY);
    saveState();
    return state;
  }

  /** Lấy nhãn vị trí ghế theo studentId cho 1 phòng */
  function buildSeatLabelMap(room) {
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
            const side = seatsPerDesk === 2 ? (sp === 0 ? 'Trái' : 'Phải') : '';
            map[sid] = `Dãy ${a + 1} - Bàn ${d + 1}${side ? ' (' + side + ')' : ''}`;
          }
        }
      }
    }
    return map;
  }

  /** Xuất định dạng chuẩn examData.json (dùng cho trang tra cứu) */
  function buildExamDataJSON() {
    const roomMap = {};
    const seatMaps = {};
    state.rooms.forEach((r) => {
      roomMap[r.id] = r;
      seatMaps[r.id] = buildSeatLabelMap(r);
    });

    const records = state.students.map((s) => {
      const room = s.roomId ? roomMap[s.roomId] : null;
      return {
        sbd: s.isExempt ? '' : (s.sbd || ''),
        studentCode: s.studentCode || '',
        fullName: s.fullName || '',
        dob: s.dob || '',
        gender: s.gender || '',
        className: s.className || '',
        subjectCombo: s.subjectCombo || '',
        room: room ? room.name : (s.isExempt ? 'Miễn thi' : ''),
        roomName: room ? room.name : (s.isExempt ? 'Miễn thi' : ''),
        floor: room ? room.floor : '',
        seat: room ? (seatMaps[room.id]?.[s.id] || '') : '',
        note: s.isDisability ? (s.note ? `Ưu tiên tầng 1; ${s.note}` : 'Ưu tiên tầng 1') : (s.note || ''),
        isExempt: Boolean(s.isExempt),
        isDisability: Boolean(s.isDisability),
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

  /** Xuất định dạng chuẩn schedule.json (ca thi, phòng thi và giám thị) */
  function buildScheduleJSON() {
    const proctorMap = {};
    state.proctors.forEach((p) => { proctorMap[p.id] = p; });
    const rooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0);

    const sessions = state.proctorConfig.sessions.map((sess) => ({
      id: sess.id,
      name: sess.name,
      rooms: rooms.map((room) => {
        const assigned = state.assignments?.[sess.id]?.[room.id] || [];
        return {
          roomId: room.id,
          roomName: room.name,
          floor: room.floor,
          comboLabel: room.comboLabel || '',
          proctors: assigned.map((pid) => proctorMap[pid]?.fullName || '').filter(Boolean),
        };
      }),
    }));

    return {
      system: SYSTEM_NAME,
      version: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      meta: state.meta,
      sessions,
    };
  }

  /** Xuất toàn bộ dữ liệu sao lưu JSON */
  function buildExportJSON() {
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
      lookupIndex: buildExamDataJSON().students,
      schedule: buildScheduleJSON(),
    };
  }

  function importFromJSONObject(obj) {
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.students)) {
      throw new Error('File JSON không đúng định dạng dữ liệu của Hệ thống iPhongThi.');
    }
    const base = createDefaultState();
    state = {
      ...base,
      ...obj,
      meta: { ...base.meta, ...(obj.meta || {}), systemName: SYSTEM_NAME },
      roomConfig: { ...base.roomConfig, ...(obj.roomConfig || {}) },
      seatingView: { ...base.seatingView, ...(obj.seatingView || {}) },
      proctorConfig: {
        ...base.proctorConfig,
        ...(obj.proctorConfig || {}),
        sessions: Array.isArray(obj.proctorConfig?.sessions) && obj.proctorConfig.sessions.length
          ? obj.proctorConfig.sessions
          : base.proctorConfig.sessions,
      },
      exportConfig: { ...base.exportConfig, ...(obj.exportConfig || {}) },
      subjectCombos: Array.isArray(obj.subjectCombos) && obj.subjectCombos.length
        ? obj.subjectCombos
        : [...DEFAULT_COMBOS],
      classComboMatrix: obj.classComboMatrix && typeof obj.classComboMatrix === 'object' ? obj.classComboMatrix : {},
      students: Array.isArray(obj.students) ? obj.students : [],
      rooms: Array.isArray(obj.rooms) ? obj.rooms : [],
      proctors: Array.isArray(obj.proctors) ? obj.proctors : [],
      assignments: obj.assignments && typeof obj.assignments === 'object' ? obj.assignments : {},
    };
    saveState();
    return state;
  }

  return {
    SYSTEM_NAME,
    STORAGE_KEY,
    DEFAULT_COMBOS,
    loadState,
    saveState,
    getState,
    resetState,
    buildExamDataJSON,
    buildScheduleJSON,
    buildExportJSON,
    importFromJSONObject,
  };
})();
