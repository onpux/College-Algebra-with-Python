from html.parser import HTMLParser
from pathlib import Path
import unittest


class ScriptParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.external_scripts = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == "script" and attributes.get("src", "").startswith("https://"):
            self.external_scripts.append(attributes)


class StaticSecurityTests(unittest.TestCase):
    def test_chart_js_is_versioned_and_integrity_checked(self):
        parser = ScriptParser()
        parser.feed((Path(__file__).parents[1] / "index.html").read_text())
        self.assertEqual(len(parser.external_scripts), 1)
        script = parser.external_scripts[0]
        self.assertEqual(
            script["src"],
            "https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js",
        )
        self.assertEqual(
            script.get("integrity"),
            "sha384-jb8JQMbMoBUzgWatfe6COACi2ljcDdZQ2OxczGA3bGNeWe+6DChMTBJemed7ZnvJ",
        )
        self.assertEqual(script.get("crossorigin"), "anonymous")


if __name__ == "__main__":
    unittest.main()
