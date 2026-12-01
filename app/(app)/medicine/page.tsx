"use client";

import { useCallback, useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { Can } from "@/components/can";
import { decodeJwtPayload, getToken } from "@/lib/api-client";
import {
  pharmacyService,
  type BackendInventoryItem,
  type BackendMedication,
  type BackendStockMovement,
} from "@/lib/services/pharmacy.service";
import {
  masterDataService,
  type BackendSite,
} from "@/lib/services/master-data.service";
import { ErrorState } from "@/shared/components/design-system/error-state";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { Card } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Select } from "@/shared/components/design-system/select";
import { Modal } from "@/shared/components/design-system/modal";
import { EmptyState } from "@/shared/components/design-system/empty-state";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  Search,
  Pill,
  AlertTriangle,
  RefreshCw,
  ShieldAlert,
  PackagePlus,
  History,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function MedicinePage() {
  const { t: translate } = useI18n();
  const activeSiteId = useStore((s) => s.activeSiteId);
  const scopeVersion = useStore((s) => s.scopeVersion);

  const [activeTab, setActiveTab] = useState<"inventory" | "movements">("inventory");
  const [items, setItems] = useState<BackendInventoryItem[]>([]);
  const [movements, setMovements] = useState<BackendStockMovement[]>([]);
  const [movementsLoading, setMovementsLoading] = useState(false);
  const [movementsError, setMovementsError] = useState<string | null>(null);
  const [movementTypeFilter, setMovementTypeFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [siteFilter, setSiteFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "low" | "controlled">("");
  const [actionInfo, setActionInfo] = useState<string | null>(null);

  // Receive Stock Modal
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [medications, setMedications] = useState<BackendMedication[]>([]);
  const [sites, setSites] = useState<BackendSite[]>([]);
  const [recMedicationId, setRecMedicationId] = useState("");
  const [recSiteId, setRecSiteId] = useState("");
  const [recBatchNo, setRecBatchNo] = useState("");
  const [recExpiryDate, setRecExpiryDate] = useState("");
  const [recQuantity, setRecQuantity] = useState("50");
  const [recUnitCost, setRecUnitCost] = useState("");
  const [recMinStock, setRecMinStock] = useState("");
  const [recRefNo, setRecRefNo] = useState("");
  const [recBusy, setRecBusy] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await pharmacyService.getInventory(activeSiteId ?? undefined);
      setItems(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat inventori farmasi.");
    } finally {
      setLoading(false);
    }
  }, [activeSiteId]);

  const loadMovements = useCallback(async () => {
    setMovementsLoading(true);
    setMovementsError(null);
    try {
      const res = await pharmacyService.getStockMovements({
        siteId: activeSiteId ?? undefined,
        movementType: movementTypeFilter || undefined,
        page: 1,
        limit: 50,
      });
      setMovements(res.data ?? []);
    } catch (e) {
      setMovementsError(e instanceof Error ? e.message : "Gagal memuat riwayat mutasi stok.");
    } finally {
      setMovementsLoading(false);
    }
  }, [activeSiteId, movementTypeFilter]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load, scopeVersion]);

  useEffect(() => {
    if (activeTab !== "movements") return;
    const timer = setTimeout(() => void loadMovements(), 0);
    return () => clearTimeout(timer);
  }, [activeTab, loadMovements, scopeVersion]);

  const openReceiveModal = async () => {
    setRecError(null);
    setRecBatchNo("");
    setRecExpiryDate("2028-12-31");
    setRecQuantity("50");
    setRecUnitCost("");
    setRecMinStock("");
    setRecRefNo("");
    setReceiveOpen(true);

    const [medsRes, sitesRes] = await Promise.allSettled([
      pharmacyService.listMedications(),
      masterDataService.listSites({ active: true }),
    ]);
    if (medsRes.status === "fulfilled") {
      setMedications(medsRes.value);
      if (medsRes.value.length > 0 && !recMedicationId) {
        setRecMedicationId(medsRes.value[0].id);
      }
    }
    if (sitesRes.status === "fulfilled") {
      const tokenPayload = decodeJwtPayload(getToken() ?? "");
      const tokenScope = typeof tokenPayload?.dataScope === "string" ? tokenPayload.dataScope : "";
      const tokenSiteIds = Array.isArray(tokenPayload?.siteIds)
        ? tokenPayload.siteIds.filter((s): s is string => typeof s === "string")
        : [];
      const isSiteScoped = tokenScope === "SITE" && tokenSiteIds.length > 0;
      const availableSites = isSiteScoped
        ? sitesRes.value.filter((s) => tokenSiteIds.includes(s.id))
        : sitesRes.value;
      const effectiveSites = availableSites.length > 0 ? availableSites : sitesRes.value;
      setSites(effectiveSites);
      const preferredSite =
        (activeSiteId && effectiveSites.some((s) => s.id === activeSiteId) ? activeSiteId : "") ||
        (items[0]?.siteId && effectiveSites.some((s) => s.id === items[0]?.siteId)
          ? items[0]?.siteId
          : "") ||
        effectiveSites.find((s) => s.code === "SITE-PLANT-01")?.id ||
        effectiveSites[0]?.id ||
        "";
      setRecSiteId(preferredSite);
    }
  };

  const handleReceiveStock = async () => {
    const qty = Number(recQuantity);
    if (!recMedicationId || !recSiteId || !recBatchNo.trim() || !recExpiryDate || !Number.isFinite(qty) || qty <= 0) {
      setRecError("Obat, site, nomor batch, tanggal kedaluwarsa, dan jumlah (> 0) wajib diisi.");
      return;
    }
    setRecBusy(true);
    setRecError(null);
    setActionInfo(null);
    try {
      const selectedSite = sites.find((s) => s.id === recSiteId);
      const res = await pharmacyService.receiveStock(
        {
          medicationId: recMedicationId,
          siteId: recSiteId,
          batchNo: recBatchNo.trim(),
          expiryDate: recExpiryDate,
          quantity: qty,
          ...(recUnitCost.trim() ? { unitCost: Number(recUnitCost) } : {}),
          ...(recMinStock.trim() ? { minimumStock: Number(recMinStock) } : {}),
          ...(recRefNo.trim() ? { referenceNo: recRefNo.trim() } : {}),
        },
        { siteId: recSiteId, siteName: selectedSite?.name }
      );
      setReceiveOpen(false);
      setActionInfo(
        `Penerimaan stok ${res.inventoryItem.genericName} (+${qty}, batch ${res.stockBatch.batchNo}) berhasil dicatat. Stok kini: ${res.inventoryItem.currentStock}.`
      );
      await load();
      if (activeTab === "movements") {
        await loadMovements();
      }
    } catch (e) {
      setRecError(e instanceof Error ? e.message : "Gagal mencatat penerimaan stok.");
    } finally {
      setRecBusy(false);
    }
  };

  const siteNames = Array.from(
    new Set(items.map((item) => item.siteName).filter(Boolean))
  ).sort();

  const filtered = items.filter((item) => {
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      item.genericName.toLowerCase().includes(q) ||
      item.medicationCode.toLowerCase().includes(q) ||
      (item.siteName ?? "").toLowerCase().includes(q);
    const matchSite = !siteFilter || item.siteName === siteFilter;
    const isLow = item.isLowStock ?? item.currentStock <= item.minimumStock;
    const matchStatus =
      !statusFilter ||
      (statusFilter === "low" && isLow) ||
      (statusFilter === "controlled" && Boolean(item.isControlled));
    return matchSearch && matchSite && matchStatus;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">{translate("page.medicine.title")}</h1>
          <p className="text-sm text-muted-foreground">{translate("page.medicine.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Can action="pharmacy.receive-stock">
            <Button onClick={() => void openReceiveModal()} data-testid="btn-receive-stock">
              <PackagePlus className="size-4" />
              Terima Stok
            </Button>
          </Can>
          <Button
            variant="outline"
            onClick={() => void (activeTab === "inventory" ? load() : loadMovements())}
            disabled={loading || movementsLoading}
          >
            <RefreshCw className={`size-4 ${loading || movementsLoading ? "animate-spin" : ""}`} />
            Muat Ulang
          </Button>
        </div>
      </div>

      {actionInfo && (
        <div className="rounded-xl bg-success-50 p-3 text-sm text-success-700" role="status">
          {actionInfo}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2">
        <Button
          variant={activeTab === "inventory" ? "primary" : "outline"}
          onClick={() => setActiveTab("inventory")}
        >
          <Pill className="size-4" />
          Stok Inventori
        </Button>
        <Button
          variant={activeTab === "movements" ? "primary" : "outline"}
          onClick={() => setActiveTab("movements")}
          data-testid="tab-stock-movements"
        >
          <History className="size-4" />
          Riwayat Mutasi Stok
        </Button>
      </div>

      {activeTab === "inventory" && (
        <>
          <Card className="p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="flex-1">
                <Input
                  placeholder="Cari nama generik, kode obat, atau site..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  leftIcon={<Search />}
                />
              </div>
              <Select
                placeholder="Semua Site"
                value={siteFilter}
                onChange={(e) => setSiteFilter(e.target.value)}
                options={[
                  { value: "", label: "Semua Site" },
                  ...siteNames.map((s) => ({ value: s, label: s })),
                ]}
              />
              <Select
                placeholder="Semua Status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "" | "low" | "controlled")}
                options={[
                  { value: "", label: "Semua Status" },
                  { value: "low", label: "Stok Rendah (≤ Minimum)" },
                  { value: "controlled", label: "Obat Terkontrol (Narkotika/Psikotropika)" },
                ]}
              />
            </div>
          </Card>

          <p className="text-sm text-muted-foreground">{filtered.length} item inventori ditemukan</p>

          {error && (
            <ErrorState
              title={translate("medicine.errorTitle")}
              message={error}
              onRetry={load}
            />
          )}

          {loading && !error && (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          )}

          {!loading && !error && filtered.length === 0 ? (
            <EmptyState
              icon={Pill}
              title={translate("medicine.emptyTitle")}
              description={translate("medicine.emptyDesc")}
            />
          ) : !loading && !error ? (
            <>
              <div className="hidden overflow-hidden rounded-2xl border border-border bg-card lg:block">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border bg-muted/50">
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Obat</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Kode</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Site</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Stok / Min</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Batch Aktif</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">ED Terdekat (FEFO)</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.map((item) => {
                      const isLow = item.isLowStock ?? item.currentStock <= item.minimumStock;
                      return (
                        <tr key={item.id} className="transition-colors hover:bg-muted">
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-foreground">
                                {item.genericName}
                                {item.strength ? ` ${item.strength}` : ""}
                              </span>
                              {item.isControlled && (
                                <Badge variant="warning">
                                  <ShieldAlert className="mr-1 size-3" />
                                  Terkontrol
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {item.dosageForm || "—"}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-sm text-text-secondary">
                            {item.medicationCode}
                          </td>
                          <td className="px-4 py-3 text-sm text-text-secondary">
                            {item.siteName || "—"}
                          </td>
                          <td className="px-4 py-3 text-sm font-medium text-foreground" data-testid="medicine-stock">
                            {item.currentStock}{" "}
                            <span className="text-xs font-normal text-muted-foreground">
                              / min {item.minimumStock}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-sm text-text-secondary">
                            {item.activeBatchesCount ?? 0} batch
                          </td>
                          <td className="px-4 py-3 text-sm text-text-secondary">
                            {item.nearestExpiryDate ? formatDate(item.nearestExpiryDate) : "—"}
                          </td>
                          <td className="px-4 py-3">
                            {isLow ? (
                              <Badge variant="danger">
                                <AlertTriangle className="size-3" />
                                Stok Rendah
                              </Badge>
                            ) : (
                              <Badge variant="success">Aman</Badge>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3 lg:hidden">
                {filtered.map((item) => {
                  const isLow = item.isLowStock ?? item.currentStock <= item.minimumStock;
                  return (
                    <Card key={item.id} className="p-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-foreground">
                            {item.genericName}
                            {item.strength ? ` ${item.strength}` : ""}
                          </span>
                          {item.isControlled && <Badge variant="warning">Terkontrol</Badge>}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {item.medicationCode} · {item.siteName || "—"} ·{" "}
                          {item.activeBatchesCount ?? 0} batch aktif
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <Badge variant={isLow ? "danger" : "success"}>
                            {isLow ? "Stok Rendah" : "Aman"}
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            Stok: {item.currentStock} / min {item.minimumStock}
                          </span>
                          {item.nearestExpiryDate && (
                            <span className="text-xs text-muted-foreground">
                              ED: {formatDate(item.nearestExpiryDate)}
                            </span>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          ) : null}
        </>
      )}

      {activeTab === "movements" && (
        <div className="space-y-3">
          <Card className="p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-medium text-foreground">
                Ledger Mutasi Stok Persisten ({movements.length} catatan terbaru)
              </p>
              <Select
                placeholder="Semua Jenis Mutasi"
                value={movementTypeFilter}
                onChange={(e) => setMovementTypeFilter(e.target.value)}
                options={[
                  { value: "", label: "Semua Jenis Mutasi" },
                  { value: "RECEIPT", label: "Penerimaan (RECEIPT)" },
                  { value: "DISPENSING", label: "Dispensing (DISPENSING)" },
                  { value: "RETURN", label: "Retur (RETURN)" },
                  { value: "ADJUSTMENT", label: "Penyesuaian (ADJUSTMENT)" },
                  { value: "EXPIRY_DISPOSAL", label: "Pemusnahan ED (EXPIRY_DISPOSAL)" },
                ]}
              />
            </div>
          </Card>

          {movementsError && (
            <ErrorState
              title="Gagal memuat mutasi stok"
              message={movementsError}
              onRetry={loadMovements}
            />
          )}

          {movementsLoading && !movementsError && (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          )}

          {!movementsLoading && !movementsError && movements.length === 0 && (
            <EmptyState
              icon={History}
              title="Belum ada mutasi stok"
              description="Riwayat penerimaan, dispensing, dan retur obat akan tampil di sini."
            />
          )}

          {!movementsLoading && !movementsError && movements.length > 0 && (
            <div className="overflow-x-auto rounded-2xl border border-border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                    <th className="px-4 py-3">Waktu</th>
                    <th className="px-4 py-3">Jenis</th>
                    <th className="px-4 py-3">Obat</th>
                    <th className="px-4 py-3">Site</th>
                    <th className="px-4 py-3">Batch / ED</th>
                    <th className="px-4 py-3 text-right">Qty</th>
                    <th className="px-4 py-3">Referensi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {movements.map((mov) => {
                    const isIn = mov.movementType === "RECEIPT" || mov.movementType === "RETURN";
                    return (
                      <tr key={mov.id} className="hover:bg-muted/40">
                        <td className="px-4 py-2.5 text-xs text-muted-foreground">
                          {formatDateTime(mov.movedAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant={isIn ? "success" : "warning"}>
                            {mov.movementType}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-foreground">{mov.genericName ?? "—"}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {mov.medicationCode ?? "—"}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-text-secondary">
                          {mov.siteName ?? "—"}
                        </td>
                        <td className="px-4 py-2.5 text-xs">
                          <div className="font-mono text-foreground">{mov.batchNo ?? "—"}</div>
                          {mov.expiryDate && (
                            <div className="text-muted-foreground">
                              ED: {formatDate(mov.expiryDate)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-foreground">
                          {isIn ? `+${mov.quantity}` : `-${mov.quantity}`}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                          {mov.referenceId ?? mov.referenceType ?? "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Receive Stock Modal */}
      {receiveOpen && (
        <Modal
          open
          onClose={() => !recBusy && setReceiveOpen(false)}
          title="Penerimaan Stok Obat (Batch Baru)"
        >
          <div className="space-y-3">
            <Select
              label="Obat *"
              value={recMedicationId}
              onChange={(e) => setRecMedicationId(e.target.value)}
              options={medications.map((m) => ({
                value: m.id,
                label: `${m.generic_name} ${m.strength ?? ""} (${m.code})`,
              }))}
              disabled={recBusy}
            />
            <Select
              label="Site Klinik *"
              value={recSiteId}
              onChange={(e) => setRecSiteId(e.target.value)}
              options={sites.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.code})`,
              }))}
              disabled={recBusy}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Nomor Batch *"
                value={recBatchNo}
                onChange={(e) => setRecBatchNo(e.target.value)}
                placeholder="mis. BATCH-PCM-2026-09"
                disabled={recBusy}
              />
              <Input
                label="Tanggal Kedaluwarsa *"
                type="date"
                value={recExpiryDate}
                onChange={(e) => setRecExpiryDate(e.target.value)}
                disabled={recBusy}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Jumlah Diterima *"
                type="number"
                min={1}
                value={recQuantity}
                onChange={(e) => setRecQuantity(e.target.value)}
                disabled={recBusy}
              />
              <Input
                label="Harga Satuan (Rp)"
                type="number"
                min={0}
                value={recUnitCost}
                onChange={(e) => setRecUnitCost(e.target.value)}
                placeholder="Opsional"
                disabled={recBusy}
              />
              <Input
                label="Stok Minimum"
                type="number"
                min={0}
                value={recMinStock}
                onChange={(e) => setRecMinStock(e.target.value)}
                placeholder="Opsional"
                disabled={recBusy}
              />
            </div>
            <Input
              label="Nomor Referensi / PO / Surat Jalan"
              value={recRefNo}
              onChange={(e) => setRecRefNo(e.target.value)}
              placeholder="mis. PO-LNG-2026-0045"
              disabled={recBusy}
            />
            {recError && (
              <p className="rounded-xl bg-danger-50 p-2.5 text-xs text-danger-700" role="alert">
                {recError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setReceiveOpen(false)} disabled={recBusy}>
                Batal
              </Button>
              <Button onClick={() => void handleReceiveStock()} loading={recBusy}>
                Simpan Penerimaan
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
