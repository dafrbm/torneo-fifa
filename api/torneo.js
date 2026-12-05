import { createHash, timingSafeEqual, randomBytes } from 'node:crypto';

// Variables que crea la integración de Upstash en Vercel (se aceptan ambos nombres)
const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const ADMIN_PIN = process.env.ADMIN_PIN || '';

const K_VER = 'torneo:version';
const K_STATE = 'torneo:estado';
const MAX_PLAYERS = 16;
const STARS = ['', '5', '4.5', '4', '3.5', '3', '2.5', '2', '1.5', '1'];
const MAX_BYTES = 900_000;

// Escritura condicionada a la versión: evita que un cambio pise otro hecho en paralelo
const CAS = `
local v = tonumber(redis.call('GET', KEYS[1]) or '0')
if v ~= tonumber(ARGV[1]) then return {0, v} end
redis.call('SET', KEYS[2], ARGV[2])
return {1, redis.call('INCR', KEYS[1])}`;

const fresh = () => ({
  v: 2, reg: true, cfg: { groups: 0, ko: 0 }, players: [],
  swiss: { n: 3, rounds: [], tb: {}, closed: false, rank: null }, groups: null, ko: null,
});

async function redis(cmd) {
  const r = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

async function read() {
  const [v, s] = await redis(['MGET', K_VER, K_STATE]);
  return { version: Number(v || 0), state: s ? JSON.parse(s) : null };
}

async function write(version, state) {
  const [ok, v] = await redis(['EVAL', CAS, '2', K_VER, K_STATE, String(version), JSON.stringify(state)]);
  return { ok: Number(ok) === 1, version: Number(v) };
}

const digest = s => createHash('sha256').update(String(s)).digest();
function pinOk(pin) {
  if (!ADMIN_PIN || typeof pin !== 'string' || !pin) return false;
  return timingSafeEqual(digest(pin), digest(ADMIN_PIN));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

async function register(body) {
  const name = clean(body.name, 30);
  const team = clean(body.team, 40);
  const stars = STARS.includes(body.stars) ? body.stars : '';
  if (!name || !team) return [400, { error: 'Escribe tu nombre y el equipo que postulas.' }];

  for (let i = 0; i < 5; i++) {
    const cur = await read();
    const state = cur.state || fresh();
    if (state.reg === false) return [403, { error: 'Las inscripciones están cerradas.' }];
    if (state.swiss?.rounds?.length) return [403, { error: 'El torneo ya empezó.' }];
    if (state.players.length >= MAX_PLAYERS) return [403, { error: `Ya hay ${MAX_PLAYERS} inscritos, el máximo del torneo.` }];
    if (state.players.some(p => p.name.trim().toLowerCase() === name.toLowerCase()))
      return [409, { error: 'Ya hay alguien inscrito con ese nombre.' }];
    state.players.push({ id: 'p' + Date.now().toString(36) + randomBytes(2).toString('hex'), name, team, stars });
    const w = await write(cur.version, state);
    if (w.ok) return [200, { version: w.version, state }];
  }
  return [503, { error: 'Mucha gente inscribiéndose al tiempo. Intenta de nuevo.' }];
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!REDIS_URL || !REDIS_TOKEN)
    return res.status(500).json({ error: 'Falta conectar la base de datos Upstash Redis al proyecto en Vercel.' });

  try {
    if (req.method === 'GET') return res.status(200).json(await read());
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido.' });

    const body = req.body || {};
    const admin = pinOk(req.headers['x-admin-pin']);

    if (body.action === 'login') {
      if (!ADMIN_PIN) return res.status(500).json({ error: 'Falta la variable ADMIN_PIN en Vercel.' });
      if (admin) return res.status(200).json({ ok: true });
      await sleep(800);
      return res.status(401).json({ error: 'PIN incorrecto.' });
    }

    if (body.action === 'inscribir') {
      const [status, out] = await register(body);
      return res.status(status).json(out);
    }

    if (body.action === 'guardar') {
      if (!admin) return res.status(401).json({ error: 'Se necesita el PIN de administrador.' });
      const { state, version } = body;
      if (!state || !Array.isArray(state.players) || state.players.length > MAX_PLAYERS || !state.swiss)
        return res.status(400).json({ error: 'Estado del torneo inválido.' });
      if (JSON.stringify(state).length > MAX_BYTES) return res.status(413).json({ error: 'Estado demasiado grande.' });
      const w = await write(Number(version) || 0, state);
      if (!w.ok) return res.status(409).json({ error: 'Conflicto de versión.', ...(await read()) });
      return res.status(200).json({ version: w.version });
    }

    return res.status(400).json({ error: 'Acción desconocida.' });
  } catch (e) {
    return res.status(502).json({ error: 'No se pudo conectar con la base de datos.' });
  }
}
