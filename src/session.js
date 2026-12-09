let csrf = "";
let provider = null;
let base = "/api";
export const setCsrf = (value) => {
  csrf = value || "";
};
export const getCsrf = () => csrf;
export const configureTransport = ({
  apiBase = "/api",
  getAccessToken = null,
} = {}) => {
  if (!apiBase.startsWith("/") || apiBase.startsWith("//"))
    throw Error("Use same-origin API base");
  base = apiBase;
  provider = getAccessToken;
};
export async function authorizedFetch(path, options = {}) {
  const token = provider ? await provider() : null;
  return fetch(base + path, {
    credentials: "same-origin",
    signal: AbortSignal.timeout(20000),
    ...options,
    headers: {
      "X-CSRF-Token": csrf,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...options.headers,
    },
  });
}
