import pytest

from app.core.utils import is_spam_email

SPAM = [
    "un.aba.poc.o.t16@gmail.com",
    "len.pf.eife.r@gmail.com",
    "m.a.rkro.b.ins.o.n.h.ome.s@gmail.com",
    "dp.a.rk.e.r.f.bc@gmail.com",
    "k.el.l.y.fy2.n8.z.g.6.gstorr.es@gmail.com",
    "w.he.el.e.r.e.9.4j.h.2.mzl.il.y@gmail.com",
    "edi.p.o.lid.223@gmail.com",
    "c.y.u.812@gmail.com",
    "  C.Y.U.812@GMAIL.com ",
    "a.b.c.d@googlemail.com",
]

REAL = [
    "ovandograham@gmail.com",
    "grahamrachael950@gmail.com",
    "serena_grhm@yahoo.co.uk",
    "st3ph_g@hotmail.com",
    "nicolagrandison71@gmail.com",
    "jane.smith@gmail.com",
    "jane.q.smith@gmail.com",
    "first.middle.last.name@company.co.uk",  # dots are normal outside Gmail
    "a.b.c.d@outlook.com",
]


@pytest.mark.parametrize("email", SPAM)
def test_dotted_gmail_is_spam(email):
    assert is_spam_email(email)


@pytest.mark.parametrize("email", REAL)
def test_real_addresses_pass(email):
    assert not is_spam_email(email)
