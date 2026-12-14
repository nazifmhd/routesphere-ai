import type { Role, User } from "./types";

export type Permission =
  | "tower.view"
  | "shipments.view"
  | "shipments.create"
  | "shipments.edit"
  | "shipments.cancel"
  | "dispatch.plan"
  | "dispatch.approve"
  | "routes.view"
  | "routes.manage"
  | "incidents.simulate"
  | "location.view"
  | "depot.operate"
  | "transfers.request"
  | "transfers.approve"
  | "fleet.view"
  | "fleet.manage"
  | "exceptions.view"
  | "exceptions.manage"
  | "disputes.resolve"
  | "billing.view"
  | "billing.manage"
  | "rates.manage"
  | "customers.view"
  | "analytics.view"
  | "notifications.view"
  | "notifications.send"
  | "audit.view"
  | "ai.runs.view"
  | "ai.approve"
  | "settings.manage"
  | "workspace.reset"
  | "driver.app"
  | "portal.use";

const OPS: Role[] = ["admin", "manager", "dispatcher", "warehouse", "cs"];

export const MATRIX: Record<Permission, Role[]> = {
  "tower.view": ["admin", "manager", "dispatcher", "warehouse", "cs"],
  "shipments.view": OPS,
  "shipments.create": ["manager", "dispatcher", "cs", "customer"],
  "shipments.edit": ["manager", "dispatcher", "cs"],
  "shipments.cancel": ["manager", "cs", "customer"],
  "dispatch.plan": ["manager", "dispatcher"],
  "dispatch.approve": ["manager", "dispatcher"],
  "routes.view": ["admin", "manager", "dispatcher", "warehouse", "cs"],
  "routes.manage": ["manager", "dispatcher"],
  "incidents.simulate": ["manager", "dispatcher"],
  "location.view": ["manager", "dispatcher"],
  "depot.operate": ["manager", "warehouse"],
  "transfers.request": ["manager", "dispatcher", "warehouse"],
  "transfers.approve": ["manager"],
  "fleet.view": ["admin", "manager", "dispatcher", "warehouse"],
  "fleet.manage": ["manager"],
  "exceptions.view": OPS,
  "exceptions.manage": ["manager", "dispatcher", "warehouse", "cs"],
  "disputes.resolve": ["manager", "cs"],
  "billing.view": ["admin", "manager", "cs"],
  "billing.manage": ["manager"],
  "rates.manage": ["manager"],
  "customers.view": ["admin", "manager", "cs"],
  "analytics.view": ["admin", "manager"],
  "notifications.view": ["admin", "manager", "dispatcher", "cs"],
  "notifications.send": ["manager", "dispatcher", "cs"],
  "audit.view": ["admin", "manager"],
  "ai.runs.view": ["admin", "manager"],
  "ai.approve": ["manager", "dispatcher", "warehouse"],
  "settings.manage": ["admin"],
  "workspace.reset": ["admin"],
  "driver.app": ["driver"],
  "portal.use": ["customer"],
};

export function can(user: Pick<User, "role"> | null | undefined, perm: Permission): boolean {
  return Boolean(user && MATRIX[perm].includes(user.role));
}

export class PermissionError extends Error {
  constructor(public perm: Permission) {
    super(`Permission denied: ${perm}`);
    this.name = "PermissionError";
  }
}

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Logistics administrator",
  manager: "Transport manager",
  dispatcher: "Dispatcher",
  warehouse: "Warehouse supervisor",
  driver: "Driver",
  cs: "Customer service agent",
  customer: "Customer (shipper)",
};

export const ROLE_HOME: Record<Role, string> = {
  admin: "/console",
  manager: "/console",
  dispatcher: "/console/dispatch",
  warehouse: "/console/depot",
  driver: "/driver",
  cs: "/console/shipments",
  customer: "/portal",
};

export const PERM_GROUPS: { label: string; perms: Permission[] }[] = [
  { label: "Shipments & customers", perms: ["shipments.view", "shipments.create", "shipments.edit", "shipments.cancel", "customers.view", "notifications.view", "notifications.send"] },
  { label: "Dispatch & routes", perms: ["tower.view", "dispatch.plan", "dispatch.approve", "routes.view", "routes.manage", "incidents.simulate", "location.view"] },
  { label: "Depot & fleet", perms: ["depot.operate", "transfers.request", "transfers.approve", "fleet.view", "fleet.manage"] },
  { label: "Exceptions & billing", perms: ["exceptions.view", "exceptions.manage", "disputes.resolve", "billing.view", "billing.manage", "rates.manage"] },
  { label: "Oversight", perms: ["analytics.view", "audit.view", "ai.runs.view", "ai.approve", "settings.manage", "workspace.reset", "driver.app", "portal.use"] },
];
