#!/usr/bin/env python3
"""Loopback-only archive server. No external dependencies, uploads or telemetry."""
import argparse, collections, datetime as dt, functools, http.server, json, pathlib, threading, unicodedata, urllib.parse
from zoneinfo import ZoneInfo
import sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'processing'))
from build_discovery import text_content, safe_snippet
TZ=ZoneInfo('Europe/Berlin');LOCK=threading.Lock();USER_MESSAGES=None;QUERY_CACHE={}
def norm(s):return ''.join(c for c in unicodedata.normalize('NFKD',s.casefold().replace('ı','i')) if not unicodedata.combining(c))
def load_messages():
    """Lazy server-memory cache of user text; never included in browser startup or disk duplicates."""
    global USER_MESSAGES
    if USER_MESSAGES is not None:return USER_MESSAGES
    discovery=json.loads((ROOT/'data/discovery.json').read_text());archive=ROOT/'fixtures';rows=json.loads((ROOT/'data/conversations-index.json').read_text());metadata={r['id']:r for r in rows};messages=[]
    for file in sorted(set(discovery['source_files'].values())):
        for c in json.loads((archive/file).read_text()):
            cid=c.get('id') or c.get('conversation_id')
            if cid not in metadata or archive/file != archive/discovery['source_files'].get(cid,''):continue
            r=metadata[cid]
            for node in (c.get('mapping') or {}).values():
                if not isinstance(node,dict):continue
                m=node.get('message')
                if not isinstance(m,dict) or (m.get('author') or {}).get('role')!='user':continue
                text=text_content(m.get('content') or {})
                if not text.strip():continue
                t=m.get('create_time')
                valid=isinstance(t,(int,float)) and 0<t<4102444800
                date=dt.datetime.fromtimestamp(t,TZ).isoformat() if valid else r['create_date']
                messages.append((cid,date,text,norm(' '.join(text.split())),r['year']))
    USER_MESSAGES=messages;return messages

def first_mention(q):
    query=norm(' '.join(q.split()))
    if not query:return {'count':0}
    with LOCK:
        if query in QUERY_CACHE:return QUERY_CACHE[query]
        hits={}
        for cid,date,text,normalized,year in load_messages():
            if query in normalized and (cid not in hits or dt.datetime.fromisoformat(date).timestamp()<dt.datetime.fromisoformat(hits[cid]['timestamp']).timestamp()):
                # Normalization can change string length. Select an excerpt with a normalization-safe window.
                flat=' '.join(text.split());position=norm(flat).find(query);window=flat[max(0,position-65):position+len(query)+155]
                hits[cid]={'conversation_id':cid,'message_date':date[:10],'timestamp':date,'snippet':safe_snippet(window),'year':year}
        values=sorted(hits.values(),key=lambda r:dt.datetime.fromisoformat(r['timestamp']).timestamp());years=collections.Counter(str(r['year']) for r in values)
        result={'count':len(values),'first':values[0] if values else None,'first_year':min((int(y) for y in years),default=None),'latest_year':max((int(y) for y in years),default=None),'by_year':dict(sorted(years.items()))}
        if len(QUERY_CACHE)>100:QUERY_CACHE.pop(next(iter(QUERY_CACHE)))
        QUERY_CACHE[query]=result;return result
class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
        super().end_headers()
    def log_message(self,*args):pass  # Search queries and titles never go into logs.
    def do_GET(self):
        parsed=urllib.parse.urlparse(self.path)
        host = self.headers.get('Host', '')
        if host not in {f'localhost:{self.server.server_port}', f'127.0.0.1:{self.server.server_port}'}:
            return self.send_json({'error': 'Local host required'}, 403)
        if self.headers.get('Sec-Fetch-Site') == 'cross-site':
            return self.send_json({'error': 'Same-origin access required'}, 403)
        if parsed.path=='/api/health':return self.send_json({'product':'GPT Archive','version':2.1})
        if parsed.path=='/api/first-mention':
            # Prevent other sites using this loopback service to read the private archive.
            origin=self.headers.get('Origin');host=self.headers.get('Host','')
            if self.headers.get('Sec-Fetch-Site')=='cross-site' or (origin and origin!=f'http://{host}'):return self.send_json({'error':'Same-origin access required'},403)
            q=urllib.parse.parse_qs(parsed.query).get('q',[''])[0].strip()
            if len(q)>200:return self.send_json({'error':'Please use a phrase under 200 characters'},400)
            try:return self.send_json(first_mention(q))
            except FileNotFoundError:return self.send_json({'error':'Recovered source files are missing. Explorer search still works; restore the source archive to use First Mention.'},503)
            except Exception:return self.send_json({'error':'Local source verification failed. Check the recovered archive.'},500)
        if parsed.path not in STATIC:
            return self.send_json({'error': 'Resource not available'}, 404)
        return super().do_GET()

    def do_HEAD(self):
        return self.send_json({'error': 'Use GET'}, 405)

    def send_json(self,obj,status=200):
        body=json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode();self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
STATIC = {"/", "/index.html"}
STATIC |= {"/assets/" + name for name in (
    "app.js", "style.css", "core.js", "discovery-v21.js", "exploration-v21.js",
    "search-worker.js", "favicon.svg",
)}
STATIC |= {"/data/" + name for name in (
    "conversations-index.json", "analytics.json", "discovery.json", "category-refinements.json",
    "dormant-topics.json", "search-index.json", "on-this-day-index.json",
    "user-search-exclusions.json", "topic-network.json",
)}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    if not (ROOT / "data/conversations-index.json").is_file():
        parser.error("Run python3 demo.py to generate the fictional index first.")
    with http.server.ThreadingHTTPServer(("127.0.0.1", args.port),
            functools.partial(Handler, directory=str(ROOT))) as server:
        print(f"http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

if __name__ == "__main__":
    main()
