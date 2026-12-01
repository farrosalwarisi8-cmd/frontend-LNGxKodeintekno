import { apiClient } from "@/lib/api-client";

/**
 * Modul 6 — Notifikasi, Reminder & Escalation Engine.
 * Endpoint backend (Domain 9):
 *   GET  /api/v1/notifications
 *   PUT  /api/v1/notifications/:id/read
 *   GET  /api/v1/admin/notification-templates
 *   POST /api/v1/admin/notification-templates
 *   POST /api/v1/admin/escalation/run-check
 */

export type NotificationChannel =
  | "EMAIL"
  | "SMS"
  | "WHATSAPP"
  | "IN_APP_WEBSOCKET";

export const NOTIFICATION_CHANNELS: readonly NotificationChannel[] = [
  "EMAIL",
  "SMS",
  "WHATSAPP",
  "IN_APP_WEBSOCKET",
] as const;

export interface BackendNotificationTemplate {
  id?: string;
  code?: string;
  channel?: NotificationChannel | string;
  subject_template?: string;
  body_template?: string;
}

export interface EscalatedEventItem {
  id?: string;
  restriction_id?: string;
  level?: number;
  escalated_to?: string;
  escalated_at?: string;
  reason?: string;
  [key: string]: unknown;
}

export interface EscalationCheckResult {
  evaluatedCount?: number;
  escalatedCount?: number;
  escalatedEvents?: EscalatedEventItem[];
}

export interface BackendNotification {
  id: string;
  template_id?: string | null;
  user_id?: string | null;
  patient_id?: string | null;
  related_type?: string | null;
  related_id?: string | null;
  status: "QUEUED" | "SENT" | "FAILED" | "READ" | string;
  scheduled_at?: string;
  created_at?: string;
  template?: BackendNotificationTemplate | null;
  deliveries?: Array<Record<string, unknown>>;
}

export const notificationService = {
  async getAll(): Promise<BackendNotification[]> {
    return apiClient.get<BackendNotification[]>("/notifications");
  },

  async markAsRead(id: string): Promise<unknown> {
    return apiClient.put(`/notifications/${id}/read`);
  },

  async getTemplates(): Promise<BackendNotificationTemplate[]> {
    return apiClient.get<BackendNotificationTemplate[]>("/admin/notification-templates");
  },

  async createTemplate(body: {
    code: string;
    channel: NotificationChannel | string;
    subjectTemplate: string;
    bodyTemplate: string;
  }): Promise<unknown> {
    return apiClient.post("/admin/notification-templates", body);
  },

  async runEscalationCheck(): Promise<EscalationCheckResult> {
    return apiClient.post<EscalationCheckResult>("/admin/escalation/run-check");
  },
};
