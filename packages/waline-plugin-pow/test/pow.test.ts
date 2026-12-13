import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import pluginPow from '../src/index.ts';

const env = { POW_SECRET: 'test', POW_MAX: '16' };

function fixture() {
  const { middlewares } = pluginPow(env);
  assert.ok(middlewares);
  const [middleware] = middlewares;
  type TestContext = Parameters<typeof middleware>[0] & { passed?: boolean };
  return async (
    action: string,
    pow?: unknown,
    userInfo: TestContext['state']['userInfo'] = {},
    path = '/api/comment',
  ) => {
    const input = { pow };
    const ctx: TestContext = {
      method: action.toUpperCase(),
      path,
      controller: path.slice(5),
      app: {
        logics: {
          base: class {
            referrerCheck() {
              return true;
            }
          },
        },
      },
      action,
      status: 404,
      throw(status) {
        throw new Error(String(status));
      },
      state: { userInfo },
      post: () => input,
      set: (name, value) =>
        assert.deepEqual([name, value], ['Cache-Control', 'no-store']),
    };
    await middleware(ctx, async () => {
      if (action === 'post' && path === '/api/comment')
        assert.ok(!('pow' in input));
      ctx.passed = true;
    });
    return ctx;
  };
}

async function solve(request: ReturnType<typeof fixture>) {
  const { body } = await request('get', undefined, {}, '/api/pow');
  assert.ok(body && body.errno === 0);
  const { salt, max, expires, challenge, signature } = body.data;
  for (let answer = 0; answer < max; answer++) {
    if (
      createHash('sha256').update(`${salt}:${answer}`).digest('base64url') ===
      challenge
    )
      return { salt, answer, expires, signature };
  }
  assert.fail('No solution');
}

test('only consumes an authentic solution once, even with concurrent submissions', async () => {
  const request = fixture();
  const proof = await solve(request);
  for (const invalid of [
    undefined,
    {},
    { ...proof, answer: (proof.answer + 1) % 16 },
    { ...proof, answer: String(proof.answer) },
    { ...proof, expires: proof.expires - 1 },
    { ...proof, signature: 'x'.repeat(43) },
    { ...proof, salt: ['bad'] },
  ])
    assert.equal((await request('post', invalid)).status, 403);
  const results = await Promise.all([
    request('post', proof),
    request('post', proof),
  ]);
  assert.equal(results.filter((r) => r.passed).length, 1);
  assert.equal(results.filter((r) => r.status === 403).length, 1);
});

test('expires even an unused solution', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const request = fixture();
  const proof = await solve(request);
  t.mock.timers.tick(120000);
  assert.equal((await request('post', proof)).status, 403);
});

test('allows authenticated creation and unrelated actions', async () => {
  const request = fixture();
  assert.ok((await request('post', undefined, { objectId: 1 })).passed);
  assert.ok((await request('put')).passed);
  assert.ok((await request('get')).passed);
  assert.ok((await request('post', undefined, {}, '/api/pow')).passed);
});

test('disabled without a secret and rejects invalid settings', () => {
  assert.deepEqual(pluginPow({}), {});
  assert.throws(() => pluginPow({ ...env, POW_MAX: '4097' }));
  assert.throws(() => pluginPow({ ...env, POW_TTL: '0' }));
});
