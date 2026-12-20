from collections.abc import Callable
from typing import Annotated

from fastapi import Depends

from gateway.api.deps._base import HeavyUsageReadsDep, get_unit_of_work
from gateway.api.deps.api_keys import get_api_key_service
from gateway.api.deps.organizations import get_user_access
from gateway.core.unit_of_work import UnitOfWork
from gateway.models.usage import UsageLog
from gateway.ports.telemetry_storage_port import TelemetryStoragePort
from gateway.repositories.usage_and_telemetry import (
    TaskBudgetRepository,
    TaskContextRepository,
    UsageLogRepository,
    new_usage_row,
)
from gateway.services.usage_and_telemetry import (
    HeavyUsageReads,
    TelemetryRetentionService,
    UsageRollupService,
    UsageService,
)


def get_usage_service(
    uow: Annotated[UnitOfWork, Depends(get_unit_of_work)], heavy_reads: HeavyUsageReadsDep
) -> UsageService:
    return UsageService(
        uow,
        UsageLogRepository(uow),
        TaskContextRepository(uow),
        TaskBudgetRepository(uow),
        keys=get_api_key_service(uow),
        users=get_user_access(uow),
        heavy_reads=heavy_reads,
    )


UsageServiceDep = Annotated[UsageService, Depends(get_usage_service)]


def build_usage_service(uow: UnitOfWork) -> UsageService:
    """For background work and other domains, which run no heavy read and so take no turn at the worker's gate."""
    return get_usage_service(uow, HeavyUsageReads(1))


def build_usage_rollup_service(uow: UnitOfWork) -> UsageRollupService:
    """Build the usage rollup refresh for one worker pass."""
    return UsageRollupService(uow, UsageLogRepository(uow))


def build_telemetry_retention_service(uow: UnitOfWork, storage: TelemetryStoragePort) -> TelemetryRetentionService:
    """Build the telemetry retention sweep for one worker pass."""
    return TelemetryRetentionService(uow, UsageLogRepository(uow), storage)


def get_usage_row_builder() -> Callable[..., UsageLog]:
    return new_usage_row


UsageRowBuilderDep = Annotated[Callable[..., UsageLog], Depends(get_usage_row_builder)]
