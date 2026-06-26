import os

from solution import (
    balanced_mirror_sums,
    collect_inward_pairs,
    count_inward_steps,
    count_mirror_matches,
    first_mismatch_pair,
    has_mirror_pair_sum,
    inward_pairs,
    inward_string_pairs,
    mirror_sums,
    mirror_sums_fill,
)


STEP = os.environ.get("PEPPER_DSA_STEP", "")


def active(*step_ids: str) -> bool:
    return STEP == "mastery-gate" or STEP in step_ids


def test_collect_inward_pairs_normal_examples():
    if not active("fill-collect-pairs"):
        return
    assert collect_inward_pairs([10, 20, 30, 40]) == [(10, 40), (20, 30)]
    assert collect_inward_pairs([10, 20, 30]) == [(10, 30)]


def test_count_mirror_matches_normal_examples():
    if not active("fill-count-matches"):
        return
    assert count_mirror_matches([1, 2, 2, 1]) == 2
    assert count_mirror_matches([1, 2, 3, 1]) == 1


def test_first_mismatch_pair_normal_examples():
    if not active("fill-first-mismatch"):
        return
    assert first_mismatch_pair("racecar") is None
    assert first_mismatch_pair("abca") == (1, 2)


def test_mirror_sums_fill_normal_examples():
    if not active("fill-mirror-sums"):
        return
    assert mirror_sums_fill([1, 2, 3, 4]) == [5, 5]
    assert mirror_sums_fill([5, 10, 20]) == [25]


def test_has_mirror_pair_sum_normal_examples():
    if not active("fill-has-mirror-sum"):
        return
    assert has_mirror_pair_sum([1, 4, 5, 9], 10) is True
    assert has_mirror_pair_sum([1, 4, 5, 9], 99) is False


def test_inward_pairs_normal_examples():
    if not active("scratch-inward-pairs"):
        return
    assert inward_pairs([10, 20, 30, 40]) == [(10, 40), (20, 30)]
    assert inward_pairs([10, 20, 30]) == [(10, 30)]


def test_inward_string_pairs_normal_examples():
    if not active("scratch-string-pairs"):
        return
    assert inward_string_pairs("pepper") == [("p", "r"), ("e", "e"), ("p", "p")]
    assert inward_string_pairs("abcd") == [("a", "d"), ("b", "c")]


def test_mirror_sums_normal_examples():
    if not active("scratch-mirror-sums"):
        return
    assert mirror_sums([2, 4, 6, 8]) == [10, 10]
    assert mirror_sums([3, 10, 20]) == [23]


def test_count_inward_steps_normal_examples():
    if not active("scratch-count-steps"):
        return
    assert count_inward_steps([1, 2, 3, 4]) == 2
    assert count_inward_steps(["a", "b", "c"]) == 1


def test_balanced_mirror_sums_normal_examples():
    if not active("scratch-balanced-mirror-sums"):
        return
    assert balanced_mirror_sums([1, 2, 2, 3]) is True
    assert balanced_mirror_sums([1, 2, 3, 9]) is False
