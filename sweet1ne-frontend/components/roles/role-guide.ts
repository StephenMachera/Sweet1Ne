/**
 * Plain-language guide to what each permission really unlocks. Written from how
 * the app checks them (the sidebar, and the API routes behind each screen), so
 * the cheat sheets stay true to what a person with that permission will see.
 */
export type PermissionGuide = {
  /** The screens it opens in the sidebar. */
  screens: string[];
  /** What the person can actually do with it. */
  can: string[];
  /** How far it reaches, when that is worth saying. */
  note?: string;
};

export const PERMISSION_GUIDE: Record<string, PermissionGuide> = {
  view_menu: {
    screens: ["The menu"],
    can: ["Browse the menu with prices and photos (read only)"],
  },
  edit_menu: {
    screens: ["Menu"],
    can: ["Add, edit and remove dishes and categories", "Upload photos, set availability and the kitchen or bar station"],
  },
  place_orders: {
    screens: ["The menu"],
    can: ["Take an order for a guest, with or without a table", "Search the menu and add dishes by category"],
    note: "Orders carry the waiter's name.",
  },
  view_own_orders: {
    screens: ["Orders"],
    can: ["See only the orders they placed", "Change or cancel those orders while still pending"],
    note: "Locked as soon as the kitchen or bar starts an item.",
  },
  view_orders: {
    screens: ["Orders"],
    can: ["See every order at their branch (all branches for head office)", "Read order history"],
  },
  edit_orders: {
    screens: ["Orders"],
    can: ["Change order items until the kitchen starts them"],
  },
  update_order_status: {
    screens: ["Orders"],
    can: ["Move an order along: pending, preparing, ready, served"],
  },
  void_orders: {
    screens: ["Orders"],
    can: ["Void or cancel orders"],
  },
  access_kitchen: {
    screens: ["Kitchen"],
    can: ["See kitchen tickets live, with sound alerts", "Accept, finish and undo kitchen items", "Print the bill from the last step"],
  },
  access_bar: {
    screens: ["Bar"],
    can: ["See bar tickets live, with sound alerts", "Accept, finish and undo bar items", "Print the bill from the last step"],
  },
  manage_tables: {
    screens: ["Tables", "QR Codes"],
    can: ["Add, edit, deactivate and redraw tables", "Design and download the table QR pictures"],
  },
  manage_reservations: {
    screens: ["Reservations"],
    can: ["View and handle reservation requests"],
  },
  manage_staff: {
    screens: ["Staff"],
    can: ["Invite and edit staff", "Reset a worker's password", "Deactivate accounts"],
  },
  view_staff_pay: {
    screens: ["Staff"],
    can: ["See pay and personal details on staff records"],
    note: "Sensitive: keep to directors and trusted managers.",
  },
  manage_roles: {
    screens: ["Roles & Permissions"],
    can: ["Create roles and change what each can do", "Deactivate a role"],
    note: "Can give themselves more access, so keep it tight.",
  },
  access_reports: {
    screens: ["Dashboard", "Reports", "Insights"],
    can: ["See today's takings, live orders and best sellers", "Open Reports and Insights"],
  },
  manage_store: {
    screens: [],
    can: ["Store and inventory control"],
    note: "Reserved: there is no inventory screen yet.",
  },
  manage_settings: {
    screens: ["Settings (branch)"],
    can: ["Edit their branch's hours, service times and safety details"],
  },
  manage_tenant: {
    screens: ["Settings", "Branches"],
    can: ["Edit company-wide settings, branches and the logo"],
    note: "Company level: head office only.",
  },
  manage_promotions: {
    screens: ["Events", "Promotions"],
    can: ["Create events, offers and promo codes"],
  },
  manage_marketing: {
    screens: ["Marketing", "Leads"],
    can: ["Build and send email campaigns", "Manage and import leads"],
  },
  manage_media: {
    screens: ["Media"],
    can: ["Upload and organise photos and files"],
  },
  manage_inbox: {
    screens: ["Inbox"],
    can: ["Read and answer messages from the contact form"],
  },
};

/** A short "who is this for" line, matched on the role's name. */
export function roleBlurb(name: string): string {
  const n = name.toLowerCase();
  if (/(director|owner|admin)/.test(n)) return "Runs the whole company and sees everything.";
  if (/(manager|supervisor)/.test(n)) return "Runs a branch day to day: orders, people, tables and the numbers.";
  if (/(waiter|waitress|server)/.test(n)) return "Takes orders on the floor and follows their own tables.";
  if (/(chef|cook|kitchen)/.test(n)) return "Works the kitchen pass: tickets, status, bills.";
  if (/(bar)/.test(n)) return "Works the bar screen: drinks tickets and status.";
  if (/(market|social|content)/.test(n)) return "Runs campaigns, leads, promotions and the media library.";
  if (/(host|front|reception|reserv)/.test(n)) return "Handles bookings and guest enquiries.";
  return "A custom role. Its sheet below is built from exactly what it has been given.";
}

/** The permissions worth flagging when a role does NOT have them. */
export const KEY_ABSENCES = ["view_orders", "access_reports", "manage_staff", "manage_roles", "manage_tenant", "edit_menu"];
