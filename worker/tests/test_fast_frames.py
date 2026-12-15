"""Compare uncompressed bytes, including the halo around homogeneous tiles."""
import numpy as np
import pytest
from PIL import Image

from render import video


@pytest.fixture(scope="module")
def slide(tmp_path_factory):
    path = tmp_path_factory.mktemp("frames") / "slide.png"
    pixels = np.full((2160, 3840, 3), [231, 239, 241], dtype=np.uint8)
    pixels[24:26, :] = 0
    pixels[:, 48] = 255
    pixels[-1, -1] = 0
    pixels[200:600, 100:1100] = np.random.default_rng(7).integers(256, size=(400, 1000, 3), dtype=np.uint8)
    Image.fromarray(pixels).save(path)
    return str(path)


@pytest.mark.parametrize("size", [(1696, 954), (1920, 1080)])
@pytest.mark.parametrize("direction", [-1, 1])
def test_fractional_camera_matches_pillow(slide, monkeypatch, size, direction):
    if not video.lesson_frames:
        pytest.skip("Install ./fastframes for the native comparison")
    fast = video.Picture([slide], [0], 0, 17, direction)
    assert fast._img(0).image is None
    monkeypatch.setattr(video, "lesson_frames", None)
    reference = video.Picture([slide], [0], 0, 17, direction)
    reference._img(0)
    monkeypatch.undo()
    for t in (0, 1/30, 2.85, 11.12, 17):
        assert fast.frame(t, size).tobytes() == reference.frame(t, size).tobytes()


def test_fallback_without_compiler(slide, monkeypatch):
    monkeypatch.setattr(video, "lesson_frames", None)
    picture = video.Picture([slide], [0], 0, 1, 1)
    assert picture.frame(0.5, (1920, 1080)).size == (1920, 1080)


def test_native_buffers_and_crop_are_checked():
    native = pytest.importorskip("lesson_frames")
    rgb = bytes(3840 * 2160 * 3)
    mask = native.flat_tiles(rgb)
    assert all(mask)
    for data, tiles, size, crop in [
        (b"", mask, (1696, 954), (0, 0, 3840, 2160)),
        (rgb, b"", (1696, 954), (0, 0, 3840, 2160)),
        (rgb, mask, (2000, 1080), (0, 0, 3840, 2160)),
        (rgb, mask, (1696, 954), (-1, 0, 3840, 2160)),
        (rgb, mask, (1696, 954), (0, 0, float("nan"), 2160)),
    ]:
        with pytest.raises(ValueError):
            native.resize(data, tiles, size, crop)
