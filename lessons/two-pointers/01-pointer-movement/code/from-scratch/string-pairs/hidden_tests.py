from solution import inward_string_pairs


def test_edge_cases():
    assert inward_string_pairs("") == []
    assert inward_string_pairs("z") == []
    assert inward_string_pairs("az") == [("a", "z")]
    assert inward_string_pairs("level") == [("l", "l"), ("e", "e")]
