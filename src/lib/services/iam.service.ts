import { apiClient } from "@/lib/api-client";

/**
 * Modul 7 — IAM (User Management & Audit Log).
 * Endpoint backend (Domain 1):
 *   GET  /api/v1/iam/users?page=&limit=
 *   GET  /api/v1/iam/users/:id
 *   GET  /api/v1/iam/audit-logs?page=&limit=
 *   POST /api/v1/iam/audit-logs/verify-chain
 */

export interface BackendUserRole {
  id: string;
  org_unit_id?: string;
  site_id?: string;
  role?: { id?: string; code?: string; name?: string; data_scope?: string };
  site?: { id?: string; code?: string; name?: string };
}

export interface BackendUserRow {
  id: string;
  username: string;
  email?: string;
  active?: boolean;
  /** "TOTP" | "NONE" — metode MFA terdaftar pada akun (GET /iam/users). */
  mfa_method?: string | null;
  last_login_at?: string | null;
  created_at?: string;
  user_roles?: BackendUserRole[];
}

export interface BackendAuditLogRow {
  id: string;
  actor_user_id?: string | null;
  action: string;
  resource_type: string;
  resource_id?: string | null;
  prev_hash?: string;
  event_hash?: string;
  ip_hash?: string | null;
  payload_snapshot?: unknown;
  created_at: string;
  actor?: { id?: string; username?: string; email?: string };
}

export interface AuditChainResult {
  isValid: boolean;
  brokenAtIndex?: number;
  brokenEntryId?: string;
  /** Field tambahan dari backend (verify-chain): ringkasan verifikasi. */
  verified?: boolean;
  totalEventsChecked?: number;
  reason?: string | null;
  message?: string;
}

export interface BackendRoleRow {
  id: string;
  code: string;
  name: string;
  data_scope?: string;
  is_medical?: boolean;
}

export interface CreateUserInput {
  username: string;
  email: string;
  password: string;
  roleCode: string;
  siteId?: string;
  siteCode?: string;
  orgUnitId?: string;
  organizationId?: string;
  active?: boolean;
}

export interface UpdateUserInput {
  email?: string;
  active?: boolean;
  roleCode?: string;
  siteId?: string;
  siteCode?: string;
  orgUnitId?: string;
  newPassword?: string;
  resetMfa?: boolean;
}

/**
 * Dipertahankan untuk kompatibilitas impor lama.
 */
export class IamOperationUnsupportedError extends Error {
  constructor(operation: string, detail: string) {
    super(
      `Operasi IAM "${operation}" belum tersedia di backend saat ini: ${detail}`
    );
    this.name = "IamOperationUnsupportedError";
  }
}

export const iamService = {
  /** GET /iam/users/roles — daftar master role RBAC backend. */
  async listRoles(): Promise<BackendRoleRow[]> {
    return apiClient.get<BackendRoleRow[]>("/iam/users/roles");
  },

  /** POST /iam/users — membuat akun user baru dengan penugasan role & site. */
  async createUser(input: CreateUserInput): Promise<BackendUserRow> {
    return apiClient.post<BackendUserRow>("/iam/users", input);
  },

  /** PATCH /iam/users/:id — memperbarui role/site, status aktif, email, atau reset password/MFA. */
  async updateUser(id: string, input: UpdateUserInput): Promise<BackendUserRow> {
    return apiClient.patch<BackendUserRow>(`/iam/users/${id}`, input);
  },

  /** POST /iam/users/:id/unlock — membuka akun yang terkunci (route backend nyata). */
  async unlockUser(id: string): Promise<{ success: boolean; username?: string; message?: string }> {
    return apiClient.post<{ success: boolean; username?: string; message?: string }>(
      `/iam/users/${id}/unlock`,
      {}
    );
  },

  async listUsers(page = 1, limit = 20) {
    const res = await apiClient.getPaged<BackendUserRow[]>(
      `/iam/users?page=${page}&limit=${limit}`
    );
    return { data: res.data ?? [], meta: res.meta };
  },

  async getUser(id: string): Promise<BackendUserRow> {
    return apiClient.get<BackendUserRow>(`/iam/users/${id}`);
  },

  async listAuditLogs(
    page = 1,
    limit = 20,
    filters?: {
      action?: string;
      resourceType?: string;
      actorUserId?: string;
      startDate?: string;
      endDate?: string;
    }
  ) {
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (filters?.action) qs.set("action", filters.action);
    if (filters?.resourceType) qs.set("resourceType", filters.resourceType);
    if (filters?.actorUserId) qs.set("actorUserId", filters.actorUserId);
    if (filters?.startDate) qs.set("startDate", filters.startDate);
    if (filters?.endDate) qs.set("endDate", filters.endDate);
    const res = await apiClient.getPaged<BackendAuditLogRow[]>(`/iam/audit-logs?${qs.toString()}`);
    return { data: res.data ?? [], meta: res.meta };
  },

  async getAuditLog(id: string): Promise<BackendAuditLogRow> {
    return apiClient.get<BackendAuditLogRow>(`/iam/audit-logs/${id}`);
  },

  async verifyChain(): Promise<AuditChainResult> {
    return apiClient.post<AuditChainResult>("/iam/audit-logs/verify-chain");
  },
};
