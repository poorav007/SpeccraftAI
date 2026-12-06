"""AI Documentation Assistant package for SpecCraft AI."""

from speccraft.ai.enricher import (
    AIEnricherService,
    AssistantEvidenceItem,
    AssistantPatch,
    AssistantPatchEdit,
    AssistantResponse,
    DiffChangeCard,
    DiffSummaryProposal,
    EnrichedEndpointProposal,
    OfflineFallbackEnricher,
    SchemaFieldExplanation,
    get_enricher_service,
    validate_local_ai_url,
)

__all__ = [
    "AIEnricherService",
    "AssistantEvidenceItem",
    "AssistantPatch",
    "AssistantPatchEdit",
    "AssistantResponse",
    "DiffChangeCard",
    "DiffSummaryProposal",
    "EnrichedEndpointProposal",
    "OfflineFallbackEnricher",
    "SchemaFieldExplanation",
    "get_enricher_service",
    "validate_local_ai_url",
]
