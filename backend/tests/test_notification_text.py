from app.notification_text import PRIORITY_WORDS, new_request_message


def test_the_message_names_who_how_urgent_and_what():
    assert new_request_message("Ama Mensah", "high", "Aerator stopped in pond 3") == (
        "Ama Mensah reported a High priority fault: Aerator stopped in pond 3"
    )


def test_each_priority_has_its_plain_word():
    assert PRIORITY_WORDS == {"low": "Low", "medium": "Medium", "high": "High"}
    assert new_request_message("Kofi", "low", "A leaking tap").startswith("Kofi reported a Low priority fault")
    assert new_request_message("Kofi", "medium", "A leaking tap").startswith("Kofi reported a Medium priority fault")


def test_a_missing_name_becomes_someone():
    assert new_request_message(None, "high", "Pump noise").startswith("Someone reported a High priority fault")


def test_an_unexpected_priority_is_shown_as_it_is_rather_than_failing():
    assert new_request_message("Ama", "urgent", "Pump noise") == "Ama reported a urgent priority fault: Pump noise"