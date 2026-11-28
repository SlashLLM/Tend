import { timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';

/** Vercel cron requests carry `Authorization: Bearer $CRON_SECRET`. No secret configured → always refuse. */
export function cronAuthorised(req: NextRequest, secret = process.env.CRON_SECRET): boolean {
  if (!secret) return false;
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
