import re
import unittest

from webapp.app import app

TEMPLATE = """
{%- from "macros/_macros-image.jinja" import image_wrapper, image_kh -%}
{%- for caption in captions -%}
  {%- call(slot) image_wrapper(caption=caption) -%}
    {%- if slot == "image_content" -%}
      <img src="/a.png" alt="A" class="p-image-container__image">
    {%- endif -%}
  {%- endcall -%}
{%- endfor -%}
{{ image_kh(url="/b.png", alt="B", caption="Kh caption") }}
{{ image_kh(url="/c.png", alt="C") }}
"""


class TestImageMacros(unittest.TestCase):
    def render(self, **context):
        with app.test_request_context("/"):
            return app.jinja_env.from_string(TEMPLATE).render(**context)

    def test_captions_describe_their_images(self):
        html = self.render(captions=["Same caption", "Same caption"])

        caption_ids = re.findall(r'<p[^>]*id="(image-caption-\d+)"', html)
        described_by = re.findall(r'aria-describedby="([^"]+)"', html)

        self.assertEqual(
            caption_ids,
            ["image-caption-1", "image-caption-2", "image-caption-3"],
        )
        self.assertEqual(described_by, caption_ids)

    def test_no_aria_describedby_without_caption(self):
        html = self.render(captions=[""])

        self.assertNotIn("aria-describedby", html.split("/b.png")[0])
        self.assertNotIn("aria-describedby", html.split("/c.png")[1])

    def test_ids_restart_for_each_request(self):
        first = self.render(captions=["One"])
        second = self.render(captions=["One"])

        self.assertIn('id="image-caption-1"', first)
        self.assertIn('id="image-caption-1"', second)


if __name__ == "__main__":
    unittest.main()
