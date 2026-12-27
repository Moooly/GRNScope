/** Stream multipart bytes to FastAPI, which enforces the per-file limit. */
export async function forwardUpload(request: Request, path: string) {
  const backend = process.env.NEXT_INTERNAL_API_PROXY_TARGET || "http://127.0.0.1:8000";
  const headers = new Headers();
  for (const key of ["content-type", "content-length", "cookie", "x-grnscope-client-id"]) {
    const value = request.headers.get(key);
    if (value !== null) headers.set(key, value);
  }
  const options: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers,
    body: request.body,
    duplex: "half",
    signal: request.signal,
    redirect: "error",
    cache: "no-store",
  };

  try {
    const upstream = await fetch(new URL(path, backend), options);
    const responseHeaders = new Headers();
    const contentType = upstream.headers.get("content-type");
    if (contentType) responseHeaders.set("content-type", contentType);
    for (const cookie of upstream.headers.getSetCookie()) responseHeaders.append("set-cookie", cookie);
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    if (request.signal.aborted) throw error;
    return Response.json({ ok: false, errors: ["The upload service could not be reached."] }, { status: 502 });
  }
}
