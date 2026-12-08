export function isSameOrigin(request: Request, configuredOrigin?: string) {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return false;
  const url = new URL(request.url);
  const host = request.headers.get("host");
  if (host && !/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::[0-9]+)?$/i.test(host))
    return false;
  const expected =
    configuredOrigin ?? (host ? `${url.protocol}//${host}` : url.origin);
  return request.headers.get("origin") === expected;
}
