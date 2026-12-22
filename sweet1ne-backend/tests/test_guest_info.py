import itertools

from app.services.guest_info import normalise, plan

_ids = itertools.count(1000)


def pack_item(name, description="", tags=(), kcal=None):
    return {
        "id": next(_ids), "name": name,
        "guest": {
            "description": description,
            "tags": [{"code": t, "label": t} for t in tags],
            "nutrition": {"kcal": kcal, "verified": False, "display": f"≈{kcal} kcal"} if kcal else None,
        },
    }


def db_item(title, **fields):
    return {"id": f"id-{title}", "title": title, "description": None, "dietary_tags": [],
            "allergen_tags": [], "calories": None, "calories_verified": False, **fields}


def test_names_match_ignoring_accents_and_punctuation():
    assert normalise("Rosé Wine") == "rose wine"
    assert normalise("Mac ’n’ Cheese") == normalise("Mac 'n' Cheese")


def test_labels_calories_and_description_are_filled_in():
    edits, unmatched, _ = plan(
        [pack_item("Baobun Duo", "Steamed buns.", ["seafood", "nuts"], 480)],
        [db_item("Baobun Duo")],
    )
    assert unmatched == []
    assert edits[0].changes == {
        "description": "Steamed buns.",
        "dietary_tags": ["seafood"],
        "allergen_tags": ["nuts"],
        "calories": 480,
        "calories_verified": False,
    }


def test_wine_aliases_match_our_shorter_names():
    edits, unmatched, _ = plan([pack_item("Rosé Wine", tags=["alcohol"])], [db_item("Rosé")])
    assert unmatched == [] and edits[0].changes == {"dietary_tags": ["alcohol"]}


def test_a_blank_description_never_wipes_an_existing_one():
    edits, _, _ = plan([pack_item("Chips", description="", kcal=300)], [db_item("Chips", description="Keep me")])
    assert "description" not in edits[0].changes


def test_existing_labels_are_kept_and_verified_calories_are_not_overwritten():
    edits, _, _ = plan(
        [pack_item("Salad", tags=["vegan"], kcal=200)],
        [db_item("Salad", dietary_tags=["halal"], calories=150, calories_verified=True)],
    )
    assert edits[0].changes == {"dietary_tags": ["halal", "vegan"]}


def test_only_missing_leaves_existing_descriptions_alone():
    edits, _, _ = plan([pack_item("Chips", "New words")], [db_item("Chips", description="Old words")], only_missing_descriptions=True)
    assert edits == []


def test_every_branch_copy_of_a_dish_is_updated_and_unknown_dishes_are_reported():
    edits, unmatched, _ = plan(
        [pack_item("Chips", "Crisp.", kcal=300), pack_item("Lychee Martini", kcal=200)],
        [db_item("Chips"), db_item("Chips")],
    )
    assert len(edits) == 2
    assert [p["name"] for p in unmatched] == ["Lychee Martini"]


def test_nothing_to_change_means_no_edit():
    edits, _, _ = plan([pack_item("Chips", "Crisp.", ["spicy"], 300)],
                    [db_item("Chips", description="Crisp.", dietary_tags=["spicy"], calories=300)])
    assert edits == []


def test_soft_drinks_are_never_labelled_alcohol():
    edits, _, _ = plan([pack_item("Water", tags=["alcohol"], kcal=95)], [db_item("Water")])
    assert edits[0].changes == {"calories": 95, "calories_verified": False}


def test_a_shared_name_is_settled_by_course():
    main = {**pack_item("Beef Burger with Fries", kcal=720), "id": 21, "cat": "Mains"}
    kids = {**pack_item("Beef Burger with Fries", kcal=480), "id": 53, "cat": "Kids"}
    edits, unmatched, ambiguous = plan(
        [main, kids],
        [db_item("Beef Burger with Fries", id="m", category="Mains"), db_item("Beef Burger with Fries", id="k", category="Kids")],
    )
    assert {e.item_id: e.changes["calories"] for e in edits} == {"m": 720, "k": 480}
    assert unmatched == [] and ambiguous == []


def test_the_pack_bar_course_is_the_menus_drinks_course():
    a = {**pack_item("Punch", kcal=1), "id": 1, "cat": "Bar"}
    b = {**pack_item("Punch", kcal=2), "id": 2, "cat": "Kids"}
    edits, _, _ = plan([a, b], [db_item("Punch", category="Drinks")])
    assert edits[0].changes["calories"] == 1


def test_an_unsettled_shared_name_is_left_alone_and_reported():
    a = {**pack_item("Mac & Cheese", kcal=450), "id": 35, "cat": "Sides"}
    b = {**pack_item("Mac & Cheese", kcal=480), "id": 55, "cat": "Kids"}
    edits, _, ambiguous = plan([a, b], [db_item("Mac & Cheese", category="Mains")])
    assert edits == [] and [i["title"] for i in ambiguous] == ["Mac & Cheese"]


def test_replacing_a_description_is_flagged():
    edits, _, _ = plan([pack_item("Chips", "New words")], [db_item("Chips", description="Old words")])
    assert edits[0].notes == ["replaces the existing description"]


def test_kids_portions_match_their_differently_named_menu_dishes():
    main = {**pack_item("Beef Burger with Fries", kcal=720), "id": 21, "cat": "Mains"}
    kids = {**pack_item("Beef Burger with Fries", kcal=480), "id": 53, "cat": "Kids"}
    mac = {**pack_item("Mac & Cheese", kcal=480), "id": 55, "cat": "Kids"}
    edits, unmatched, ambiguous = plan(
        [main, kids, mac],
        [db_item("Beef Burger with Fries", id="m", category="Mains"),
         db_item("Beef Burger & Fries", id="k", category="Kids"),
         db_item("Mac \u2019n\u2019 Cheese", id="mc", category="Kids")],
    )
    assert {e.item_id: e.changes["calories"] for e in edits} == {"m": 720, "k": 480, "mc": 480}
    assert unmatched == [] and ambiguous == []


def test_a_replaced_description_shows_what_it_replaces():
    edits, _, _ = plan([pack_item("Chips", "New words")], [db_item("Chips", description="Old words")])
    assert edits[0].was == {"description": "Old words"}
