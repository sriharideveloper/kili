/**
 * Server-side Simli session token minter: POST /api/simli-token
 * Keeps SIMLI_API_KEY strictly on the server while minting short-lived WebRTC tokens
 * driven by our Sarvam Bulbul v3 PCM16 audio stream.
 */

const SIMLI_BASE = 'https://api.simli.ai';
// Official Simli preset faces (override anytime via .env or Companion Studio UI)
const DEFAULT_FEMALE_FACE = '8b1a04c8-b548-452f-bf7f-04907ea9720f'; // Lina
const DEFAULT_MALE_FACE = '99767950-9d68-4783-a305-9118006d3363'; // Mateo

function resolveSimliKey(req) {
  // Simli is 100% BYOK — NEVER fall back to a shared server SIMLI_API_KEY
  const headerKey = req.headers['x-simli-key'];
  if (typeof headerKey === 'string' && headerKey.trim().length > 8) {
    return headerKey.trim();
  }
  return '';
}

function resolveFaceId(gender, requestedFaceId) {
  const explicit = typeof requestedFaceId === 'string' ? requestedFaceId.trim() : '';
  if (explicit) return explicit;
  if (gender === 'male') {
    return (process.env.SIMLI_FACE_ID_MALE || process.env.SIMLI_FACE_ID || DEFAULT_MALE_FACE).trim();
  }
  return (process.env.SIMLI_FACE_ID_FEMALE || process.env.SIMLI_FACE_ID || DEFAULT_FEMALE_FACE).trim();
}

export function getSimliStatus(req) {
  const configured = Boolean(resolveSimliKey(req));
  const femaleFaceId = resolveFaceId('female', '');
  const maleFaceId = resolveFaceId('male', '');
  return {
    configured,
    byokOnly: true,
    hasFemaleFace: Boolean(femaleFaceId),
    hasMaleFace: Boolean(maleFaceId),
    defaultFaceFemale: femaleFaceId || undefined,
    defaultFaceMale: maleFaceId || undefined,
  };
}

export async function mintSimliToken({ req, body }) {
  const apiKey = resolveSimliKey(req);
  if (!apiKey) {
    return {
      status: 401,
      payload: {
        error: 'Simli video avatar is BYOK. Paste your own Simli API key in Settings (50 free min/mo at app.simli.com).',
        needsKey: true,
      },
    };
  }

  const gender = body?.gender === 'male' ? 'male' : 'female';
  const faceId = resolveFaceId(gender, body?.faceId);
  if (!faceId) {
    return {
      status: 400,
      payload: {
        error: `Missing Simli Face ID for ${gender === 'male' ? 'Him' : 'Her'}. Paste a faceId from app.simli.com in Companion Studio or .env.`,
        needsFaceId: true,
      },
    };
  }

  try {
    const upstream = await fetch(`${SIMLI_BASE}/compose/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-simli-api-key': apiKey,
      },
      body: JSON.stringify({
        faceId,
        handleSilence: true,
        maxSessionLength: 600,
        maxIdleTime: 180,
        audioInputFormat: 'pcm16',
      }),
    });

    const data = await upstream.json().catch(async () => ({ error: await upstream.text().catch(() => 'Simli error') }));
    if (!upstream.ok) {
      return {
        status: upstream.status,
        payload: {
          error: data?.detail || data?.error || data?.message || 'Failed to mint Simli session token',
        },
      };
    }

    if (!data?.session_token) {
      return {
        status: 502,
        payload: { error: 'Simli did not return a session_token' },
      };
    }

    return {
      status: 200,
      payload: {
        ok: true,
        session_token: data.session_token,
        faceId,
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
      },
    };
  } catch (err) {
    return {
      status: 502,
      payload: { error: err instanceof Error ? err.message : 'Network error calling Simli' },
    };
  }
}
