from gateway.core.config import GatewayConfig
from gateway.services.model_catalog_service import (
    ModelCatalogEntry,
    background_catalog_enabled,
    cached_models_dev_catalog,
    load_models_dev_catalog,
)
from gateway.types.models_dev import ModelsDevCatalog


async def load_catalog_metadata(config: GatewayConfig, *, cached_only: bool = False) -> ModelsDevCatalog | None:
    if cached_only:
        return cached_models_dev_catalog()
    return await load_models_dev_catalog(config, serve_stale=background_catalog_enabled(config))


def metadata_entry(catalog: ModelsDevCatalog | None, provider_type: str, model_id: str) -> ModelCatalogEntry | None:
    """Looked up directly rather than through ``build_metadata_map``, so an organization's key,
    which is not a ``providers:`` instance, is enriched too.
    """
    if catalog is None:
        return None
    model = catalog.model_for(provider_type, model_id)
    return None if model is None else ModelCatalogEntry.from_model(model)


def catalog_provider_type(config: GatewayConfig, instance: str) -> str:
    """The any-llm implementation behind ``instance``, a configured instance or a hosted provider.

    A hosted provider's name need not be its implementation's: the otari.ai
    provider Connect adds is ``otari-ai``, served by ``otari``. Any other name
    is returned as it is, as ``provider_instance_type`` returns it.
    """
    if instance in config.providers:
        return config.provider_instance_type(instance)
    # Imported here: the providers package imports this one.
    from gateway.services.providers import hosted_implementation  # noqa: PLC0415

    return hosted_implementation(instance) or instance
