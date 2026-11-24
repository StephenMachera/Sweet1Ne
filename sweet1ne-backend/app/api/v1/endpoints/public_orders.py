import uuid
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import resolve_branch_from_qr, resolve_customer_order
from app.db.session import get_db
from app.models.guest_session import GuestSession
from app.models.menu_item import MenuItem
from app.models.orders import Order, OrderStatus
from app.models.order_item import OrderItem
from app.models.table import Table
from app.models.branch import Branch
from app.schemas.orders import OrderCreate, OrderOut, OrderUpdate, OrderItemsAdd

from app.services.promos import category_map, price_for, active_promos
from app.services import promotions as promotions_service

router = APIRouter()


def _clean_name(raw: str | None, branch: Branch) -> str | None:
    """The guest's name, kept only when the company asks for one."""
    name = (raw or "").strip()
    if not name:
        return None
    tenant = branch.tenant if hasattr(branch, "tenant") else None
    blob = (tenant.settings if tenant is not None else None) or {}
    return name[:80] if blob.get("ask_for_customer_name") else None
@router.post("/orders", response_model=OrderOut)
def create_order(
    payload: OrderCreate,
    table: Table = Depends(resolve_branch_from_qr),
    db: Session = Depends(get_db),
):
    branch = db.get(Branch, table.branch_id)

    session_id = None
    if payload.session_id is not None:
        guest_session = db.get(GuestSession, payload.session_id)
        if (
            guest_session is not None
            and guest_session.branch_id == table.branch_id
            and (payload.guest_id is None or payload.guest_id == guest_session.device_id)
        ):
            session_id = guest_session.id
            guest_session.last_active_at = datetime.now(timezone.utc)

    order = Order(
        session_id=session_id,
        table_id=table.id,
        seat_number=payload.seat_number,
        special_request=payload.special_request,
        customer_name=_clean_name(payload.customer_name, branch),
        status=OrderStatus.pending,
        total_amount=0,
        guest_id=payload.guest_id,
    )

    db.add(order)
    db.flush()

    promos = active_promos(db, branch.tenant_id, table.branch_id, code=payload.promo_code)
    categories = category_map(db, [i.menu_item_id for i in payload.items])

    total = Decimal("0")
    for item_in in payload.items:
        menu_item = db.get(MenuItem, item_in.menu_item_id)
        if menu_item is None or not menu_item.is_available:
            raise HTTPException(status_code=404, detail="Menu item not found or unavailable")

        # What the customer is actually charged — the same figure the menu
        # advertised, since both go through price_for. A code that unlocks
        # an item/category Promo is already reflected here.
        unit_price, _titles = price_for(menu_item, promos, categories)
        line_total = unit_price * item_in.quantity
        total += line_total

        order_item = OrderItem(
            order_id=order.id,
            menu_item_id=menu_item.id,
            quantity=item_in.quantity,
            unit_price=unit_price,
            total_price=line_total,
        )

        db.add(order_item)

    code_promo = (
        promotions_service.code_promotion(db, branch.tenant_id, branch.id, payload.promo_code)
        if payload.promo_code
        else None
    )
    # A code counts as "used" if it unlocked either a basket-wide discount
    # or an item/category one — either way it's remembered so later edits
    # (adding items, changing the order) keep re-checking and applying it.
    # A typo that unlocked nothing isn't kept around to keep re-trying.
    unlocked_item_promo = any(p.code for p in promos)
    order.promo_code = (
        code_promo.code if code_promo
        else payload.promo_code.strip().upper() if payload.promo_code and unlocked_item_promo
        else None
    )
    order.total_amount = promotions_service.apply_code_discount(
        db, branch.tenant_id, branch.id, order.promo_code, total,
        guest_id=payload.guest_id, exclude_order_id=order.id,
    )
    db.commit()
    db.refresh(order)
    return order

@router.get("/orders/{order_id}", response_model=OrderOut)
def get_my_order(
    order: Order = Depends(resolve_customer_order),
):
    return order

@router.post("/orders/{order_id}/items", response_model=OrderOut)
def add_items_to_my_order(
    order_id: uuid.UUID,
    payload: OrderItemsAdd,
    order: Order = Depends(resolve_customer_order),
    table: Table = Depends(resolve_branch_from_qr),
    db: Session = Depends(get_db),
):
    if order.status in (OrderStatus.completed, OrderStatus.cancelled):
        raise HTTPException(
            status_code=400, detail="This order is closed and can't be added to."
        )

    if not payload.items:
        raise HTTPException(status_code=400, detail="No items to add.")

    branch = db.get(Branch, table.branch_id)
    promos = active_promos(db, branch.tenant_id, table.branch_id, code=order.promo_code)
    categories = category_map(db, [i.menu_item_id for i in payload.items])

    for item_in in payload.items:
        menu_item = db.get(MenuItem, item_in.menu_item_id)
        if menu_item is None or not menu_item.is_available:
            raise HTTPException(status_code=404, detail="Menu item not found or unavailable")

        unit_price, _titles = price_for(menu_item, promos, categories)
        line_total = unit_price * item_in.quantity

        db.add(
            OrderItem(
                order_id=order.id,
                menu_item_id=menu_item.id,
                quantity=item_in.quantity,
                unit_price=unit_price,
                total_price=line_total,
            )
        )

    # The whole basket's re-summed rather than just adding the new lines on
    # top of the old total — a percent-off code needs to apply across
    # everything in the basket, not just what was there before this add.
    db.flush()
    db.refresh(order)
    raw_subtotal = sum((Decimal(str(oi.total_price)) for oi in order.order_items), Decimal("0"))
    order.total_amount = promotions_service.apply_code_discount(
        db, branch.tenant_id, branch.id, order.promo_code, raw_subtotal,
        guest_id=order.guest_id, exclude_order_id=order.id,
    )
    db.commit()
    db.refresh(order)
    return order




    
@router.patch("/orders/{order_id}", response_model=OrderOut)
def update_my_order(
    order_id: uuid.UUID,
    payload: OrderUpdate,
    order: Order = Depends(resolve_customer_order),
    table: Table = Depends(resolve_branch_from_qr),
    db: Session = Depends(get_db),
):
    """The mercy window — a customer can change or cancel their own order
    while the kitchen hasn't picked it up yet."""
    if order.status != OrderStatus.pending:
        raise HTTPException(
            status_code=400,
            detail="The kitchen has already started this order, so it can't be changed.",
        )

    # Cancelling is a separate intent — nothing else on the payload matters.
    if payload.cancel:
        order.status = OrderStatus.cancelled
        db.commit()
        db.refresh(order)
        return order

    if payload.seat_number is not None:
        order.seat_number = payload.seat_number
    if payload.special_request is not None:
        order.special_request = payload.special_request or None

    if payload.items is not None:
        if not payload.items:
            raise HTTPException(
                status_code=400,
                detail="An order needs at least one item. Cancel it instead if it's not wanted.",
            )

        branch = db.get(Branch, table.branch_id)
        promos = active_promos(db, branch.tenant_id, table.branch_id, code=order.promo_code)
        categories = category_map(db, [i.menu_item_id for i in payload.items])

        # The lines are replaced wholesale rather than diffed — simpler, and
        # the customer is sending the full intended contents either way.
        for existing in list(order.order_items):
            db.delete(existing)
        db.flush()

        total = Decimal("0")
        for item_in in payload.items:
            menu_item = db.get(MenuItem, item_in.menu_item_id)
            if menu_item is None or not menu_item.is_available:
                raise HTTPException(
                    status_code=404, detail="Menu item not found or unavailable"
                )

            unit_price, _titles = price_for(menu_item, promos, categories)
            line_total = unit_price * item_in.quantity
            total += line_total

            db.add(
                OrderItem(
                    order_id=order.id,
                    menu_item_id=menu_item.id,
                    quantity=item_in.quantity,
                    unit_price=unit_price,
                    total_price=line_total,
                )
            )

        order.total_amount = promotions_service.apply_code_discount(
            db, branch.tenant_id, branch.id, order.promo_code, total,
            guest_id=order.guest_id, exclude_order_id=order.id,
        )

    db.commit()
    db.refresh(order)
    return order