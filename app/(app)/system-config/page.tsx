"use client";

import { Can } from "@/components/can";
import { useCallback, useEffect, useState } from "react";
import { Card } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Modal } from "@/shared/components/design-system/modal";
import { EmptyState } from "@/shared/components/design-system/empty-state";
import { ErrorState } from "@/shared/components/design-system/error-state";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  systemService,
  type BackendSystemSetting,
  type HealthLivenessResult,
  type HealthReadinessResult,
} from "@/lib/services/system.service";
import {
  Settings,
  Plus,
  RotateCcw,
  Activity,
  Server,
  Pencil,
  Search,
  CheckCircle2,
  XCircle,
} from "lucide-react";

export default function SystemConfigPage() {
  const [settings, setSettings] = useState<BackendSystemSetting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [showModal, setShowModal] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [formKey, setFormKey] = useState("");
  const [formValue, setFormValue] = useState("{}");
  const [formVersion, setFormVersion] = useState("");
  const [formEffectiveAt, setFormEffectiveAt] = useState("");
  const [valueError, setValueError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [liveness, setLiveness] = useState<HealthLivenessResult | null>(null);
  const [readiness, setReadiness] = useState<HealthReadinessResult | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await systemService.listSettings({
        page: 1,
        limit: 50,
        search: search.trim() || undefined,
      });
      setSettings(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat konfigurasi sistem.");
    } finally {
      setLoading(false);
    }
  }, [search]);

  const loadHealthProbes = useCallback(async () => {
    setLoadingHealth(true);
    setHealthError(null);
    try {
      const [liveRes, readyRes] = await Promise.allSettled([
        systemService.getLiveness(),
        systemService.getReadiness(),
      ]);
      if (liveRes.status === "fulfilled") setLiveness(liveRes.value);
      if (readyRes.status === "fulfilled") setReadiness(readyRes.value);
      if (liveRes.status === "rejected" && readyRes.status === "rejected") {
        setHealthError("Gagal menghubungi endpoint health probe backend.");
      }
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(() => void loadHealthProbes(), 0);
    return () => clearTimeout(timer);
  }, [loadHealthProbes]);

  const openCreateModal = () => {
    setEditingKey(null);
    setFormKey("");
    setFormValue("{}");
    setFormVersion("");
    setFormEffectiveAt("");
    setActionError(null);
    setActionMsg(null);
    setValueError(null);
    setShowModal(true);
  };

  const openEditModal = (setting: BackendSystemSetting) => {
    setEditingKey(setting.setting_key);
    setFormKey(setting.setting_key);
    setFormValue(JSON.stringify(setting.setting_value ?? {}, null, 2));
    setFormVersion(setting.version ?? "");
    setFormEffectiveAt(setting.effective_at ? setting.effective_at.slice(0, 16) : "");
    setActionError(null);
    setActionMsg(null);
    setValueError(null);
    setShowModal(true);
  };

  const handleSubmit = async () => {
    setActionError(null);
    setActionMsg(null);
    setValueError(null);
    if (!formKey.trim()) {
      setActionError("Kunci setting wajib diisi.");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(formValue);
    } catch {
      setValueError('Nilai harus berupa JSON yang valid (mis. {"maxFailedLoginAttempts": 5}).');
      return;
    }
    setSaving(true);
    try {
      const effectiveIso = formEffectiveAt ? new Date(formEffectiveAt).toISOString() : undefined;
      if (editingKey) {
        await systemService.updateSetting(editingKey, {
          setting_value: parsed,
          version: formVersion.trim() || undefined,
          effective_at: effectiveIso,
        });
        setActionMsg(`Konfigurasi "${editingKey}" berhasil diperbarui.`);
      } else {
        await systemService.createSetting({
          setting_key: formKey.trim(),
          setting_value: parsed,
          version: formVersion.trim() || undefined,
          effective_at: effectiveIso,
        });
        setActionMsg("Konfigurasi baru tersimpan.");
      }
      setShowModal(false);
      setEditingKey(null);
      setFormKey("");
      setFormValue("{}");
      setFormVersion("");
      setFormEffectiveAt("");
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Gagal menyimpan konfigurasi.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (key: string) => {
    setActionError(null);
    setActionMsg(null);
    try {
      await systemService.deleteSetting(key);
      setActionMsg(`Konfigurasi "${key}" dihapus.`);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Gagal menghapus konfigurasi.");
    }
  };

  const handleResetDefaults = async () => {
    setActionError(null);
    setActionMsg(null);
    try {
      await systemService.resetDefaults();
      setActionMsg("Konfigurasi dikembalikan ke nilai default.");
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Gagal mereset konfigurasi.");
    }
  };

  const dbStatus =
    readiness?.info?.database?.status ??
    readiness?.details?.database?.status ??
    readiness?.error?.database?.status ??
    "—";

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Konfigurasi Sistem</h1>
          <p className="text-sm text-muted-foreground">
            Konfigurasi dinamis backend dan status kesehatan server (SRE Health Probes)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Can action="system-config.manage">
            <Button variant="outline" onClick={handleResetDefaults}>
              <RotateCcw className="size-4" />
              Reset Default
            </Button>
            <Button onClick={openCreateModal}>
              <Plus className="size-4" />
              Tambah Setting
            </Button>
          </Can>
        </div>
      </div>

      <Card className="p-4">
        <Input
          placeholder="Cari kunci setting..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search />}
        />
      </Card>

      {actionMsg && (
        <div className="rounded-xl bg-success-50 p-3 text-sm text-success-700">{actionMsg}</div>
      )}
      {actionError && (
        <div className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700">
          {actionError}
        </div>
      )}

      {loading && (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}

      {!loading && error && (
        <ErrorState title="Gagal memuat konfigurasi" message={error} onRetry={load} />
      )}

      {!loading && !error && settings.length === 0 && (
        <EmptyState
          title="Belum ada konfigurasi"
          description="Belum ada setting tersimpan di backend atau tidak ada yang cocok dengan pencarian."
          icon={Settings}
        />
      )}

      {!loading && !error && settings.length > 0 && (
        <div className="space-y-3">
          {settings.map((setting) => (
            <Card key={setting.setting_key} className="p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-foreground">{setting.setting_key}</p>
                    {setting.version && <Badge variant="default">v{setting.version}</Badge>}
                    {setting.effective_at && (
                      <Badge variant="outline">Efektif {formatDate(setting.effective_at)}</Badge>
                    )}
                  </div>
                  <pre className="max-h-32 overflow-auto rounded-lg bg-muted p-2 font-mono text-xs text-muted-foreground">
                    {JSON.stringify(setting.setting_value, null, 2)}
                  </pre>
                  {setting.updated_at && (
                    <p className="text-xs text-muted-foreground">
                      Diperbarui {formatDateTime(setting.updated_at)}
                    </p>
                  )}
                </div>
                <Can action="system-config.manage">
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEditModal(setting)}
                    >
                      <Pencil className="size-3.5" />
                      Ubah
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDelete(setting.setting_key)}
                    >
                      Hapus
                    </Button>
                  </div>
                </Can>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* SRE Health Probes (/health/liveness & /health/readiness) */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="size-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold text-foreground">Liveness Probe</h2>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void loadHealthProbes()}>
              Cek Ulang
            </Button>
          </div>
          {loadingHealth && <Skeleton className="mt-3 h-20 w-full" />}
          {!loadingHealth && healthError && !liveness && (
            <p className="mt-3 text-sm text-danger-600">{healthError}</p>
          )}
          {!loadingHealth && liveness && (
            <dl className="mt-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">Status Layanan</dt>
                <dd>
                  <Badge variant={liveness.status === "UP" ? "success" : "danger"}>
                    {liveness.status === "UP" ? (
                      <CheckCircle2 className="mr-1 size-3" />
                    ) : (
                      <XCircle className="mr-1 size-3" />
                    )}
                    {liveness.status}
                  </Badge>
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Uptime</dt>
                <dd className="font-medium text-foreground">
                  {Math.floor(liveness.uptime)} detik
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Waktu Server</dt>
                <dd className="font-mono text-foreground">{formatDateTime(liveness.timestamp)}</dd>
              </div>
            </dl>
          )}
        </Card>

        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Server className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold text-foreground">Readiness Probe (Database)</h2>
          </div>
          {loadingHealth && <Skeleton className="mt-3 h-20 w-full" />}
          {!loadingHealth && healthError && !readiness && (
            <p className="mt-3 text-sm text-danger-600">{healthError}</p>
          )}
          {!loadingHealth && readiness && (
            <dl className="mt-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">Status Kesiapan</dt>
                <dd>
                  <Badge variant={readiness.status === "ok" ? "success" : "danger"}>
                    {readiness.status.toUpperCase()}
                  </Badge>
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">PostgreSQL Database</dt>
                <dd>
                  <Badge variant={dbStatus === "up" ? "success" : "danger"}>
                    {String(dbStatus).toUpperCase()}
                  </Badge>
                </dd>
              </div>
            </dl>
          )}
        </Card>
      </div>

      {showModal && (
        <Modal
          open
          onClose={() => setShowModal(false)}
          title={editingKey ? `Ubah Setting: ${editingKey}` : "Tambah Setting Sistem"}
        >
          <div className="space-y-3">
            <Input
              label="Kunci Setting"
              value={formKey}
              disabled={Boolean(editingKey)}
              onChange={(e) => setFormKey(e.target.value)}
              placeholder="AUTH_SECURITY_POLICY"
            />
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                Nilai (JSON)
              </label>
              <textarea
                className="w-full rounded-xl border border-border bg-card px-3 py-2 font-mono text-xs"
                rows={6}
                value={formValue}
                onChange={(e) => setFormValue(e.target.value)}
              />
              {valueError && <p className="mt-1 text-xs text-danger-600">{valueError}</p>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Versi (opsional)"
                value={formVersion}
                onChange={(e) => setFormVersion(e.target.value)}
                placeholder="1.0"
              />
              <Input
                label="Efektif Mulai (opsional)"
                type="datetime-local"
                value={formEffectiveAt}
                onChange={(e) => setFormEffectiveAt(e.target.value)}
              />
            </div>
            {actionError && <p className="text-xs text-danger-600">{actionError}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowModal(false)}>
                Batal
              </Button>
              <Button onClick={handleSubmit} disabled={saving}>
                {saving ? "Menyimpan..." : editingKey ? "Perbarui" : "Simpan"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
