import { NextResponse } from 'next/server';

/**
 * Redirect to a path on this site. The browser resolves it against the address it is on: behind Docker
 * or a proxy, the request URL a route handler sees has the server's own address (http://0.0.0.0:3000).
 */
export function relativeRedirect(path: string, status: 303 | 307 = 307) {
  return new NextResponse(null, { status, headers: { Location: path } });
}
