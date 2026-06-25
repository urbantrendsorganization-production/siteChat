from django.apps import AppConfig


class ChatConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "chat"

    def ready(self) -> None:
        # Register the per-route CORS policy (allow any Origin on public routes).
        from . import cors

        cors.register()
