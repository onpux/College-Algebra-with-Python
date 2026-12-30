from html.parser import HTMLParser
from pathlib import Path
import unittest


class SecurityParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.csp = None
        self.external_scripts = []
    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "meta" and values.get("http-equiv", "").lower() == "content-security-policy":
            self.csp = values.get("content", "")
        if tag == "script" and values.get("src", "").startswith("http"):
            self.external_scripts.append(values["src"])


class SecurityTests(unittest.TestCase):
    def test_strict_local_csp_and_no_chart_cdn(self):
        parser = SecurityParser()
        parser.feed((Path(__file__).parents[1] / "index.html").read_text())
        self.assertIn("script-src 'self'", parser.csp)
        self.assertIn("style-src 'self'", parser.csp)
        self.assertIn("connect-src 'self'", parser.csp)
        self.assertIn("object-src 'none'", parser.csp)
        self.assertEqual(parser.external_scripts, [])
        source = (Path(__file__).parents[1] / "algebra_app.js").read_text()
        self.assertNotIn("eval(", source)
        self.assertNotIn("new Function", source)


if __name__ == "__main__":
    unittest.main()
