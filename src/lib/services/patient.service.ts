import { apiClient } from "@/lib/api-client";
import { resolveScope } from "./reference.service";
import type {
  ConsentStatus,
  CreatePersonDraft,
  CreatedPersonResult,
  DuplicateCheckInput,
  DuplicateCheckResult,
  ListPeopleParams,
  Paginated,
  Person,
  PersonListItem,
} from "@/features/people/api/people.types";

/**
 * Modul 2 — Master Patient Index (MPI) & Digital Consent.
 * Endpoint backend (Domain 2):
 *   POST /api/v1/patients
 *   GET  /api/v1/patients?page=&limit=&search=
 *   GET  /api/v1/patients/:id/profile
 *   POST /api/v1/consents/send
 *   POST /api/v1/public/consents/verify
 */

interface BackendListRow {
  id: string;
  mrn: string;
  fullName: string;
  employeeNo: string;
  site?: string;
  orgUnit?: string;
  sex?: string;
  birthDate?: string;
  maskedIdentifier?: string | null;
  created_at?: string;
  updated_at?: string;
}

interface BackendConsentRow {
  id: string;
  consent_type?: string;
  version?: string;
  status?: string;
  granted_at?: string | null;
  expired_at?: string | null;
  created_at?: string;
  consent_events?: Array<{
    id: string;
    event_type: string;
    email?: string;
    event_at?: string;
  }>;
}

interface BackendProfile {
  id: string;
  medical_record_no: string;
  full_name: string;
  birth_date?: string;
  sex?: string;
  created_at?: string;
  updated_at?: string;
  employee?: {
    id?: string;
    employee_no?: string;
    full_name?: string;
    birth_date?: string;
    email?: string;
    phone?: string;
    employment_status?: string;
    join_date?: string;
    created_at?: string;
    organization?: { id?: string; name?: string };
    org_unit?: { id?: string; name?: string };
    site?: { id?: string; code?: string; name?: string };
    job_task?: { id?: string; name?: string };
  };
  identifiers?: Array<{ identifier_type?: string; identifier_last4?: string }>;
  patient_documents?: BackendPatientDocument[];
  consents?: BackendConsentRow[];
  /**
   * Hanya diisi untuk user medis (Medical Data Firewall).
   */
  clinical_encounters?: BackendClinicalEncounter[];
}

export interface BackendPatientDocument {
  id: string;
  patient_id?: string;
  document_type?: string;
  object_key?: string;
  sha256_hash?: string;
  tamper_check_status?: "PASS" | "HOLD" | "FAILED" | string;
  status?: string;
  uploaded_by?: string | null;
  created_at?: string;
  fileName?: string;
  sizeBytes?: number;
  contentType?: string;
}

export interface BackendClinicalEncounter {
  id: string;
  appointment_id?: string | null;
  patient_id?: string;
  status?: string;
  started_at?: string;
  finalized_at?: string | null;
  locked_at?: string | null;
}

interface BackendCreateResult {
  id: string;
  medicalRecordNo: string;
  fullName: string;
  employeeNo: string;
  maskedIdentifier: string;
}

interface BackendConsentResult {
  consentId?: string;
  recipient?: string;
  verificationToken?: string;
  deliveryStatus?: "SENT" | "MOCK_SENT";
  message?: string;
  status?: string;
  tokenState?: "VALID" | "USED" | "REVOKED" | "EXPIRED";
  consentStatus?: string;
  patientName?: string;
  consentType?: string;
  expiresAt?: string;
  verifiedAt?: string;
}

/** GRANTED/REVOKED (backend) -> status yang dipahami UI frontend. */
function mapConsentStatus(status?: string): ConsentStatus {
  switch ((status ?? "").toUpperCase()) {
    case "GRANTED":
      return "APPROVED";
    case "REVOKED":
      return "REJECTED";
    case "PENDING":
      return "PENDING";
    case "EXPIRED":
      return "EXPIRED";
    default:
      return "PENDING";
  }
}

function mapConsentEventType(raw?: string): "CREATED" | "SENT" | "OPENED" | "APPROVED" | "REJECTED" | "RESENT" | "EXPIRED" | "DELIVERY_FAILED" {
  switch ((raw ?? "").toUpperCase()) {
    case "TOKEN_DISPATCHED":
      return "SENT";
    case "LINK_OPENED":
    case "VIEW":
      return "OPENED";
    case "AGREED":
    case "APPROVED":
    case "GRANT":
      return "APPROVED";
    case "REVOKED":
    case "REJECTED":
    case "DECLINED":
      return "REJECTED";
    case "EXPIRED":
      return "EXPIRED";
    default:
      return "CREATED";
  }
}

function mapProfile(p: BackendProfile): Person {
  const emp = p.employee ?? {};
  const identifier = p.identifiers?.[0];
  const latestConsent = p.consents?.[0];
  const empStatusRaw = (emp.employment_status ?? "ACTIVE").toUpperCase();
  const employmentStatus: Person["employmentStatus"] =
    empStatusRaw === "INACTIVE"
      ? "INACTIVE"
      : empStatusRaw === "ARCHIVED"
        ? "ARCHIVED"
        : "ACTIVE";

  return {
    id: p.id,
    fullName: p.full_name ?? emp.full_name ?? "",
    mrn: p.medical_record_no,
    employeeNo: emp.employee_no ?? "",
    identifierType: (identifier?.identifier_type as Person["identifierType"]) ?? "NIK",
    identifierValue: identifier?.identifier_last4
      ? `****${identifier.identifier_last4}`
      : "",
    birthDate: (p.birth_date ?? emp.birth_date ?? "").slice(0, 10),
    sex: p.sex === "F" ? "FEMALE" : "MALE",
    organizationId: emp.organization?.id ?? "",
    organizationName: emp.organization?.name ?? "",
    orgUnitId: emp.org_unit?.id ?? "",
    orgUnitName: emp.org_unit?.name ?? "",
    siteId: emp.site?.id ?? "",
    siteName: emp.site?.name ?? "",
    jobTaskId: emp.job_task?.id,
    jobTaskName: emp.job_task?.name,
    employmentStatus,
    joinDate: (emp.join_date ?? emp.created_at ?? "").slice(0, 10),
    email: emp.email ?? "",
    phone: emp.phone ?? "",
    emergencyContact: { name: "", relationship: "", phone: "" },
    documents: (p.patient_documents ?? []).map((doc) => ({
      id: doc.id,
      name: doc.object_key?.split("/").pop() ?? doc.document_type ?? "Dokumen",
      type: doc.document_type ?? "SUPPORTING_DOCUMENT",
      mimeType: doc.contentType ?? "application/octet-stream",
      size: doc.sizeBytes ?? 0,
      uploadedAt: doc.created_at ?? "",
      tamperCheck:
        doc.tamper_check_status === "FAILED" || doc.tamper_check_status === "HOLD"
          ? "HOLD"
          : "PASSED",
    })),
    consent: latestConsent
      ? {
          id: latestConsent.id,
          personId: p.id,
          type: latestConsent.consent_type ?? "DATA_PROCESSING",
          version: latestConsent.version ?? "1.0",
          status: mapConsentStatus(latestConsent.status),
          token: "",
          createdAt: latestConsent.created_at ?? "",
          sentAt: latestConsent.consent_events?.find((e) => e.event_type === "TOKEN_DISPATCHED")
            ?.event_at,
          decidedAt: latestConsent.granted_at ?? undefined,
          expiresAt: latestConsent.expired_at ?? "",
          events: (latestConsent.consent_events ?? []).map((ev) => ({
            id: ev.id,
            type: mapConsentEventType(ev.event_type),
            label: ev.event_type.replace(/_/g, " "),
            occurredAt: ev.event_at ?? latestConsent.created_at ?? "",
            actorLabel: ev.email ?? "Sistem",
            metadata: {},
          })),
        }
      : undefined,
    createdAt: p.created_at ?? "",
    updatedAt: p.updated_at ?? "",
  };
}

function mapListItem(p: BackendListRow): PersonListItem {
  return {
    id: p.id,
    fullName: p.fullName,
    mrn: p.mrn,
    employeeNo: p.employeeNo,
    organizationName: "",
    unitName: p.orgUnit ?? "",
    siteName: p.site ?? "",
    emailMasked: "",
    employmentStatus: "ACTIVE",
    // Endpoint list backend tidak menyertakan status consent
    consentStatus: "PENDING",
    updatedAt: p.updated_at ?? "",
    sex: p.sex === "M" || p.sex === "F" ? p.sex : undefined,
    birthDate: p.birthDate ? p.birthDate.slice(0, 10) : undefined,
    maskedIdentifier: p.maskedIdentifier ?? null,
  };
}

export const patientService = {
  async list(params: ListPeopleParams): Promise<Paginated<PersonListItem>> {
    const query = new URLSearchParams();
    if (params.search) query.set("search", params.search);
    if (params.page) query.set("page", String(params.page));
    if (params.pageSize) query.set("limit", String(params.pageSize));
    const qs = query.toString();
    const res = await apiClient.getPaged<BackendListRow[]>(
      `/patients${qs ? `?${qs}` : ""}`
    );
    const meta = res.meta;
    return {
      data: (res.data ?? []).map(mapListItem),
      total: meta?.total ?? (res.data ?? []).length,
      page: meta?.page ?? params.page ?? 1,
      pageSize: meta?.limit ?? params.pageSize ?? 20,
      totalPages: meta?.totalPages ?? 1,
    };
  },

  async getProfile(patientId: string): Promise<Person> {
    const profile = await apiClient.get<BackendProfile>(
      `/patients/${patientId}/profile`
    );
    return mapProfile(profile);
  },

  /**
   * Fase 3 — daftar encounter klinik milik seorang pasien.
   *
   * Backend tidak menyediakan `GET /clinic/encounters`; profil pasien
   * (read-only, khusus user medis) adalah satu-satunya sumber yang
   * mengembalikan `clinical_encounters` beserta `appointment_id` dan
   * status `LOCKED`-nya. Endpoint create menerapkan unique constraint
   * pada `appointment_id`, sehingga FE wajib mencari dulu sebelum create.
   */
  async getClinicalEncounters(patientId: string): Promise<BackendClinicalEncounter[]> {
    const profile = await apiClient.get<BackendProfile>(`/patients/${patientId}/profile`);
    return profile.clinical_encounters ?? [];
  },

  async create(draft: CreatePersonDraft): Promise<CreatedPersonResult> {
    // Cakupan organisasi/site: gunakan pilihan master data bila valid, fallback resolveScope()
    const isUuid = (v?: string) =>
      Boolean(v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));
    const scope =
      isUuid(draft.organizationId) && isUuid(draft.orgUnitId) && isUuid(draft.siteId)
        ? {
            organizationId: draft.organizationId,
            orgUnitId: draft.orgUnitId,
            siteId: draft.siteId,
            siteCode: draft.siteCode || "SITE-PLANT-01",
          }
        : await resolveScope();

    const safeJobTaskId =
      draft.jobTaskId && isUuid(draft.jobTaskId) ? draft.jobTaskId : undefined;

    const created = await apiClient.post<BackendCreateResult>("/patients", {
      employeeNo: draft.employeeNo,
      fullName: draft.fullName,
      birthDate: draft.birthDate,
      sex: draft.sex === "MALE" ? "M" : "F",
      email: draft.email,
      phone: draft.phone,
      organizationId: scope.organizationId,
      orgUnitId: scope.orgUnitId,
      siteId: scope.siteId,
      siteCode: scope.siteCode,
      ...(safeJobTaskId ? { jobTaskId: safeJobTaskId } : {}),
      identifierType: draft.identifierType,
      identifierValue: draft.identifierValue,
      patientType: draft.patientType || "PERMANENT_EMPLOYEE",
    });

    // Kirim consent digital (POST /consents/send) -> token verifikasi publik
    let consent: BackendConsentResult = {};
    let deliveryStatus: CreatedPersonResult["deliveryStatus"] = "SIMULATED_FAILED";
    let backendDeliveryStatus: CreatedPersonResult["backendDeliveryStatus"] = "FAILED";
    let deliveryError: string | undefined;
    try {
      consent = await apiClient.post<BackendConsentResult>("/consents/send", {
        patientId: created.id,
        // Harus salah satu enum ConsentType backend; nilai lain -> error dari server.
        consentType: draft.consentType || "DATA_PROCESSING",
      });
      deliveryStatus = "SIMULATED_SENT";
      backendDeliveryStatus = consent.deliveryStatus ?? "MOCK_SENT";
    } catch (e) {
      deliveryStatus = "SIMULATED_FAILED";
      backendDeliveryStatus = "FAILED";
      // Jangan sembunyikan kegagalan: UI wajib tahu consent TIDAK terkirim.
      deliveryError = e instanceof Error ? e.message : "Permintaan consent gagal dikirim.";
    }

    return {
      patientId: created.id,
      employeeId: created.employeeNo,
      mrn: created.medicalRecordNo,
      consentId: consent.consentId ?? "",
      consentStatus: deliveryStatus === "SIMULATED_SENT" ? "PENDING" : "DELIVERY_FAILED",
      consentLink: consent.verificationToken
        ? `${window.location.origin}/public/consent/${consent.verificationToken}`
        : "",
      deliveryStatus,
      backendDeliveryStatus,
      deliveryError,
    };
  },

  async duplicateCheck(input: DuplicateCheckInput): Promise<DuplicateCheckResult> {
    // Endpoint backend asli: POST /patients/check-duplicate memeriksa hash
    // identifier di server (bukan tebakan dari daftar pasien).
    const res = await apiClient.post<{
      isDuplicate: boolean;
      severity: "NONE" | "WARNING" | "BLOCK";
      message: string;
      existingPerson?: {
        id: string;
        fullName: string;
        mrn: string;
        employeeNo?: string | null;
        maskedIdentifier?: string | null;
        siteName?: string;
        employmentStatus?: string;
      };
    }>("/patients/check-duplicate", {
      identifierType: input.identifierType,
      identifierValue: input.identifierValue,
      fullName: input.fullName,
    });
    return {
      isDuplicate: res.isDuplicate,
      severity: res.severity,
      message: res.message,
      existingPerson: res.existingPerson
        ? {
            id: res.existingPerson.id,
            fullName: res.existingPerson.fullName,
            mrn: res.existingPerson.mrn,
            employeeNo: res.existingPerson.employeeNo ?? "",
            employmentStatus:
              res.existingPerson.employmentStatus === "INACTIVE" ? "INACTIVE" : "ACTIVE",
          }
        : undefined,
    };
  },

  async sendConsent(
    patientId: string,
    consentType: string
  ): Promise<{
    success: boolean;
    message?: string;
    consentId?: string;
    consentLink?: string;
    deliveryStatus: CreatedPersonResult["deliveryStatus"];
    deliveryError?: string;
  }> {
    try {
      const res = await apiClient.post<BackendConsentResult>("/consents/send", {
        patientId,
        consentType: consentType || "DATA_PROCESSING",
      });
      return {
        success: true,
        message: res.message,
        consentId: res.consentId,
        consentLink: res.verificationToken
          ? `${typeof window === "undefined" ? "" : window.location.origin}/public/consent/${res.verificationToken}`
          : undefined,
        deliveryStatus: "SIMULATED_SENT",
      };
    } catch (e) {
      return {
        success: false,
        deliveryStatus: "SIMULATED_FAILED",
        deliveryError: e instanceof Error ? e.message : "Permintaan consent gagal dikirim.",
      };
    }
  },

  async verifyConsent(
    token: string,
    action: string
  ): Promise<{
    success: boolean;
    status: ConsentStatus;
    tokenState?: "VALID" | "USED" | "REVOKED" | "EXPIRED";
    patientName?: string;
    consentType?: string;
    expiresAt?: string;
    message?: string;
  }> {
    const res = await apiClient.post<BackendConsentResult>(
      "/public/consents/verify",
      { token, action }
    );
    const isExpired = (res.status ?? "").toUpperCase() === "EXPIRED";
    return {
      success: !isExpired && (res.status ?? "SUCCESS") === "SUCCESS",
      status: isExpired ? "EXPIRED" : mapConsentStatus(res.consentStatus),
      tokenState: isExpired ? "EXPIRED" : res.tokenState,
      patientName: res.patientName,
      consentType: res.consentType,
      expiresAt: res.expiresAt,
      message: res.message,
    };
  },

  async listDocuments(patientId: string): Promise<BackendPatientDocument[]> {
    return apiClient.get<BackendPatientDocument[]>(`/patients/${patientId}/documents`);
  },

  async uploadDocument(
    patientId: string,
    file: File,
    documentType = "SUPPORTING_DOCUMENT"
  ): Promise<BackendPatientDocument> {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("documentType", documentType);
    return apiClient.postForm<BackendPatientDocument>(
      `/patients/${patientId}/documents`,
      formData
    );
  },

  async getDocumentDownloadUrl(
    patientId: string,
    documentId: string
  ): Promise<{ id: string; url: string; objectKey?: string; expiresIn: number }> {
    return apiClient.get<{ id: string; url: string; objectKey?: string; expiresIn: number }>(
      `/patients/${patientId}/documents/${documentId}/download`
    );
  },
};
