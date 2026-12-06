import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  getCurrentUser,
  renewSession,
  sessionCookie,
  setSessionCookie,
} from "@/lib/session";

export async function GET() {
  try {
    const user = await getCurrentUser();

    if (!user) {
      const response = NextResponse.json({ user: null }, { status: 401 });
      response.headers.set("Cache-Control", "no-store");
      setSessionCookie(response, "", 0);
      return response;
    }

    const response = NextResponse.json({ user: user });
    response.headers.set("Cache-Control", "no-store");

    // checking the session also counts as activity, so renew it when needed
    const cookieStore = await cookies();
    const cookie = cookieStore.get(sessionCookie);

    if (cookie) {
      const renewed = await renewSession(cookie.value);

      if (renewed) {
        setSessionCookie(response, renewed.token, renewed.seconds);
      }
    }

    return response;
  } catch {
    return NextResponse.json(
      { message: "The account service is unavailable." },
      { status: 503 },
    );
  }
}
