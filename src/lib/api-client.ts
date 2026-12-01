/**
 * API client terpusat untuk seluruh modul frontend.
 *
 * Disesuaikan dengan kontrak backend NestJS (lihat API_ENDPOINTS.md):
 * - Base URL : `NEXT_PUBLIC_API_URL` (prefix global `api/v1`) — dibaca lewat `src/lib/env.ts`
 * - Envelope : { success, statusCode, message, data, meta?, timestamp }  -> dikembalikan sebagai `data`
 * - Error    : { success: false, statusCode, error, message, fieldErrors?, traceId } -> dilempar sebagai ApiError
 * - Header   : Content-Type, Accept, Authorization: Bearer <jwt>, X-Trace-Id
 *
 * Konfigurasi (gap F1-C): TIDAK ada fallback ke localhost pada build production.
 * Bila `NEXT_PUBLIC_API_URL` kosong/tidak valid, request ditolak dengan pesan
 * konfigurasi yang jelas sebelum `fetch` dipanggil (bukan request ke URL kosong).
 */
import { API_BASE_URL as CONFIGURED_API_BASE_URL, API_CONFIG_ERROR } from "@/lib/env";
import { CONFIG_ERROR_MESSAGE } from "@/lib/env";
import { mapApiError } from "@/lib/error-mapping";

/** Base URL API (string kosong bila konfigurasi invalid — lihat `API_CONFIG_ERROR`). */
const API_BASE_URL = CONFIGURED_API_BASE_URL;

/** Melempar ApiError konfigurasi bila base URL tidak valid. */
function requireBaseUrl(): string {
  if (!API_BASE_URL) {
    throw new ApiError(0, API_CONFIG_ERROR ?? CONFIG_ERROR_MESSAGE);
  }
  return API_BASE_URL;
}

const TOKEN_KEY = "kodein_token";
const REFRESH_TOKEN_KEY = "kodein_refresh_token";

export interface ApiFieldError {
  field: string;
  message: string;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiResult<T> {
  data: T;
  meta?: PageMeta;
}

interface BackendEnvelope<T> {
  success: boolean;
  statusCode: number;
  message?: string | string[];
  error?: string;
  data?: T;
  meta?: PageMeta;
  fieldErrors?: ApiFieldError[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fieldErrors?: ApiFieldError[]
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

function setRefreshToken(token: string) {
  localStorage.setItem(REFRESH_TOKEN_KEY, token);
}

function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
}

/**
 * Decode payload JWT tanpa verifikasi tanda tangan (client-side saja).
 *
 * Dipakai untuk membaca klaim non-sensitif dari token yang baru diterbitkan
 * backend (mis. `roles`, `dataScope`) — bukan untuk otorisasi.
 */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "="));
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Trace ID per request (sesuai spesifikasi header X-Trace-Id backend). */
function newTraceId(): string {
  const rnd =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(16).slice(2) + Date.now().toString(16);
  return `req-${rnd}`;
}

function toMessage(body: BackendEnvelope<unknown> | Record<string, unknown>, status: number): string {
  const msg = (body as BackendEnvelope<unknown>).message;
  if (Array.isArray(msg)) return msg.join(", ");
  if (typeof msg === "string" && msg) return msg;
  const err = (body as BackendEnvelope<unknown>).error;
  if (typeof err === "string" && err) return err;
  return `Request failed with status ${status}`;
}

const AUTH_NO_REFRESH_PATHS = [
  "/auth/login",
  "/auth/mfa/verify",
  "/auth/mfa/setup",
  "/auth/mfa/enable",
  "/auth/refresh",
];

export interface ApiRequestOptions {
  /** Lewati refresh otomatis dan redirect ke /login saat 401 (mis. step-up auth TTE). */
  skipAuthRedirect?: boolean;
  /** Header tambahan per request (mis. X-API-Key untuk Turnstile Gateway). */
  headers?: Record<string, string>;
}

function isAuthNoRefreshPath(path: string): boolean {
  return AUTH_NO_REFRESH_PATHS.some((prefix) => path === prefix || path.startsWith(`${prefix}?`));
}

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  if (!API_BASE_URL) return null;
  try {
    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Trace-Id": newTraceId() },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as BackendEnvelope<{
      accessToken: string;
      refreshToken?: string;
    }>;
    const payload = (body?.data ?? body) as { accessToken?: string; refreshToken?: string };
    const accessToken = payload?.accessToken;
    if (!accessToken) return null;
    setToken(accessToken);
    if (payload?.refreshToken) setRefreshToken(payload.refreshToken);
    return accessToken;
  } catch {
    return null;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  allowRefresh = true,
  apiOptions: ApiRequestOptions = {}
): Promise<T> {
  return (await requestFull<T>(path, options, allowRefresh, apiOptions)).data;
}

/**
 * Mengirim request dan mengembalikan `{ data, meta }` sehingga modul
 * dengan pagination (patients, mcu, users, audit-log) tetap mendapat `meta`.
 */
async function requestFull<T>(
  path: string,
  options: RequestInit = {},
  allowRefresh = true,
  apiOptions: ApiRequestOptions = {}
): Promise<ApiResult<T>> {
  // Konfigurasi invalid -> tolak sebelum fetch (tidak ada fallback diam-diam).
  const url = `${requireBaseUrl()}${path}`;
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    Accept: "application/json",
    "X-Trace-Id": newTraceId(),
    ...((options.headers as Record<string, string>) ?? {}),
    ...(apiOptions.headers ?? {}),
  };

  const token = getToken();
  if (token && !headers["Authorization"] && !headers["X-API-Key"]) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(url, { ...options, headers });
  } catch {
    // Network/offline/timeout — pesan netral dari pemetaan error frontend.
    throw new ApiError(0, mapApiError(0).message);
  }

  const skipAuthFlow =
    Boolean(apiOptions.skipAuthRedirect) ||
    isAuthNoRefreshPath(path) ||
    path === "/signatures/request";

  // Token kedaluwarsa -> coba refresh sekali lalu ulangi request
  if (res.status === 401 && allowRefresh && !skipAuthFlow) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return requestFull<T>(path, options, false, apiOptions);
    }
  }

  // Sesi berakhir pada request terautentikasi -> bersihkan & arahkan ke login.
  // Endpoint /auth/login, /auth/mfa/verify, /auth/refresh, dan /signatures/request
  // (step-up re-auth INTERNAL_PIN) dikecualikan agar 401 mengalir normal ke form.
  if (res.status === 401 && !skipAuthFlow) {
    clearToken();
    if (typeof window !== "undefined") {
      // URL absolut: aturan Next melarang tujuan relatif via location.href, dan
      // reload penuh memang diperlukan agar state klien ikut terhapus saat sesi
      // berakhir.
      window.location.href = new URL("/login", window.location.origin).href;
    }
    throw new ApiError(401, mapApiError(401).message);
  }

  if (res.status === 204) return { data: undefined as unknown as T };

  const body = (await res.json().catch(() => ({}))) as BackendEnvelope<T> & Record<string, unknown>;

  if (!res.ok || body?.success === false) {
    const status = typeof body?.statusCode === "number" ? body.statusCode : res.status;
    // Pesan backend dipakai bila ada; selain itu pesan netral per-status
    // (429/500/503 tidak lagi menampilkan "Request failed with status N").
    const raw = toMessage(body, status);
    const message = /^Request failed with status \d+$/.test(raw)
      ? mapApiError(status).message
      : raw;
    throw new ApiError(status, message, body?.fieldErrors);
  }

  // Envelope standar backend: ambil `data` + `meta`
  if (body && typeof body === "object" && "success" in body && "data" in body) {
    return { data: body.data as T, meta: body.meta };
  }

  return { data: body as unknown as T };
}

/** Mengunduh berkas biner (StreamableFile ExcelJS, PDF, dll.) dengan Bearer token. */
async function requestBlob(
  path: string,
  allowRefresh = true
): Promise<{ blob: Blob; filename: string | null; contentType: string | null }> {
  const url = `${requireBaseUrl()}${path}`;
  const headers: Record<string, string> = {
    Accept: "*/*",
    "X-Trace-Id": newTraceId(),
  };
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(url, { method: "GET", headers });
  } catch {
    throw new ApiError(0, mapApiError(0).message);
  }

  if (res.status === 401 && allowRefresh) {
    const refreshed = await refreshAccessToken();
    if (refreshed) return requestBlob(path, false);
  }

  if (res.status === 401) {
    clearToken();
    if (typeof window !== "undefined") {
      window.location.href = new URL("/login", window.location.origin).href;
    }
    throw new ApiError(401, mapApiError(401).message);
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as BackendEnvelope<unknown> &
      Record<string, unknown>;
    const raw = toMessage(body, res.status);
    const message = /^Request failed with status \d+$/.test(raw)
      ? mapApiError(res.status).message
      : raw;
    throw new ApiError(res.status, message, body?.fieldErrors);
  }

  const disposition = res.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";\n]+)"?/i);
  const filename = match?.[1] ? decodeURIComponent(match[1].replace(/"/g, "")) : null;
  const blob = await res.blob();
  return { blob, filename, contentType: res.headers.get("content-type") };
}

export const apiClient = {
  get: <T>(path: string, apiOptions?: ApiRequestOptions) =>
    request<T>(path, {}, true, apiOptions),
  getPaged: <T>(path: string, apiOptions?: ApiRequestOptions) =>
    requestFull<T>(path, {}, true, apiOptions),
  getBlob: (path: string) => requestBlob(path),
  post: <T>(path: string, body?: unknown, apiOptions?: ApiRequestOptions) =>
    request<T>(
      path,
      { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) },
      true,
      apiOptions
    ),
  postForm: <T>(path: string, formData: FormData, apiOptions?: ApiRequestOptions) =>
    request<T>(path, { method: "POST", body: formData }, true, apiOptions),
  put: <T>(path: string, body?: unknown, apiOptions?: ApiRequestOptions) =>
    request<T>(
      path,
      { method: "PUT", body: body === undefined ? undefined : JSON.stringify(body) },
      true,
      apiOptions
    ),
  patch: <T>(path: string, body?: unknown, apiOptions?: ApiRequestOptions) =>
    request<T>(
      path,
      { method: "PATCH", body: body === undefined ? undefined : JSON.stringify(body) },
      true,
      apiOptions
    ),
  delete: <T>(path: string, apiOptions?: ApiRequestOptions) =>
    request<T>(path, { method: "DELETE" }, true, apiOptions),
};

export {
  getToken,
  setToken,
  clearToken,
  getRefreshToken,
  setRefreshToken,
  API_BASE_URL,
  API_CONFIG_ERROR,
};
