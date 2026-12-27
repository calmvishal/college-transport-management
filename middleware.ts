import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

/**
 * Defense-in-depth middleware for page routes.
 * Real authorization is always enforced independently in API routes via
 * lib/apiAuth.ts and lib/permissions.ts.
 */
export default withAuth(
  function middleware(req) {
    const { pathname } = req.nextUrl;
    const role = req.nextauth.token?.role as string | undefined;
    const coordRoutes = (req.nextauth.token?.coordinatorRoutes as string[] | undefined) || [];

    if (pathname.startsWith("/student") && role !== "student") {
      return NextResponse.redirect(new URL("/login", req.url));
    }
    if (pathname.startsWith("/driver") && role !== "driver") {
      return NextResponse.redirect(new URL("/login", req.url));
    }
    if (pathname.startsWith("/incharge") && role !== "incharge") {
      return NextResponse.redirect(new URL("/login", req.url));
    }
    if (pathname.startsWith("/coordinator") && !(role === "incharge" || coordRoutes.length > 0)) {
      return NextResponse.redirect(new URL("/login", req.url));
    }
    return NextResponse.next();
  },
  {
    callbacks: {
      authorized: ({ token }) => !!token,
    },
  }
);

export const config = {
  matcher: ["/student/:path*", "/driver/:path*", "/incharge/:path*", "/coordinator/:path*", "/profile/:path*"],
};
