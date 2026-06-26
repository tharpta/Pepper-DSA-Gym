from solution import count_inward_steps


def test_normal_examples():
    assert count_inward_steps([1, 2, 3, 4]) == 2
    assert count_inward_steps(["a", "b", "c"]) == 1
