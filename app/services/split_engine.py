"""Pure allocation planner for a single confirmed salary payment.

This module deliberately has no database or provider dependencies. It computes a
stable plan; callers persist the execution and post each successful allocation
through the ledger in the same database transaction.
"""
from dataclasses import dataclass
from typing import Literal

Method = Literal["FIXED", "PERCENTAGE"]
ItemStatus = Literal["SUCCESS", "SKIPPED_INSUFFICIENT_FUNDS"]


@dataclass(frozen=True)
class SplitRule:
    id: str
    method: Method
    value: int  # fixed kobo or percentage basis points
    priority: int


@dataclass(frozen=True)
class PlannedItem:
    rule_id: str
    priority: int
    requested_minor: int
    available_minor: int
    allocated_minor: int
    status: ItemStatus
    reason: str | None = None


@dataclass(frozen=True)
class SplitPlan:
    salary_minor: int
    allocated_minor: int
    remaining_minor: int
    items: tuple[PlannedItem, ...]


def plan_split(salary_minor: int, rules: list[SplitRule]) -> SplitPlan:
    """Plan active rules in deterministic order without mutating inputs.

    Fixed allocations run first, then percentages. Within each method, lower
    priority numbers run first (then rule ID as a stable tie-breaker). Every
    percentage is calculated from the original salary, using integer floor
    division so fractional kobo is never created.
    """
    if not isinstance(salary_minor, int) or isinstance(salary_minor, bool) or salary_minor <= 0:
        raise ValueError("salary_minor must be a positive integer")

    for rule in rules:
        if rule.method not in ("FIXED", "PERCENTAGE"):
            raise ValueError(f"unsupported allocation method: {rule.method}")
        if not isinstance(rule.value, int) or isinstance(rule.value, bool) or rule.value <= 0:
            raise ValueError("rule value must be a positive integer")
        if rule.method == "PERCENTAGE" and rule.value > 10_000:
            raise ValueError("percentage value must be at most 10000 basis points")
        if not isinstance(rule.priority, int) or isinstance(rule.priority, bool) or not 1 <= rule.priority <= 10:
            raise ValueError("priority must be between 1 and 10")

    ordered = sorted(rules, key=lambda r: (r.method != "FIXED", r.priority, r.id))
    remaining = salary_minor
    items: list[PlannedItem] = []
    for rule in ordered:
        requested = rule.value if rule.method == "FIXED" else salary_minor * rule.value // 10_000
        available = remaining
        if requested > available:
            items.append(PlannedItem(rule.id, rule.priority, requested, available, 0,
                                     "SKIPPED_INSUFFICIENT_FUNDS", "Insufficient funds"))
            continue
        items.append(PlannedItem(rule.id, rule.priority, requested, available, requested, "SUCCESS"))
        remaining -= requested

    allocated = salary_minor - remaining
    return SplitPlan(salary_minor, allocated, remaining, tuple(items))
