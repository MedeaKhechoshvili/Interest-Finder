import "server-only";

// this address is only used on the server
export async function backendRequest(
  path: string,
  method: string,
  body?: string,
  token?: string,
  contentType = "application/json",
  clientIp?: string,
) {
  let apiUrl = process.env.BACKEND_API_URL;

  if (!apiUrl) {
    apiUrl = "http://127.0.0.1:8000/api/v1";
  }

  if (apiUrl.endsWith("/")) {
    apiUrl = apiUrl.slice(0, -1);
  }

  const headers = new Headers();
  headers.set("Content-Type", contentType);

  if (token) {
    headers.set("Authorization", "Bearer " + token);
  }

  // lets the backend rate limit each visitor instead of this server as a whole
  if (clientIp) {
    headers.set("X-Forwarded-For", clientIp);
  }

  const response = await fetch(apiUrl + path, {
    method: method,
    headers: headers,
    body: body,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });

  return response;
}

// the backend sends error messages inside an error object
export async function backendError(response: Response) {
  try {
    const data = await response.json();

    // a rule the backend wrote itself, like a weak password, is clearer than
    // the general validation message
    const reason = validationReason(data.error);
    if (reason) {
      return reason;
    }

    if (data.error && typeof data.error.message === "string") {
      return data.error.message;
    }
  } catch {
    return "The service could not complete the request.";
  }

  return "The service could not complete the request.";
}

// the first reason from one of the backend's own rules, or null
function validationReason(error: unknown) {
  if (!error || typeof error !== "object") {
    return null;
  }

  const { code, details } = error as { code?: unknown; details?: unknown };
  if (code !== "VALIDATION_ERROR" || !Array.isArray(details)) {
    return null;
  }

  for (const detail of details) {
    if (
      detail &&
      detail.type === "value_error" &&
      typeof detail.msg === "string"
    ) {
      const text = detail.msg.replace(/^Value error, /, "").trim();
      if (text) {
        return /[.!?]$/.test(text) ? text : text + ".";
      }
    }
  }

  return null;
}

// the visitor's address as seen by the nearest proxy. the last entry is the one
// our own hosting added, so it cannot be set by the visitor
export function getClientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");

  if (!forwarded) {
    return undefined;
  }

  const parts = forwarded.split(",");
  const last = parts[parts.length - 1].trim();

  if (!last || last.length > 64) {
    return undefined;
  }

  return last;
}

// do not accept cookie changes from another website
export function isSameOrigin(request: Request) {
  let appOrigin = process.env.APP_ORIGIN;

  if (!appOrigin) {
    const url = new URL(request.url);
    appOrigin = url.origin;
  }

  const requestOrigin = request.headers.get("origin");

  if (requestOrigin !== appOrigin) {
    return false;
  }

  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return false;
  }

  return true;
}
