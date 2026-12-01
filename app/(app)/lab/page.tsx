"use client";

import { useState } from "react";
import Link from "next/link";
import { FileUp, Plus } from "lucide-react";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Select } from "@/shared/components/design-system/select";
import { Modal } from "@/shared/components/design-system/modal";
import { isLabRadiologyEnabled } from "@/lib/feature-flags";
import { LegacyLabPage } from "@/features/lab/legacy/legacy-lab-page";
import { useLabWorkspace } from "@/features/lab/api";
import { LabOrdersPanel } from "@/features/lab/components/lab-orders-panel";
import {
  diagnosticService,
  type BackendLabTestType,
} from "@/lib/services/diagnostic.service";
import { encounterService, type BackendEncounter } from "@/lib/services/encounter.service";
import { mcuService, type BackendMcuCycle } from "@/lib/services/mcu.service";
import { Can } from "@/components/can";

function LabWorkspace() {
  const state = useLabWorkspace();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [encounters, setEncounters] = useState<BackendEncounter[]>([]);
  const [cycles, setCycles] = useState<BackendMcuCycle[]>([]);
  const [labTestTypes, setLabTestTypes] = useState<BackendLabTestType[]>([]);
  const [testSearch, setTestSearch] = useState("");
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);
  const [encounterId, setEncounterId] = useState("");
  const [mcuCycleId, setMcuCycleId] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const openCreateModal = async () => {
    setCreateError(null);
    setSelectedTestIds([]);
    setTestSearch("");
    setShowCreateModal(true);
    const [encRes, mcuRes, typesRes] = await Promise.allSettled([
      encounterService.listEncounters({ page: 1, limit: 50 }),
      mcuService.list({ page: 1, limit: 50 }),
      diagnosticService.listLabTestTypes(),
    ]);
    if (encRes.status === "fulfilled") setEncounters(encRes.value.data);
    if (mcuRes.status === "fulfilled") setCycles(mcuRes.value.data);
    if (typesRes.status === "fulfilled") setLabTestTypes(typesRes.value);
  };

  const toggleTestType = (id: string) => {
    setSelectedTestIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const filteredTestTypes = labTestTypes.filter((lt) => {
    const q = testSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      lt.code.toLowerCase().includes(q) ||
      lt.name.toLowerCase().includes(q) ||
      lt.specimen_type.toLowerCase().includes(q)
    );
  });

  const handleCreateOrder = async () => {
    if (!encounterId && !mcuCycleId) {
      setCreateError("Pilih minimal satu Encounter Klinik atau Siklus MCU.");
      return;
    }
    if (selectedTestIds.length === 0) {
      setCreateError("Pilih minimal satu jenis pemeriksaan laboratorium dari katalog.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await diagnosticService.createLabOrder({
        encounterId: encounterId || undefined,
        mcuCycleId: mcuCycleId || undefined,
        labTestTypeIds: selectedTestIds,
      });
      setShowCreateModal(false);
      setEncounterId("");
      setMcuCycleId("");
      setSelectedTestIds([]);
      state.reload();
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : "Gagal membuat order laboratorium.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Laboratorium</h1>
          <p className="text-sm text-muted-foreground">
            Daftar order dan hasil pemeriksaan penunjang laboratorium
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => void openCreateModal()}
            data-testid="btn-create-lab-order"
          >
            <Plus className="size-4" aria-hidden="true" /> Buat Order Lab
          </Button>
          <Can action="lab.import">
            <Link href="/lab/import">
              <Button type="button" variant="outline">
                <FileUp className="size-4" aria-hidden="true" /> Impor hasil (CSV)
              </Button>
            </Link>
          </Can>
        </div>
      </div>

      <LabOrdersPanel state={state} />

      {showCreateModal && (
        <Modal open onClose={() => setShowCreateModal(false)} title="Buat Order Laboratorium">
          <div className="space-y-3">
            <Select
              label="Encounter Klinik (opsional)"
              placeholder="— Pilih encounter —"
              value={encounterId}
              onChange={(e) => setEncounterId(e.target.value)}
              options={[
                { value: "", label: "— Tanpa encounter —" },
                ...encounters.map((enc) => ({
                  value: enc.id,
                  label: `${enc.patient?.full_name ?? "Pasien"} · ${enc.id.slice(0, 8)}`,
                })),
              ]}
            />
            <Select
              label="Siklus MCU (opsional)"
              placeholder="— Pilih siklus MCU —"
              value={mcuCycleId}
              onChange={(e) => setMcuCycleId(e.target.value)}
              options={[
                { value: "", label: "— Tanpa siklus MCU —" },
                ...cycles.map((c) => ({
                  value: c.id,
                  label: `${c.patient?.full_name ?? "Pekerja"} · ${c.mcu_type} (${c.examination_date.slice(0, 10)})`,
                })),
              ]}
            />
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium text-text-secondary">
                  Katalog Jenis Tes Lab * ({selectedTestIds.length} dipilih)
                </label>
              </div>
              <Input
                placeholder="Cari kode / nama pemeriksaan..."
                value={testSearch}
                onChange={(e) => setTestSearch(e.target.value)}
              />
              <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-border p-2.5">
                {filteredTestTypes.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Tidak ada jenis tes lab yang sesuai.
                  </p>
                ) : (
                  filteredTestTypes.map((lt) => {
                    const checked = selectedTestIds.includes(lt.id);
                    return (
                      <label
                        key={lt.id}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTestType(lt.id)}
                          />
                          <span className="font-mono text-xs text-muted-foreground">{lt.code}</span>
                          <span className="font-medium text-foreground">{lt.name}</span>
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {lt.specimen_type}
                          {lt.unit ? ` · ${lt.unit}` : ""}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
            {createError && (
              <p className="text-xs text-danger-600" role="alert">
                {createError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setShowCreateModal(false)}>
                Batal
              </Button>
              <Button onClick={() => void handleCreateOrder()} loading={creating}>
                Buat Order
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function LabPage() {
  if (!isLabRadiologyEnabled()) {
    return <LegacyLabPage />;
  }
  return <LabWorkspace />;
}
