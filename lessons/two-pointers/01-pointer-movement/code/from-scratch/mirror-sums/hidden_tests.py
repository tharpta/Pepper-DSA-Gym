from solution import mirror_sums


def test_edge_cases():
    assert mirror_sums([]) == []
    assert mirror_sums([9]) == []
    assert mirror_sums([9, 1]) == [10]
    assert mirror_sums([1, 2, 3, 4, 5]) == [6, 6]
