from solution import inward_pairs


def test_edge_cases():
    assert inward_pairs([]) == []
    assert inward_pairs([7]) == []
    assert inward_pairs([7, 8]) == [(7, 8)]
    assert inward_pairs([1, 1, 1, 1]) == [(1, 1), (1, 1)]
