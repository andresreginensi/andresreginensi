/**
 * Andrés Reginensi Photography — Panel de Progreso de Instagram (@gagr80)
 * Lee /api/instagram/stats (Cloudflare KV protegido por sesión admin)
 * y renderiza KPIs, evolución diaria de seguidores, rendimiento por carpeta
 * y estado de la automatización diaria.
 */

(function () {
  'use strict';

  let followersChart = null;
  let foldersChart = null;
  let folderViewsChart = null;
  let cachedPayload = null;
  let allRatedPhotos = [];
  let ratingsFilter = { star: 'all', folder: 'all', status: 'all', sort: 'stars_desc', search: '', page: 1 };
  const RATINGS_PAGE_SIZE = 50;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showAdminToast(message) {
    const toast = document.getElementById('toast');
    const msg = document.getElementById('toast-message');
    if (!toast || !msg) return;
    msg.textContent = message;
    toast.classList.add('show');
    clearTimeout(toast._igTimer);
    toast._igTimer = setTimeout(() => toast.classList.remove('show'), 3600);
  }

  function formatDateEs(iso) {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return d.toLocaleString('es-ES', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (e) {
      return iso;
    }
  }

  function formatShortDay(yyyyMmDd) {
    if (!yyyyMmDd || yyyyMmDd.length < 10) return yyyyMmDd || '';
    const parts = yyyyMmDd.split('-');
    return `${parts[2]}/${parts[1]}`;
  }

  function renderEmptyState(info) {
    const badge = document.getElementById('ig-sync-badge');
    const bannerText = document.getElementById('ig-sync-banner-text');
    const tokenPanel = document.getElementById('ig-token-panel');

    if (badge) {
      badge.textContent = info && info.syncTokenConfigured ? 'Esperando datos' : 'Pendiente de conectar';
    }
    if (bannerText) {
      bannerText.innerHTML =
        info && info.syncTokenConfigured
          ? 'El token de sincronización ya está activo. En cuanto tu automatización envíe el primer snapshot de <strong>@gagr80</strong>, aparecerán aquí todas las métricas y gráficas.'
          : 'Pulsa <strong>Conectar Sincronización</strong> para generar el token seguro y vincular tu automatización diaria de <strong>@gagr80</strong> con este panel.';
    }
    if (tokenPanel && !(info && info.syncTokenConfigured)) {
      tokenPanel.style.display = 'block';
    }
  }

  function renderDashboard(resp) {
    const data = resp && resp.data ? resp.data : null;
    if (!data || !data.profile) {
      renderEmptyState(resp || {});
      return;
    }

    cachedPayload = data;
    const { profile, dailyHistory = [], recentPosts = [], folderStats = [], automation = {} } = data;

    // Banner & header
    const syncText = document.getElementById('ig-last-sync-text');
    if (syncText) {
      syncText.textContent = `Última sincronización: ${formatDateEs(data.updatedAt)} · Cuenta @${profile.username || 'gagr80'}`;
    }

    const badge = document.getElementById('ig-sync-badge');
    const bannerText = document.getElementById('ig-sync-banner-text');
    if (badge) badge.textContent = 'Sincronizado';
    if (bannerText) {
      bannerText.innerHTML = `Datos reales de <strong>@${escapeHtml(profile.username || 'gagr80')}</strong> guardados en Cloudflare KV · <strong>${dailyHistory.length}</strong> ${dailyHistory.length === 1 ? 'día' : 'días'} de histórico acumulado.`;
    }

    // KPI 1: Followers
    const elFollowers = document.getElementById('ig-kpi-followers');
    const elDelta = document.getElementById('ig-kpi-followers-delta');
    const elFollows = document.getElementById('ig-kpi-follows-sub');
    if (elFollowers) elFollowers.textContent = (profile.followersCount || 0).toLocaleString('es-ES');
    if (elFollows) elFollows.textContent = `${(profile.followsCount || 0).toLocaleString('es-ES')} seguidos`;
    if (elDelta) {
      if (dailyHistory.length >= 2) {
        const first = dailyHistory[0].followers || 0;
        const last = dailyHistory[dailyHistory.length - 1].followers || 0;
        const diff = last - first;
        const sign = diff > 0 ? '+' : '';
        elDelta.textContent = `${sign}${diff} (${dailyHistory.length}d)`;
      } else {
        elDelta.textContent = 'Día 1 registrado';
      }
    }

    // KPI 2: Media count
    const elMedia = document.getElementById('ig-kpi-media');
    const elAutoBadge = document.getElementById('ig-kpi-auto-badge');
    if (elMedia) elMedia.textContent = (profile.mediaCount || 0).toLocaleString('es-ES');
    if (elAutoBadge) elAutoBadge.textContent = `${automation.totalPublished || 0} auto`;

    // KPI 3: Engagement
    const sampleN = recentPosts.length;
    const avgLikes = sampleN ? recentPosts.reduce((s, p) => s + (p.likes || 0), 0) / sampleN : 0;
    const avgComments = sampleN ? recentPosts.reduce((s, p) => s + (p.comments || 0), 0) / sampleN : 0;
    const engRate = profile.followersCount > 0 ? ((avgLikes + avgComments) / profile.followersCount) * 100 : 0;

    const elEng = document.getElementById('ig-kpi-engagement');
    const elAvgLikes = document.getElementById('ig-kpi-avg-likes');
    const elAvgComments = document.getElementById('ig-kpi-avg-comments');
    if (elEng) elEng.textContent = `${engRate.toFixed(2)}%`;
    if (elAvgLikes) elAvgLikes.textContent = `${avgLikes.toFixed(1)} likes`;
    if (elAvgComments) elAvgComments.textContent = `${avgComments.toFixed(1)} coment. / post`;

    // KPI 4: SSD Stock (2 fotos/día)
    const remaining = automation.totalRemaining || 0;
    const autonomyDays = Math.floor(remaining / 2);
    const elStock = document.getElementById('ig-kpi-stock');
    const elAutonomy = document.getElementById('ig-kpi-autonomy');
    const elStockSub = document.getElementById('ig-kpi-stock-sub');
    if (elStock) elStock.textContent = remaining.toLocaleString('es-ES');
    if (elAutonomy) {
      elAutonomy.textContent =
        autonomyDays >= 365
          ? `~${(autonomyDays / 365).toFixed(1)} años (2/día)`
          : `${autonomyDays} días (2/día)`;
    }
    if (elStockSub) {
      elStockSub.textContent = `de ${(automation.totalPhotos || remaining).toLocaleString('es-ES')} en SSD`;
    }

    // Automation status card
    const autoList = document.getElementById('ig-auto-status-list');
    if (autoList) {
      const feedLink = automation.lastFeedPermalink
        ? `<a href="${escapeHtml(automation.lastFeedPermalink)}" target="_blank" rel="noopener noreferrer" class="ig-link">Ver post ↗</a>`
        : '';
      const storyStateHtml = automation.pendingStoryPath
        ? `<div class="ig-auto-val" style="color: var(--accent-gold);">Siguiente Historia: ${escapeHtml(automation.pendingStoryPath)}</div>
           <div class="ig-auto-sub">Última publicada: ${escapeHtml(automation.lastStoryPath || '—')} (${formatDateEs(automation.lastStoryAt)})</div>`
        : `<div class="ig-auto-val">${escapeHtml(automation.lastStoryPath || 'Sin historias aún')}</div>
           <div class="ig-auto-sub">${automation.lastStoryAt ? 'Publicada: ' + formatDateEs(automation.lastStoryAt) : 'Al día'}</div>`;

      autoList.innerHTML = `
        <div class="ig-auto-item">
          <div class="ig-auto-label"><span>Feed Diario (${escapeHtml(automation.feedSchedule || '13:30 y 20:00')})</span>${feedLink}</div>
          <div class="ig-auto-val">${escapeHtml(automation.lastFeedPath || 'Sin registro')}</div>
          <div class="ig-auto-sub">${automation.lastFeedAt ? 'Última subida: ' + formatDateEs(automation.lastFeedAt) : ''}</div>
        </div>
        <div class="ig-auto-item">
          <div class="ig-auto-label"><span>Historias Diarias (${escapeHtml(automation.storySchedule || '11:00 y 18:00')})</span></div>
          ${storyStateHtml}
        </div>
        <div class="ig-auto-item">
          <div class="ig-auto-label"><span>Próxima Carpeta en Rotación</span></div>
          <div class="ig-auto-val">${escapeHtml(automation.nextFolder || 'Automática')}</div>
          <div class="ig-auto-sub">Descartadas en curaduría: ${automation.totalRejected || 0}</div>
        </div>
      `;
    }

    // Folder progress bars
    const folderList = document.getElementById('ig-folders-progress-list');
    if (folderList) {
      if (!folderStats.length) {
        folderList.innerHTML = '<div class="ig-empty-note">Sin datos de carpetas todavía.</div>';
      } else {
        folderList.innerHTML = folderStats
          .map((f) => {
            const pct = f.total > 0 ? Math.min(100, Math.round(((f.published + f.rejected) / f.total) * 100)) : 0;
            const likesInfo = f.postsMeasured > 0 ? ` · ♥ ${f.avgLikes} likes/post` : '';
            const viewsInfo = f.viewsMeasured > 0 ? ` · 👁 ${f.avgViews} vis/post` : '';
            return `
              <div class="event-ranking-item">
                <div class="event-row-top">
                  <span class="event-name">📁 ${escapeHtml(f.folder)}</span>
                  <span class="event-stats"><strong>${f.published}/${f.total}</strong> pub. · ${f.remaining} libres${likesInfo}${viewsInfo}</span>
                </div>
                <div class="event-bar-bg"><div class="event-bar-fill" style="width: ${pct}%;"></div></div>
              </div>
            `;
          })
          .join('');
      }
    }

    // Recent posts table
    const postsBadge = document.getElementById('ig-posts-count-badge');
    const tbody = document.getElementById('ig-posts-tbody');
    if (postsBadge) postsBadge.textContent = `${recentPosts.length} posts`;
    if (tbody) {
      if (!recentPosts.length) {
        tbody.innerHTML =
          '<tr><td colspan="8" class="ig-empty-cell">No hay publicaciones recientes registradas.</td></tr>';
      } else {
        tbody.innerHTML = recentPosts
          .map((p) => {
            const firstLine = (p.caption || '').split('\n')[0] || '(Sin texto)';
            const eng =
              profile.followersCount > 0
                ? (((p.likes + p.comments) / profile.followersCount) * 100).toFixed(2) + '%'
                : '—';
            const originBadge = p.isAutomated
              ? `<span class="ig-pill auto">Auto${p.folder ? ' · ' + escapeHtml(p.folder) : ''}</span>`
              : '<span class="ig-pill manual">Manual</span>';
            const reelBadge = p.mediaType === 'VIDEO' ? '<span class="ig-pill reel">Reel</span>' : '';
            const storyBadge = p.storyPublished ? '<span class="ig-pill story">Story ✓</span>' : '';
            const viewsVal = typeof p.views === 'number' && Number.isFinite(p.views) ? String(p.views) : '';
            const viewsTitle =
              p.viewsSource === 'api'
                ? 'Dato automático de Meta Insights (puedes ajustarlo si lo necesitas)'
                : p.viewsSource === 'manual'
                  ? 'Visualizaciones anotadas manualmente'
                  : 'Haz clic para anotar las visualizaciones de Instagram';
            const linkHtml = p.permalink
              ? `<a href="${escapeHtml(p.permalink)}" target="_blank" rel="noopener noreferrer" class="ig-link">Abrir ↗</a>`
              : '—';
            return `
              <tr>
                <td style="white-space: nowrap; color: var(--text-muted);">${formatDateEs(p.timestamp)}</td>
                <td class="ig-caption-cell" title="${escapeHtml(p.caption || '')}">${escapeHtml(firstLine)}</td>
                <td>${originBadge}${reelBadge}${storyBadge}</td>
                <td class="num">
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputmode="numeric"
                    class="ig-views-input"
                    data-post-id="${escapeHtml(p.id)}"
                    data-initial="${escapeHtml(viewsVal)}"
                    value="${escapeHtml(viewsVal)}"
                    placeholder="—"
                    title="${escapeHtml(viewsTitle)}"
                    aria-label="Visualizaciones de ${escapeHtml(firstLine.slice(0, 40))}"
                  >
                </td>
                <td class="num"><strong>${p.likes}</strong></td>
                <td class="num">${p.comments}</td>
                <td class="num">${eng}</td>
                <td>${linkHtml}</td>
              </tr>
            `;
          })
          .join('');
      }
    }

    renderCharts(dailyHistory, folderStats, recentPosts);
    renderRatingsSection(data.ratingsSummary || null, Array.isArray(data.ratedPhotos) ? data.ratedPhotos : []);
  }

  function renderRatingsSection(summary, photos) {
    allRatedPhotos = Array.isArray(photos) ? photos : [];

    const avgBadge = document.getElementById('ig-ratings-avg-badge');
    const subEl = document.getElementById('ig-ratings-subtitle');
    const dist = { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 };
    if (summary && summary.distribution) {
      ['5', '4', '3', '2', '1'].forEach((k) => {
        dist[k] = Number(summary.distribution[k] || 0);
      });
    } else {
      allRatedPhotos.forEach((p) => {
        const k = String(p.s || 3);
        if (dist[k] !== undefined) dist[k] += 1;
      });
    }

    const totalRated = summary && summary.totalRated ? summary.totalRated : allRatedPhotos.length;
    const avgStars =
      summary && summary.avgStars
        ? Number(summary.avgStars)
        : totalRated
          ? allRatedPhotos.reduce((acc, p) => acc + (p.s || 0), 0) / totalRated
          : 0;

    if (avgBadge) {
      avgBadge.textContent = totalRated ? `${totalRated.toLocaleString('es-ES')} evaluadas · Media ${avgStars.toFixed(2)}★` : 'Sin evaluar';
    }
    if (subEl && summary && summary.updatedAt) {
      subEl.textContent = `Evaluación fotográfica 1★–5★ (5★ Verde · 4★ Azul · 3★ Amarillo · 2★ Naranja · 1★ Rojo en Finder) · Actualizado ${formatDateEs(summary.updatedAt)}`;
    }

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = Number(val || 0).toLocaleString('es-ES');
    };
    setTxt('ig-star-count-all', totalRated);
    setTxt('ig-star-count-5', dist['5']);
    setTxt('ig-star-count-4', dist['4']);
    setTxt('ig-star-count-3', dist['3']);
    setTxt('ig-star-count-2', dist['2']);
    setTxt('ig-star-count-1', dist['1']);

    // Populate folder dropdown
    const folderSel = document.getElementById('ig-ratings-folder-filter');
    if (folderSel) {
      const currentVal = folderSel.value || 'all';
      const folders = Array.from(new Set(allRatedPhotos.map((p) => p.f).filter(Boolean))).sort();
      folderSel.innerHTML =
        '<option value="all">Todas las carpetas (' + folders.length + ')</option>' +
        folders.map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join('');
      if (folders.includes(currentVal)) folderSel.value = currentVal;
    }

    ratingsFilter.page = 1;
    renderRatingsTable();
  }

  function getFilteredRatings() {
    const q = (ratingsFilter.search || '').trim().toLowerCase();
    let list = allRatedPhotos.filter((p) => {
      if (ratingsFilter.star !== 'all' && String(p.s) !== String(ratingsFilter.star)) return false;
      if (ratingsFilter.folder !== 'all' && p.f !== ratingsFilter.folder) return false;
      if (ratingsFilter.status !== 'all' && p.st !== ratingsFilter.status) return false;
      if (q) {
        const hay = `${p.f || ''} ${p.p || ''} ${p.n || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (ratingsFilter.sort === 'stars_desc') {
      list.sort((a, b) => (b.s - a.s) || (a.p || '').localeCompare(b.p || ''));
    } else if (ratingsFilter.sort === 'stars_asc') {
      list.sort((a, b) => (a.s - b.s) || (a.p || '').localeCompare(b.p || ''));
    } else {
      list.sort((a, b) => (a.p || '').localeCompare(b.p || ''));
    }
    return list;
  }

  function renderRatingsTable() {
    const tbody = document.getElementById('ig-ratings-tbody');
    const pagEl = document.getElementById('ig-ratings-pagination');
    const infoEl = document.getElementById('ig-ratings-page-info');
    const btnPrev = document.getElementById('btn-ig-ratings-prev');
    const btnNext = document.getElementById('btn-ig-ratings-next');
    if (!tbody) return;

    const filtered = getFilteredRatings();
    if (!filtered.length) {
      tbody.innerHTML =
        '<tr><td colspan="5" class="ig-empty-cell">No hay fotos que coincidan con los filtros seleccionados.</td></tr>';
      if (pagEl) pagEl.style.display = 'none';
      return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / RATINGS_PAGE_SIZE));
    if (ratingsFilter.page > totalPages) ratingsFilter.page = totalPages;
    if (ratingsFilter.page < 1) ratingsFilter.page = 1;

    const start = (ratingsFilter.page - 1) * RATINGS_PAGE_SIZE;
    const slice = filtered.slice(start, start + RATINGS_PAGE_SIZE);

    tbody.innerHTML = slice
      .map((item) => {
        const s = Math.min(5, Math.max(1, Number(item.s || 3)));
        const starsStr = '★'.repeat(s) + '☆'.repeat(5 - s);
        const fileName = (item.p || '').split('/').pop() || item.p || '';
        const statusHtml =
          item.st === 'published'
            ? '<span class="ig-pill story">Publicada ✓</span>'
            : item.st === 'rejected'
              ? '<span class="ig-pill rejected">Descartada</span>'
              : '<span class="ig-pill auto">Disponible</span>';
        return `
          <tr>
            <td><span class="ig-stars-badge s${s}">${starsStr} ${s}★</span></td>
            <td style="white-space: nowrap; color: var(--text-muted);">${escapeHtml(item.f || '')}</td>
            <td style="font-family: var(--font-mono, monospace); font-size: 0.78rem; color: var(--text-pure);">${escapeHtml(fileName)}</td>
            <td style="max-width: 420px; color: var(--text-primary);">${escapeHtml(item.n || '—')}</td>
            <td>${statusHtml}</td>
          </tr>
        `;
      })
      .join('');

    if (pagEl) pagEl.style.display = 'flex';
    if (infoEl) {
      infoEl.textContent = `Mostrando ${start + 1}–${start + slice.length} de ${filtered.length.toLocaleString('es-ES')} fotos (Página ${ratingsFilter.page}/${totalPages})`;
    }
    if (btnPrev) btnPrev.disabled = ratingsFilter.page <= 1;
    if (btnNext) btnNext.disabled = ratingsFilter.page >= totalPages;
  }

  function exportRatingsCsv() {
    const rows = getFilteredRatings();
    if (!rows.length) {
      showAdminToast('No hay evaluaciones para exportar.');
      return;
    }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['estrellas', 'carpeta', 'archivo', 'estado', 'nota'].join(',');
    const body = rows.map((r) => [r.s, esc(r.f), esc(r.p), esc(r.st), esc(r.n)].join(',')).join('\n');
    const blob = new Blob([header + '\n' + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clasificacion-fotos-gagr80-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showAdminToast(`Exportadas ${rows.length} fotos en CSV.`);
  }

  function renderCharts(dailyHistory, folderStats, recentPosts = []) {
    if (typeof window.Chart === 'undefined') return;

    // 1. Followers chart
    const folCanvas = document.getElementById('chart-ig-followers');
    if (folCanvas) {
      if (followersChart) {
        followersChart.destroy();
        followersChart = null;
      }
      const labels = dailyHistory.map((d) => formatShortDay(d.date));
      const values = dailyHistory.map((d) => d.followers);
      const ctx = folCanvas.getContext('2d');
      const grad = ctx.createLinearGradient(0, 0, 0, 260);
      grad.addColorStop(0, 'rgba(197, 160, 89, 0.35)');
      grad.addColorStop(1, 'rgba(197, 160, 89, 0.0)');

      followersChart = new window.Chart(ctx, {
        type: 'line',
        data: {
          labels: labels.length ? labels : ['Hoy'],
          datasets: [
            {
              label: 'Seguidores',
              data: values.length ? values : [0],
              borderColor: '#c5a059',
              backgroundColor: grad,
              fill: true,
              tension: 0.32,
              pointRadius: 4,
              pointHoverRadius: 6,
              pointBackgroundColor: '#c5a059',
              borderWidth: 2.5
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#141418',
              borderColor: 'rgba(197,160,89,0.4)',
              borderWidth: 1,
              titleColor: '#fff',
              bodyColor: '#d4d4d8'
            }
          },
          scales: {
            x: {
              grid: { color: 'rgba(255,255,255,0.05)' },
              ticks: { color: '#9ca3af', font: { size: 11 } }
            },
            y: {
              grid: { color: 'rgba(255,255,255,0.05)' },
              ticks: { color: '#9ca3af', precision: 0, font: { size: 11 } }
            }
          }
        }
      });
    }

    // 2. Folder performance bar chart
    const fldCanvas = document.getElementById('chart-ig-folders');
    if (fldCanvas) {
      if (foldersChart) {
        foldersChart.destroy();
        foldersChart = null;
      }
      const sortedFolders = [...folderStats].sort((a, b) => {
        const diffLikes = (b.avgLikes || 0) - (a.avgLikes || 0);
        if (diffLikes !== 0) return diffLikes;
        const diffPosts = (b.postsMeasured || 0) - (a.postsMeasured || 0);
        if (diffPosts !== 0) return diffPosts;
        return String(a.folder || '').localeCompare(String(b.folder || ''), 'es');
      });
      const labels = sortedFolders.map((f) => f.folder);
      const values = sortedFolders.map((f) => f.avgLikes || 0);

      foldersChart = new window.Chart(fldCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: labels.length ? labels : ['Sin datos'],
          datasets: [
            {
              label: 'Likes medios',
              data: values.length ? values : [0],
              backgroundColor: 'rgba(197, 160, 89, 0.72)',
              borderColor: '#c5a059',
              borderWidth: 1,
              borderRadius: 6
            }
          ]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#141418',
              borderColor: 'rgba(197,160,89,0.4)',
              borderWidth: 1,
              callbacks: {
                label: (ctx) => {
                  const f = sortedFolders[ctx.dataIndex];
                  const n = f ? f.postsMeasured || 0 : 0;
                  return n > 0
                    ? ` ${ctx.parsed.x} likes medios (${n} ${n === 1 ? 'post' : 'posts'})`
                    : ` ${ctx.parsed.x} likes medios`;
                }
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: 'rgba(255,255,255,0.05)' },
              ticks: { color: '#9ca3af', font: { size: 11 } }
            },
            y: {
              grid: { display: false },
              ticks: { color: '#e5e7eb', font: { size: 11 } }
            }
          }
        }
      });
    }

    // 3. Folder views bar chart (same descending criterion as likes)
    const viewsBadge = document.getElementById('ig-views-source-badge');
    if (viewsBadge) {
      const hasApiViews = recentPosts.some((p) => p && p.viewsSource === 'api' && typeof p.views === 'number');
      const hasAnyViews = recentPosts.some((p) => p && typeof p.views === 'number') || folderStats.some((f) => (f.viewsMeasured || 0) > 0);
      viewsBadge.textContent = hasApiViews ? 'Meta Insights' : hasAnyViews ? 'Manual' : 'Sin datos aún';
    }

    const viewsCanvas = document.getElementById('chart-ig-folder-views');
    if (viewsCanvas) {
      if (folderViewsChart) {
        folderViewsChart.destroy();
        folderViewsChart = null;
      }
      const sortedByViews = [...folderStats].sort((a, b) => {
        const diffViews = (b.avgViews || 0) - (a.avgViews || 0);
        if (diffViews !== 0) return diffViews;
        const diffMeasured = (b.viewsMeasured || 0) - (a.viewsMeasured || 0);
        if (diffMeasured !== 0) return diffMeasured;
        const diffLikes = (b.avgLikes || 0) - (a.avgLikes || 0);
        if (diffLikes !== 0) return diffLikes;
        return String(a.folder || '').localeCompare(String(b.folder || ''), 'es');
      });
      const vLabels = sortedByViews.map((f) => f.folder);
      const vValues = sortedByViews.map((f) => f.avgViews || 0);

      folderViewsChart = new window.Chart(viewsCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: vLabels.length ? vLabels : ['Sin datos'],
          datasets: [
            {
              label: 'Visualizaciones medias',
              data: vValues.length ? vValues : [0],
              backgroundColor: 'rgba(56, 189, 248, 0.72)',
              borderColor: '#38bdf8',
              borderWidth: 1,
              borderRadius: 6
            }
          ]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#141418',
              borderColor: 'rgba(56, 189, 248, 0.45)',
              borderWidth: 1,
              callbacks: {
                label: (ctx) => {
                  const f = sortedByViews[ctx.dataIndex];
                  const n = f ? f.viewsMeasured || 0 : 0;
                  return n > 0
                    ? ` ${ctx.parsed.x} vis. medias (${n} ${n === 1 ? 'post' : 'posts'})`
                    : ' Sin visualizaciones registradas aún';
                }
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: 'rgba(255,255,255,0.05)' },
              ticks: { color: '#9ca3af', font: { size: 11 } }
            },
            y: {
              grid: { display: false },
              ticks: { color: '#e5e7eb', font: { size: 11 } }
            }
          }
        }
      });
    }
  }

  async function savePostViews(inputEl) {
    if (!inputEl) return;
    const postId = inputEl.dataset.postId || '';
    if (!postId) return;
    const raw = inputEl.value.trim();
    const initial = inputEl.dataset.initial || '';
    if (raw === initial) return;

    let views = null;
    if (raw !== '') {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        inputEl.value = initial;
        showAdminToast('Introduce un número válido de visualizaciones.');
        return;
      }
      views = Math.round(parsed);
      inputEl.value = String(views);
    }

    inputEl.classList.add('is-saving');
    inputEl.disabled = true;
    try {
      const res = await fetch('/api/instagram/stats', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId, views })
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      renderDashboard({ ok: true, data: json.data });
      showAdminToast(views === null ? 'Visualizaciones borradas.' : `Visualizaciones guardadas (${views.toLocaleString('es-ES')}).`);
    } catch (err) {
      inputEl.value = initial;
      showAdminToast('Error guardando visualizaciones: ' + err.message);
    } finally {
      inputEl.classList.remove('is-saving');
      inputEl.disabled = false;
    }
  }

  async function loadInstagramDashboard() {
    const badge = document.getElementById('ig-sync-badge');
    if (badge && !cachedPayload) badge.textContent = 'Cargando...';

    try {
      const res = await fetch('/api/instagram/stats', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) {
        if (res.status === 401) return;
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      renderDashboard(json);
    } catch (err) {
      console.warn('Error cargando dashboard de Instagram:', err);
      const bannerText = document.getElementById('ig-sync-banner-text');
      if (badge) badge.textContent = 'Error';
      if (bannerText) {
        bannerText.textContent =
          'No se pudo cargar /api/instagram/stats. Comprueba que la última versión del Worker esté desplegada en Cloudflare.';
      }
    }
  }

  async function generateSyncToken() {
    const btn = document.getElementById('btn-ig-generate-token');
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/api/instagram/sync-token', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      const cmd = `python3 /Users/gabriel/.gemini/config/sidecars/daily-instagram-post/prepare_photo.py configure-dashboard --url "${json.endpoint}" --token "${json.token}"`;
      const resultBox = document.getElementById('ig-token-result');
      const cmdPreview = document.getElementById('ig-sync-cmd-preview');
      if (cmdPreview) cmdPreview.textContent = cmd;
      if (resultBox) resultBox.style.display = 'block';

      showAdminToast('Token generado correctamente. Cópialo ahora.');
    } catch (err) {
      showAdminToast('Error generando token: ' + err.message);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function bindEvents() {
    const tabBtn = document.querySelector('.tab-btn[data-tab="tab-instagram"]');
    if (tabBtn) {
      tabBtn.addEventListener('click', () => {
        setTimeout(loadInstagramDashboard, 60);
      });
    }

    const btnRefresh = document.getElementById('btn-ig-refresh');
    if (btnRefresh) {
      btnRefresh.addEventListener('click', () => {
        loadInstagramDashboard();
        showAdminToast('Métricas de Instagram actualizadas.');
      });
    }

    const btnToggleSync = document.getElementById('btn-ig-toggle-sync');
    const tokenPanel = document.getElementById('ig-token-panel');
    if (btnToggleSync && tokenPanel) {
      btnToggleSync.addEventListener('click', () => {
        tokenPanel.style.display = tokenPanel.style.display === 'none' ? 'block' : 'none';
      });
    }

    const btnGen = document.getElementById('btn-ig-generate-token');
    if (btnGen) {
      btnGen.addEventListener('click', generateSyncToken);
    }

    const btnCopy = document.getElementById('btn-ig-copy-cmd');
    if (btnCopy) {
      btnCopy.addEventListener('click', async () => {
        const text = (document.getElementById('ig-sync-cmd-preview') || {}).textContent || '';
        if (!text) return;
        try {
          await navigator.clipboard.writeText(text);
          showAdminToast('Comando copiado al portapapeles.');
        } catch (e) {
          showAdminToast('Selecciona y copia el comando manualmente.');
        }
      });
    }

    // Ratings filter bindings
    document.querySelectorAll('#ig-star-filter-bar .ig-star-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('#ig-star-filter-bar .ig-star-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        ratingsFilter.star = pill.dataset.star || 'all';
        ratingsFilter.page = 1;
        renderRatingsTable();
      });
    });

    const folderSel = document.getElementById('ig-ratings-folder-filter');
    if (folderSel) {
      folderSel.addEventListener('change', () => {
        ratingsFilter.folder = folderSel.value;
        ratingsFilter.page = 1;
        renderRatingsTable();
      });
    }

    const statusSel = document.getElementById('ig-ratings-status-filter');
    if (statusSel) {
      statusSel.addEventListener('change', () => {
        ratingsFilter.status = statusSel.value;
        ratingsFilter.page = 1;
        renderRatingsTable();
      });
    }

    const sortSel = document.getElementById('ig-ratings-sort');
    if (sortSel) {
      sortSel.addEventListener('change', () => {
        ratingsFilter.sort = sortSel.value;
        ratingsFilter.page = 1;
        renderRatingsTable();
      });
    }

    const searchInput = document.getElementById('ig-ratings-search');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        ratingsFilter.search = searchInput.value;
        ratingsFilter.page = 1;
        renderRatingsTable();
      });
    }

    const btnPrev = document.getElementById('btn-ig-ratings-prev');
    if (btnPrev) {
      btnPrev.addEventListener('click', () => {
        if (ratingsFilter.page > 1) {
          ratingsFilter.page -= 1;
          renderRatingsTable();
        }
      });
    }

    const btnNext = document.getElementById('btn-ig-ratings-next');
    if (btnNext) {
      btnNext.addEventListener('click', () => {
        ratingsFilter.page += 1;
        renderRatingsTable();
      });
    }

    const btnExport = document.getElementById('btn-ig-export-ratings');
    if (btnExport) {
      btnExport.addEventListener('click', exportRatingsCsv);
    }

    // Inline views editing in Recent Posts table
    const postsTbody = document.getElementById('ig-posts-tbody');
    if (postsTbody) {
      postsTbody.addEventListener('change', (ev) => {
        const input = ev.target && ev.target.closest ? ev.target.closest('.ig-views-input') : null;
        if (input) savePostViews(input);
      });
      postsTbody.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          const input = ev.target && ev.target.closest ? ev.target.closest('.ig-views-input') : null;
          if (input) {
            ev.preventDefault();
            input.blur();
          }
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindEvents);
  } else {
    bindEvents();
  }
})();
