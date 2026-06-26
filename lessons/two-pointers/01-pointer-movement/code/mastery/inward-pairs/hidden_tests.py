from solution import inward_pairs


def test_gate_edges():
    assert inward_pairs([]) == []
    assert inward_pairs([10]) == []
    assert inward_pairs([10, 20]) == [(10, 20)]
    assert inward_pairs([1, 2, 3, 4, 5, 6]) == [(1, 6), (2, 5), (3, 4)]
