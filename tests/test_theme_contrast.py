"""Every text colour reads at 4.5:1 or better on every ground, chip and badge it sits on, in each
flavour's light and dark mode (project rule 6)."""
from __future__ import annotations

import re

import pytest

from tablecmp import theme as T

TEXT = ["text", "text2", "text3", "accent", "side_a", "side_b", "pos", "neg", "warn"]
GROUNDS = ["bg", "panel", "surface", "surface2"]
CHIPS = [("warn", "warn_bg"), ("pos", "pos_bg"), ("neg", "neg_bg"), ("side_a", "side_a_bg"),
         ("side_b", "side_b_bg"), ("accent", "accent_bg"), ("accent", "accent_dim")]
BADGES = [("on_badge", "out_a"), ("on_badge", "out_b"), ("on_fill", "accent_fill"), ("panel", "text")]


def rgba(s: str) -> tuple[float, ...]:
    if s.startswith("#"):
        return tuple(int(s[i:i + 2], 16) for i in (1, 3, 5)) + (1.0,)
    n = [float(x) for x in re.findall(r"[\d.]+", s)]
    return (n[0], n[1], n[2], n[3] if len(n) > 3 else 1.0)


def over(fg: tuple[float, ...], bg: tuple[float, ...]) -> tuple[float, ...]:
    a = fg[3]
    return tuple(fg[i] * a + bg[i] * (1 - a) for i in range(3)) + (1.0,)


def ratio(a: tuple[float, ...], b: tuple[float, ...]) -> float:
    def lum(c):
        ch = [(v / 255) / 12.92 if v / 255 <= 0.03928 else ((v / 255 + 0.055) / 1.055) ** 2.4 for v in c[:3]]
        return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


MODES = [(name, mode) for name in T.THEMES for mode in ("dark", "light")]


@pytest.mark.parametrize(("name", "mode"), MODES)
def test_text_reads_on_every_ground(name: str, mode: str) -> None:
    t = T.THEMES[name] if mode == "dark" else {**T.THEMES[name], **T.LIGHT[name]}
    panel = rgba(t["panel"])
    low = []
    for f in TEXT:
        for g in GROUNDS:
            r = ratio(over(rgba(t[f]), panel), over(rgba(t[g]), panel))
            if r < 4.5:
                low.append(f"{f} on {g} {r:.2f}")
    for f, g in CHIPS:
        ground = over(rgba(t[g]), panel)
        if (r := ratio(over(rgba(t[f]), ground), ground)) < 4.5:
            low.append(f"{f} on {g} {r:.2f}")
    for f, g in BADGES:
        if (r := ratio(rgba(t[f]), rgba(t[g]))) < 4.5:
            low.append(f"{f} on {g} {r:.2f}")
    assert not low, f"{name}/{mode}: " + "; ".join(low)
