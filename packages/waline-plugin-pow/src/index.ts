import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import type { Context, Next } from 'koa';

interface Challenge {
  salt: string;
  challenge: string;
  max: number;
  expires: number;
  signature: string;
}

interface PowContext extends Pick<Context, 'method' | 'path' | 'status'> {
  readonly controller: string;
  readonly action: string;
  app: {
    logics: { base: new (ctx: PowContext) => { referrerCheck(): boolean } };
  };
  state: { userInfo?: { objectId?: string | number } };
  post(): { pow?: unknown };
  set(name: string, value: string): void;
  throw(status: number): never;
  body?: { errno: 0; data: Challenge } | { errno: 403; errmsg: string };
}

type PowMiddleware = (ctx: PowContext, next: Next) => Promise<void>;

const capacity = 10000;

export default function pluginPow(
  env: Record<string, string | undefined> = process.env,
): { middlewares?: [PowMiddleware] } {
  if (env.POW_ENABLED !== 'true') return {};
  const max = Number(env.POW_MAX ?? 256);
  const ttl = Number(env.POW_TTL ?? 120);
  if (!Number.isInteger(max) || max < 1 || max > 4096)
    throw new Error('POW_MAX must be an integer from 1 to 4096');
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 86400)
    throw new Error('POW_TTL must be an integer from 1 to 86400');

  // Rotate the signing key whenever the replay cache is recreated.
  const secret = randomBytes(32);
  const used = new Map<string, number>();
  const now = () => Math.floor(Date.now() / 1000);
  const sign = (salt: string, answer: number, expires: number) =>
    createHmac('sha256', secret)
      .update(`v1:${salt}:${answer}:${expires}`)
      .digest('base64url');

  function issue(): Challenge {
    const salt = randomBytes(16).toString('base64url');
    const answer = randomInt(max);
    const expires = now() + ttl;
    const challenge = createHash('sha256')
      .update(`${salt}:${answer}`)
      .digest('base64url');
    return {
      salt,
      challenge,
      max,
      expires,
      signature: sign(salt, answer, expires),
    };
  }

  function consume(proof: unknown): boolean {
    if (!proof || typeof proof !== 'object') return false;
    const { salt, answer, expires, signature } = proof as Record<
      string,
      unknown
    >;
    const time = now();
    if (
      typeof salt !== 'string' ||
      !/^[\w-]{22}$/.test(salt) ||
      typeof answer !== 'number' ||
      !Number.isInteger(answer) ||
      answer < 0 ||
      answer >= max ||
      typeof expires !== 'number' ||
      !Number.isSafeInteger(expires) ||
      expires <= time ||
      expires > time + ttl ||
      typeof signature !== 'string' ||
      !/^[\w-]{43}$/.test(signature) ||
      !timingSafeEqual(
        Buffer.from(signature),
        Buffer.from(sign(salt, answer, expires)),
      )
    )
      return false;

    // Keep only consumed salts. Never evict a live proof to make room.
    for (const [key, expiry] of used) {
      if (expiry <= time) used.delete(key);
      else if (used.size < capacity) break;
    }
    if (used.has(salt) || used.size >= capacity) return false;
    used.set(salt, expires);
    return true;
  }

  return {
    middlewares: [
      async (ctx, next) => {
        if (ctx.method === 'GET' && ctx.path === '/api/pow') {
          // This standalone route does not run CommentLogic.__before().
          if (!new ctx.app.logics.base(ctx).referrerCheck()) ctx.throw(403);
          ctx.set('Cache-Control', 'no-store');
          ctx.body = { errno: 0, data: issue() };
          return;
        }
        if (ctx.controller !== 'comment' || ctx.action !== 'post')
          return next();
        const input = ctx.post();
        const proof = input.pow;
        if (!ctx.state.userInfo?.objectId && !consume(proof)) {
          ctx.status = 403;
          ctx.body = { errno: 403, errmsg: 'Invalid or expired PoW' };
          think.logger.error(
            proof === undefined ? 'Missing PoW' : 'Invalid or expired PoW',
          );
          return;
        }
        delete input.pow;
        return next();
      },
    ],
  };
}
