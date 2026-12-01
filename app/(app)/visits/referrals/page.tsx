"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  encounterService,
  type BackendEncounter,
  type BackendReferral,
} from "@/lib/services/encounter.service";
import { today, formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { Card } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Avatar } from "@/shared/components/design-system/avatar";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { ErrorState } from "@/shared/components/design-system/error-state";
import { Search, ExternalLink, FileText, CheckCircle2, Send, XCircle } from "lucide-react";

const STATUS_BADGE: Record<string, "info" | "warning" | "success" | "danger"> = {
  ISSUED: "info",
  SENT: "warning",
  COMPLETED: "success",
  CANCELLED: "danger",
};

export default function ReferralsPage() {
  const { t: translate } = useI18n();

  const [encounters, setEncounters] = useState<BackendEncounter[]>([]);
  const [referrals, setReferrals] = useState<BackendReferral[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [selectedEncounterId, setSelectedEncounterId] = useState<string | null>(null);
  const [destination, setDestination] = useState("");
  const [reason, setReason] = useState("");
  const [referralDate, setReferralDate] = useState(() => today());
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [encRes, refRes] = await Promise.all([
        encounterService.listEncounters({ page: 1, limit: 100 }),
        encounterService.listReferrals({ page: 1, limit: 100 }),
      ]);
      setEncounters(encRes.data ?? []);
      setReferrals(refRes.data ?? []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Gagal memuat daftar kunjungan & rujukan.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void loadData(), 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const filteredEncounters = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return encounters;
    return encounters.filter((enc) => {
      const name = enc.patient?.full_name ?? "";
      const mrn = enc.patient?.medical_record_no ?? "";
      return (
        enc.id.toLowerCase().includes(needle) ||
        name.toLowerCase().includes(needle) ||
        mrn.toLowerCase().includes(needle)
      );
    });
  }, [encounters, search]);

  const selectedEncounter =
    encounters.find((e) => e.id === selectedEncounterId) ?? null;

  const displayedReferrals = useMemo(() => {
    if (!selectedEncounterId) return referrals;
    return referrals.filter((r) => r.encounter_id === selectedEncounterId);
  }, [referrals, selectedEncounterId]);

  const resetForm = () => {
    setDestination("");
    setReason("");
    setReferralDate(today());
    setFormError(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedEncounter) return;
    if (!destination.trim() || !reason.trim()) {
      setFormError(translate("referral.required"));
      return;
    }
    setSaving(true);
    setFormError(null);
    setSuccessMsg(null);
    try {
      await encounterService.createReferral({
        encounterId: selectedEncounter.id,
        destination: destination.trim(),
        reason: reason.trim(),
        referralDate,
      });
      resetForm();
      setSuccessMsg("Surat rujukan berhasil disimpan ke backend.");
      await loadData();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Gagal menyimpan rujukan.");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateStatus = async (
    referralId: string,
    status: "SENT" | "COMPLETED" | "CANCELLED"
  ) => {
    setUpdatingId(referralId);
    setFormError(null);
    setSuccessMsg(null);
    try {
      await encounterService.updateReferral(referralId, { status });
      setSuccessMsg(`Status rujukan berhasil diperbarui menjadi ${status}.`);
      await loadData();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Gagal memperbarui status rujukan.");
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">
          {translate("page.referrals.title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {translate("page.referrals.subtitle")}
        </p>
      </div>

      {loadError && (
        <ErrorState
          title="Gagal memuat data rujukan"
          message={loadError}
          onRetry={loadData}
        />
      )}

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card className="p-4">
          <Input
            placeholder={translate("referral.searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search />}
            aria-label={translate("referral.searchAria")}
          />
          <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto">
            {loading && <Skeleton className="h-24 w-full" />}
            {!loading && filteredEncounters.length === 0 && (
              <p className="p-2 text-sm text-muted-foreground">
                {translate("referral.noMatchingVisits")}
              </p>
            )}
            {filteredEncounters.map((enc) => {
              const active = enc.id === selectedEncounterId;
              const patientName = enc.patient?.full_name ?? translate("referral.patientFallback");
              return (
                <button
                  key={enc.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedEncounterId(enc.id);
                    setSuccessMsg(null);
                    resetForm();
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
                    active
                      ? "border-primary-300 bg-primary-50"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  <Avatar name={patientName} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {patientName}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {enc.patient?.medical_record_no ?? enc.id.slice(0, 8)} ·{" "}
                      {enc.started_at ? formatDate(enc.started_at) : "—"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </Card>

        <div className="space-y-4">
          {!selectedEncounter && (
            <Card className="flex flex-col items-center gap-2 p-8 text-center">
              <ExternalLink className="size-6 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">
                {translate("referral.selectPrompt")}
              </p>
            </Card>
          )}

          {selectedEncounter && (
            <Card className="p-4">
              <div className="mb-3 flex items-center gap-3">
                <Avatar
                  name={selectedEncounter.patient?.full_name ?? translate("referral.patientFallback")}
                />
                <div>
                  <p className="font-medium text-foreground">
                    {selectedEncounter.patient?.full_name ?? translate("referral.patientFallback")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {selectedEncounter.patient?.medical_record_no ?? selectedEncounter.id.slice(0, 8)}{" "}
                    · Status Encounter: {selectedEncounter.status}
                  </p>
                </div>
              </div>

              <form className="space-y-3" onSubmit={(e) => void handleSubmit(e)}>
                <Input
                  label={translate("referral.destination")}
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder={translate("referral.destinationPlaceholder")}
                  disabled={saving}
                  required
                />
                <div>
                  <label
                    htmlFor="referral-reason"
                    className="mb-1 block text-sm font-medium text-text-secondary"
                  >
                    {translate("referral.reason")}
                  </label>
                  <textarea
                    id="referral-reason"
                    className="w-full rounded-lg border border-input bg-card p-2 text-sm text-foreground"
                    rows={3}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={translate("referral.reasonPlaceholder")}
                    disabled={saving}
                    required
                  />
                </div>
                <Input
                  label={translate("referral.date")}
                  type="date"
                  value={referralDate}
                  onChange={(e) => setReferralDate(e.target.value)}
                  disabled={saving}
                  required
                />

                {formError && (
                  <p className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700" role="alert">
                    {formError}
                  </p>
                )}
                {successMsg && (
                  <p className="rounded-xl bg-success-50 p-3 text-sm text-success-700" role="status">
                    {successMsg}
                  </p>
                )}

                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" onClick={resetForm} disabled={saving}>
                    {translate("referral.clear")}
                  </Button>
                  <Button
                    type="submit"
                    loading={saving}
                    disabled={saving || !destination.trim() || !reason.trim()}
                    data-testid="referral-submit-btn"
                  >
                    <FileText className="size-4" />
                    {translate("referral.save")}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          <Card className="p-4">
            <div className="mb-3 flex items-center gap-2">
              <ExternalLink className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 className="text-sm font-medium text-foreground">
                {selectedEncounter
                  ? "Riwayat Rujukan Encounter Ini"
                  : "Semua Rujukan Tercatat di Server"}
              </h2>
              <Badge variant="info">{displayedReferrals.length}</Badge>
            </div>

            {displayedReferrals.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {translate("referral.emptyHistory")}
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {displayedReferrals.map((ref) => {
                  const status = (ref.status ?? "ISSUED").toUpperCase();
                  const busy = updatingId === ref.id;
                  return (
                    <li key={ref.id} className="space-y-2 py-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium text-foreground">
                            {ref.destination ?? ref.referred_to ?? "Faskes Rujukan"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {ref.encounter?.patient?.full_name
                              ? `${ref.encounter.patient.full_name} · `
                              : ""}
                            {ref.referral_date
                              ? formatDate(ref.referral_date)
                              : ref.created_at
                                ? formatDate(ref.created_at)
                                : "—"}
                          </p>
                        </div>
                        <Badge variant={STATUS_BADGE[status] ?? "info"}>{status}</Badge>
                      </div>
                      {(ref.reason || ref.notes) && (
                        <p className="text-sm text-text-secondary">{ref.reason ?? ref.notes}</p>
                      )}
                      {status !== "CANCELLED" && status !== "COMPLETED" && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {status === "ISSUED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              loading={busy}
                              disabled={busy}
                              onClick={() => void handleUpdateStatus(ref.id, "SENT")}
                            >
                              <Send className="size-3.5" />
                              Tandai Terkirim
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            loading={busy}
                            disabled={busy}
                            onClick={() => void handleUpdateStatus(ref.id, "COMPLETED")}
                          >
                            <CheckCircle2 className="size-3.5" />
                            Selesai
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busy}
                            disabled={busy}
                            onClick={() => void handleUpdateStatus(ref.id, "CANCELLED")}
                          >
                            <XCircle className="size-3.5 text-danger-600" />
                            Batalkan
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
