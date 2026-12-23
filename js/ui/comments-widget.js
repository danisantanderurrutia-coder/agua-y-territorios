/**
 * Agua y Territorios — Widget Reutilizable de Comentarios Comunitarios (Anti-XSS)
 * Se usa tanto en Reportes Ciudadanos (app.html) como en Noticias (prensa.html).
 */
(function () {
  const esc = (v) =>
    String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  async function loadComments(targetType, targetId) {
    const res = await fetch(
      `/api/comments?target_type=${encodeURIComponent(targetType)}&target_id=${encodeURIComponent(targetId)}`
    );
    const data = await res.json();
    return data.comments || [];
  }

  async function mount(container, targetType, targetId, onCountChange) {
    if (!container) return;
    container.innerHTML = '<div class="cmt-loading">Cargando comentarios...</div>';

    async function refresh() {
      const list = await loadComments(targetType, targetId);
      if (typeof onCountChange === 'function') onCountChange(list.length);

      const itemsHtml = list.length
        ? list
            .map(
              (c) => `
          <div class="cmt-item">
            <div class="cmt-meta">
              <strong>${esc(c.author)}</strong>
              <span>${esc(String(c.timestamp_utc || '').slice(0, 16).replace('T', ' '))} UTC</span>
            </div>
            <p class="cmt-body">${esc(c.body)}</p>
          </div>`
            )
            .join('')
        : '<p class="cmt-empty">Aún no hay comentarios. Aporta contexto o verificación en terreno.</p>';

      const staticNote = window.AGUA_STATIC_MODE
        ? '<div class="cmt-note">Modo estático GitHub Pages: tu comentario se guarda localmente en este navegador.</div>'
        : '';

      container.innerHTML = `
        <div class="cmt-box">
          <div class="cmt-header">Comentarios comunitarios (${list.length})</div>
          <div class="cmt-list">${itemsHtml}</div>
          <form class="cmt-form">
            <input type="text" name="author" required minlength="2" maxlength="40" placeholder="Tu nombre o alias" />
            <textarea name="body" required minlength="3" maxlength="400" rows="2" placeholder="Escribe un comentario o aporte de terreno..."></textarea>
            <div class="cmt-actions">
              <span class="cmt-status"></span>
              <button type="submit" class="cmt-submit">Publicar comentario</button>
            </div>
          </form>
          ${staticNote}
        </div>`;

      const form = container.querySelector('.cmt-form');
      const statusEl = container.querySelector('.cmt-status');
      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        statusEl.textContent = 'Publicando...';
        const resp = await fetch('/api/comments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            target_type: targetType,
            target_id: targetId,
            author: fd.get('author'),
            body: fd.get('body'),
          }),
        });
        if (resp.ok) {
          await refresh();
        } else {
          const err = await resp.json().catch(() => ({}));
          statusEl.textContent = err.error || 'No se pudo publicar';
        }
      });
    }

    await refresh();
  }

  window.AguaComments = { mount, loadComments };
})();
