"use client";

/**
 * Interoperabilitas & API Key — Domain 10:
 *   POST /api/v1/admin/api-clients           (SYSTEM_ADMIN)
 *   GET  /api/v1/satusehat/status            (SYSTEM_ADMIN, DOCTOR_OH, DOCTOR_CLINIC)
 *   GET  /api/v1/mcu-status/:identifier      (X-API-Key header — 15-field Turnstile Gateway)
 */

import { Can } from "@/components/can";
import { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Modal } from "@/shared/components/design-system/modal";
import { EmptyState } from "@/shared/components/design-system/empty-state";
import { ErrorState } from "@/shared/components/design-system/error-state";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  integrationService,
  type CreateApiClientResult,
  type SatuSehatStatusResponse,
} from "@/lib/services/integration.service";
import { masterDataService } from "@/lib/services/master-data.service";
import { getJwtClaims } from "@/lib/services/reference.service";
import {
  KeyRound,
  Plus,
  Copy,
  Check,
  AlertTriangle,
  ShieldCheck,
  Cloud,
  RefreshCw,
  ScanLine,
} from "lucide-react";

const AVAILABLE_SCOPES = ["mcu_status:read", "turnstile:verify", "hris:sync"];

const EMPTY_FORM = {
  organizationId: "",
  clientName: "",
  allowedNetwork: "",
  rateLimitPerMinute: "300",
  scopes: [] as string[],
};

interface CreatedClientNote {
  clientId: string;
  clientName: string;
  createdAt: string;
}

export default function ApiKeysPage() {
  const [activeTab, setActiveTab] = useState<"clients" | "satusehat" | "turnstile">(
    "clients"
  );

  // Tab 1: API Clients
  const [organizations, setOrganizations] = useState<
    Array<{ id: string; name: string; code: string }>
  >([]);
  const [loadingOrgs, setLoadingOrgs] = useState(true);
  const [orgError, setOrgError] = useState<string | null>(null);

  const [created, setCreated] = useState<CreatedClientNote[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [revealedKey, setRevealedKey] = useState<CreateApiClientResult | null>(null);
  const [copied, setCopied] = useState(false);

  // Tab 2: SATUSEHAT Status
  const [satusehatStatus, setSatusehatStatus] =
    useState<SatuSehatStatusResponse | null>(null);
  const [satusehatLoading, setSatusehatLoading] = useState(false);
  const [satusehatError, setSatusehatError] = useState<string | null>(null);

  // Tab 3: Turnstile 15-Field Tester
  const [turnstileIdentifier, setTurnstileIdentifier] = useState("");
  const [turnstileApiKey, setTurnstileApiKey] = useState("");
  const [turnstileBusy, setTurnstileBusy] = useState(false);
  const [turnstileError, setTurnstileError] = useState<string | null>(null);
  const [turnstileResult, setTurnstileResult] =
    useState<Record<string, unknown> | null>(null);

  const loadOrganizations = useCallback(async () => {
    setLoadingOrgs(true);
    setOrgError(null);
    try {
      const orgs = await masterDataService.listOrganizations();
      if (orgs.length > 0) {
        setOrganizations(orgs.map((o) => ({ id: o.id, name: o.name, code: o.code })));
      } else {
        const claims = getJwtClaims();
        if (claims?.organizationId) {
          setOrganizations([
            {
              id: claims.organizationId,
              name: "Organisasi Akun Aktif",
              code: claims.organizationId.slice(0, 8),
            },
          ]);
        } else {
          setOrganizations([]);
        }
      }
    } catch (e) {
      const claims = getJwtClaims();
      if (claims?.organizationId) {
        setOrganizations([
          {
            id: claims.organizationId,
            name: "Organisasi Akun Aktif",
            code: claims.organizationId.slice(0, 8),
          },
        ]);
      } else {
        setOrgError(e instanceof Error ? e.message : "Gagal memuat daftar organisasi.");
      }
    } finally {
      setLoadingOrgs(false);
    }
  }, []);

  const loadSatusehatStatus = useCallback(async () => {
    setSatusehatLoading(true);
    setSatusehatError(null);
    try {
      const data = await integrationService.getSatusehatStatus();
      setSatusehatStatus(data);
    } catch (e) {
      setSatusehatError(
        e instanceof Error ? e.message : "Gagal memuat status integrasi SATUSEHAT."
      );
    } finally {
      setSatusehatLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void loadOrganizations(), 0);
    return () => clearTimeout(timer);
  }, [loadOrganizations]);

  useEffect(() => {
    if (activeTab === "satusehat" && !satusehatStatus && !satusehatLoading) {
      const timer = setTimeout(() => void loadSatusehatStatus(), 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [activeTab, satusehatStatus, satusehatLoading, loadSatusehatStatus]);

  const toggleScope = (scope: string) => {
    setFormData((f) => ({
      ...f,
      scopes: f.scopes.includes(scope)
        ? f.scopes.filter((s) => s !== scope)
        : [...f.scopes, scope],
    }));
  };

  const handleSubmit = async () => {
    setActionError(null);
    if (!formData.organizationId.trim()) {
      setActionError("Organisasi wajib dipilih.");
      return;
    }
    if (!formData.clientName.trim()) {
      setActionError("Nama klien wajib diisi.");
      return;
    }
    if (formData.scopes.length === 0) {
      setActionError("Pilih minimal satu scope agar klien tidak dibuat tanpa hak akses.");
      return;
    }
    const rawRate = formData.rateLimitPerMinute.trim();
    let parsedRate: number | undefined;
    if (rawRate !== "") {
      const num = Number(rawRate);
      if (!Number.isInteger(num) || num < 1) {
        setActionError("Batas request / menit harus berupa bilangan bulat positif.");
        return;
      }
      parsedRate = num;
    }

    setSaving(true);
    try {
      const result = await integrationService.createApiClient({
        organizationId: formData.organizationId.trim(),
        clientName: formData.clientName.trim(),
        allowedNetwork: formData.allowedNetwork.trim() || undefined,
        rateLimitPerMinute: parsedRate,
        scopes: formData.scopes,
      });
      setRevealedKey(result);
      setCopied(false);
      setCreated((prev) => [
        {
          clientId: result.clientId,
          clientName: result.clientName,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setShowModal(false);
      setFormData({ ...EMPTY_FORM });
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Gagal membuat API client.");
    } finally {
      setSaving(false);
    }
  };

  const copyKey = async () => {
    if (!revealedKey) return;
    try {
      await navigator.clipboard.writeText(revealedKey.apiKey);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const handleTestTurnstile = async () => {
    setTurnstileError(null);
    setTurnstileResult(null);
    if (!turnstileIdentifier.trim()) {
      setTurnstileError("Masukkan Nomor Karyawan (NIK/Employee No) atau MRN.");
      return;
    }
    if (!turnstileApiKey.trim()) {
      setTurnstileError("Masukkan API Key (header X-API-Key).");
      return;
    }
    setTurnstileBusy(true);
    try {
      const res = await integrationService.queryTurnstileMcuStatus(
        turnstileIdentifier,
        turnstileApiKey
      );
      setTurnstileResult(res);
    } catch (e) {
      setTurnstileError(
        e instanceof Error
          ? e.message
          : "Gagal memanggil gateway Turnstile (periksa API key, scope, atau identifier)."
      );
    } finally {
      setTurnstileBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            Interoperabilitas &amp; API Key
          </h1>
          <p className="text-sm text-muted-foreground">
            Kelola kunci akses sistem eksternal (Turnstile/HRIS), pantau status SATUSEHAT
            Kemenkes, dan uji respons 15-field gateway MCU.
          </p>
        </div>
        {activeTab === "clients" && (
          <Can action="api-keys.manage">
            <Button
              onClick={() => {
                setActionError(null);
                setShowModal(true);
              }}
            >
              <Plus className="size-4" />
              Buat API Client
            </Button>
          </Can>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <Button
          variant={activeTab === "clients" ? "primary" : "outline"}
          size="sm"
          onClick={() => setActiveTab("clients")}
        >
          <KeyRound className="size-4" />
          API Clients
        </Button>
        <Button
          variant={activeTab === "satusehat" ? "primary" : "outline"}
          size="sm"
          onClick={() => setActiveTab("satusehat")}
        >
          <Cloud className="size-4" />
          Status SATUSEHAT
        </Button>
        <Button
          variant={activeTab === "turnstile" ? "primary" : "outline"}
          size="sm"
          onClick={() => setActiveTab("turnstile")}
        >
          <ScanLine className="size-4" />
          Uji Gateway Turnstile
        </Button>
      </div>

      {/* TAB 1: API CLIENTS */}
      {activeTab === "clients" && (
        <>
          {revealedKey && (
            <Card className="border-warning-300 bg-warning-50 p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning-600" />
                <div className="min-w-0 flex-1 space-y-2">
                  <h2 className="text-sm font-semibold text-foreground">
                    Salin kunci sekarang — tidak akan ditampilkan lagi
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Backend hanya menyimpan hash SHA-256 kunci. Setelah halaman ini ditutup
                    atau dimuat ulang, kunci untuk{" "}
                    <span className="font-medium">{revealedKey.clientName}</span> tidak
                    dapat dilihat kembali.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <code
                      className="min-w-0 flex-1 truncate rounded-lg border border-border bg-card px-3 py-2 font-mono text-xs"
                      data-testid="revealed-api-key"
                    >
                      {revealedKey.apiKey}
                    </code>
                    <Button variant="outline" onClick={copyKey}>
                      {copied ? (
                        <Check className="size-4 text-success-600" />
                      ) : (
                        <Copy className="size-4" />
                      )}
                      {copied ? "Tersalin" : "Salin"}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setTurnstileApiKey(revealedKey.apiKey);
                        setActiveTab("turnstile");
                      }}
                    >
                      Uji di Turnstile
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          )}

          <Card className="p-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-foreground">
                Klien yang dibuat pada sesi ini
              </h2>
              <p className="text-xs text-muted-foreground">
                Backend tidak menyediakan endpoint daftar API client, sehingga riwayat
                lengkap hanya tersedia di audit log.
              </p>
            </div>
            {created.length === 0 ? (
              <div className="mt-3">
                <EmptyState
                  title="Belum ada klien dibuat"
                  description="Buat API client untuk memberi akses sistem eksternal."
                  icon={KeyRound}
                />
              </div>
            ) : (
              <ul className="mt-3 space-y-2">
                {created.map((c) => (
                  <li
                    key={c.clientId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{c.clientName}</p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {c.clientId}
                      </p>
                    </div>
                    <Badge variant="success">Aktif</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-4 text-muted-foreground" />
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-foreground">Scope yang tersedia</h3>
                <div className="flex flex-wrap gap-2">
                  {AVAILABLE_SCOPES.map((scope) => (
                    <Badge key={scope} variant="default">
                      {scope}
                    </Badge>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Konsumen <code className="font-mono">GET /mcu-status/:identifier</code>{" "}
                  wajib mengirim header <code className="font-mono">X-API-Key</code> dan
                  hanya menerima 15 field status kelayakan kerja — tanpa diagnosis, SOAP,
                  obat, atau hasil lab.
                </p>
              </div>
            </div>
          </Card>
        </>
      )}

      {/* TAB 2: SATUSEHAT STATUS */}
      {activeTab === "satusehat" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Cloud className="size-4 text-primary-600" />
              Status Konfigurasi &amp; Log SATUSEHAT (HL7 FHIR R4)
            </CardTitle>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadSatusehatStatus()}
              disabled={satusehatLoading}
            >
              <RefreshCw
                className={`size-4 ${satusehatLoading ? "animate-spin" : ""}`}
              />
              Refresh
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {satusehatLoading && <Skeleton className="h-28 w-full" />}
            {!satusehatLoading && satusehatError && (
              <ErrorState
                title="Gagal memuat status SATUSEHAT"
                message={satusehatError}
                onRetry={() => void loadSatusehatStatus()}
              />
            )}
            {!satusehatLoading && !satusehatError && satusehatStatus && (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-border p-3">
                    <p className="text-xs text-muted-foreground">Konfigurasi Kemenkes</p>
                    <div className="mt-1">
                      <Badge
                        variant={satusehatStatus.configured ? "success" : "warning"}
                      >
                        {satusehatStatus.configured
                          ? "Terkonfigurasi"
                          : "Belum Dikonfigurasi (Fail-Closed 503)"}
                      </Badge>
                    </div>
                  </div>
                  <div className="rounded-xl border border-border p-3">
                    <p className="text-xs text-muted-foreground">Environment</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {satusehatStatus.environment ?? "—"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border p-3">
                    <p className="text-xs text-muted-foreground">Organization ID</p>
                    <p className="mt-1 font-mono text-xs text-foreground">
                      {satusehatStatus.organizationId ?? "—"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border p-3">
                    <p className="text-xs text-muted-foreground">FHIR Base URL</p>
                    <p className="mt-1 truncate font-mono text-xs text-foreground">
                      {satusehatStatus.fhirBaseUrl ?? "—"}
                    </p>
                  </div>
                </div>

                {!satusehatStatus.configured && (
                  <div className="rounded-xl border border-warning-200 bg-warning-50 p-3 text-xs text-warning-800">
                    Kredensial OAuth 2.0 Kemenkes belum dipasang di server. Pengiriman
                    bundle FHIR R4 akan ditolak secara fail-closed (HTTP 503) dan tidak
                    pernah disimulasikan.
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Log Sinkronisasi Terbaru ({satusehatStatus.recentLogs?.length ?? 0})
                  </p>
                  {!satusehatStatus.recentLogs ||
                  satusehatStatus.recentLogs.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Belum ada riwayat pengiriman bundle FHIR R4.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {satusehatStatus.recentLogs.map((log) => (
                        <div
                          key={log.id}
                          className="rounded-xl border border-border p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-foreground">
                              {log.resource_type ?? "Bundle"} · {log.resource_id ?? log.id}
                            </span>
                            <div className="flex items-center gap-2">
                              {log.http_status != null && (
                                <Badge variant="outline">HTTP {log.http_status}</Badge>
                              )}
                              <Badge
                                variant={
                                  log.status === "SUCCESS" || log.status === "SYNCED"
                                    ? "success"
                                    : log.status === "FAILED"
                                      ? "danger"
                                      : "warning"
                                }
                              >
                                {log.status ?? "—"}
                              </Badge>
                            </div>
                          </div>
                          <p className="mt-1 text-muted-foreground">
                            {formatDateTime(log.created_at ?? "")}
                            {log.response_summary ? ` · ${log.response_summary}` : ""}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 3: TURNSTILE 15-FIELD TESTER */}
      {activeTab === "turnstile" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ScanLine className="size-4 text-primary-600" />
              Uji Gateway Turnstile 15-Field (GET /mcu-status/:identifier)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Endpoint ini diautentikasi dengan header{" "}
              <code className="font-mono">X-API-Key</code> dan menegakkan{" "}
              <strong>Medical Data Firewall</strong> — hanya mengembalikan 15 field
              status kelayakan kerja &amp; restriksi operasional tanpa diagnosis klinis.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Employee No / MRN"
                value={turnstileIdentifier}
                onChange={(e) => setTurnstileIdentifier(e.target.value)}
                placeholder="Contoh: EMP-001 atau MRN-2026-0001"
              />
              <Input
                label="X-API-Key"
                type="password"
                value={turnstileApiKey}
                onChange={(e) => setTurnstileApiKey(e.target.value)}
                placeholder="Tempel API key klien eksternal"
              />
            </div>
            {turnstileError && (
              <div
                className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700"
                role="alert"
              >
                {turnstileError}
              </div>
            )}
            <Button
              onClick={() => void handleTestTurnstile()}
              loading={turnstileBusy}
              disabled={turnstileBusy}
            >
              <ScanLine className="size-4" />
              Kueri Status Turnstile
            </Button>

            {turnstileResult && (
              <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase text-foreground">
                    Respons Gateway ({Object.keys(turnstileResult).length} field)
                  </p>
                  <Badge variant="success">Medical Data Firewall Verified</Badge>
                </div>
                <dl className="grid gap-2 text-xs sm:grid-cols-2">
                  {Object.entries(turnstileResult).map(([key, val]) => (
                    <div
                      key={key}
                      className="rounded-lg border border-border bg-card p-2.5"
                    >
                      <dt className="font-mono text-[11px] text-muted-foreground">{key}</dt>
                      <dd className="mt-0.5 break-words font-medium text-foreground">
                        {val === null || val === undefined
                          ? "—"
                          : typeof val === "object"
                            ? JSON.stringify(val)
                            : String(val)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {showModal && (
        <Modal open onClose={() => setShowModal(false)} title="Buat API Client">
          <div className="space-y-3">
            {loadingOrgs && <Skeleton className="h-10 w-full" />}
            {!loadingOrgs && orgError && (
              <ErrorState
                title="Gagal memuat organisasi"
                message={orgError}
                onRetry={loadOrganizations}
              />
            )}
            {!loadingOrgs && !orgError && (
              <>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-foreground">
                    Organisasi
                  </span>
                  <select
                    className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
                    value={formData.organizationId}
                    onChange={(e) =>
                      setFormData((f) => ({ ...f, organizationId: e.target.value }))
                    }
                  >
                    <option value="">Pilih organisasi…</option>
                    {organizations.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} ({o.code})
                      </option>
                    ))}
                  </select>
                </label>
                <Input
                  label="Nama Klien"
                  value={formData.clientName}
                  onChange={(e) =>
                    setFormData((f) => ({ ...f, clientName: e.target.value }))
                  }
                  placeholder="Turnstile Access Control - Bontang Plant"
                />
                <Input
                  label="Whitelist Jaringan (CIDR)"
                  value={formData.allowedNetwork}
                  onChange={(e) =>
                    setFormData((f) => ({ ...f, allowedNetwork: e.target.value }))
                  }
                  placeholder="192.168.1.0/24"
                />
                <Input
                  label="Batas Request / Menit"
                  type="number"
                  min={1}
                  step={1}
                  value={formData.rateLimitPerMinute}
                  onChange={(e) =>
                    setFormData((f) => ({ ...f, rateLimitPerMinute: e.target.value }))
                  }
                />
                <div>
                  <span className="mb-1 block text-sm font-medium text-foreground">
                    Scope (minimal satu)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {AVAILABLE_SCOPES.map((scope) => {
                      const active = formData.scopes.includes(scope);
                      return (
                        <button
                          key={scope}
                          type="button"
                          onClick={() => toggleScope(scope)}
                          className={
                            active
                              ? "rounded-full border border-primary-600 bg-primary-soft px-3 py-1 text-xs font-medium text-primary-700"
                              : "rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:bg-muted"
                          }
                        >
                          {scope}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
            {actionError && <p className="text-xs text-danger-600">{actionError}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowModal(false)}>
                Batal
              </Button>
              <Button onClick={() => void handleSubmit()} disabled={saving}>
                {saving ? "Menyimpan..." : "Buat Kunci"}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      <p className="text-xs text-muted-foreground">
        Terakhir diperbarui {formatDate(new Date().toISOString())}
      </p>
    </div>
  );
}
