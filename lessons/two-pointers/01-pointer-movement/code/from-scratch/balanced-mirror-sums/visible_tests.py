from solution import balanced_mirror_sums


def test_normal_examples():
    assert balanced_mirror_sums([1, 2, 2, 3]) is True
    assert balanced_mirror_sums([1, 2, 3, 9]) is False
