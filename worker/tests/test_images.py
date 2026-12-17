import pytest

from functools import partial

from render.images import ImageError, inline_images as inline

U = "3f2b6c1e-0a4d-4b8e-9c5a-1d2e3f4a5b6c"
L = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"

inline_images = partial(inline, folder=f"{U}/{L}/")


def plan_with(src):
    return {"sections": [{"extras": [{"type": "image", "id": "i-ab12", "src": src}, {"type": "text", "text": "hi"}]}]}


def test_stored_pictures_become_data_addresses_and_the_original_plan_is_untouched():
    plan = plan_with(f"/api/slide-image/{U}/{L}/abcd1234.webp")
    seen = []
    out = inline_images(plan, lambda p: seen.append(p) or b"\x00\x01")
    assert out["sections"][0]["extras"][0]["src"].startswith("data:image/webp;base64,")
    assert plan["sections"][0]["extras"][0]["src"].startswith("/api/slide-image/")
    assert seen == [f"{U}/{L}/abcd1234.webp"]


def test_web_pictures_and_other_elements_are_left_alone():
    plan = plan_with("https://example.com/a.png")
    assert inline_images(plan, lambda p: pytest.fail("should not fetch")) == plan


def test_the_same_picture_twice_is_fetched_once():
    plan = {"sections": [{"extras": [{"type": "image", "src": f"/api/slide-image/{U}/{L}/abcd1234.png"}]}, {"extras": [{"type": "image", "src": f"/api/slide-image/{U}/{L}/abcd1234.png"}]}]}
    calls = []
    inline_images(plan, lambda p: calls.append(p) or b"x")
    assert len(calls) == 1


def test_a_picture_that_cannot_be_loaded_stops_the_video_and_names_the_slide():
    with pytest.raises(ImageError, match="slide 1"):
        inline_images(plan_with(f"/api/slide-image/{U}/{L}/abcd1234.webp"), lambda p: None)


def test_an_odd_address_is_refused():
    with pytest.raises(ImageError, match="isn't valid"):
        inline_images(plan_with("/api/slide-image/../../etc/passwd"), lambda p: b"x")


def test_private_images_must_belong_to_this_owner_and_lesson():
    with pytest.raises(ImageError, match="isn't valid"):
        inline_images(plan_with(f"/api/slide-image/{L}/{U}/abcd1234.webp"), lambda p: pytest.fail("should not fetch"))
