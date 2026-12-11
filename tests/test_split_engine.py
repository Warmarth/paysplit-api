import pytest

from app.services.split_engine import SplitRule, plan_split


def test_fixed_rules_run_first_and_insufficient_rule_does_not_block_later_rules():
    plan = plan_split(10_000, [
        SplitRule("percent", "PERCENTAGE", 5_000, 1),
        SplitRule("fixed-too-large", "FIXED", 12_000, 1),
        SplitRule("fixed", "FIXED", 6_000, 2),
    ])

    assert [item.rule_id for item in plan.items] == ["fixed-too-large", "fixed", "percent"]
    assert [item.status for item in plan.items] == [
        "SKIPPED_INSUFFICIENT_FUNDS", "SUCCESS", "SKIPPED_INSUFFICIENT_FUNDS",
    ]
    assert plan.items[0].available_minor == 10_000
    assert plan.items[2].requested_minor == 5_000  # percentage uses original salary
    assert (plan.allocated_minor, plan.remaining_minor) == (6_000, 4_000)


def test_percentages_use_original_salary_and_preserve_unallocated_remainder():
    plan = plan_split(10_001, [
        SplitRule("p1", "PERCENTAGE", 2_500, 1),
        SplitRule("p2", "PERCENTAGE", 2_500, 2),
    ])

    assert [item.requested_minor for item in plan.items] == [2_500, 2_500]
    assert [item.available_minor for item in plan.items] == [10_001, 7_501]
    assert (plan.allocated_minor, plan.remaining_minor) == (5_000, 5_001)


def test_priority_ties_are_stable_and_inputs_are_not_mutated():
    rules = [SplitRule("z", "FIXED", 100, 1), SplitRule("a", "FIXED", 100, 1)]
    plan = plan_split(1_000, rules)

    assert [item.rule_id for item in plan.items] == ["a", "z"]
    assert [rule.id for rule in rules] == ["z", "a"]


@pytest.mark.parametrize("salary", [0, -1, True, 1.5])
def test_salary_must_be_positive_integer_kobo(salary):
    with pytest.raises(ValueError):
        plan_split(salary, [])


@pytest.mark.parametrize("rule", [
    SplitRule("bad-value", "FIXED", 0, 1),
    SplitRule("bad-percent", "PERCENTAGE", 10_001, 1),
    SplitRule("bad-priority", "FIXED", 1, 11),
])
def test_invalid_rules_are_rejected(rule):
    with pytest.raises(ValueError):
        plan_split(1_000, [rule])
