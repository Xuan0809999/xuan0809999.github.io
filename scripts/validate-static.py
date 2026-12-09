"""Check HTML local resources, inline/external JS syntax and Gene Studio JSON."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
import json
import subprocess

ROOT = Path(__file__).resolve().parents[1]
errors = []
references = 0
scripts = 0


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.path = path
        self.inline = None
        self.module = False

    def handle_starttag(self, tag, attrs):
        global references
        attrs = dict(attrs)
        for key in ('src', 'href', 'srcset'):
            raw = attrs.get(key)
            if not raw:
                continue
            values = [raw] if key != 'srcset' else [v.strip().split()[0] for v in raw.split(',') if v.strip()]
            for value in values:
                url = urlsplit(value)
                if url.scheme or url.netloc or not url.path:
                    continue
                references += 1
                target = (ROOT / unquote(url.path).lstrip('/') if url.path.startswith('/') else self.path.parent / unquote(url.path))
                if target.is_dir():
                    target /= 'index.html'
                if not target.is_file():
                    errors.append(f'{self.path.relative_to(ROOT)}: missing {value}')
        if tag == 'script' and not attrs.get('src') and attrs.get('type', '') in ('', 'text/javascript', 'application/javascript', 'module'):
            self.inline = []
            self.module = attrs.get('type') == 'module'

    def handle_data(self, data):
        if self.inline is not None:
            self.inline.append(data)

    def handle_endtag(self, tag):
        if tag == 'script' and self.inline is not None:
            check_js(None, str(self.path.relative_to(ROOT)), ''.join(self.inline), self.module)
            self.inline = None


def check_js(path, label, source=None, module=False):
    global scripts
    command = ['node', '--check', str(path)] if path else ['node', '--check', '--input-type=' + ('module' if module else 'commonjs')]
    result = subprocess.run(command, input=source, capture_output=True, text=True, encoding='utf-8')
    scripts += 1
    if result.returncode:
        errors.append(label + ': ' + result.stderr)


pages = list(ROOT.rglob('*.html'))
for path in pages:
    Page(path).feed(path.read_text(encoding='utf-8-sig'))
for path in ROOT.rglob('*.js'):
    check_js(path, str(path.relative_to(ROOT)))
data = json.loads((ROOT / 'labs/gene-studio-data.json').read_text(encoding='utf-8'))
assert data['meta']['tests_count'] == 161
print(f'HTML: {len(pages)}; local references: {references}; JS syntax: {scripts}; JSON: OK')
if errors:
    print('\n'.join(errors))
    raise SystemExit(1)
print('PASS: no missing local src/href/srcset files; all JavaScript syntax checks passed.')
