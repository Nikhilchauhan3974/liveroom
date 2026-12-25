/**
 * LiveRoom smoke test — run against the deployed backend:
 *   node smoke-test.mjs [BASE_URL]
 * Default base: https://liveroom-v0w7.onrender.com
 *
 * Flow:
 *   1. Register an Interviewer + a Candidate (unique emails per run)
 *   2. Create a room (interviewer)
 *   3. Candidate joins via invite code
 *   4. 200 OK on GET room + GET/POST messages
 *   5. 403 when Candidate reads Interviewer's private notes
 *   6. Status update + request-to-start
 * Exit code 0 = all pass, 1 = any fail.
 */

const BASE = (process.argv[2] ?? 'https://liveroom-v0w7.onrender.com').replace(/\/+$/, '');
const runId = Date.now().toString(36);

let passed = 0;
let failed = 0;
const cookieStore = { interviewer: '', candidate: '' };

function ok(label) {
  passed += 1;
  console.log(`  \u2713 ${label}`);
}
function fail(label, detail) {
  failed += 1;
  console.error(`  \u2717 ${label} — ${detail}`);
}

async function api(path, { method = 'GET', body, role } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'include',
  });
  // capture the set-cookie for the authenticated calls below
  const setCookies = res.headers.getSetCookie?.() ?? [];
  if (role && setCookies.length > 0) {
    cookieStore[role] = setCookies
      .filter((c) => c.startsWith('auth_token='))
      .map((c) => c.split(';')[0])
      .join('; ') || cookieStore[role];
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* 204 / non-JSON */
  }
  return { status: res.status, json };
}

async function authed(path, role, { method = 'GET', body } = {}) {
  const cookie = role === 'interviewer' ? cookieStore.interviewer : cookieStore.candidate;
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: `auth_token=${cookie ? cookie.split(';').map((p) => p.trim())[0] : ''}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
}

console.log(`\nLiveRoom smoke test → ${BASE}\n`);

// 0. Health
{
  const h = await api('/api/health');
  h.status === 200 && h.json?.status === 'ok'
    ? ok(`health: ${JSON.stringify({ status: h.json.status, mongo: h.json.mongo })}`)
    : fail('health', `status=${h.status} body=${JSON.stringify(h.json)}`);
}

// 1. Register interviewer + candidate
let room, candidate;
{
  const emailI = `interviewer-${runId}@liveroom.test`;
  const emailC = `candidate-${runId}@liveroom.test`;
  const regI = await api('/api/auth/register', { method: 'POST', role: 'interviewer', body: { name: 'Smoke Interviewer', email: emailI, password: 'Password123!', role: 'interviewer' } });
  regI.status === 201 ? ok('register interviewer (POST /api/auth/register)') : fail('register interviewer', `status=${regI.status} ${JSON.stringify(regI.json)}`);

  const regC = await api('/api/auth/register', { method: 'POST', role: 'candidate', body: { name: 'Smoke Candidate', email: emailC, password: 'Password123!', role: 'candidate' } });
  regC.status === 201 ? ok('register candidate') : fail('register candidate', `status=${regC.status} ${JSON.stringify(regC.json)}`);

  candidate = regC.json?.user;

  // 2. Create room
  const created = await authed('/api/rooms', 'interviewer', {
    method: 'POST',
    body: {
      title: `Smoke ${runId}`,
      purpose: 'smoke test',
      scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
      durationMinutes: 30,
      eligibility: { camera: true, audio: true, screenShare: false },
      allowedEmails: [emailC],
    },
  });
  if (created.status === 201) {
    room = created.json?.room;
    ok(`create room (inviteCode=${room?.inviteCode})`);
  } else {
    fail('create room', `status=${created.status} ${JSON.stringify(created.json)}`);
  }
}

if (room) {
  const rid = room.id ?? room._id;
  if (!rid || room.id === undefined || room._id === undefined) {
    fail('dual id contract', `room JSON missing id/_id strings: ${JSON.stringify({ id: room.id, _id: room._id })}`);
  } else {
    ok('room response carries both id and _id as strings');
  }

  // 3. Candidate joins via invite code
  const join = await authed('/api/rooms/join', 'candidate', { method: 'POST', body: { inviteCode: room.inviteCode } });
  join.status === 200 ? ok('candidate joins by invite code') : fail('join by invite code', `status=${join.status} ${JSON.stringify(join.json)}`);

  // 4. 200s on room + messages
  const getRoom = await authed(`/api/rooms/${rid}`, 'candidate');
  getRoom.status === 200 ? ok('GET room (participant) = 200') : fail('GET room', `status=${getRoom.status}`);

  const sendMsg = await authed(`/api/rooms/${rid}/messages`, 'candidate', { method: 'POST', body: { text: 'Hello from the smoke test' } });
  sendMsg.status === 201 ? ok('POST message = 201') : fail('POST message', `status=${sendMsg.status} ${JSON.stringify(sendMsg.json)}`);

  const getMsgs = await authed(`/api/rooms/${rid}/messages`, 'interviewer');
  getMsgs.status === 200 && Array.isArray(getMsgs.json?.messages)
    ? ok(`GET messages = 200 (${getMsgs.json.messages.length} msg(s))`)
    : fail('GET messages', `status=${getMsgs.status}`);

  // 5. Candidate reads interviewer's private notes → 403
  const notesDenied = await authed(`/api/rooms/${rid}/notes`, 'candidate');
  notesDenied.status === 403
    ? ok('candidate GET notes = 403 (denied)')
    : fail('candidate GET notes should be 403', `status=${notesDenied.status} ${JSON.stringify(notesDenied.json)}`);

  const ratingDenied = await authed(`/api/rooms/${rid}/rating`, 'candidate');
  ratingDenied.status === 403
    ? ok('candidate GET rating = 403 (denied)')
    : fail('candidate GET rating should be 403', `status=${ratingDenied.status}`);

  // 6. Request-to-start + status update
  const reqStart = await authed(`/api/rooms/${rid}/request-start`, 'candidate', { method: 'POST' });
  reqStart.status === 200 && reqStart.json?.room?.startRequestedByCandidate === true
    ? ok('candidate POST request-start → flag set')
    : fail('request-start', `status=${reqStart.status} ${JSON.stringify(reqStart.json)}`);

  const live = await authed(`/api/rooms/${rid}/status`, 'interviewer', { method: 'PATCH', body: { status: 'live' } });
  live.status === 200 && live.json?.room?.status === 'live'
    ? ok('interviewer PATCH status → live')
    : fail('PATCH status', `status=${live.status} ${JSON.stringify(live.json)}`);

  const completed = await authed(`/api/rooms/${rid}/status`, 'interviewer', { method: 'PATCH', body: { status: 'completed' } });
  completed.status === 200 ? ok('interviewer PATCH status → completed') : fail('PATCH completed', `status=${completed.status}`);

  const notesOk = await authed(`/api/rooms/${rid}/notes`, 'interviewer');
  notesOk.status === 200 ? ok('interviewer GET notes = 200') : fail('interviewer GET notes', `status=${notesOk.status}`);
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
