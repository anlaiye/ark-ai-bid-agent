#!/usr/bin/env python3
"""Validate an Ark bid-review JSON package with deterministic guardrails."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path
from typing import Any


REQUIRED_TOP_LEVEL = {
    "project",
    "bid_decision",
    "requirements",
    "scoring",
    "risks",
    "evidence",
}
ALLOWED_DECISIONS = {"eligible", "conditional", "not_eligible"}
ALLOWED_STATUSES = {
    "met",
    "positive_deviation",
    "negative_deviation",
    "insufficient_evidence",
    "not_applicable",
}
ALLOWED_SEVERITIES = {"fatal", "high", "medium", "low"}


def parse_date(value: Any) -> datetime | None:
    if not value or value == "unknown":
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def validate(data: dict[str, Any]) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []

    missing = sorted(REQUIRED_TOP_LEVEL - data.keys())
    if missing:
        errors.append(f"缺少顶层字段: {', '.join(missing)}")
        return errors, warnings

    decision = data.get("bid_decision", {}).get("status")
    if decision not in ALLOWED_DECISIONS:
        errors.append(f"bid_decision.status 非法: {decision!r}")

    deadline = parse_date(data.get("project", {}).get("bid_deadline"))
    evidence_items = as_list(data.get("evidence"))
    evidence_by_id: dict[str, dict[str, Any]] = {}
    expired_ids: set[str] = set()

    for index, item in enumerate(evidence_items, start=1):
        if not isinstance(item, dict):
            errors.append(f"evidence[{index}] 必须是对象")
            continue
        evidence_id = item.get("id")
        if not evidence_id:
            errors.append(f"evidence[{index}] 缺少 id")
            continue
        if evidence_id in evidence_by_id:
            errors.append(f"证据 ID 重复: {evidence_id}")
        evidence_by_id[evidence_id] = item
        valid_until = parse_date(item.get("valid_until"))
        if deadline and valid_until and valid_until < deadline:
            expired_ids.add(evidence_id)

    risk_items = as_list(data.get("risks"))
    risk_requirement_ids: set[str] = set()
    fatal_count = 0
    for index, risk in enumerate(risk_items, start=1):
        if not isinstance(risk, dict):
            errors.append(f"risks[{index}] 必须是对象")
            continue
        severity = risk.get("severity")
        if severity not in ALLOWED_SEVERITIES:
            errors.append(f"risks[{index}].severity 非法: {severity!r}")
        if severity == "fatal" and risk.get("status", "open") != "closed":
            fatal_count += 1
        requirement_id = risk.get("requirement_id")
        if requirement_id:
            risk_requirement_ids.add(requirement_id)

    if fatal_count and decision != "not_eligible":
        errors.append("存在未关闭的 fatal 风险时，投标判断必须为 not_eligible")

    requirement_ids: set[str] = set()
    response_orders: list[int] = []
    for index, requirement in enumerate(as_list(data.get("requirements")), start=1):
        if not isinstance(requirement, dict):
            errors.append(f"requirements[{index}] 必须是对象")
            continue
        prefix = f"requirements[{index}]"
        requirement_id = requirement.get("id")
        if not requirement_id:
            errors.append(f"{prefix} 缺少 id")
            continue
        if requirement_id in requirement_ids:
            errors.append(f"要求 ID 重复: {requirement_id}")
        requirement_ids.add(requirement_id)

        for field in ("source_text", "status", "response"):
            if not requirement.get(field):
                errors.append(f"{prefix} 缺少 {field}")

        status = requirement.get("status")
        if status not in ALLOWED_STATUSES:
            errors.append(f"{prefix}.status 非法: {status!r}")

        evidence_ids = as_list(requirement.get("evidence_ids"))
        if status in {"met", "positive_deviation"} and not evidence_ids:
            errors.append(f"{requirement_id} 标记为 {status}，但没有证据")

        for evidence_id in evidence_ids:
            if evidence_id not in evidence_by_id:
                errors.append(f"{requirement_id} 引用了不存在的证据: {evidence_id}")
            if evidence_id in expired_ids and status in {"met", "positive_deviation"}:
                errors.append(f"{requirement_id} 使用了投标截止日前已过期证据: {evidence_id}")

        if status in {"negative_deviation", "insufficient_evidence"}:
            if requirement_id not in risk_requirement_ids:
                errors.append(f"{requirement_id} 为 {status}，但风险清单没有对应项")
            if decision == "eligible" and requirement.get("mandatory", False):
                errors.append(f"硬性要求 {requirement_id} 未满足时不能判断为 eligible")

        order = requirement.get("response_order")
        if isinstance(order, int):
            response_orders.append(order)
        else:
            warnings.append(f"{requirement_id} 缺少整数 response_order")

    if response_orders:
        expected = list(range(1, len(response_orders) + 1))
        if sorted(response_orders) != expected:
            warnings.append("response_order 不是从 1 开始的连续序列")

    max_total = 0.0
    estimated_total = 0.0
    for index, score in enumerate(as_list(data.get("scoring")), start=1):
        if not isinstance(score, dict):
            errors.append(f"scoring[{index}] 必须是对象")
            continue
        try:
            maximum = float(score.get("max_score", 0))
            estimated = float(score.get("estimated_score", 0))
        except (TypeError, ValueError):
            errors.append(f"scoring[{index}] 分值必须为数字")
            continue
        if maximum < 0 or estimated < 0 or estimated > maximum:
            errors.append(f"scoring[{index}] 估分必须位于 0 到满分之间")
        max_total += maximum
        estimated_total += estimated

    if expired_ids:
        warnings.append(f"发现 {len(expired_ids)} 条在投标截止日前过期的证据")
    if not data.get("requirements"):
        warnings.append("requirements 为空")

    warnings.append(f"评分汇总: {estimated_total:g}/{max_total:g}")
    return errors, warnings


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path, help="待校验的 review JSON")
    parser.add_argument("--strict", action="store_true", help="将普通警告视为失败")
    args = parser.parse_args()

    try:
        data = json.loads(args.report.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"读取失败: {exc}", file=sys.stderr)
        return 2

    if not isinstance(data, dict):
        print("根节点必须是 JSON 对象", file=sys.stderr)
        return 2

    errors, warnings = validate(data)
    result = {
        "valid": not errors and (not args.strict or not warnings[:-1]),
        "errors": errors,
        "warnings": warnings,
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["valid"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
