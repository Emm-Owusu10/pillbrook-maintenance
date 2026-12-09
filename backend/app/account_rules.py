"""Rules about accounts that need no database, so they are easy to test."""


def other_active_admins(admins, target) -> int:
    """How many active Administrators there are besides the person being changed.

    The system must always keep at least one, so a change that would leave none is refused.
    """
    return sum(1 for admin in admins if admin.is_active and admin.user_id != target.user_id)