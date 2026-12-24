// Phase 2 test script — run while the server is up on :3000
// (from the repo root: npm run dev --prefix server, or full `npm run dev`)
// Usage: node test-phase2.mjs
// Needs Node 18+ (global fetch). Manual cookie jar — no test framework.
// NOTE: the limiter allows 10 failed auth attempts / 15 min / IP, so don't
// spam this script in a loop; one run is ~4 counted failures max.

const BASE = 'http://localhost:3000/api';
let cookie = '';

function setCookie(headerValue) {
  if (!headerValue) return;
  // A cleared cookie looks like: auth_token=; Expires=…; HttpOnly …
  const m = headerValue.split('; ').find((c) => c.startsWith('auth_token='));
  if (!m) return;
  const value = m.slice('auth_token='.length);
  cookie = value ? m : ''; // empty value → cookie was cleared
}

async function call(method, path, body, useCookie = true) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(useCookie && cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  setCookie(res.headers.get('set-cookie'));
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* 204 — no body */
  }
  console.log(`${method} ${path} → ${res.status}`, data ?? '');
  return res.status;
}

const email = `test${Date.now()}@example.com`;
let passed = 0;
function check(label, cond) {
  console.log(cond ? `  ✅ ${label}` : `  ❌ ${label}`);
  if (cond) passed++;
}

console.log('── health ──');
const h = await call('GET', '/health');
check('health responds (200 connected / 503 degraded)', h === 200 || h === 503);

console.log('── validation ──');
let s = await call('POST', '/auth/signup', { name: 'X' }); // missing fields
check('bad signup body → 400', s === 400);
s = await call('POST', '/auth/login', { email: 'nope', password: '1234' });
check('bad login body (invalid email) → 400', s === 400);

console.log('── signup + session ──');
s = await call('POST', '/auth/signup', {
  name: 'Test Interviewer',
  email,
  password: 'supersecret1',
  role: 'interviewer',
});
check('signup → 201 + auth cookie set', s === 201 && cookie.length > 0);
s = await call('GET', '/auth/me');
check('GET /auth/me with cookie → 200', s === 200);

console.log('── duplicate email ──');
s = await call('POST', '/auth/signup', {
  name: 'Again',
  email,
  password: 'supersecret1',
  role: 'candidate',
});
check('duplicate signup → 409', s === 409);

cookie = '';
console.log('── login ──');
s = await call('POST', '/auth/login', { email, password: 'supersecret1' });
check('login → 200 + cookie', s === 200 && cookie.length > 0);
s = await call('POST', '/auth/login', { email, password: 'WRONG' });
check('wrong password → 401 (same message as unknown email — no enumeration)', s === 401);

console.log('── /auth/me guards ──');
cookie = '';
s = await call('GET', '/auth/me', undefined, false);
check('me without cookie → 401', s === 401);
s = await call('POST', '/auth/login', { email, password: 'supersecret1' });
s = await call('GET', '/auth/me');
check('me after fresh login → 200', s === 200);

console.log('── logout ──');
s = await call('POST', '/auth/logout');
check('logout → 204 + cookie cleared', s === 204 && cookie === '');
s = await call('GET', '/auth/me', undefined, false);
check('me after logout → 401', s === 401);

console.log(`\n${passed}/10 checks passed`);
process.exit(passed === 10 ? 0 : 1);
