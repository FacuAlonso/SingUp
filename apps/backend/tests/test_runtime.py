from app.runtime import recommended_concurrency


def test_resource_policy_protects_party_apps_and_system():
    assert recommended_concurrency(4, 10, 20, False) == (4, "Capacidad normal")
    assert recommended_concurrency(4, 40, 40, True)[0] == 2
    assert recommended_concurrency(4, 95, 40, False)[0] == 1
