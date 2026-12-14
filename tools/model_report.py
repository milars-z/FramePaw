"""Optional offline, self-contained reading copy. Run after the native masks benchmark."""
import base64
import json
from pathlib import Path
import markdown

root = Path(__file__).resolve().parents[1]
folder = root / '.cache' / 'masks52'
rows = json.loads((folder / 'results.json').read_text(encoding='utf8'))
examples = '<h2>把同一段动作放在一起看</h2>'
for row in rows:
    if row['n'] not in (1, 3, 4):
        continue
    examples += f'<h3>{row["title"]}</h3><div class="pair">'
    for key, label in [('sam', 'SAM 2.1 Tiny'), ('cutie', 'Cutie Base Mega')]:
        raw = (folder / str(row["n"]) / (key + '.gif')).read_bytes()
        src = base64.b64encode(raw).decode('ascii')
        examples += (f'<figure><img alt="{label}" src="data:image/gif;base64,{src}">'
                     f'<figcaption>{label}　·　{row[key]["jump"]:.1f}%</figcaption></figure>')
    license_path = 'publicdomain/' if row['license'].startswith('zero') else 'licenses/'
    examples += (f'</div><small>由 <a href="https://commons.wikimedia.org/wiki/File:{row["source"]}">'
                 f'{row["author"]} 的原片</a>裁短、静音并制作透明 GIF，沿用'
                 f'<a href="https://creativecommons.org/{license_path}{row["license"]}/">'
                 f' CC {row["license"].upper()}</a> 许可。</small>')
text = (root / 'docs' / 'cutie-vs-sam.md').read_text(encoding='utf-8-sig')
body = markdown.markdown(text, extensions=['tables']).replace('<!-- examples -->', examples)
html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>为什么 Cutie 适合宠物动图 · FramePaw</title>
<style>
*{box-sizing:border-box}body{background:#f8f5ed;color:#233530;font:17px/1.85 system-ui,"Microsoft YaHei",sans-serif;margin:0}
main{max-width:970px;margin:auto;background:#fffefa;padding:clamp(20px,5vw,68px);border-top:8px solid #dc5927}
h1,h2,h3{line-height:1.35;letter-spacing:-.025em}h1{font-size:clamp(30px,5vw,48px);margin:0}
h1+p{color:#8a522d;font-size:14px}h1+p+p{background:#e8f4eb;border-left:4px solid #278568;padding:19px}
h2{border-top:1px solid #e5ded2;padding-top:26px;margin-top:44px}h3{font-size:19px;color:#9d421e}
a{color:#146f61;text-underline-offset:4px}table{border-collapse:collapse;font-size:15px;width:100%;display:block;overflow:auto}
th,td{text-align:left;min-width:100px;vertical-align:top;padding:10px 14px;border-bottom:1px solid #e4e0d8}
th{background:#244c43;color:white}tr:nth-child(even){background:#f2f3ef}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:14px}figure{margin:0;text-align:center;background:#eceae2;border-radius:12px}
img{display:block;width:100%;max-width:310px;margin:auto}figcaption{padding:8px;font-weight:650;background:#e5eddf}
small{display:block;margin:12px 0 30px;color:#605953}li{margin:12px 0}
@media print{main{padding:0}h2,h3{break-after:avoid}.pair,table{break-inside:avoid}body{font-size:11pt}table{font-size:9pt}td,th{min-width:0}}
</style><main>""" + body + '</main></html>'
(root / '.cache' / 'opt54' / 'Cutie与SAM分割对比报告.html').write_text(html,encoding='utf8')
