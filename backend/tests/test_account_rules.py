from types import SimpleNamespace

from app.account_rules import other_active_admins


def _admin(active=True):
    return SimpleNamespace(user_id=object(), is_active=active)


def test_counts_the_other_active_administrators():
    one, two, three = _admin(), _admin(), _admin()
    assert other_active_admins([one, two, three], one) == 2


def test_a_deactivated_administrator_does_not_count():
    one, two = _admin(), _admin(active=False)
    assert other_active_admins([one, two], one) == 0


def test_the_only_administrator_has_no_one_else():
    only = _admin()
    assert other_active_admins([only], only) == 0
    assert other_active_admins([], only) == 0