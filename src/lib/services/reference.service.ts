import { apiClient, decodeJwtPayload, getToken } from "@/lib/api-client";
import { masterDataService } from "@/lib/services/master-data.service";

/**
 * Referensi cakupan organisasi (Organisasi / Unit Kerja / Site).
 *
 * Urutan resolusi:
 *   1. Klaim JWT (`organizationId`, `orgUnitId`, `siteId`, `siteIds`) + pengayaan
 *      nama/siteCode melalui `/api/v1/master-data/{organizations,departments,sites}`.
 *   2. Daftar `/api/v1/master-data/sites` langsung (bila JWT tidak memuat `siteId`).
 *   3. Fallback terakhir dari profil pasien terdaftar (`GET /api/v1/patients/:id/profile`).
 */
export interface OrgScope {
  organizationId: string;
  orgUnitId: string;
  siteId: string;
  siteCode: string;
  orgName?: string;
  orgUnitName?: string;
  siteName?: string;
}

export interface JwtScopeClaims {
  sub?: string;
  username?: string;
  email?: string;
  roles: string[];
  dataScope?: string;
  organizationId?: string;
  orgUnitId?: string;
  siteId?: string;
  siteIds: string[];
  employeeId?: string;
  isMedicalRole?: boolean;
}

const CACHE_KEY = "kodein_org_scope";
let cached: OrgScope | null | undefined;

export function getJwtClaims(): JwtScopeClaims | null {
  const token = getToken();
  if (!token) return null;
  const payload = decodeJwtPayload(token);
  if (!payload) return null;
  const roles = Array.isArray(payload.roles)
    ? payload.roles.filter((r): r is string => typeof r === "string")
    : typeof payload.role === "string"
      ? [payload.role]
      : [];
  const siteIds = Array.isArray(payload.siteIds)
    ? payload.siteIds.filter((s): s is string => typeof s === "string")
    : [];
  return {
    sub: typeof payload.sub === "string" ? payload.sub : undefined,
    username: typeof payload.username === "string" ? payload.username : undefined,
    email: typeof payload.email === "string" ? payload.email : undefined,
    roles,
    dataScope: typeof payload.dataScope === "string" ? payload.dataScope : undefined,
    organizationId:
      typeof payload.organizationId === "string" ? payload.organizationId : undefined,
    orgUnitId: typeof payload.orgUnitId === "string" ? payload.orgUnitId : undefined,
    siteId: typeof payload.siteId === "string" ? payload.siteId : undefined,
    siteIds,
    employeeId: typeof payload.employeeId === "string" ? payload.employeeId : undefined,
    isMedicalRole: Boolean(payload.isMedicalRole),
  };
}

function remember(scope: OrgScope) {
  cached = scope;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(scope));
  } catch {
    /* storage tidak tersedia (SSR) */
  }
}

function recall(): OrgScope | null {
  if (cached !== undefined) return cached;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    cached = raw ? (JSON.parse(raw) as OrgScope) : null;
  } catch {
    cached = null;
  }
  return cached;
}

interface PatientProfileLike {
  employee?: {
    organization?: { id?: string; name?: string };
    org_unit?: { id?: string; name?: string };
    site?: { id?: string; code?: string; name?: string };
  };
}

export async function resolveScope(force = false): Promise<OrgScope> {
  if (!force) {
    const cachedScope = recall();
    if (cachedScope) return cachedScope;
  }

  const claims = getJwtClaims();

  // 1. Master Data API + klaim JWT (terpercaya untuk semua role terautentikasi)
  try {
    const [orgs, depts, sites] = await Promise.all([
      masterDataService.listOrganizations().catch(() => []),
      masterDataService.listDepartments().catch(() => []),
      masterDataService.listSites({ active: true }).catch(() => []),
    ]);

    const preferredSiteId = claims?.siteId ?? claims?.siteIds?.[0];
    const matchedSite =
      (preferredSiteId ? sites.find((s) => s.id === preferredSiteId) : undefined) ?? sites[0];

    const matchedDept =
      (matchedSite?.org_unit_id
        ? depts.find((d) => d.id === matchedSite.org_unit_id)
        : undefined) ??
      (claims?.orgUnitId ? depts.find((d) => d.id === claims.orgUnitId) : undefined) ??
      depts[0];

    const matchedOrgId =
      matchedSite?.org_unit?.organization?.id ??
      matchedDept?.organization_id ??
      claims?.organizationId ??
      orgs[0]?.id;
    const matchedOrg = orgs.find((o) => o.id === matchedOrgId) ?? orgs[0];

    const orgId = matchedOrgId ?? claims?.organizationId;
    const orgUnitId = matchedSite?.org_unit_id ?? matchedDept?.id ?? claims?.orgUnitId;
    const siteId = matchedSite?.id ?? preferredSiteId;

    if (orgId && orgUnitId && siteId) {
      const scope: OrgScope = {
        organizationId: orgId,
        orgUnitId,
        siteId,
        siteCode: matchedSite?.code ?? "SITE-PLANT-01",
        orgName: matchedOrg?.name ?? matchedSite?.org_unit?.organization?.name,
        orgUnitName: matchedDept?.name ?? matchedSite?.org_unit?.name,
        siteName: matchedSite?.name,
      };
      remember(scope);
      return scope;
    }
  } catch {
    /* lanjut ke fallback */
  }

  // 2. Fallback dari klaim JWT langsung bila sudah lengkap
  if (claims?.organizationId && claims?.orgUnitId && (claims?.siteId || claims?.siteIds?.[0])) {
    const scope: OrgScope = {
      organizationId: claims.organizationId,
      orgUnitId: claims.orgUnitId,
      siteId: claims.siteId ?? claims.siteIds[0],
      siteCode: "SITE-PLANT-01",
    };
    remember(scope);
    return scope;
  }

  // 3. Fallback dari daftar user IAM (bila master-data tidak tersedia di mock/env tertentu)
  try {
    const users = await apiClient.getPaged<
      Array<{
        id: string;
        user_roles?: Array<{
          org_unit_id?: string;
          site_id?: string;
          site?: { id?: string; code?: string; name?: string };
        }>;
      }>
    >("/iam/users?page=1&limit=1");
    const roles = users.data?.[0]?.user_roles ?? [];
    const withSite = roles.find((r) => r.site?.id) ?? roles[0];
    const site = withSite?.site;
    if (site?.id && withSite?.org_unit_id && claims?.organizationId) {
      const scope: OrgScope = {
        organizationId: claims.organizationId,
        orgUnitId: withSite.org_unit_id,
        siteId: site.id,
        siteCode: site.code ?? "SITE-PLANT-01",
        siteName: site.name,
        orgUnitName: withSite.org_unit_id,
      };
      remember(scope);
      return scope;
    }
  } catch {
    /* bukan admin -> lanjut */
  }

  // 3. Fallback terakhir dari profil pasien pertama yang terdaftar
  try {
    const list = await apiClient.getPaged<Array<{ id: string }>>("/patients?page=1&limit=1");
    const first = list.data?.[0];
    if (first) {
      const profile = await apiClient.get<PatientProfileLike>(
        `/patients/${first.id}/profile`
      );
      const emp = profile.employee;
      if (emp?.site?.id && emp.org_unit?.id && emp.organization?.id) {
        const scope: OrgScope = {
          organizationId: emp.organization.id,
          orgUnitId: emp.org_unit.id,
          siteId: emp.site.id,
          siteCode: emp.site.code ?? "SITE-PLANT-01",
          orgName: emp.organization.name,
          orgUnitName: emp.org_unit.name,
          siteName: emp.site.name,
        };
        remember(scope);
        return scope;
      }
    }
  } catch {
    /* belum ada pasien -> lanjut */
  }

  throw new Error(
    "Cakupan organisasi/site tidak ditemukan untuk akun ini. Hubungi administrator sistem."
  );
}

export function clearScope() {
  cached = undefined;
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    /* ignore */
  }
}
