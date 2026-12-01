import { apiClient } from "@/lib/api-client";

/**
 * Modul 10 — Interoperabilitas Eksternal, SATUSEHAT FHIR R4 & Whitelisted Open API.
 * Endpoint backend (Domain 10):
 *   POST /api/v1/admin/api-clients                     { organizationId, clientName, allowedNetwork?, rateLimitPerMinute?, scopes[] }
 *   GET  /api/v1/mcu-status/:identifier                (X-API-Key header — 15-field Turnstile Gateway)
 *   GET  /api/v1/satusehat/status                      (SYSTEM_ADMIN, DOCTOR_OH, DOCTOR_CLINIC)
 *   GET  /api/v1/satusehat/fhir/encounter/:id          (SYSTEM_ADMIN, DOCTOR_OH, DOCTOR_CLINIC)
 *   POST /api/v1/satusehat/fhir/encounter/:id/submit   (SYSTEM_ADMIN, DOCTOR_OH, DOCTOR_CLINIC)
 */

export interface CreateApiClientInput {
  organizationId: string;
  clientName: string;
  /** IP CIDR whitelist, mis. `192.168.1.0/24` (opsional). */
  allowedNetwork?: string;
  /** Batas request per menit (default backend: 300). */
  rateLimitPerMinute?: number;
  /** Scope yang diberikan, mis. `mcu_status:read`. */
  scopes: string[];
}

export interface CreateApiClientResult {
  clientId: string;
  clientName: string;
  /** Kunci mentah — HANYA dikembalikan sekali saat pembuatan. */
  apiKey: string;
  message?: string;
}

/** Bundle HL7 FHIR R4 (transaction) untuk SATUSEHAT. */
export interface SatuSehatFhirBundle {
  resourceType?: string;
  id?: string;
  type?: string;
  timestamp?: string;
  meta?: Record<string, unknown>;
  entry?: Array<{
    fullUrl?: string;
    resource?: Record<string, unknown>;
  }>;
}

export interface SatuSehatStatusResponse {
  configured: boolean;
  environment?: string;
  organizationId?: string | null;
  authUrl?: string;
  fhirBaseUrl?: string;
  recentLogs?: Array<{
    id: string;
    resource_type?: string;
    resource_id?: string;
    status?: string;
    http_status?: number | null;
    created_at?: string;
    response_summary?: string | null;
  }>;
  [key: string]: unknown;
}

export interface SatuSehatSubmitResponse {
  status?: string;
  encounterId?: string;
  satusehatBundleId?: string;
  message?: string;
  [key: string]: unknown;
}

export const integrationService = {
  async createApiClient(input: CreateApiClientInput): Promise<CreateApiClientResult> {
    return apiClient.post<CreateApiClientResult>("/admin/api-clients", input);
  },

  /** Status koneksi & konfigurasi SATUSEHAT Kemenkes. */
  async getSatusehatStatus(): Promise<SatuSehatStatusResponse> {
    return apiClient.get<SatuSehatStatusResponse>("/satusehat/status");
  },

  /** Ekspor encounter sebagai Bundle HL7 FHIR R4 untuk SATUSEHAT. */
  async getSatusehatFhirEncounter(encounterId: string): Promise<SatuSehatFhirBundle> {
    return apiClient.get<SatuSehatFhirBundle>(
      `/satusehat/fhir/encounter/${encodeURIComponent(encounterId)}`
    );
  },

  /** Kirim Bundle HL7 FHIR R4 encounter ke SATUSEHAT Kemenkes (fail-closed 503 bila belum dikonfigurasi). */
  async submitSatusehatEncounter(encounterId: string): Promise<SatuSehatSubmitResponse> {
    return apiClient.post<SatuSehatSubmitResponse>(
      `/satusehat/fhir/encounter/${encodeURIComponent(encounterId)}/submit`,
      {}
    );
  },

  /** Uji Gateway Turnstile 15-field menggunakan header `X-API-Key`. */
  async queryTurnstileMcuStatus(
    identifier: string,
    apiKey: string
  ): Promise<Record<string, unknown>> {
    return apiClient.get<Record<string, unknown>>(
      `/mcu-status/${encodeURIComponent(identifier.trim())}`,
      {
        skipAuthRedirect: true,
        headers: { "X-API-Key": apiKey.trim() },
      }
    );
  },
};
