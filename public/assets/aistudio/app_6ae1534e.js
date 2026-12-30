/* ============================================================
   KHỞI TẠO ỨNG DỤNG & ĐIỀU HƯỚNG 5 BƯỚC (app.js)
   - Quản lý chuyển tab 5 bước tuần tự
   - Cập nhật tóm tắt trạng thái từng bước trên thanh stepper
   - Modal dùng chung & thông báo toast
   - Nút Lưu JSON / Tải JSON / Làm mới trên thanh đầu trang
   ============================================================ */

window.ExamApp = window.ExamApp || {};

(function () {
  const U = window.ExamApp.utils;
  const Store = window.ExamApp.storage;

  /** Hệ thống thông báo nhanh (Toast) & Modal dùng chung */
  const ui = {
    toast(message, type) {
      const container = document.getElementById('toast-container');
      if (!container) return;
      const el = document.createElement('div');
      el.className = 'toast ' + (type || 'info');
      el.textContent = message;
      container.appendChild(el);
      setTimeout(() => {
        el.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
        el.style.opacity = '0';
        el.style.transform = 'translateX(20px)';
        setTimeout(() => el.remove(), 260);
      }, 3600);
    },

    openModal(title, bodyHtml, footerHtml, wide) {
      const backdrop = document.getElementById('app-modal-backdrop');
      const dialog = document.getElementById('app-modal');
      document.getElementById('app-modal-title').textContent = title;
      document.getElementById('app-modal-body').innerHTML = bodyHtml;
      document.getElementById('app-modal-footer').innerHTML = footerHtml || '';
      dialog.classList.toggle('wide', Boolean(wide));
      backdrop.hidden = false;

      dialog.querySelectorAll('[data-close-modal]').forEach((btn) => {
        btn.addEventListener('click', ui.closeModal);
      });
      return dialog;
    },

    closeModal() {
      const backdrop = document.getElementById('app-modal-backdrop');
      if (backdrop) backdrop.hidden = true;
    },
  };

  window.ExamApp.ui = ui;

  /** Cập nhật số liệu tóm tắt trên thanh 5 bước */
  function refreshStepper() {
    const state = Store.getState();
    const totalStudents = state.students.length;
    const eligibleStudents = state.students.filter((s) => !s.isExempt).length;
    const activeRooms = state.rooms.filter((r) => (r.studentIds?.length || 0) > 0).length;
    const assignedStudents = state.rooms.reduce((sum, r) => sum + (r.studentIds?.length || 0), 0);
    const proctorsCount = state.proctors.length;
    const assignedProctorSlots = Object.values(state.assignments || {}).reduce((s1, sess) => {
      return s1 + Object.values(sess || {}).reduce((s2, arr) => s2 + (arr || []).filter(Boolean).length, 0);
    }, 0);

    const sub1 = document.getElementById('step-sub-1');
    const sub2 = document.getElementById('step-sub-2');
    const sub3 = document.getElementById('step-sub-3');
    const sub4 = document.getElementById('step-sub-4');

    if (sub1) sub1.textContent = totalStudents ? `${totalStudents} HS (${eligibleStudents} dự thi)` : '0 học sinh';
    if (sub2) sub2.textContent = activeRooms ? `${activeRooms} phòng (${assignedStudents} TS)` : 'Chưa chia phòng';
    if (sub3) sub3.textContent = activeRooms ? `${activeRooms} sơ đồ sẵn sàng` : 'Ziczac / Kéo thả';
    if (sub4) sub4.textContent = proctorsCount ? `${proctorsCount} GV (${assignedProctorSlots} lượt)` : '0 giáo viên';

    const tabs = document.querySelectorAll('.step-tab');
    tabs.forEach((tab) => {
      const step = parseInt(tab.dataset.step, 10);
      const isDone =
        (step === 1 && totalStudents > 0) ||
        (step === 2 && activeRooms > 0) ||
        (step === 3 && activeRooms > 0) ||
        (step === 4 && assignedProctorSlots > 0);
      tab.classList.toggle('completed', isDone && step !== state.currentStep);
    });
  }

  /** Chuyển sang bước 1..5 */
  function goToStep(stepNum) {
    const step = Math.max(1, Math.min(5, parseInt(stepNum, 10) || 1));
    const state = Store.getState();
    state.currentStep = step;
    Store.saveState();

    document.querySelectorAll('.step-tab').forEach((tab) => {
      tab.classList.toggle('active', parseInt(tab.dataset.step, 10) === step);
    });
    document.querySelectorAll('.module-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-step-${step}`);
    });

    if (step === 1) window.ExamApp.module1.render();
    if (step === 2) window.ExamApp.module2.render();
    if (step === 3) window.ExamApp.module3.render();
    if (step === 4) window.ExamApp.module4.render();
    if (step === 5) window.ExamApp.module5.render();

    refreshStepper();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** Xuất toàn bộ dữ liệu JSON */
  function exportJSONFile() {
    const data = Store.buildExportJSON();
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    U.downloadText(JSON.stringify(data, null, 2), `iPhongThi_DuLieu_${stamp}.json`, 'application/json;charset=utf-8');
    ui.toast('Đã lưu file dữ liệu JSON thành công.', 'success');
  }

  /** Xuất file examData.json chuẩn tra cứu */
  function exportExamDataJSON() {
    const data = Store.buildExamDataJSON();
    U.downloadText(JSON.stringify(data, null, 2), 'examData.json', 'application/json;charset=utf-8');
    ui.toast('Đã xuất file examData.json.', 'success');
  }

  /** Xuất file schedule.json chuẩn lịch thi & giám thị */
  function exportScheduleJSON() {
    const data = Store.buildScheduleJSON();
    U.downloadText(JSON.stringify(data, null, 2), 'schedule.json', 'application/json;charset=utf-8');
    ui.toast('Đã xuất file schedule.json.', 'success');
  }

  window.ExamApp.goToStep = goToStep;
  window.ExamApp.refreshStepper = refreshStepper;
  window.ExamApp.exportJSONFile = exportJSONFile;
  window.ExamApp.exportExamDataJSON = exportExamDataJSON;
  window.ExamApp.exportScheduleJSON = exportScheduleJSON;

  /** Khởi tạo khi DOM sẵn sàng */
  document.addEventListener('DOMContentLoaded', () => {
    Store.loadState();

    // Sự kiện click 5 tab
    document.querySelectorAll('.step-tab').forEach((tab) => {
      tab.addEventListener('click', () => goToStep(parseInt(tab.dataset.step, 10)));
    });

    // Đóng modal khi nhấn × hoặc click ngoài nền
    document.getElementById('app-modal-close')?.addEventListener('click', ui.closeModal);
    document.getElementById('app-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'app-modal-backdrop') ui.closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') ui.closeModal();
    });

    // Nút Lưu / Tải JSON / Làm mới trên header
    document.getElementById('btn-header-export-json')?.addEventListener('click', exportJSONFile);
    document.getElementById('btn-header-import-json')?.addEventListener('click', () => {
      document.getElementById('global-json-input')?.click();
    });
    document.getElementById('global-json-input')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const obj = JSON.parse(ev.target.result);
          Store.importFromJSONObject(obj);
          goToStep(Store.getState().currentStep || 1);
          ui.toast(`Đã nạp dữ liệu JSON (${Store.getState().students.length} học sinh)!`, 'success');
        } catch (err) {
          ui.toast('Lỗi đọc file JSON: ' + err.message, 'error');
        }
      };
      reader.readAsText(file, 'utf-8');
    });

    document.getElementById('btn-header-reset')?.addEventListener('click', () => {
      if (!confirm('Xóa toàn bộ dữ liệu đã lưu tạm trên trình duyệt và bắt đầu lại từ đầu?')) return;
      Store.resetState();
      goToStep(1);
      ui.toast('Đã làm mới toàn bộ dữ liệu.', 'warning');
    });

    // Render bước đang lưu gần nhất (mặc định bước 1) & khởi tạo thanh tra cứu
    window.ExamApp.lookup?.init();
    goToStep(Store.getState().currentStep || 1);
  });
})();
