from django.test import TestCase


class HealthEndpointTests(TestCase):
    def test_health_returns_200(self):
        response = self.client.get("/api/health/")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["service"], "sitechat-api")
        self.assertEqual(body["checks"]["database"], "ok")
