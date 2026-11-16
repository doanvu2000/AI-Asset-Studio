from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from test_engine_runner import Env
from test_r6_item_fx import coin, _png

from studio_core.ops.hue_variants import HueVariants
from studio_core.paths import recipes_dir

RECIPE = recipes_dir() / "ui-icon-variants.yaml"


async def variant_hashes(tmp_path: Path, **inputs: Any) -> list[str]:
    tmp_path.mkdir(parents=True, exist_ok=True)
    env = Env(tmp_path, [], {"ui-icon-variants": RECIPE.read_text(encoding="utf-8")})
    env.registry.register(HueVariants())
    ref = await env.blobs.put_bytes(_png(coin()), name="coin.png", mime="image/png")
    run_id = await env.engine.start_run("ui-icon-variants", {"image": ref.hash, "count": 4, **inputs})
    await asyncio.wait_for(env.engine.wait_idle(run_id), 60)
    steps = env.steps(run_id)
    assert steps["variants"].error is None, steps["variants"].error
    return [b.hash for b in steps["variants"].outputs["images"]]


async def test_jitter_zero_matches_plain_rotation(tmp_path: Path) -> None:
    plain = await variant_hashes(tmp_path / "a")
    zero = await variant_hashes(tmp_path / "b", jitter=0, seed=123)
    assert plain == zero


async def test_same_seed_same_images(tmp_path: Path) -> None:
    a = await variant_hashes(tmp_path / "a", jitter=30, seed=5)
    b = await variant_hashes(tmp_path / "b", jitter=30, seed=5)
    assert a == b


async def test_different_seed_different_images(tmp_path: Path) -> None:
    a = await variant_hashes(tmp_path / "a", jitter=30, seed=5)
    b = await variant_hashes(tmp_path / "b", jitter=30, seed=6)
    assert a != b
    assert a != await variant_hashes(tmp_path / "c")
