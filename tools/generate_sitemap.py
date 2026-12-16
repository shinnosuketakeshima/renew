#!/usr/bin/env python3
"""Write sitemap.xml at repo root. Excludes filenames listed in tools/data/seo-root-pages.json,
and any page whose <meta name="robots"> says noindex.
Supports priority and changefreq per page via the 'priorities' mapping in the same config.
lastmod is the date of the file's last git commit that changed more than ?v= query strings
(today if it has such uncommitted changes), so regenerating does not move the date of
pages that did not change."""
from __future__ import annotations

import datetime
import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import quote

REPO = Path(__file__).resolve().parents[1]
CFG = REPO / "tools" / "data" / "seo-root-pages.json"


NOINDEX_RE = re.compile(r'<meta\s+name="robots"\s+content="[^"]*noindex', re.IGNORECASE)


VERSION_RE = re.compile(r"\?v=[0-9A-Za-z]+")


def _git(*args: str) -> str:
    return subprocess.run(
        ["git", "-c", "core.quotepath=off", *args],
        cwd=REPO, capture_output=True, text=True, encoding="utf-8", errors="replace",
    ).stdout


def _real_change(diff: str) -> bool:
    """True if the diff changes more than ?v= cache-busting query strings."""
    removed: list[str] = []
    added: list[str] = []
    for line in diff.splitlines():
        if line.startswith(("---", "+++")):
            continue
        if line.startswith("-"):
            removed.append(VERSION_RE.sub("", line[1:]))
        elif line.startswith("+"):
            added.append(VERSION_RE.sub("", line[1:]))
    return sorted(removed) != sorted(added)


def git_lastmod(p: Path, today: str) -> str:
    """Date of the last commit that really changed p.

    Commits that only bump ?v= query strings are skipped, so a CSS/JS version bump
    across every page does not move every page's lastmod. Uncommitted real changes
    (or an untracked file) give today."""
    rel = p.name
    if not _git("ls-files", "--", rel).strip():
        return today
    if _real_change(_git("diff", "HEAD", "--", rel)):
        return today
    log = _git("log", "--format=%x00%cs", "-p", "--", rel)
    first_date = ""
    for chunk in log.split("\x00")[1:]:
        date, _, diff = chunk.partition("\n")
        date = date.strip()
        first_date = first_date or date
        if _real_change(diff):
            return date
    return first_date or today


def main() -> int:
    cfg = json.loads(CFG.read_text(encoding="utf-8"))
    base = str(cfg["baseUrl"]).rstrip("/")
    exclude = set(cfg.get("excludeFromSitemap", []))
    priorities: dict[str, dict] = cfg.get("priorities", {})
    default_priority = cfg.get("defaultPriority", "0.5")
    default_changefreq = cfg.get("defaultChangefreq", "monthly")
    taiken_priority = cfg.get("taikenPriority", "0.5")
    taiken_changefreq = cfg.get("taikenChangefreq", "yearly")

    taiken_re = re.compile(r"^taiken\d+\.html$")

    today = datetime.date.today().isoformat()
    entries: list[dict] = []
    skipped_noindex: list[str] = []
    for p in sorted(REPO.glob("*.html")):
        if p.name in exclude:
            continue
        if NOINDEX_RE.search(p.read_text(encoding="utf-8", errors="replace")):
            skipped_noindex.append(p.name)
            continue
        if p.name == "index.html":
            loc = f"{base}/"
        else:
            loc = f"{base}/{quote(p.name)}"

        if p.name in priorities:
            prio = priorities[p.name]["priority"]
            freq = priorities[p.name]["changefreq"]
        elif taiken_re.match(p.name):
            prio = taiken_priority
            freq = taiken_changefreq
        else:
            prio = default_priority
            freq = default_changefreq

        entries.append({"loc": loc, "priority": prio, "changefreq": freq,
                        "lastmod": git_lastmod(p, today)})

    urlset = ET.Element("urlset", xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")
    for e in entries:
        u = ET.SubElement(urlset, "url")
        ET.SubElement(u, "loc").text = e["loc"]
        ET.SubElement(u, "lastmod").text = e["lastmod"]
        ET.SubElement(u, "changefreq").text = e["changefreq"]
        ET.SubElement(u, "priority").text = e["priority"]

    out = REPO / "sitemap.xml"
    tree = ET.ElementTree(urlset)
    ET.indent(tree, space="  ")
    tree.write(out, encoding="utf-8", xml_declaration=True)
    print(f"Wrote {out} ({len(entries)} URLs)")
    if skipped_noindex:
        print("Skipped (noindex): " + ", ".join(skipped_noindex))
    return 0


if __name__ == "__main__":
    sys.exit(main())
