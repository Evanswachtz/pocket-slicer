"""Inline build/app.css and build/app.js into docs/index.html (one self-contained file)
and bump the version the in-app auto-updater checks against docs/version.json."""
import json, re, time, pathlib, shutil
root = pathlib.Path(__file__).resolve().parent.parent
css = (root / "build/app.css").read_text()
js = (root / "build/app.js").read_text().replace("</script", "<\\/script")
s = (root / "scripts/template.html").read_text()
v = str(int(time.time()))
s = s.replace('var V="0"', f'var V="{v}"')
a0 = s.index("/*CSS*/"); s = s[:a0] + css + s[a0 + 7:]
a = s.index("<script>/*JS*/</script>")
s = s[:a] + "<script>" + js + "</script>" + s[a + len("<script>/*JS*/</script>"):]
dist = root / "docs"; dist.mkdir(exist_ok=True)
(dist / "index.html").write_text(s)
(dist / "version.json").write_text(json.dumps({"v": v}))
for f in (root / "public").iterdir(): shutil.copy(f, dist / f.name)
print("built version", v, f"{len(s)/1e6:.2f} MB")
