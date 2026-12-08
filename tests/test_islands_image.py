"""
static/js/islands/lib/image.ts against canonicalwebteam.image_template, the
image() helper it ports: the same options must give the same attributes.
"""

import json
import shutil
import subprocess
import unittest
from pathlib import Path

from canonicalwebteam import image_template

REPO = Path(__file__).resolve().parent.parent
MODULE = REPO / "static" / "js" / "islands" / "lib" / "image.ts"
NODE = shutil.which("node")

ASSET = "https://assets.ubuntu.com/v1/"
CASES = [
    # As the island pages call it.
    dict(
        url=ASSET + "c55ce9f5-ubuntu platform.png",
        alt="",
        width="2748",
        height="1146",
        hi_def=True,
        loading="auto",
    ),
    dict(
        url=ASSET + "af91ef03-aws-logo.png",
        alt="AWS",
        width=101,
        height=208,
        hi_def=True,
    ),
    dict(
        url=ASSET + "9280113e-cloud%20native%20applications.png",
        alt="",
        width=864,
        height=576,
        hi_def=True,
    ),
    dict(
        url=ASSET + "f1b930ee-containers.png",
        alt="",
        width="1800",
        height="1013",
        hi_def=True,
        loading="lazy",
    ),
    # The other branches.
    dict(url=ASSET + "logo.svg", alt="Logo", width=200),
    dict(url=ASSET + "logo.svg", alt="Logo", width=200, fmt="png"),
    dict(url=ASSET + "photo.webp", alt="", width=900),
    dict(url=ASSET + "photo.AVIF", alt="", width=700, fmt="jpg"),
    dict(url=ASSET + "photo.jpg", alt="", width=460),
    dict(url=ASSET + "photo.jpg", alt="", width=461),
    dict(url=ASSET + "photo.jpg", alt="", width=1300),
    dict(url=ASSET + "photo.jpg", alt="", width=1300, hi_def=True),
    dict(url=ASSET + "photo.jpg", alt="", width=3000, hi_def=True),
    dict(url=ASSET + "photo.jpg", alt="", width=620),
    dict(
        url=ASSET + "photo.jpg", alt="", width=800, fill=True, e_sharpen=True
    ),
    dict(
        url=ASSET + "photo.jpg",
        alt="",
        width=800,
        srcset_widths=[300, 500, 700],
    ),
    dict(url=ASSET + "photo.jpg", alt="", width=800, sizes="50vw"),
    dict(url=ASSET + "it's (1)*!.png", alt="", width=320),
    dict(url="https://example.com/a/b%2Fc.png?x=1&y=2", alt="", width=320),
]

DRIVER = """
const [module, cases] = process.argv.slice(1);
const { imageAttributes } = await import(module);
const results = JSON.parse(cases).map((options) => {
  try {
    return imageAttributes(options);
  } catch (error) {
    return { error: String(error) };
  }
});
process.stdout.write(JSON.stringify(results));
"""


def expected(options):
    attrs = image_template(output_mode="attrs", **options)
    return {key: value for key, value in attrs.items() if value is not None}


def ported(cases):
    """The port's attributes for each case, or {"error": …}."""
    result = subprocess.run(
        [
            NODE,
            # Node 22 needs the flag to import TypeScript; 23.6 and later
            # strip types by default.
            "--experimental-strip-types",
            "--no-warnings",
            "--input-type=module",
            "-e",
            DRIVER,
            MODULE.as_uri(),
            json.dumps(cases),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(result.stdout)


@unittest.skipUnless(NODE, "needs node")
class TestIslandImage(unittest.TestCase):
    def test_attributes_match_the_image_helper(self):
        results = ported(CASES)
        self.assertEqual(len(results), len(CASES))
        for options, actual in zip(CASES, results):
            with self.subTest(**{k: str(v) for k, v in options.items()}):
                self.assertNotIn("error", actual, actual.get("error"))
                self.assertEqual(actual, expected(options))

    def test_a_url_needs_a_hostname(self):
        case = dict(url="/relative.png", alt="", width=10)
        with self.assertRaises(Exception):
            image_template(**case)
        self.assertIn("error", ported([case])[0])


if __name__ == "__main__":
    unittest.main()
