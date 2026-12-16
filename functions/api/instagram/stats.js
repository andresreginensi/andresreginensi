import {
  isSameOriginRequest,
  jsonResponse,
  requireAdminSession,
  sha256Hex,
  timingSafeEqualBytes,
  hexToBytes,
  verifySecretHash
} from '../../_lib/security.js';

export const IG_DASHBOARD_KV_KEY = 'instagram:dashboard:v1';
export const IG_SYNC_TOKEN_KV_KEY = 'instagram:sync_token_hash';

function toSafeNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toNullableNonNegInt(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

function recomputeFolderViews(folderStats, recentPosts) {
  const acc = new Map();
  for (const p of recentPosts) {
    if (!p || !p.folder || typeof p.views !== 'number' || !Number.isFinite(p.views)) continue;
    if (!acc.has(p.folder)) acc.set(p.folder, []);
    acc.get(p.folder).push(p.views);
  }
  return folderStats.map((f) => {
    const list = acc.get(f.folder) || [];
    if (list.length > 0) {
      const avg = list.reduce((s, v) => s + v, 0) / list.length;
      return {
        ...f,
        avgViews: Number(avg.toFixed(1)),
        viewsMeasured: list.length
      };
    }
    return {
      ...f,
      avgViews: 0,
      viewsMeasured: 0
    };
  });
}

function toSafeString(val, maxLen = 500) {
  return String(val ?? '').trim().slice(0, maxLen);
}

function extractBearerToken(request) {
  const auth = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match ? match[1].trim() : '';
}

async function verifySyncToken(token, env) {
  if (!token || token.length < 16) return false;

  if (env.PRIVATE_GALLERIES_KV) {
    try {
      const raw = await env.PRIVATE_GALLERIES_KV.get(IG_SYNC_TOKEN_KV_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.hash && (await verifySecretHash(token, parsed.hash))) {
          return true;
        }
      }
    } catch (e) {}
  }

  if (env.IG_SYNC_TOKEN && String(env.IG_SYNC_TOKEN).length >= 16) {
    const a = hexToBytes(await sha256Hex(token));
    const b = hexToBytes(await sha256Hex(String(env.IG_SYNC_TOKEN).trim()));
    if (timingSafeEqualBytes(a, b)) return true;
  }

  return false;
}

function sanitizeSnapshot(payload, existingData) {
  const nowIso = new Date().toISOString();
  const profileIn = payload.profile && typeof payload.profile === 'object' ? payload.profile : {};
  const profile = {
    username: toSafeString(profileIn.username || 'gagr80', 80),
    name: toSafeString(profileIn.name || 'Fotógrafo | Andres Reginensi', 140),
    followersCount: Math.max(0, Math.round(toSafeNumber(profileIn.followersCount, 0))),
    followsCount: Math.max(0, Math.round(toSafeNumber(profileIn.followsCount, 0))),
    mediaCount: Math.max(0, Math.round(toSafeNumber(profileIn.mediaCount, 0))),
    profilePictureUrl: toSafeString(profileIn.profilePictureUrl || '', 1200)
  };

  const existingViewsById = new Map();
  if (existingData && Array.isArray(existingData.recentPosts)) {
    existingData.recentPosts.forEach((ep) => {
      if (ep && ep.id && typeof ep.views === 'number' && Number.isFinite(ep.views)) {
        existingViewsById.set(String(ep.id), {
          views: Math.max(0, Math.round(ep.views)),
          viewsSource: toSafeString(ep.viewsSource || 'manual', 24)
        });
      }
    });
  }

  const recentIn = Array.isArray(payload.recentPosts) ? payload.recentPosts.slice(0, 30) : [];
  const recentPosts = recentIn.map((p) => {
    const item = p && typeof p === 'object' ? p : {};
    const id = toSafeString(item.id, 80);
    const incomingViews = toNullableNonNegInt(item.views);
    const prev = id ? existingViewsById.get(id) : null;
    const views = incomingViews !== null ? incomingViews : prev ? prev.views : null;
    const viewsSource =
      incomingViews !== null
        ? toSafeString(item.viewsSource || 'api', 24)
        : prev
          ? prev.viewsSource
          : '';
    return {
      id,
      permalink: toSafeString(item.permalink, 500),
      timestamp: toSafeString(item.timestamp, 64),
      likes: Math.max(0, Math.round(toSafeNumber(item.likes, 0))),
      comments: Math.max(0, Math.round(toSafeNumber(item.comments, 0))),
      views,
      viewsSource,
      mediaType: toSafeString(item.mediaType || 'IMAGE', 32),
      caption: toSafeString(item.caption, 400),
      folder: toSafeString(item.folder || '', 100),
      relativePath: toSafeString(item.relativePath || '', 260),
      publicUrl: toSafeString(item.publicUrl || '', 600),
      storyPublished: Boolean(item.storyPublished),
      isAutomated: Boolean(item.isAutomated)
    };
  });

  const foldersIn = Array.isArray(payload.folderStats) ? payload.folderStats.slice(0, 40) : [];
  const rawFolderStats = foldersIn.map((f) => {
    const item = f && typeof f === 'object' ? f : {};
    return {
      folder: toSafeString(item.folder, 120),
      total: Math.max(0, Math.round(toSafeNumber(item.total, 0))),
      published: Math.max(0, Math.round(toSafeNumber(item.published, 0))),
      rejected: Math.max(0, Math.round(toSafeNumber(item.rejected, 0))),
      remaining: Math.max(0, Math.round(toSafeNumber(item.remaining, 0))),
      avgLikes: Number(toSafeNumber(item.avgLikes, 0).toFixed(1)),
      avgComments: Number(toSafeNumber(item.avgComments, 0).toFixed(1)),
      avgViews: Number(toSafeNumber(item.avgViews, 0).toFixed(1)),
      postsMeasured: Math.max(0, Math.round(toSafeNumber(item.postsMeasured, 0))),
      viewsMeasured: Math.max(0, Math.round(toSafeNumber(item.viewsMeasured, 0)))
    };
  });
  const folderStats = recomputeFolderViews(rawFolderStats, recentPosts);

  const autoIn = payload.automation && typeof payload.automation === 'object' ? payload.automation : {};
  const automation = {
    feedSchedule: toSafeString(autoIn.feedSchedule || '20:00 (Europe/Madrid)', 60),
    storySchedule: toSafeString(autoIn.storySchedule || '11:00 (Europe/Madrid)', 60),
    lastFeedAt: toSafeString(autoIn.lastFeedAt || '', 64),
    lastFeedPath: toSafeString(autoIn.lastFeedPath || '', 260),
    lastFeedPostId: toSafeString(autoIn.lastFeedPostId || '', 80),
    lastFeedPermalink: toSafeString(autoIn.lastFeedPermalink || '', 500),
    lastStoryAt: toSafeString(autoIn.lastStoryAt || '', 64),
    lastStoryPath: toSafeString(autoIn.lastStoryPath || '', 260),
    pendingStoryPath: toSafeString(autoIn.pendingStoryPath || '', 260),
    nextFolder: toSafeString(autoIn.nextFolder || '', 120),
    totalPhotos: Math.max(0, Math.round(toSafeNumber(autoIn.totalPhotos, 0))),
    totalPublished: Math.max(0, Math.round(toSafeNumber(autoIn.totalPublished, 0))),
    totalRejected: Math.max(0, Math.round(toSafeNumber(autoIn.totalRejected, 0))),
    totalRemaining: Math.max(0, Math.round(toSafeNumber(autoIn.totalRemaining, 0)))
  };

  // Merge daily history preserving past snapshots
  const prevHistory =
    existingData && Array.isArray(existingData.dailyHistory) ? existingData.dailyHistory : [];
  const byDate = new Map();
  prevHistory.forEach((entry) => {
    if (entry && typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)) {
      byDate.set(entry.date, entry);
    }
  });

  if (Array.isArray(payload.dailyHistory)) {
    payload.dailyHistory.forEach((entry) => {
      if (entry && typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)) {
        byDate.set(entry.date, {
          date: entry.date,
          followers: Math.max(0, Math.round(toSafeNumber(entry.followers, 0))),
          follows: Math.max(0, Math.round(toSafeNumber(entry.follows, 0))),
          mediaCount: Math.max(0, Math.round(toSafeNumber(entry.mediaCount, 0))),
          avgLikes: Number(toSafeNumber(entry.avgLikes, 0).toFixed(1)),
          avgComments: Number(toSafeNumber(entry.avgComments, 0).toFixed(1)),
          engagementRate: Number(toSafeNumber(entry.engagementRate, 0).toFixed(2))
        });
      }
    });
  }

  const snapshotDate = toSafeString(payload.snapshotDate || nowIso.slice(0, 10), 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(snapshotDate) && profile.followersCount > 0) {
    const sampleSize = recentPosts.length;
    const avgLikes = sampleSize
      ? recentPosts.reduce((sum, p) => sum + p.likes, 0) / sampleSize
      : 0;
    const avgComments = sampleSize
      ? recentPosts.reduce((sum, p) => sum + p.comments, 0) / sampleSize
      : 0;
    const engagementRate =
      profile.followersCount > 0
        ? ((avgLikes + avgComments) / profile.followersCount) * 100
        : 0;

    byDate.set(snapshotDate, {
      date: snapshotDate,
      followers: profile.followersCount,
      follows: profile.followsCount,
      mediaCount: profile.mediaCount,
      avgLikes: Number(avgLikes.toFixed(1)),
      avgComments: Number(avgComments.toFixed(1)),
      engagementRate: Number(engagementRate.toFixed(2))
    });
  }

  const dailyHistory = Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-365);

  // Ratings summary & full rated photos registry (preserve previous if omitted)
  let ratingsSummary =
    existingData && existingData.ratingsSummary ? existingData.ratingsSummary : null;
  if (payload.ratingsSummary && typeof payload.ratingsSummary === 'object') {
    const rs = payload.ratingsSummary;
    const distIn = rs.distribution && typeof rs.distribution === 'object' ? rs.distribution : {};
    const byFolderIn = Array.isArray(rs.byFolder) ? rs.byFolder.slice(0, 50) : [];
    ratingsSummary = {
      totalRated: Math.max(0, Math.round(toSafeNumber(rs.totalRated, 0))),
      totalPhotos: Math.max(0, Math.round(toSafeNumber(rs.totalPhotos, 0))),
      avgStars: Number(toSafeNumber(rs.avgStars, 0).toFixed(2)),
      updatedAt: toSafeString(rs.updatedAt || nowIso, 64),
      distribution: {
        '5': Math.max(0, Math.round(toSafeNumber(distIn['5'] ?? distIn[5], 0))),
        '4': Math.max(0, Math.round(toSafeNumber(distIn['4'] ?? distIn[4], 0))),
        '3': Math.max(0, Math.round(toSafeNumber(distIn['3'] ?? distIn[3], 0))),
        '2': Math.max(0, Math.round(toSafeNumber(distIn['2'] ?? distIn[2], 0))),
        '1': Math.max(0, Math.round(toSafeNumber(distIn['1'] ?? distIn[1], 0)))
      },
      byFolder: byFolderIn.map((f) => ({
        folder: toSafeString(f.folder, 120),
        rated: Math.max(0, Math.round(toSafeNumber(f.rated, 0))),
        avgStars: Number(toSafeNumber(f.avgStars, 0).toFixed(2)),
        s5: Math.max(0, Math.round(toSafeNumber(f.s5, 0))),
        s4: Math.max(0, Math.round(toSafeNumber(f.s4, 0))),
        s3: Math.max(0, Math.round(toSafeNumber(f.s3, 0))),
        s2: Math.max(0, Math.round(toSafeNumber(f.s2, 0))),
        s1: Math.max(0, Math.round(toSafeNumber(f.s1, 0)))
      }))
    };
  }

  let ratedPhotos =
    existingData && Array.isArray(existingData.ratedPhotos) ? existingData.ratedPhotos : [];
  if (Array.isArray(payload.ratedPhotos)) {
    ratedPhotos = payload.ratedPhotos.slice(0, 3500).map((r) => {
      const item = r && typeof r === 'object' ? r : {};
      const stars = Math.min(5, Math.max(1, Math.round(toSafeNumber(item.s ?? item.stars, 3))));
      const stRaw = toSafeString(item.st ?? item.status ?? 'available', 24);
      const st = ['published', 'rejected', 'available'].includes(stRaw) ? stRaw : 'available';
      return {
        p: toSafeString(item.p ?? item.relativePath, 260),
        f: toSafeString(item.f ?? item.folder, 120),
        s: stars,
        n: toSafeString(item.n ?? item.note, 160),
        st
      };
    });
  }

  return {
    updatedAt: nowIso,
    profile,
    dailyHistory,
    recentPosts,
    folderStats,
    automation,
    ratingsSummary,
    ratedPhotos
  };
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const admin = await requireAdminSession(request, env);
  if (!admin) return jsonResponse({ error: 'No autorizado.' }, 401);

  if (!env.PRIVATE_GALLERIES_KV) {
    return jsonResponse({
      ok: true,
      kvConfigured: false,
      syncTokenConfigured: Boolean(env.IG_SYNC_TOKEN),
      data: null
    });
  }

  let data = null;
  let hasKvToken = false;
  try {
    const [rawData, rawToken] = await Promise.all([
      env.PRIVATE_GALLERIES_KV.get(IG_DASHBOARD_KV_KEY),
      env.PRIVATE_GALLERIES_KV.get(IG_SYNC_TOKEN_KV_KEY)
    ]);
    if (rawData) data = JSON.parse(rawData);
    hasKvToken = Boolean(rawToken);
  } catch (e) {}

  return jsonResponse({
    ok: true,
    kvConfigured: true,
    syncTokenConfigured: hasKvToken || Boolean(env.IG_SYNC_TOKEN),
    data
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.PRIVATE_GALLERIES_KV) {
    return jsonResponse({ error: 'PRIVATE_GALLERIES_KV no está vinculado en el Worker.' }, 503);
  }

  const bearer = extractBearerToken(request);
  let authorized = false;

  if (bearer) {
    authorized = await verifySyncToken(bearer, env);
  } else {
    if (!isSameOriginRequest(request)) {
      return jsonResponse({ error: 'Origen no permitido.' }, 403);
    }
    const admin = await requireAdminSession(request, env);
    authorized = Boolean(admin);
  }

  if (!authorized) {
    return jsonResponse({ error: 'No autorizado.' }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return jsonResponse({ error: 'Cuerpo JSON inválido.' }, 400);
  }

  let existing = null;
  try {
    const raw = await env.PRIVATE_GALLERIES_KV.get(IG_DASHBOARD_KV_KEY);
    if (raw) existing = JSON.parse(raw);
  } catch (e) {}

  const merged = sanitizeSnapshot(body || {}, existing);
  await env.PRIVATE_GALLERIES_KV.put(IG_DASHBOARD_KV_KEY, JSON.stringify(merged));

  return jsonResponse({
    ok: true,
    updatedAt: merged.updatedAt,
    historyDays: merged.dailyHistory.length,
    followersCount: merged.profile.followersCount,
    recentPostsCount: merged.recentPosts.length
  });
}

export async function onRequestPatch(context) {
  const { request, env } = context;
  if (!env.PRIVATE_GALLERIES_KV) {
    return jsonResponse({ error: 'PRIVATE_GALLERIES_KV no está vinculado en el Worker.' }, 503);
  }
  if (!isSameOriginRequest(request)) {
    return jsonResponse({ error: 'Origen no permitido.' }, 403);
  }
  const admin = await requireAdminSession(request, env);
  if (!admin) {
    return jsonResponse({ error: 'No autorizado.' }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return jsonResponse({ error: 'Cuerpo JSON inválido.' }, 400);
  }

  const updates = Array.isArray(body && body.updates)
    ? body.updates
    : body && body.postId
      ? [{ postId: body.postId, views: body.views }]
      : [];

  if (!updates.length) {
    return jsonResponse({ error: 'Debes indicar postId y views.' }, 400);
  }

  let existing = null;
  try {
    const raw = await env.PRIVATE_GALLERIES_KV.get(IG_DASHBOARD_KV_KEY);
    if (raw) existing = JSON.parse(raw);
  } catch (e) {}

  if (!existing || !Array.isArray(existing.recentPosts)) {
    return jsonResponse({ error: 'No hay snapshot de Instagram guardado todavía.' }, 404);
  }

  const updateMap = new Map();
  for (const u of updates.slice(0, 30)) {
    if (!u || !u.postId) continue;
    updateMap.set(String(u.postId).trim(), toNullableNonNegInt(u.views));
  }

  let matchedCount = 0;
  const recentPosts = existing.recentPosts.map((p) => {
    const pid = String(p && p.id ? p.id : '');
    if (!updateMap.has(pid)) return p;
    matchedCount += 1;
    const nextViews = updateMap.get(pid);
    return {
      ...p,
      views: nextViews,
      viewsSource: nextViews === null ? '' : 'manual'
    };
  });

  if (!matchedCount) {
    return jsonResponse({ error: 'Publicación no encontrada en el snapshot actual.' }, 404);
  }

  const baseFolders = Array.isArray(existing.folderStats) ? existing.folderStats : [];
  const folderStats = recomputeFolderViews(baseFolders, recentPosts);

  const updated = {
    ...existing,
    viewsUpdatedAt: new Date().toISOString(),
    recentPosts,
    folderStats
  };

  await env.PRIVATE_GALLERIES_KV.put(IG_DASHBOARD_KV_KEY, JSON.stringify(updated));

  return jsonResponse({
    ok: true,
    updatedCount: matchedCount,
    data: updated
  });
}
