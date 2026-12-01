"use client";

import { Can } from "@/components/can";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { syncUsers, useSyncedModules } from "@/lib/remote-sync";
import {
  iamService,
  type BackendRoleRow,
  type BackendUserRow,
} from "@/lib/services/iam.service";
import {
  masterDataService,
  type BackendSite,
} from "@/lib/services/master-data.service";
import { ErrorState } from "@/shared/components/design-system/error-state";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { Modal } from "@/shared/components/design-system/modal";
import { ROLES } from "@/lib/constants";
import { Card } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Select } from "@/shared/components/design-system/select";
import { Avatar } from "@/shared/components/design-system/avatar";
import { formatDateTime } from "@/lib/format";
import {
  Search,
  KeyRound,
  LockOpen,
  Eye,
  Plus,
  Pencil,
  UserCheck,
  UserX,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";

const FALLBACK_ROLE_OPTIONS = [
  { value: "SYSTEM_ADMIN", label: "System Administrator (SYSTEM_ADMIN)" },
  { value: "DOCTOR_OH", label: "Dokter Spesialis Okupasi (DOCTOR_OH)" },
  { value: "DOCTOR_CLINIC", label: "Dokter Klinik Site (DOCTOR_CLINIC)" },
  { value: "NURSE", label: "Perawat Klinik (NURSE)" },
  { value: "PHARMACIST", label: "Apoteker (PHARMACIST)" },
  { value: "LAB_ANALYST", label: "Analis Laboratorium (LAB_ANALYST)" },
  { value: "RADIOLOGIST", label: "Radiografer / Radiolog (RADIOLOGIST)" },
  { value: "HR_ADMIN", label: "Human Resources Admin (HR_ADMIN)" },
  { value: "HSE_OFFICER", label: "HSE Officer (HSE_OFFICER)" },
  { value: "HSE_MANAGER", label: "HSE Manager (HSE_MANAGER)" },
  { value: "MANAGEMENT", label: "Executive Management (MANAGEMENT)" },
];

export default function UsersPage() {
  const { t: translate } = useI18n();
  const users = useStore((s) => s.users);

  // Modul 7 — daftar akun dari backend (GET /iam/users)
  const { loading, error, refetch } = useSyncedModules(() => syncUsers(1, 100));
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [unlockingId, setUnlockingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionInfo, setActionInfo] = useState<string | null>(null);

  const [rolesCatalog, setRolesCatalog] = useState<BackendRoleRow[]>([]);
  const [sitesCatalog, setSitesCatalog] = useState<BackendSite[]>([]);

  // Detail modal
  const [detailUser, setDetailUser] = useState<BackendUserRow | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createUsername, setCreateUsername] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [createRoleCode, setCreateRoleCode] = useState("NURSE");
  const [createSiteId, setCreateSiteId] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Edit modal
  const [editUser, setEditUser] = useState<BackendUserRow | null>(null);
  const [editEmail, setEditEmail] = useState("");
  const [editRoleCode, setEditRoleCode] = useState("");
  const [editSiteId, setEditSiteId] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [editNewPassword, setEditNewPassword] = useState("");
  const [editResetMfa, setEditResetMfa] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void Promise.allSettled([
      iamService.listRoles(),
      masterDataService.listSites({ active: true }),
    ]).then(([rolesRes, sitesRes]) => {
      if (!alive) return;
      if (rolesRes.status === "fulfilled" && Array.isArray(rolesRes.value)) {
        setRolesCatalog(rolesRes.value);
      }
      if (sitesRes.status === "fulfilled" && Array.isArray(sitesRes.value)) {
        setSitesCatalog(sitesRes.value);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const roleOptions =
    rolesCatalog.length > 0
      ? rolesCatalog.map((r) => ({ value: r.code, label: `${r.name} (${r.code})` }))
      : FALLBACK_ROLE_OPTIONS;

  const siteOptions = [
    { value: "", label: "— Default / Semua Site —" },
    ...sitesCatalog.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
  ];

  const filtered = users.filter((u) => {
    const q = search.toLowerCase();
    const matchSearch =
      !q || u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q);
    const matchRole = !roleFilter || u.role === roleFilter;
    return matchSearch && matchRole;
  });

  const handleViewDetail = async (userId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetailUser(null);
    try {
      const data = await iamService.getUser(userId);
      setDetailUser(data);
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : "Gagal memuat detail akun.");
    } finally {
      setDetailLoading(false);
    }
  };

  const openCreateModal = () => {
    setCreateUsername("");
    setCreateEmail("");
    setCreatePassword("");
    setCreateRoleCode("NURSE");
    setCreateSiteId(sitesCatalog[0]?.id ?? "");
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleCreateUser = async () => {
    if (!createUsername.trim() || !createEmail.trim() || createPassword.length < 8) {
      setCreateError("Username, email valid, dan password minimal 8 karakter wajib diisi.");
      return;
    }
    setCreateBusy(true);
    setCreateError(null);
    setActionError(null);
    setActionInfo(null);
    try {
      const created = await iamService.createUser({
        username: createUsername.trim(),
        email: createEmail.trim(),
        password: createPassword,
        roleCode: createRoleCode,
        ...(createSiteId ? { siteId: createSiteId } : {}),
      });
      setCreateOpen(false);
      setActionInfo(`Akun @${created.username} berhasil dibuat.`);
      refetch();
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : "Gagal membuat akun pengguna.");
    } finally {
      setCreateBusy(false);
    }
  };

  const openEditModal = async (userId: string) => {
    setEditError(null);
    setEditNewPassword("");
    setEditResetMfa(false);
    try {
      const data = await iamService.getUser(userId);
      setEditUser(data);
      setEditEmail(data.email ?? "");
      setEditActive(data.active !== false);
      setEditRoleCode(data.user_roles?.[0]?.role?.code ?? "NURSE");
      setEditSiteId(data.user_roles?.[0]?.site?.id ?? "");
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Gagal memuat data akun untuk diubah.");
    }
  };

  const handleSaveEdit = async () => {
    if (!editUser) return;
    if (editNewPassword && editNewPassword.length < 8) {
      setEditError("Password baru minimal 8 karakter.");
      return;
    }
    setEditBusy(true);
    setEditError(null);
    setActionError(null);
    setActionInfo(null);
    try {
      await iamService.updateUser(editUser.id, {
        email: editEmail.trim() || undefined,
        active: editActive,
        roleCode: editRoleCode || undefined,
        siteId: editSiteId || undefined,
        ...(editNewPassword ? { newPassword: editNewPassword } : {}),
        ...(editResetMfa ? { resetMfa: true } : {}),
      });
      setActionInfo(`Perubahan akun @${editUser.username} berhasil disimpan.`);
      setEditUser(null);
      refetch();
    } catch (e) {
      setEditError(e instanceof Error ? e.message : "Gagal memperbarui akun pengguna.");
    } finally {
      setEditBusy(false);
    }
  };

  const handleToggleActive = async (userId: string, username: string, currentlyActive: boolean) => {
    setTogglingId(userId);
    setActionError(null);
    setActionInfo(null);
    try {
      await iamService.updateUser(userId, { active: !currentlyActive });
      setActionInfo(
        `Akun @${username} berhasil ${currentlyActive ? "dinonaktifkan" : "diaktifkan"}.`
      );
      refetch();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Gagal mengubah status akun.");
    } finally {
      setTogglingId(null);
    }
  };

  const handleUnlock = async (userId: string, username: string) => {
    setUnlockingId(userId);
    setActionError(null);
    setActionInfo(null);
    try {
      const res = await iamService.unlockUser(userId);
      setActionInfo(`Akun @${res.username ?? username} berhasil dibuka kuncinya.`);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Gagal membuka kunci akun.");
    } finally {
      setUnlockingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">{translate("page.users.title")}</h1>
          <p className="text-sm text-muted-foreground">{translate("page.users.subtitle")}</p>
        </div>
        <Can action="users.manage">
          <Button onClick={openCreateModal} data-testid="btn-add-user">
            <Plus className="size-4" />
            Tambah User
          </Button>
        </Can>
      </div>

      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="flex-1">
            <Input
              placeholder="Cari nama, username..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              leftIcon={<Search />}
            />
          </div>
          <Select
            placeholder="Role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            options={[
              { value: "", label: "Semua Role" },
              ...Object.entries(ROLES).map(([value, { label }]) => ({ value, label })),
            ]}
          />
        </div>
      </Card>

      <p className="text-sm text-muted-foreground">{filtered.length} user</p>

      {actionError && (
        <div className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700" role="alert">
          {actionError}
        </div>
      )}
      {actionInfo && (
        <div className="rounded-xl bg-success-50 p-3 text-sm text-success-700" role="status">
          {actionInfo}
        </div>
      )}

      {error && <ErrorState title="Gagal memuat daftar user" message={error} onRetry={refetch} />}

      {loading && !error && (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      )}

      <div className="space-y-3">
        {filtered.map((user) => {
          const roleMeta = ROLES[user.role];
          const isInactive = user.active === false;
          return (
            <Card key={user.id} className="p-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <Avatar name={user.name} />
                  <div>
                    <p className="font-medium text-foreground">{user.name}</p>
                    <p className="text-xs text-muted-foreground">
                      @{user.username} · {user.title}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={roleMeta?.color}>
                        {roleMeta?.label}
                      </Badge>
                      <Badge variant={isInactive ? "default" : "success"}>
                        {isInactive ? "Nonaktif" : "Aktif"}
                      </Badge>
                      {user.mfaEnabled && (
                        <Badge variant="success">
                          <KeyRound className="size-3" />
                          MFA
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleViewDetail(user.id)}
                  >
                    <Eye className="size-3.5" />
                    Detail
                  </Button>
                  <Can action="users.manage">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void openEditModal(user.id)}
                    >
                      <Pencil className="size-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      loading={togglingId === user.id}
                      disabled={togglingId === user.id}
                      onClick={() => void handleToggleActive(user.id, user.username, !isInactive)}
                    >
                      {isInactive ? (
                        <>
                          <UserCheck className="size-3.5" />
                          Aktifkan
                        </>
                      ) : (
                        <>
                          <UserX className="size-3.5" />
                          Nonaktifkan
                        </>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      loading={unlockingId === user.id}
                      disabled={unlockingId === user.id}
                      onClick={() => void handleUnlock(user.id, user.username)}
                    >
                      <LockOpen className="size-3.5" />
                      Buka Kunci
                    </Button>
                  </Can>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Create User Modal */}
      {createOpen && (
        <Modal
          open
          onClose={() => !createBusy && setCreateOpen(false)}
          title="Tambah Akun Pengguna Baru"
        >
          <div className="space-y-3">
            <Input
              label="Username *"
              value={createUsername}
              onChange={(e) => setCreateUsername(e.target.value)}
              placeholder="mis. perawat.plant02"
              disabled={createBusy}
            />
            <Input
              label="Email *"
              type="email"
              value={createEmail}
              onChange={(e) => setCreateEmail(e.target.value)}
              placeholder="nama@layargas.co.id"
              disabled={createBusy}
            />
            <Input
              label="Password Awal (min. 8 karakter) *"
              type="password"
              value={createPassword}
              onChange={(e) => setCreatePassword(e.target.value)}
              placeholder="Minimal 8 karakter"
              disabled={createBusy}
            />
            <Select
              label="Role RBAC *"
              value={createRoleCode}
              onChange={(e) => setCreateRoleCode(e.target.value)}
              options={roleOptions}
              disabled={createBusy}
            />
            <Select
              label="Site Penugasan"
              value={createSiteId}
              onChange={(e) => setCreateSiteId(e.target.value)}
              options={siteOptions}
              disabled={createBusy}
            />
            {createError && (
              <p className="rounded-xl bg-danger-50 p-2.5 text-xs text-danger-700" role="alert">
                {createError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setCreateOpen(false)} disabled={createBusy}>
                Batal
              </Button>
              <Button onClick={() => void handleCreateUser()} loading={createBusy}>
                Simpan User
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Edit User Modal */}
      {editUser && (
        <Modal
          open
          onClose={() => !editBusy && setEditUser(null)}
          title={`Edit Akun @${editUser.username}`}
        >
          <div className="space-y-3">
            <Input
              label="Email"
              type="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              disabled={editBusy}
            />
            <Select
              label="Role RBAC"
              value={editRoleCode}
              onChange={(e) => setEditRoleCode(e.target.value)}
              options={roleOptions}
              disabled={editBusy}
            />
            <Select
              label="Site Penugasan"
              value={editSiteId}
              onChange={(e) => setEditSiteId(e.target.value)}
              options={siteOptions}
              disabled={editBusy}
            />
            <Select
              label="Status Akun"
              value={editActive ? "ACTIVE" : "INACTIVE"}
              onChange={(e) => setEditActive(e.target.value === "ACTIVE")}
              options={[
                { value: "ACTIVE", label: "Aktif" },
                { value: "INACTIVE", label: "Nonaktif" },
              ]}
              disabled={editBusy}
            />
            <Input
              label="Reset Password (opsional, min. 8 karakter)"
              type="password"
              value={editNewPassword}
              onChange={(e) => setEditNewPassword(e.target.value)}
              placeholder="Kosongkan jika tidak diubah"
              disabled={editBusy}
            />
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={editResetMfa}
                onChange={(e) => setEditResetMfa(e.target.checked)}
                disabled={editBusy}
              />
              Reset konfigurasi MFA (TOTP) pengguna ini
            </label>
            {editError && (
              <p className="rounded-xl bg-danger-50 p-2.5 text-xs text-danger-700" role="alert">
                {editError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setEditUser(null)} disabled={editBusy}>
                Batal
              </Button>
              <Button onClick={() => void handleSaveEdit()} loading={editBusy}>
                Simpan Perubahan
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Detail Modal */}
      {detailOpen && (
        <Modal
          open
          onClose={() => {
            setDetailOpen(false);
            setDetailUser(null);
            setDetailError(null);
          }}
          title="Detail Akun Pengguna"
        >
          {detailLoading && <Skeleton className="h-32 w-full" />}
          {!detailLoading && detailError && (
            <div className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700">{detailError}</div>
          )}
          {!detailLoading && detailUser && (
            <div className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted-foreground">Username</p>
                  <p className="font-medium text-foreground">@{detailUser.username}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Email</p>
                  <p className="font-medium text-foreground">{detailUser.email ?? "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Status Akun</p>
                  <Badge variant={detailUser.active === false ? "default" : "success"}>
                    {detailUser.active === false ? "Nonaktif" : "Aktif"}
                  </Badge>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Metode MFA</p>
                  <p className="font-medium text-foreground">{detailUser.mfa_method ?? "NONE"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Login Terakhir</p>
                  <p className="font-medium text-foreground">
                    {detailUser.last_login_at ? formatDateTime(detailUser.last_login_at) : "Belum pernah"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Dibuat</p>
                  <p className="font-medium text-foreground">
                    {detailUser.created_at ? formatDateTime(detailUser.created_at) : "—"}
                  </p>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Penugasan Role & Cakupan Data
                </p>
                {detailUser.user_roles && detailUser.user_roles.length > 0 ? (
                  <div className="space-y-2">
                    {detailUser.user_roles.map((ur) => (
                      <div
                        key={ur.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-foreground">
                            {ur.role?.name ?? ur.role?.code ?? "Role"}
                          </p>
                          <p className="text-muted-foreground">
                            Site: {ur.site?.name ?? ur.site?.code ?? "Semua / Org"}
                          </p>
                        </div>
                        <Badge variant="outline">{ur.role?.data_scope ?? "SITE"}</Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Tidak ada role terpasang.</p>
                )}
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
