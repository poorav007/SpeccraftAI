"""Specification Diff Engine for SpecCraft AI.

Compares two OpenAPI 3.0 specification documents (Baseline S1 vs Target S2),
identifies added, removed, and modified endpoints, parameters, request/response
schemas, enums, authentication requirements, and documentation changes, and
deterministically classifies each change.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any, Dict, List, Optional, Set, Tuple, Union
import yaml

from speccraft.models import (
    ChangeType,
    DiffChangeRecord,
    DiffReport,
    DiffSummary,
)


ABSENT = object()
METHODS = {"get", "post", "put", "delete", "patch", "options", "head", "trace"}


def encoded(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def fingerprint(value):
    return hashlib.sha256(encoded(value).encode()).hexdigest()


def pointer(parts):
    return "".join("/" + str(k).replace("~", "~0").replace("/", "~1") for k in parts)


def evidence(value):
    return {"present": False} if value is ABSENT else {"present": True, "value": value}


def check_budget(document):
    # Bound traversal before hashing, including YAML alias expansion.
    stack, count = [(document, 0)], 0
    while stack:
        node, depth = stack.pop()
        count += 1
        if depth > 64 or count > 100000:
            raise ValueError("Document exceeds comparison depth or node limit.")
        if isinstance(node, (list, dict)):
            stack.extend((v, depth + 1) for v in (node.values() if isinstance(node, dict) else node))


def reference_usage(spec, operations):
    """Index local component use by operation and input/output direction."""
    uses = {}
    visits = 0
    for (path, method), op in operations.items():
        label = f"{method.upper()} {path}"
        seen = set()
        work = [(op.get("parameters"), "request"), (op.get("requestBody"), "request"),
                (spec["paths"][path].get("parameters"), "request"), (op.get("responses"), "response")]
        while work:
            node, direction = work.pop()
            visits += 1
            if visits > 250000:
                raise ValueError("Component usage exceeds comparison budget.")
            if isinstance(node, list):
                work.extend((v, direction) for v in node)
            elif isinstance(node, dict):
                ref = node.get("$ref")
                if isinstance(ref, str) and ref.startswith("#/") and (ref, direction) not in seen:
                    seen.add((ref, direction))
                    uses.setdefault(ref[1:], set()).add((label, direction))
                    target = spec
                    for part in ref[2:].split("/"):
                        target = target.get(part.replace("~1", "/").replace("~0", "~")) if isinstance(target, dict) else None
                    work.append((target, direction))
                work.extend((v, direction) for k, v in node.items() if k not in {"example", "examples"})
    return uses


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

        for spec in (baseline, target):
            check_budget(spec)
            if not isinstance(spec, dict) or not str(spec.get("openapi", "")).startswith("3.0.") or not isinstance(spec.get("paths"), dict):
                raise ValueError("Comparison requires two OpenAPI 3.0 documents with paths.")
        old_id, new_id = fingerprint(baseline), fingerprint(target)
        before, after = self._normalize_operations(baseline), self._normalize_operations(target)
        uses = reference_usage(baseline, before)
        for key, items in reference_usage(target, after).items():
            uses.setdefault(key, set()).update(items)
        changes = []

        def emit(parts, old, new, category, severity, reason, operations, old_parts=None):
            if len(changes) >= 5000:
                raise ValueError("Change count exceeds comparison limit.")
            location = pointer(parts)
            operation = sorted(operations)
            method, path = operation[0].split(" ", 1) if operation else ("", "")
            details = {"previous": evidence(old), "current": evidence(new),
                       "baseline_pointer": pointer(old_parts or parts), "target_pointer": location}
            changes.append(DiffChangeRecord(
                id=fingerprint([old_id, new_id, location, details, category]),
                change_type=category, path=path, method=method.lower(), affected_operations=operation,
                is_breaking=severity == "breaking", severity=severity, description=reason,
                location=location, details=details))

        def walk(old, new, parts, kind, category, operations, directions, old_parts=None):
            old_parts = parts if old_parts is None else old_parts
            if old is not ABSENT and new is not ABSENT and encoded(old) == encoded(new):
                return
            def record(severity, reason, change_type=category):
                emit(parts, old, new, change_type, severity, reason, operations, old_parts)
            def child(left, right, key, child_kind="unknown", cat=category, old_key=None):
                walk(left, right, parts + [key], child_kind, cat, operations, directions,
                     old_parts + [key if old_key is None else old_key])
            if kind == "docs" and isinstance(old, dict) and isinstance(new, dict):
                for key in sorted(old.keys() | new.keys()):
                    child(old.get(key, ABSENT), new.get(key, ABSENT), key, "docs")
                return
            if kind == "docs":
                return record("documentation_only", "Authored documentation changed.", ChangeType.METADATA_MODIFIED)
            if kind == "security":
                return record("potentially_breaking", "Security requirements changed. Review authorization alternatives.", ChangeType.SECURITY_MODIFIED)
            if kind == "parameters" and all(isinstance(v, list) or v is ABSENT for v in (old, new)):
                def index(params):
                    return {(p.get("in"), p.get("name", p.get("$ref"))): (idx, p) for idx, p in enumerate(params)}
                left = index([] if old is ABSENT else old)
                right = index([] if new is ABSENT else new)
                for key in sorted(left.keys() | right.keys(), key=str):
                    i, o = left.get(key, (None, ABSENT))
                    j, n = right.get(key, (None, ABSENT))
                    child(o, n, j if j is not None else i, "parameter", ChangeType.PARAMETER_MODIFIED, i)
                return
            if kind in {"required", "enum"} and all(isinstance(v, list) or v is ABSENT for v in (old, new)):
                left = {encoded(v) for v in old} if old is not ABSENT else set()
                right = {encoded(v) for v in new} if new is not ABSENT else set()
                if left == right and old is not ABSENT and new is not ABSENT:
                    return
                if (kind == "required" or (old is not ABSENT and new is not ABSENT)) and (left or right):
                    for member in sorted(left ^ right):
                        added = member in right
                        values = new if added else old
                        idx = next(i for i, v in enumerate(values) if encoded(v) == member)
                        restricts_input = added if kind == "required" else not added
                        breaks = ("request" in directions and restricts_input) or ("response" in directions and not restricts_input)
                        emit(parts + [idx], ABSENT if added else values[idx], values[idx] if added else ABSENT,
                             category, ("breaking" if breaks else "non_breaking") if directions else "unknown",
                             f"{kind} member {member} {'added' if added else 'removed'}.", operations, old_parts + [idx])
                    return
                if kind == "enum":
                    restrictive = bool(left - right) if old is not ABSENT and new is not ABSENT else old is ABSENT
                    relaxed = bool(right - left) if old is not ABSENT and new is not ABSENT else new is ABSENT
                else:
                    restrictive, relaxed = bool(right - left), bool(left - right)
                breaks = ("request" in directions and restrictive) or ("response" in directions and relaxed)
                return record(("breaking" if breaks else "non_breaking") if directions else "unknown",
                              f"{kind} changed for {', '.join(sorted(directions)) or 'unbound schema'}.")
            if kind == "parameter" and (old is ABSENT or new is ABSENT):
                param = new if old is ABSENT else old
                added = old is ABSENT
                required = param.get("required") or param.get("in") == "path"
                severity = "unknown" if "$ref" in param else ("breaking" if added and required else "non_breaking" if added else "potentially_breaking")
                return record(severity, f"Parameter {param.get('name', 'reference')} was {'added' if added else 'removed'}.",
                              ChangeType.PARAMETER_ADDED if added else ChangeType.PARAMETER_REMOVED)
            if kind == "response" and (old is ABSENT or new is ABSENT):
                return record("breaking" if new is ABSENT else "potentially_breaking", "Response status coverage changed.",
                              ChangeType.RESPONSE_CODE_REMOVED if new is ABSENT else ChangeType.RESPONSE_CODE_ADDED)
            if kind == "body" and (old is ABSENT or new is ABSENT):
                return record("breaking" if new is not ABSENT and new.get("required") else "potentially_breaking", "Request body coverage changed.")
            if kind == "media" and (old is ABSENT or new is ABSENT):
                return record("breaking" if new is ABSENT else "non_breaking" if directions == {"request"} else "potentially_breaking",
                              "Supported media type changed.")
            if kind == "type" and old is not ABSENT and new is not ABSENT:
                return record("breaking", f"Schema type changed from {old} to {new}.")
            if kind == "required_flag":
                return record("breaking" if new is True else "non_breaking", "Required input flag changed.")
            if kind == "schema" and parts[-2:-1] == ["properties"] and (old is ABSENT or new is ABSENT):
                return record("potentially_breaking" if new is ABSENT else "non_breaking", "Schema property membership changed.")
            if kind in {"responses", "content", "properties"} and (old is ABSENT or new is ABSENT):
                old = {} if old is ABSENT else old
                new = {} if new is ABSENT else new
            if kind == "unknown" or not isinstance(old, dict) or not isinstance(new, dict):
                return record("unknown", f"Review changed {parts[-1]} at {pointer(parts)}.")
            for key in sorted(old.keys() | new.keys()):
                cat = category
                if kind == "properties":
                    sub = "schema"
                elif kind == "responses":
                    sub, cat = "response", ChangeType.RESPONSE_MODIFIED
                elif kind == "content":
                    sub = "media"
                elif key in {"description", "summary", "tags", "example", "examples", "externalDocs"}:
                    sub = "docs"
                elif key == "security":
                    sub = "security"
                elif key == "parameters":
                    sub = "parameters"
                elif key == "requestBody":
                    sub, cat = "body", ChangeType.REQUEST_BODY_MODIFIED
                elif key == "responses":
                    sub = "responses"
                elif key == "required" and kind in {"body", "parameter"}:
                    sub = "required_flag"
                elif key in {"items", "additionalProperties", "schema"}:
                    sub = "schema"
                elif key in {"properties", "content", "required", "enum", "type"}:
                    sub = key
                else:
                    sub = "unknown"
                next_dirs = {"request"} if kind == "operation" and key in {"parameters", "requestBody"} else {"response"} if kind == "operation" and key == "responses" else directions
                walk(old.get(key, ABSENT), new.get(key, ABSENT), parts + [key], sub, cat, operations, next_dirs, old_parts + [key])

        for path, method in sorted(before.keys() | after.keys()):
            old = before.get((path, method), ABSENT)
            new = after.get((path, method), ABSENT)
            parts, ops = ["paths", path, method], {f"{method.upper()} {path}"}
            if old is ABSENT or new is ABSENT:
                added = old is ABSENT
                emit(parts, old, new, ChangeType.ENDPOINT_ADDED if added else ChangeType.ENDPOINT_REMOVED,
                     "non_breaking" if added else "breaking", "Operation added." if added else "Operation removed.", ops)
            else:
                walk(old, new, parts, "operation", ChangeType.METADATA_MODIFIED, ops, set())
        operations_by_path = {}
        for path, method in before.keys() | after.keys():
            operations_by_path.setdefault(path, set()).add(f"{method.upper()} {path}")
        for path in sorted(baseline["paths"].keys() & target["paths"].keys()):
            ops = operations_by_path.get(path, set())
            for key in (baseline["paths"].get(path, {}).keys() | target["paths"].get(path, {}).keys()) - METHODS:
                walk(baseline["paths"].get(path, {}).get(key, ABSENT), target["paths"].get(path, {}).get(key, ABSENT),
                     ["paths", path, key], "parameters" if key == "parameters" else "unknown", ChangeType.PARAMETER_MODIFIED, ops, {"request"})
        a, b = baseline.get("components", {}), target.get("components", {})
        for group in sorted(a.keys() | b.keys()):
            left, right = a.get(group, {}), b.get(group, {})
            for name in sorted(left.keys() | right.keys()):
                parts = ["components", group, name]
                users = uses.get(pointer(parts), set())
                kind = {"schemas": "schema", "responses": "response", "requestBodies": "body", "parameters": "parameter"}.get(group, "unknown")
                walk(left.get(name, ABSENT), right.get(name, ABSENT), parts, kind, ChangeType.METADATA_MODIFIED,
                     {op for op, _ in users}, {direction for _, direction in users})
        for key in sorted((baseline.keys() | target.keys()) - {"paths", "components"}):
            walk(baseline.get(key, ABSENT), target.get(key, ABSENT), [key],
                 "docs" if key in {"info", "tags", "externalDocs"} else "security" if key == "security" else "unknown",
                 ChangeType.METADATA_MODIFIED, set(), set())
        modified = {op for c in changes for op in c.affected_operations if c.change_type not in {ChangeType.ENDPOINT_ADDED, ChangeType.ENDPOINT_REMOVED}}
        summary = DiffSummary(total_changes=len(changes), added_endpoints=len(after.keys() - before.keys()),
                              removed_endpoints=len(before.keys() - after.keys()), modified_endpoints=len(modified),
                              breaking_changes=sum(c.is_breaking for c in changes),
                              potentially_breaking_changes=sum(c.severity == "potentially_breaking" for c in changes),
                              documentation_changes=sum(c.severity == "documentation_only" for c in changes),
                              unknown_changes=sum(c.severity == "unknown" for c in changes),
                              non_breaking_changes=sum(c.severity == "non_breaking" for c in changes))
        return DiffReport(baseline_id=old_id, target_id=new_id, summary=summary, changes=changes,
                          coverage_notes=["OpenAPI 3.0 structural comparison. Unknown and potential changes require manual review. External references are never fetched."])
