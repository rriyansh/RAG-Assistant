from __future__ import annotations

import base64
import hashlib
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from src.api import assistant_studio as studio_api
from src.api import studio
from src.utils.workspace import session_id


class StudioTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.database = Path(self.temp_dir.name) / "studio.db"
        for patcher in (
            patch.object(studio, "STUDIO_DB", self.database),
            patch.object(studio_api, "_rates", studio_api.RateBuckets()),
            patch.dict(os.environ, {"STUDIO_DATABASE_URL": "", "STUDIO_MODEL_PROVIDER": "", "STUDIO_MODEL": ""}),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.app = FastAPI()

        @self.app.middleware("http")
        async def simulated_gateway(request: Request, downstream):
            # The production middleware binds the workspace. This isolates the
            # router authorization behavior without hardcoding a production bypass.
            token = session_id.set(request.headers.get("X-Test-Workspace", ""))
            try:
                return await downstream(request)
            finally:
                session_id.reset(token)

        self.app.include_router(studio_api.router)
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)
        self.alfa = {"X-Test-Workspace": "workspace-alfa"}
        self.beta = {"X-Test-Workspace": "workspace-beta"}
        self.route = "/v1/assistants"

    def new(self, owner, name, color):
        response = self.client.post(self.route, headers=owner, json={
            "name": name,
            "chunks": [{"title": name + " handbook", "text": f"The workspace badge color is {color}."}],
        })
        self.assertEqual(201, response.status_code, response.text)
        self.assertEqual("private, no-store", response.headers["cache-control"])
        return self.route + "/" + response.json()["id"]

    def test_two_workspace_read_write_and_chat_isolation(self):
        alpha = self.new(self.alfa, "Alpha", "blue")
        self.new(self.beta, "Beta", "green")
        listing = self.client.get(self.route, headers=self.beta)
        self.assertEqual(["Beta"], [entry["name"] for entry in listing.json()])
        self.assertEqual(401, self.client.get(self.route).status_code)
        for method in ("GET", "PUT", "DELETE"):
            data = {"json": {"name": "changed"}} if method == "PUT" else {}
            result = self.client.request(method, alpha, headers=self.beta, **data)
            self.assertEqual(404, result.status_code, method)
        result = self.client.post(alpha + "/chat", headers=self.beta, json={"message": "What is the badge color?"})
        self.assertEqual(404, result.status_code)
        result = self.client.post(alpha + "/chat", headers=self.alfa, json={"message": "What is the badge color?"})
        self.assertEqual(200, result.status_code)
        self.assertIn("blue", result.json()["answer"])
        self.assertNotIn("green", result.json()["answer"])
        self.assertEqual(["Alpha handbook"], result.json()["sources"])

    def test_chat_key_is_hashed_rotatable_revocable_and_assistant_scoped(self):
        alpha = self.new(self.alfa, "Alpha", "blue")
        beta = self.new(self.beta, "Beta", "green")
        self.assertEqual(404, self.client.post(alpha + "/key", headers=self.beta).status_code)
        key = self.client.post(alpha + "/key", headers=self.alfa).json()["key"]
        auth = {"Authorization": "Bearer " + key}
        with sqlite3.connect(self.database) as db:
            digest = db.execute("SELECT key_hash FROM assistants WHERE key_hash IS NOT NULL").fetchone()[0]
            self.assertEqual(hashlib.sha256(key.encode()).hexdigest(), digest)
        self.assertEqual(401, self.client.get(alpha, headers=auth).status_code)
        self.assertEqual(404, self.client.get(alpha, headers={**auth, **self.beta}).status_code)
        self.assertEqual(401, self.client.post(beta + "/chat", headers=auth, json={"message": "badge color"}).status_code)
        self.assertEqual(200, self.client.post(alpha + "/chat", headers=auth, json={"message": "badge color"}).status_code)
        replacement = self.client.post(alpha + "/key", headers=self.alfa).json()["key"]
        self.assertNotEqual(replacement, key)
        self.assertEqual(401, self.client.post(alpha + "/chat", headers=auth, json={"message": "badge color"}).status_code)
        self.assertEqual(200, self.client.delete(alpha + "/key", headers=self.alfa).status_code)
        self.assertEqual(401, self.client.post(alpha + "/chat", headers={"Authorization": "Bearer " + replacement}, json={"message": "badge color"}).status_code)

    def test_provider_receives_only_relevant_selected_passages(self):
        alpha = self.new(self.alfa, "Alpha", "blue")
        self.new(self.alfa, "Other Alpha assistant", "red")
        self.new(self.beta, "Beta", "green")
        with patch.object(studio_api, "_model_answer", return_value="The badge is blue.") as model:
            result = self.client.post(alpha + "/chat", headers=self.alfa, json={"message": "What is the badge color?"})
            self.assertEqual(200, result.status_code)
            evidence = model.call_args.args[-1]
            self.assertEqual([{"title": "Alpha handbook", "text": "The workspace badge color is blue."}], evidence)
            model.reset_mock()
            result = self.client.post(alpha + "/chat", headers=self.alfa, json={"message": "What is the mileage reimbursement duration?"})
            self.assertEqual(200, result.status_code)
            self.assertEqual([], result.json()["sources"])
            model.assert_not_called()

    def test_import_is_bounded_validated_and_not_persisted_before_save(self):
        content = base64.b64encode("A real private field guide.".encode()).decode()
        route = self.route + "/import"
        result = self.client.post(route, headers=self.alfa, json={"filename": "../../field-guide.txt", "content": content})
        self.assertEqual(200, result.status_code, result.text)
        self.assertEqual([{"title": "field-guide.txt", "text": "A real private field guide."}], result.json())
        self.assertEqual([], self.client.get(self.route, headers=self.alfa).json())
        self.assertEqual(415, self.client.post(route, headers=self.alfa, json={"filename": "file.exe", "content": content}).status_code)
        self.assertEqual(422, self.client.post(route, headers=self.alfa, json={"filename": "f.txt", "content": "!invalid!"}).status_code)
        self.assertEqual(415, self.client.post(route, headers=self.alfa, content="{}").status_code)
        self.assertEqual(413, self.client.post(route, headers={**self.alfa, "Content-Type": "application/json", "Content-Length": "9000000"}, content="{}").status_code)
        self.assertEqual(422, self.client.post(self.route, headers=self.alfa, json={"name": "Invalid", "provider_url": "http://not-used.invalid"}).status_code)

    def test_reads_original_sqlite_shape(self):
        with sqlite3.connect(self.database) as db:
            db.execute("CREATE TABLE assistants (id TEXT PRIMARY KEY, owner TEXT NOT NULL, config TEXT NOT NULL, key_hash TEXT)")
            db.execute("INSERT INTO assistants(id,owner,config) VALUES (?,?,?)", ("123", "workspace-alfa", '{"name":"Original"}'))
        self.assertEqual([{"id": "123", "name": "Original"}], self.client.get(self.route, headers=self.alfa).json())
        self.new(self.alfa, "Alpha", "blue")


if __name__ == "__main__":
    unittest.main()
