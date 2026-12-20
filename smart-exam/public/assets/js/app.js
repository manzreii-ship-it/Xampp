window.SmartExam = {
  csrfToken: document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
  basePath: document.querySelector('meta[name="base-path"]')?.getAttribute('content') || '',

  url(path) {
    const clean = '/' + String(path || '').replace(/^\/+/, '');
    return (this.basePath || '') + clean;
  },

  handleUnauthorized() {
    this.toast('error', 'Sesi login telah berakhir. Mengarahkan ke halaman login...');
    setTimeout(() => {
      window.location.href = this.url('/login.php');
    }, 900);
  },

  async api(url, method = 'GET', body = null, timeoutMs = 15000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const opts = {
      method,
      credentials: 'same-origin',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': this.csrfToken,
        'X-Requested-With': 'XMLHttpRequest',
      },
    };
    if (body !== null && method !== 'GET') {
      opts.body = JSON.stringify(body);
    }
    try {
      const res = await fetch(this.url(url), opts);
      if (res.redirected && res.url && res.url.includes('login.php')) {
        this.handleUnauthorized();
        const err = new Error('Sesi berakhir. Silakan login kembali.');
        err.status = 401;
        throw err;
      }
      const text = await res.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        const err = new Error('Respons server tidak valid: ' + text.replace(/<[^>]+>/g, ' ').trim().slice(0, 140));
        err.status = res.status;
        throw err;
      }
      if (!res.ok) {
        if (res.status === 401) {
          this.handleUnauthorized();
        }
        const err = new Error(data.error || `Terjadi kesalahan server (HTTP ${res.status}).`);
        err.status = res.status;
        throw err;
      }
      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        const timeoutErr = new Error('Permintaan ke server melebihi batas waktu (timeout). Silakan coba lagi.');
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  async apiUpload(url, formData, timeoutMs = 30000) {
    formData.append('csrf_token', this.csrfToken);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(this.url(url), {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: {
          'X-CSRF-Token': this.csrfToken,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: formData,
      });
      const text = await res.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new Error('Respons upload tidak valid.');
      }
      if (!res.ok) {
        if (res.status === 401) {
          this.handleUnauthorized();
        }
        const err = new Error(data.error || 'Gagal mengunggah file.');
        err.status = res.status;
        throw err;
      }
      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('Proses unggah file melebihi batas waktu. Coba lagi.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  toast(type, message) {
    let stack = document.getElementById('se-toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'se-toast-stack';
      stack.className = 'toast-stack';
      document.body.appendChild(stack);
    }
    const item = document.createElement('div');
    item.className = `toast-item toast-${type === 'error' ? 'error' : type === 'info' ? 'info' : 'success'}`;
    item.innerHTML = `<span>${this.escapeHtml(message)}</span><button type="button" style="border:none;background:transparent;cursor:pointer;font-weight:700;">&times;</button>`;
    item.querySelector('button').onclick = () => item.remove();
    stack.appendChild(item);
    setTimeout(() => item.remove(), 4500);
  },

  ensureModal() {
    let overlay = document.getElementById('se-modal-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'se-modal-overlay';
      overlay.className = 'modal-overlay';
      overlay.innerHTML = `
        <div class="modal-box" id="se-modal-box">
          <div class="modal-head">
            <h3 id="se-modal-title"></h3>
            <button type="button" class="modal-close" id="se-modal-close">&times;</button>
          </div>
          <div class="modal-body" id="se-modal-body"></div>
        </div>`;
      document.body.appendChild(overlay);
      overlay.querySelector('#se-modal-close').onclick = () => this.closeModal();
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) this.closeModal();
      });
    }
    return overlay;
  },

  openModal(title, bodyHtml, large = false) {
    const overlay = this.ensureModal();
    const box = document.getElementById('se-modal-box');
    box.className = large ? 'modal-box modal-lg' : 'modal-box';
    document.getElementById('se-modal-title').textContent = title;
    document.getElementById('se-modal-body').innerHTML = bodyHtml;
    overlay.classList.add('open');
  },

  closeModal() {
    document.getElementById('se-modal-overlay')?.classList.remove('open');
  },

  confirmLogout() {
    this.confirm(
      'Konfirmasi Logout',
      'Apakah Anda yakin ingin keluar dari sesi SMART EXAM sekarang?',
      async () => {
        window.location.href = this.url('/logout.php');
      },
      true,
      'Ya, Logout'
    );
  },

  confirm(title, message, onConfirm, danger = true, confirmLabel = null) {
    const label = confirmLabel || (danger ? 'Hapus' : 'Konfirmasi');
    this.openModal(
      title,
      `<p style="font-size:13px;color:#334155;margin:0 0 18px;">${this.escapeHtml(message)}</p>
       <div style="display:flex;justify-content:flex-end;gap:8px;">
         <button type="button" class="btn-secondary" id="se-conf-cancel">Batal</button>
         <button type="button" class="${danger ? 'btn-danger' : 'btn-primary'}" id="se-conf-ok">${this.escapeHtml(label)}</button>
       </div>`
    );
    document.getElementById('se-conf-cancel').onclick = () => this.closeModal();
    document.getElementById('se-conf-ok').onclick = async () => {
      const btn = document.getElementById('se-conf-ok');
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        await onConfirm();
        this.closeModal();
      } catch (err) {
        this.toast('error', err.message);
        btn.disabled = false;
      }
    };
  },

  lockForm(formEl, asyncHandler) {
    if (!formEl) return;
    formEl.onsubmit = async (e) => {
      e.preventDefault();
      if (formEl.dataset.submitting === '1') return;
      formEl.dataset.submitting = '1';
      const btns = Array.from(formEl.querySelectorAll('button[type="submit"]'));
      btns.forEach((b) => { b.disabled = true; });
      try {
        await asyncHandler(e);
      } catch (err) {
        this.toast('error', err.message || 'Terjadi kesalahan.');
      } finally {
        formEl.dataset.submitting = '0';
        btns.forEach((b) => { b.disabled = false; });
      }
    };
  },

  paginate(items, page, pageSize = 10) {
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const slice = items.slice((safePage - 1) * pageSize, safePage * pageSize);
    return { slice, page: safePage, totalPages, total, pageSize };
  },

  renderPagination(meta) {
    if (!meta || meta.total <= meta.pageSize) return '';
    const start = (meta.page - 1) * meta.pageSize + 1;
    const end = Math.min(meta.page * meta.pageSize, meta.total);
    return `
      <div class="pagination-bar">
        <span>Menampilkan ${start}–${end} dari ${meta.total} data</span>
        <div class="toolbar-group">
          <button type="button" class="btn-secondary btn-sm" data-page="${meta.page - 1}" ${meta.page <= 1 ? 'disabled' : ''}>Sebelumnya</button>
          <span>Hal ${meta.page} / ${meta.totalPages}</span>
          <button type="button" class="btn-secondary btn-sm" data-page="${meta.page + 1}" ${meta.page >= meta.totalPages ? 'disabled' : ''}>Berikutnya</button>
        </div>
      </div>`;
  },

  renderServerPagination(pagination) {
    if (!pagination) return '';
    const total = Number(pagination.total || 0);
    const perPage = Number(pagination.per_page || 10);
    const page = Number(pagination.page || 1);
    const totalPages = Math.max(1, Number(pagination.total_pages || 1));
    if (total === 0) return '';
    const start = (page - 1) * perPage + 1;
    const end = Math.min(page * perPage, total);
    if (totalPages <= 1) {
      return `<div class="pagination-bar"><span>Menampilkan ${start}–${end} dari ${total} data</span></div>`;
    }
    return `
      <div class="pagination-bar">
        <span>Menampilkan ${start}–${end} dari ${total} data</span>
        <div class="toolbar-group">
          <button type="button" class="btn-secondary btn-sm" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Sebelumnya</button>
          <span>Hal ${page} / ${totalPages}</span>
          <button type="button" class="btn-secondary btn-sm" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Berikutnya</button>
        </div>
      </div>`;
  },

  parseCsv(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!clean) return [];
    const lines = clean.split(/\r?\n/).filter((l) => l.trim() !== '');
    if (lines.length < 2) return [];
    const first = lines[0];
    const delim = first.includes('\t') ? '\t' : (first.split(';').length > first.split(',').length ? ';' : ',');
    const splitLine = (line) => {
      const cells = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
          else { inQuotes = !inQuotes; }
        } else if (ch === delim && !inQuotes) {
          cells.push(cur.trim()); cur = '';
        } else {
          cur += ch;
        }
      }
      cells.push(cur.trim());
      return cells;
    };
    const headers = splitLine(lines[0]).map((h) => h.toLowerCase());
    return lines.slice(1).map((l) => {
      const vals = splitLine(l);
      const obj = {};
      headers.forEach((h, i) => { obj[h] = vals[i] ?? ''; });
      return obj;
    });
  },

  initSidebar() {
    const sidebar = document.querySelector('.sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const toggleBtn = document.getElementById('sidebar-toggle-btn') || document.getElementById('mobile-menu-btn');
    const closeBtn = document.getElementById('sidebar-close-btn');

    const close = () => {
      sidebar?.classList.remove('open');
      backdrop?.classList.remove('open');
    };

    const syncAccordionState = (activeGroup) => {
      document.querySelectorAll('#admin-nav .nav-group, .sidebar-nav .nav-group').forEach((grp) => {
        const isOpen = grp === activeGroup ? grp.classList.contains('open') : false;
        if (grp !== activeGroup) {
          grp.classList.remove('open');
        }
        grp.querySelector('.nav-group-btn')?.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        const sub = grp.querySelector('.nav-submenu');
        if (sub) {
          sub.hidden = !isOpen;
        }
      });
    };

    // Restore desktop collapsed preference cleanly on wide screens
    if (sidebar) {
      try {
        if (window.innerWidth > 960 && localStorage.getItem('se_sidebar_collapsed') === '1') {
          sidebar.classList.add('collapsed');
        }
      } catch {}
    }

    toggleBtn?.addEventListener('click', () => {
      if (!sidebar) return;
      if (window.innerWidth <= 960) {
        const willOpen = !sidebar.classList.contains('open');
        sidebar.classList.toggle('open', willOpen);
        backdrop?.classList.toggle('open', willOpen);
      } else {
        const collapsed = sidebar.classList.toggle('collapsed');
        try {
          localStorage.setItem('se_sidebar_collapsed', collapsed ? '1' : '0');
        } catch {}
      }
    });

    closeBtn?.addEventListener('click', close);
    backdrop?.addEventListener('click', close);

    // Initialize submenu hidden attribute based on initial .open state
    document.querySelectorAll('.nav-group').forEach((grp) => {
      const isOpen = grp.classList.contains('open');
      grp.querySelector('.nav-group-btn')?.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      const sub = grp.querySelector('.nav-submenu');
      if (sub) sub.hidden = !isOpen;
    });

    // Single-open accordion navigation
    document.querySelectorAll('.nav-group-btn').forEach((grpBtn) => {
      grpBtn.addEventListener('click', () => {
        const group = grpBtn.closest('.nav-group');
        if (!group) return;
        const willOpen = !group.classList.contains('open');
        group.classList.toggle('open', willOpen);
        syncAccordionState(willOpen ? group : null);
      });
    });

    return close;
  },
};
