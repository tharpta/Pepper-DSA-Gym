from solution import inward_pairs


def test_edge_cases():
    assert inward_pairs([]) == []
    assert inward_pairs([10]) == []
    assert inward_pairs([10, 20]) == [(10, 20)]
    assert inward_pairs([3, 3, 3, 3]) == [(3, 3), (3, 3)]
