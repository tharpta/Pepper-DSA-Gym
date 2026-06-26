from solution import mirror_sums


def test_normal_examples():
    assert mirror_sums([2, 4, 6, 8]) == [10, 10]
    assert mirror_sums([3, 10, 20]) == [23]
