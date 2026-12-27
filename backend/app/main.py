from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from .api import (
    algorithm,
    contact,
    downloads,
    jobs,
    perturbations,
    project_reads,
    projects,
    pseudotime,
    results,
    uploads,
)
from .services.project_lifecycle import lifespan

app = FastAPI(lifespan=lifespan)

# Level 9, the default, costs several times more CPU for about 1% less data.
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=5)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(algorithm.router)
app.include_router(algorithm.router, prefix="/api")
app.include_router(contact.router)
app.include_router(downloads.router)
app.include_router(jobs.router)
app.include_router(perturbations.router)
app.include_router(projects.router)
app.include_router(project_reads.router)
app.include_router(pseudotime.router)
app.include_router(results.router)
app.include_router(uploads.router)
