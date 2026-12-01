import { apiClient } from "@/lib/api-client";
import { API_BASE_URL } from "@/lib/env";
import { assertSafeDocumentUrl, safeDownloadFilename } from "@/features/tte/download";
import {
  BACKEND_SIGNATURE_TYPES,
  MAX_PDF_BYTES,
  isBackendSignatureType,
  type BackendSignatureType,
} from "@/features/tte/validation";

/**
 * Modul 9 — Dokumen Medis, Tanda Tangan PSrE & Verifikasi Publik.
 * Endpoint backend (Domain 8):
 *   POST /api/v1/documents/render-pdf
 *   GET  /api/v1/documents
 *   POST /api/v1/signatures/request
 *   POST /api/v1/signatures/callback   (webhook provider, bukan UI)
 *   GET  /api/v1/public/verify/:qrToken
 *
 * Backend TIDAK menyediakan `GET /signatures`, `GET /signatures/:id`,
 * maupun `POST /signatures/:id/retry`. Status tanda tangan dibaca dari
 * `signature_reqs` yang di-include pada `GET /documents`
 * (lihat `BackendDocument.signature_reqs`).
 */

export interface RenderPdfResult {
  documentId: string;
  title: string;
  status?: string;
  /** Lokasi berkas di object storage (tersedia dari `GET /documents`). */
  objectKey?: string;
  /** Hash SHA-256 berkas PDF versi 1 (backend fase 6). */
  sha256Hash?: string;
  /**
   * URL verifikasi publik dari backend — satu-satunya tempat token QR mentah
   * dikembalikan. `GET /documents` hanya memuat `token_hash`, sehingga token
   * mentah tidak bisa direkonstruksi dari daftar dokumen.
   */
  verificationUrl?: string;
}

/** Ambil token QR mentah dari URL verifikasi backend (`.../public/verify/<token>`). */
export function verifyTokenFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const token = url.split("?")[0].split("/").filter(Boolean).pop();
  return token || undefined;
}

/** Enum `RequestSignatureDto.signatureType` — satu-satunya nilai yang dikirim ke backend. */
export const SIGNATURE_TYPES = BACKEND_SIGNATURE_TYPES;
export { MAX_PDF_BYTES };
export type { BackendSignatureType };

export type SignatureStatus = "PENDING" | "SIGNED" | "FAILED" | "EXPIRED" | "PROCESSING" | string;

export interface SignatureStepUpOptions {
  signerPassword?: string;
  totpCode?: string;
  reason?: string;
}

export interface SignatureRequest {
  id: string;
  document_id?: string;
  signature_type?: string;
  status: SignatureStatus;
  provider_code?: string;
  provider_transaction_id?: string | null;
  certificate_serial?: string | null;
  signed_hash?: string | null;
  signed_at?: string | null;
  requested_at?: string;
  expires_at?: string | null;
  created_at?: string;
  updated_at?: string;
  retry_count?: number;
  last_error?: string | null;
  /** Disertakan backend untuk membedakan TTE PSrE tersertifikasi vs INTERNAL_PIN. */
  isCertifiedPsre?: boolean;
  verificationTier?: "CERTIFIED_PSRE" | "INTERNAL_NON_CERTIFIED" | string;
  legalNotice?: string;
}

export interface SignatureAuditEntry {
  id: string;
  signature_id?: string;
  event_type?: string;
  event_data?: Record<string, unknown> | null;
  created_at?: string;
}

/**
 * Respons `GET /public/verify/:qrToken` (zero medical disclosure).
 * Tidak ada identitas pasien, diagnosis, maupun judul dokumen.
 * Status: `VERIFIED`, `NOT_SIGNED`, `INVALID`, `INVALID_OR_EXPIRED`.
 */
export interface PublicVerifyResult {
  isValid: boolean;
  status: string;
  documentType?: string;
  documentNumber?: string;
  issuedAt?: string;
  signedAt?: string | null;
  certificateSerial?: string | null;
  signatureType?: string;
  isCertifiedPsre?: boolean;
  verificationTier?: "CERTIFIED_PSRE" | "INTERNAL_NON_CERTIFIED" | string;
  legalNotice?: string;
}

export interface BackendSignatureReq {
  id?: string;
  status?: string;
  signature_type?: string;
  provider_code?: string | null;
  requested_at?: string | null;
  completed_at?: string | null;
  /** Serial sertifikat dari evidence (nested `evidence.certificate_serial` atau flat). */
  certificate_serial?: string | null;
  evidence?: {
    certificate_serial?: string | null;
  } | null;
}

export interface BackendDocumentVersion {
  version_no: number;
  object_key?: string;
  sha256_hash?: string | null;
}

export interface BackendDocument {
  id: string;
  patient_id?: string | null;
  source_id?: string | null;
  document_type?: string;
  title?: string;
  object_key?: string;
  sha256_hash?: string | null;
  status?: string;
  created_at?: string;
  updated_at?: string;
  locked_at?: string | null;
  versions?: BackendDocumentVersion[];
  /**
   * Token QR verifikasi publik (include `qr_token` dari GET /documents).
   */
  qr_token?: {
    token_hash?: string | null;
    revoked?: boolean;
    expires_at?: string | null;
  } | null;
  signature_reqs?: BackendSignatureReq[];
}

export const documentService = {
  async renderPdf(
    documentType: string,
    referenceId: string,
    title: string
  ): Promise<RenderPdfResult> {
    return apiClient.post<RenderPdfResult>("/documents/render-pdf", {
      documentType,
      referenceId,
      title,
    });
  },

  /**
   * POST /signatures/request — satu-satunya endpoint request TTE backend.
   * Body mengikuti RequestSignatureDto: documentId, signatureType, providerCode,
   * serta kredensial step-up opsional (signerPassword / totpCode / reason)
   * khusus untuk TTE Internal Sementara (`INTERNAL_PIN`).
   *
   * Tidak ada kredensial provider eksternal yang dikirim dari browser.
   */
  async requestSignature(
    documentId: string,
    signatureType: string,
    providerCode?: string,
    stepUp?: SignatureStepUpOptions
  ): Promise<SignatureRequest> {
    if (!documentId) {
      throw new Error("Dokumen tidak tersedia. Permintaan tanda tangan dibatalkan.");
    }
    if (!isBackendSignatureType(signatureType)) {
      throw new Error("Jenis tanda tangan tidak dikenali. Pilih jenis yang disediakan backend.");
    }
    const payload: Record<string, unknown> = {
      documentId,
      signatureType,
      providerCode,
    };
    if (stepUp?.signerPassword) {
      payload.signerPassword = stepUp.signerPassword;
    }
    if (stepUp?.totpCode) {
      payload.totpCode = stepUp.totpCode;
    }
    if (stepUp?.reason) {
      payload.reason = stepUp.reason;
    }
    return apiClient.post<SignatureRequest>("/signatures/request", payload, {
      skipAuthRedirect: true,
    });
  },

  /**
   * Daftar signature request — diturunkan dari `signature_reqs` pada
   * `GET /documents` (backend tidak mengekspos `GET /signatures`).
   * Filter status dikerjakan di klien.
   */
  async getSignatures(params?: {
    page?: number;
    limit?: number;
    status?: string;
  }): Promise<{ data: SignatureRequest[]; meta?: { total: number; page: number; limit: number; totalPages: number } }> {
    const docsRes = await documentService.getDocuments({
      page: params?.page,
      limit: params?.limit,
    });
    let signatures = docsRes.data.flatMap((doc) =>
      (doc.signature_reqs ?? []).map((sig) => ({
        id: sig.id ?? "",
        document_id: doc.id,
        signature_type: sig.signature_type,
        // Status tidak diisi default palsu; fallback UI = "tidak dikenali".
        status: (sig.status ?? "") as SignatureStatus,
        provider_code: sig.provider_code ?? undefined,
        certificate_serial:
          sig.evidence?.certificate_serial ?? sig.certificate_serial ?? null,
        signed_hash: doc.versions?.[0]?.sha256_hash ?? doc.sha256_hash ?? undefined,
        signed_at: sig.completed_at ?? null,
        requested_at: sig.requested_at ?? undefined,
        expires_at: undefined,
        created_at: sig.requested_at ?? undefined,
        updated_at: undefined,
        retry_count: undefined,
        last_error: undefined,
        isCertifiedPsre:
          sig.signature_type === "CERTIFIED_PSRE"
            ? true
            : sig.signature_type === "INTERNAL_PIN"
              ? false
              : undefined,
      }))
    );
    if (params?.status) {
      signatures = signatures.filter((s) => s.status === params.status);
    }
    return { data: signatures, meta: docsRes.meta };
  },

  /**
   * Detail satu signature — dicari dari `signature_reqs` pada daftar
   * dokumen (tidak ada `GET /signatures/:id` di backend).
   */
  async getSignature(id: string): Promise<SignatureRequest> {
    const docsRes = await documentService.getDocuments({ page: 1, limit: 100 });
    for (const doc of docsRes.data) {
      const sig = (doc.signature_reqs ?? []).find((s) => s.id === id);
      if (sig) {
        return {
          id: sig.id ?? "",
          document_id: doc.id,
          signature_type: sig.signature_type,
          status: (sig.status ?? "") as SignatureStatus,
          provider_code: sig.provider_code ?? undefined,
          certificate_serial:
            sig.evidence?.certificate_serial ?? sig.certificate_serial ?? null,
          signed_at: sig.completed_at ?? null,
          requested_at: sig.requested_at ?? undefined,
        };
      }
    }
    throw new Error(`Signature request ${id} tidak ditemukan.`);
  },

  /**
   * Retry signature — backend tidak menyediakan endpoint retry; request
   * signature baru diterbitkan untuk dokumen yang sama.
   */
  async retrySignature(id: string): Promise<SignatureRequest> {
    const current = await documentService.getSignature(id);
    if (!current.document_id) {
      throw new Error("Retry tidak dimungkinkan: dokumen asal tidak diketahui.");
    }
    if (!isBackendSignatureType(current.signature_type)) {
      throw new Error("Retry tidak dimungkinkan: jenis tanda tangan tidak diketahui.");
    }
    return documentService.requestSignature(
      current.document_id,
      current.signature_type,
      current.provider_code ?? undefined
    );
  },

  /**
   * Fase 6 — Daftar dokumen (untuk signed document download).
   * Endpoint: GET /documents
   *
   * Query backend (lihat QueryDocumentsDto): `documentType`, `status`,
   * `search`, `page`, `limit` — dipakai antara lain oleh sinkronisasi
   * sertifikat (`documentType=FTW_CERTIFICATE`).
   */
  async getDocuments(params?: {
    page?: number;
    limit?: number;
    patientId?: string;
    documentType?: string;
    status?: string;
    search?: string;
  }): Promise<{
    data: BackendDocument[];
    meta?: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const qs = new URLSearchParams();
    if (params?.page) qs.set("page", String(params.page));
    if (params?.limit) qs.set("limit", String(params.limit));
    if (params?.patientId) qs.set("patientId", params.patientId);
    if (params?.documentType) qs.set("documentType", params.documentType);
    if (params?.status) qs.set("status", params.status);
    if (params?.search) qs.set("search", params.search);
    const query = qs.toString();
    // `getPaged` mengembalikan { data, meta } dari envelope backend —
    // `get` sudah membuka envelope sehingga tidak cocok untuk daftar berhalaman.
    return apiClient.getPaged<BackendDocument[]>(`/documents${query ? `?${query}` : ""}`);
  },

  /**
   * Satu-satunya jalur unduhan signed PDF — `GET /documents/:id/download`.
   * Backend yang memeriksa role & data scope, lalu mengembalikan URL berkas.
   * Frontend TIDAK memanggil provider PSP dan TIDAK menyimpan token provider.
   *
   * BACKEND CONTRACT CATATAN: path ini dipakai service & live wiring, tetapi
   * belum tercantum pada snapshot OpenAPI Fase 6 — perlu diverifikasi ulang
   * terhadap OpenAPI staging sebelum E2E staging (lihat laporan TTE).
   */
  async downloadDocument(
    documentId: string,
    title?: string
  ): Promise<{ url: string; filename: string; expiresIn: number; source: "backend" }> {
    const res = await apiClient.get<{ url?: string; downloadUrl?: string; expiresIn?: number }>(
      `/documents/${documentId}/download`
    );
    const rawUrl = res.url ?? res.downloadUrl;
    const url = assertSafeDocumentUrl(rawUrl, API_BASE_URL);
    return {
      url,
      filename: safeDownloadFilename(title, documentId),
      expiresIn: typeof res.expiresIn === "number" ? res.expiresIn : 3600,
      source: "backend",
    };
  },

  async revokeDocument(
    documentId: string,
    reason: string
  ): Promise<{
    documentId: string;
    status: string;
    qrRevoked: boolean;
    reason: string;
    revokedAt: string;
  }> {
    return apiClient.post(`/documents/${documentId}/revoke`, { reason });
  },

  /**
   * GET /public/verify/:qrToken.
   *
   * Token berasal dari path `/verify/[token]` dan sudah di-decode satu kali.
   * Nilai di-encode ulang saat membentuk path API agar karakter seperti `/`,
   * `?`, atau `#` tidak dapat mengubah endpoint (path traversal/query
   * injection). Token mentah tidak pernah dicatat atau disimpan.
   */
  async verifyPublic(qrToken: string): Promise<PublicVerifyResult> {
    const token = typeof qrToken === "string" ? qrToken.trim() : "";
    if (!token) {
      throw new Error("Token verifikasi tidak tersedia.");
    }
    return apiClient.get<PublicVerifyResult>(
      `/public/verify/${encodeURIComponent(token)}`
    );
  },
};
