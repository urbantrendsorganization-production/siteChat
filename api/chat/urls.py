from django.urls import path

from . import views

urlpatterns = [
    path("businesses/", views.BusinessCreateView.as_view(), name="business-create"),
    path(
        "businesses/<uuid:business_id>/public-key/",
        views.BusinessPublicKeyView.as_view(),
        name="business-public-key",
    ),
    path(
        "businesses/<uuid:business_id>/auth/",
        views.BusinessAuthView.as_view(),
        name="business-auth",
    ),
    path(
        "businesses/<uuid:business_id>/keys/",
        views.BusinessKeysView.as_view(),
        name="business-keys",
    ),
    path(
        "businesses/<uuid:business_id>/recovery/",
        views.BusinessRecoveryView.as_view(),
        name="business-recovery",
    ),
    path(
        "businesses/<uuid:business_id>/reset-admin/",
        views.ResetAdminView.as_view(),
        name="business-reset-admin",
    ),
    path("visitors/", views.VisitorCreateView.as_view(), name="visitor-create"),
    path("conversations/", views.ConversationView.as_view(), name="conversation-list"),
    path(
        "conversations/<uuid:conversation_id>/messages/",
        views.MessageHistoryView.as_view(),
        name="message-history",
    ),
]
