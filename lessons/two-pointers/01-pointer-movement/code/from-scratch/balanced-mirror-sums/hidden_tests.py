from solution import balanced_mirror_sums


def test_edge_cases():
    assert balanced_mirror_sums([]) is True
    assert balanced_mirror_sums([10]) is True
    assert balanced_mirror_sums([4, 6]) is True
    assert balanced_mirror_sums([1, 2, 3, 5]) is False
    assert balanced_mirror_sums([2, 5, 1, 4]) is True
