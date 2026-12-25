/** Tells pages their own address, so sign-in can come back to it. */
import { NextResponse, type NextRequest } from "next/server";

export function proxy(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-page", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/((?!_next/|api/|files/|kb/|favicon|icon-|badge-|apple-icon|sw\\.js|manifest).*)"] };
