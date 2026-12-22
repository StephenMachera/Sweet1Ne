"""Works out what a "guest info" pack (descriptions, labels, calories) would
change on the real menu. Pure: it reads dishes and returns edits, so the
import script stays thin and this can be tested without a database."""
import re
from dataclasses import dataclass, field

# The pack's own name for a dish → the name it has in our menu.
ALIASES = {
    "rose wine": "rose",
    "white wine": "white",
    "red wine": "red",
}

# Same dish, different wording on the live menu — but only within one course,
# because the pack gives a main and a kids' portion the same name.
ALIASES_BY_COURSE = {
    ("kids", "beef burger with fries"): "beef burger fries",
    ("kids", "mac cheese"): "mac n cheese",
}

# Pack label → which list on the dish it goes in.
DIETARY_LABELS = {"vegetarian", "vegan", "seafood", "spicy", "sharing", "alcohol"}
ALLERGEN_LABELS = {"nuts"}

# The pack puts "alcohol" on every Bar dish, including these. They are not.
NOT_ALCOHOL = {"nigerian fanta", "water", "supermalt", "soft drink", "juice"}

# The pack's course name → what the menu calls it.
CATEGORY_ALIASES = {"bar": "drinks"}


def normalise(name: str) -> str:
    """Lower case, accents and punctuation gone: "Rosé Wine" == "rose wine"."""
    import unicodedata

    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", plain.lower()).strip()


def lookup_key(pack_name: str, course: str = "") -> str:
    key = normalise(pack_name)
    key = ALIASES_BY_COURSE.get((normalise(course), key), key)
    return ALIASES.get(key, key)


def _category_key(name: str) -> str:
    key = normalise(name or "")
    return CATEGORY_ALIASES.get(key, key)


@dataclass
class Edit:
    item_id: str
    title: str
    changes: dict = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)
    # What the dish had before, for the fields the edit replaces.
    was: dict = field(default_factory=dict)


def plan(pack_items: list[dict], db_items: list[dict], only_missing_descriptions: bool = False):
    """Returns (edits, unmatched pack dishes, ambiguous menu dishes).

    Never touches price, name, category or availability, never blanks a
    description, never removes a label, and never overrides a calorie figure
    the kitchen has verified. A name that two pack dishes share (a main and a
    kids' portion) is settled by the dish's category; if that can't settle it,
    the dish is left alone and reported instead of guessed."""
    rows_by_key: dict[str, list[dict]] = {}
    for pack in pack_items:
        # Under its own name, and under the course-specific alias if it has one.
        for key in {lookup_key(pack["name"]), lookup_key(pack["name"], pack.get("cat", ""))}:
            rows_by_key.setdefault(key, []).append(pack)

    edits: list[Edit] = []
    ambiguous: list[dict] = []
    used: set = set()
    for item in db_items:
        key = normalise(item["title"])
        rows = rows_by_key.get(key)
        if not rows:
            continue
        if len(rows) > 1:
            rows = [r for r in rows if _category_key(r.get("cat", "")) == _category_key(item.get("category", ""))]
            if len(rows) != 1:
                ambiguous.append(item)
                continue
        pack = rows[0]
        used.add(pack["id"])

        guest = pack.get("guest") or {}
        description = (guest.get("description") or "").strip()
        codes = [t["code"] for t in guest.get("tags") or []]
        if key in NOT_ALCOHOL:
            codes = [c for c in codes if c != "alcohol"]
        kcal = (guest.get("nutrition") or {}).get("kcal")

        changes: dict = {}
        notes: list[str] = []
        was: dict = {}
        current = (item.get("description") or "").strip()
        if description and description != current and not (only_missing_descriptions and current):
            changes["description"] = description
            if current:
                notes.append("replaces the existing description")
                was["description"] = current

        dietary = list(item.get("dietary_tags") or [])
        allergens = list(item.get("allergen_tags") or [])
        new_dietary = dietary + [c for c in codes if c in DIETARY_LABELS and c not in dietary]
        new_allergens = allergens + [c for c in codes if c in ALLERGEN_LABELS and c not in allergens]
        if new_dietary != dietary:
            changes["dietary_tags"] = new_dietary
        if new_allergens != allergens:
            changes["allergen_tags"] = new_allergens

        if isinstance(kcal, int) and not item.get("calories_verified") and item.get("calories") != kcal:
            changes["calories"] = kcal
            changes["calories_verified"] = False

        if changes:
            edits.append(Edit(item_id=item["id"], title=item["title"], changes=changes, notes=notes, was=was))

    unmatched = [p for p in pack_items if p["id"] not in used]
    return edits, unmatched, ambiguous
