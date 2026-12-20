window.SmartExamTeacher = (function () {
  const esc = (s) => SmartExam.escapeHtml(s);
  let pollTimer = null;
  let tickTimer = null;

  const state = {
    qSubject: 0,
    qType: '',
    qSearch: '',
    qPage: 1,
    monExamId: 0,
    monSearch: '',
    resExamId: 0,
    resClassId: 0,
    resDeptId: 0,
    resSubjectId: 0,
    resPage: 1,
  };

  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  }

  function formatCountdown(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function typeLabel(t) {
    const m = {
      multiple_choice: 'Pilihan Ganda',
      complex_multiple_choice: 'PG Kompleks',
      true_false: 'Benar / Salah',
      true_false_table: 'Tabel Benar / Salah',
      essay: 'Esai / Uraian',
    };
    return m[t] || t;
  }

  function examStatusBadge(st) {
    if (st === 'active') return '<span class="badge badge-green">Aktif Berlangsung</span>';
    if (st === 'published') return '<span class="badge badge-blue">Dipublikasikan</span>';
    if (st === 'closed') return '<span class="badge badge-slate">Ditutup</span>';
    return '<span class="badge badge-amber">Draft</span>';
  }

  async function renderTab(root, titleEl, tab, isSuperAdmin = false) {
    stopPolling();
    switch (tab) {
      case 'dashboard': return renderDashboard(root, titleEl);
      case 'questions': return renderQuestions(root, titleEl);
      case 'exams': return renderExams(root, titleEl, isSuperAdmin);
      case 'monitoring': return renderMonitoring(root, titleEl);
      case 'results': return renderResults(root, titleEl);
      case 'profil': return renderProfile(root, titleEl);
      default: return renderDashboard(root, titleEl);
    }
  }

  // ==================== DASHBOARD GURU / PENGAWAS ====================
  async function renderDashboard(root, titleEl) {
    titleEl.textContent = 'Dashboard Guru & Pengawas';
    const d = await SmartExam.api('/api/teacher.php?action=dashboard');
    const st = d.stats || {};
    root.innerHTML = `
      <div class="stats-grid">
        <div class="card stat-card"><div class="stat-label">Ujian Aktif</div><div class="stat-val">${Number(st.activeExams || 0)}</div><div class="stat-sub">Sedang berlangsung</div></div>
        <div class="card stat-card accent-gold"><div class="stat-label">Terjadwal / Draft</div><div class="stat-val">${Number(st.upcomingExams || 0)}</div><div class="stat-sub">Siap atau disusun</div></div>
        <div class="card stat-card"><div class="stat-label">Ujian Selesai</div><div class="stat-val">${Number(st.closedExams || 0)}</div><div class="stat-sub">Sudah ditutup</div></div>
        <div class="card stat-card"><div class="stat-label">Bank Soal</div><div class="stat-val">${Number(st.questionCount || 0)}</div><div class="stat-sub">Butir soal tersimpan</div></div>
        <div class="card stat-card"><div class="stat-label">Total Peserta</div><div class="stat-val">${Number(st.participantCount || 0)}</div><div class="stat-sub">Terdaftar pada ujian</div></div>
      </div>
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">Ujian Terbaru Anda</h3>
          ${(d.recentExams || []).length ? `
            <div class="table-wrap"><table class="data-table">
              <thead><tr><th>Judul Ujian</th><th>Mapel</th><th>Jadwal</th><th>Status</th></tr></thead>
              <tbody>${d.recentExams.map((e) => `
                <tr>
                  <td><strong>${esc(e.title)}</strong><div style="font-size:11px;color:#64748b;">Token: <code>${esc(e.exam_token)}</code> · ${Number(e.question_count || 0)} soal</div></td>
                  <td>${esc(e.subject_name)}</td>
                  <td style="font-size:12px;">${e.exam_date ? `${esc(e.exam_date)}<br>${esc(e.start_time || '')}–${esc(e.end_time || '')}` : 'Fleksibel'}</td>
                  <td>${examStatusBadge(e.status)}</td>
                </tr>`).join('')}</tbody>
            </table></div>` : '<div class="empty-state">Belum ada ujian yang dibuat.</div>'}
        </div>
        <div class="card">
          <h3 class="card-title">Aktivitas Terbaru</h3>
          ${(d.recentLogs || []).length ? `
            <div class="table-wrap"><table class="data-table">
              <thead><tr><th>Waktu</th><th>Aksi</th><th>Detail</th></tr></thead>
              <tbody>${d.recentLogs.map((l) => `
                <tr>
                  <td style="font-size:11px;">${esc(l.created_at)}</td>
                  <td><span class="badge badge-blue">${esc(l.action_type)}</span></td>
                  <td style="font-size:12px;">${esc(l.details || '-')}</td>
                </tr>`).join('')}</tbody>
            </table></div>` : '<div class="empty-state">Belum ada riwayat aktivitas.</div>'}
        </div>
      </div>`;
  }

  // ==================== BANK SOAL ====================
  async function renderQuestions(root, titleEl) {
    titleEl.textContent = 'Bank Soal Ujian';
    const qs = new URLSearchParams();
    if (state.qSubject > 0) qs.set('subject_id', String(state.qSubject));
    if (state.qType) qs.set('question_type', state.qType);
    if (state.qSearch) qs.set('search', state.qSearch);

    const [qRes, refRes] = await Promise.all([
      SmartExam.api('/api/teacher.php?action=questions_list&' + qs.toString()),
      SmartExam.api('/api/teacher.php?action=references'),
    ]);
    const subjects = refRes.subjects || [];
    const questions = qRes.questions || [];
    const meta = SmartExam.paginate(questions, state.qPage, 10);

    const parseTableSafe = (raw) => {
      if (!raw) return [];
      try {
        const dec = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return Array.isArray(dec) ? dec : [];
      } catch { return []; }
    };

    root.innerHTML = `
      <div class="card">
        <div class="toolbar">
          <div class="toolbar-group">
            <select class="input" id="q-subj-f" style="width:190px;">
              <option value="0">Semua Mata Pelajaran</option>
              ${subjects.map((s) => `<option value="${s.id}" ${state.qSubject === Number(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select>
            <select class="input" id="q-type-f" style="width:185px;">
              <option value="">Semua Jenis Soal</option>
              <option value="multiple_choice" ${state.qType === 'multiple_choice' ? 'selected' : ''}>Pilihan Ganda</option>
              <option value="complex_multiple_choice" ${state.qType === 'complex_multiple_choice' ? 'selected' : ''}>PG Kompleks</option>
              <option value="true_false" ${state.qType === 'true_false' ? 'selected' : ''}>Benar / Salah</option>
              <option value="true_false_table" ${state.qType === 'true_false_table' ? 'selected' : ''}>Tabel Benar / Salah</option>
              <option value="essay" ${state.qType === 'essay' ? 'selected' : ''}>Esai</option>
            </select>
            <input class="input" id="q-search-f" style="width:190px;" placeholder="Cari teks atau kategori..." value="${esc(state.qSearch)}">
            <button class="btn-secondary" id="q-filter-btn">Filter</button>
          </div>
          <div class="toolbar-group" style="flex-wrap:wrap;">
            <button type="button" class="btn-secondary btn-sm" id="q-imp-excel-btn">IMPORT EXCEL</button>
            <a class="btn-secondary btn-sm" href="${esc(SmartExam.url('/api/teacher.php?action=questions_template_excel'))}">DOWNLOAD TEMPLATE EXCEL</a>
            <button type="button" class="btn-secondary btn-sm" id="q-imp-word-btn">IMPORT WORD</button>
            <a class="btn-secondary btn-sm" href="${esc(SmartExam.url('/api/teacher.php?action=questions_template_word'))}">DOWNLOAD TEMPLATE WORD</a>
            <button type="button" class="btn-gold btn-sm" id="q-exp-excel-btn">EXPORT EXCEL</button>
            <button type="button" class="btn-gold btn-sm" id="q-exp-word-btn">EXPORT WORD</button>
            <a class="btn-secondary btn-sm" href="${esc(SmartExam.url('/api/teacher.php?action=questions_export&' + qs.toString()))}">Export CSV</a>
            <button type="button" class="btn-primary" id="q-add-btn">+ Buat Soal Baru</button>
          </div>
        </div>
        ${meta.slice.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>#</th><th>Mapel &amp; Jenis</th><th>Pertanyaan &amp; Opsi</th><th>Bobot</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${meta.slice.map((q) => {
              const opts = q.options || [];
              const imgHtml = q.media_url ? `<div style="margin-top:6px;"><img src="${esc(SmartExam.url('/' + String(q.media_url).replace(/^\/+/, '')))}" alt="Gambar Soal" style="max-height:72px;border-radius:6px;border:1px solid #e2e8f0;"></div>` : '';
              let detailSummary = '';
              if (q.question_type === 'essay') {
                detailSummary = '<span style="font-size:11px;color:#64748b;">Jawaban Uraian (Esai — penilaian manual guru)</span>';
              } else if (q.question_type === 'true_false_table') {
                const tRows = parseTableSafe(q.table_json);
                detailSummary = `<div style="margin-top:6px;font-size:11px;border:1px solid #e2e8f0;border-radius:6px;padding:6px 8px;background:#f8fafc;">
                  ${tRows.map((tr, i) => `
                    <div style="display:flex;justify-content:space-between;gap:8px;padding:2px 0;border-bottom:1px dashed #e2e8f0;">
                      <span>${i + 1}. ${esc(String(tr.statement || tr[0] || '').slice(0, 75))}</span>
                      <span class="badge ${String(tr.correct || tr[1] || '').toUpperCase() === 'BENAR' ? 'badge-green' : 'badge-red'}">${esc(String(tr.correct || tr[1] || ''))}</span>
                    </div>`).join('')}
                </div>`;
              } else {
                detailSummary = `<div style="font-size:11px;color:#475569;margin-top:4px;display:flex;flex-wrap:wrap;gap:8px;">
                  ${opts.map((o) => `
                    <span style="display:inline-flex;align-items:center;gap:4px;${Number(o.is_correct) === 1 ? 'color:#166534;font-weight:700;' : ''}">
                      ${esc(o.option_label)}. ${esc(String(o.option_text).slice(0, 40))}${Number(o.is_correct) === 1 ? ' ✓' : ''}
                      ${o.media_url ? `<img src="${esc(SmartExam.url('/' + String(o.media_url).replace(/^\/+/, '')))}" alt="Opsi" style="height:24px;border-radius:4px;border:1px solid #cbd5e1;">` : ''}
                    </span>`).join('')}
                </div>`;
              }
              return `
                <tr>
                  <td><code>#${q.id}</code></td>
                  <td>
                    <span class="badge badge-blue">${esc(q.subject_name)}</span>
                    <div style="margin-top:4px;"><span class="badge badge-slate">${esc(typeLabel(q.question_type))}</span></div>
                    <div style="font-size:11px;color:#64748b;margin-top:2px;">${esc(q.category || 'Umum')}</div>
                  </td>
                  <td style="min-width:260px;">
                    <div style="font-weight:600;">${esc(String(q.question_text).slice(0, 180))}${String(q.question_text).length > 180 ? '...' : ''}</div>
                    ${q.math_formula ? `<div style="font-family:monospace;font-size:11px;color:#0f2d6b;margin-top:3px;">Rumus: ${esc(q.math_formula)}</div>` : ''}
                    ${q.question_type !== 'true_false_table' && q.table_json ? '<span class="badge badge-slate" style="margin-top:3px;">Memiliki Tabel Data</span>' : ''}
                    ${imgHtml}
                    ${detailSummary}
                  </td>
                  <td><strong>${Number(q.weight || 1)}</strong></td>
                  <td style="text-align:right;white-space:nowrap;">
                    <button class="btn-secondary btn-sm q-edit" data-id="${q.id}">Edit</button>
                    <button class="btn-danger btn-sm q-del" data-id="${q.id}">Hapus</button>
                  </td>
                </tr>`;
            }).join('')}</tbody>
          </table></div>
          ${SmartExam.renderPagination(meta)}
        ` : '<div class="empty-state">Belum ada butir soal untuk filter ini. Tambahkan soal manual atau import dari Excel/Word.</div>'}
      </div>`;

    document.getElementById('q-filter-btn').onclick = () => {
      state.qSubject = Number(document.getElementById('q-subj-f').value);
      state.qType = document.getElementById('q-type-f').value;
      state.qSearch = document.getElementById('q-search-f').value.trim();
      state.qPage = 1;
      renderQuestions(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    };
    root.querySelectorAll('[data-page]').forEach((b) => (b.onclick = () => {
      state.qPage = Number(b.dataset.page);
      renderQuestions(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    }));

    const openExportModal = (fmt) => {
      const fmtLabel = fmt === 'excel' ? 'Microsoft Excel (.xlsx)' : 'Microsoft Word (.docx)';
      SmartExam.openModal(`Export Bank Soal ke ${fmtLabel}`, `
        <form id="q-exp-form" class="stack-form">
          <div class="form-grid">
            <div><label class="field-label">Filter Mata Pelajaran</label><select name="subject_id">
              <option value="0">Semua Mata Pelajaran</option>
              ${subjects.map((s) => `<option value="${s.id}" ${state.qSubject === Number(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select></div>
            <div><label class="field-label">Filter Jenis Soal</label><select name="question_type">
              <option value="">Semua Jenis Soal</option>
              <option value="multiple_choice" ${state.qType === 'multiple_choice' ? 'selected' : ''}>Pilihan Ganda</option>
              <option value="complex_multiple_choice" ${state.qType === 'complex_multiple_choice' ? 'selected' : ''}>PG Kompleks</option>
              <option value="true_false" ${state.qType === 'true_false' ? 'selected' : ''}>Benar / Salah</option>
              <option value="true_false_table" ${state.qType === 'true_false_table' ? 'selected' : ''}>Tabel Benar / Salah</option>
              <option value="essay" ${state.qType === 'essay' ? 'selected' : ''}>Esai</option>
            </select></div>
          </div>
          <label class="field-label">Opsi Kunci Jawaban &amp; Pembahasan (Khusus Guru/Admin)</label>
          <div style="display:flex;gap:14px;flex-wrap:wrap;padding:8px 10px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;font-size:13px;">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="radio" name="include_keys" value="1" checked style="width:auto;"> Sertakan Kunci Jawaban
            </label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="radio" name="include_keys" value="0" style="width:auto;"> Sembunyikan Kunci Jawaban (Naskah Soal)
            </label>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
            <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
            <button type="submit" class="btn-primary">Unduh ${fmt === 'excel' ? 'Excel (.xlsx)' : 'Word (.docx)'}</button>
          </div>
        </form>`);
      document.getElementById('q-exp-form').onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const p = new URLSearchParams();
        if (Number(fd.get('subject_id')) > 0) p.set('subject_id', String(fd.get('subject_id')));
        if (fd.get('question_type')) p.set('question_type', String(fd.get('question_type')));
        if (state.qSearch) p.set('search', state.qSearch);
        p.set('include_keys', String(fd.get('include_keys') || '1'));
        const actionName = fmt === 'excel' ? 'questions_export_excel' : 'questions_export_word';
        SmartExam.closeModal();
        window.location.href = SmartExam.url(`/api/teacher.php?action=${actionName}&${p.toString()}`);
      };
    };
    document.getElementById('q-exp-excel-btn').onclick = () => openExportModal('excel');
    document.getElementById('q-exp-word-btn').onclick = () => openExportModal('word');

    const openQuestionModal = (item = null) => {
      if (!subjects.length) {
        return SmartExam.toast('error', 'Belum ada mata pelajaran aktif. Minta Super Admin menambahkan mata pelajaran terlebih dahulu.');
      }
      const existingOpts = item?.options || [];
      const optMap = {};
      existingOpts.forEach((o) => { optMap[o.option_label] = o; });
      const curType = item?.question_type || 'multiple_choice';
      let tfTableRows = [];
      if (curType === 'true_false_table') {
        tfTableRows = parseTableSafe(item?.table_json).map((r) => ({
          statement: String(r.statement ?? r[0] ?? ''),
          correct: String(r.correct ?? r[1] ?? 'BENAR').toUpperCase() === 'SALAH' ? 'SALAH' : 'BENAR',
        }));
      }
      if (!tfTableRows.length) {
        tfTableRows = [
          { statement: '', correct: 'BENAR' },
          { statement: '', correct: 'SALAH' },
        ];
      }

      SmartExam.openModal(item ? `Edit Soal #${item.id}` : 'Buat Soal Baru', `
        <form id="q-form" class="stack-form">
          <div class="form-grid">
            <div><label class="field-label">Mata Pelajaran *</label><select name="subject_id" required>
              ${subjects.map((s) => `<option value="${s.id}" ${Number(item?.subject_id) === Number(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select></div>
            <div><label class="field-label">Jenis Soal *</label><select name="question_type" id="qf-type">
              <option value="multiple_choice" ${curType === 'multiple_choice' ? 'selected' : ''}>Pilihan Ganda</option>
              <option value="complex_multiple_choice" ${curType === 'complex_multiple_choice' ? 'selected' : ''}>Pilihan Ganda Kompleks</option>
              <option value="true_false" ${curType === 'true_false' ? 'selected' : ''}>Benar / Salah</option>
              <option value="true_false_table" ${curType === 'true_false_table' ? 'selected' : ''}>Tabel Benar / Salah</option>
              <option value="essay" ${curType === 'essay' ? 'selected' : ''}>Esai / Uraian</option>
            </select></div>
            <div><label class="field-label">Kategori / Topik</label><input name="category" value="${esc(item?.category || 'Umum')}"></div>
            <div><label class="field-label">Bobot Nilai *</label><input type="number" step="0.5" min="0.5" name="weight" value="${Number(item?.weight || 1)}" required></div>
          </div>

          <label class="field-label">Isi Pertanyaan *</label>
          <textarea name="question_text" rows="3" required>${esc(item?.question_text || '')}</textarea>

          <div class="form-grid">
            <div>
              <label class="field-label">Upload Gambar Soal (Opsional, PNG/JPG/WEBP maks 2MB)</label>
              <div class="toolbar-group">
                <input type="file" id="qf-img-file" accept="image/png,image/jpeg,image/webp" style="flex:1;">
                <button type="button" class="btn-secondary btn-sm" id="qf-img-upload-btn">Unggah</button>
              </div>
              <input type="hidden" name="media_url" id="qf-media-url" value="${esc(item?.media_url || '')}">
              <div id="qf-img-preview" style="margin-top:6px;">
                ${item?.media_url ? `<img src="${esc(SmartExam.url('/' + String(item.media_url).replace(/^\/+/, '')))}" style="max-height:70px;border-radius:6px;border:1px solid #cbd5e1;"> <button type="button" class="btn-secondary btn-sm" id="qf-img-clear">Hapus Gambar</button>` : ''}
              </div>
            </div>
            <div>
              <label class="field-label">Rumus / Ekspresi Matematika (Opsional)</label>
              <input name="math_formula" value="${esc(item?.math_formula || '')}" placeholder="Contoh: V = I × R  atau  x = (-b ± √(b² - 4ac)) / 2a">
              <label class="field-label" style="margin-top:6px;">Pembahasan Internal (Hanya untuk Guru)</label>
              <input name="internal_explanation" value="${esc(item?.internal_explanation || '')}">
            </div>
          </div>

          <div id="qf-aux-table-wrap">
            <label class="field-label">Tabel Data Pelengkap Soal (Opsional — 1 baris per baris, pisahkan kolom dengan <code>|</code>)</label>
            <textarea name="table_text" rows="2" placeholder="Contoh:&#10;Perangkat | Fungsi&#10;Router | Menghubungkan antar jaringan">${esc((() => {
              if (curType === 'true_false_table' || !item?.table_json) return '';
              const arr = parseTableSafe(item.table_json);
              return arr.map((r) => (Array.isArray(r) ? r.join(' | ') : '')).filter(Boolean).join('\n');
            })())}</textarea>
          </div>

          <div id="qf-options-wrap"></div>

          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
            <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
            <button type="submit" class="btn-primary">Simpan Soal</button>
          </div>
        </form>`, true);

      const renderTfTableRows = () => {
        const tbody = document.getElementById('qf-tf-table-body');
        if (!tbody) return;
        tbody.innerHTML = tfTableRows.map((row, idx) => `
          <tr>
            <td style="text-align:center;font-weight:700;">${idx + 1}</td>
            <td><input class="input qf-tf-stmt" data-idx="${idx}" value="${esc(row.statement)}" placeholder="Tulis pernyataan ke-${idx + 1}..." required></td>
            <td style="text-align:center;">
              <input type="radio" name="tf_tbl_${idx}" class="qf-tf-cor" data-idx="${idx}" value="BENAR" ${row.correct === 'BENAR' ? 'checked' : ''} style="width:auto;">
            </td>
            <td style="text-align:center;">
              <input type="radio" name="tf_tbl_${idx}" class="qf-tf-cor" data-idx="${idx}" value="SALAH" ${row.correct === 'SALAH' ? 'checked' : ''} style="width:auto;">
            </td>
            <td style="text-align:center;">
              <button type="button" class="btn-danger btn-sm qf-tf-del" data-idx="${idx}" ${tfTableRows.length <= 1 ? 'disabled' : ''}>Hapus</button>
            </td>
          </tr>`).join('');
        tbody.querySelectorAll('.qf-tf-stmt').forEach((inp) => {
          inp.oninput = () => { tfTableRows[Number(inp.dataset.idx)].statement = inp.value; };
        });
        tbody.querySelectorAll('.qf-tf-cor').forEach((rad) => {
          rad.onchange = () => { tfTableRows[Number(rad.dataset.idx)].correct = rad.value; };
        });
        tbody.querySelectorAll('.qf-tf-del').forEach((btn) => {
          btn.onclick = () => {
            if (tfTableRows.length <= 1) return;
            tfTableRows.splice(Number(btn.dataset.idx), 1);
            renderTfTableRows();
          };
        });
      };

      const renderOptionsEditor = (qType) => {
        const wrap = document.getElementById('qf-options-wrap');
        const auxWrap = document.getElementById('qf-aux-table-wrap');
        if (auxWrap) auxWrap.style.display = qType === 'true_false_table' ? 'none' : 'block';

        if (qType === 'essay') {
          wrap.innerHTML = '<div class="alert-info">Soal Esai dijawab siswa melalui textarea (tersimpan otomatis) dan dinilai manual oleh Guru beserta catatan penilaian.</div>';
          return;
        }
        if (qType === 'true_false_table') {
          wrap.innerHTML = `
            <div class="toolbar" style="margin:6px 0;">
              <label class="field-label" style="margin:0;">Baris Pernyataan Tabel Benar / Salah *</label>
              <button type="button" class="btn-gold btn-sm" id="qf-tf-add-row">+ Tambah Baris Pernyataan</button>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width:42px;text-align:center;">No</th>
                    <th>Pernyataan</th>
                    <th style="width:76px;text-align:center;">BENAR</th>
                    <th style="width:76px;text-align:center;">SALAH</th>
                    <th style="width:76px;text-align:center;">Hapus</th>
                  </tr>
                </thead>
                <tbody id="qf-tf-table-body"></tbody>
              </table>
            </div>`;
          renderTfTableRows();
          document.getElementById('qf-tf-add-row').onclick = () => {
            tfTableRows.push({ statement: '', correct: 'BENAR' });
            renderTfTableRows();
          };
          return;
        }
        if (qType === 'true_false') {
          const corA = optMap.A ? Number(optMap.A.is_correct) === 1 : true;
          const corB = optMap.B ? Number(optMap.B.is_correct) === 1 : false;
          wrap.innerHTML = `
            <label class="field-label">Opsi Benar / Salah (Pilih jawaban benar)</label>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:center;gap:8px;">
                <input type="radio" name="tf_correct" value="A" ${corA || !corB ? 'checked' : ''} style="width:auto;">
                <strong>A.</strong>
                <input class="input qf-opt-txt" data-lbl="A" value="${esc(optMap.A?.option_text || 'Benar')}" required>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                <input type="radio" name="tf_correct" value="B" ${corB ? 'checked' : ''} style="width:auto;">
                <strong>B.</strong>
                <input class="input qf-opt-txt" data-lbl="B" value="${esc(optMap.B?.option_text || 'Salah')}" required>
              </div>
            </div>`;
          return;
        }
        const isComplex = qType === 'complex_multiple_choice';
        const labels = ['A', 'B', 'C', 'D', 'E'];
        wrap.innerHTML = `
          <label class="field-label">${isComplex ? 'Opsi Pilihan Ganda Kompleks (Centang semua kunci jawaban + gambar opsional)' : 'Opsi Pilihan Ganda A–E (Pilih satu kunci jawaban + gambar opsi opsional)'}</label>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${labels.map((lbl, idx) => {
              const o = optMap[lbl];
              const checked = o ? Number(o.is_correct) === 1 : idx === 0;
              const oMedia = o?.media_url || '';
              return `
                <div style="border:1px solid #e2e8f0;border-radius:8px;padding:8px;background:#f8fafc;">
                  <div style="display:flex;align-items:center;gap:8px;">
                    <input type="${isComplex ? 'checkbox' : 'radio'}" name="opt_correct" value="${lbl}" ${checked ? 'checked' : ''} style="width:auto;">
                    <strong>${lbl}.</strong>
                    <input class="input qf-opt-txt" data-lbl="${lbl}" value="${esc(o?.option_text || '')}" placeholder="Teks opsi ${lbl}${idx >= 4 ? ' (opsional)' : ''}" style="flex:1;">
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;margin-top:6px;padding-left:28px;flex-wrap:wrap;">
                    <input type="file" class="qf-opt-file" data-lbl="${lbl}" accept="image/png,image/jpeg,image/webp" style="font-size:11px;max-width:210px;">
                    <button type="button" class="btn-secondary btn-sm qf-opt-up-btn" data-lbl="${lbl}">Upload Gambar Opsi ${lbl}</button>
                    <input type="hidden" class="qf-opt-media" data-lbl="${lbl}" value="${esc(oMedia)}">
                    <span class="qf-opt-media-prev" data-lbl="${lbl}">
                      ${oMedia ? `<img src="${esc(SmartExam.url('/' + String(oMedia).replace(/^\/+/, '')))}" style="height:32px;border-radius:4px;border:1px solid #cbd5e1;vertical-align:middle;"> <button type="button" class="btn-secondary btn-sm qf-opt-clear" data-lbl="${lbl}">Hapus</button>` : ''}
                    </span>
                  </div>
                </div>`;
            }).join('')}
          </div>`;

        wrap.querySelectorAll('.qf-opt-clear').forEach((cb) => {
          cb.onclick = () => {
            const lbl = cb.dataset.lbl;
            wrap.querySelector(`.qf-opt-media[data-lbl="${lbl}"]`).value = '';
            wrap.querySelector(`.qf-opt-media-prev[data-lbl="${lbl}"]`).innerHTML = '';
          };
        });
        wrap.querySelectorAll('.qf-opt-up-btn').forEach((ub) => {
          ub.onclick = async () => {
            const lbl = ub.dataset.lbl;
            const f = wrap.querySelector(`.qf-opt-file[data-lbl="${lbl}"]`)?.files?.[0];
            if (!f) return SmartExam.toast('error', `Pilih gambar untuk opsi ${lbl} terlebih dahulu.`);
            const fd = new FormData();
            fd.append('image', f);
            try {
              const res = await SmartExam.apiUpload('/api/teacher.php?action=question_upload_image', fd);
              wrap.querySelector(`.qf-opt-media[data-lbl="${lbl}"]`).value = res.url;
              const prev = wrap.querySelector(`.qf-opt-media-prev[data-lbl="${lbl}"]`);
              prev.innerHTML = `<img src="${esc(SmartExam.url('/' + res.url))}" style="height:32px;border-radius:4px;border:1px solid #cbd5e1;vertical-align:middle;"> <button type="button" class="btn-secondary btn-sm qf-opt-clear" data-lbl="${lbl}">Hapus</button>`;
              prev.querySelector('.qf-opt-clear').onclick = () => {
                wrap.querySelector(`.qf-opt-media[data-lbl="${lbl}"]`).value = '';
                prev.innerHTML = '';
              };
              SmartExam.toast('success', `Gambar opsi ${lbl} berhasil diunggah.`);
            } catch (err) { SmartExam.toast('error', err.message); }
          };
        });
      };

      renderOptionsEditor(curType);
      document.getElementById('qf-type').onchange = (e) => renderOptionsEditor(e.target.value);

      const bindClear = () => {
        document.getElementById('qf-img-clear')?.addEventListener('click', () => {
          document.getElementById('qf-media-url').value = '';
          document.getElementById('qf-img-preview').innerHTML = '';
        });
      };
      bindClear();

      document.getElementById('qf-img-upload-btn').onclick = async () => {
        const f = document.getElementById('qf-img-file').files?.[0];
        if (!f) return SmartExam.toast('error', 'Pilih file gambar terlebih dahulu.');
        const fd = new FormData();
        fd.append('image', f);
        try {
          const res = await SmartExam.apiUpload('/api/teacher.php?action=question_upload_image', fd);
          document.getElementById('qf-media-url').value = res.url;
          document.getElementById('qf-img-preview').innerHTML = `<img src="${esc(SmartExam.url('/' + res.url))}" style="max-height:70px;border-radius:6px;border:1px solid #cbd5e1;"> <button type="button" class="btn-secondary btn-sm" id="qf-img-clear">Hapus Gambar</button>`;
          bindClear();
          SmartExam.toast('success', 'Gambar soal berhasil diunggah.');
        } catch (err) { SmartExam.toast('error', err.message); }
      };

      SmartExam.lockForm(document.getElementById('q-form'), async (e) => {
        const fData = new FormData(e.target);
        const qType = String(fData.get('question_type'));
        const rawTable = String(fData.get('table_text') || '').trim();
        const auxRows = rawTable ? rawTable.split(/\r?\n/).map((line) => line.split('|').map((c) => c.trim())).filter((r) => r.some(Boolean)) : [];
        const payload = {
          subject_id: Number(fData.get('subject_id')),
          question_type: qType,
          category: fData.get('category'),
          weight: Number(fData.get('weight') || 1),
          question_text: fData.get('question_text'),
          media_url: fData.get('media_url'),
          math_formula: fData.get('math_formula'),
          table_json: qType === 'true_false_table' ? null : (auxRows.length ? auxRows : null),
          table_rows: qType === 'true_false_table' ? tfTableRows : [],
          internal_explanation: fData.get('internal_explanation'),
          options: [],
        };

        if (qType === 'true_false_table') {
          if (!tfTableRows.length || tfTableRows.some((r) => !String(r.statement || '').trim())) {
            throw new Error('Semua baris pernyataan pada Tabel Benar/Salah wajib diisi.');
          }
        } else if (qType === 'true_false') {
          const cor = document.querySelector('input[name="tf_correct"]:checked')?.value || 'A';
          document.querySelectorAll('.qf-opt-txt').forEach((inp) => {
            payload.options.push({ label: inp.dataset.lbl, text: inp.value.trim(), is_correct: inp.dataset.lbl === cor });
          });
        } else if (qType !== 'essay') {
          const cors = new Set(Array.from(document.querySelectorAll('input[name="opt_correct"]:checked')).map((el) => el.value));
          document.querySelectorAll('.qf-opt-txt').forEach((inp) => {
            const lbl = inp.dataset.lbl;
            const txt = inp.value.trim();
            const mUrl = document.querySelector(`.qf-opt-media[data-lbl="${lbl}"]`)?.value.trim() || '';
            if (txt !== '' || mUrl !== '') {
              payload.options.push({ label: lbl, text: txt, media_url: mUrl || null, is_correct: cors.has(lbl) });
            }
          });
          if (payload.options.length < 2) {
            throw new Error('Minimal 2 opsi jawaban harus diisi.');
          }
          if (!payload.options.some((o) => o.is_correct)) {
            throw new Error('Pilih minimal satu kunci jawaban yang benar.');
          }
        }
        if (item) {
          payload.id = item.id;
          await SmartExam.api('/api/teacher.php?action=question_update', 'POST', payload);
          SmartExam.toast('success', 'Soal diperbarui.');
        } else {
          await SmartExam.api('/api/teacher.php?action=question_create', 'POST', payload);
          SmartExam.toast('success', 'Soal disimpan.');
        }
        SmartExam.closeModal();
        renderQuestions(root, titleEl);
      });
    };

    document.getElementById('q-add-btn').onclick = () => openQuestionModal(null);
    root.querySelectorAll('.q-edit').forEach((b) => {
      b.onclick = () => openQuestionModal(questions.find((x) => Number(x.id) === Number(b.dataset.id)));
    });
    root.querySelectorAll('.q-del').forEach((b) => {
      b.onclick = () => SmartExam.confirm('Hapus Soal', `Hapus permanen soal #${b.dataset.id}?`, async () => {
        await SmartExam.api('/api/teacher.php?action=question_delete', 'POST', { id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Soal dihapus.');
        renderQuestions(root, titleEl);
      });
    });

    const openDocumentImportModal = (mode) => {
      if (!subjects.length) return SmartExam.toast('error', 'Belum ada mata pelajaran aktif.');
      const isWord = mode === 'word';
      const title = isWord ? 'Import Bank Soal dari Word (.docx)' : 'Import Bank Soal dari Excel (.xlsx)';
      const acceptExt = isWord ? '.docx' : '.xlsx';
      const tplAction = isWord ? 'questions_template_word' : 'questions_template_excel';
      const prevAction = isWord ? 'questions_import_word_preview' : 'questions_import_excel_preview';

      SmartExam.openModal(title, `
        <form id="doc-imp-upload-form" class="stack-form">
          <div class="alert-info">
            ${isWord
              ? 'Unggah dokumen Microsoft Word (<code>.docx</code>) berpola <code>SOAL 1</code>, <code>JENIS: PILIHAN GANDA / ESAI / BENAR_SALAH / TABEL_BENAR_SALAH</code>, <code>Pertanyaan:</code>, opsi <code>A.-E.</code>, <code>KUNCI:</code>, dan tabel pernyataan. Anda dapat memeriksa &amp; mengedit hasil parsing sebelum disimpan.'
              : 'Unggah file Microsoft Excel (<code>.xlsx</code>) sesuai template resmi: <code>Jenis Soal, Mata Pelajaran, Pertanyaan, Pilihan A–E, Kunci Jawaban, Pembahasan, Poin</code>. Semua baris akan diperiksa &amp; ditampilkan pada layar preview terlebih dahulu.'}
          </div>
          <div>
            <a class="btn-secondary btn-sm" href="${esc(SmartExam.url('/api/teacher.php?action=' + tplAction))}">
              ${isWord ? 'DOWNLOAD TEMPLATE WORD (.docx)' : 'DOWNLOAD TEMPLATE EXCEL (.xlsx)'}
            </a>
          </div>
          <label class="field-label">${isWord ? 'Mata Pelajaran Tujuan *' : 'Mata Pelajaran Default (jika kolom Mata Pelajaran kosong)'}</label>
          <select name="subject_id" ${isWord ? 'required' : ''}>
            ${!isWord ? '<option value="0">-- Gunakan kolom Mata Pelajaran di Excel --</option>' : ''}
            ${subjects.map((s) => `<option value="${s.id}" ${state.qSubject === Number(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
          <label class="field-label">Pilih File ${acceptExt} (maks 5 MB) *</label>
          <input type="file" name="file" accept="${acceptExt}" required>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
            <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
            <button type="submit" class="btn-primary">Unggah &amp; Preview Soal</button>
          </div>
        </form>
        <div id="doc-imp-preview-area" style="display:none;"></div>`, true);

      const revalidateItem = (it) => {
        const errs = [];
        if (it._serverDuplicate) {
          errs.push(it._duplicateMsg || 'Duplikasi: soal yang sama persis sudah ada di Bank Soal / dokumen.');
        }
        if (!Number(it.subject_id) || Number(it.subject_id) <= 0) {
          errs.push('Pilih mata pelajaran tujuan yang valid.');
        }
        if (!String(it.question_text || '').trim()) {
          errs.push('Teks pertanyaan tidak boleh kosong.');
        }
        if (!Number(it.weight) || Number(it.weight) <= 0) {
          errs.push('Poin/bobot harus lebih besar dari 0.');
        }
        const qt = it.question_type || 'multiple_choice';
        if (qt === 'multiple_choice' || qt === 'complex_multiple_choice') {
          const opts = (it.options || []).filter((o) => String(o.text || '').trim() !== '');
          const cor = opts.filter((o) => Boolean(o.is_correct));
          if (opts.length < 2) errs.push('Minimal 2 pilihan jawaban (A–E) wajib diisi.');
          if (!cor.length) errs.push('Kunci jawaban wajib dipilih (sesuai pilihan A–E yang terisi).');
          if (qt === 'multiple_choice' && cor.length > 1) errs.push('Pilihan Ganda biasa hanya boleh memiliki 1 kunci jawaban.');
        } else if (qt === 'true_false') {
          const opts = it.options || [];
          const cor = opts.filter((o) => Boolean(o.is_correct));
          if (opts.length !== 2 || cor.length !== 1) errs.push('Soal Benar/Salah wajib memiliki 2 opsi dengan tepat 1 kunci (BENAR/SALAH).');
        } else if (qt === 'true_false_table') {
          const rows = (it.table_rows || []).filter((r) => String(r.statement || '').trim() !== '' && (r.correct === 'BENAR' || r.correct === 'SALAH'));
          if (!rows.length) errs.push('Tabel Benar/Salah wajib memiliki minimal 1 baris pernyataan lengkap.');
        }
        it.errors = errs;
        it.is_duplicate = Boolean(it._serverDuplicate);
        it.valid = errs.length === 0;
      };

      const renderPreview = (items, summaryMeta = null) => {
        const upForm = document.getElementById('doc-imp-upload-form');
        const prevEl = document.getElementById('doc-imp-preview-area');
        upForm.style.display = 'none';
        prevEl.style.display = 'block';

        items.forEach((it) => {
          if (it._serverDuplicate === undefined) {
            it._serverDuplicate = Boolean(it.is_duplicate);
            it._duplicateMsg = (it.errors || []).find((e) => e.toLowerCase().includes('duplikasi')) || '';
            it._origSig = `${it.question_type}|${Number(it.subject_id || 0)}|${String(it.question_text || '').trim()}`;
          }
          revalidateItem(it);
        });

        const validItems = items.filter((it) => it.valid);
        const invalidCount = items.length - validItems.length;
        const dupCount = items.filter((it) => it.is_duplicate).length;
        const sheetName = summaryMeta?.sheet_name || items.find((it) => it.sheet_name)?.sheet_name || '';
        const headerRow = summaryMeta?.header_row || items.find((it) => it.header_row)?.header_row || '';

        const keySummaryLabel = (it) => {
          if (it.question_type === 'essay') return 'Esai (Dinilai Manual)';
          if (it.question_type === 'true_false_table') {
            const cnt = (it.table_rows || []).length;
            return cnt ? `Tabel B/S (${cnt} baris)` : 'Belum ada baris';
          }
          const cors = (it.options || []).filter((o) => Boolean(o.is_correct)).map((o) => o.label);
          return cors.length ? cors.join(', ') : '-';
        };

        prevEl.innerHTML = `
          <div class="toolbar" style="margin-bottom:10px;">
            <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px;align-items:center;">
              <span class="badge badge-blue">Total Soal: ${items.length}</span>
              <span class="badge badge-green" id="doc-cnt-valid">Valid: ${validItems.length}</span>
              <span class="badge ${invalidCount > 0 ? 'badge-red' : 'badge-slate'}" id="doc-cnt-invalid">Tidak Valid: ${invalidCount}</span>
              ${dupCount > 0 ? `<span class="badge badge-red">Duplikat: ${dupCount}</span>` : ''}
              ${sheetName ? `<span class="badge badge-slate">Sheet: ${esc(sheetName)}${headerRow ? ` (Header Baris ${headerRow})` : ''}</span>` : ''}
            </div>
            <button type="button" class="btn-secondary btn-sm" id="doc-prev-back">Unggah Ulang File</button>
          </div>
          <div style="max-height:380px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding-right:4px;">
            ${items.map((it, idx) => `
              <div class="doc-prev-card" data-idx="${idx}" style="border:1px solid ${it.valid ? '#bbf7d0' : '#fecaca'};background:${it.valid ? '#f0fdf4' : '#fef2f2'};border-radius:8px;padding:10px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <strong>Baris Excel #${esc(String(it.row_number || idx + 1))}</strong>
                    <span class="badge ${it.valid ? 'badge-green' : 'badge-red'} doc-status-badge">${it.valid ? 'VALID' : (it.is_duplicate ? 'DUPLIKAT' : 'TIDAK VALID')}</span>
                    <select class="input doc-ed-type" data-idx="${idx}" style="width:175px;padding:4px 6px;font-size:12px;">
                      <option value="multiple_choice" ${it.question_type === 'multiple_choice' ? 'selected' : ''}>Pilihan Ganda</option>
                      <option value="complex_multiple_choice" ${it.question_type === 'complex_multiple_choice' ? 'selected' : ''}>PG Kompleks</option>
                      <option value="true_false" ${it.question_type === 'true_false' ? 'selected' : ''}>Benar / Salah</option>
                      <option value="true_false_table" ${it.question_type === 'true_false_table' ? 'selected' : ''}>Tabel Benar / Salah</option>
                      <option value="essay" ${it.question_type === 'essay' ? 'selected' : ''}>Esai</option>
                    </select>
                    <select class="input doc-ed-subj" data-idx="${idx}" style="width:185px;padding:4px 6px;font-size:12px;">
                      <option value="0">-- Pilih Mapel --</option>
                      ${subjects.map((s) => `<option value="${s.id}" ${Number(it.subject_id) === Number(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
                    </select>
                    <span class="badge badge-blue">Kunci: ${esc(keySummaryLabel(it))}</span>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <label style="font-size:11px;">Poin:</label>
                    <input type="number" step="0.5" min="0.5" class="input doc-ed-weight" data-idx="${idx}" value="${Number(it.weight || 1)}" style="width:65px;padding:4px 6px;font-size:12px;">
                    <button type="button" class="btn-danger btn-sm doc-ed-remove" data-idx="${idx}">Hapus</button>
                  </div>
                </div>
                <div class="doc-err-box" style="font-size:11px;color:#b91c1c;margin-bottom:6px;${(it.errors || []).length ? '' : 'display:none;'}">
                  <strong>Baris #${esc(String(it.row_number || idx + 1))} — Alasan:</strong> ${esc((it.errors || []).join(' | '))}
                </div>
                <textarea class="doc-ed-qtext" data-idx="${idx}" rows="2" style="width:100%;padding:6px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">${esc(it.question_text || '')}</textarea>
                ${it.question_type === 'true_false_table' ? `
                  <div style="margin-top:6px;font-size:11px;background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:6px;">
                    ${(it.table_rows || []).map((tr, ri) => `<div>${ri + 1}. ${esc(tr.statement)} — <strong>${esc(tr.correct)}</strong></div>`).join('') || '<em>Tidak ada baris pernyataan</em>'}
                  </div>
                ` : (it.options || []).length ? `
                  <div style="margin-top:6px;font-size:11px;display:flex;flex-wrap:wrap;gap:8px;background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:6px;">
                    ${(it.options || []).map((o) => `<span style="${o.is_correct ? 'color:#166534;font-weight:700;' : ''}">${esc(o.label)}. ${esc(o.text)}${o.is_correct ? ' ✓' : ''}</span>`).join('')}
                  </div>` : ''}
              </div>`).join('')}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:12px;border-top:1px solid #e2e8f0;padding-top:10px;flex-wrap:wrap;">
            <span style="font-size:12px;color:#475569;">Hanya soal berstatus <strong>VALID</strong> yang akan disimpan saat Anda menekan <strong>KONFIRMASI IMPORT</strong>. Soal lama tidak akan terhapus.</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">BATAL</button>
              <button type="button" class="btn-primary" id="doc-commit-btn" ${validItems.length === 0 ? 'disabled' : ''}>
                KONFIRMASI IMPORT (${validItems.length} Soal Valid)
              </button>
            </div>
          </div>`;

        const syncCardUi = (idx) => {
          const it = items[idx];
          const sig = `${it.question_type}|${Number(it.subject_id || 0)}|${String(it.question_text || '').trim()}`;
          if (it._serverDuplicate && sig !== it._origSig) {
            it._serverDuplicate = false;
          }
          revalidateItem(it);
          const card = prevEl.querySelector(`.doc-prev-card[data-idx="${idx}"]`);
          if (card) {
            card.style.borderColor = it.valid ? '#bbf7d0' : '#fecaca';
            card.style.background = it.valid ? '#f0fdf4' : '#fef2f2';
            const badge = card.querySelector('.doc-status-badge');
            if (badge) {
              badge.className = `badge ${it.valid ? 'badge-green' : 'badge-red'} doc-status-badge`;
              badge.textContent = it.valid ? 'VALID' : (it.is_duplicate ? 'DUPLIKAT' : 'TIDAK VALID');
            }
            const errBox = card.querySelector('.doc-err-box');
            if (errBox) {
              if (it.errors.length) {
                errBox.style.display = 'block';
                errBox.innerHTML = `<strong>Baris #${esc(String(it.row_number || idx + 1))} — Alasan:</strong> ${esc(it.errors.join(' | '))}`;
              } else {
                errBox.style.display = 'none';
                errBox.innerHTML = '';
              }
            }
          }
          const validNow = items.filter((x) => x.valid).length;
          const invalidNow = items.length - validNow;
          const vEl = document.getElementById('doc-cnt-valid');
          const invEl = document.getElementById('doc-cnt-invalid');
          const cBtn = document.getElementById('doc-commit-btn');
          if (vEl) vEl.textContent = `Valid: ${validNow}`;
          if (invEl) {
            invEl.textContent = `Tidak Valid: ${invalidNow}`;
            invEl.className = `badge ${invalidNow > 0 ? 'badge-red' : 'badge-slate'}`;
          }
          if (cBtn) {
            cBtn.disabled = validNow === 0;
            cBtn.textContent = `KONFIRMASI IMPORT (${validNow} Soal Valid)`;
          }
        };

        document.getElementById('doc-prev-back').onclick = () => {
          prevEl.style.display = 'none';
          upForm.style.display = 'flex';
        };
        prevEl.querySelectorAll('.doc-ed-type').forEach((sel) => {
          sel.onchange = () => {
            const idx = Number(sel.dataset.idx);
            items[idx].question_type = sel.value;
            syncCardUi(idx);
          };
        });
        prevEl.querySelectorAll('.doc-ed-subj').forEach((sel) => {
          sel.onchange = () => {
            const idx = Number(sel.dataset.idx);
            items[idx].subject_id = Number(sel.value);
            syncCardUi(idx);
          };
        });
        prevEl.querySelectorAll('.doc-ed-weight').forEach((inp) => {
          inp.oninput = () => {
            const idx = Number(inp.dataset.idx);
            items[idx].weight = Number(inp.value || 0);
            syncCardUi(idx);
          };
        });
        prevEl.querySelectorAll('.doc-ed-qtext').forEach((ta) => {
          ta.oninput = () => {
            const idx = Number(ta.dataset.idx);
            items[idx].question_text = ta.value;
            syncCardUi(idx);
          };
        });
        prevEl.querySelectorAll('.doc-ed-remove').forEach((btn) => {
          btn.onclick = () => {
            items.splice(Number(btn.dataset.idx), 1);
            renderPreview(items, summaryMeta);
          };
        });
        document.getElementById('doc-commit-btn').onclick = async () => {
          const validOnly = items.filter((x) => x.valid);
          if (!validOnly.length) return SmartExam.toast('error', 'Belum ada soal valid yang siap disimpan.');
          const commitBtn = document.getElementById('doc-commit-btn');
          const prevText = commitBtn.textContent;
          commitBtn.disabled = true;
          commitBtn.textContent = 'Menyimpan ke Bank Soal...';
          try {
            const res = await SmartExam.api('/api/teacher.php?action=questions_import_commit', 'POST', { items: validOnly });
            SmartExam.toast('success', res.message);
            SmartExam.closeModal();
            state.qPage = 1;
            state.qSearch = '';
            if (state.qSubject > 0 && !validOnly.some((x) => Number(x.subject_id) === state.qSubject)) {
              state.qSubject = 0;
            }
            renderQuestions(root, titleEl);
          } catch (err) {
            SmartExam.toast('error', err.message);
            commitBtn.disabled = false;
            commitBtn.textContent = prevText;
          }
        };
      };

      document.getElementById('doc-imp-upload-form').onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const submitBtn = e.target.querySelector('button[type="submit"]');
        const prevTxt = submitBtn ? submitBtn.textContent : '';
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Memeriksa File...';
        }
        try {
          const res = await SmartExam.apiUpload(`/api/teacher.php?action=${prevAction}`, fd);
          renderPreview(res.items || [], res.summary || null);
        } catch (err) {
          SmartExam.toast('error', err.message);
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = prevTxt;
          }
        }
      };
    };

    document.getElementById('q-imp-excel-btn').onclick = () => openDocumentImportModal('excel');
    document.getElementById('q-imp-word-btn').onclick = () => openDocumentImportModal('word');
  }

  // ==================== MANAJEMEN UJIAN ====================
  async function renderExams(root, titleEl, isSuperAdmin) {
    titleEl.textContent = 'Manajemen Jadwal & Konfigurasi Ujian';
    const [exRes, refRes] = await Promise.all([
      SmartExam.api('/api/teacher.php?action=exams_list'),
      SmartExam.api('/api/teacher.php?action=references'),
    ]);
    const exams = exRes.exams || [];
    const subjects = refRes.subjects || [];
    const classes = refRes.classes || [];
    const departments = refRes.departments || [];
    const teachers = refRes.teachers || [];

    root.innerHTML = `
      <div class="card">
        <div class="toolbar">
          <h3 class="card-title" style="margin:0;">Daftar Ujian (${exams.length})</h3>
          <button class="btn-primary" id="ex-add-btn">+ Buat Ujian Baru</button>
        </div>
        ${exams.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Judul &amp; Mapel</th><th>Jadwal &amp; Durasi</th><th>Token</th><th>Soal / Peserta</th><th>Status</th><th style="text-align:right;">Kelola</th></tr></thead>
            <tbody>${exams.map((e) => `
              <tr>
                <td>
                  <strong>${esc(e.title)}</strong>
                  <div style="font-size:11px;color:#64748b;">${esc(e.subject_name)} · ${esc(e.class_name || 'Lintas Kelas')}</div>
                  <div style="font-size:11px;color:#64748b;">Pengampu: ${esc(e.teacher_name)}</div>
                </td>
                <td style="font-size:12px;">
                  ${e.exam_date ? `<strong>${esc(e.exam_date)}</strong><br>${esc(e.start_time || '')}–${esc(e.end_time || '')}` : 'Bebas jadwal'}
                  <div style="color:#64748b;">${Number(e.duration_minutes)} menit · KKM ${Number(e.passing_score)}</div>
                </td>
                <td><code style="font-size:14px;font-weight:800;color:#0f2d6b;background:#fef9c3;padding:3px 8px;border-radius:6px;">${esc(e.exam_token)}</code></td>
                <td style="font-size:12px;">
                  <strong>${Number(e.assigned_question_count || 0)}</strong>/${Number(e.question_limit)} soal<br>
                  <strong>${Number(e.participant_count || 0)}</strong> peserta
                </td>
                <td>${examStatusBadge(e.status)}</td>
                <td style="text-align:right;white-space:nowrap;">
                  <button class="btn-secondary btn-sm ex-q" data-id="${e.id}">Pilih Soal</button>
                  <button class="btn-gold btn-sm ex-part" data-id="${e.id}">Peserta</button>
                  <button class="btn-secondary btn-sm ex-edit" data-id="${e.id}">Edit</button>
                  <button class="btn-danger btn-sm ex-del" data-id="${e.id}" data-name="${esc(e.title)}">Hapus</button>
                </td>
              </tr>`).join('')}</tbody>
          </table></div>` : '<div class="empty-state">Belum ada ujian. Klik Buat Ujian Baru untuk menyusun jadwal ujian.</div>'}
      </div>`;

    const genToken = () => Array.from(crypto.getRandomValues(new Uint8Array(3))).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

    const openExamModal = (item = null) => {
      if (!subjects.length) return SmartExam.toast('error', 'Tambahkan mata pelajaran terlebih dahulu.');
      if (isSuperAdmin && !teachers.length) return SmartExam.toast('error', 'Tambahkan minimal satu Guru/Pengawas terlebih dahulu sebelum membuat ujian.');
      SmartExam.openModal(item ? 'Edit Pengaturan Ujian' : 'Buat Ujian Baru', `
        <form id="ex-form" class="stack-form">
          <div class="form-grid">
            <div class="col-span-2"><label class="field-label">Judul Ujian *</label><input name="title" required value="${esc(item?.title || '')}" placeholder="Contoh: PTS Genap Administrasi Infrastruktur Jaringan"></div>
            <div><label class="field-label">Mata Pelajaran *</label><select name="subject_id" required>
              ${subjects.map((s) => `<option value="${s.id}" ${Number(item?.subject_id) === Number(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select></div>
            <div><label class="field-label">Status Ujian</label><select name="status">
              <option value="draft" ${item?.status === 'draft' ? 'selected' : ''}>Draft (Disembunyikan)</option>
              <option value="published" ${item?.status === 'published' ? 'selected' : ''}>Dipublikasikan (Terjadwal)</option>
              <option value="active" ${(!item || item?.status === 'active') ? 'selected' : ''}>Aktif (Bisa Dikerjakan)</option>
              <option value="closed" ${item?.status === 'closed' ? 'selected' : ''}>Ditutup</option>
            </select></div>
            ${isSuperAdmin ? `
              <div class="col-span-2"><label class="field-label">Guru Pengawas / Penanggung Jawab *</label><select name="teacher_id" required>
                ${teachers.map((t) => `<option value="${t.id}" ${Number(item?.teacher_id) === Number(t.id) ? 'selected' : ''}>${esc(t.full_name)}</option>`).join('')}
              </select></div>` : ''}
            <div><label class="field-label">Kelas Target</label><select name="class_id">
              <option value="">Lintas Kelas / Manual</option>
              ${classes.map((c) => `<option value="${c.id}" ${Number(item?.class_id) === Number(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select></div>
            <div><label class="field-label">Jurusan</label><select name="department_id">
              <option value="">Semua Jurusan</option>
              ${departments.map((d) => `<option value="${d.id}" ${Number(item?.department_id) === Number(d.id) ? 'selected' : ''}>${esc(d.code)} - ${esc(d.name)}</option>`).join('')}
            </select></div>
            <div><label class="field-label">Tanggal Ujian</label><input type="date" name="exam_date" value="${esc(item?.exam_date || '')}"></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div><label class="field-label">Jam Mulai</label><input type="time" name="start_time" value="${esc(item?.start_time ? String(item.start_time).slice(0, 5) : '07:30')}"></div>
              <div><label class="field-label">Jam Selesai</label><input type="time" name="end_time" value="${esc(item?.end_time ? String(item.end_time).slice(0, 5) : '09:30')}"></div>
            </div>
            <div><label class="field-label">Durasi (menit) *</label><input type="number" min="5" name="duration_minutes" required value="${Number(item?.duration_minutes || 60)}"></div>
            <div><label class="field-label">Jumlah Soal Ditampilkan *</label><input type="number" min="1" name="question_limit" required value="${Number(item?.question_limit || 20)}"></div>
            <div>
              <label class="field-label">Token Ujian *</label>
              <div class="toolbar-group">
                <input name="exam_token" id="exf-tok" required value="${esc(item?.exam_token || genToken())}" style="flex:1;text-transform:uppercase;font-family:monospace;font-weight:800;">
                <button type="button" class="btn-gold btn-sm" id="exf-gen-tok">Acak Token</button>
              </div>
            </div>
            <div><label class="field-label">KKM / Passing Score</label><input type="number" step="0.5" min="0" max="100" name="passing_score" value="${Number(item?.passing_score || 75)}"></div>
            <div class="col-span-2" style="display:flex;flex-wrap:wrap;gap:14px;padding-top:4px;font-size:12px;">
              <label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" name="shuffle_questions" style="width:auto;" ${(!item || Number(item.shuffle_questions) === 1) ? 'checked' : ''}> Acak Urutan Soal</label>
              <label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" name="shuffle_options" style="width:auto;" ${(!item || Number(item.shuffle_options) === 1) ? 'checked' : ''}> Acak Pilihan Jawaban</label>
              <label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" name="allow_navigation" style="width:auto;" ${(!item || Number(item.allow_navigation) === 1) ? 'checked' : ''}> Izinkan Pindah Nomor</label>
              ${!item ? '<label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" name="auto_enroll_class" style="width:auto;" checked> Otomatis daftarkan siswa kelas target</label>' : ''}
            </div>
            <div class="col-span-2"><label class="field-label">Deskripsi / Instruksi Ujian</label><textarea name="description" rows="2">${esc(item?.description || '')}</textarea></div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
            <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
            <button type="submit" class="btn-primary">Simpan Ujian</button>
          </div>
        </form>`, true);

      document.getElementById('exf-gen-tok').onclick = () => {
        document.getElementById('exf-tok').value = genToken();
      };
      SmartExam.lockForm(document.getElementById('ex-form'), async (e) => {
        const f = e.target;
        const fd = Object.fromEntries(new FormData(f).entries());
        fd.shuffle_questions = f.querySelector('[name="shuffle_questions"]').checked ? 1 : 0;
        fd.shuffle_options = f.querySelector('[name="shuffle_options"]').checked ? 1 : 0;
        fd.allow_navigation = f.querySelector('[name="allow_navigation"]').checked ? 1 : 0;
        if (!item) {
          fd.auto_enroll_class = f.querySelector('[name="auto_enroll_class"]').checked ? 1 : 0;
        }
        if (item) {
          fd.id = item.id;
          await SmartExam.api('/api/teacher.php?action=exam_update', 'POST', fd);
          SmartExam.toast('success', 'Konfigurasi ujian diperbarui.');
        } else {
          await SmartExam.api('/api/teacher.php?action=exam_create', 'POST', fd);
          SmartExam.toast('success', 'Ujian baru berhasil dibuat.');
        }
        SmartExam.closeModal();
        renderExams(root, titleEl, isSuperAdmin);
      });
    };

    document.getElementById('ex-add-btn').onclick = () => openExamModal(null);
    root.querySelectorAll('.ex-edit').forEach((b) => {
      b.onclick = () => openExamModal(exams.find((x) => Number(x.id) === Number(b.dataset.id)));
    });
    root.querySelectorAll('.ex-del').forEach((b) => {
      b.onclick = () => SmartExam.confirm('Hapus Ujian', `Hapus permanen ujian "${b.dataset.name}" beserta seluruh data percobaan?`, async () => {
        await SmartExam.api('/api/teacher.php?action=exam_delete', 'POST', { id: Number(b.dataset.id) });
        SmartExam.toast('success', 'Ujian dihapus.');
        renderExams(root, titleEl, isSuperAdmin);
      });
    });

    // Tautkan Soal dari Bank Soal
    root.querySelectorAll('.ex-q').forEach((b) => {
      b.onclick = async () => {
        try {
          const exam = exams.find((x) => Number(x.id) === Number(b.dataset.id));
          const [asgRes, bankRes] = await Promise.all([
            SmartExam.api(`/api/teacher.php?action=exam_questions_get&exam_id=${exam.id}`),
            SmartExam.api(`/api/teacher.php?action=questions_list&subject_id=${exam.subject_id}`),
          ]);
          const selectedIds = new Set((asgRes.assigned || []).map((q) => Number(q.id)));
          const bank = bankRes.questions || [];
          SmartExam.openModal(`Pilih Soal: ${exam.title}`, `
            <form id="ex-q-form" class="stack-form">
              <div class="toolbar">
                <span style="font-size:12px;color:#475569;">Mapel: <strong>${esc(exam.subject_name)}</strong> · Terpilih: <strong id="exq-cnt">${selectedIds.size}</strong></span>
                <button type="button" class="btn-secondary btn-sm" id="exq-sel-all">Pilih Semua</button>
              </div>
              <div style="max-height:330px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;padding:10px;">
                ${bank.length ? bank.map((q) => `
                  <label style="display:flex;gap:8px;align-items:flex-start;padding:7px 4px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:12px;">
                    <input type="checkbox" name="qids" value="${q.id}" ${selectedIds.has(Number(q.id)) ? 'checked' : ''} style="width:auto;margin-top:2px;">
                    <div>
                      <span class="badge badge-slate">${esc(typeLabel(q.question_type))}</span>
                      <span style="color:#64748b;">Bobot ${Number(q.weight)}</span>
                      <div style="margin-top:2px;color:#0f172a;">${esc(q.question_text)}</div>
                    </div>
                  </label>`).join('') : '<div class="empty-state">Belum ada soal pada mata pelajaran ini di Bank Soal.</div>'}
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
                <button type="submit" class="btn-primary">Simpan Daftar Soal</button>
              </div>
            </form>`, true);

          const updateCnt = () => {
            document.getElementById('exq-cnt').textContent = String(document.querySelectorAll('#ex-q-form input[name="qids"]:checked').length);
          };
          document.querySelectorAll('#ex-q-form input[name="qids"]').forEach((c) => c.addEventListener('change', updateCnt));
          document.getElementById('exq-sel-all').onclick = () => {
            const boxes = document.querySelectorAll('#ex-q-form input[name="qids"]');
            const allChecked = Array.from(boxes).every((c) => c.checked);
            boxes.forEach((c) => { c.checked = !allChecked; });
            updateCnt();
          };
          SmartExam.lockForm(document.getElementById('ex-q-form'), async () => {
            const ids = Array.from(document.querySelectorAll('#ex-q-form input[name="qids"]:checked')).map((c) => Number(c.value));
            const res = await SmartExam.api('/api/teacher.php?action=exam_questions_save', 'POST', { exam_id: exam.id, question_ids: ids });
            SmartExam.toast('success', res.message);
            SmartExam.closeModal();
            renderExams(root, titleEl, isSuperAdmin);
          });
        } catch (err) { SmartExam.toast('error', err.message); }
      };
    });

    // Peserta Ujian
    root.querySelectorAll('.ex-part').forEach((b) => {
      const openParticipants = async () => {
        const exam = exams.find((x) => Number(x.id) === Number(b.dataset.id));
        const pRes = await SmartExam.api(`/api/teacher.php?action=exam_participants_get&exam_id=${exam.id}`);
        SmartExam.openModal(`Peserta Ujian: ${exam.title}`, `
          <div class="grid-2">
            <div>
              <h4 style="margin:0 0 8px;font-size:13px;">Terdaftar (${(pRes.participants || []).length})</h4>
              <div style="max-height:290px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;padding:8px;font-size:12px;">
                ${(pRes.participants || []).length ? pRes.participants.map((p) => `
                  <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid #f1f5f9;">
                    <div><strong>${esc(p.full_name)}</strong> <div style="color:#64748b;">${esc(p.nis)} · ${esc(p.class_name)}</div></div>
                    ${p.attempt_status ? `<span class="badge badge-blue">${esc(p.attempt_status)}</span>` : `<button type="button" class="btn-danger btn-sm exp-rem" data-sid="${p.student_id}">Hapus</button>`}
                  </div>`).join('') : '<div class="empty-state">Belum ada peserta.</div>'}
              </div>
            </div>
            <div>
              <h4 style="margin:0 0 8px;font-size:13px;">Tambahkan Peserta</h4>
              <div class="toolbar-group" style="margin-bottom:8px;">
                <select class="input" id="exp-cls-sel" style="flex:1;">
                  <option value="">-- Pilih Seluruh Kelas --</option>
                  ${classes.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
                </select>
                <button type="button" class="btn-gold btn-sm" id="exp-add-cls">Tambah Kelas</button>
              </div>
              <form id="exp-add-form">
                <div style="max-height:200px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;padding:8px;font-size:12px;margin-bottom:8px;">
                  ${(pRes.availableStudents || []).length ? pRes.availableStudents.map((s) => `
                    <label style="display:flex;gap:6px;align-items:center;padding:3px 0;cursor:pointer;">
                      <input type="checkbox" name="sids" value="${s.student_id}" style="width:auto;">
                      <span><code>${esc(s.nis)}</code> ${esc(s.full_name)} (${esc(s.class_name)})</span>
                    </label>`).join('') : '<span style="color:#64748b;">Semua siswa aktif sudah terdaftar.</span>'}
                </div>
                ${(pRes.availableStudents || []).length ? '<button type="submit" class="btn-primary btn-sm">Tambahkan Siswa Terpilih</button>' : ''}
              </form>
            </div>
          </div>`, true);

        document.getElementById('exp-add-cls').onclick = async () => {
          const cid = Number(document.getElementById('exp-cls-sel').value);
          if (!cid) return SmartExam.toast('error', 'Pilih kelas terlebih dahulu.');
          try {
            const res = await SmartExam.api('/api/teacher.php?action=exam_participants_add', 'POST', { exam_id: exam.id, class_id: cid });
            SmartExam.toast('success', res.message);
            await openParticipants();
          } catch (err) { SmartExam.toast('error', err.message); }
        };
        SmartExam.lockForm(document.getElementById('exp-add-form'), async (e) => {
          const ids = Array.from(e.target.querySelectorAll('input[name="sids"]:checked')).map((el) => Number(el.value));
          if (!ids.length) return SmartExam.toast('error', 'Pilih minimal satu siswa.');
          const res = await SmartExam.api('/api/teacher.php?action=exam_participants_add', 'POST', { exam_id: exam.id, student_ids: ids });
          SmartExam.toast('success', res.message);
          await openParticipants();
        });
        document.querySelectorAll('.exp-rem').forEach((rb) => {
          rb.onclick = async () => {
            try {
              await SmartExam.api('/api/teacher.php?action=exam_participants_remove', 'POST', { exam_id: exam.id, student_id: Number(rb.dataset.sid) });
              SmartExam.toast('success', 'Peserta dihapus.');
              await openParticipants();
            } catch (err) { SmartExam.toast('error', err.message); }
          };
        });
      };
      b.onclick = async () => {
        try {
          await openParticipants();
          renderExams(root, titleEl, isSuperAdmin);
        } catch (err) { SmartExam.toast('error', err.message); }
      };
    });
  }

  // ==================== MONITORING REAL-TIME ====================
  async function renderMonitoring(root, titleEl) {
    titleEl.textContent = 'Monitoring Ujian Real-Time';
    const exRes = await SmartExam.api('/api/teacher.php?action=exams_list');
    const exams = exRes.exams || [];
    if (!exams.length) {
      root.innerHTML = '<div class="card"><div class="empty-state">Belum ada ujian untuk dipantau. Buat ujian terlebih dahulu pada menu Manajemen Ujian.</div></div>';
      return;
    }
    if (!state.monExamId || !exams.some((e) => Number(e.id) === state.monExamId)) {
      const preferred = exams.find((e) => e.status === 'active') || exams[0];
      state.monExamId = Number(preferred.id);
    }

    root.innerHTML = `
      <div class="card">
        <div class="toolbar" style="margin-bottom:0;">
          <div class="toolbar-group">
            <select class="input" id="mon-exam-sel" style="min-width:260px;">
              ${exams.map((e) => `<option value="${e.id}" ${Number(e.id) === state.monExamId ? 'selected' : ''}>${esc(e.title)} (${esc(e.status)})</option>`).join('')}
            </select>
            <input class="input" id="mon-search" style="width:200px;" placeholder="Cari nama / NIS siswa..." value="${esc(state.monSearch)}">
          </div>
          <div class="toolbar-group">
            <span id="mon-poll-info" style="font-size:12px;color:#475569;">Memuat...</span>
            <button class="btn-secondary btn-sm" id="mon-refresh-now">Refresh Sekarang</button>
          </div>
        </div>
      </div>
      <div id="mon-body"></div>`;

    let latestParticipants = [];
    let latestEvents = [];

    const drawSnapshot = () => {
      const bodyEl = document.getElementById('mon-body');
      if (!bodyEl) return;
      const q = state.monSearch.toLowerCase();
      const filtered = latestParticipants.filter((p) => !q || String(p.full_name).toLowerCase().includes(q) || String(p.nis).toLowerCase().includes(q));
      const workingCount = latestParticipants.filter((p) => p.live_status === 'SEDANG MENGERJAKAN').length;
      const finishedCount = latestParticipants.filter((p) => p.live_status === 'SELESAI').length;
      const warnCount = latestParticipants.filter((p) => Number(p.warning_count || 0) > 0).length;

      bodyEl.innerHTML = `
        <div class="stats-grid">
          <div class="card"><div class="stat-label">Total Terdaftar</div><div class="stat-val">${latestParticipants.length}</div></div>
          <div class="card"><div class="stat-label">Sedang Mengerjakan</div><div class="stat-val">${workingCount}</div></div>
          <div class="card"><div class="stat-label">Sudah Selesai</div><div class="stat-val">${finishedCount}</div></div>
          <div class="card"><div class="stat-label">Peserta Dengan Peringatan</div><div class="stat-val" style="color:${warnCount > 0 ? '#dc2626' : '#0f2d6b'};">${warnCount}</div></div>
        </div>
        <div class="card">
          <h3 class="card-title">Status Peserta Langsung</h3>
          ${filtered.length ? `
            <div class="table-wrap"><table class="data-table">
              <thead><tr><th>Peserta</th><th>Status</th><th>Koneksi</th><th>Progres</th><th>Sisa Waktu</th><th>Peringatan</th><th style="text-align:right;">Tindakan Pengawas</th></tr></thead>
              <tbody>${filtered.map((p) => {
                const connBadge = p.connection_display === 'ONLINE' ? 'badge-green' : p.connection_display === 'TERPUTUS' ? 'badge-amber' : 'badge-slate';
                const warnBadge = p.warning_level === 'PEMERIKSAAN' ? 'badge-red' : p.warning_level === 'PERHATIAN' ? 'badge-amber' : 'badge-slate';
                return `
                  <tr>
                    <td><strong>${esc(p.full_name)}</strong><div style="font-size:11px;color:#64748b;">${esc(p.nis)} · ${esc(p.class_name)}</div></td>
                    <td><strong>${esc(p.live_status)}</strong>${p.extra_minutes > 0 ? `<div style="font-size:11px;color:#059669;">+${Number(p.extra_minutes)} menit</div>` : ''}</td>
                    <td><span class="badge ${connBadge}">${esc(p.connection_display)}</span></td>
                    <td>${p.attempt_id ? `${Number(p.answered_questions || 0)} / ${Number(p.total_questions || 0)} soal` : '-'}</td>
                    <td><code class="mon-cd" data-sec="${Number(p.remaining_seconds || 0)}" style="font-weight:700;">${p.attempt_status === 'in_progress' ? formatCountdown(p.remaining_seconds) : '-'}</code></td>
                    <td><span class="badge ${warnBadge}">${Number(p.warning_count || 0)} (${esc(p.warning_level || 'NORMAL')})</span></td>
                    <td style="text-align:right;white-space:nowrap;">
                      ${p.attempt_id && p.attempt_status === 'in_progress' ? `
                        <button class="btn-gold btn-sm mon-extra" data-att="${p.attempt_id}" data-name="${esc(p.full_name)}">+ Waktu</button>
                        <button class="btn-danger btn-sm mon-stop" data-att="${p.attempt_id}" data-name="${esc(p.full_name)}">Hentikan</button>
                      ` : '<span style="font-size:11px;color:#64748b;">-</span>'}
                    </td>
                  </tr>`;
              }).join('')}</tbody>
            </table></div>` : '<div class="empty-state">Tidak ada peserta yang cocok.</div>'}
        </div>
        <div class="card">
          <h3 class="card-title">Log Aktivitas Browser &amp; Keamanan Terkini</h3>
          ${latestEvents.length ? `
            <div class="table-wrap"><table class="data-table">
              <thead><tr><th>Waktu</th><th>Siswa</th><th>Kejadian</th><th>Detail</th><th>Status Tinjauan</th><th style="text-align:right;">Aksi</th></tr></thead>
              <tbody>${latestEvents.map((ev) => `
                <tr>
                  <td style="font-size:11px;">${esc(ev.created_at)}</td>
                  <td><strong>${esc(ev.full_name)}</strong> <span style="font-size:11px;color:#64748b;">(${esc(ev.nis || '-')})</span></td>
                  <td><code>${esc(ev.event_type)}</code></td>
                  <td style="font-size:12px;">${esc(ev.details || '-')}</td>
                  <td><span class="badge ${ev.review_status === 'flagged' ? 'badge-red' : ev.review_status === 'excused' ? 'badge-green' : 'badge-amber'}">${esc(ev.review_status)}</span></td>
                  <td style="text-align:right;"><button class="btn-secondary btn-sm mon-rev" data-id="${ev.id}">Tinjau</button></td>
                </tr>`).join('')}</tbody>
            </table></div>` : '<div class="empty-state">Belum ada peringatan aktivitas browser pada ujian ini.</div>'}
        </div>`;

      bodyEl.querySelectorAll('.mon-extra').forEach((b) => {
        b.onclick = () => {
          SmartExam.openModal(`Tambah Waktu Ujian: ${b.dataset.name}`, `
            <form id="extra-time-form" class="stack-form">
              <label class="field-label">Tambahan Waktu (1–120 menit) *</label>
              <input type="number" name="minutes" min="1" max="120" value="10" required>
              <label class="field-label">Alasan Tambahan Waktu (wajib dicatat di audit log) *</label>
              <textarea name="reason" rows="3" minlength="3" required placeholder="Contoh: Siswa mengalami gangguan listrik / koneksi terputus 10 menit."></textarea>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
                <button type="submit" class="btn-primary">Tambahkan Waktu</button>
              </div>
            </form>`);
          document.getElementById('extra-time-form').onsubmit = async (e) => {
            e.preventDefault();
            const fd = Object.fromEntries(new FormData(e.target).entries());
            fd.attempt_id = Number(b.dataset.att);
            fd.minutes = Number(fd.minutes);
            try {
              const res = await SmartExam.api('/api/monitoring.php?action=extra_time', 'POST', fd);
              SmartExam.toast('success', res.message);
              SmartExam.closeModal();
              pollOnce();
            } catch (err) { SmartExam.toast('error', err.message); }
          };
        };
      });

      bodyEl.querySelectorAll('.mon-stop').forEach((b) => {
        b.onclick = () => {
          SmartExam.openModal(`Hentikan Paksa Ujian: ${b.dataset.name}`, `
            <form id="force-end-form" class="stack-form">
              <div class="alert-error">Tindakan ini akan langsung menutup sesi ujian siswa dan menghitung skor akhir berdasarkan jawaban tersimpan.</div>
              <label class="field-label">Alasan Penghentian (wajib dicatat) *</label>
              <textarea name="reason" rows="3" minlength="3" required placeholder="Contoh: Pelanggaran tata tertib berulang setelah peringatan pengawas."></textarea>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
                <button type="submit" class="btn-danger">Hentikan Ujian Sekarang</button>
              </div>
            </form>`);
          document.getElementById('force-end-form').onsubmit = async (e) => {
            e.preventDefault();
            const reason = new FormData(e.target).get('reason');
            try {
              const res = await SmartExam.api('/api/monitoring.php?action=force_end', 'POST', { attempt_id: Number(b.dataset.att), reason });
              SmartExam.toast('success', res.message);
              SmartExam.closeModal();
              pollOnce();
            } catch (err) { SmartExam.toast('error', err.message); }
          };
        };
      });

      bodyEl.querySelectorAll('.mon-rev').forEach((b) => {
        b.onclick = () => {
          SmartExam.openModal('Tinjau Peringatan Keamanan', `
            <form id="rev-ev-form" class="stack-form">
              <label class="field-label">Keputusan Pengawas</label>
              <select name="review_status">
                <option value="reviewed">Sudah Ditinjau (Reviewed)</option>
                <option value="excused">Dimaklumi / Kendala Teknis (Excused)</option>
                <option value="flagged">Ditandai Pelanggaran (Flagged)</option>
              </select>
              <label class="field-label">Catatan Pengawas</label>
              <textarea name="reviewer_note" rows="3" placeholder="Tambahkan catatan hasil pemeriksaan..."></textarea>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Batal</button>
                <button type="submit" class="btn-primary">Simpan Keputusan</button>
              </div>
            </form>`);
          SmartExam.lockForm(document.getElementById('rev-ev-form'), async (e) => {
            const fd = Object.fromEntries(new FormData(e.target).entries());
            fd.event_id = Number(b.dataset.id);
            await SmartExam.api('/api/monitoring.php?action=review_event', 'POST', fd);
            SmartExam.toast('success', 'Status kejadian diperbarui.');
            SmartExam.closeModal();
            pollOnce();
          });
        };
      });
    };

    const pollOnce = async () => {
      try {
        const m = await SmartExam.api(`/api/monitoring.php?action=poll&exam_id=${state.monExamId}`);
        latestParticipants = m.participants || [];
        latestEvents = m.events || [];
        const info = document.getElementById('mon-poll-info');
        if (info) info.textContent = `Diperbarui: ${new Date().toLocaleTimeString('id-ID')} (interval ${m.pollingIntervalSec || 5} dtk)`;
        drawSnapshot();
        return Number(m.pollingIntervalSec || 5);
      } catch (err) {
        SmartExam.toast('error', err.message);
        return 6;
      }
    };

    const secInterval = await pollOnce();
    pollTimer = setInterval(pollOnce, Math.max(3, secInterval) * 1000);
    tickTimer = setInterval(() => {
      document.querySelectorAll('.mon-cd').forEach((el) => {
        const cur = Number(el.dataset.sec || 0);
        if (cur > 0) {
          el.dataset.sec = String(cur - 1);
          el.textContent = formatCountdown(cur - 1);
        }
      });
    }, 1000);

    document.getElementById('mon-exam-sel').onchange = (e) => {
      state.monExamId = Number(e.target.value);
      renderMonitoring(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    };
    document.getElementById('mon-search').oninput = (e) => {
      state.monSearch = e.target.value;
      drawSnapshot();
    };
    document.getElementById('mon-refresh-now').onclick = pollOnce;
  }

  // ==================== HASIL UJIAN, PENILAIAN ESAI & LAPORAN ====================
  async function renderResults(root, titleEl) {
    titleEl.textContent = 'Hasil Ujian, Penilaian Esai & Laporan';
    const qs = new URLSearchParams();
    if (state.resExamId > 0) qs.set('exam_id', String(state.resExamId));
    if (state.resClassId > 0) qs.set('class_id', String(state.resClassId));
    if (state.resDeptId > 0) qs.set('department_id', String(state.resDeptId));
    if (state.resSubjectId > 0) qs.set('subject_id', String(state.resSubjectId));

    const [resData, exRes, refRes] = await Promise.all([
      SmartExam.api('/api/teacher.php?action=results_list&' + qs.toString()),
      SmartExam.api('/api/teacher.php?action=exams_list'),
      SmartExam.api('/api/teacher.php?action=references'),
    ]);
    const results = resData.results || [];
    const exams = exRes.exams || [];
    const selectedExam = exams.find((e) => Number(e.id) === state.resExamId) || null;
    const meta = SmartExam.paginate(results, state.resPage, 15);
    const avgScore = results.length ? (results.reduce((acc, r) => acc + Number(r.final_score || 0), 0) / results.length).toFixed(1) : '0.0';
    const passCount = results.filter((r) => Number(r.final_score) >= Number(r.passing_score)).length;

    root.innerHTML = `
      <div class="stats-grid">
        <div class="card"><div class="stat-label">Total Peserta Dinilai</div><div class="stat-val">${results.length}</div></div>
        <div class="card"><div class="stat-label">Rata-Rata Nilai</div><div class="stat-val">${avgScore}</div></div>
        <div class="card"><div class="stat-label">Tuntas (≥ KKM)</div><div class="stat-val" style="color:#059669;">${passCount}</div></div>
        <div class="card"><div class="stat-label">Perlu Review Esai</div><div class="stat-val" style="color:#d97706;">${results.filter((r) => r.grading_status === 'pending_essay').length}</div></div>
      </div>
      <div class="card">
        <div class="toolbar no-print">
          <div class="toolbar-group">
            <select class="input" id="r-exam" style="width:200px;">
              <option value="0">Semua Ujian</option>
              ${exams.map((e) => `<option value="${e.id}" ${state.resExamId === Number(e.id) ? 'selected' : ''}>${esc(e.title)}</option>`).join('')}
            </select>
            <select class="input" id="r-class" style="width:140px;">
              <option value="0">Semua Kelas</option>
              ${(refRes.classes || []).map((c) => `<option value="${c.id}" ${state.resClassId === Number(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select>
            <select class="input" id="r-dept" style="width:130px;">
              <option value="0">Semua Jurusan</option>
              ${(refRes.departments || []).map((d) => `<option value="${d.id}" ${state.resDeptId === Number(d.id) ? 'selected' : ''}>${esc(d.code)}</option>`).join('')}
            </select>
            <button class="btn-secondary" id="r-filter-btn">Filter</button>
          </div>
          <div class="toolbar-group">
            ${selectedExam ? `
              <button class="btn-${Number(selectedExam.results_published) === 1 ? 'secondary' : 'success'} btn-sm" id="r-pub-btn">
                ${Number(selectedExam.results_published) === 1 ? 'Tarik Publikasi Nilai' : 'Publikasikan Nilai ke Siswa'}
              </button>` : ''}
            <a class="btn-gold btn-sm" href="${esc(SmartExam.url(`/api/teacher.php?action=report_export&exam_id=${state.resExamId}&class_id=${state.resClassId}`))}">Unduh CSV</a>
            <button class="btn-primary btn-sm" id="r-print-btn">Cetak Laporan</button>
          </div>
        </div>
        ${meta.slice.length ? `
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Siswa &amp; Kelas</th><th>Ujian &amp; Mapel</th><th>Benar / Salah / Kosong</th><th>Objektif / Esai</th><th>Nilai Akhir</th><th>Status</th><th class="no-print" style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${meta.slice.map((r) => {
              const tuntas = Number(r.final_score) >= Number(r.passing_score);
              return `
                <tr>
                  <td><strong>${esc(r.student_name)}</strong><div style="font-size:11px;color:#64748b;">${esc(r.nis)} · ${esc(r.class_name)} (${esc(r.department_code)})</div></td>
                  <td>${esc(r.exam_title)}<div style="font-size:11px;color:#64748b;">${esc(r.subject_name)}</div></td>
                  <td><span style="color:#166534;">${Number(r.correct_count)}</span> / <span style="color:#dc2626;">${Number(r.wrong_count)}</span> / ${Number(r.unanswered_count)}</td>
                  <td>${Number(r.objective_score).toFixed(1)} / ${Number(r.essay_score).toFixed(1)}</td>
                  <td><strong style="font-size:15px;color:${tuntas ? '#059669' : '#dc2626'};">${Number(r.final_score).toFixed(1)}</strong> <span class="badge ${tuntas ? 'badge-green' : 'badge-red'}">${tuntas ? 'TUNTAS' : 'REMEDIAL'}</span></td>
                  <td>
                    <span class="badge ${r.grading_status === 'pending_essay' ? 'badge-amber' : 'badge-green'}">${r.grading_status === 'pending_essay' ? 'Perlu Nilai Esai' : 'Final'}</span>
                    <div style="font-size:11px;color:#64748b;">${Number(r.is_published) === 1 ? 'Dipublikasikan' : 'Belum dipublikasi'}</div>
                  </td>
                  <td class="no-print" style="text-align:right;">
                    <button class="btn-secondary btn-sm r-grade" data-att="${r.attempt_id}" data-name="${esc(r.student_name)}">Periksa &amp; Nilai Esai</button>
                  </td>
                </tr>`;
            }).join('')}</tbody>
          </table></div>
          ${SmartExam.renderPagination(meta)}
        ` : '<div class="empty-state">Belum ada hasil ujian yang terekam.</div>'}
      </div>`;

    document.getElementById('r-filter-btn').onclick = () => {
      state.resExamId = Number(document.getElementById('r-exam').value);
      state.resClassId = Number(document.getElementById('r-class').value);
      state.resDeptId = Number(document.getElementById('r-dept').value);
      state.resPage = 1;
      renderResults(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    };
    root.querySelectorAll('[data-page]').forEach((b) => (b.onclick = () => {
      state.resPage = Number(b.dataset.page);
      renderResults(root, titleEl).catch((err) => SmartExam.toast('error', err.message));
    }));
    document.getElementById('r-print-btn').onclick = () => window.print();
    document.getElementById('r-pub-btn')?.addEventListener('click', async () => {
      try {
        const nextPub = Number(selectedExam.results_published) === 1 ? 0 : 1;
        const res = await SmartExam.api('/api/teacher.php?action=publish_results', 'POST', { exam_id: selectedExam.id, publish: nextPub });
        SmartExam.toast('success', res.message);
        renderResults(root, titleEl);
      } catch (err) { SmartExam.toast('error', err.message); }
    });

    root.querySelectorAll('.r-grade').forEach((b) => {
      b.onclick = async () => {
        try {
          const det = await SmartExam.api(`/api/teacher.php?action=attempt_answers_get&attempt_id=${b.dataset.att}`);
          const essays = (det.answers || []).filter((a) => a.question_type === 'essay');
          SmartExam.openModal(`Lembar Jawaban & Penilaian Esai: ${b.dataset.name}`, `
            <form id="grade-form" class="stack-form">
              <div style="max-height:360px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;">
                ${(det.answers || []).map((a) => {
                  let tblHtml = '';
                  if (a.question_type === 'true_false_table') {
                    let tRows = [];
                    let stuAns = {};
                    try { tRows = a.table_json ? JSON.parse(a.table_json) : []; } catch {}
                    try { stuAns = a.table_answers_json ? JSON.parse(a.table_answers_json) : {}; } catch {}
                    tblHtml = `<div style="margin-top:6px;font-size:12px;">
                      ${tRows.map((tr, idx) => {
                        const sVal = stuAns[String(idx)] || '-';
                        const cVal = String(tr.correct || '').toUpperCase();
                        return `<div style="display:flex;justify-content:space-between;padding:3px 6px;background:#f8fafc;border-bottom:1px solid #e2e8f0;">
                          <span>${idx + 1}. ${esc(tr.statement || '')}</span>
                          <span>Siswa: <strong>${esc(sVal)}</strong> · Kunci: <strong style="color:#166534;">${esc(cVal)}</strong></span>
                        </div>`;
                      }).join('')}
                    </div>`;
                  }
                  return `
                  <div style="border:1px solid #e2e8f0;border-radius:8px;padding:10px;background:${a.question_type === 'essay' ? '#fffbeb' : '#fff'};">
                    <div style="font-size:12px;font-weight:700;margin-bottom:4px;">No. ${Number(a.display_order)} · ${esc(typeLabel(a.question_type))} (Bobot maks: ${Number(a.weight)})</div>
                    <div style="font-size:13px;margin-bottom:6px;">${esc(a.question_text)}</div>
                    ${tblHtml}
                    ${a.question_type === 'essay' ? `
                      <div style="background:#fff;border:1px solid #cbd5e1;border-radius:6px;padding:8px;font-size:13px;margin-bottom:8px;">
                        <strong>Jawaban Siswa:</strong><br>${esc(a.essay_text || '(Tidak dijawab)')}
                      </div>
                      <div class="form-grid">
                        <div><label class="field-label">Skor Esai (0 – ${Number(a.weight)})</label><input type="number" step="0.5" min="0" max="${Number(a.weight)}" class="es-score" data-qid="${a.question_id}" value="${Number(a.score_awarded || 0)}"></div>
                        <div><label class="field-label">Catatan Penilaian</label><input class="es-note" data-qid="${a.question_id}" value="${esc(a.grading_note || '')}" placeholder="Opsional"></div>
                      </div>
                    ` : `
                      <div style="font-size:12px;margin-top:6px;">Status: <span class="badge ${Number(a.is_correct) === 1 ? 'badge-green' : 'badge-red'}">${Number(a.is_correct) === 1 ? 'Benar' : 'Salah / Parsial / Kosong'}</span> · Skor: ${Number(a.score_awarded || 0)}</div>
                    `}
                  </div>`;
                }).join('')}
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                <button type="button" class="btn-secondary" onclick="SmartExam.closeModal()">Tutup</button>
                ${essays.length ? '<button type="submit" class="btn-primary">Simpan Nilai Esai &amp; Hitung Ulang</button>' : ''}
              </div>
            </form>`, true);

          SmartExam.lockForm(document.getElementById('grade-form'), async () => {
            const grades = Array.from(document.querySelectorAll('.es-score')).map((inp) => {
              const qid = Number(inp.dataset.qid);
              const note = document.querySelector(`.es-note[data-qid="${qid}"]`)?.value || '';
              return { question_id: qid, score_awarded: Number(inp.value || 0), grading_note: note };
            });
            const res = await SmartExam.api('/api/teacher.php?action=attempt_grade', 'POST', { attempt_id: Number(b.dataset.att), grades });
            SmartExam.toast('success', res.message);
            SmartExam.closeModal();
            renderResults(root, titleEl);
          });
        } catch (err) { SmartExam.toast('error', err.message); }
      };
    });
  }

  // ==================== PROFIL GURU ====================
  async function renderProfile(root, titleEl) {
    titleEl.textContent = 'Profil Guru & Pengawas';
    const d = await SmartExam.api('/api/teacher.php?action=profile_get');
    const u = d.user || {};
    root.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">Profil &amp; Keamanan Akun</h3>
          <form id="tp-form" class="stack-form">
            <label class="field-label">Username</label><input disabled value="${esc(u.username || '')}">
            <label class="field-label">Nama Lengkap *</label><input name="full_name" required value="${esc(u.full_name || '')}">
            <label class="field-label">Email</label><input type="email" name="email" value="${esc(u.email || '')}">
            <hr style="border:none;border-top:1px solid #e2e8f0;margin:8px 0;">
            <label class="field-label">Password Saat Ini (isi jika ingin mengganti password)</label><input type="password" name="current_password">
            <label class="field-label">Password Baru (min. 6 karakter)</label><input type="password" name="new_password" minlength="6">
            <button type="submit" class="btn-primary" style="margin-top:6px;">Simpan Perubahan</button>
          </form>
        </div>
        <div class="card">
          <h3 class="card-title">Sesi Login &amp; Keluar</h3>
          <p style="font-size:13px;color:#475569;margin-top:0;">
            Pastikan Anda keluar dari sistem setelah selesai mengelola soal, memantau ujian, atau menilai hasil siswa agar akun tidak disalahgunakan di perangkat bersama.
          </p>
          <div style="margin-top:16px;">
            <button type="button" class="btn-danger" id="tp-logout-btn">Logout dari SMART EXAM</button>
          </div>
        </div>
      </div>`;
    document.getElementById('tp-logout-btn')?.addEventListener('click', () => SmartExam.confirmLogout());
    SmartExam.lockForm(document.getElementById('tp-form'), async (e) => {
      const res = await SmartExam.api('/api/teacher.php?action=profile_update', 'POST', Object.fromEntries(new FormData(e.target).entries()));
      SmartExam.toast('success', res.message);
      renderProfile(root, titleEl);
    });
  }

  return { renderTab, stopPolling };
})();
