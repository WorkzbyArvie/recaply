import { NextResponse, type NextRequest } from "next/server";

// CSRF defence for cookie auth: state-changing API calls must come from our own origin.
// Session validity itself is checked in each route via getAuthUserId() (DB lookup).
export function middleware(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return NextResponse.next();
  const origin = req.headers.get("origin");
  if (!origin || origin !== req.nextUrl.origin) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
