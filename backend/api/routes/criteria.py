from __future__ import annotations

from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from backend.api.deps import get_db_path
from backend.api.schemas import (
    CreateCriterionPayload,
    CriteriaListResponse,
    CriterionResponse,
    UpdateCriterionPayload,
)
from backend.infrastructure.db.uow import SqliteUnitOfWork

router = APIRouter(prefix="/api/criteria", tags=["criteria"])


@router.get("", response_model=CriteriaListResponse)
def list_criteria(
    db_path: Annotated[Path, Depends(get_db_path)],
    kind: str | None = None,
    include_inactive: bool = False,
) -> CriteriaListResponse:
    try:
        with SqliteUnitOfWork(db_path) as uow:
            return CriteriaListResponse(
                criteria=uow.journal.get_review_criteria(
                    kind=kind, include_inactive=include_inactive
                )
            )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("", response_model=CriterionResponse)
def create_criterion(
    payload: CreateCriterionPayload,
    db_path: Annotated[Path, Depends(get_db_path)],
) -> CriterionResponse:
    try:
        with SqliteUnitOfWork(db_path) as uow:
            criterion = uow.journal.create_review_criterion(
                kind=payload.kind,
                name=payload.name,
                description=payload.description,
                sort_order=payload.sort_order,
            )
        return CriterionResponse(status="ok", criterion=criterion)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.patch("/{criterion_id}", response_model=CriterionResponse)
def update_criterion(
    criterion_id: int,
    payload: UpdateCriterionPayload,
    db_path: Annotated[Path, Depends(get_db_path)],
) -> CriterionResponse:
    try:
        with SqliteUnitOfWork(db_path) as uow:
            criterion = uow.journal.update_review_criterion(
                criterion_id=criterion_id,
                name=payload.name,
                description=payload.description,
                sort_order=payload.sort_order,
            )
        return CriterionResponse(status="ok", criterion=criterion)
    except ValueError as exc:
        status = 404 if "not found" in str(exc).lower() else 400
        raise HTTPException(status_code=status, detail=str(exc)) from exc


@router.delete("/{criterion_id}")
def delete_criterion(
    criterion_id: int,
    db_path: Annotated[Path, Depends(get_db_path)],
) -> dict[str, object]:
    try:
        with SqliteUnitOfWork(db_path) as uow:
            result = uow.journal.delete_review_criterion(criterion_id=criterion_id)
        return {"status": "ok", **result}
    except ValueError as exc:
        status = 404 if "not found" in str(exc).lower() else 400
        raise HTTPException(status_code=status, detail=str(exc)) from exc
