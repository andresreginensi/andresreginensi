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
  let cachedPayload = null;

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
            const likesInfo = f.postsMeasured > 0 ? ` · ⭐ ${f.avgLikes} likes/post` : '';
            return `
              <div class="event-ranking-item">
                <div class="event-row-top">
                  <span class="event-name">📁 ${escapeHtml(f.folder)}</span>
                  <span class="event-stats"><strong>${f.published}/${f.total}</strong> pub. · ${f.remaining} libres${likesInfo}</span>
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
          '<tr><td colspan="7" class="ig-empty-cell">No hay publicaciones recientes registradas.</td></tr>';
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
            const storyBadge = p.storyPublished ? '<span class="ig-pill story">Story ✓</span>' : '';
            const linkHtml = p.permalink
              ? `<a href="${escapeHtml(p.permalink)}" target="_blank" rel="noopener noreferrer" class="ig-link">Abrir ↗</a>`
              : '—';
            return `
              <tr>
                <td style="white-space: nowrap; color: var(--text-muted);">${formatDateEs(p.timestamp)}</td>
                <td class="ig-caption-cell" title="${escapeHtml(p.caption || '')}">${escapeHtml(firstLine)}</td>
                <td>${originBadge}${storyBadge}</td>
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

    renderCharts(dailyHistory, folderStats);
  }

  function renderCharts(dailyHistory, folderStats) {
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
      const labels = folderStats.map((f) => f.folder);
      const values = folderStats.map((f) => f.avgLikes || 0);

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
              borderWidth: 1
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
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindEvents);
  } else {
    bindEvents();
  }
})();
