def normalise_email(email: str) -> str:
    """Lower-cased and trimmed, so the same address always matches itself."""
    return email.strip().lower()


# Gmail ignores dots in the part before the @, so jo.hn@ and j.o.h.n@ are the
# same inbox. Bots use that to make endless "different" addresses from one
# account: un.aba.poc.o.t16@gmail.com. Real people type at most a dot or two.
_GMAIL_DOMAINS = {"gmail.com", "googlemail.com"}
MAX_GMAIL_DOTS = 2

SPAM_EMAIL_MESSAGE = (
    "That email address can't be used here. Please use your usual email address — "
    "or get in touch with us another way."
)


def is_spam_email(email: str) -> bool:
    """True for addresses that match the bot pattern we keep receiving.

    Only the dotted-Gmail trick for now. Deliberately narrow: a rule that
    catches a real guest costs a booking, one that misses a bot costs a
    row to delete.
    """
    local, _, domain = normalise_email(email).rpartition("@")
    if domain not in _GMAIL_DOMAINS:
        return False
    return local.count(".") > MAX_GMAIL_DOTS
