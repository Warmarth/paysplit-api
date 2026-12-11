import pytest

from app.services.split_engine import SplitRule, plan_split


def test_priority_decides_order_regardless_of_method_and_skips_do_not_block():
    plan = plan_split(10_000, [
        SplitRule("fixed", "FIXED", 6_000, 3),
        SplitRule("fixed-too-large", "FIXED", 12_000, 2),
        SplitRule("percent", "PERCENTAGE", 5_000, 1),
    ])

    assert [item.rule_id for item in plan.items] == ["percent", "fixed-too-large", "fixed"]
    assert [item.status for item in plan.items] == [
        "SUCCESS", "SKIPPED_INSUFFICIENT_FUNDS", "SKIPPED_INSUFFICIENT_FUNDS",
    ]
    assert plan.items[1].available_minor == 5_000
    assert plan.items[1].allocated_minor == 0  # never partially paid
    assert (plan.allocated_minor, plan.remaining_minor) == (5_000, 5_000)


def test_prd_example_600k_salary():
    plan = plan_split(600_000_00, [
        SplitRule("tithe", "PERCENTAGE", 1_000, 1),
        SplitRule("mum", "FIXED", 100_000_00, 2),
        SplitRule("brother", "FIXED", 50_000_00, 3),
        SplitRule("save", "FIXED", 200_000_00, 4),
    ])
    assert [i.allocated_minor for i in plan.items] == [60_000_00, 100_000_00, 50_000_00, 200_000_00]
    assert plan.remaining_minor == 190_000_00
    assert sum(i.allocated_minor for i in plan.items) + plan.remaining_minor == plan.salary_minor


def test_available_cap_limits_allocation_but_percent_base_is_the_salary():
    plan = plan_split(10_000, [SplitRule("p", "PERCENTAGE", 5_000, 1), SplitRule("f", "FIXED", 3_000, 2)],
                      available_minor=6_000)
    assert [i.status for i in plan.items] == ["SUCCESS", "SKIPPED_INSUFFICIENT_FUNDS"]
    assert plan.items[0].requested_minor == 5_000
    assert (plan.allocated_minor, plan.remaining_minor) == (5_000, 5_000)


def test_percentages_use_original_salary_and_preserve_unallocated_remainder():
    plan = plan_split(10_001, [
        SplitRule("p1", "PERCENTAGE", 2_500, 1),
        SplitRule("p2", "PERCENTAGE", 2_500, 2),
    ])

    assert [item.requested_minor for item in plan.items] == [2_500, 2_500]
    assert [item.available_minor for item in plan.items] == [10_001, 7_501]
    assert (plan.allocated_minor, plan.remaining_minor) == (5_000, 5_001)


def test_priority_ties_go_to_the_earlier_created_rule_and_inputs_are_not_mutated():
    rules = [SplitRule("a", "FIXED", 100, 1, "2026-01-02"), SplitRule("z", "PERCENTAGE", 100, 1, "2026-01-01")]
    plan = plan_split(1_000, rules)

    assert [item.rule_id for item in plan.items] == ["z", "a"]
    assert [rule.id for rule in rules] == ["a", "z"]


def test_rounding_floors_and_never_over_allocates():
    plan = plan_split(1, [SplitRule("p", "PERCENTAGE", 3_333, 1)])
    assert plan.items[0].requested_minor == 0 or plan.allocated_minor <= 1
    plan = plan_split(999, [SplitRule(str(i), "PERCENTAGE", 3_333, i + 1) for i in range(3)])
    assert [i.requested_minor for i in plan.items] == [332, 332, 332]
    assert plan.remaining_minor == 3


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
