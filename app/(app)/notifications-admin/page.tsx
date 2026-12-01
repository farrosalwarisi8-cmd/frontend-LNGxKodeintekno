"use client";

import { useCallback, useEffect, useState } from "react";
import { Can } from "@/components/can";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Select } from "@/shared/components/design-system/select";
import { Modal } from "@/shared/components/design-system/modal";
import { EmptyState } from "@/shared/components/design-system/empty-state";
import { ErrorState } from "@/shared/components/design-system/error-state";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { formatDateTime } from "@/lib/format";
import {
  NOTIFICATION_CHANNELS,
  notificationService,
  type BackendNotificationTemplate,
  type EscalationCheckResult,
  type NotificationChannel,
} from "@/lib/services/notification.service";
import { BellRing, Mail, Plus, RefreshCw, Send, ShieldAlert } from "lucide-react";

const CHANNEL_LABELS: Record<NotificationChannel, string> = {
  EMAIL: "Email",
  SMS: "SMS",
  WHATSAPP: "WhatsApp",
  IN_APP_WEBSOCKET: "In-App WebSocket",
};

const EMPTY_FORM: {
  code: string;
  channel: NotificationChannel;
  subjectTemplate: string;
  bodyTemplate: string;
} = {
  code: "",
  channel: "EMAIL",
  subjectTemplate: "",
  bodyTemplate: "",
};

/**
 * Admin Notifikasi & Eskalasi (Domain 9 — khusus SYSTEM_ADMIN):
 *   GET  /api/v1/admin/notification-templates
 *   POST /api/v1/admin/notification-templates
 *   POST /api/v1/admin/escalation/run-check
 */
export default function NotificationsAdminPage() {
  const [templates, setTemplates] = useState<BackendNotificationTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [escalating, setEscalating] = useState(false);
  const [escalationResult, setEscalationResult] =
    useState<EscalationCheckResult | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await notificationService.getTemplates();
      setTemplates(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Gagal memuat template notifikasi dari backend."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const handleCreateTemplate = async () => {
    setActionError(null);
    setActionMsg(null);
    if (
      !formData.code.trim() ||
      !formData.subjectTemplate.trim() ||
      !formData.bodyTemplate.trim()
    ) {
      setActionError("Kode template, subjek, dan isi pesan wajib diisi.");
      return;
    }
    setSaving(true);
    try {
      await notificationService.createTemplate({
        code: formData.code.trim(),
        channel: formData.channel,
        subjectTemplate: formData.subjectTemplate.trim(),
        bodyTemplate: formData.bodyTemplate.trim(),
      });
      setShowModal(false);
      setFormData({ ...EMPTY_FORM });
      setActionMsg("Template notifikasi berhasil dibuat di server.");
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Gagal membuat template notifikasi.");
    } finally {
      setSaving(false);
    }
  };

  const handleRunEscalation = async () => {
    setEscalating(true);
    setActionError(null);
    setActionMsg(null);
    try {
      const res = await notificationService.runEscalationCheck();
      setEscalationResult(res);
      setActionMsg(
        `Pemeriksaan eskalasi selesai: ${res.evaluatedCount ?? 0} restriksi dievaluasi, ${res.escalatedCount ?? 0} dieskalasi.`
      );
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Gagal menjalankan mesin eskalasi."
      );
    } finally {
      setEscalating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            Admin Notifikasi &amp; Eskalasi
          </h1>
          <p className="text-sm text-muted-foreground">
            Kelola template pesan lintas kanal (Email, SMS, WhatsApp, In-App WebSocket) dan
            picu pemeriksaan eskalasi restriksi MCU yang belum diakui.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            Muat Ulang
          </Button>
          <Can action="escalation.run">
            <Button
              variant="outline"
              onClick={() => void handleRunEscalation()}
              loading={escalating}
              disabled={escalating}
            >
              <Send className="size-4" />
              Jalankan Cek Eskalasi
            </Button>
          </Can>
          <Can action="system-config.manage">
            <Button
              onClick={() => {
                setActionError(null);
                setShowModal(true);
              }}
            >
              <Plus className="size-4" />
              Template Baru
            </Button>
          </Can>
        </div>
      </div>

      {actionMsg && (
        <div className="rounded-xl bg-success-50 p-3 text-sm text-success-700" role="status">
          {actionMsg}
        </div>
      )}
      {actionError && (
        <div
          className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700"
          role="alert"
        >
          {actionError}
        </div>
      )}

      {/* Hasil Cek Eskalasi Terbaru */}
      {escalationResult && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="size-4 text-warning-600" />
              Hasil Pemeriksaan Eskalasi Terbaru
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border p-3">
                <p className="text-xs text-muted-foreground">Restriksi Dievaluasi</p>
                <p className="text-xl font-semibold text-foreground">
                  {escalationResult.evaluatedCount ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-xs text-muted-foreground">Event Dieskalasi</p>
                <p className="text-xl font-semibold text-warning-700">
                  {escalationResult.escalatedCount ?? 0}
                </p>
              </div>
            </div>
            {escalationResult.escalatedEvents &&
              escalationResult.escalatedEvents.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Rincian Event Eskalasi ({escalationResult.escalatedEvents.length})
                  </p>
                  <div className="max-h-60 space-y-2 overflow-y-auto">
                    {escalationResult.escalatedEvents.map((ev, idx) => (
                      <div
                        key={ev.id ?? String(idx)}
                        className="rounded-lg border border-border p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-foreground">
                            Restriksi: {ev.restriction_id ?? ev.id ?? "—"}
                          </span>
                          {ev.level != null && (
                            <Badge variant="warning">Level {ev.level}</Badge>
                          )}
                        </div>
                        <p className="mt-1 text-muted-foreground">
                          {ev.escalated_to ? `Tujuan: ${ev.escalated_to}` : ""}
                          {ev.escalated_at
                            ? ` · ${formatDateTime(ev.escalated_at)}`
                            : ""}
                        </p>
                        {ev.reason && (
                          <p className="mt-0.5 text-text-secondary">{ev.reason}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
          </CardContent>
        </Card>
      )}

      {/* Daftar Template */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="size-4 text-primary-600" />
            Daftar Template Notifikasi ({templates.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading && (
            <div className="space-y-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          )}

          {!loading && error && (
            <ErrorState
              title="Gagal memuat template"
              message={error}
              onRetry={() => void load()}
            />
          )}

          {!loading && !error && templates.length === 0 && (
            <EmptyState
              icon={BellRing}
              title="Belum ada template notifikasi"
              description="Buat template baru untuk email, SMS, WhatsApp, atau notifikasi In-App WebSocket."
            />
          )}

          {!loading && !error && templates.length > 0 && (
            <div className="space-y-2">
              {templates.map((tpl) => (
                <div
                  key={tpl.id ?? tpl.code}
                  className="rounded-xl border border-border p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-foreground">
                      {tpl.code}
                    </span>
                    {tpl.channel && (
                      <Badge variant="info">
                        {CHANNEL_LABELS[tpl.channel as NotificationChannel] ??
                          tpl.channel}
                      </Badge>
                    )}
                  </div>
                  {tpl.subject_template && (
                    <p className="mt-1 text-sm font-medium text-text-secondary">
                      {tpl.subject_template}
                    </p>
                  )}
                  {tpl.body_template && (
                    <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                      {tpl.body_template}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Template Notifikasi Baru"
        size="md"
      >
        <div className="space-y-3">
          <Input
            label="Kode Template"
            value={formData.code}
            onChange={(e) => setFormData((f) => ({ ...f, code: e.target.value }))}
            placeholder="MCU_REMINDER_H30"
          />
          <Select
            label="Channel"
            value={formData.channel}
            onChange={(e) =>
              setFormData((f) => ({
                ...f,
                channel: e.target.value as NotificationChannel,
              }))
            }
            options={NOTIFICATION_CHANNELS.map((c) => ({
              value: c,
              label: `${CHANNEL_LABELS[c]} (${c})`,
            }))}
          />
          <Input
            label="Subjek"
            value={formData.subjectTemplate}
            onChange={(e) =>
              setFormData((f) => ({ ...f, subjectTemplate: e.target.value }))
            }
            placeholder="Pengingat MCU - {{nama}}"
          />
          <div>
            <label className="mb-1 block text-sm font-medium text-foreground">
              Isi Pesan
            </label>
            <textarea
              className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground"
              rows={5}
              value={formData.bodyTemplate}
              onChange={(e) =>
                setFormData((f) => ({ ...f, bodyTemplate: e.target.value }))
              }
              placeholder="MCU Anda akan berakhir pada {{tanggal}}."
            />
          </div>
          {actionError && <p className="text-xs text-danger-600">{actionError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowModal(false)}>
              Batal
            </Button>
            <Button onClick={() => void handleCreateTemplate()} loading={saving}>
              Simpan Template
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
