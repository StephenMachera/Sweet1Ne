from fastapi import APIRouter

from app.api.v1.endpoints import (
      auth, staff_menu,
      public_menu, uploads,
      public_orders, station,
      staff_orders, settings,
      table, promo, public_site,general_reports,
      branch, signup, events,email_analytics,
      tenant, staff, reservations,
      roles, reports, newsletter, campaigns,
      media, promotions,email_templates,resend_webhook,
      insights, feedback, favourites
      )

api_router = APIRouter()

api_router.include_router(auth.router,          prefix="/auth",         tags=["auth"])
api_router.include_router(staff_menu.router,    prefix="/staff/menu",   tags=["staff-menu"])
api_router.include_router(public_menu.router,   prefix="/public/menu",  tags=["public-menu"])
api_router.include_router(public_orders.router, prefix="/public", tags=["public-order"])
api_router.include_router(staff_orders.router,  prefix="/staff/orders",  tags=["staff-order"])
api_router.include_router(table.router,         prefix="/tables",        tags=["table"])
api_router.include_router(branch.router,        prefix="/branches",       tags={"branch"})
api_router.include_router(promo.router,         prefix="/promos",        tags=["promo"])
api_router.include_router(signup.router,                                tags=["signup"])
api_router.include_router(tenant.router,        prefix="/tenants",       tags=["tenant"])
api_router.include_router(staff.router,         prefix="/staff",        tags=["staff"])
api_router.include_router(roles.router,         prefix="/roles",        tags=["roles"])
api_router.include_router(reports.router,       prefix="/reports",      tags=["overview-reports"])
api_router.include_router(uploads.router,       prefix="/uploads",      tags=["uploads"])
api_router.include_router(station.router, prefix="/station", tags=["station"])
api_router.include_router(settings.router, prefix="/settings", tags=["settings"])
api_router.include_router(public_site.router, prefix="/public/site", tags=["public-site"])
api_router.include_router(events.router, tags=["events"])
api_router.include_router(reservations.router, tags=["reservations"])
api_router.include_router(newsletter.router, tags=["newsletter"])
api_router.include_router(campaigns.router, prefix="/campaigns", tags=["campaigns"])
api_router.include_router(media.router, prefix="/media", tags=["media"])
api_router.include_router(promotions.router, prefix="/promotions", tags=["promotions"])
api_router.include_router(email_templates.router, prefix="/email-templates", tags=["email-templates"])
api_router.include_router(resend_webhook.router, prefix="/resend", tags=["resend-webhook"])
api_router.include_router(email_analytics.router, prefix="/email-analytics", tags=["email-analytics"])
api_router.include_router(general_reports.router, prefix="/reports", tags=["general-reports"])
api_router.include_router(insights.router, prefix="/insights", tags=["insights"])
api_router.include_router(feedback.router, tags=["feedback"])
api_router.include_router(favourites.router, tags=["favourites"])
