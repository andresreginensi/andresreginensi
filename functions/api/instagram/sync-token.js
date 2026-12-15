import {
  bytesToHex,
  hashSecretPbkdf2,
  isSameOriginRequest,
  jsonResponse,
  requireAdminSession
} from '../../_lib/security.js';
import { IG_SYNC_TOKEN_KV_KEY } from './stats.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!isSameOriginRequest(request)) {
    return jsonResponse({ error: 'Origen no permitido.' }, 403);
  }

  const admin = await requireAdminSession(request, env);
  if (!admin) {
    return jsonResponse({ error: 'No autorizado.' }, 401);
  }

  if (!env.PRIVATE_GALLERIES_KV) {
    return jsonResponse(
      { error: 'PRIVATE_GALLERIES_KV no está vinculado en Cloudflare Workers.' },
      503
    );
  }

  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const rawToken = `ig_sync_${bytesToHex(randomBytes)}`;
  const hash = await hashSecretPbkdf2(rawToken);

  await env.PRIVATE_GALLERIES_KV.put(
    IG_SYNC_TOKEN_KV_KEY,
    JSON.stringify({
      hash,
      createdAt: Date.now(),
      createdBy: admin.username || 'admin'
    })
  );

  const endpoint = new URL('/api/instagram/stats', request.url).toString();
  return jsonResponse({
    ok: true,
    token: rawToken,
    endpoint,
    note: 'Guarda este token ahora; por seguridad solo se muestra una vez y en servidor solo se conserva su hash PBKDF2.'
  });
}
