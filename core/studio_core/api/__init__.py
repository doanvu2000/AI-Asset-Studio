from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from studio_core.api import diagnostics, projects, routes, tools, ws
from studio_core.api import stats
from studio_core.api import qa
from studio_core.api import setup
from studio_core.api import manifest
from studio_core.api import engine_preview
from studio_core.api import project_qa
from studio_core.api import project_style
from studio_core.api import style_bible
from studio_core.api import similar
from studio_core.api import pack
from studio_core.api import atlas
from studio_core.api import hitfx
from studio_core.api import restyle
from studio_core.api import region_edit
from studio_core.api import audit
from studio_core.api import next_actions
from studio_core.api import agent
from studio_core.api import flows
from studio_core.api import gdd
from studio_core.api import gpu
from studio_core.api import library
from studio_core.api import run_presets
from studio_core.api import hardware as hardware_api
from studio_core.api.auth import OriginCheckMiddleware
from studio_core.api.errors import ApiError, OrjsonResponse, install_error_handlers


def mount_api(app: FastAPI, allowed_origins: list[str]) -> None:
    install_error_handlers(app)
    app.include_router(routes.public)
    app.include_router(run_presets.router)
    app.include_router(routes.api)
    app.include_router(routes.blob_api)
    app.include_router(tools.router)
    app.include_router(projects.router)
    app.include_router(manifest.router)
    app.include_router(engine_preview.router)
    app.include_router(project_qa.router)
    app.include_router(style_bible.router)
    app.include_router(project_style.router)
    app.include_router(similar.router)
    app.include_router(pack.router)
    app.include_router(atlas.router)
    app.include_router(hitfx.router)
    app.include_router(restyle.router)
    app.include_router(region_edit.router)
    app.include_router(audit.router)
    app.include_router(next_actions.router)
    app.include_router(agent.router)
    app.include_router(flows.router)
    app.include_router(gdd.router)
    app.include_router(gpu.router)
    app.include_router(library.router)
    app.include_router(hardware_api.router)
    app.include_router(diagnostics.router)
    app.include_router(stats.router)
    app.include_router(qa.router)
    app.include_router(qa.scans)
    app.include_router(setup.router)
    app.include_router(ws.router)
    app.add_middleware(CORSMiddleware, allow_origins=allowed_origins, allow_methods=["*"],
                       allow_headers=["*"], max_age=600)
    app.add_middleware(OriginCheckMiddleware, allowed_origins=allowed_origins)


__all__ = ["ApiError", "OrjsonResponse", "mount_api"]
