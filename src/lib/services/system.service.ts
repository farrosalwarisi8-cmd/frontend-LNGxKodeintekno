import { apiClient, API_BASE_URL, ApiError } from "@/lib/api-client";

/**
 * Konfigurasi sistem & SRE Health Probes — endpoint backend:
 *   GET    /api/v1/admin/settings?page=&limit=&search= (SYSTEM_ADMIN, COMPLIANCE_AUDITOR, DOCTOR_OH)
 *   GET    /api/v1/admin/settings/:key
 *   POST   /api/v1/admin/settings                      (SYSTEM_ADMIN)
 *   PUT    /api/v1/admin/settings/:key                 (SYSTEM_ADMIN)
 *   DELETE /api/v1/admin/settings/:key                 (SYSTEM_ADMIN)
 *   POST   /api/v1/admin/settings/reset-defaults       (SYSTEM_ADMIN)
 *   GET    /health/liveness                            (Public — di luar prefix /api/v1)
 *   GET    /health/readiness                           (Public — di luar prefix /api/v1)
 */

export interface BackendSystemSetting {
  id?: string;
  setting_key: string;
  setting_value: unknown;
  version?: string;
  effective_at?: string;
  updated_at?: string;
}

export interface CreateSystemSettingInput {
  setting_key: string;
  setting_value: unknown;
  version?: string;
  effective_at?: string;
}

export interface HealthLivenessResult {
  status: string;
  timestamp: string;
  uptime: number;
}

export interface HealthReadinessResult {
  status: string;
  info?: Record<string, { status: string; message?: string }>;
  error?: Record<string, { status: string; message?: string }>;
  details?: Record<string, { status: string; message?: string }>;
}

function healthProbeUrl(path: "/health/liveness" | "/health/readiness"): string {
  if (!API_BASE_URL) {
    throw new ApiError(0, "NEXT_PUBLIC_API_URL belum dikonfigurasi.");
  }
  return new URL(path, API_BASE_URL).toString();
}

async function fetchHealthProbe<T>(path: "/health/liveness" | "/health/readiness"): Promise<T> {
  const url = healthProbeUrl(path);
  const res = await fetch(url, { method: "GET", headers: { Accept: "application/json" } });
  const body = (await res.json().catch(() => ({}))) as { data?: T } & T;
  if (!res.ok) {
    throw new ApiError(res.status, `Health probe ${path} gagal (${res.status}).`);
  }
  return (body && typeof body === "object" && "data" in body && body.data ? body.data : body) as T;
}

export const systemService = {
  async listSettings(params?: {
    page?: number;
    limit?: number;
    search?: string;
  }): Promise<{
    data: BackendSystemSetting[];
    meta?: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const qs = new URLSearchParams();
    if (params?.page) qs.set("page", String(params.page));
    if (params?.limit) qs.set("limit", String(params.limit));
    if (params?.search?.trim()) qs.set("search", params.search.trim());
    const query = qs.toString();
    const res = await apiClient.getPaged<BackendSystemSetting[]>(
      `/admin/settings${query ? `?${query}` : ""}`
    );
    return { data: res.data ?? [], meta: res.meta };
  },

  async getSetting(key: string): Promise<BackendSystemSetting> {
    return apiClient.get<BackendSystemSetting>(
      `/admin/settings/${encodeURIComponent(key)}`
    );
  },

  async createSetting(input: CreateSystemSettingInput): Promise<BackendSystemSetting> {
    return apiClient.post<BackendSystemSetting>("/admin/settings", input);
  },

  async updateSetting(
    key: string,
    input: { setting_value: unknown; version?: string; effective_at?: string }
  ): Promise<BackendSystemSetting> {
    return apiClient.put<BackendSystemSetting>(
      `/admin/settings/${encodeURIComponent(key)}`,
      input
    );
  },

  async deleteSetting(key: string): Promise<unknown> {
    return apiClient.delete(`/admin/settings/${encodeURIComponent(key)}`);
  },

  async resetDefaults(): Promise<unknown> {
    return apiClient.post("/admin/settings/reset-defaults", {});
  },

  async getLiveness(): Promise<HealthLivenessResult> {
    return fetchHealthProbe<HealthLivenessResult>("/health/liveness");
  },

  async getReadiness(): Promise<HealthReadinessResult> {
    return fetchHealthProbe<HealthReadinessResult>("/health/readiness");
  },
};
