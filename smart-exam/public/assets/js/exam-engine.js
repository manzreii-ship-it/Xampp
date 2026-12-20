(function () {
  const root = document.getElementById('exam-workspace');
  if (!root) return;
  const esc = (s) => SmartExam.escapeHtml(s);
  const attemptId = Number(root.dataset.attemptId);

  let state = {
    attempt: null,
    questions: [],
    currentIdx: 0,
    remaining: 0,
    saving: false,
    submitting: false,
    lastSavedAt: '-',
    networkOnline: navigator.onLine,
  };
  let countdownTimer = null;
  let heartbeatTimer = null;
  let essayDebounce = null;

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function isAnswered(q) {
    if (q.question_type === 'essay') {
      return String(q.essay_text || '').trim() !== '';
    }
    if (q.question_type === 'true_false_table') {
      const rows = Array.isArray(q.table_rows) ? q.table_rows : [];
      if (!rows.length) return false;
      const ans = q.table_answers && typeof q.table_answers === 'object' ? q.table_answers : {};
      return rows.every((r, idx) => {
        const k = String(r.index ?? idx);
        return ans[k] === 'BENAR' || ans[k] === 'SALAH';
      });
    }
    return Array.isArray(q.selected_option_ids) && q.selected_option_ids.length > 0;
  }

  function updateSaveStatus(text, isErr = false) {
    const el = document.getElementById('exam-save-status');
    if (el) {
      el.textContent = text;
      el.style.color = isErr ? '#dc2626' : '#059669';
    }
  }

  async function init() {
    if (!attemptId) {
      root.innerHTML = `<div class="card"><p>ID percobaan ujian tidak valid.</p><a class="btn-primary" href="${esc(SmartExam.url('/modules/siswa/index.php'))}">Kembali ke Portal Siswa</a></div>`;
      return;
    }
    try {
      const data = await SmartExam.api(`/api/student.php?action=attempt_data&attempt_id=${attemptId}`);
      state.attempt = data.attempt;
      state.questions = data.questions || [];
      state.remaining = Number(data.remaining_seconds || 0);
      render();
      startTimers();
      attachAntiCheat();
    } catch (err) {
      root.innerHTML = `
        <div class="error-panel">
          <h3>Gagal Memuat Ruang Ujian</h3>
          <p>${esc(err.message)}</p>
          <div class="toolbar-group">
            <button type="button" class="btn-primary" id="exam-retry-btn">Coba Lagi</button>
            <a class="btn-secondary" href="${esc(SmartExam.url('/modules/siswa/index.php'))}">Kembali ke Portal Siswa</a>
          </div>
        </div>`;
      document.getElementById('exam-retry-btn')?.addEventListener('click', init);
    }
  }

  function stopTimers() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  }

  function startTimers() {
    countdownTimer = setInterval(() => {
      state.remaining = Math.max(0, state.remaining - 1);
      const timerEl = document.getElementById('exam-timer');
      if (timerEl) {
        timerEl.textContent = formatTime(state.remaining);
        timerEl.style.color = state.remaining <= 300 ? '#dc2626' : '#0f2d6b';
      }
      if (state.remaining <= 0 && !state.submitting) {
        executeSubmit(true);
      }
    }, 1000);

    heartbeatTimer = setInterval(async () => {
      if (state.submitting) return;
      try {
        const hb = await SmartExam.api('/api/student.php?action=heartbeat', 'POST', { attempt_id: attemptId });
        if (hb.status && hb.status !== 'in_progress') {
          stopTimers();
          SmartExam.toast('info', 'Sesi ujian Anda telah diakhiri oleh sistem atau pengawas.');
          setTimeout(() => { window.location.href = SmartExam.url('/modules/siswa/index.php'); }, 1200);
          return;
        }
        if (typeof hb.remaining_seconds === 'number') {
          state.remaining = Number(hb.remaining_seconds);
        }
      } catch {
        // Retry on next heartbeat tick
      }
    }, 15000);
  }

  function attachAntiCheat() {
    const sendSec = (type, cat, details) => {
      if (state.submitting) return;
      SmartExam.api('/api/student.php?action=security_event', 'POST', {
        attempt_id: attemptId, event_type: type, category: cat, details,
      }).then((res) => {
        if (cat === 'security' && res.warning_count > 0) {
          SmartExam.toast('info', `Peringatan aktivitas (${res.warning_count}): Tetap berada di halaman ujian.`);
        }
      }).catch(() => {});
    };

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) sendSec('TAB_SWITCH', 'security', 'Siswa berpindah tab atau meminimalkan browser');
    });
    window.addEventListener('blur', () => {
      sendSec('WINDOW_BLUR', 'security', 'Jendela ujian kehilangan fokus');
    });
    window.addEventListener('offline', () => {
      state.networkOnline = false;
      updateSaveStatus('Koneksi terputus (menunggu jaringan)', true);
      sendSec('NETWORK_OFFLINE', 'network', 'Koneksi internet terputus');
    });
    window.addEventListener('online', () => {
      state.networkOnline = true;
      updateSaveStatus('Tersambung kembali');
      sendSec('NETWORK_ONLINE', 'network', 'Koneksi tersambung kembali');
    });
  }

  async function saveAnswer(q, payloadExtra) {
    updateSaveStatus('Menyimpan...');
    try {
      const res = await SmartExam.api('/api/student.php?action=autosave', 'POST', {
        attempt_id: attemptId,
        session_token: state.attempt?.session_token || '',
        question_id: q.question_id,
        ...payloadExtra,
      });
      state.lastSavedAt = res.saved_at || new Date().toLocaleTimeString('id-ID');
      updateSaveStatus(`Tersimpan ${state.lastSavedAt}`);
      if (typeof res.remaining_seconds === 'number') {
        state.remaining = Number(res.remaining_seconds);
      }
      refreshGridBadges();
    } catch (err) {
      updateSaveStatus('Gagal menyimpan: ' + err.message, true);
    }
  }

  function refreshGridBadges() {
    document.querySelectorAll('.q-num-btn').forEach((btn) => {
      const idx = Number(btn.dataset.idx);
      const item = state.questions[idx];
      if (!item) return;
      btn.className = 'q-num-btn'
        + (item.is_flagged ? ' flagged' : (isAnswered(item) ? ' answered' : ''))
        + (idx === state.currentIdx ? ' current' : '');
    });
    const ansCnt = state.questions.filter(isAnswered).length;
    const cntEl = document.getElementById('q-answered-count');
    if (cntEl) cntEl.textContent = `${ansCnt} / ${state.questions.length} terjawab`;
  }

  function renderCompletion(res, auto) {
    const r = res?.result || {};
    const isPendingEssay = r.grading_status === 'pending_essay';
    const ansCnt = state.questions.filter(isAnswered).length;
    root.innerHTML = `
      <div class="card" style="max-width:680px;margin:20px auto;border-top:4px solid #059669;">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
          <span class="badge badge-green">UJIAN SELESAI</span>
          <span style="font-size:12px;color:#64748b;">${auto ? 'Dikumpulkan otomatis karena waktu habis' : 'Dikumpulkan oleh peserta'}</span>
        </div>
        <h2 style="margin:0 0 6px;color:#0f2d6b;font-size:21px;">Ujian Berhasil Diselesaikan</h2>
        <p style="margin:0 0 16px;font-size:13px;color:#475569;">
          Jawaban Anda untuk <strong>${esc(state.attempt?.exam_title || 'Ujian')}</strong> telah tersimpan di database server dan dicatat oleh sistem.
        </p>
        <div class="stats-grid" style="margin-bottom:16px;">
          <div class="card" style="margin:0;"><div class="stat-label">Soal Terjawab</div><div class="stat-val">${ansCnt} / ${state.questions.length}</div></div>
          <div class="card" style="margin:0;"><div class="stat-label">Status Penilaian</div><div style="font-size:15px;font-weight:800;margin-top:8px;color:${isPendingEssay ? '#d97706' : '#059669'};">${isPendingEssay ? 'Menunggu Nilai Esai' : 'Penilaian Otomatis Selesai'}</div></div>
        </div>
        <div class="alert-info">
          ${isPendingEssay
            ? 'Soal pilihan ganda/objektif sudah dinilai otomatis. Soal esai akan dinilai oleh Guru dan nilai akhir tampil setelah dipublikasikan.'
            : 'Jawaban objektif telah dinilai otomatis oleh sistem. Nilai dapat dilihat di menu Hasil & Nilai setelah Guru mempublikasikan hasil.'}
        </div>
        <div class="toolbar-group" style="margin-top:16px;">
          <a class="btn-primary" href="${esc(SmartExam.url('/modules/siswa/index.php'))}">Kembali ke Portal Siswa</a>
          <button type="button" class="btn-danger" id="post-exam-logout-btn">Logout Sekarang</button>
        </div>
      </div>`;
    document.getElementById('post-exam-logout-btn')?.addEventListener('click', () => SmartExam.confirmLogout());
  }

  async function executeSubmit(auto = false) {
    if (state.submitting) return;
    state.submitting = true;
    stopTimers();
    if (essayDebounce) {
      clearTimeout(essayDebounce);
      essayDebounce = null;
    }
    try {
      const curQ = state.questions[state.currentIdx];
      const essayEl = document.getElementById('essay-input');
      if (curQ && curQ.question_type === 'essay' && essayEl) {
        curQ.essay_text = essayEl.value;
        await SmartExam.api('/api/student.php?action=autosave', 'POST', {
          attempt_id: attemptId,
          session_token: state.attempt?.session_token || '',
          question_id: curQ.question_id,
          essay_text: curQ.essay_text,
          is_flagged: Boolean(curQ.is_flagged),
        }).catch(() => {});
      }
      const res = await SmartExam.api('/api/student.php?action=submit', 'POST', { attempt_id: attemptId, auto });
      SmartExam.toast('success', auto ? 'Waktu habis, ujian dikumpulkan otomatis.' : 'Ujian berhasil dikumpulkan.');
      renderCompletion(res, auto);
    } catch (err) {
      state.submitting = false;
      SmartExam.toast('error', err.message);
    }
  }

  function requestSubmit(auto = false) {
    if (auto) return executeSubmit(true);
    const unanswered = state.questions.length - state.questions.filter(isAnswered).length;
    const msg = unanswered > 0
      ? `Masih ada ${unanswered} soal (atau baris Tabel Benar/Salah) yang belum dijawab lengkap. Apakah Anda yakin ingin mengumpulkan ujian sekarang? Jawaban tidak dapat diubah lagi.`
      : 'Semua soal telah terjawab. Kumpulkan ujian sekarang? Jawaban tidak dapat diubah setelah dikumpulkan.';
    SmartExam.confirm('Konfirmasi Pengumpulan Ujian', msg, () => executeSubmit(false), false);
  }

  function renderTableHtml(tableData) {
    if (!tableData || !Array.isArray(tableData) || !tableData.length) return '';
    return `<div class="table-wrap" style="margin:10px 0;"><table class="data-table">
      <tbody>${tableData.map((row) => `<tr>${(Array.isArray(row) ? row : [row]).map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

  function render() {
    const q = state.questions[state.currentIdx];
    if (!q) {
      root.innerHTML = `<div class="card"><div class="alert-error">Tidak ada soal dalam paket ujian ini. Hubungi pengawas.</div><a class="btn-primary" href="${esc(SmartExam.url('/modules/siswa/index.php'))}">Kembali</a></div>`;
      return;
    }

    const allowNav = Boolean(state.attempt?.allow_navigation);
    const selected = Array.isArray(q.selected_option_ids) ? q.selected_option_ids.map(Number) : [];
    const mediaHtml = q.media_url ? `<div style="margin:10px 0;"><img src="${esc(SmartExam.url('/' + String(q.media_url).replace(/^\/+/, '')))}" alt="Lampiran Soal" style="max-width:100%;max-height:320px;object-fit:contain;border-radius:8px;border:1px solid #e2e8f0;background:#fff;"></div>` : '';
    const formulaHtml = q.math_formula ? `<div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:8px 12px;margin:8px 0;font-family:monospace;font-size:14px;color:#0f2d6b;">${esc(q.math_formula)}</div>` : '';
    const tableHtml = q.question_type !== 'true_false_table' ? renderTableHtml(q.table_json) : '';

    const typeBadgeMap = {
      multiple_choice: 'Pilihan Ganda',
      complex_multiple_choice: 'PG Kompleks (Pilih > 1)',
      true_false: 'Benar / Salah',
      true_false_table: 'Tabel Benar / Salah',
      essay: 'Esai / Uraian',
    };

    let optionsHtml = '';
    if (q.question_type === 'essay') {
      optionsHtml = `
        <label class="field-label">Jawaban Esai Anda (tersimpan otomatis saat mengetik):</label>
        <textarea id="essay-input" rows="6" style="width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:14px;" placeholder="Ketik jawaban uraian Anda di sini...">${esc(q.essay_text || '')}</textarea>`;
    } else if (q.question_type === 'true_false_table') {
      const tRows = Array.isArray(q.table_rows) ? q.table_rows : [];
      if (!q.table_answers || typeof q.table_answers !== 'object' || Array.isArray(q.table_answers)) {
        q.table_answers = {};
      }
      optionsHtml = `
        <div style="font-size:12px;color:#475569;margin-bottom:8px;">Pilih <strong>BENAR</strong> atau <strong>SALAH</strong> untuk setiap pernyataan di bawah ini (semua baris wajib diisi):</div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:48px;text-align:center;">No</th>
                <th>Pernyataan</th>
                <th style="width:110px;text-align:center;">BENAR</th>
                <th style="width:110px;text-align:center;">SALAH</th>
              </tr>
            </thead>
            <tbody>
              ${tRows.map((tr, rIdx) => {
                const k = String(tr.index ?? rIdx);
                const val = q.table_answers[k] || '';
                return `
                  <tr data-tf-row="${esc(k)}">
                    <td style="text-align:center;font-weight:700;">${rIdx + 1}</td>
                    <td>${esc(tr.statement)}</td>
                    <td style="text-align:center;background:${val === 'BENAR' ? '#dcfce7' : 'transparent'};">
                      <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-weight:600;color:#166534;">
                        <input type="radio" class="tf-table-radio" name="tf_row_${esc(k)}" data-row-key="${esc(k)}" value="BENAR" ${val === 'BENAR' ? 'checked' : ''} style="width:auto;">
                        <span>Benar</span>
                      </label>
                    </td>
                    <td style="text-align:center;background:${val === 'SALAH' ? '#fee2e2' : 'transparent'};">
                      <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-weight:600;color:#991b1b;">
                        <input type="radio" class="tf-table-radio" name="tf_row_${esc(k)}" data-row-key="${esc(k)}" value="SALAH" ${val === 'SALAH' ? 'checked' : ''} style="width:auto;">
                        <span>Salah</span>
                      </label>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`;
    } else {
      const inputType = q.question_type === 'complex_multiple_choice' ? 'checkbox' : 'radio';
      optionsHtml = (q.options || []).map((o) => {
        const optMedia = o.media_url
          ? `<div style="margin-top:6px;"><img src="${esc(SmartExam.url('/' + String(o.media_url).replace(/^\/+/, '')))}" alt="Gambar Opsi ${esc(o.label)}" style="max-width:240px;max-height:110px;object-fit:contain;border-radius:6px;border:1px solid #cbd5e1;background:#fff;"></div>`
          : '';
        return `
          <label style="display:flex;gap:10px;align-items:flex-start;padding:12px;border:1px solid ${selected.includes(Number(o.id)) ? '#0f2d6b' : '#e2e8f0'};background:${selected.includes(Number(o.id)) ? '#eff6ff' : '#fff'};border-radius:10px;margin-bottom:8px;cursor:pointer;">
            <input type="${inputType}" name="ans_opt" value="${o.id}" ${selected.includes(Number(o.id)) ? 'checked' : ''} style="margin-top:3px;width:auto;">
            <div style="flex:1;">
              <div><strong>${esc(o.label)}.</strong> <span>${esc(o.text)}</span></div>
              ${optMedia}
            </div>
          </label>`;
      }).join('');
    }

    root.innerHTML = `
      <div class="card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div>
          <strong style="font-size:15px;">${esc(state.attempt.exam_title)}</strong>
          <div style="font-size:12px;color:#64748b;">${esc(state.attempt.subject_name)} · Pengawas: ${esc(state.attempt.teacher_name)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;">
          <span id="exam-save-status" style="font-size:12px;font-weight:600;color:#059669;">${state.lastSavedAt !== '-' ? `Tersimpan ${esc(state.lastSavedAt)}` : 'Autosave aktif'}</span>
          <div style="text-align:right;">
            <div style="font-size:10px;color:#64748b;text-transform:uppercase;">Sisa Waktu</div>
            <div id="exam-timer" style="font-family:monospace;font-weight:800;font-size:20px;color:${state.remaining <= 300 ? '#dc2626' : '#0f2d6b'};">${formatTime(state.remaining)}</div>
          </div>
        </div>
      </div>

      <div class="exam-grid">
        <div class="card">
          <div class="toolbar" style="border-bottom:1px solid #f1f5f9;padding-bottom:10px;">
            <div>
              <strong>Soal No. ${Number(q.display_order)}</strong> dari ${state.questions.length}
              <span class="badge badge-blue" style="margin-left:6px;">${esc(typeBadgeMap[q.question_type] || q.question_type)}</span>
            </div>
            <button type="button" class="btn-${q.is_flagged ? 'gold' : 'secondary'} btn-sm" id="btn-flag">
              ${q.is_flagged ? 'Ditandai Ragu-Ragu' : 'Tandai Ragu-Ragu'}
            </button>
          </div>
          <div style="font-size:15px;line-height:1.65;white-space:pre-line;margin-bottom:10px;">${esc(q.question_text)}</div>
          ${formulaHtml}
          ${mediaHtml}
          ${tableHtml}
          <div id="options-box" style="margin-top:14px;">${optionsHtml}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:20px;padding-top:12px;border-top:1px solid #f1f5f9;">
            <button type="button" class="btn-secondary" id="btn-prev" ${(!allowNav || state.currentIdx === 0) ? 'disabled' : ''}>Sebelumnya</button>
            <div style="display:flex;gap:8px;">
              ${state.currentIdx < state.questions.length - 1
                ? '<button type="button" class="btn-primary" id="btn-next">Soal Berikutnya</button>'
                : ''}
              <button type="button" class="btn-success" id="btn-submit">Kumpulkan Ujian</button>
            </div>
          </div>
        </div>

        <aside class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <strong style="font-size:13px;">Navigasi Soal</strong>
            <span id="q-answered-count" style="font-size:11px;color:#64748b;">${state.questions.filter(isAnswered).length} / ${state.questions.length} terjawab</span>
          </div>
          <div class="q-nav-grid">
            ${state.questions.map((item, idx) => `
              <button type="button" class="q-num-btn ${item.is_flagged ? 'flagged' : (isAnswered(item) ? 'answered' : '')} ${idx === state.currentIdx ? 'current' : ''}" data-idx="${idx}" ${!allowNav && idx !== state.currentIdx ? 'disabled' : ''}>
                ${Number(item.display_order)}
              </button>`).join('')}
          </div>
          <div style="margin-top:12px;font-size:11px;color:#64748b;display:flex;flex-direction:column;gap:4px;">
            <div><span class="badge badge-green">Hijau</span> Sudah dijawab</div>
            <div><span class="badge badge-amber">Kuning</span> Ragu-ragu</div>
            <div><span class="badge badge-slate">Putih</span> Belum dijawab</div>
          </div>
          <button type="button" class="btn-success" id="btn-submit-side" style="width:100%;margin-top:14px;">Selesai &amp; Kumpulkan</button>
        </aside>
      </div>`;

    if (q.question_type === 'true_false_table') {
      document.querySelectorAll('.tf-table-radio').forEach((inp) => {
        inp.addEventListener('change', () => {
          const rk = inp.dataset.rowKey;
          if (!q.table_answers || typeof q.table_answers !== 'object' || Array.isArray(q.table_answers)) {
            q.table_answers = {};
          }
          q.table_answers[rk] = inp.value;
          const rowEl = inp.closest('tr');
          if (rowEl) {
            const tds = rowEl.querySelectorAll('td');
            if (tds[2]) tds[2].style.background = inp.value === 'BENAR' ? '#dcfce7' : 'transparent';
            if (tds[3]) tds[3].style.background = inp.value === 'SALAH' ? '#fee2e2' : 'transparent';
          }
          refreshGridBadges();
          saveAnswer(q, { table_answers: q.table_answers, is_flagged: Boolean(q.is_flagged) });
        });
      });
    } else if (q.question_type !== 'essay') {
      document.querySelectorAll('#options-box input').forEach((inp) => {
        inp.addEventListener('change', () => {
          const checked = Array.from(document.querySelectorAll('#options-box input:checked')).map((el) => Number(el.value));
          q.selected_option_ids = checked;
          saveAnswer(q, { selected_option_ids: checked, is_flagged: Boolean(q.is_flagged) });
          render();
        });
      });
    }

    const essayEl = document.getElementById('essay-input');
    if (essayEl) {
      essayEl.addEventListener('input', () => {
        q.essay_text = essayEl.value;
        refreshGridBadges();
        clearTimeout(essayDebounce);
        essayDebounce = setTimeout(() => {
          saveAnswer(q, { essay_text: essayEl.value, is_flagged: Boolean(q.is_flagged) });
        }, 700);
      });
      essayEl.addEventListener('blur', () => {
        clearTimeout(essayDebounce);
        q.essay_text = essayEl.value;
        saveAnswer(q, { essay_text: essayEl.value, is_flagged: Boolean(q.is_flagged) });
      });
    }

    document.getElementById('btn-flag').onclick = () => {
      q.is_flagged = !q.is_flagged;
      saveAnswer(q, { is_flagged: q.is_flagged });
      render();
    };

    document.querySelectorAll('.q-num-btn').forEach((b) => {
      b.onclick = () => {
        if (!allowNav) return;
        state.currentIdx = Number(b.dataset.idx);
        render();
      };
    });

    document.getElementById('btn-prev')?.addEventListener('click', () => {
      if (allowNav && state.currentIdx > 0) { state.currentIdx--; render(); }
    });
    document.getElementById('btn-next')?.addEventListener('click', () => {
      if (state.currentIdx < state.questions.length - 1) { state.currentIdx++; render(); }
    });
    document.getElementById('btn-submit')?.addEventListener('click', () => requestSubmit(false));
    document.getElementById('btn-submit-side')?.addEventListener('click', () => requestSubmit(false));
  }

  init();
})();
