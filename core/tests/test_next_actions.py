import os
import time
from pathlib import Path

import httpx

from studio_core.api.next_actions import AUDIT_STALE_S
from studio_core.contracts import ProjectRow, VersionRow, VersionStatus
from studio_core.store import pack as pk
from test_api_basic import AUTH, StubEngine, TOKEN, _png, _settings
from test_audit import _unity


async def _app(tmp_path: Path):
    from studio_core.app import build_app

    return build_app(_settings(tmp_path / "data"), TOKEN, engine=StubEngine(), load_plugins=False)


async def _get(app) -> dict:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        assert (await c.get("/api/next-actions")).status_code == 401
        r = await c.get("/api/next-actions", headers=AUTH)
        assert r.status_code == 200
        return r.json()


async def test_empty_core_has_nothing_to_do(tmp_path: Path):
    app = await _app(tmp_path)
    async with app.router.lifespan_context(app):
        doc = await _get(app)
    assert doc["unpacked"] == [] and doc["stale_audits"] == []


async def test_unpacked_approved_assets_until_a_newer_pack_exists(tmp_path: Path):
    app = await _app(tmp_path)
    async with app.router.lifespan_context(app):
        repo = app.state.repo
        now = time.time()
        await repo.create_project(ProjectRow(id="p1", name="Rừng", created_at=now, updated_at=now))
        await repo.create_project(ProjectRow(id="p2", name="Trống", created_at=now, updated_at=now))
        ref = await app.state.blobs.put_bytes(_png(), name="a.png", mime="image/png")
        await repo.add_version(VersionRow(id="v1", project_id="p1", asset_name="hero", run_id="r1", step_id="s1",
                                          blob=ref, status=VersionStatus.APPROVED, created_at=now - 100))
        await repo.add_version(VersionRow(id="v2", project_id="p1", asset_name="draft", run_id="r1", step_id="s2",
                                          blob=ref, status=VersionStatus.DRAFT, created_at=now))
        doc = await _get(app)
        assert [u["project_id"] for u in doc["unpacked"]] == ["p1"]
        assert doc["unpacked"][0]["approved"] == 1 and doc["unpacked"][0]["last_pack_at"] is None

        pk.save_history(Path(app.state.settings.data_dir), "p1", [{"version": "1.0.0", "created_at": now - 10}])
        assert (await _get(app))["unpacked"] == []

        await repo.add_version(VersionRow(id="v3", project_id="p1", asset_name="more", run_id="r1", step_id="s3",
                                          blob=ref, status=VersionStatus.APPROVED, created_at=now))
        assert (await _get(app))["unpacked"][0]["approved"] == 2


async def test_audit_is_due_when_never_run_or_older_than_a_week(tmp_path: Path):
    app = await _app(tmp_path)
    game = _unity(tmp_path)
    async with app.router.lifespan_context(app):
        repo = app.state.repo
        now = time.time()
        await repo.create_project(ProjectRow(id="p1", name="Game", created_at=now, updated_at=now,
                                             auto_export_dir=str(game / "Assets")))
        await repo.create_project(ProjectRow(id="p2", name="NoDir", created_at=now, updated_at=now))
        await repo.create_project(ProjectRow(id="p3", name="Gone", created_at=now, updated_at=now,
                                             auto_export_dir=str(tmp_path / "missing")))
        await repo.create_project(ProjectRow(id="p4", name="Plain", created_at=now, updated_at=now,
                                             auto_export_dir=str(tmp_path)))
        doc = await _get(app)
        assert [a["project_id"] for a in doc["stale_audits"]] == ["p1"]
        assert doc["stale_audits"][0]["last_audit_at"] is None

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
            r = await c.post("/api/audit", json={"path": str(game / "Assets"), "duplicates": False}, headers=AUTH)
            assert r.status_code == 200
        assert (await _get(app))["stale_audits"] == []

        for f in (Path(app.state.settings.data_dir) / "audit").glob("report_*.json"):
            old = now - AUDIT_STALE_S - 60
            os.utime(f, (old, old))
        doc = await _get(app)
        assert [a["project_id"] for a in doc["stale_audits"]] == ["p1"]
        assert doc["stale_audits"][0]["last_audit_at"] < now - AUDIT_STALE_S
