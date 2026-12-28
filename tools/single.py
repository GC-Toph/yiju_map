"""Build a self-contained app from the same script and stylesheet order as index.html."""
import base64
import gzip
import json
import mimetypes
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "dist" / "yiju.html"


def b64(data):
    return base64.b64encode(data).decode("ascii")


def data_url(file):
    return "data:" + mimetypes.guess_type(file.name)[0] + ";base64," + b64(file.read_bytes())


def css(match):
    path = ROOT / match[1]
    content = path.read_text(encoding="utf8")
    content = re.sub(r'url\((images/[^)]+)\)', lambda m: "url(" + data_url(path.parent / m[1]) + ")", content)
    return "<style>\n" + content + "\n</style>"


def script(match):
    js = (ROOT / match[1]).read_text(encoding="utf8")
    js = re.sub(r'//# sourceMappingURL=.*', '', js)
    return "<script>\n" + js.replace("</script", "<\\/script") + "\n</script>"


def build():
    assets = {}
    for path in sorted((ROOT / "data").rglob("*.json")):
        raw = path.read_bytes()
        json.loads(raw)
        key = path.relative_to(ROOT / "data").with_suffix("").as_posix()
        assets[key] = b64(gzip.compress(raw, compresslevel=6, mtime=0))
    for image in sorted((ROOT / "assets").glob("*.jpg")):
        assets[image.stem] = data_url(image)
    html = (ROOT / "index.html").read_text(encoding="utf8")
    html = re.sub(r'<link\s+rel="stylesheet"\s+href="([^"]+)"\s*/?>', css, html)
    html = re.sub(r'<script\s+src="([^"]+)"\s*></script>', script, html)
    if re.search(r'<script\s+src=|<link\s+rel="stylesheet"',html):
        raise ValueError("Unbundled script or stylesheet")
    license_text = (ROOT / "vendor/leaflet/leaflet-license.txt").read_text(encoding="utf8")
    license_text += "\n" + (ROOT / "vendor/vector/LICENSE.txt").read_text(encoding="utf8")
    inline = "<!--\n" + license_text.replace("--","- -") + "\n-->\n"
    inline += "<script>window.YIJU_ASSETS=" + json.dumps(assets) + ";</script>"
    html = html.replace("</head>",inline + "</head>",1)
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(html,encoding="utf8")
    print(f"Built {OUTPUT.relative_to(ROOT)} ({OUTPUT.stat().st_size / 1048576:.1f} MiB)")


if __name__ == "__main__":
    build()
