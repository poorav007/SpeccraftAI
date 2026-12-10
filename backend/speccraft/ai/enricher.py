"""Production-safe AI Documentation Assistant for SpecCraft AI.

Supports:
- Local / Air-Gapped OpenAI-compatible or Ollama servers via AI_BASE_URL / BYOK
- Google Gemini native JSON mode via AI_API_KEY / GEMINI_API_KEY / BYOK
- OpenAI JSON mode via BYOK / AI_PROVIDER=openai
- Deterministic OfflineFallbackEnricher when unconfigured or on any error

Pure AST facts (path, method, parameter names, types) are strictly immutable
and never altered by ordinary AI documentation suggestions.
"""

from __future__ import annotations

import ipaddress
import json
import os
import re
from typing import Any, Dict, List, Literal, Optional, Tuple, Type, TypeVar
from urllib.parse import urlparse

import httpx
from pydantic import BaseModel, Field, ValidationError

from speccraft.ai.prompts import (
    build_assistant_query_prompt,
    build_diff_summary_prompt,
    build_endpoint_docs_prompt,
    build_schema_field_prompt,
)

ProviderMode = Literal["gemini", "openai", "local", "offline"]
TModel = TypeVar("TModel", bound=BaseModel)

DEFAULT_TIMEOUT_SECONDS = 12.0
MAX_DIFF_CHANGES_FOR_LLM = 50
MAX_DIFF_CONTEXT_CHARS = 16000
MAX_MOBILE_CARDS = 50
ALLOWED_PATCH_FIELDS = {"summary", "description", "tags", "examples"}
_UNSAFE_KEYS = {"__proto__", "constructor", "prototype"}


def validate_local_ai_url(raw_url: str) -> str:
    """Validate an Ollama / local OpenAI-compatible URL safely."""
    url = str(raw_url or "").strip()
    if not url:
        return ""
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise ValueError("Local AI URL must use http:// or https://.")
    if parsed.username or parsed.password:
        raise ValueError("Local AI URL must not embed credentials.")
    host = (parsed.hostname or "").lower()
    if not host:
        raise ValueError("Local AI URL must specify a hostname.")
    if host == "169.254.169.254" or host.endswith(".internal"):
        raise ValueError("Cloud metadata hosts are not allowed.")
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_link_local:
            raise ValueError("Link-local metadata addresses are not allowed.")
    except ValueError as err:
        if "not allowed" in str(err):
            raise
    return url


class EnrichedEndpointProposal(BaseModel):
    """Proposed documentation metadata for a single API endpoint."""

    summary: str
    description: str
    suggested_tags: List[str] = Field(default_factory=list)
    provider: ProviderMode = "offline"
    ast_facts_locked: bool = True


class SchemaFieldExplanation(BaseModel):
    """Plain-language explanation and example for a parameter or schema attribute."""

    field_name: str
    explanation: str
    example: Any
    provider: ProviderMode = "offline"


class DiffChangeCard(BaseModel):
    """Mobile-ready swipe review card derived deterministically from DiffChangeRecord."""

    endpoint: str
    severity: Literal["breaking", "non_breaking", "potentially_breaking", "documentation_only", "unknown"]
    one_line_impact: str
    before: str
    after: str


class DiffSummaryProposal(BaseModel):
    """Executive diff summary plus mobile-ready cards array."""

    executive_summary: str
    risk_level: Literal["low", "medium", "high"]
    migration_steps: List[str] = Field(default_factory=list)
    cards: List[DiffChangeCard] = Field(default_factory=list)
    truncated: bool = False
    provider: ProviderMode = "offline"


class AssistantEvidenceItem(BaseModel):
    sourceId: str = Field(..., min_length=1, max_length=200)
    description: str = Field(..., min_length=1, max_length=500)


class AssistantPatchEdit(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    field: Literal["summary", "description", "tags", "examples"]
    before: Any = ""
    after: Any
    evidenceIds: List[str] = Field(default_factory=list)


class AssistantPatch(BaseModel):
    baseRevision: int = 0
    targetType: Literal["endpoint", "spec_operation"] = "endpoint"
    method: str = Field(..., min_length=1, max_length=16)
    path: str = Field(..., min_length=1, max_length=300)
    explanation: str = Field(..., min_length=1, max_length=1000)
    edits: List[AssistantPatchEdit] = Field(default_factory=list)


class AssistantResponse(BaseModel):
    """Validated structured response returned by POST /api/ai/assistant."""

    kind: Literal["answer", "patch"] = "answer"
    message: str
    evidence: List[AssistantEvidenceItem] = Field(default_factory=list)
    suggestions: List[str] = Field(default_factory=list)
    limitations: List[str] = Field(default_factory=list)
    patch: Optional[AssistantPatch] = None
    provider: ProviderMode = "offline"
    used_fallback: bool = False
    fallback_reason: Optional[str] = None


class _LLMEndpointJSON(BaseModel):
    summary: str = Field(..., min_length=1, max_length=140)
    description: str = Field(..., min_length=1, max_length=1500)
    suggested_tags: List[str] = Field(default_factory=list)


class _LLMFieldJSON(BaseModel):
    explanation: str = Field(..., min_length=1, max_length=800)
    example: Any = None


class _LLMDiffJSON(BaseModel):
    executive_summary: str = Field(..., min_length=1, max_length=1500)
    risk_level: Literal["low", "medium", "high"] = "low"
    migration_steps: List[str] = Field(default_factory=list)
    card_impacts: List[str] = Field(default_factory=list)


class _LLMAssistantJSON(BaseModel):
    kind: Literal["answer", "patch"] = "answer"
    message: str = Field(..., min_length=1, max_length=4000)
    evidence: List[AssistantEvidenceItem] = Field(default_factory=list)
    suggestions: List[str] = Field(default_factory=list)
    limitations: List[str] = Field(default_factory=list)
    patch: Optional[AssistantPatch] = None


def _strip_json_fences(raw_text: str) -> str:
    """Remove optional markdown ```json fences emitted by local models."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def _humanize_identifier(name: str) -> str:
    """Turn snake_case / camelCase / path segments into readable words."""
    spaced = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", name or "")
    spaced = spaced.replace("_", " ").replace("-", " ").strip()
    return spaced or "resource"


def _format_value_preview(val: Any) -> str:
    """Format a compact deterministic string for before/after card slots."""
    if val is None or val == "":
        return "none"
    if isinstance(val, (dict, list)):
        text = json.dumps(val, ensure_ascii=False)
        return text if len(text) <= 140 else f"{text[:137]}..."
    text = str(val)
    return text if len(text) <= 140 else f"{text[:137]}..."


def _extract_before_after(change: Dict[str, Any]) -> Tuple[str, str]:
    """Derive deterministic before/after strings from DiffChangeRecord variants."""
    if "old_value" in change or "new_value" in change:
        return (
            _format_value_preview(change.get("old_value")),
            _format_value_preview(change.get("new_value")),
        )

    details = change.get("details") or {}
    if isinstance(details, dict):
        if "previous" in details and "current" in details:
            return _format_value_preview(details["previous"]), _format_value_preview(details["current"])
        if "old" in details or "new" in details:
            return (
                _format_value_preview(details.get("old")),
                _format_value_preview(details.get("new")),
            )
        if "old_type" in details or "new_type" in details:
            return (
                _format_value_preview(details.get("old_type")),
                _format_value_preview(details.get("new_type")),
            )
        if "old_required" in details or "new_required" in details:
            return (
                f"required={details.get('old_required')}",
                f"required={details.get('new_required')}",
            )

    change_type = str(change.get("change_type") or "")
    if "added" in change_type:
        return "not present", _format_value_preview(change.get("location") or "added")
    if "removed" in change_type:
        return _format_value_preview(change.get("location") or "present"), "removed"
    return "previous spec", "updated spec"


def _cap_diff_changes(
    changes: List[Dict[str, Any]],
) -> Tuple[List[Dict[str, Any]], bool]:
    """Prioritize breaking changes and cap diff items & serialized size for LLM safety."""
    prioritized = sorted(
        changes,
        key=lambda c: (0 if c.get("is_breaking") else 1, str(c.get("path", ""))),
    )

    capped: List[Dict[str, Any]] = []
    running_chars = 0
    truncated = len(prioritized) > MAX_DIFF_CHANGES_FOR_LLM

    for item in prioritized[:MAX_DIFF_CHANGES_FOR_LLM]:
        serialized_len = len(json.dumps(item, default=str))
        if capped and (running_chars + serialized_len) > MAX_DIFF_CONTEXT_CHARS:
            truncated = True
            break
        capped.append(item)
        running_chars += serialized_len

    return capped, truncated


def _sanitize_assistant_patch(
    patch: Optional[AssistantPatch],
    context_payload: Dict[str, Any],
) -> Optional[AssistantPatch]:
    """Ensure proposed patch targets known endpoint/revision and uses only safe doc fields."""
    if not patch or not patch.edits:
        return None
    selected = context_payload.get("selected_endpoint") or {}
    expected_path = str(selected.get("path") or patch.path or "").strip()
    expected_method = str(selected.get("method") or patch.method or "").lower().strip()
    if not expected_path or not expected_method:
        return None
    if patch.path != expected_path or patch.method.lower() != expected_method:
        return None

    safe_edits: List[AssistantPatchEdit] = []
    for edit in patch.edits:
        if edit.field not in ALLOWED_PATCH_FIELDS:
            continue
        if any(bad in str(edit.id) for bad in _UNSAFE_KEYS):
            continue
        if edit.field == "tags" and not (
            isinstance(edit.after, list) and all(isinstance(t, str) for t in edit.after)
        ):
            continue
        if edit.field in ("summary", "description") and not isinstance(edit.after, str):
            continue
        safe_edits.append(edit)

    if not safe_edits:
        return None

    return AssistantPatch(
        baseRevision=int(context_payload.get("base_spec_revision") or patch.baseRevision or 0),
        targetType=patch.targetType,
        method=expected_method,
        path=expected_path,
        explanation=patch.explanation,
        edits=safe_edits,
    )


class OfflineFallbackEnricher:
    """Deterministic heuristic documentation generator (zero external calls)."""

    def enrich_endpoint_docs(self, endpoint_data: Dict[str, Any]) -> EnrichedEndpointProposal:
        method = str(endpoint_data.get("method") or "get").upper()
        path = str(endpoint_data.get("path") or "/")
        op_id = str(endpoint_data.get("operation_id") or "")
        existing_desc = str(endpoint_data.get("description") or "").strip()
        existing_summary = str(endpoint_data.get("summary") or "").strip()
        existing_tags = [str(t) for t in (endpoint_data.get("tags") or []) if t]

        segments = [s for s in path.strip("/").split("/") if s and not s.startswith("{")]
        resource = _humanize_identifier(segments[-1] if segments else "root")

        action_verb = {
            "GET": "Retrieve" if "{" in path else "List",
            "POST": "Create",
            "PUT": "Replace",
            "PATCH": "Update",
            "DELETE": "Delete",
        }.get(method, "Handle")

        summary = existing_summary or (
            _humanize_identifier(op_id).title() if op_id else f"{action_verb} {resource}"
        )
        summary = summary[:60]

        params = endpoint_data.get("parameters") or []
        param_names = [str(p.get("name")) for p in params if p.get("name")]
        param_clause = (
            f" Accepts parameters: {', '.join(param_names)}."
            if param_names
            else ""
        )
        body_clause = (
            " Expects a validated JSON request payload."
            if endpoint_data.get("request_body")
            else ""
        )

        description = existing_desc or (
            f"{action_verb} `{path}` via `{method}`.{param_clause}{body_clause}"
        )

        suggested_tags = existing_tags or ([segments[0]] if segments else ["general"])

        return EnrichedEndpointProposal(
            summary=summary,
            description=description,
            suggested_tags=suggested_tags,
            provider="offline",
            ast_facts_locked=True,
        )

    def explain_schema_field(self, field_data: Dict[str, Any]) -> SchemaFieldExplanation:
        field_name = str(field_data.get("field_name") or "field")
        field_type = str(field_data.get("field_type") or "string").lower()
        location = str(field_data.get("location") or "body")
        required = bool(field_data.get("required", False))
        existing_desc = str(field_data.get("existing_description") or "").strip()

        readable = _humanize_identifier(field_name)
        req_text = "Required" if required else "Optional"
        explanation = existing_desc or (
            f"{req_text} {location} field representing the {readable} ({field_type})."
        )

        example: Any = f"sample_{field_name}"
        if "int" in field_type:
            example = 1
        elif "float" in field_type or "number" in field_type:
            example = 19.99
        elif "bool" in field_type:
            example = True
        elif "list" in field_type or "array" in field_type:
            example = ["example_item"]
        elif "email" in field_name.lower():
            example = "user@example.com"

        return SchemaFieldExplanation(
            field_name=field_name,
            explanation=explanation,
            example=example,
            provider="offline",
        )

    def summarize_diff(
        self,
        summary_stats: Dict[str, Any],
        capped_changes: List[Dict[str, Any]],
        truncated: bool,
    ) -> DiffSummaryProposal:
        total = int(summary_stats.get("total_changes", len(capped_changes)))
        breaking = int(
            summary_stats.get(
                "breaking_changes",
                sum(1 for c in capped_changes if c.get("is_breaking")),
            )
        )
        non_breaking = max(0, total - breaking)

        if breaking > 0:
            risk_level: Literal["low", "medium", "high"] = "high" if breaking >= 3 else "medium"
            exec_summary = (
                f"Detected {total} API changes including {breaking} breaking change(s) "
                f"and {non_breaking} other update(s). Consumer coordination is required."
            )
            migration_steps = [
                f"Review breaking change on {c.get('method', '').upper()} {c.get('path', '/')}: "
                f"{c.get('description', '')}"
                for c in capped_changes
                if c.get("is_breaking")
            ][:5]
        elif total > 0:
            risk_level = "low"
            exec_summary = (
                f"Detected {total} change(s) with no confirmed breaking classification. Inspect coverage and uncertainty."
            )
            migration_steps = ["No breaking client updates required; regenerate SDKs if desired."]
        else:
            risk_level = "low"
            exec_summary = "No specification differences detected between baseline and target."
            migration_steps = []

        cards = _build_deterministic_cards(capped_changes, card_impacts=None)
        return DiffSummaryProposal(
            executive_summary=exec_summary,
            risk_level=risk_level,
            migration_steps=migration_steps,
            cards=cards,
            truncated=truncated,
            provider="offline",
        )

    def answer_assistant_query(
        self,
        context_payload: Dict[str, Any],
        fallback_reason: Optional[str] = None,
    ) -> AssistantResponse:
        """Deterministic offline/grounded assistant answer with optional documentation patch."""
        prompt = str(context_payload.get("prompt") or "").strip()
        q = prompt.lower()
        screen = str(context_payload.get("screen") or "import")
        selected = context_payload.get("selected_endpoint")
        diagnostics = list(context_payload.get("diagnostics") or [])
        val_errors = list(context_payload.get("validation_errors") or [])
        diff_changes = list(context_payload.get("diff_changes") or [])
        quality_issues = list(context_payload.get("quality_issues") or [])
        source_evidence = list(context_payload.get("source_evidence") or [])
        base_rev = int(context_payload.get("base_spec_revision") or 0)

        evidence_items = [
            AssistantEvidenceItem(
                sourceId=str(item.get("sourceId") or "context"),
                description=str(item.get("description") or "Supplied workspace context"),
            )
            for item in source_evidence[:5]
            if item.get("sourceId")
        ]

        limitations = [
            "Running deterministic offline helper (no live LLM provider response used)."
        ]
        if fallback_reason:
            limitations.insert(0, fallback_reason)

        # If user asks to draft/patch/improve docs for a selected endpoint, propose a reviewable patch
        wants_patch = any(
            kw in q for kw in ("draft", "patch", "enrich", "improve doc", "write doc", "fix doc", "add summary", "add description")
        )
        if wants_patch and isinstance(selected, dict) and selected.get("path") and selected.get("method"):
            proposal = self.enrich_endpoint_docs(selected)
            edits: List[AssistantPatchEdit] = []
            ev_ids = [e.sourceId for e in evidence_items[:1]]
            if not str(selected.get("summary") or "").strip() or "summary" in q or "draft" in q:
                edits.append(
                    AssistantPatchEdit(
                        id="edit-summary",
                        field="summary",
                        before=selected.get("summary") or "",
                        after=proposal.summary,
                        evidenceIds=ev_ids,
                    )
                )
            if not str(selected.get("description") or "").strip() or "description" in q or "draft" in q:
                edits.append(
                    AssistantPatchEdit(
                        id="edit-description",
                        field="description",
                        before=selected.get("description") or "",
                        after=proposal.description,
                        evidenceIds=ev_ids,
                    )
                )
            if not (selected.get("tags") or []):
                edits.append(
                    AssistantPatchEdit(
                        id="edit-tags",
                        field="tags",
                        before=selected.get("tags") or [],
                        after=proposal.suggested_tags,
                        evidenceIds=ev_ids,
                    )
                )
            if edits:
                patch = AssistantPatch(
                    baseRevision=base_rev,
                    targetType="endpoint",
                    method=str(selected.get("method")).lower(),
                    path=str(selected.get("path")),
                    explanation="Deterministic documentation draft grounded in extracted route parameters and path.",
                    edits=edits,
                )
                return AssistantResponse(
                    kind="patch",
                    message=(
                        f"Prepared {len(edits)} reviewable documentation edit(s) for "
                        f"{str(selected.get('method')).upper()} {selected.get('path')}."
                    ),
                    evidence=evidence_items,
                    suggestions=["Review each before/after diff below and approve or reject."],
                    limitations=limitations,
                    patch=patch,
                    provider="offline",
                    used_fallback=True,
                    fallback_reason=fallback_reason,
                )

        if "breaking" in q or (screen == "diff" and diff_changes):
            breaking = [c for c in diff_changes if c.get("is_breaking")]
            if not diff_changes:
                msg = "No comparison changes are currently loaded. Run a comparison in Change Review first."
            elif not breaking:
                msg = f"Scanned {len(diff_changes)} change(s) in the active diff; 0 breaking changes were detected."
            else:
                lines = [
                    f"- {str(c.get('method', '')).upper()} {c.get('path', '/')}: {c.get('description', '')}"
                    for c in breaking[:5]
                ]
                msg = f"Detected {len(breaking)} breaking change(s) out of {len(diff_changes)} total:\n" + "\n".join(lines)
            return AssistantResponse(
                kind="answer",
                message=msg,
                evidence=evidence_items,
                suggestions=["Inspect each breaking item in Change Review before releasing."],
                limitations=limitations,
                provider="offline",
                used_fallback=True,
                fallback_reason=fallback_reason,
            )

        if "error" in q or "validat" in q or (screen == "editor" and val_errors):
            if val_errors:
                lines = [
                    f"- [{e.get('code', 'ERR')}] {e.get('path', 'root')}: {e.get('message', '')}"
                    for e in val_errors[:5]
                ]
                msg = f"Found {len(val_errors)} validation error(s) in the current draft:\n" + "\n".join(lines)
            else:
                msg = "No OpenAPI schema validation errors are present in the supplied context."
            return AssistantResponse(
                kind="answer",
                message=msg,
                evidence=evidence_items,
                suggestions=["Use 'Go to line' in ValidationPanel to jump straight to each error."],
                limitations=limitations,
                provider="offline",
                used_fallback=True,
                fallback_reason=fallback_reason,
            )

        if "diagnostic" in q or "skip" in q or (screen == "import" and diagnostics):
            if diagnostics:
                lines = [
                    f"- [{d.get('code', 'DIAG')}] {d.get('file', 'source')}: {d.get('message', '')}"
                    for d in diagnostics[:5]
                ]
                msg = f"Parser reported {len(diagnostics)} diagnostic(s):\n" + "\n".join(lines)
            else:
                msg = "No parser diagnostics or skipped files were reported for the active import."
            return AssistantResponse(
                kind="answer",
                message=msg,
                evidence=evidence_items,
                limitations=limitations,
                provider="offline",
                used_fallback=True,
                fallback_reason=fallback_reason,
            )

        if "quality" in q or "undocumented" in q or quality_issues:
            if quality_issues:
                lines = [
                    f"- [{iss.get('severity', 'info')}] {iss.get('method', '').upper()} {iss.get('path', '')}: {iss.get('reason', '')}"
                    for iss in quality_issues[:6]
                ]
                msg = f"Found {len(quality_issues)} documentation completeness issue(s):\n" + "\n".join(lines)
            else:
                msg = "No documentation completeness issues were flagged in the supplied context."
            return AssistantResponse(
                kind="answer",
                message=msg,
                evidence=evidence_items,
                suggestions=["Ask me to 'draft documentation patch' for a selected endpoint."],
                limitations=limitations,
                provider="offline",
                used_fallback=True,
                fallback_reason=fallback_reason,
            )

        if isinstance(selected, dict) and selected.get("path"):
            method_up = str(selected.get("method") or "GET").upper()
            path = str(selected.get("path"))
            params = selected.get("parameters") or []
            param_str = ", ".join(f"{p.get('name')} ({p.get('in') or p.get('location') or 'query'})" for p in params) or "none"
            msg = (
                f"Endpoint {method_up} {path} "
                f"(operationId: {selected.get('operation_id') or 'unset'}):\n"
                f"- Summary: {selected.get('summary') or 'Not documented'}\n"
                f"- Parameters: {param_str}\n"
                f"- Request body: {'present' if selected.get('request_body') else 'none'}"
            )
            return AssistantResponse(
                kind="answer",
                message=msg,
                evidence=evidence_items,
                suggestions=["Ask me to 'draft documentation patch' to generate reviewable summary/description edits."],
                limitations=limitations,
                provider="offline",
                used_fallback=True,
                fallback_reason=fallback_reason,
            )

        overview = context_payload.get("project_summary") or {}
        ep_count = overview.get("endpoint_count", 0)
        schema_count = overview.get("schema_count", 0)
        msg = (
            f"Workspace summary ({screen} screen): {ep_count} endpoint(s), {schema_count} schema(s), "
            f"{len(diagnostics)} diagnostic(s), {len(quality_issues)} doc quality item(s)."
        )
        return AssistantResponse(
            kind="answer",
            message=msg,
            evidence=evidence_items,
            suggestions=["Select an endpoint in API Explorer or configure a provider in BYOK for free-form answers."],
            limitations=limitations,
            provider="offline",
            used_fallback=True,
            fallback_reason=fallback_reason,
        )


def _build_deterministic_cards(
    capped_changes: List[Dict[str, Any]],
    card_impacts: Optional[List[str]] = None,
) -> List[DiffChangeCard]:
    """Build mobile swipe cards with AST/diff-locked endpoint, severity, before, and after."""
    cards: List[DiffChangeCard] = []
    for idx, change in enumerate(capped_changes[:MAX_MOBILE_CARDS]):
        method = str(change.get("method") or "").upper()
        path = str(change.get("path") or "/")
        endpoint = f"{method} {path}".strip()
        severity = change.get("severity")
        if severity not in {"breaking", "non_breaking", "potentially_breaking", "documentation_only", "unknown"}:
            severity = "breaking" if change.get("is_breaking") else "unknown"
        before, after = _extract_before_after(change)

        ai_impact = ""
        if card_impacts and idx < len(card_impacts) and card_impacts[idx]:
            ai_impact = str(card_impacts[idx]).strip()
        one_line = ai_impact or str(change.get("description") or f"{severity} change on {endpoint}")

        cards.append(
            DiffChangeCard(
                endpoint=endpoint,
                severity=severity,
                one_line_impact=one_line,
                before=before,
                after=after,
            )
        )
    return cards


class AIEnricherService:
    """Production-safe AI enrichment orchestrator with Gemini, OpenAI, Local, and Offline modes."""

    def __init__(
        self,
        ai_base_url: Optional[str] = None,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
        ai_provider: Optional[str] = None,
        timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
        transport: Optional[httpx.AsyncBaseTransport] = None,
        explicit_provider_error: Optional[str] = None,
    ) -> None:
        self.ai_base_url = (
            ai_base_url if ai_base_url is not None else os.getenv("AI_BASE_URL", "")
        ).strip()
        self.api_key = (
            api_key
            if api_key is not None
            else (os.getenv("AI_API_KEY") or os.getenv("GEMINI_API_KEY") or "")
        ).strip()
        self.ai_provider_hint = (
            ai_provider if ai_provider is not None else os.getenv("AI_PROVIDER", "")
        ).strip().lower()
        self.model = (model if model is not None else os.getenv("AI_MODEL", "")).strip()
        self.timeout_seconds = timeout_seconds
        self.transport = transport
        self.explicit_provider_error = explicit_provider_error
        self._offline = OfflineFallbackEnricher()

    @property
    def active_provider(self) -> ProviderMode:
        """Select provider deterministically without silently switching an explicit BYOK choice."""
        if self.explicit_provider_error:
            return "offline"
        if self.ai_provider_hint in {"ollama", "local"}:
            return "local" if self.ai_base_url else "offline"
        if self.ai_provider_hint == "openai":
            return "openai" if self.api_key else "offline"
        if self.ai_provider_hint == "gemini":
            return "gemini" if self.api_key else "offline"
        if self.ai_base_url:
            return "local"
        if self.api_key:
            return "gemini"
        return "offline"

    def unconfigured_reason(self) -> Optional[str]:
        if self.explicit_provider_error:
            return self.explicit_provider_error
        if self.ai_provider_hint in {"gemini", "openai"} and not self.api_key:
            return f"Provider '{self.ai_provider_hint}' selected without an API key; configure a key in BYOK."
        if self.ai_provider_hint in {"ollama", "local"} and not self.ai_base_url:
            return "Local Ollama provider selected without a server URL; enter http://localhost:11434 in BYOK."
        if self.active_provider == "offline":
            return "No AI provider configured on server or BYOK session."
        return None

    async def enrich_endpoint_docs(
        self, endpoint_data: Dict[str, Any]
    ) -> EnrichedEndpointProposal:
        """Generate documentation proposal for an endpoint, falling back cleanly offline."""
        provider = self.active_provider
        if provider == "offline":
            return self._offline.enrich_endpoint_docs(endpoint_data)

        system_prompt, user_prompt = build_endpoint_docs_prompt(endpoint_data)
        parsed = await self._call_llm_json(provider, system_prompt, user_prompt, _LLMEndpointJSON)
        if parsed is None:
            return self._offline.enrich_endpoint_docs(endpoint_data)

        return EnrichedEndpointProposal(
            summary=parsed.summary,
            description=parsed.description,
            suggested_tags=parsed.suggested_tags or list(endpoint_data.get("tags") or []),
            provider=provider,
            ast_facts_locked=True,
        )

    async def explain_schema_field(
        self, field_data: Dict[str, Any]
    ) -> SchemaFieldExplanation:
        """Generate plain-language field explanation, falling back cleanly offline."""
        provider = self.active_provider
        if provider == "offline":
            return self._offline.explain_schema_field(field_data)

        system_prompt, user_prompt = build_schema_field_prompt(field_data)
        parsed = await self._call_llm_json(provider, system_prompt, user_prompt, _LLMFieldJSON)
        if parsed is None:
            return self._offline.explain_schema_field(field_data)

        return SchemaFieldExplanation(
            field_name=str(field_data.get("field_name") or "field"),
            explanation=parsed.explanation,
            example=parsed.example if parsed.example is not None else "sample_value",
            provider=provider,
        )

    async def summarize_diff(self, diff_report: Dict[str, Any]) -> DiffSummaryProposal:
        """Summarize spec diffs with capped context and mobile-ready cards array."""
        changes = list(diff_report.get("changes") or [])
        summary_stats = dict(diff_report.get("summary") or {})
        capped_changes, truncated = _cap_diff_changes(changes)

        provider = self.active_provider
        if provider == "offline" or not capped_changes:
            proposal = self._offline.summarize_diff(summary_stats, capped_changes, truncated)
            if provider != "offline" and not capped_changes:
                proposal.provider = provider
            return proposal

        system_prompt, user_prompt = build_diff_summary_prompt(
            summary_stats, capped_changes, truncated
        )
        parsed = await self._call_llm_json(provider, system_prompt, user_prompt, _LLMDiffJSON)
        if parsed is None:
            return self._offline.summarize_diff(summary_stats, capped_changes, truncated)

        cards = _build_deterministic_cards(capped_changes, card_impacts=parsed.card_impacts)
        return DiffSummaryProposal(
            executive_summary=parsed.executive_summary,
            risk_level=parsed.risk_level,
            migration_steps=parsed.migration_steps,
            cards=cards,
            truncated=truncated,
            provider=provider,
        )

    async def answer_assistant_query(
        self, context_payload: Dict[str, Any]
    ) -> AssistantResponse:
        """Answer a contextual developer query via configured provider or truthful offline helper."""
        provider = self.active_provider
        if provider == "offline":
            return self._offline.answer_assistant_query(
                context_payload, fallback_reason=self.unconfigured_reason()
            )

        system_prompt, user_prompt = build_assistant_query_prompt(context_payload)
        parsed = await self._call_llm_json(provider, system_prompt, user_prompt, _LLMAssistantJSON)
        if parsed is None:
            return self._offline.answer_assistant_query(
                context_payload,
                fallback_reason=f"Provider '{provider}' failed, timed out, or returned malformed structured JSON; fell back to deterministic helper.",
            )

        known_source_ids = {
            str(item.get("sourceId"))
            for item in (context_payload.get("source_evidence") or [])
            if isinstance(item, dict) and item.get("sourceId")
        }
        filtered_evidence = [
            ev for ev in parsed.evidence if not known_source_ids or ev.sourceId in known_source_ids
        ]

        safe_patch = None
        if parsed.kind == "patch" or parsed.patch is not None:
            safe_patch = _sanitize_assistant_patch(parsed.patch, context_payload)

        kind: Literal["answer", "patch"] = "patch" if safe_patch is not None else "answer"
        limitations = list(parsed.limitations)
        if parsed.kind == "patch" and safe_patch is None:
            limitations.append(
                "Proposed edit did not pass structured patch allowlist/target checks and was discarded."
            )

        return AssistantResponse(
            kind=kind,
            message=parsed.message,
            evidence=filtered_evidence,
            suggestions=parsed.suggestions[:5],
            limitations=limitations[:5],
            patch=safe_patch,
            provider=provider,
            used_fallback=False,
            fallback_reason=None,
        )

    async def _call_llm_json(
        self,
        provider: ProviderMode,
        system_prompt: str,
        user_prompt: str,
        schema_cls: Type[TModel],
    ) -> Optional[TModel]:
        """Call Gemini, OpenAI, or Local AI_BASE_URL using httpx.AsyncClient with safe JSON validation."""
        client_kwargs: Dict[str, Any] = {"timeout": self.timeout_seconds}
        if self.transport is not None:
            client_kwargs["transport"] = self.transport

        try:
            async with httpx.AsyncClient(**client_kwargs) as client:
                if provider == "local":
                    raw_content = await self._request_openai_compatible(
                        client, system_prompt, user_prompt
                    )
                elif provider == "openai":
                    raw_content = await self._request_openai_compatible(
                        client,
                        system_prompt,
                        user_prompt,
                        base_url_override="https://api.openai.com/v1",
                        default_model="gpt-4o-mini",
                    )
                else:
                    raw_content = await self._request_gemini(
                        client, system_prompt, user_prompt
                    )
            if not raw_content:
                return None
            payload = json.loads(_strip_json_fences(raw_content))
            return schema_cls.model_validate(payload)
        except (httpx.HTTPError, json.JSONDecodeError, ValidationError, KeyError, ValueError):
            return None

    async def _request_gemini(
        self,
        client: httpx.AsyncClient,
        system_prompt: str,
        user_prompt: str,
    ) -> str:
        model = self.model or "gemini-2.5-flash"
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:generateContent"
        )
        headers = {"x-goog-api-key": self.api_key, "Content-Type": "application/json"}
        body = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.2,
            },
        }
        resp = await client.post(url, headers=headers, json=body)
        resp.raise_for_status()
        data = resp.json()
        return str(data["candidates"][0]["content"]["parts"][0]["text"])

    async def _request_openai_compatible(
        self,
        client: httpx.AsyncClient,
        system_prompt: str,
        user_prompt: str,
        base_url_override: Optional[str] = None,
        default_model: str = "llama3.2",
    ) -> str:
        raw_base = (base_url_override or self.ai_base_url).rstrip("/")
        if raw_base.endswith("/chat/completions"):
            url = raw_base
        elif raw_base.endswith("/v1"):
            url = f"{raw_base}/chat/completions"
        elif base_url_override is None and raw_base:
            # Ollama base URL (e.g. http://localhost:11434 -> /v1/chat/completions)
            url = f"{raw_base}/v1/chat/completions"
        else:
            url = f"{raw_base}/chat/completions"

        headers: Dict[str, str] = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"

        body: Dict[str, Any] = {
            "model": self.model or default_model,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        resp = await client.post(url, headers=headers, json=body)
        resp.raise_for_status()
        data = resp.json()
        return str(data["choices"][0]["message"]["content"])


def get_enricher_service() -> AIEnricherService:
    """Create a fresh environment-configured AIEnricherService instance."""
    return AIEnricherService()
