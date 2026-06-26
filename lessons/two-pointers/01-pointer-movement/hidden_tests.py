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


def test_collect_inward_pairs_edge_cases():
    if not active("fill-collect-pairs"):
        return
    assert collect_inward_pairs([]) == []
    assert collect_inward_pairs([7]) == []
    assert collect_inward_pairs([7, 8]) == [(7, 8)]
    assert collect_inward_pairs([1, 1, 1, 1]) == [(1, 1), (1, 1)]


def test_count_mirror_matches_edge_cases():
    if not active("fill-count-matches"):
        return
    assert count_mirror_matches([]) == 0
    assert count_mirror_matches([5]) == 0
    assert count_mirror_matches([5, 5]) == 1
    assert count_mirror_matches([5, 4]) == 0
    assert count_mirror_matches([2, 9, 2, 9, 2]) == 2


def test_first_mismatch_pair_edge_cases():
    if not active("fill-first-mismatch"):
        return
    assert first_mismatch_pair("") is None
    assert first_mismatch_pair("x") is None
    assert first_mismatch_pair("xy") == (0, 1)
    assert first_mismatch_pair("abxba") is None
    assert first_mismatch_pair("abxda") == (1, 3)


def test_mirror_sums_fill_edge_cases():
    if not active("fill-mirror-sums"):
        return
    assert mirror_sums_fill([]) == []
    assert mirror_sums_fill([10]) == []
    assert mirror_sums_fill([4, 6]) == [10]
    assert mirror_sums_fill([1, 2, 3, 4, 5]) == [6, 6]
    assert mirror_sums_fill([2, 2, 2, 2]) == [4, 4]


def test_has_mirror_pair_sum_edge_cases():
    if not active("fill-has-mirror-sum"):
        return
    assert has_mirror_pair_sum([], 0) is False
    assert has_mirror_pair_sum([10], 10) is False
    assert has_mirror_pair_sum([4, 6], 10) is True
    assert has_mirror_pair_sum([4, 6], 11) is False
    assert has_mirror_pair_sum([1, 5, 5, 1], 2) is True


def test_inward_pairs_edge_cases():
    if not active("scratch-inward-pairs"):
        return
    assert inward_pairs([]) == []
    assert inward_pairs([10]) == []
    assert inward_pairs([10, 20]) == [(10, 20)]
    assert inward_pairs([10, 20, 30, 40, 50]) == [(10, 50), (20, 40)]
    assert inward_pairs([3, 3, 3, 3]) == [(3, 3), (3, 3)]


def test_inward_string_pairs_edge_cases():
    if not active("scratch-string-pairs"):
        return
    assert inward_string_pairs("") == []
    assert inward_string_pairs("z") == []
    assert inward_string_pairs("az") == [("a", "z")]
    assert inward_string_pairs("level") == [("l", "l"), ("e", "e")]
    assert inward_string_pairs("aabbcc") == [("a", "c"), ("a", "c"), ("b", "b")]


def test_mirror_sums_edge_cases():
    if not active("scratch-mirror-sums"):
        return
    assert mirror_sums([]) == []
    assert mirror_sums([9]) == []
    assert mirror_sums([9, 1]) == [10]
    assert mirror_sums([1, 2, 3, 4, 5]) == [6, 6]
    assert mirror_sums([7, 7, 7, 7]) == [14, 14]


def test_count_inward_steps_edge_cases():
    if not active("scratch-count-steps"):
        return
    assert count_inward_steps([]) == 0
    assert count_inward_steps([1]) == 0
    assert count_inward_steps([1, 2]) == 1
    assert count_inward_steps([1, 2, 3, 4, 5]) == 2
    assert count_inward_steps("abcdef") == 3


def test_balanced_mirror_sums_edge_cases():
    if not active("scratch-balanced-mirror-sums"):
        return
    assert balanced_mirror_sums([]) is True
    assert balanced_mirror_sums([10]) is True
    assert balanced_mirror_sums([4, 6]) is True
    assert balanced_mirror_sums([1, 2, 2, 3]) is True
    assert balanced_mirror_sums([1, 2, 3, 5]) is False
    assert balanced_mirror_sums([2, 5, 1, 4]) is True
