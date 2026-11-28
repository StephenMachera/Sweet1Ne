"""A small restaurant with several months of made-up trading, built from the
same generator as scripts/seed_insights_demo.py, so every insight rule has
real tables to read."""
import contextlib
import io
import random

from sqlalchemy import text

from app.models.main_menu_category import MainCategory
from app.models.menu_item import MenuItem
from app.models.sub_menu_category import SubCategory
from scripts.seed_insights_demo import CATEGORY_WEIGHT_BEFORE, DEMO_BRANCH_SLUG, seed


def build_menu(db, tenant) -> None:
    """Ten categories named as the generator expects, five dishes in each."""
    for order, name in enumerate(CATEGORY_WEIGHT_BEFORE):
        main = MainCategory(tenant_id=tenant.id, branch_id=None, name=name, slug=name.lower(), sort_order=order)
        db.add(main)
        db.flush()
        sub = SubCategory(main_category_id=main.id, name=name, slug=f"{name.lower()}-all", sort_order=0)
        db.add(sub)
        db.flush()
        for n in range(5):
            db.add(MenuItem(sub_category_id=sub.id, title=f"{name} dish {n + 1}", price=3 + n * 2 + order * 0.5))
    db.flush()


def build_trading(db, tenant, rng_seed: int = 2026) -> None:
    build_menu(db, tenant)
    with contextlib.redirect_stdout(io.StringIO()):
        seed(db, tenant.id, random.Random(rng_seed))
    db.flush()
    # The generator depends on the time of day, so the gap between its two
    # branches wanders either side of the threshold. Widen it for certain.
    db.execute(
        text(
            "UPDATE orders SET total_amount = total_amount * 0.75 WHERE table_id IN "
            "(SELECT t.id FROM tables t JOIN branches b ON b.id = t.branch_id WHERE b.slug = :slug)"
        ),
        {"slug": DEMO_BRANCH_SLUG},
    )
    # Autovacuum cannot see an uncommitted test's rows, so without this the
    # planner thinks the tables are empty and the report queries crawl.
    db.execute(text("ANALYZE"))
