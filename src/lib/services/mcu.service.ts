import { apiClient } from "@/lib/api-client";

/**
 * Modul 4 — Occupational Health, Medical Check-Up (MCU) & FTW Engine.
 * Endpoint backend (Domain 4):
 *   POST /api/v1/mcu/cycles
 *   GET  /api/v1/mcu/cycles?page=&limit=&ftwStatus=
 *   GET  /api/v1/mcu/cycles/:id
 *   PUT  /api/v1/mcu/cycles/:id/status
 *   POST /api/v1/mcu/cycles/:id/exam-results
 *   POST /api/v1/mcu/cycles/:id/calculate
 *   POST /api/v1/mcu/cycles/:id/ftw-assessment
 *   GET  /api/v1/mcu/restrictions?status=
 *   POST /api/v1/mcu/restrictions/:id/acknowledge
 *   POST /api/v1/mcu/restrictions/:id/close
 *   POST /api/v1/mcu/cycles/bulk-import
 *   GET  /api/v1/mcu/cycles/bulk-import/:jobId/status
 *   POST /api/v1/mcu/cron/check-expirations
 */

/** Enum sesuai skema backend (prisma/schema.prisma). */
export type McuType = "PRE_EMPLOYMENT" | "ANNUAL_PERIODIC" | "SPECIAL_HAZARD" | "OFFSHORE_CLEARANCE" | "POST_ILLNESS";
export type FtwStatus = "FIT" | "FIT_WITH_RESTRICTION" | "TEMPORARILY_UNFIT" | "UNFIT";
export type AcknowledgementType = "HR" | "HSE" | "LINE_MANAGER";

export interface BackendFtwRestriction {
  id: string;
  description?: string;
  effective_date?: string;
  review_date?: string;
  supervisor?: string | null;
  controls?: string | null;
  status?: string;
  acknowledgements?: BackendRestrictionAcknowledgement[];
  ftw_assessment?: {
    id?: string;
    ftw_status?: FtwStatus;
    mcu_cycle?: {
      id?: string;
      patient?: {
        id?: string;
        full_name?: string;
        medical_record_no?: string;
        employee?: { employee_no?: string };
      };
    };
  };
}

export interface BackendFtwAssessment {
  id: string;
  mcu_cycle_id?: string;
  ftw_status: FtwStatus;
  summary?: string | null;
  assessed_by?: string | null;
  assessed_at?: string;
  valid_until?: string;
  restrictions?: BackendFtwRestriction[];
}

export interface BackendMcuCycle {
  id: string;
  patient_id: string;
  mcu_type: McuType;
  examination_date: string;
  valid_from?: string;
  valid_until?: string;
  status?: string;
  reviewer_user_id?: string | null;
  created_at?: string;
  updated_at?: string;
  patient?: {
    id?: string;
    medical_record_no?: string;
    full_name?: string;
    employee?: {
      employee_no?: string;
      full_name?: string;
      organization?: { id?: string; code?: string; name?: string };
      org_unit?: { id?: string; code?: string; name?: string };
      site?: { id?: string; code?: string; name?: string };
      job_task?: { id?: string; code?: string; name?: string };
    };
  };
  ftw_assessment?: BackendFtwAssessment | null;
  calculations?: Array<Record<string, unknown>>;
  exam_results?: Array<{
    id: string;
    raw_value?: unknown;
    normalized_value?: string | null;
    interpretation?: string | null;
    abnormal_flag?: boolean;
    exam_type?: { id?: string; code?: string; name?: string };
  }>;
}

/**
 * Response `POST /mcu/restrictions/:id/acknowledge`.
 *
 * `acknowledged_at` berasal dari server (BUKAN waktu lokal) sehingga UI dapat
 * menampilkan timestamp yang benar-benar tercatat backend.
 */
export interface BackendRestrictionAcknowledgement {
  id?: string;
  restriction_id?: string;
  user_id?: string;
  acknowledgement_type?: AcknowledgementType;
  note?: string | null;
  acknowledged_at?: string;
}

export interface BackendExamResult {
  examTypeCode: string;
  rawValue: Record<string, unknown>;
  normalizedValue?: string;
  interpretation?: string;
  abnormalFlag?: boolean;
}

export interface McuExpiryCheckReport {
  checkedAt?: string;
  h30Count?: number;
  h14Count?: number;
  h7Count?: number;
  h0Count?: number;
  overdueCount?: number;
  notificationsDispatched?: number;
  message?: string;
}

export interface BulkImportJobStatus {
  jobId: string;
  status: string;
  totalRows?: number;
  processed?: number;
  failed?: number;
  errors?: unknown[];
}

export interface McuListParams {
  page?: number;
  limit?: number;
  ftwStatus?: FtwStatus;
  /**
   * Kata kunci pencarian (backend: `GET /mcu/cycles?search=`).
   * Ditambahkan pada A3 untuk antrean review MCU.
   */
  search?: string;
}

export const mcuService = {
  async list(params: McuListParams = {}): Promise<{
    data: BackendMcuCycle[];
    meta?: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const query = new URLSearchParams();
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    if (params.ftwStatus) query.set("ftwStatus", params.ftwStatus);
    if (params.search) query.set("search", params.search);
    const qs = query.toString();
    const res = await apiClient.getPaged<BackendMcuCycle[]>(
      `/mcu/cycles${qs ? `?${qs}` : ""}`
    );
    return { data: res.data ?? [], meta: res.meta };
  },

  async create(patientId: string, mcuType: McuType, examinationDate: string): Promise<BackendMcuCycle> {
    return apiClient.post<BackendMcuCycle>("/mcu/cycles", {
      patientId,
      mcuType,
      examinationDate,
    });
  },

  async get(cycleId: string): Promise<BackendMcuCycle> {
    return apiClient.get<BackendMcuCycle>(`/mcu/cycles/${cycleId}`);
  },

  async updateStatus(cycleId: string, status: string): Promise<BackendMcuCycle> {
    return apiClient.put<BackendMcuCycle>(`/mcu/cycles/${cycleId}/status`, { status });
  },

  async addExamResults(
    cycleId: string,
    results: BackendExamResult[]
  ): Promise<{ mcuCycleId: string; examResults: unknown[] }> {
    return apiClient.post<{ mcuCycleId: string; examResults: unknown[] }>(
      `/mcu/cycles/${cycleId}/exam-results`,
      { results }
    );
  },

  async listRestrictions(status?: string): Promise<BackendFtwRestriction[]> {
    const qs = status ? `?status=${encodeURIComponent(status)}` : "";
    return apiClient.get<BackendFtwRestriction[]>(`/mcu/restrictions${qs}`);
  },

  async calculate(cycleId: string, parameters: Record<string, unknown>): Promise<unknown> {
    return apiClient.post(`/mcu/cycles/${cycleId}/calculate`, { parameters });
  },

  async assessFtw(
    cycleId: string,
    ftwStatus: FtwStatus,
    summary?: string,
    restriction?: { description: string; reviewDate: string; supervisor?: string; controls?: string }
  ): Promise<{ assessment: BackendFtwAssessment; restriction?: BackendFtwRestriction | null }> {
    return apiClient.post<{ assessment: BackendFtwAssessment; restriction?: BackendFtwRestriction | null }>(
      `/mcu/cycles/${cycleId}/ftw-assessment`,
      {
        ftwStatus,
        summary,
        restriction: ftwStatus === "FIT_WITH_RESTRICTION" ? restriction : undefined,
      }
    );
  },

  async acknowledgeRestriction(
    restrictionId: string,
    acknowledgementType: AcknowledgementType,
    note?: string
  ): Promise<BackendRestrictionAcknowledgement> {
    return apiClient.post<BackendRestrictionAcknowledgement>(
      `/mcu/restrictions/${restrictionId}/acknowledge`,
      { acknowledgementType, note }
    );
  },

  async closeRestriction(restrictionId: string): Promise<unknown> {
    return apiClient.post(`/mcu/restrictions/${restrictionId}/close`);
  },

  /** Impor massal siklus MCU dari berkas Excel (.xlsx) atau CSV nyata. */
  async startBulkImport(
    file?: File
  ): Promise<BulkImportJobStatus & { message?: string }> {
    if (file) {
      const formData = new FormData();
      formData.append("file", file);
      return apiClient.postForm<BulkImportJobStatus & { message?: string }>(
        "/mcu/cycles/bulk-import",
        formData
      );
    }
    return apiClient.post<BulkImportJobStatus & { message?: string }>(
      "/mcu/cycles/bulk-import"
    );
  },

  /** Status job impor massal (poll sampai COMPLETED/FAILED). */
  async getBulkImportStatus(jobId: string): Promise<BulkImportJobStatus> {
    return apiClient.get<BulkImportJobStatus>(
      `/mcu/cycles/bulk-import/${encodeURIComponent(jobId)}/status`
    );
  },

  /** Pemeriksaan kedaluwarsa MCU manual (H-30/H-14/H-7/Overdue). */
  async triggerExpiryCheck(): Promise<McuExpiryCheckReport> {
    return apiClient.post<McuExpiryCheckReport>("/mcu/cron/check-expirations");
  },
};
