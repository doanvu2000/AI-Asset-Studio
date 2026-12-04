from __future__ import annotations

import asyncio
import time
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Request
from starlette.responses import Response

from studio_core.api.audit import _project_of, _report_path
from studio_core.api.auth import require_token
from studio_core.api.errors import ApiError, OrjsonResponse
from studio_core.contracts import VersionStatus
from studio_core.store import pack as pk

router = APIRouter(prefix="/api/next-actions", dependencies=[Depends(require_token)])
MAX_APPROVED = 5000
AUDIT_STALE_S = 7 * 86400


def _audit_age(request: Request, folder: str) -> tuple[str, float | None] | None:
    try:
        project = _project_of(folder)
    except (ApiError, OSError):
        return None
    try:
        return project, _report_path(request, project).stat().st_mtime
    except OSError:
        return project, None


@router.get("")
async def next_actions(request: Request) -> Response:
    repo = request.app.state.repo
    data_dir = Path(request.app.state.settings.data_dir)
    unpacked: list[dict[str, Any]] = []
    audits: list[dict[str, Any]] = []
    now = time.time()
    for p in await repo.list_projects(archived=False):
        approved = await repo.list_versions(project_id=p.id, status=VersionStatus.APPROVED, limit=MAX_APPROVED)
        if approved:
            history = await asyncio.to_thread(pk.load_history, data_dir, p.id)
            last_pack = max((float(h.get("created_at") or 0) for h in history), default=0.0)
            newest = max(v.created_at for v in approved)
            if newest > last_pack:
                unpacked.append({"project_id": p.id, "name": p.name, "approved": len(approved),
                                 "last_pack_at": last_pack or None, "newest_approved_at": newest})
        folder = p.auto_export_dir.strip()
        if folder:
            seen = await asyncio.to_thread(_audit_age, request, folder)
            if seen is not None and (seen[1] is None or now - seen[1] > AUDIT_STALE_S):
                audits.append({"project_id": p.id, "name": p.name, "folder": folder, "last_audit_at": seen[1]})
    return OrjsonResponse({"generated_at": now, "unpacked": unpacked, "stale_audits": audits})
