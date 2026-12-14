import { NextResponse } from 'next/server';

// Sage is a single-user loopback app. Reject requests from other sites before
// reading learning data, accepting uploads, or using the local Codex account.
export function proxy(request: Request) {
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  if (site === 'same-origin') return NextResponse.next();
  if (site === 'cross-site' || site === 'same-site' || origin === 'null') {
    return NextResponse.json({ error: 'Open Sage directly.' }, { status: 403 });
  }

  // Older browsers may send Origin without Fetch Metadata. Local clients
  // such as the integration tests can also omit both headers.
  if (origin) {
    try {
      const source = new URL(origin);
      if (source.origin === origin && source.host === request.headers.get('host')) {
        return NextResponse.next();
      }
    } catch {
      // Invalid origins cannot establish a trusted browser context.
    }
    return NextResponse.json({ error: 'Open Sage directly.' }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: '/api/:path*' };
