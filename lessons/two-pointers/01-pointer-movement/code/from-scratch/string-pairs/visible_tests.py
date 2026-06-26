from solution import inward_string_pairs


def test_normal_examples():
    assert inward_string_pairs("pepper") == [("p", "r"), ("e", "e"), ("p", "p")]
    assert inward_string_pairs("abcd") == [("a", "d"), ("b", "c")]
