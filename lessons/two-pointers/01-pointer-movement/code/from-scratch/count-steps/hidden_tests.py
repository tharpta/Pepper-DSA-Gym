from solution import count_inward_steps


def test_edge_cases():
    assert count_inward_steps([]) == 0
    assert count_inward_steps([1]) == 0
    assert count_inward_steps([1, 2]) == 1
    assert count_inward_steps([1, 2, 3, 4, 5]) == 2
    assert count_inward_steps("abcdef") == 3
