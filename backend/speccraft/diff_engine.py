"""Specification Diff Engine for SpecCraft AI.

Compares two OpenAPI 3.0 specification documents (Baseline S1 vs Target S2),
identifies added, removed, and modified endpoints, parameters, request/response
schemas, enums, authentication requirements, and documentation changes, and
deterministically classifies each change.
"""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Set, Tuple, Union
import yaml

from speccraft.models import (
    ChangeSeverity,
    ChangeType,
    DiffChangeRecord,
    DiffReport,
    DiffSummary,
)


def _resolve_schema(
    schema: Any,
    root_spec: Dict[str, Any],
    seen: Optional[Set[str]] = None,
) -> Tuple[Dict[str, Any], Optional[str]]:
    """Resolve local `#/components/schemas/...` refs and detect unsupported external/polymorphic schemas."""
    if not isinstance(schema, dict):
        return {}, None
    seen_refs = set(seen or set())
    ref = schema.get("$ref")
    if isinstance(ref, str):
        if ref.startswith("#/components/schemas/"):
            name = ref.split("/")[-1]
            if name in seen_refs:
                return {}, f"Recursive $ref '{ref}' cannot be expanded deterministically."
            seen_refs.add(name)
            target = ((root_spec.get("components") or {}).get("schemas") or {}).get(name)
            if isinstance(target, dict):
                return _resolve_schema(target, root_spec, seen_refs)
            return {}, f"Unresolved schema reference '{ref}'."
        return {}, f"External or non-component $ref '{ref}' is outside local schema diff coverage."

    for poly_key in ("allOf", "oneOf", "anyOf"):
        if poly_key in schema:
            return schema, f"Schema uses '{poly_key}' composition; nested rules may require manual review."
    return schema, None


def _extract_json_schema(op_section: Any, root_spec: Dict[str, Any]) -> Tuple[Dict[str, Any], Optional[str]]:
    if not isinstance(op_section, dict):
        return {}, None
    content = op_section.get("content")
    if not isinstance(content, dict):
        return {}, None
    media = content.get("application/json") or next(iter(content.values()), None)
    if not isinstance(media, dict):
        return {}, None
    return _resolve_schema(media.get("schema"), root_spec)


class SpecDiffEngine:
    """Deterministic comparison engine for OpenAPI 3.0 specifications."""

    @staticmethod
    def _parse_spec_input(spec_input: Union[Dict[str, Any], str]) -> Dict[str, Any]:
        """Normalize spec input into a clean Python dictionary."""
        if isinstance(spec_input, dict):
            return spec_input

        if isinstance(spec_input, str):
            text = spec_input.strip()
            if text.startswith("{") or text.startswith("["):
                try:
                    return json.loads(text)
                except json.JSONDecodeError:
                    pass
            try:
                parsed = yaml.safe_load(text)
                if isinstance(parsed, dict):
                    return parsed
            except Exception:
                pass

        raise ValueError("Invalid specification input. Must be a valid JSON or YAML object.")

    @staticmethod
    def _normalize_operations(
        spec_dict: Dict[str, Any]
    ) -> Dict[Tuple[str, str], Dict[str, Any]]:
        """Map all operations in an OpenAPI spec into a dictionary keyed by (path, method_lower)."""
        operations: Dict[Tuple[str, str], Dict[str, Any]] = {}
        paths = spec_dict.get("paths", {})
        if not isinstance(paths, dict):
            return operations

        http_methods = {"get", "post", "put", "delete", "patch", "options", "head", "trace"}

        for path_str, path_item in paths.items():
            if not isinstance(path_item, dict):
                continue

            for method_str, op_dict in path_item.items():
                m_lower = method_str.lower()
                if m_lower in http_methods and isinstance(op_dict, dict):
                    operations[(path_str, m_lower)] = op_dict

        return operations

    def compare(
        self,
        baseline_input: Union[Dict[str, Any], str],
        target_input: Union[Dict[str, Any], str],
    ) -> DiffReport:
        """Compare baseline (S1) against target (S2) and generate a DiffReport."""
        baseline = self._parse_spec_input(baseline_input)
        target = self._parse_spec_input(target_input)

        baseline_ops = self._normalize_operations(baseline)
        target_ops = self._normalize_operations(target)

        baseline_keys: Set[Tuple[str, str]] = set(baseline_ops.keys())
        target_keys: Set[Tuple[str, str]] = set(target_ops.keys())

        changes: List[DiffChangeRecord] = []
        coverage_notes: Set[str] = {
            "Deterministic checks cover operations, parameters, request/response schemas, enums, security, and docs."
        }
        added_endpoints = 0
        removed_endpoints = 0
        modified_endpoints = 0

        # 1. Removed Endpoints (Present in S1, missing from S2 -> BREAKING)
        removed_keys = sorted(baseline_keys - target_keys)
        for path, method in removed_keys:
            removed_endpoints += 1
            op = baseline_ops[(path, method)]
            op_id = op.get("operationId") or f"{method}_{path}"
            changes.append(
                DiffChangeRecord(
                    change_type=ChangeType.ENDPOINT_REMOVED,
                    path=path,
                    method=method,
                    is_breaking=True,
                    severity="breaking",
                    description=f"Endpoint '{method.upper()} {path}' was removed from the API.",
                    location=f"paths.{path}.{method}",
                    details={
                        "operation_id": op_id,
                        "summary": op.get("summary", ""),
                    },
                )
            )

        # 2. Added Endpoints (Missing from S1, present in S2 -> NON-BREAKING)
        added_keys = sorted(target_keys - baseline_keys)
        for path, method in added_keys:
            added_endpoints += 1
            op = target_ops[(path, method)]
            op_id = op.get("operationId") or f"{method}_{path}"
            changes.append(
                DiffChangeRecord(
                    change_type=ChangeType.ENDPOINT_ADDED,
                    path=path,
                    method=method,
                    is_breaking=False,
                    severity="non_breaking",
                    description=f"New endpoint '{method.upper()} {path}' was added to the API.",
                    location=f"paths.{path}.{method}",
                    details={
                        "operation_id": op_id,
                        "summary": op.get("summary", ""),
                    },
                )
            )

        # 3. Modified Endpoints (Present in both S1 and S2)
        shared_keys = sorted(baseline_keys & target_keys)
        for path, method in shared_keys:
            b_op = baseline_ops[(path, method)]
            t_op = target_ops[(path, method)]

            endpoint_changes, notes = self._compare_operation(
                path, method, b_op, t_op, baseline, target
            )
            coverage_notes.update(notes)
            if endpoint_changes:
                modified_endpoints += 1
                changes.extend(endpoint_changes)

        # Compute summary
        breaking_count = sum(1 for c in changes if c.is_breaking)
        potentially_breaking_count = sum(
            1 for c in changes if c.severity == "potentially_breaking"
        )
        documentation_count = sum(
            1 for c in changes if c.severity == "documentation_only"
        )
        unknown_count = sum(1 for c in changes if c.severity == "unknown")
        non_breaking_count = len(changes) - breaking_count

        summary = DiffSummary(
            total_changes=len(changes),
            breaking_changes=breaking_count,
            potentially_breaking_changes=potentially_breaking_count,
            non_breaking_changes=non_breaking_count,
            documentation_changes=documentation_count,
            unknown_changes=unknown_count,
            added_endpoints=added_endpoints,
            removed_endpoints=removed_endpoints,
            modified_endpoints=modified_endpoints,
        )

        return DiffReport(
            summary=summary,
            changes=changes,
            coverage_notes=sorted(coverage_notes),
        )

    def _compare_operation(
        self,
        path: str,
        method: str,
        b_op: Dict[str, Any],
        t_op: Dict[str, Any],
        baseline_spec: Dict[str, Any],
        target_spec: Dict[str, Any],
    ) -> Tuple[List[DiffChangeRecord], Set[str]]:
        """Deep comparison between two versions of the same operation."""
        changes: List[DiffChangeRecord] = []
        notes: Set[str] = set()

        changes.extend(self._compare_parameters(path, method, b_op, t_op))
        req_changes, req_notes = self._compare_request_body(
            path, method, b_op, t_op, baseline_spec, target_spec
        )
        changes.extend(req_changes)
        notes.update(req_notes)

        resp_changes, resp_notes = self._compare_responses(
            path, method, b_op, t_op, baseline_spec, target_spec
        )
        changes.extend(resp_changes)
        notes.update(resp_notes)

        changes.extend(self._compare_security(path, method, b_op, t_op))
        changes.extend(self._compare_metadata(path, method, b_op, t_op))

        return changes, notes

    def _compare_parameters(
        self,
        path: str,
        method: str,
        b_op: Dict[str, Any],
        t_op: Dict[str, Any],
    ) -> List[DiffChangeRecord]:
        """Compare parameter sets of an operation (direction-aware tightening vs loosening)."""
        changes: List[DiffChangeRecord] = []

        b_params = {
            (p.get("name"), p.get("in", "query")): p
            for p in b_op.get("parameters", [])
            if isinstance(p, dict) and p.get("name")
        }
        t_params = {
            (p.get("name"), p.get("in", "query")): p
            for p in t_op.get("parameters", [])
            if isinstance(p, dict) and p.get("name")
        }

        b_keys = set(b_params.keys())
        t_keys = set(t_params.keys())

        for name, loc in sorted(b_keys - t_keys):
            p = b_params[(name, loc)]
            was_required = p.get("required", False) or loc == "path"
            changes.append(
                DiffChangeRecord(
                    change_type=ChangeType.PARAMETER_REMOVED,
                    path=path,
                    method=method,
                    is_breaking=was_required,
                    severity="breaking" if was_required else "non_breaking",
                    description=f"Parameter '{name}' in {loc} was removed.",
                    location=f"paths.{path}.{method}.parameters.{name}",
                    details={"name": name, "in": loc, "was_required": was_required},
                )
            )

        for name, loc in sorted(t_keys - b_keys):
            p = t_params[(name, loc)]
            is_required = p.get("required", False) or loc == "path"
            changes.append(
                DiffChangeRecord(
                    change_type=ChangeType.PARAMETER_ADDED,
                    path=path,
                    method=method,
                    is_breaking=is_required,
                    severity="breaking" if is_required else "non_breaking",
                    description=(
                        f"New required parameter '{name}' in {loc} was added."
                        if is_required
                        else f"New optional parameter '{name}' in {loc} was added."
                    ),
                    location=f"paths.{path}.{method}.parameters.{name}",
                    details={"name": name, "in": loc, "is_required": is_required},
                )
            )

        for name, loc in sorted(b_keys & t_keys):
            b_p = b_params[(name, loc)]
            t_p = t_params[(name, loc)]

            b_req = b_p.get("required", False) or loc == "path"
            t_req = t_p.get("required", False) or loc == "path"
            if not b_req and t_req:
                changes.append(
                    DiffChangeRecord(
                        change_type=ChangeType.PARAMETER_MODIFIED,
                        path=path,
                        method=method,
                        is_breaking=True,
                        severity="breaking",
                        description=f"Parameter '{name}' in {loc} changed from optional to required.",
                        location=f"paths.{path}.{method}.parameters.{name}.required",
                        details={"name": name, "in": loc, "previous": False, "current": True},
                    )
                )

            b_schema = b_p.get("schema") or {}
            t_schema = t_p.get("schema") or {}
            b_type = b_schema.get("type")
            t_type = t_schema.get("type")
            if b_type and t_type and b_type != t_type:
                changes.append(
                    DiffChangeRecord(
                        change_type=ChangeType.PARAMETER_MODIFIED,
                        path=path,
                        method=method,
                        is_breaking=True,
                        severity="breaking",
                        description=f"Parameter '{name}' in {loc} changed type from '{b_type}' to '{t_type}'.",
                        location=f"paths.{path}.{method}.parameters.{name}.schema.type",
                        details={"name": name, "in": loc, "previous_type": b_type, "current_type": t_type},
                    )
                )

            b_enum = b_schema.get("enum")
            t_enum = t_schema.get("enum")
            if isinstance(b_enum, list) and isinstance(t_enum, list):
                removed_vals = [v for v in b_enum if v not in t_enum]
                added_vals = [v for v in t_enum if v not in b_enum]
                if removed_vals:
                    changes.append(
                        DiffChangeRecord(
                            change_type=ChangeType.PARAMETER_MODIFIED,
                            path=path,
                            method=method,
                            is_breaking=True,
                            severity="breaking",
                            description=f"Request parameter '{name}' removed allowed enum value(s): {removed_vals}.",
                            location=f"paths.{path}.{method}.parameters.{name}.schema.enum",
                            details={"previous": b_enum, "current": t_enum, "removed": removed_vals},
                        )
                    )
                elif added_vals:
                    changes.append(
                        DiffChangeRecord(
                            change_type=ChangeType.PARAMETER_MODIFIED,
                            path=path,
                            method=method,
                            is_breaking=False,
                            severity="non_breaking",
                            description=f"Request parameter '{name}' widened enum with value(s): {added_vals}.",
                            location=f"paths.{path}.{method}.parameters.{name}.schema.enum",
                            details={"previous": b_enum, "current": t_enum, "added": added_vals},
                        )
                    )

            if (b_p.get("description") or "") != (t_p.get("description") or ""):
                changes.append(
                    DiffChangeRecord(
                        change_type=ChangeType.METADATA_MODIFIED,
                        path=path,
                        method=method,
                        is_breaking=False,
                        severity="documentation_only",
                        description=f"Documentation updated for parameter '{name}' in {loc}.",
                        location=f"paths.{path}.{method}.parameters.{name}.description",
                        details={
                            "previous": b_p.get("description") or "",
                            "current": t_p.get("description") or "",
                        },
                    )
                )

        return changes

    def _compare_request_body(
        self,
        path: str,
        method: str,
        b_op: Dict[str, Any],
        t_op: Dict[str, Any],
        baseline_spec: Dict[str, Any],
        target_spec: Dict[str, Any],
    ) -> Tuple[List[DiffChangeRecord], Set[str]]:
        """Compare request bodies and local request schema properties."""
        changes: List[DiffChangeRecord] = []
        notes: Set[str] = set()

        b_body = b_op.get("requestBody")
        t_body = t_op.get("requestBody")

        if not b_body and t_body:
            is_req = bool(t_body.get("required", False))
            changes.append(
                DiffChangeRecord(
                    change_type=ChangeType.REQUEST_BODY_MODIFIED,
                    path=path,
                    method=method,
                    is_breaking=is_req,
                    severity="breaking" if is_req else "non_breaking",
                    description=(
                        f"Mandatory request body added to '{method.upper()} {path}'."
                        if is_req
                        else f"Optional request body added to '{method.upper()} {path}'."
                    ),
                    location=f"paths.{path}.{method}.requestBody",
                    details={"is_required": is_req},
                )
            )
            return changes, notes

        if b_body and not t_body:
            changes.append(
                DiffChangeRecord(
                    change_type=ChangeType.REQUEST_BODY_MODIFIED,
                    path=path,
                    method=method,
                    is_breaking=False,
                    severity="non_breaking",
                    description=f"Request body removed from '{method.upper()} {path}'.",
                    location=f"paths.{path}.{method}.requestBody",
                )
            )
            return changes, notes

        if b_body and t_body:
            b_req = bool(b_body.get("required", False))
            t_req = bool(t_body.get("required", False))
            if not b_req and t_req:
                changes.append(
                    DiffChangeRecord(
                        change_type=ChangeType.REQUEST_BODY_MODIFIED,
                        path=path,
                        method=method,
                        is_breaking=True,
                        severity="breaking",
                        description=f"Request body on '{method.upper()} {path}' changed from optional to required.",
                        location=f"paths.{path}.{method}.requestBody.required",
                        details={"previous": False, "current": True},
                    )
                )

            b_schema, b_note = _extract_json_schema(b_body, baseline_spec)
            t_schema, t_note = _extract_json_schema(t_body, target_spec)
            for note in (b_note, t_note):
                if note:
                    notes.add(note)
                    changes.append(
                        DiffChangeRecord(
                            change_type=ChangeType.UNKNOWN_CONSTRUCT,
                            path=path,
                            method=method,
                            is_breaking=False,
                            severity="unknown",
                            description=f"Request body schema on '{method.upper()} {path}': {note}",
                            location=f"paths.{path}.{method}.requestBody.content",
                        )
                    )

            b_props = b_schema.get("properties") if isinstance(b_schema.get("properties"), dict) else {}
            t_props = t_schema.get("properties") if isinstance(t_schema.get("properties"), dict) else {}
            b_required = set(b_schema.get("required") or [])
            t_required = set(t_schema.get("required") or [])

            for prop in sorted(set(t_props) - set(b_props)):
                is_req_prop = prop in t_required
                changes.append(
                    DiffChangeRecord(
                        change_type=ChangeType.REQUEST_BODY_MODIFIED,
                        path=path,
                        method=method,
                        is_breaking=is_req_prop,
                        severity="breaking" if is_req_prop else "non_breaking",
                        description=(
                            f"Required request body property '{prop}' added to '{method.upper()} {path}'."
                            if is_req_prop
                            else f"Optional request body property '{prop}' added to '{method.upper()} {path}'."
                        ),
                        location=f"paths.{path}.{method}.requestBody.schema.properties.{prop}",
                        details={"property": prop, "is_required": is_req_prop},
                    )
                )

            for prop in sorted(set(b_props) & set(t_props)):
                b_pt = (b_props[prop] or {}).get("type")
                t_pt = (t_props[prop] or {}).get("type")
                if b_pt and t_pt and b_pt != t_pt:
                    changes.append(
                        DiffChangeRecord(
                            change_type=ChangeType.REQUEST_BODY_MODIFIED,
                            path=path,
                            method=method,
                            is_breaking=True,
                            severity="breaking",
                            description=f"Request body property '{prop}' changed type from '{b_pt}' to '{t_pt}'.",
                            location=f"paths.{path}.{method}.requestBody.schema.properties.{prop}.type",
                            details={"previous_type": b_pt, "current_type": t_pt},
                        )
                    )
                elif prop not in b_required and prop in t_required:
                    changes.append(
                        DiffChangeRecord(
                            change_type=ChangeType.REQUEST_BODY_MODIFIED,
                            path=path,
                            method=method,
                            is_breaking=True,
                            severity="breaking",
                            description=f"Request body property '{prop}' became required.",
                            location=f"paths.{path}.{method}.requestBody.schema.required",
                            details={"previous": False, "current": True},
                        )
                    )

        return changes, notes

    def _compare_responses(
        self,
        path: str,
        method: str,
        b_op: Dict[str, Any],
        t_op: Dict[str, Any],
        baseline_spec: Dict[str, Any],
        target_spec: Dict[str, Any],
    ) -> Tuple[List[DiffChangeRecord], Set[str]]:
        """Compare response status codes and local response schemas."""
        changes: List[DiffChangeRecord] = []
        notes: Set[str] = set()

        b_resps = b_op.get("responses", {})
        t_resps = t_op.get("responses", {})

        b_codes = set(str(k) for k in b_resps.keys()) if isinstance(b_resps, dict) else set()
        t_codes = set(str(k) for k in t_resps.keys()) if isinstance(t_resps, dict) else set()

        for code in sorted(b_codes - t_codes):
            is_breaking = code.startswith("2")
            changes.append(
                DiffChangeRecord(
                    change_type=ChangeType.RESPONSE_CODE_REMOVED,
                    path=path,
                    method=method,
                    is_breaking=is_breaking,
                    severity="breaking" if is_breaking else "non_breaking",
                    description=f"Response status code '{code}' was removed from '{method.upper()} {path}'.",
                    location=f"paths.{path}.{method}.responses.{code}",
                    details={"status_code": code, "is_success_code": is_breaking},
                )
            )

        for code in sorted(t_codes - b_codes):
            changes.append(
                DiffChangeRecord(
                    change_type=ChangeType.RESPONSE_CODE_ADDED,
                    path=path,
                    method=method,
                    is_breaking=False,
                    severity="non_breaking",
                    description=f"New response status code '{code}' added to '{method.upper()} {path}'.",
                    location=f"paths.{path}.{method}.responses.{code}",
                    details={"status_code": code},
                )
            )

        for code in sorted(b_codes & t_codes):
            b_schema, b_note = _extract_json_schema(b_resps[code], baseline_spec)
            t_schema, t_note = _extract_json_schema(t_resps[code], target_spec)
            for note in (b_note, t_note):
                if note:
                    notes.add(note)
                    changes.append(
                        DiffChangeRecord(
                            change_type=ChangeType.UNKNOWN_CONSTRUCT,
                            path=path,
                            method=method,
                            is_breaking=False,
                            severity="unknown",
                            description=f"Response {code} schema on '{method.upper()} {path}': {note}",
                            location=f"paths.{path}.{method}.responses.{code}.content",
                        )
                    )

            b_props = b_schema.get("properties") if isinstance(b_schema.get("properties"), dict) else {}
            t_props = t_schema.get("properties") if isinstance(t_schema.get("properties"), dict) else {}

            for prop in sorted(set(b_props) - set(t_props)):
                is_success = code.startswith("2")
                changes.append(
                    DiffChangeRecord(
                        change_type=ChangeType.RESPONSE_MODIFIED,
                        path=path,
                        method=method,
                        is_breaking=is_success,
                        severity="breaking" if is_success else "potentially_breaking",
                        description=f"Response {code} property '{prop}' was removed from '{method.upper()} {path}'.",
                        location=f"paths.{path}.{method}.responses.{code}.schema.properties.{prop}",
                        details={"status_code": code, "property": prop},
                    )
                )

            for prop in sorted(set(b_props) & set(t_props)):
                b_pt = (b_props[prop] or {}).get("type")
                t_pt = (t_props[prop] or {}).get("type")
                if b_pt and t_pt and b_pt != t_pt:
                    changes.append(
                        DiffChangeRecord(
                            change_type=ChangeType.RESPONSE_MODIFIED,
                            path=path,
                            method=method,
                            is_breaking=True,
                            severity="breaking",
                            description=f"Response {code} property '{prop}' changed type from '{b_pt}' to '{t_pt}'.",
                            location=f"paths.{path}.{method}.responses.{code}.schema.properties.{prop}.type",
                            details={"previous_type": b_pt, "current_type": t_pt},
                        )
                    )
                b_enum = (b_props[prop] or {}).get("enum")
                t_enum = (t_props[prop] or {}).get("enum")
                if isinstance(b_enum, list) and isinstance(t_enum, list):
                    added_vals = [v for v in t_enum if v not in b_enum]
                    if added_vals:
                        changes.append(
                            DiffChangeRecord(
                                change_type=ChangeType.RESPONSE_MODIFIED,
                                path=path,
                                method=method,
                                is_breaking=False,
                                severity="potentially_breaking",
                                description=f"Response {code} property '{prop}' added enum value(s) {added_vals} (strict client parsers may reject).",
                                location=f"paths.{path}.{method}.responses.{code}.schema.properties.{prop}.enum",
                                details={"added": added_vals, "previous": b_enum, "current": t_enum},
                            )
                        )

        return changes, notes

    @staticmethod
    def _compare_security(
        path: str,
        method: str,
        b_op: Dict[str, Any],
        t_op: Dict[str, Any],
    ) -> List[DiffChangeRecord]:
        b_sec = b_op.get("security")
        t_sec = t_op.get("security")
        if b_sec == t_sec:
            return []
        if not b_sec and t_sec:
            return [
                DiffChangeRecord(
                    change_type=ChangeType.SECURITY_MODIFIED,
                    path=path,
                    method=method,
                    is_breaking=True,
                    severity="breaking",
                    description=f"Authentication requirement added to '{method.upper()} {path}'.",
                    location=f"paths.{path}.{method}.security",
                    details={"previous": None, "current": t_sec},
                )
            ]
        if b_sec and not t_sec:
            return [
                DiffChangeRecord(
                    change_type=ChangeType.SECURITY_MODIFIED,
                    path=path,
                    method=method,
                    is_breaking=False,
                    severity="non_breaking",
                    description=f"Authentication requirement removed from '{method.upper()} {path}'.",
                    location=f"paths.{path}.{method}.security",
                    details={"previous": b_sec, "current": None},
                )
            ]
        return [
            DiffChangeRecord(
                change_type=ChangeType.SECURITY_MODIFIED,
                path=path,
                method=method,
                is_breaking=True,
                severity="breaking",
                description=f"Authentication requirements changed on '{method.upper()} {path}'.",
                location=f"paths.{path}.{method}.security",
                details={"previous": b_sec, "current": t_sec},
            )
        ]

    @staticmethod
    def _compare_metadata(
        path: str,
        method: str,
        b_op: Dict[str, Any],
        t_op: Dict[str, Any],
    ) -> List[DiffChangeRecord]:
        changes: List[DiffChangeRecord] = []
        b_dep = bool(b_op.get("deprecated", False))
        t_dep = bool(t_op.get("deprecated", False))
        if not b_dep and t_dep:
            changes.append(
                DiffChangeRecord(
                    change_type=ChangeType.METADATA_MODIFIED,
                    path=path,
                    method=method,
                    is_breaking=False,
                    severity="non_breaking",
                    description=f"Endpoint '{method.upper()} {path}' was marked as deprecated.",
                    location=f"paths.{path}.{method}.deprecated",
                    details={"deprecated": True},
                )
            )

        for doc_field in ("summary", "description"):
            b_val = str(b_op.get(doc_field) or "")
            t_val = str(t_op.get(doc_field) or "")
            if b_val != t_val:
                changes.append(
                    DiffChangeRecord(
                        change_type=ChangeType.METADATA_MODIFIED,
                        path=path,
                        method=method,
                        is_breaking=False,
                        severity="documentation_only",
                        description=f"Endpoint {doc_field} documentation updated on '{method.upper()} {path}'.",
                        location=f"paths.{path}.{method}.{doc_field}",
                        details={"previous": b_val, "current": t_val},
                    )
                )
        return changes
