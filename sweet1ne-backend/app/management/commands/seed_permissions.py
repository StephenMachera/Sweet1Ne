import typer

from app.db.session import SessionLocal
from app.models.permission import Permission
from app.models.role_permission import RolePermission
from app.management.cli import app

DEFAULT_PERMISSIONS = [
    ("edit_menu", "Edit Menu", "menu"),
    ("manage_tables", "Manage Tables", "operations"),
    ("manage_staff", "Manage Staff", "administration"),
    ("manage_roles", "Manage Roles", "administration"),
    ("view_orders", "View All Orders", "orders"),
    ("place_orders", "Place Orders (on behalf of a customer)", "orders"),
    ("edit_orders", "Edit Order Items (until the kitchen starts them)", "orders"),
    ("view_own_orders", "View & Change Their Own Orders (only the orders they placed)", "orders"),
    ("update_order_status", "Update Order Status", "orders"),
    ("void_orders", "Void Orders", "orders"),
    ("access_reports", "Access Reports", "reports"),
    ("manage_store", "Manage Store/Inventory", "operations"),
    ("manage_settings", "Manage Hotel Settings", "administration"),
    ("manage_tenant", "Manage Tenant/Company Settings", "administration"),
    ("manage_promotions", "Manage Promotions", "marketing"),
    ("view_menu", "View Menu", "menu"),
    ("view_staff_pay", "View Staff Pay & Personal Details", "administration"),
    ("access_kitchen", "Access Kitchen Screen", "surfaces"),
    ("access_bar", "Access Bar Screen", "surfaces"),
    ("manage_reservations", "Manage Reservations", "operations"),
    ("manage_marketing", "Manage Marketing Campaigns", "marketing"),
    ("manage_media", "Manage Media Library", "marketing"),
    ("manage_inbox", "Manage Inbox", "marketing"),
]


@app.command(name="seed-permissions")
def seed_permissions():
    """Idempotent: safe to run multiple times, only inserts what's missing."""
    db = SessionLocal()
    existing = {p.key: p for p in db.query(Permission).all()}
    existing_keys = set(existing)

    added = 0
    renamed = 0
    for key, display_name, category in DEFAULT_PERMISSIONS:
        if key not in existing:
            db.add(Permission(key=key, display_name=display_name, category=category))
            added += 1
        elif existing[key].display_name != display_name or existing[key].category != category:
            existing[key].display_name = display_name
            existing[key].category = category
            renamed += 1

    # "view_all_orders" was replaced by view_orders (all) + view_own_orders (own).
    old = existing.get("view_all_orders")
    if old is not None:
        db.query(RolePermission).filter(RolePermission.permission_id == old.id).delete()
        db.delete(old)

    db.commit()
    typer.secho(
        f"Added {added} new permission(s), renamed {renamed}; {len(existing_keys)} already existed.",
        fg=typer.colors.GREEN,
    )