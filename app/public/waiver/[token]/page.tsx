"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ShieldCheck, CircleCheck, XCircle, AlertTriangle, Clock3 } from "lucide-react";
import {
  visitorWaiverService,
  type VerifyVisitorWaiverResponse,
} from "@/lib/services/visitor-waiver.service";
import { PublicShell } from "@/components/public-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";

type Phase = "loading" | "ready" | "submitting" | "done" | "expired" | "error";

export default function PublicVisitorWaiverPage() {
  const params = useParams();
  const token = typeof params?.token === "string" ? params.token : "";

  const [phase, setPhase] = useState<Phase>(token ? "loading" : "error");
  const [waiver, setWaiver] = useState<VerifyVisitorWaiverResponse["waiver"] | null>(null);
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED" | null>(null);
  const [message, setMessage] = useState(
    token ? "" : "Token verifikasi waiver tidak ditemukan pada tautan."
  );

  useEffect(() => {
    if (!token) return;
    let alive = true;
    void visitorWaiverService
      .verifyPublic(token, "VIEW")
      .then((res) => {
        if (!alive) return;
        if (res.status === "EXPIRED") {
          setMessage(res.message ?? "Tautan visitor waiver telah kedaluwarsa.");
          setPhase("expired");
          return;
        }
        setWaiver(res.waiver ?? null);
        const consentStatus = (res.waiver?.consentStatus ?? "").toUpperCase();
        const waiverStatus = (res.waiver?.status ?? "").toUpperCase();
        if (consentStatus === "APPROVED" || waiverStatus === "FINAL") {
          setDecision("APPROVED");
          setMessage("Pernyataan kesehatan dan waiver ini telah disetujui.");
          setPhase("done");
        } else if (consentStatus === "REJECTED" || waiverStatus === "VOID") {
          setDecision("REJECTED");
          setMessage("Surat waiver ini telah ditolak.");
          setPhase("done");
        } else {
          setPhase("ready");
        }
      })
      .catch((e) => {
        if (!alive) return;
        setMessage(e instanceof Error ? e.message : "Tautan visitor waiver tidak valid.");
        setPhase("error");
      });
    return () => {
      alive = false;
    };
  }, [token]);

  const submitDecision = async (action: "APPROVED" | "REJECTED") => {
    setPhase("submitting");
    setDecision(action);
    setMessage("");
    try {
      const res = await visitorWaiverService.verifyPublic(token, action);
      if (res.status === "EXPIRED") {
        setMessage(res.message ?? "Tautan visitor waiver telah kedaluwarsa.");
        setPhase("expired");
        return;
      }
      setMessage(
        res.message ??
          (action === "APPROVED"
            ? "Pernyataan kesehatan dan waiver berhasil disetujui."
            : "Surat waiver telah ditolak.")
      );
      setPhase("done");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Gagal memproses keputusan waiver.");
      setPhase("error");
    }
  };

  if (phase === "loading") {
    return (
      <PublicShell>
        <Card className="mx-auto w-full max-w-xl space-y-4 p-8">
          <Skeleton className="mx-auto h-6 w-2/3" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-10 w-full" />
        </Card>
      </PublicShell>
    );
  }

  if (phase === "done") {
    return (
      <PublicShell>
        <Card className="mx-auto w-full max-w-xl p-8 text-center">
          {decision === "REJECTED" ? (
            <XCircle className="mx-auto mb-4 size-12 text-danger" aria-hidden="true" />
          ) : (
            <CircleCheck className="mx-auto mb-4 size-12 text-success" aria-hidden="true" />
          )}
          <h1 className="text-xl font-semibold text-foreground">
            {decision === "REJECTED" ? "Waiver Ditolak" : "Waiver Disetujui"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        </Card>
      </PublicShell>
    );
  }

  if (phase === "expired" || phase === "error") {
    return (
      <PublicShell>
        <Card className="mx-auto w-full max-w-xl p-8 text-center" role="alert">
          {phase === "expired" ? (
            <Clock3 className="mx-auto mb-4 size-12 text-warning" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mx-auto mb-4 size-12 text-danger" aria-hidden="true" />
          )}
          <h1 className="text-lg font-semibold text-foreground">
            {phase === "expired"
              ? "Tautan Waiver Kedaluwarsa"
              : "Tautan Waiver Tidak Valid"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        </Card>
      </PublicShell>
    );
  }

  return (
    <PublicShell>
      <Card className="mx-auto w-full max-w-xl space-y-5 p-6">
        <div className="text-center">
          <ShieldCheck className="mx-auto mb-2 size-10 text-primary-600" aria-hidden="true" />
          <h1 className="text-lg font-semibold text-foreground">
            Verifikasi Pernyataan Kesehatan &amp; Visitor Waiver
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            PT Layar Nusantara Gas — Konfirmasi persetujuan kunjungan lokasi operasi
          </p>
        </div>

        {waiver && (
          <div className="space-y-2 rounded-xl border border-border bg-muted p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">{waiver.visitorName}</span>
              <Badge variant="warning">
                {waiver.consentStatus ?? waiver.status ?? "PENDING"}
              </Badge>
            </div>
            <p className="text-text-secondary">
              <span className="font-medium">Tujuan:</span> {waiver.purpose}
            </p>
            {waiver.validUntil && (
              <p className="text-xs text-muted-foreground">
                Berlaku hingga: {formatDate(waiver.validUntil)}
              </p>
            )}
            {waiver.healthDeclaration && (
              <p className="text-xs text-text-secondary">
                <span className="font-medium">Deklarasi Kesehatan:</span>{" "}
                {waiver.healthDeclaration}
              </p>
            )}
            {waiver.deviation && (
              <p className="text-xs text-text-secondary">
                <span className="font-medium">Deviasi Medis:</span> {waiver.deviation}
              </p>
            )}
            {waiver.exposureRisk && (
              <p className="text-xs text-text-secondary">
                <span className="font-medium">Risiko Paparan:</span> {waiver.exposureRisk}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            className="flex-1"
            loading={phase === "submitting" && decision === "APPROVED"}
            disabled={phase === "submitting"}
            onClick={() => void submitDecision("APPROVED")}
          >
            Setujui Pernyataan
          </Button>
          <Button
            variant="outline"
            className="flex-1"
            loading={phase === "submitting" && decision === "REJECTED"}
            disabled={phase === "submitting"}
            onClick={() => void submitDecision("REJECTED")}
          >
            Tolak
          </Button>
        </div>
      </Card>
    </PublicShell>
  );
}
