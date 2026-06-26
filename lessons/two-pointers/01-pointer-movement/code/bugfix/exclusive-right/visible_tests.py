from solution import inward_pairs


def test_normal_examples():
    assert inward_pairs([10, 20, 30, 40]) == [(10, 40), (20, 30)]
    assert inward_pairs([10, 20, 30]) == [(10, 30)]
