import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/register"];

function isPublic(path: string) {
  return PUBLIC_PATHS.includes(path) || path.startsWith("/auth/");
}

/** Only follow same-site relative paths after login (stops open redirects). */
function safeNext(value: string | null): string {
  if (value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")) return value;
  return "/";
}

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies) => {
        cookies.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Refreshes the session cookie when needed. If Supabase can't be reached we treat the user as
  // signed out for this request; the client app still works offline from its own cache.
  let signedIn = false;
  try {
    const { data } = await supabase.auth.getUser();
    signedIn = Boolean(data.user);
  } catch {
    signedIn = false;
  }

  const { pathname, search } = request.nextUrl;
  const redirect = (to: URL) => {
    const res = NextResponse.redirect(to);
    response.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };

  if (!signedIn && !isPublic(pathname)) {
    const to = request.nextUrl.clone();
    to.pathname = "/login";
    to.search = "";
    to.searchParams.set("next", pathname + search);
    return redirect(to);
  }
  if (signedIn && PUBLIC_PATHS.includes(pathname)) {
    const to = request.nextUrl.clone();
    const next = safeNext(request.nextUrl.searchParams.get("next"));
    to.pathname = next.split("?")[0];
    to.search = next.includes("?") ? "?" + next.split("?").slice(1).join("?") : "";
    return redirect(to);
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|icons/|favicon.ico|manifest.json|sw.js|workbox-.*|worker-.*|.*\\.(?:png|jpg|jpeg|svg|ico|webp|js|map)$).*)",
  ],
};
