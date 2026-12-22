"""
Adds guest-facing info from a qr-menu-guest.json pack to the live menu:
the longer description, labels (vegetarian, vegan, seafood, spicy, sharing,
alcohol, and nuts as an allergen) and the estimated calories.

Dishes are matched by NAME, not by the pack's numbers (those follow a different
menu version). It never changes prices, names, categories, photos or
availability, never blanks a description, never removes a label, and never
overwrites a calorie figure the kitchen has marked verified. It goes through
the same staff API as the admin Menu page, so it works the same against a
local server or production.

Always run with --dry-run first and read the list. Usage:

    python scripts/import_guest_info.py \
        --pack /path/to/qr-menu-guest.json \
        --api-url http://localhost:8000/api/v1 \
        --dry-run

Credentials are the same as import_menu_json.py (flags or SWEET1NE_* env vars).
Add --only-missing to leave any description that already exists as it is.
"""
import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.guest_info import plan  # noqa: E402
from import_menu_json import Importer  # noqa: E402


def _resolve(value, env_name):
    return value or os.environ.get(env_name)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--pack", type=Path, required=True, help="qr-menu-guest.json")
    parser.add_argument("--api-url")
    parser.add_argument("--email")
    parser.add_argument("--password")
    parser.add_argument("--supabase-url")
    parser.add_argument("--supabase-key")
    parser.add_argument("--only-missing", action="store_true", help="Don't replace a description that already exists")
    parser.add_argument("--dry-run", action="store_true", help="Print every planned change without writing anything")
    args = parser.parse_args()

    api_url = _resolve(args.api_url, "SWEET1NE_API_URL")
    email = _resolve(args.email, "SWEET1NE_EMAIL")
    password = _resolve(args.password, "SWEET1NE_PASSWORD")
    supabase_url = _resolve(args.supabase_url, "SWEET1NE_SUPABASE_URL")
    supabase_key = _resolve(args.supabase_key, "SWEET1NE_SUPABASE_KEY")
    missing = [n for n, v in [("--api-url", api_url), ("--email", email), ("--password", password),
                              ("--supabase-url", supabase_url), ("--supabase-key", supabase_key)] if not v]
    if missing:
        parser.error(f"missing: {', '.join(missing)}")
    if not api_url.rstrip("/").endswith("/api/v1"):
        parser.error(f"--api-url should end with /api/v1 — got {api_url!r}")

    pack = json.loads(args.pack.read_text())
    if pack.get("schema") != "sweet1ne-qr-menu-guest":
        parser.error(f"{args.pack.name} is not a sweet1ne-qr-menu-guest pack")

    imp = Importer(api_url, email, password, supabase_url, supabase_key, args.dry_run)
    db_items = imp.get("/staff/menu/menu-items?include_inactive=true")
    # Each dish's course, so "Beef Burger with Fries" (main) and the kids' one
    # can be told apart.
    mains = {m["id"]: m["name"] for m in imp.get("/staff/menu/main-categories?include_inactive=true")}
    subs = {s["id"]: mains.get(s["main_category_id"], "") for s in imp.get("/staff/menu/sub-categories?include_inactive=true")}
    for item in db_items:
        item["category"] = subs.get(item["sub_category_id"], "")
    edits, unmatched, ambiguous = plan(pack["items"], db_items, only_missing_descriptions=args.only_missing)

    print(f"{len(pack['items'])} dishes in the pack, {len(db_items)} on the menu" + (" [DRY RUN]" if args.dry_run else ""))
    for edit in edits:
        print(f"  ~ {edit.title}" + (f"   ({'; '.join(edit.notes)})" if edit.notes else ""))
        for field_name, value in edit.changes.items():
            shown = value if not isinstance(value, str) or len(value) < 70 else value[:67] + "…"
            print(f"      {field_name}: {shown}")
            if field_name in edit.was:
                old = edit.was[field_name]
                print(f"      was: {old if len(old) < 70 else old[:67] + '…'}")
        imp.patch_json(f"/staff/menu/menu-items/{edit.item_id}", edit.changes)

    print(f"\n{len(edits)} dishes updated.")
    if ambiguous:
        print(f"{len(ambiguous)} menu dishes share a name with more than one pack dish and their course didn't settle it, left alone:")
        for item in ambiguous:
            print(f"  ? {item['title']} (course: {item.get('category') or 'unknown'})")
    if unmatched:
        print(f"{len(unmatched)} pack dishes matched nothing on the menu, skipped:")
        for pack_item in unmatched:
            print(f"  ! #{pack_item['id']} {pack_item['name']}")


if __name__ == "__main__":
    main()
