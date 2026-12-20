window.SmartExamAdmin = (function () {
  const esc = (s) => SmartExam.escapeHtml(s);
  let clockTimer = null;

  const state = {
    teacherSearch: '',
    teacherStatus: '',
    teacherPage: 1,
    studentSearch: '',
    studentClass: 0,
    studentDept: 0,
    studentPage: 1,
    auditFilter: '',
    auditPage: 1,
    secStatus: '',
    secPage: 1,
  };

  function stopClock() {
    if (clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  }

  function pageHeader(title, desc, badge = '') {
    return `
      <div class="page-header-bar">
        <div>
          <h2>${esc(title)}</h2>
          <p>${esc(desc)}</p>
        </div>
        ${badge ? `<span class="badge badge-blue" style="font-size:12px;padding:5px 10px;">${esc(badge)}</span>` : ''}
      </div>`;
  }

  function startClock(el) {
    stopClock();
    const update = () => {
      if (!el || !document.body.contains(el)) {
        stopClock();
        return;
      }
      const now = new Date();
      el.textContent = now.toLocaleDateString('id-ID', {
        weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
      }) + ' · ' + now.toLocaleTimeString('id-ID', {
        hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
    };
    update();
    clockTimer = setInterval(update, 1000);
  }

  async function renderTab(root, titleEl, tab) {
    stopClock();
    if (window.SmartExamTeacher && typeof window.SmartExamTeacher.stopPolling === 'function') {
      window.SmartExamTeacher.stopPolling();
    }
    if (['ujian', 'bank_soal', 'monitoring', 'hasil'].includes(tab)) {
      const map = { ujian: 'exams', bank_soal: 'questions', monitoring: 'monitoring', hasil: 'results' };
      return window.SmartExamTeacher.renderTab(root, titleEl, map[tab], true);
    }

    switch (tab) {
      case 'dashboard': return renderDashboard(root, titleEl);
      case 'guru': return renderTeachers(root, titleEl);
      case 'siswa': return renderStudents(root, titleEl);
      case 'kelas': return renderClasses(root, titleEl);
      case 'jurusan': return renderDepartments(root, titleEl);
      case 'mapel': return renderSubjects(root, titleEl);
      case 'tahun_ajaran': return renderAcademicYears(root, titleEl);
      case 'pengumuman': return renderAnnouncements(root, titleEl);
      case 'security': return renderSecurity(root, titleEl);
      case 'audit': return renderAudit(root, titleEl);
      case 'backup': return renderBackup(root, titleEl);
      case 'pengaturan': return renderSettings(root, titleEl);
      case 'profil': return renderProfile(root, titleEl);
      default: return renderDashboard(root, titleEl);
    }
  }

  // ==================== DASHBOARD UTAMA ====================
  async function renderDashboard(root, titleEl) {
    titleEl.textContent = 'Dashboard Utama';
    const d = await SmartExam.api('/api/admin.php?action=dashboard');
    const st = d.stats || {};
    const schoolName = d.schoolName || document.querySelector('meta[name="school-name"]')?.getAttribute('content') || 'SMK PATRIOT 1 BEKASI';
    const sd = d.scoreDistribution || {};
    const distVals = [Number(sd.s_85_100 || 0), Number(sd.s_75_84 || 0), Number(sd.s_60_74 || 0), Number(sd.s_lt_60 || 0)];
    const hasBar = Array.isArray(d.scoreBySubject) && d.scoreBySubject.length > 0;
    const hasDist = distVals.some((v) => v > 0);
    const totalEntities = Number(st.students || 0) + Number(st.teachers || 0) + Number(st.classes || 0) + Number(st.subjects || 0) + Number(st.exams || 0);

    root.innerHTML = `
      <div class="dashboard-welcome">
        <div>
          <h1>Selamat datang, Super Admin</h1>
          <p>${esc(schoolName)} · Panel Kendali Utama Sistem Ujian Sekolah</p>
        </div>
        <div class="welcome-meta">
          <span class="welcome-clock" id="dash-live-clock">Memuat waktu...</span>
          <button type="button" class="btn-gold btn-sm" id="btn-refresh-dash">Refresh Data</button>
        </div>
      </div>

      ${totalEntities === 0 ? '<div class="alert-info">Belum ada data master atau ujian di database saat ini. Mulai isi data melalui kelompok menu <strong>B. Master Data</strong>.</div>' : ''}

      <div class="stats-grid">
        <div class="card stat-card"><div class="stat-label">Total Siswa</div><div class="stat-val">${Number(st.students || 0)}</div><div class="stat-sub">Peserta didik terdaftar</div></div>
        <div class="card stat-card"><div class="stat-label">Total Guru / Pengawas</div><div class="stat-val">${Number(st.teachers || 0)}</div><div class="stat-sub">Pengampu &amp; pengawas aktif</div></div>
        <div class="card stat-card"><div class="stat-label">Total Kelas</div><div class="stat-val">${Number(st.classes || 0)}</div><div class="stat-sub">Rombongan belajar</div></div>
        <div class="card stat-card"><div class="stat-label">Total Jurusan</div><div class="stat-val">${Number(st.departments || 0)}</div><div class="stat-sub">Kompetensi keahlian aktif</div></div>
        <div class="card stat-card"><div class="stat-label">Total Mata Pelajaran</div><div class="stat-val">${Number(st.subjects || 0)}</div><div class="stat-sub">Mapel kurikulum terdaftar</div></div>
        <div class="card stat-card accent-gold"><div class="stat-label">Total Ujian</div><div class="stat-val">${Number(st.exams || 0)}</div><div class="stat-sub">Aktif: ${Number(st.active || 0)} · Terjadwal: ${Number(st.upcoming || 0)} · Selesai: ${Number(st.closed || 0)}</div></div>
      </div>

      <div class="card">
        <div class="toolbar" style="margin-bottom:8px;">
          <h3 class="card-title" style="margin:0;">Ringkasan Operasional Sekolah</h3>
          <span class="badge badge-blue">Live Database MySQL</span>
        </div>
        <div class="grid-2" style="gap:10px;font-size:13px;">
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;">
            <div><strong>Sesi Login Aktif:</strong> ${Number(st.activeSessions || 0)} pengguna online</div>
            <div style="margin-top:4px;"><strong>Ujian Sedang Berlangsung:</strong> ${Number(st.active || 0)} ujian</div>
          </div>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;">
            <div><strong>Ujian Terjadwal / Draft:</strong> ${Number(st.upcoming || 0)} ujian</div>
            <div style="margin-top:4px;"><strong>Menunggu Penilaian Esai:</strong> ${Number(st.pendingEssays || 0)} lembar jawaban</div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">Rata-Rata Nilai Ujian</h3>
          ${hasBar
            ? '<div style="height:240px;position:relative;"><canvas id="admin-chart-bar"></canvas></div>'
            : '<div class="empty-state">Belum ada hasil nilai ujian yang tersedia untuk ditampilkan dalam grafik.</div>'}
        </div>
        <div class="card">
          <h3 class="card-title">Distribusi Nilai</h3>
          ${hasDist
            ? '<div style="height:240px;position:relative;"><canvas id="admin-chart-dist"></canvas></div>'
            : '<div class="empty-state">Belum ada distribusi nilai ujian yang tercatat di database.</div>'}
        </div>
      </div>

      <div class="card">
        <h3 class="card-title">Aktivitas Terbaru</h3>
        ${(d.recentLogs || []).length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Waktu</th><th>Pengguna</th><th>Role</th><th>Aksi</th><th>Detail</th></tr></thead>
            <tbody>${d.recentLogs.map((l) => `
              <tr>
                <td style="white-space:nowrap;">${esc(l.created_at)}</td>
                <td><strong>${esc(l.username || '-')}</strong></td>
                <td><span class="badge badge-slate">${esc(l.role_code || '-')}</span></td>
                <td><span class="badge badge-blue">${esc(l.action_type)}</span></td>
                <td>${esc(l.details || '-')}</td>
              </tr>`).join('')}</tbody>
          </table></div>` : '<div class="empty-state">Belum ada catatan aktivitas sistem.</div>'}
      </div>`;

    startClock(document.getElementById('dash-live-clock'));
    document.getElementById('btn-refresh-dash')?.addEventListener('click', () => {
      renderDashboard(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    });

    if (window.Chart) {
      if (hasBar) {
        new Chart(document.getElementById('admin-chart-bar'), {
          type: 'bar',
          data: {
            labels: d.scoreBySubject.map((s) => s.subject_name),
            datasets: [{ label: 'Rata-rata Nilai', data: d.scoreBySubject.map((s) => Number(s.avg_score || 0)), backgroundColor: '#0f2d6b' }],
          },
          options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100 } } },
        });
      }
      if (hasDist) {
        new Chart(document.getElementById('admin-chart-dist'), {
          type: 'doughnut',
          data: {
            labels: ['85–100 (Sangat Baik)', '75–84 (Tuntas)', '60–74 (Cukup)', '< 60 (Remedial)'],
            datasets: [{ data: distVals, backgroundColor: ['#059669', '#0f2d6b', '#facc15', '#dc2626'] }],
          },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
        });
      }
    }
  }

  // ==================== GURU / PENGAWAS ====================
  async function renderTeachers(root, titleEl) {
    titleEl.textContent = 'Manajemen Guru & Pengawas';
    const qs = new URLSearchParams({
      page: String(state.teacherPage),
      per_page: '10',
    });
    if (state.teacherSearch) qs.set('search', state.teacherSearch);
    if (state.teacherStatus) qs.set('status', state.teacherStatus);
    const d = await SmartExam.api('/api/admin.php?action=teachers_list&' + qs.toString());
    const teachers = d.teachers || [];
    const pg = d.pagination || { total: teachers.length, page: 1, per_page: 10, total_pages: 1 };
    state.teacherPage = pg.page;

    root.innerHTML = `
      ${pageHeader('Manajemen Guru & Pengawas', 'Kelola akun pengampu mata pelajaran dan pengawas ruang ujian sekolah.', `${pg.total} Guru`)}
      <div class="card">
        <div class="toolbar">
          <div class="toolbar-group">
            <input class="input" id="t-search" style="width:230px;" placeholder="Cari nama, username, NIP..." value="${esc(state.teacherSearch)}">
            <select class="input" id="t-status" style="width:150px;">
              <option value="">Semua Status</option>
              <option value="active" ${state.teacherStatus === 'active' ? 'selected' : ''}>Aktif</option>
              <option value="inactive" ${state.teacherStatus === 'inactive' ? 'selected' : ''}>Nonaktif</option>
            </select>
            <button class="btn-secondary" id="t-filter-btn">Cari</button>
          </div>
          <button class="btn-primary" id="t-add-btn">+ Tambah Guru / Pengawas</button>
        </div>
        ${teachers.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Nama Lengkap</th><th>Username &amp; Email</th><th>NIP / Spesialisasi</th><th>Status</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${teachers.map((t) => `
              <tr>
                <td><strong>${esc(t.full_name)}</strong><div style="font-size:11px;color:#64748b;">Telp: ${esc(t.phone || '-')}</div></td>
                <td><code>${esc(t.username)}</code><div style="font-size:11px;color:#64748b;">${esc(t.email || '-')}</div></td>
                <td>${esc(t.nip || '-')}<div style="font-size:11px;color:#64748b;">${esc(t.specialization || '-')}</div></td>
                <td><span class="badge ${t.status === 'active' ? 'badge-green' : 'badge-red'}">${t.status === 'active' ? 'Aktif' : 'Nonaktif'}</span></td>
                <td style="text-align:right;white-space:nowrap;">
                  <button class="btn-secondary btn-sm t-detail" data-id="${t.teacher_id}">Detail</button>
                  <button class="btn-secondary btn-sm t-edit" data-id="${t.teacher_id}">Edit</button>
                  <button class="btn-secondary btn-sm t-toggle" data-uid="${t.user_id}" data-next="${t.status === 'active' ? 'inactive' : 'active'}">${t.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}</button>
                  <button class="btn-gold btn-sm t-reset" data-id="${t.teacher_id}" data-name="${esc(t.full_name)}">Reset Password</button>
                  <button class="btn-danger btn-sm t-del" data-id="${t.teacher_id}" data-name="${esc(t.full_name)}">Hapus</button>
                </td>
              </tr>`).join('')}</tbody>
          </table></div>
          ${SmartExam.renderServerPagination(pg)}
        ` : '<div class="empty-state">Tidak ada data guru/pengawas yang sesuai filter.</div>'}
      </div>`;

    document.getElementById('t-filter-btn').onclick = () => {
      state.teacherSearch = document.getElementById('t-search').value.trim();
      state.teacherStatus = document.getElementById('t-status').value;
      state.teacherPage = 1;
      renderTeachers(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    };
    document.getElementById('t-search').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('t-filter-btn').click();
    });
    root.querySelectorAll('[data-page]').forEach((b) => (b.onclick = () => {
      state.teacherPage = Number(b.dataset.page);
      renderTeachers(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    }));

    const openTeacherForm = (item = null) => {
      SmartExam.openModal(item ? 'Edit Guru / Pengawas' : 'Tambah Guru / Pengawas Baru', `
        <form id="teacher-form" class="stack-form">
          <div class="form-grid">
            <div class="col-span-2"><label class="field-label">Nama Lengkap *</label><input name="full_name" required value="${esc(item?.full_name || '')}"></div>
            <div><label class="field-label">Username Login *</label><input name="username" required minlength="3" value="${esc(item?.username || '')}"></div>
            <div><label class="field-label">Email</label><input type="email" name="email" value="${esc(item?.email || '')}"></div>
            ${item ? `
              <div><label class="field-label">Status Akun</label><select name="status"><option value="active" ${item.status === 'active' ? 'selected' : ''}>Aktif</option><option value="inactive" ${item.status === 'inactive' ? 'selected' : ''}>Nonaktif</option></select></div>
            ` : `
              <div><label class="field-label">Password Awal (min. 6 karakter) *</label><input type="password" name="password" required minlength="6"></div>
            `}
            <div><label class="field-label">NIP</label><input name="nip" value="${esc(item?.nip || '')}"></div>
            <div><label class="field-label">No. Telepon</label><input name="phone" value="${esc(item?.phone || '')}"></div>
            <div><label class="field-label">Spesialisasi Mapel</label><input name="specialization" value="${esc(item?.specialization || '')}"></div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
            <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
            <button type="submit" class="btn-primary">Simpan Data</button>
          </div>
        </form>`);
      SmartExam.lockForm(document.getElementById('teacher-form'), async (e) => {
        const fd = Object.fromEntries(new FormData(e.target).entries());
        if (item) {
          fd.teacher_id = item.teacher_id;
          await SmartExam.api('/api/admin.php?action=teacher_update', 'POST', fd);
          SmartExam.toast('success', 'Data guru diperbarui.');
        } else {
          await SmartExam.api('/api/admin.php?action=teacher_create', 'POST', fd);
          SmartExam.toast('success', 'Guru/Pengawas berhasil ditambahkan.');
        }
        SmartExam.closeModal();
        renderTeachers(root, titleEl);
      });
    };

    document.getElementById('t-add-btn').onclick = () => openTeacherForm(null);
    root.querySelectorAll('.t-detail').forEach((b) => {
      b.onclick = async () => {
        try {
          const det = await SmartExam.api(`/api/admin.php?action=teacher_detail&teacher_id=${b.dataset.id}`);
          const t = det.teacher || {};
          SmartExam.openModal(`Detail Guru & Pengawas: ${t.full_name || ''}`, `
            <table class="data-table" style="margin-bottom:12px;">
              <tbody>
                <tr><th>Nama Lengkap</th><td><strong>${esc(t.full_name)}</strong></td></tr>
                <tr><th>Username / Email</th><td><code>${esc(t.username)}</code> · ${esc(t.email || '-')}</td></tr>
                <tr><th>NIP / Telepon</th><td>${esc(t.nip || '-')} · ${esc(t.phone || '-')}</td></tr>
                <tr><th>Spesialisasi</th><td>${esc(t.specialization || '-')}</td></tr>
                <tr><th>Status &amp; Login Terakhir</th><td><span class="badge ${t.status === 'active' ? 'badge-green' : 'badge-red'}">${esc(t.status)}</span> · ${esc(t.last_login_at || 'Belum pernah')}</td></tr>
              </tbody>
            </table>
            <h4 style="margin:8px 0;font-size:13px;">Mata Pelajaran Diampu (${(det.subjects || []).length})</h4>
            <div style="font-size:12px;margin-bottom:10px;">${(det.subjects || []).length ? det.subjects.map((s) => `<span class="badge badge-blue" style="margin:2px;">${esc(s.code)} — ${esc(s.name)}</span>`).join('') : '<span style="color:#64748b;">Belum ditugaskan ke mata pelajaran.</span>'}</div>
            <h4 style="margin:8px 0;font-size:13px;">Ujian Dikelola (${(det.exams || []).length})</h4>
            <div style="font-size:12px;">${(det.exams || []).length ? det.exams.map((ex) => `<div style="padding:3px 0;border-bottom:1px solid #f1f5f9;">${esc(ex.title)} (<code>${esc(ex.exam_token)}</code> · ${esc(ex.status)})</div>`).join('') : '<span style="color:#64748b;">Belum membuat ujian.</span>'}</div>
          `, true);
        } catch (err) { SmartExam.toast('error', err.message); }
      };
    });
    root.querySelectorAll('.t-edit').forEach((b) => {
      b.onclick = () => openTeacherForm(teachers.find((x) => Number(x.teacher_id) === Number(b.dataset.id)));
    });
    root.querySelectorAll('.t-toggle').forEach((b) => {
      b.onclick = async () => {
        try {
          await SmartExam.api('/api/admin.php?action=teacher_toggle', 'POST', { user_id: Number(b.dataset.uid), status: b.dataset.next });
          SmartExam.toast('success', 'Status akun diperbarui.');
          renderTeachers(root, titleEl);
        } catch (err) { SmartExam.toast('error', err.message); }
      };
    });
    root.querySelectorAll('.t-reset').forEach((b) => {
      b.onclick = () => {
        SmartExam.openModal(`Reset Password: ${b.dataset.name}`, `
          <form id="reset-pass-form" class="stack-form">
            <label class="field-label">Password Baru (min. 6 karakter)</label>
            <input type="password" name="new_password" required minlength="6">
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
              <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
              <button type="submit" class="btn-primary">Reset Password</button>
            </div>
          </form>`);
        SmartExam.lockForm(document.getElementById('reset-pass-form'), async (e) => {
          const new_password = new FormData(e.target).get('new_password');
          await SmartExam.api('/api/admin.php?action=teacher_reset_password', 'POST', { teacher_id: Number(b.dataset.id), new_password });
          SmartExam.toast('success', 'Password guru berhasil direset.');
          SmartExam.closeModal();
        });
      };
    });
    root.querySelectorAll('.t-del').forEach((b) => {
      b.onclick = () => SmartExam.confirm('Hapus Akun Guru', `Hapus permanen akun guru "${b.dataset.name}"?`, async () => {
        await SmartExam.api('/api/admin.php?action=teacher_delete', 'POST', { teacher_id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Guru dihapus.');
        renderTeachers(root, titleEl);
      }, true, 'Hapus');
    });
  }

  // ==================== SISWA ====================
  async function renderStudents(root, titleEl) {
    titleEl.textContent = 'Manajemen Siswa';
    const qs = new URLSearchParams({
      page: String(state.studentPage),
      per_page: '12',
    });
    if (state.studentSearch) qs.set('search', state.studentSearch);
    if (state.studentClass > 0) qs.set('class_id', String(state.studentClass));
    if (state.studentDept > 0) qs.set('department_id', String(state.studentDept));

    const [stRes, clsRes, deptRes, yrRes] = await Promise.all([
      SmartExam.api('/api/admin.php?action=students_list&' + qs.toString()),
      SmartExam.api('/api/admin.php?action=classes_list'),
      SmartExam.api('/api/admin.php?action=departments_list'),
      SmartExam.api('/api/admin.php?action=academic_years_list'),
    ]);
    const students = stRes.students || [];
    const pg = stRes.pagination || { total: students.length, page: 1, per_page: 12, total_pages: 1 };
    state.studentPage = pg.page;

    const exportQs = new URLSearchParams();
    if (state.studentSearch) exportQs.set('search', state.studentSearch);
    if (state.studentClass > 0) exportQs.set('class_id', String(state.studentClass));
    if (state.studentDept > 0) exportQs.set('department_id', String(state.studentDept));

    root.innerHTML = `
      ${pageHeader('Manajemen Siswa', 'Kelola peserta ujian, impor/ekspor CSV, filter kelas/jurusan, serta reset kata sandi siswa.', `${pg.total} Siswa`)}
      <div class="card">
        <div class="toolbar">
          <div class="toolbar-group">
            <input class="input" id="s-search" style="width:210px;" placeholder="Cari NIS, nama, username..." value="${esc(state.studentSearch)}">
            <select class="input" id="s-class" style="width:150px;">
              <option value="0">Semua Kelas</option>
              ${(clsRes.classes || []).map((c) => `<option value="${c.id}" ${state.studentClass === Number(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select>
            <select class="input" id="s-dept" style="width:140px;">
              <option value="0">Semua Jurusan</option>
              ${(deptRes.departments || []).map((d) => `<option value="${d.id}" ${state.studentDept === Number(d.id) ? 'selected' : ''}>${esc(d.code)}</option>`).join('')}
            </select>
            <button class="btn-secondary" id="s-filter-btn">Filter</button>
          </div>
          <div class="toolbar-group">
            <button class="btn-secondary" id="s-import-btn">Impor CSV</button>
            <a class="btn-secondary" href="${esc(SmartExam.url('/api/admin.php?action=students_export&' + exportQs.toString()))}">Ekspor CSV</a>
            <button class="btn-primary" id="s-add-btn">+ Tambah Siswa</button>
          </div>
        </div>
        ${students.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>NIS</th><th>Nama &amp; Username</th><th>Kelas &amp; Jurusan</th><th>Tahun Ajaran</th><th>Status</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${students.map((s) => `
              <tr>
                <td><code>${esc(s.nis)}</code></td>
                <td><strong>${esc(s.full_name)}</strong><div style="font-size:11px;color:#64748b;">@${esc(s.username)} · ${s.gender === 'P' ? 'Perempuan' : 'Laki-laki'}</div></td>
                <td>${esc(s.class_name)} · <span class="badge badge-blue">${esc(s.department_code)}</span></td>
                <td>${esc(s.academic_year_name)}</td>
                <td><span class="badge ${s.status === 'active' ? 'badge-green' : 'badge-red'}">${s.status === 'active' ? 'Aktif' : 'Nonaktif'}</span></td>
                <td style="text-align:right;white-space:nowrap;">
                  <button class="btn-secondary btn-sm s-detail" data-id="${s.student_id}">Detail</button>
                  <button class="btn-secondary btn-sm s-edit" data-id="${s.student_id}">Edit</button>
                  <button class="btn-secondary btn-sm s-toggle" data-uid="${s.user_id}" data-next="${s.status === 'active' ? 'inactive' : 'active'}">${s.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}</button>
                  <button class="btn-gold btn-sm s-reset" data-id="${s.student_id}" data-name="${esc(s.full_name)}">Reset Password</button>
                  <button class="btn-danger btn-sm s-del" data-id="${s.student_id}" data-name="${esc(s.full_name)}">Hapus</button>
                </td>
              </tr>`).join('')}</tbody>
          </table></div>
          ${SmartExam.renderServerPagination(pg)}
        ` : '<div class="empty-state">Tidak ada data siswa yang cocok dengan filter.</div>'}
      </div>`;

    document.getElementById('s-filter-btn').onclick = () => {
      state.studentSearch = document.getElementById('s-search').value.trim();
      state.studentClass = Number(document.getElementById('s-class').value);
      state.studentDept = Number(document.getElementById('s-dept').value);
      state.studentPage = 1;
      renderStudents(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    };
    document.getElementById('s-search').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('s-filter-btn').click();
    });
    root.querySelectorAll('[data-page]').forEach((b) => (b.onclick = () => {
      state.studentPage = Number(b.dataset.page);
      renderStudents(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    }));

    const openStudentModal = (item = null) => {
      SmartExam.openModal(item ? 'Edit Data Siswa' : 'Tambah Siswa Baru', `
        <form id="student-form" class="stack-form">
          <div class="form-grid">
            <div><label class="field-label">NIS *</label><input name="nis" required value="${esc(item?.nis || '')}"></div>
            <div><label class="field-label">Jenis Kelamin</label><select name="gender"><option value="L" ${item?.gender !== 'P' ? 'selected' : ''}>Laki-laki</option><option value="P" ${item?.gender === 'P' ? 'selected' : ''}>Perempuan</option></select></div>
            <div class="col-span-2"><label class="field-label">Nama Lengkap *</label><input name="full_name" required value="${esc(item?.full_name || '')}"></div>
            <div><label class="field-label">Username Login *</label><input name="username" required value="${esc(item?.username || '')}"></div>
            ${item ? `
              <div><label class="field-label">Status Akun</label><select name="status"><option value="active" ${item.status === 'active' ? 'selected' : ''}>Aktif</option><option value="inactive" ${item.status === 'inactive' ? 'selected' : ''}>Nonaktif</option></select></div>
            ` : `
              <div><label class="field-label">Password Awal (min. 6) *</label><input type="password" name="password" required minlength="6"></div>
            `}
            <div><label class="field-label">Kelas *</label><select name="class_id" required>
              <option value="">-- Pilih Kelas --</option>
              ${(clsRes.classes || []).map((c) => `<option value="${c.id}" ${Number(item?.class_id) === Number(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select></div>
            <div><label class="field-label">Jurusan *</label><select name="department_id" required>
              <option value="">-- Pilih Jurusan --</option>
              ${(deptRes.departments || []).map((d) => `<option value="${d.id}" ${Number(item?.department_id) === Number(d.id) ? 'selected' : ''}>${esc(d.code)} - ${esc(d.name)}</option>`).join('')}
            </select></div>
            <div class="col-span-2"><label class="field-label">Tahun Ajaran *</label><select name="academic_year_id" required>
              ${(yrRes.academicYears || []).map((y) => `<option value="${y.id}" ${Number(item?.academic_year_id || 1) === Number(y.id) ? 'selected' : ''}>${esc(y.name)}</option>`).join('')}
            </select></div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
            <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
            <button type="submit" class="btn-primary">Simpan Siswa</button>
          </div>
        </form>`);
      SmartExam.lockForm(document.getElementById('student-form'), async (e) => {
        const fd = Object.fromEntries(new FormData(e.target).entries());
        if (item) {
          fd.student_id = item.student_id;
          await SmartExam.api('/api/admin.php?action=student_update', 'POST', fd);
          SmartExam.toast('success', 'Data siswa diperbarui.');
        } else {
          await SmartExam.api('/api/admin.php?action=student_create', 'POST', fd);
          SmartExam.toast('success', 'Siswa berhasil ditambahkan.');
        }
        SmartExam.closeModal();
        renderStudents(root, titleEl);
      });
    };

    document.getElementById('s-add-btn').onclick = () => openStudentModal(null);
    root.querySelectorAll('.s-detail').forEach((b) => {
      b.onclick = async () => {
        try {
          const det = await SmartExam.api(`/api/admin.php?action=student_detail&student_id=${b.dataset.id}`);
          const s = det.student || {};
          SmartExam.openModal(`Detail Siswa: ${s.full_name || ''}`, `
            <table class="data-table" style="margin-bottom:12px;">
              <tbody>
                <tr><th>NIS / Nama</th><td><code>${esc(s.nis)}</code> — <strong>${esc(s.full_name)}</strong></td></tr>
                <tr><th>Username &amp; Gender</th><td><code>${esc(s.username)}</code> · ${s.gender === 'P' ? 'Perempuan' : 'Laki-laki'}</td></tr>
                <tr><th>Kelas &amp; Jurusan</th><td>${esc(s.class_name)} · <span class="badge badge-blue">${esc(s.department_code)}</span> (${esc(s.department_name)})</td></tr>
                <tr><th>Tahun Ajaran</th><td>${esc(s.academic_year_name)}</td></tr>
                <tr><th>Status &amp; Login Terakhir</th><td><span class="badge ${s.status === 'active' ? 'badge-green' : 'badge-red'}">${esc(s.status)}</span> · ${esc(s.last_login_at || 'Belum pernah')}</td></tr>
              </tbody>
            </table>
            <h4 style="margin:8px 0;font-size:13px;">Riwayat Ujian Terakhir (${(det.attempts || []).length})</h4>
            ${(det.attempts || []).length ? `<table class="data-table"><thead><tr><th>Ujian</th><th>Status</th><th>Mulai</th><th>Nilai</th></tr></thead><tbody>${det.attempts.map((a) => `<tr><td>${esc(a.exam_title)}</td><td>${esc(a.status)}</td><td style="font-size:11px;">${esc(a.started_at)}</td><td><strong>${a.final_score !== null ? Number(a.final_score).toFixed(1) : '-'}</strong></td></tr>`).join('')}</tbody></table>` : '<div class="empty-state">Siswa belum mengikuti ujian.</div>'}
          `, true);
        } catch (err) { SmartExam.toast('error', err.message); }
      };
    });
    root.querySelectorAll('.s-edit').forEach((b) => {
      b.onclick = () => openStudentModal(students.find((x) => Number(x.student_id) === Number(b.dataset.id)));
    });
    root.querySelectorAll('.s-toggle').forEach((b) => {
      b.onclick = async () => {
        try {
          await SmartExam.api('/api/admin.php?action=student_toggle', 'POST', { user_id: Number(b.dataset.uid), status: b.dataset.next });
          SmartExam.toast('success', 'Status akun siswa diperbarui.');
          renderStudents(root, titleEl);
        } catch (err) { SmartExam.toast('error', err.message); }
      };
    });
    root.querySelectorAll('.s-reset').forEach((b) => {
      b.onclick = () => {
        SmartExam.openModal(`Reset Password: ${b.dataset.name}`, `
          <form id="sr-form" class="stack-form">
            <label class="field-label">Password Baru (min. 6 karakter)</label>
            <input type="password" name="new_password" required minlength="6">
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
              <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
              <button type="submit" class="btn-primary">Simpan</button>
            </div>
          </form>`);
        SmartExam.lockForm(document.getElementById('sr-form'), async (e) => {
          await SmartExam.api('/api/admin.php?action=student_reset_password', 'POST', {
            student_id: Number(b.dataset.id),
            new_password: new FormData(e.target).get('new_password'),
          });
          SmartExam.toast('success', 'Password siswa direset.');
          SmartExam.closeModal();
        });
      };
    });
    root.querySelectorAll('.s-del').forEach((b) => {
      b.onclick = () => SmartExam.confirm('Hapus Siswa', `Hapus permanen siswa "${b.dataset.name}"?`, async () => {
        await SmartExam.api('/api/admin.php?action=student_delete', 'POST', { student_id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Siswa dihapus.');
        renderStudents(root, titleEl);
      }, true, 'Hapus');
    });

    document.getElementById('s-import-btn').onclick = () => {
      SmartExam.openModal('Impor Siswa dari CSV', `
        <div class="stack-form">
          <div class="alert-info">
            Kolom wajib: <code>nis,full_name,username,password,gender,class_name,department_code,academic_year</code><br>
            Pastikan nama kelas dan kode jurusan sudah dibuat sebelumnya.
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn-secondary btn-sm" id="dl-stud-tpl">Unduh Template CSV</button>
            <input type="file" id="csv-file-inp" accept=".csv,.txt">
          </div>
          <label class="field-label">Atau Tempel Data CSV di Sini:</label>
          <textarea id="csv-text-inp" rows="6" placeholder="nis,full_name,username,password,gender,class_name,department_code,academic_year&#10;2026001,Andi Pratama,andi2026,Pass12345,L,XII TKJ 1,TKJ,2026/2027"></textarea>
          <div id="csv-import-res" style="font-size:12px;"></div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
            <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Tutup</button>
            <button type="button" class="btn-primary" id="run-csv-import">Proses Impor CSV</button>
          </div>
        </div>`, true);

      document.getElementById('dl-stud-tpl').onclick = () => {
        const csv = '\uFEFFnis,full_name,username,password,gender,class_name,department_code,academic_year\n2026001,Andi Pratama,andi2026,Patriot2026,L,XII TKJ 1,TKJ,2026/2027\n';
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'template-import-siswa.csv';
        a.click();
      };
      document.getElementById('csv-file-inp').onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const r = new FileReader();
        r.onload = () => { document.getElementById('csv-text-inp').value = String(r.result || ''); };
        r.readAsText(file);
      };
      document.getElementById('run-csv-import').onclick = async () => {
        const btn = document.getElementById('run-csv-import');
        const rows = SmartExam.parseCsv(document.getElementById('csv-text-inp').value);
        if (!rows.length) return SmartExam.toast('error', 'Data CSV kosong atau format tidak valid.');
        btn.disabled = true;
        try {
          const res = await SmartExam.api('/api/admin.php?action=students_import', 'POST', { rows });
          document.getElementById('csv-import-res').innerHTML = `<div class="alert-info">${esc(res.message)}${res.errors?.length ? '<br>' + res.errors.map(esc).join('<br>') : ''}</div>`;
          SmartExam.toast('success', res.message);
          renderStudents(root, titleEl);
        } catch (err) { SmartExam.toast('error', err.message); }
        btn.disabled = false;
      };
    };
  }

  // ==================== KELAS ====================
  async function renderClasses(root, titleEl) {
    titleEl.textContent = 'Manajemen Kelas & Pengelompokan Siswa';
    const [clsRes, deptRes, yrRes] = await Promise.all([
      SmartExam.api('/api/admin.php?action=classes_list'),
      SmartExam.api('/api/admin.php?action=departments_list'),
      SmartExam.api('/api/admin.php?action=academic_years_list'),
    ]);
    const classes = clsRes.classes || [];
    root.innerHTML = `
      ${pageHeader('Manajemen Kelas', 'Atur rombongan belajar, tingkat kelas, jurusan terkait, serta pengelompokan siswa.', `${classes.length} Kelas`)}
      <div class="card">
        <div class="toolbar">
          <h3 class="card-title" style="margin:0;">Daftar Kelas (${classes.length})</h3>
          <button class="btn-primary" id="c-add-btn">+ Tambah Kelas</button>
        </div>
        ${classes.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Nama Kelas</th><th>Tingkat</th><th>Jurusan</th><th>Tahun Ajaran</th><th>Jumlah Siswa</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${classes.map((c) => `
              <tr>
                <td><strong>${esc(c.name)}</strong></td>
                <td>${esc(c.grade_level)}</td>
                <td><span class="badge badge-blue">${esc(c.department_code)}</span> ${esc(c.department_name)}</td>
                <td>${esc(c.academic_year_name || '-')}</td>
                <td><strong>${Number(c.student_count || 0)}</strong> siswa</td>
                <td style="text-align:right;white-space:nowrap;">
                  <button class="btn-gold btn-sm c-group" data-id="${c.id}" data-name="${esc(c.name)}">Daftar &amp; Kelola Siswa</button>
                  <button class="btn-secondary btn-sm c-edit" data-id="${c.id}">Edit</button>
                  <button class="btn-danger btn-sm c-del" data-id="${c.id}" data-name="${esc(c.name)}">Hapus</button>
                </td>
              </tr>`).join('')}</tbody>
          </table></div>` : '<div class="empty-state">Belum ada kelas. Klik Tambah Kelas untuk membuat rombel baru.</div>'}
      </div>`;

    const openClassModal = (item = null) => {
      SmartExam.openModal(item ? 'Edit Kelas' : 'Tambah Kelas Baru', `
        <form id="class-form" class="stack-form">
          <label class="field-label">Nama Kelas * (contoh: XII TKJ 1)</label>
          <input name="name" required value="${esc(item?.name || '')}">
          <div class="form-grid">
            <div><label class="field-label">Tingkat *</label><select name="grade_level">
              ${['X', 'XI', 'XII'].map((g) => `<option value="${g}" ${item?.grade_level === g ? 'selected' : ''}>${g}</option>`).join('')}
            </select></div>
            <div><label class="field-label">Jurusan *</label><select name="department_id" required>
              ${(deptRes.departments || []).map((d) => `<option value="${d.id}" ${Number(item?.department_id) === Number(d.id) ? 'selected' : ''}>${esc(d.code)} - ${esc(d.name)}</option>`).join('')}
            </select></div>
          </div>
          <label class="field-label">Tahun Ajaran</label>
          <select name="academic_year_id">
            ${(yrRes.academicYears || []).map((y) => `<option value="${y.id}" ${Number(item?.academic_year_id || 1) === Number(y.id) ? 'selected' : ''}>${esc(y.name)}</option>`).join('')}
          </select>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
            <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
            <button type="submit" class="btn-primary">Simpan Kelas</button>
          </div>
        </form>`);
      SmartExam.lockForm(document.getElementById('class-form'), async (e) => {
        const fd = Object.fromEntries(new FormData(e.target).entries());
        if (item) {
          fd.id = item.id;
          await SmartExam.api('/api/admin.php?action=class_update', 'POST', fd);
        } else {
          await SmartExam.api('/api/admin.php?action=class_create', 'POST', fd);
        }
        SmartExam.toast('success', 'Data kelas disimpan.');
        SmartExam.closeModal();
        renderClasses(root, titleEl);
      });
    };

    document.getElementById('c-add-btn').onclick = () => openClassModal(null);
    root.querySelectorAll('.c-edit').forEach((b) => {
      b.onclick = () => openClassModal(classes.find((x) => Number(x.id) === Number(b.dataset.id)));
    });
    root.querySelectorAll('.c-del').forEach((b) => {
      b.onclick = () => SmartExam.confirm('Hapus Kelas', `Hapus kelas "${b.dataset.name}"?`, async () => {
        await SmartExam.api('/api/admin.php?action=class_delete', 'POST', { id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Kelas dihapus.');
        renderClasses(root, titleEl);
      }, true, 'Hapus');
    });
    root.querySelectorAll('.c-group').forEach((b) => {
      b.onclick = async () => {
        try {
          const g = await SmartExam.api(`/api/admin.php?action=class_students_get&class_id=${b.dataset.id}`);
          SmartExam.openModal(`Daftar & Pengelompokan Siswa: ${b.dataset.name}`, `
            <div class="grid-2">
              <div>
                <h4 style="margin:0 0 8px;font-size:13px;">Anggota Kelas Ini (${g.members.length})</h4>
                <div style="max-height:260px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;padding:8px;font-size:12px;">
                  ${g.members.length ? g.members.map((m) => `<div style="padding:4px 0;border-bottom:1px solid #f1f5f9;"><code>${esc(m.nis)}</code> ${esc(m.full_name)}</div>`).join('') : '<span style="color:#64748b;">Belum ada siswa di kelas ini.</span>'}
                </div>
              </div>
              <div>
                <h4 style="margin:0 0 8px;font-size:13px;">Pindahkan Siswa dari Kelas Lain</h4>
                <form id="assign-cls-form">
                  <div style="max-height:210px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;padding:8px;font-size:12px;margin-bottom:10px;">
                    ${g.others.length ? g.others.map((o) => `
                      <label style="display:flex;gap:6px;align-items:center;padding:3px 0;cursor:pointer;">
                        <input type="checkbox" name="sids" value="${o.student_id}" style="width:auto;">
                        <span><code>${esc(o.nis)}</code> ${esc(o.full_name)} (${esc(o.current_class)})</span>
                      </label>`).join('') : '<span style="color:#64748b;">Tidak ada siswa dari kelas lain.</span>'}
                  </div>
                  ${g.others.length ? `<button type="submit" class="btn-primary btn-sm">Masukkan ke ${esc(b.dataset.name)}</button>` : ''}
                </form>
              </div>
            </div>`, true);
          SmartExam.lockForm(document.getElementById('assign-cls-form'), async (e) => {
            const ids = Array.from(e.target.querySelectorAll('input[name="sids"]:checked')).map((x) => Number(x.value));
            if (!ids.length) return SmartExam.toast('error', 'Pilih minimal satu siswa.');
            await SmartExam.api('/api/admin.php?action=class_students_assign', 'POST', { class_id: Number(b.dataset.id), student_ids: ids });
            SmartExam.toast('success', 'Pengelompokan siswa diperbarui.');
            SmartExam.closeModal();
            renderClasses(root, titleEl);
          });
        } catch (err) { SmartExam.toast('error', err.message); }
      };
    });
  }

  // ==================== JURUSAN ====================
  async function renderDepartments(root, titleEl) {
    titleEl.textContent = 'Manajemen Jurusan / Kompetensi Keahlian';
    const d = await SmartExam.api('/api/admin.php?action=departments_list');
    const depts = d.departments || [];
    root.innerHTML = `
      ${pageHeader('Manajemen Jurusan', 'Kelola kompetensi keahlian sekolah (TKJ, TKR, TP, TITL, maupun jurusan baru).', `${depts.length} Jurusan`)}
      <div class="card">
        <div class="toolbar">
          <h3 class="card-title" style="margin:0;">Daftar Jurusan (${depts.length})</h3>
          <button class="btn-primary" id="d-add-btn">+ Tambah Jurusan Baru</button>
        </div>
        ${depts.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Kode</th><th>Nama Kompetensi Keahlian</th><th>Kelas</th><th>Siswa</th><th>Status</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${depts.map((dep) => `
              <tr>
                <td><span class="badge badge-blue">${esc(dep.code)}</span></td>
                <td><strong>${esc(dep.name)}</strong><div style="font-size:11px;color:#64748b;">${esc(dep.description || '-')}</div></td>
                <td>${Number(dep.class_count || 0)}</td>
                <td>${Number(dep.student_count || 0)}</td>
                <td><span class="badge ${dep.status === 'active' ? 'badge-green' : 'badge-red'}">${dep.status === 'active' ? 'Aktif' : 'Nonaktif'}</span></td>
                <td style="text-align:right;white-space:nowrap;">
                  <button class="btn-secondary btn-sm d-edit" data-id="${dep.id}">Edit</button>
                  <button class="btn-danger btn-sm d-del" data-id="${dep.id}" data-name="${esc(dep.code)}">Hapus</button>
                </td>
              </tr>`).join('')}</tbody>
          </table></div>` : '<div class="empty-state">Belum ada jurusan terdaftar.</div>'}
      </div>`;

    const openDeptModal = (item = null) => {
      SmartExam.openModal(item ? 'Edit Jurusan' : 'Tambah Jurusan Baru', `
        <form id="dept-form" class="stack-form">
          <label class="field-label">Kode Jurusan * (contoh: TKJ, TKR, TP, TITL, DKV)</label>
          <input name="code" required value="${esc(item?.code || '')}">
          <label class="field-label">Nama Lengkap Jurusan *</label>
          <input name="name" required value="${esc(item?.name || '')}">
          <label class="field-label">Keterangan</label>
          <textarea name="description" rows="2">${esc(item?.description || '')}</textarea>
          ${item ? `<label class="field-label">Status</label><select name="status"><option value="active" ${item.status === 'active' ? 'selected' : ''}>Aktif</option><option value="inactive" ${item.status === 'inactive' ? 'selected' : ''}>Nonaktif</option></select>` : ''}
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
            <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
            <button type="submit" class="btn-primary">Simpan Jurusan</button>
          </div>
        </form>`);
      SmartExam.lockForm(document.getElementById('dept-form'), async (e) => {
        const fd = Object.fromEntries(new FormData(e.target).entries());
        if (item) {
          fd.id = item.id;
          await SmartExam.api('/api/admin.php?action=department_update', 'POST', fd);
        } else {
          await SmartExam.api('/api/admin.php?action=department_create', 'POST', fd);
        }
        SmartExam.toast('success', 'Data jurusan disimpan.');
        SmartExam.closeModal();
        renderDepartments(root, titleEl);
      });
    };

    document.getElementById('d-add-btn').onclick = () => openDeptModal(null);
    root.querySelectorAll('.d-edit').forEach((b) => {
      b.onclick = () => openDeptModal(depts.find((x) => Number(x.id) === Number(b.dataset.id)));
    });
    root.querySelectorAll('.d-del').forEach((b) => {
      b.onclick = () => SmartExam.confirm('Hapus Jurusan', `Hapus jurusan ${b.dataset.name}?`, async () => {
        await SmartExam.api('/api/admin.php?action=department_delete', 'POST', { id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Jurusan dihapus.');
        renderDepartments(root, titleEl);
      }, true, 'Hapus');
    });
  }

  // ==================== MATA PELAJARAN ====================
  async function renderSubjects(root, titleEl) {
    titleEl.textContent = 'Manajemen Mata Pelajaran';
    const [subRes, tRes, clsRes, deptRes] = await Promise.all([
      SmartExam.api('/api/admin.php?action=subjects_list'),
      SmartExam.api('/api/admin.php?action=teachers_list&all=1'),
      SmartExam.api('/api/admin.php?action=classes_list'),
      SmartExam.api('/api/admin.php?action=departments_list'),
    ]);
    const subjects = subRes.subjects || [];
    root.innerHTML = `
      ${pageHeader('Manajemen Mata Pelajaran', 'Kelola mata pelajaran ujian serta penetapan guru pengampu per kelas dan jurusan.', `${subjects.length} Mapel`)}
      <div class="card">
        <div class="toolbar">
          <h3 class="card-title" style="margin:0;">Daftar Mata Pelajaran (${subjects.length})</h3>
          <button class="btn-primary" id="sub-add-btn">+ Tambah Mata Pelajaran</button>
        </div>
        ${subjects.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Kode</th><th>Nama Mata Pelajaran</th><th>Guru Pengampu</th><th>Kelas / Jurusan</th><th>Status</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${subjects.map((s) => `
              <tr>
                <td><code>${esc(s.code)}</code></td>
                <td><strong>${esc(s.name)}</strong></td>
                <td>${esc(s.teacher_name || 'Belum ditentukan')}</td>
                <td>${esc(s.class_name || 'Semua Kelas')} · ${esc(s.department_code || 'Umum')}</td>
                <td><span class="badge ${s.status === 'active' ? 'badge-green' : 'badge-red'}">${s.status === 'active' ? 'Aktif' : 'Nonaktif'}</span></td>
                <td style="text-align:right;white-space:nowrap;">
                  <button class="btn-secondary btn-sm sub-edit" data-id="${s.id}">Edit</button>
                  <button class="btn-danger btn-sm sub-del" data-id="${s.id}" data-name="${esc(s.name)}">Hapus</button>
                </td>
              </tr>`).join('')}</tbody>
          </table></div>` : '<div class="empty-state">Belum ada mata pelajaran.</div>'}
      </div>`;

    const openSubModal = (item = null) => {
      SmartExam.openModal(item ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran', `
        <form id="sub-form" class="stack-form">
          <div class="form-grid">
            <div><label class="field-label">Kode Mapel *</label><input name="code" required value="${esc(item?.code || '')}" placeholder="TKJ-AIJ"></div>
            <div><label class="field-label">Status</label><select name="status"><option value="active" ${item?.status !== 'inactive' ? 'selected' : ''}>Aktif</option><option value="inactive" ${item?.status === 'inactive' ? 'selected' : ''}>Nonaktif</option></select></div>
            <div class="col-span-2"><label class="field-label">Nama Mata Pelajaran *</label><input name="name" required value="${esc(item?.name || '')}"></div>
            <div class="col-span-2"><label class="field-label">Guru Pengampu</label><select name="teacher_id">
              <option value="">-- Pilih Guru Pengampu --</option>
              ${(tRes.teachers || []).map((t) => `<option value="${t.teacher_id}" ${Number(item?.teacher_id) === Number(t.teacher_id) ? 'selected' : ''}>${esc(t.full_name)}</option>`).join('')}
            </select></div>
            <div><label class="field-label">Kelas (Opsional)</label><select name="class_id">
              <option value="">Semua Kelas</option>
              ${(clsRes.classes || []).map((c) => `<option value="${c.id}" ${Number(item?.class_id) === Number(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select></div>
            <div><label class="field-label">Jurusan (Opsional)</label><select name="department_id">
              <option value="">Semua Jurusan</option>
              ${(deptRes.departments || []).map((d) => `<option value="${d.id}" ${Number(item?.department_id) === Number(d.id) ? 'selected' : ''}>${esc(d.code)}</option>`).join('')}
            </select></div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
            <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
            <button type="submit" class="btn-primary">Simpan</button>
          </div>
        </form>`);
      SmartExam.lockForm(document.getElementById('sub-form'), async (e) => {
        const fd = Object.fromEntries(new FormData(e.target).entries());
        if (item) { fd.id = item.id; await SmartExam.api('/api/admin.php?action=subject_update', 'POST', fd); }
        else { await SmartExam.api('/api/admin.php?action=subject_create', 'POST', fd); }
        SmartExam.toast('success', 'Mata pelajaran disimpan.');
        SmartExam.closeModal();
        renderSubjects(root, titleEl);
      });
    };

    document.getElementById('sub-add-btn').onclick = () => openSubModal(null);
    root.querySelectorAll('.sub-edit').forEach((b) => {
      b.onclick = () => openSubModal(subjects.find((x) => Number(x.id) === Number(b.dataset.id)));
    });
    root.querySelectorAll('.sub-del').forEach((b) => {
      b.onclick = () => SmartExam.confirm('Hapus Mapel', `Hapus mata pelajaran "${b.dataset.name}"?`, async () => {
        await SmartExam.api('/api/admin.php?action=subject_delete', 'POST', { id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Mata pelajaran dihapus.');
        renderSubjects(root, titleEl);
      }, true, 'Hapus');
    });
  }

  // ==================== TAHUN AJARAN & SEMESTER ====================
  async function renderAcademicYears(root, titleEl) {
    titleEl.textContent = 'Tahun Ajaran & Semester';
    const [yrRes, semRes] = await Promise.all([
      SmartExam.api('/api/admin.php?action=academic_years_list'),
      SmartExam.api('/api/admin.php?action=semesters_list'),
    ]);
    root.innerHTML = `
      ${pageHeader('Tahun Ajaran & Semester', 'Atur tahun pelajaran dan periode semester aktif untuk seluruh pelaksanaan ujian.')}
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">Tahun Ajaran</h3>
          <form id="ay-form" class="toolbar-group" style="margin-bottom:12px;">
            <input class="input" name="name" required placeholder="Contoh: 2027/2028" style="flex:1;">
            <button type="submit" class="btn-primary">Tambah</button>
          </form>
          <div class="table-wrap"><table class="data-table"><thead><tr><th>Tahun Ajaran</th><th>Status</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${(yrRes.academicYears || []).map((y) => `
              <tr>
                <td><strong>${esc(y.name)}</strong></td>
                <td><span class="badge ${Number(y.is_active) === 1 ? 'badge-green' : 'badge-slate'}">${Number(y.is_active) === 1 ? 'Aktif' : 'Tidak Aktif'}</span></td>
                <td style="text-align:right;">${Number(y.is_active) !== 1 ? `<button class="btn-gold btn-sm ay-act" data-id="${y.id}">Aktifkan</button>` : ''}</td>
              </tr>`).join('')}</tbody>
          </table></div>
        </div>
        <div class="card">
          <h3 class="card-title">Semester</h3>
          <form id="sem-form" class="toolbar-group" style="margin-bottom:12px;">
            <select class="input" name="academic_year_id" style="width:130px;">${(yrRes.academicYears || []).map((y) => `<option value="${y.id}">${esc(y.name)}</option>`).join('')}</select>
            <input class="input" name="name" required placeholder="Ganjil / Genap" style="flex:1;">
            <button type="submit" class="btn-primary">Tambah</button>
          </form>
          <div class="table-wrap"><table class="data-table"><thead><tr><th>Tahun Ajaran</th><th>Semester</th><th>Status</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${(semRes.semesters || []).map((s) => `
              <tr>
                <td>${esc(s.academic_year_name)}</td>
                <td><strong>${esc(s.name)}</strong></td>
                <td><span class="badge ${Number(s.is_active) === 1 ? 'badge-green' : 'badge-slate'}">${Number(s.is_active) === 1 ? 'Aktif' : 'Tidak Aktif'}</span></td>
                <td style="text-align:right;">${Number(s.is_active) !== 1 ? `<button class="btn-gold btn-sm sem-act" data-id="${s.id}">Aktifkan</button>` : ''}</td>
              </tr>`).join('')}</tbody>
          </table></div>
        </div>
      </div>`;

    SmartExam.lockForm(document.getElementById('ay-form'), async (e) => {
      await SmartExam.api('/api/admin.php?action=academic_year_create', 'POST', Object.fromEntries(new FormData(e.target).entries()));
      SmartExam.toast('success', 'Tahun ajaran ditambahkan.');
      renderAcademicYears(root, titleEl);
    });
    SmartExam.lockForm(document.getElementById('sem-form'), async (e) => {
      await SmartExam.api('/api/admin.php?action=semester_create', 'POST', Object.fromEntries(new FormData(e.target).entries()));
      SmartExam.toast('success', 'Semester ditambahkan.');
      renderAcademicYears(root, titleEl);
    });
    root.querySelectorAll('.ay-act').forEach((b) => (b.onclick = async () => {
      try {
        await SmartExam.api('/api/admin.php?action=academic_year_activate', 'POST', { id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Tahun ajaran aktif diubah.');
        renderAcademicYears(root, titleEl);
      } catch (err) { SmartExam.toast('error', err.message); }
    }));
    root.querySelectorAll('.sem-act').forEach((b) => (b.onclick = async () => {
      try {
        await SmartExam.api('/api/admin.php?action=semester_activate', 'POST', { id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Semester aktif diubah.');
        renderAcademicYears(root, titleEl);
      } catch (err) { SmartExam.toast('error', err.message); }
    }));
  }

  // ==================== PENGUMUMAN ====================
  async function renderAnnouncements(root, titleEl) {
    titleEl.textContent = 'Pengumuman Ujian Sekolah';
    const d = await SmartExam.api('/api/admin.php?action=announcements_list');
    const items = d.announcements || [];
    root.innerHTML = `
      ${pageHeader('Pengumuman Ujian', 'Publikasikan informasi penting kepada seluruh pengguna, guru pengawas, maupun siswa.', `${items.length} Pengumuman`)}
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">Buat Pengumuman Baru</h3>
          <form id="ann-form" class="stack-form">
            <label class="field-label">Judul Pengumuman *</label><input name="title" required>
            <label class="field-label">Target Penerima</label>
            <select name="target_role"><option value="ALL">Semua Pengguna</option><option value="SISWA">Siswa</option><option value="GURU_PENGAWAS">Guru / Pengawas</option></select>
            <label class="field-label">Isi Pengumuman *</label><textarea name="content" rows="4" required></textarea>
            <button type="submit" class="btn-primary">Publikasikan Pengumuman</button>
          </form>
        </div>
        <div class="card">
          <h3 class="card-title">Daftar Pengumuman</h3>
          ${items.length ? items.map((a) => `
            <div style="border-bottom:1px solid #e2e8f0;padding:10px 0;display:flex;justify-content:space-between;gap:10px;">
              <div>
                <strong>${esc(a.title)}</strong> <span class="badge badge-blue">${esc(a.target_role)}</span>
                <p style="margin:4px 0;font-size:12px;color:#475569;">${esc(a.content)}</p>
              </div>
              <button class="btn-danger btn-sm ann-del" data-id="${a.id}" data-title="${esc(a.title)}" style="height:28px;">Hapus</button>
            </div>`).join('') : '<div class="empty-state">Belum ada pengumuman.</div>'}
        </div>
      </div>`;
    SmartExam.lockForm(document.getElementById('ann-form'), async (e) => {
      await SmartExam.api('/api/admin.php?action=announcement_create', 'POST', Object.fromEntries(new FormData(e.target).entries()));
      SmartExam.toast('success', 'Pengumuman dipublikasikan.');
      renderAnnouncements(root, titleEl);
    });
    root.querySelectorAll('.ann-del').forEach((b) => (b.onclick = () => SmartExam.confirm(
      'Hapus Pengumuman',
      `Hapus pengumuman "${b.dataset.title}"?`,
      async () => {
        await SmartExam.api('/api/admin.php?action=announcement_delete', 'POST', { id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Pengumuman dihapus.');
        renderAnnouncements(root, titleEl);
      },
      true,
      'Hapus'
    )));
  }

  // ==================== KEAMANAN & SESI ====================
  async function renderSecurity(root, titleEl) {
    titleEl.textContent = 'Keamanan & Sesi Aktif';
    const qs = new URLSearchParams({
      page: String(state.secPage),
      per_page: '15',
    });
    if (state.secStatus) qs.set('status', state.secStatus);

    const [sec, ses] = await Promise.all([
      SmartExam.api('/api/admin.php?action=security_logs&' + qs.toString()),
      SmartExam.api('/api/admin.php?action=sessions_list'),
    ]);
    const events = sec.events || [];
    const pg = sec.pagination || { total: events.length, page: 1, per_page: 15, total_pages: 1 };
    state.secPage = pg.page;

    root.innerHTML = `
      ${pageHeader('Keamanan & Sesi Aktif', 'Pantau sesi login aktif, peringatan keamanan ujian, dan riwayat percobaan masuk.', `${(ses.sessions || []).length} Sesi Aktif`)}
      <div class="card">
        <div class="toolbar">
          <h3 class="card-title" style="margin:0;">Sesi Aktif (${(ses.sessions || []).length})</h3>
        </div>
        ${(ses.sessions || []).length ? `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Pengguna</th><th>Role</th><th>IP Address</th><th>Aktivitas Terakhir</th><th style="text-align:right;">Aksi</th></tr></thead>
          <tbody>${ses.sessions.map((s) => `
            <tr>
              <td><strong>${esc(s.full_name)}</strong> (<code>${esc(s.username)}</code>) ${s.is_current ? '<span class="badge badge-green">Sesi Anda</span>' : ''}</td>
              <td><span class="badge badge-blue">${esc(s.role_code)}</span></td>
              <td>${esc(s.ip_address || '-')}</td>
              <td>${esc(s.last_activity_at)}</td>
              <td style="text-align:right;">${!s.is_current ? `<button class="btn-danger btn-sm rev-ses" data-id="${s.id}">Hentikan Sesi</button>` : '-'}</td>
            </tr>`).join('')}</tbody>
        </table></div>` : '<div class="empty-state">Tidak ada sesi aktif.</div>'}
      </div>
      <div class="card">
        <div class="toolbar">
          <h3 class="card-title" style="margin:0;">Kejadian Aktivitas Browser &amp; Keamanan (${pg.total})</h3>
          <select class="input" id="sec-filter" style="width:180px;">
            <option value="">Semua Status</option>
            <option value="pending" ${state.secStatus === 'pending' ? 'selected' : ''}>Pending</option>
            <option value="reviewed" ${state.secStatus === 'reviewed' ? 'selected' : ''}>Reviewed</option>
            <option value="excused" ${state.secStatus === 'excused' ? 'selected' : ''}>Excused</option>
            <option value="flagged" ${state.secStatus === 'flagged' ? 'selected' : ''}>Flagged</option>
          </select>
        </div>
        ${events.length ? `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Waktu</th><th>Pengguna</th><th>Ujian</th><th>Jenis</th><th>Kategori</th><th>Detail</th><th>Status</th></tr></thead>
          <tbody>${events.map((e) => `
            <tr>
              <td>${esc(e.created_at)}</td><td>${esc(e.full_name)}</td><td>${esc(e.exam_title || '-')}</td>
              <td><code>${esc(e.event_type)}</code></td><td><span class="badge badge-amber">${esc(e.category)}</span></td>
              <td>${esc(e.details || '-')}</td><td>${esc(e.review_status)}</td>
            </tr>`).join('')}</tbody>
        </table></div>
        ${SmartExam.renderServerPagination(pg)}` : '<div class="empty-state">Belum ada kejadian keamanan.</div>'}
      </div>
      <div class="card">
        <h3 class="card-title">Riwayat Percobaan Login (50 Terakhir)</h3>
        ${(sec.loginHistory || []).length ? `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Waktu</th><th>Username</th><th>Hasil</th><th>IP Address</th><th>Keterangan</th></tr></thead>
          <tbody>${sec.loginHistory.map((l) => `
            <tr>
              <td>${esc(l.created_at)}</td><td><code>${esc(l.username_attempted)}</code></td>
              <td><span class="badge ${Number(l.success) === 1 ? 'badge-green' : 'badge-red'}">${Number(l.success) === 1 ? 'Berhasil' : 'Gagal'}</span></td>
              <td>${esc(l.ip_address || '-')}</td><td>${esc(l.failure_reason || 'OK')}</td>
            </tr>`).join('')}</tbody>
        </table></div>` : '<div class="empty-state">Belum ada riwayat login.</div>'}
      </div>`;

    document.getElementById('sec-filter').onchange = (e) => {
      state.secStatus = e.target.value;
      state.secPage = 1;
      renderSecurity(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    };
    root.querySelectorAll('[data-page]').forEach((b) => (b.onclick = () => {
      state.secPage = Number(b.dataset.page);
      renderSecurity(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    }));
    root.querySelectorAll('.rev-ses').forEach((b) => (b.onclick = async () => {
      try {
        await SmartExam.api('/api/admin.php?action=session_revoke', 'POST', { id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Sesi pengguna dihentikan.');
        renderSecurity(root, titleEl);
      } catch (err) { SmartExam.toast('error', err.message); }
    }));
  }

  // ==================== AUDIT LOGS ====================
  async function renderAudit(root, titleEl) {
    titleEl.textContent = 'Audit Logs';
    const qs = new URLSearchParams({
      page: String(state.auditPage),
      per_page: '15',
    });
    if (state.auditFilter) qs.set('action_filter', state.auditFilter);

    const d = await SmartExam.api('/api/admin.php?action=audit_logs&' + qs.toString());
    const logs = d.logs || [];
    const pg = d.pagination || { total: logs.length, page: 1, per_page: 15, total_pages: 1 };
    state.auditPage = pg.page;

    root.innerHTML = `
      ${pageHeader('Audit Logs', 'Rekam jejak seluruh perubahan data dan aktivitas penting dalam sistem.', `${pg.total} Log`)}
      <div class="card">
        <div class="toolbar">
          <div class="toolbar-group">
            <input class="input" id="aud-q" style="width:240px;" placeholder="Filter jenis aksi (mis. CREATE, LOGIN)..." value="${esc(state.auditFilter)}">
            <button class="btn-secondary" id="aud-btn">Filter</button>
          </div>
        </div>
        ${logs.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Waktu</th><th>Pengguna</th><th>Role</th><th>Tindakan</th><th>Entitas</th><th>Detail</th><th>IP</th></tr></thead>
            <tbody>${logs.map((l) => `
              <tr>
                <td style="white-space:nowrap;">${esc(l.created_at)}</td><td><strong>${esc(l.username || '-')}</strong></td><td>${esc(l.role_code || '-')}</td>
                <td><span class="badge badge-blue">${esc(l.action_type)}</span></td><td>${esc(l.target_entity || '-')} #${esc(l.target_id || '')}</td>
                <td>${esc(l.details || '-')}</td><td>${esc(l.ip_address || '-')}</td>
              </tr>`).join('')}</tbody>
          </table></div>
          ${SmartExam.renderServerPagination(pg)}
        ` : '<div class="empty-state">Tidak ada catatan audit.</div>'}
      </div>`;
    document.getElementById('aud-btn').onclick = () => {
      state.auditFilter = document.getElementById('aud-q').value.trim();
      state.auditPage = 1;
      renderAudit(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    };
    document.getElementById('aud-q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('aud-btn').click();
    });
    root.querySelectorAll('[data-page]').forEach((b) => (b.onclick = () => {
      state.auditPage = Number(b.dataset.page);
      renderAudit(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    }));
  }

  // ==================== BACKUP & MIGRASI ====================
  async function renderBackup(root, titleEl) {
    titleEl.textContent = 'Backup, Restore & Sinkronisasi Database';
    const d = await SmartExam.api('/api/backup.php?action=list');
    root.innerHTML = `
      ${pageHeader('Backup & Migrasi Database', 'Cadangkan seluruh database MySQL, pulihkan file .sql dengan snapshot pengaman, atau sinkronkan skema terbaru.', d.migrationVersion || '002_production_sync')}
      <div class="card">
        <div class="toolbar" style="margin-bottom:0;">
          <div>
            <strong>Backup Database MySQL (.sql)</strong>
            <div style="font-size:12px;color:#64748b;">Versi migrasi aktif: <code>${esc(d.migrationVersion || '002_production_sync')}</code> · Backup tersimpan aman di <code>storage/backups</code>.</div>
          </div>
          <div class="toolbar-group">
            <button class="btn-secondary" id="btn-sync-mig">Sinkronkan Migrasi SQL</button>
            <button class="btn-primary" id="btn-mk-backup">+ Buat Backup SQL</button>
          </div>
        </div>
      </div>
      <div class="card">
        <h3 class="card-title">Pulihkan dari File Backup Eksternal (.sql)</h3>
        <div class="toolbar" style="margin-bottom:0;">
          <input type="file" id="sql-upload-file" accept=".sql" style="max-width:340px;">
          <button type="button" class="btn-gold" id="btn-upload-restore">Validasi &amp; Restore File .sql</button>
        </div>
      </div>
      <div class="card">
        ${(d.backups || []).length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Nama File</th><th>Ukuran</th><th>Status</th><th>Dibuat Oleh</th><th>Waktu</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${d.backups.map((b) => `
              <tr>
                <td><code>${esc(b.filename)}</code></td>
                <td>${(Number(b.file_size || 0) / 1024).toFixed(1)} KB</td>
                <td><span class="badge ${b.status === 'restored' ? 'badge-blue' : 'badge-green'}">${esc(b.status)}</span></td>
                <td>${esc(b.creator_name || 'Super Admin')}</td>
                <td>${esc(b.created_at)}</td>
                <td style="text-align:right;white-space:nowrap;">
                  <a class="btn-secondary btn-sm" href="${esc(SmartExam.url('/api/backup.php?action=download&id=' + b.id))}">Unduh SQL</a>
                  <button class="btn-gold btn-sm b-restore" data-id="${b.id}" data-file="${esc(b.filename)}">Restore</button>
                </td>
              </tr>`).join('')}</tbody>
          </table></div>` : '<div class="empty-state">Belum ada arsip backup database.</div>'}
      </div>`;

    document.getElementById('btn-mk-backup').onclick = async () => {
      const btn = document.getElementById('btn-mk-backup');
      btn.disabled = true;
      try {
        await SmartExam.api('/api/backup.php?action=create', 'POST', {});
        SmartExam.toast('success', 'Backup SQL berhasil dibuat.');
        renderBackup(root, titleEl);
      } catch (err) {
        SmartExam.toast('error', err.message);
        btn.disabled = false;
      }
    };
    document.getElementById('btn-sync-mig').onclick = async () => {
      try {
        const res = await SmartExam.api('/api/backup.php?action=migrate_sync', 'POST', {});
        SmartExam.toast('success', res.message);
        renderBackup(root, titleEl);
      } catch (err) { SmartExam.toast('error', err.message); }
    };
    document.getElementById('btn-upload-restore').onclick = () => {
      const f = document.getElementById('sql-upload-file').files?.[0];
      if (!f) return SmartExam.toast('error', 'Pilih file .sql terlebih dahulu.');
      if (!f.name.toLowerCase().endsWith('.sql')) return SmartExam.toast('error', 'Format file harus .sql.');
      SmartExam.confirm(
        'Konfirmasi Restore File Backup?',
        `File "${f.name}" akan divalidasi dan backup pengaman dibuat otomatis sebelum restore. Lanjutkan?`,
        async () => {
          const fd = new FormData();
          fd.append('sql_file', f);
          const res = await SmartExam.apiUpload('/api/backup.php?action=upload_restore', fd);
          SmartExam.toast('success', res.message);
          renderBackup(root, titleEl);
        },
        true,
        'Pulihkan'
      );
    };
    root.querySelectorAll('.b-restore').forEach((b) => {
      b.onclick = () => SmartExam.confirm(
        'Pulihkan Database dari Backup?',
        `Snapshot pengaman akan dibuat otomatis sebelum memulihkan database dari "${b.dataset.file}". Lanjutkan?`,
        async () => {
          await SmartExam.api('/api/backup.php?action=restore', 'POST', { id: Number(b.dataset.id) });
          SmartExam.toast('success', 'Database berhasil dipulihkan.');
          renderBackup(root, titleEl);
        },
        true,
        'Pulihkan'
      );
    });
  }

  // ==================== PENGATURAN & LOGO ====================
  async function renderSettings(root, titleEl) {
    titleEl.textContent = 'Pengaturan Sekolah, Logo & Ambang Peringatan';
    const d = await SmartExam.api('/api/admin.php?action=settings_get');
    const s = d.settings || {};
    const logoSrc = SmartExam.url('/' + String(s.logo_url || 'public/assets/images/logo-sekolah.jpg').replace(/^\/+/, ''));

    root.innerHTML = `
      ${pageHeader('Pengaturan & Logo Sekolah', 'Kelola identitas sekolah, logo resmi pada seluruh halaman ujian, dan parameter pengawasan.')}
      <div class="card">
        <h3 class="card-title">Logo Resmi ${esc(s.school_name || 'SMK PATRIOT 1 BEKASI')}</h3>
        <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;">
          <img id="preview-logo" src="${esc(logoSrc)}" alt="Logo Sekolah" class="school-logo-lg">
          <div class="stack-form" style="max-width:360px;">
            <span style="font-size:12px;color:#475569;">Unggah file logo asli sekolah (PNG/JPG/WEBP, maks 2 MB) tanpa mengubah bentuk atau tulisan logo.</span>
            <div class="toolbar-group">
              <input type="file" id="logo-file" accept="image/png,image/jpeg,image/webp">
              <button type="button" class="btn-primary btn-sm" id="btn-upload-logo">Unggah Logo</button>
            </div>
          </div>
        </div>
      </div>
      <div class="card">
        <h3 class="card-title">Konfigurasi Identitas Sekolah, Ujian &amp; Sesi</h3>
        <form id="settings-form" class="stack-form">
          <div class="form-grid">
            <div><label class="field-label">Nama Sekolah</label><input name="school_name" value="${esc(s.school_name || '')}"></div>
            <div><label class="field-label">NPSN</label><input name="school_npsn" value="${esc(s.school_npsn || '')}"></div>
            <div class="col-span-2"><label class="field-label">Alamat Sekolah</label><input name="school_address" value="${esc(s.school_address || '')}"></div>
            <div><label class="field-label">Ambang Peringatan 1</label><input type="number" name="warning_threshold_1" value="${esc(s.warning_threshold_1 || '1')}"></div>
            <div><label class="field-label">Ambang Perlu Perhatian</label><input type="number" name="warning_threshold_2" value="${esc(s.warning_threshold_2 || '2')}"></div>
            <div><label class="field-label">Ambang Pemeriksaan Pengawas</label><input type="number" name="warning_threshold_3" value="${esc(s.warning_threshold_3 || '3')}"></div>
            <div><label class="field-label">Interval Polling Monitoring (detik)</label><input type="number" min="3" name="polling_interval_sec" value="${esc(s.polling_interval_sec || '5')}"></div>
            <div><label class="field-label">Timeout Sesi Login (menit)</label><input type="number" min="15" name="session_timeout_minutes" value="${esc(s.session_timeout_minutes || '180')}"></div>
            <div class="col-span-2"><label class="field-label">Tata Tertib Ujian Siswa</label><textarea name="exam_rules_text" rows="4">${esc(s.exam_rules_text || '')}</textarea></div>
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:8px;">
            <button type="submit" class="btn-primary">Simpan Konfigurasi</button>
          </div>
        </form>
      </div>`;

    document.getElementById('btn-upload-logo').onclick = async () => {
      const f = document.getElementById('logo-file').files?.[0];
      if (!f) return SmartExam.toast('error', 'Pilih file logo terlebih dahulu.');
      const fd = new FormData();
      fd.append('logo', f);
      try {
        const res = await SmartExam.apiUpload('/api/admin.php?action=upload_logo', fd);
        const freshUrl = SmartExam.url('/' + res.logo_url) + '?t=' + Date.now();
        document.getElementById('preview-logo').src = freshUrl;
        ['header-logo-img', 'sidebar-logo-img', 'topbar-logo-img'].forEach((id) => {
          const el = document.getElementById(id);
          if (el) el.src = freshUrl;
        });
        SmartExam.toast('success', res.message);
      } catch (err) { SmartExam.toast('error', err.message); }
    };
    SmartExam.lockForm(document.getElementById('settings-form'), async (e) => {
      await SmartExam.api('/api/admin.php?action=settings_update', 'POST', Object.fromEntries(new FormData(e.target).entries()));
      SmartExam.toast('success', 'Pengaturan sistem disimpan.');
    });
  }

  // ==================== PROFIL AKUN ====================
  async function renderProfile(root, titleEl) {
    titleEl.textContent = 'Profil Super Admin';
    const d = await SmartExam.api('/api/admin.php?action=profile_get');
    const u = d.user || {};
    root.innerHTML = `
      ${pageHeader('Profil Akun Super Admin', 'Perbarui nama lengkap, alamat email, atau ubah kata sandi akun Super Admin.')}
      <div class="card" style="max-width:560px;">
        <h3 class="card-title">Profil &amp; Keamanan Akun</h3>
        <form id="sa-prof-form" class="stack-form">
          <label class="field-label">Username</label><input disabled value="${esc(u.username || '')}">
          <label class="field-label">Nama Lengkap *</label><input name="full_name" required value="${esc(u.full_name || '')}">
          <label class="field-label">Email</label><input type="email" name="email" value="${esc(u.email || '')}">
          <hr style="border:none;border-top:1px solid #e2e8f0;margin:8px 0;">
          <label class="field-label">Password Saat Ini (isi jika ingin mengubah password)</label><input type="password" name="current_password">
          <label class="field-label">Password Baru (min. 8 karakter)</label><input type="password" name="new_password" minlength="8">
          <button type="submit" class="btn-primary" style="margin-top:6px;">Simpan Perubahan Profil</button>
        </form>
      </div>`;
    SmartExam.lockForm(document.getElementById('sa-prof-form'), async (e) => {
      const res = await SmartExam.api('/api/admin.php?action=profile_update', 'POST', Object.fromEntries(new FormData(e.target).entries()));
      SmartExam.toast('success', res.message);
      renderProfile(root, titleEl);
    });
  }

  return { renderTab };
})();
