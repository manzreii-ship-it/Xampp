window.SmartExamStudent = (function () {
  const esc = (s) => SmartExam.escapeHtml(s);

  async function renderTab(root, titleEl, tab) {
    switch (tab) {
      case 'beranda': return renderDashboard(root, titleEl);
      case 'jadwal': return renderSchedule(root, titleEl);
      case 'tersedia': return renderAvailable(root, titleEl);
      case 'riwayat': return renderHistory(root, titleEl);
      case 'hasil': return renderResults(root, titleEl);
      case 'profil': return renderProfile(root, titleEl);
      default: return renderDashboard(root, titleEl);
    }
  }

  function openStartExamModal(exam, rulesText) {
    SmartExam.openModal(`Konfirmasi Mulai Ujian: ${exam.title}`, `
      <form id="start-exam-form" class="stack-form">
        <div class="alert-info">
          <strong>${esc(exam.subject_name)}</strong> · Durasi <strong>${Number(exam.duration_minutes)} menit</strong> · Jumlah soal <strong>${Number(exam.question_limit)}</strong><br>
          Pengawas / Pengampu: ${esc(exam.teacher_name)}
        </div>
        ${rulesText ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;font-size:12px;color:#334155;white-space:pre-line;"><strong>Tata Tertib Ujian:</strong>\n${esc(rulesText)}</div>` : ''}
        <label class="field-label">Token Ujian dari Pengawas *</label>
        <input name="token" required placeholder="Masukkan token ujian" style="text-transform:uppercase;font-family:monospace;font-weight:800;letter-spacing:0.08em;">
        <label style="display:flex;gap:8px;align-items:flex-start;font-size:12px;cursor:pointer;margin-top:4px;">
          <input type="checkbox" name="confirmed" required style="width:auto;margin-top:2px;">
          <span>Saya menyetujui seluruh tata tertib ujian dan siap mengerjakan secara jujur.</span>
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
          <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
          <button type="submit" class="btn-primary">Masuk Ruang Ujian</button>
        </div>
      </form>`);

    document.getElementById('start-exam-form').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const token = f.querySelector('[name="token"]').value.trim();
      const confirmed = f.querySelector('[name="confirmed"]').checked;
      const btn = f.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const res = await SmartExam.api('/api/student.php?action=start', 'POST', {
          exam_id: Number(exam.id),
          token,
          confirmed,
          device_fingerprint: `${navigator.platform || 'web'}|${screen.width}x${screen.height}`,
        });
        window.location.href = SmartExam.url(`/modules/siswa/exam.php?attempt_id=${res.attempt.id}`);
      } catch (err) {
        SmartExam.toast('error', err.message);
        btn.disabled = false;
      }
    };
  }

  async function renderDashboard(root, titleEl) {
    titleEl.textContent = 'Beranda Siswa';
    const d = await SmartExam.api('/api/student.php?action=dashboard');
    const p = d.profile || {};
    const exams = d.exams || [];
    const available = exams.filter((e) => e.status === 'active' || e.active_attempt_id);
    const rulesText = d.examRulesText || '';

    root.innerHTML = `
      <div class="card" style="border-left:4px solid #0f2d6b;">
        <div class="toolbar" style="margin-bottom:0;">
          <div>
            <div style="font-size:12px;color:#64748b;">Selamat datang di Portal Ujian</div>
            <h2 style="margin:2px 0 4px;font-size:19px;color:#0f2d6b;">${esc(p.full_name)}</h2>
            <div style="font-size:12px;color:#475569;">NIS: <code>${esc(p.nis)}</code> · Kelas: <strong>${esc(p.class_name)}</strong> · Jurusan: <span class="badge badge-blue">${esc(p.department_code)}</span> · TA ${esc(p.academic_year)}</div>
          </div>
          <span class="badge badge-green">Peserta Aktif</span>
        </div>
      </div>
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">Ujian Siap Dikerjakan (${available.length})</h3>
          ${available.length ? available.map((ex) => {
            const canStart = Number(ex.used_attempts || 0) < Number(ex.max_attempts || 1);
            return `
              <div style="border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                <div>
                  <strong>${esc(ex.title)}</strong>
                  <div style="font-size:12px;color:#64748b;">${esc(ex.subject_name)} · ${Number(ex.duration_minutes)} menit · ${Number(ex.question_limit)} soal</div>
                </div>
                ${ex.active_attempt_id
                  ? `<a class="btn-gold btn-sm" href="${esc(SmartExam.url(`/modules/siswa/exam.php?attempt_id=${ex.active_attempt_id}`))}">Lanjutkan Ujian</a>`
                  : (canStart
                    ? `<button type="button" class="btn-primary btn-sm st-start-btn" data-id="${ex.id}">Mulai Ujian</button>`
                    : '<span class="badge badge-slate">Sudah Selesai</span>')}
              </div>`;
          }).join('') : '<div class="empty-state">Belum ada ujian yang sedang dibuka saat ini.</div>'}
        </div>
        <div class="card">
          <h3 class="card-title">Pengumuman Sekolah</h3>
          ${(d.announcements || []).length ? d.announcements.map((a) => `
            <div style="border-bottom:1px solid #f1f5f9;padding:8px 0;">
              <strong style="font-size:13px;color:#0f2d6b;">${esc(a.title)}</strong>
              <p style="margin:3px 0;font-size:12px;color:#475569;">${esc(a.content)}</p>
              <div style="font-size:11px;color:#94a3b8;">${esc(a.created_at)}</div>
            </div>`).join('') : '<div class="empty-state">Tidak ada pengumuman baru.</div>'}
        </div>
      </div>`;

    root.querySelectorAll('.st-start-btn').forEach((b) => {
      b.onclick = () => {
        const exam = exams.find((x) => Number(x.id) === Number(b.dataset.id));
        if (exam) openStartExamModal(exam, rulesText);
      };
    });
  }

  async function renderSchedule(root, titleEl) {
    titleEl.textContent = 'Jadwal Ujian Anda';
    const d = await SmartExam.api('/api/student.php?action=dashboard');
    const exams = d.exams || [];
    root.innerHTML = `
      <div class="card">
        <h3 class="card-title">Kalender &amp; Jadwal Ujian (${exams.length})</h3>
        ${exams.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Tanggal &amp; Waktu</th><th>Ujian</th><th>Mata Pelajaran</th><th>Guru</th><th>Durasi</th><th>Status</th></tr></thead>
            <tbody>${exams.map((e) => `
              <tr>
                <td style="font-size:12px;">${e.exam_date ? `<strong>${esc(e.exam_date)}</strong><br>${esc(e.start_time || '')}–${esc(e.end_time || '')}` : 'Menunggu jadwal'}</td>
                <td><strong>${esc(e.title)}</strong></td>
                <td>${esc(e.subject_name)}</td>
                <td>${esc(e.teacher_name)}</td>
                <td>${Number(e.duration_minutes)} menit</td>
                <td><span class="badge ${e.status === 'active' ? 'badge-green' : e.status === 'published' ? 'badge-blue' : 'badge-slate'}">${esc(e.status.toUpperCase())}</span></td>
              </tr>`).join('')}</tbody>
          </table></div>` : '<div class="empty-state">Belum ada jadwal ujian untuk Anda.</div>'}
      </div>`;
  }

  async function renderAvailable(root, titleEl) {
    titleEl.textContent = 'Ujian Tersedia';
    const [exRes, dashRes] = await Promise.all([
      SmartExam.api('/api/student.php?action=exams'),
      SmartExam.api('/api/student.php?action=dashboard'),
    ]);
    const exams = exRes.exams || [];
    const rulesText = dashRes.examRulesText || '';

    root.innerHTML = `
      <div class="card">
        <h3 class="card-title">Daftar Ujian Aktif &amp; Terjadwal</h3>
        ${exams.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Ujian &amp; Mapel</th><th>Jadwal</th><th>Durasi &amp; Soal</th><th>Percobaan</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${exams.map((e) => {
              const used = Number(e.used_attempts || 0);
              const max = Number(e.max_attempts || 1);
              let btnHtml = '<span class="badge badge-slate">Batas Percobaan Habis</span>';
              if (e.active_attempt_id) {
                btnHtml = `<a class="btn-gold btn-sm" href="${esc(SmartExam.url(`/modules/siswa/exam.php?attempt_id=${e.active_attempt_id}`))}">Lanjutkan</a>`;
              } else if (e.status === 'active' && used < max) {
                btnHtml = `<button type="button" class="btn-primary btn-sm av-start" data-id="${e.id}">Masukkan Token &amp; Mulai</button>`;
              } else if (e.status === 'published') {
                btnHtml = '<span class="badge badge-blue">Belum Dibuka Pengawas</span>';
              }
              return `
                <tr>
                  <td><strong>${esc(e.title)}</strong><div style="font-size:11px;color:#64748b;">${esc(e.subject_name)} · ${esc(e.teacher_name)}</div></td>
                  <td style="font-size:12px;">${e.exam_date ? `${esc(e.exam_date)}<br>${esc(e.start_time || '')}–${esc(e.end_time || '')}` : 'Fleksibel'}</td>
                  <td>${Number(e.duration_minutes)} menit · ${Number(e.question_limit)} soal</td>
                  <td>${used} / ${max}</td>
                  <td style="text-align:right;">${btnHtml}</td>
                </tr>`;
            }).join('')}</tbody>
          </table></div>` : '<div class="empty-state">Tidak ada ujian tersedia saat ini.</div>'}
      </div>`;

    root.querySelectorAll('.av-start').forEach((b) => {
      b.onclick = () => {
        const exam = exams.find((x) => Number(x.id) === Number(b.dataset.id));
        if (exam) openStartExamModal(exam, rulesText);
      };
    });
  }

  async function renderHistory(root, titleEl) {
    titleEl.textContent = 'Riwayat Pengerjaan Ujian';
    const d = await SmartExam.api('/api/student.php?action=history');
    const history = d.history || [];
    root.innerHTML = `
      <div class="card">
        <h3 class="card-title">Riwayat Ujian (${history.length})</h3>
        ${history.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Ujian &amp; Mapel</th><th>Ke-</th><th>Mulai</th><th>Selesai</th><th>Status</th><th>Peringatan</th></tr></thead>
            <tbody>${history.map((h) => `
              <tr>
                <td><strong>${esc(h.exam_title)}</strong><div style="font-size:11px;color:#64748b;">${esc(h.subject_name)}</div></td>
                <td>#${Number(h.attempt_number)}</td>
                <td style="font-size:12px;">${esc(h.started_at)}</td>
                <td style="font-size:12px;">${esc(h.submitted_at || '-')}</td>
                <td><span class="badge ${h.status === 'submitted' ? 'badge-green' : h.status === 'in_progress' ? 'badge-blue' : 'badge-amber'}">${esc(h.status)}</span></td>
                <td>${Number(h.warning_count || 0)} (${esc(h.warning_level || 'NORMAL')})</td>
              </tr>`).join('')}</tbody>
          </table></div>` : '<div class="empty-state">Belum ada riwayat pengerjaan ujian.</div>'}
      </div>`;
  }

  async function renderResults(root, titleEl) {
    titleEl.textContent = 'Hasil Ujian Dipublikasikan';
    const d = await SmartExam.api('/api/student.php?action=results');
    const results = d.results || [];
    root.innerHTML = `
      <div class="card">
        <h3 class="card-title">Daftar Nilai Resmi</h3>
        ${results.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Ujian &amp; Mapel</th><th>Benar / Salah / Kosong</th><th>Objektif / Esai</th><th>Nilai Akhir</th><th>Status</th></tr></thead>
            <tbody>${results.map((r) => {
              const tuntas = Number(r.final_score) >= Number(r.passing_score);
              return `
                <tr>
                  <td><strong>${esc(r.exam_title)}</strong><div style="font-size:11px;color:#64748b;">${esc(r.subject_name)} · KKM ${Number(r.passing_score)}</div></td>
                  <td>${Number(r.correct_count)} / ${Number(r.wrong_count)} / ${Number(r.unanswered_count)}</td>
                  <td>${Number(r.objective_score).toFixed(1)} / ${Number(r.essay_score).toFixed(1)}</td>
                  <td><strong style="font-size:16px;color:${tuntas ? '#059669' : '#dc2626'};">${Number(r.final_score).toFixed(1)}</strong></td>
                  <td>
                    <span class="badge ${tuntas ? 'badge-green' : 'badge-red'}">${tuntas ? 'TUNTAS' : 'BELUM TUNTAS'}</span>
                    <div style="font-size:11px;color:#64748b;margin-top:2px;">${r.grading_status === 'pending_essay' ? 'Menunggu Nilai Esai' : 'Final'}</div>
                  </td>
                </tr>`;
            }).join('')}</tbody>
          </table></div>` : '<div class="empty-state">Belum ada nilai ujian yang dipublikasikan oleh guru.</div>'}
      </div>`;
  }

  async function renderProfile(root, titleEl) {
    titleEl.textContent = 'Profil Siswa';
    const d = await SmartExam.api('/api/student.php?action=dashboard');
    const p = d.profile || {};
    root.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">Identitas Peserta Ujian</h3>
          <table class="data-table">
            <tbody>
              <tr><th>NIS</th><td><code>${esc(p.nis)}</code></td></tr>
              <tr><th>Nama Lengkap</th><td><strong>${esc(p.full_name)}</strong></td></tr>
              <tr><th>Username Login</th><td><code>${esc(p.username)}</code></td></tr>
              <tr><th>Kelas</th><td>${esc(p.class_name)}</td></tr>
              <tr><th>Jurusan</th><td>${esc(p.department_code)} — ${esc(p.department_name)}</td></tr>
              <tr><th>Tahun Ajaran</th><td>${esc(p.academic_year)}</td></tr>
            </tbody>
          </table>
        </div>
        <div class="card">
          <h3 class="card-title">Perbarui Email &amp; Password</h3>
          <form id="st-prof-form" class="stack-form">
            <label class="field-label">Email Aktif</label><input type="email" name="email" value="${esc(p.email || '')}">
            <label class="field-label">Password Saat Ini (isi jika ubah password)</label><input type="password" name="current_password">
            <label class="field-label">Password Baru (min. 6 karakter)</label><input type="password" name="new_password" minlength="6">
            <button type="submit" class="btn-primary" style="margin-top:6px;">Simpan Perubahan</button>
          </form>
          <hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <span style="font-size:12px;color:#64748b;">Selesai menggunakan SMART EXAM?</span>
            <button type="button" class="btn-danger btn-sm" id="st-logout-btn">Logout dari Akun</button>
          </div>
        </div>
      </div>`;
    document.getElementById('st-logout-btn')?.addEventListener('click', () => SmartExam.confirmLogout());
    SmartExam.lockForm(document.getElementById('st-prof-form'), async (e) => {
      const res = await SmartExam.api('/api/student.php?action=profile_update', 'POST', Object.fromEntries(new FormData(e.target).entries()));
      SmartExam.toast('success', res.message);
      renderProfile(root, titleEl);
    });
  }

  return { renderTab };
})();
