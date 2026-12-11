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
    created_at: str = ""  # ISO timestamp; earlier-created rule wins a priority tie (PRD FR-15)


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


def plan_split(salary_minor: int, rules: list[SplitRule], available_minor: int | None = None) -> SplitPlan:
    """Plan active rules in deterministic order without mutating inputs.

    Rules run strictly by priority (1 = highest), whatever their method. Equal
    priorities go to the earlier-created rule, then rule ID as a final stable
    tie-breaker. Every percentage is calculated from the original salary, using
    integer floor division so fractional kobo is never created (the leftover
    kobo stays in the salary account). A rule that cannot be fully funded from
    what is left is skipped, never partially paid, and later rules still run.

    available_minor (default: the salary) caps what may be allocated, e.g. when
    part of the salary has already left the account.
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

    if available_minor is None:
        available_minor = salary_minor
    if not isinstance(available_minor, int) or available_minor < 0:
        raise ValueError("available_minor must be a non-negative integer")
    cap = min(available_minor, salary_minor)

    ordered = sorted(rules, key=lambda r: (r.priority, r.created_at, r.id))
    remaining = cap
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

    allocated = cap - remaining
    return SplitPlan(salary_minor, allocated, salary_minor - allocated, tuple(items))
