#!/usr/bin/env python3
"""Derive V2 memories from V1 metadata. Never changes counts, categories or sources."""
import argparse, collections, datetime as dt, json, pathlib, re, unicodedata
from zoneinfo import ZoneInfo
TZ=ZoneInfo('Europe/Berlin')
DEFAULT_ARCHIVE='fixtures'
def text_content(content):
    if isinstance(content,str): return content
    if isinstance(content,list): return '\n'.join(filter(None,map(text_content,content)))
    if isinstance(content,dict): return '\n'.join(text_content(v) for k,v in content.items() if k in ('parts','text','transcript','transcription','caption'))
    return ''
def safe_snippet(text, limit=220):
    text=re.sub(r'(?i)\b(?:sk-[a-z0-9_-]{12,}|ghp_[a-z0-9]{16,}|AIza[a-z0-9_-]{20,}|Bearer\s+[a-z0-9._-]{12,})','[credential redacted]',text)
    text=re.sub(r'(?im)\b(password|passwd|api[_ -]?key|secret|access[_ -]?token|şifre|sifre)\s*[:=]\s*[^\s,;]+',r'\1: [redacted]',text)
    text=re.sub(r'-----BEGIN [^-]*PRIVATE KEY-----.*?-----END [^-]*PRIVATE KEY-----','[private key redacted]',text,flags=re.S)
    text=re.sub(r'\s+',' ',text).strip()
    if len(text)>limit: text=text[:limit].rsplit(' ',1)[0]+'…'
    return text

def derive(root,archive):
    rows=json.loads((root/'data/conversations-index.json').read_text())
    overlay_path=root/'data/category-refinements.json'
    if overlay_path.exists():
        overrides=json.loads(overlay_path.read_text())['primary_overrides']
        rows=[{**r,'category':overrides.get(r['id'],r['category'])} for r in rows]
    byid={r['id']:r for r in rows}
    snippets={};activity=collections.defaultdict(set);sources={};exclusions=collections.defaultdict(list);positions={r['id']:i for i,r in enumerate(rows)}
    def tokens(text):
        normalized=''.join(c for c in unicodedata.normalize('NFKD',text.casefold().replace('ı','i')) if not unicodedata.combining(c))
        return set(re.findall(r'[^\W_]+(?:[+#][+#]?)?',normalized,re.UNICODE))
    previous=json.loads((root/'data/discovery.json').read_text()) if (root/'data/discovery.json').exists() else None
    source_paths=sorted({pathlib.Path(previous['source_archive'])/f for f in previous['source_files'].values()}) if previous else sorted(archive.glob('conversations-*.json'))
    for path in source_paths:
        for c in json.loads(path.read_text()):
            cid=c.get('id') or c.get('conversation_id')
            if cid not in byid or (previous and pathlib.Path(previous['source_archive'])/previous['source_files'][cid] != path): continue
            sources[cid]=str(path);mp=c.get('mapping') or {};cur=c.get('current_node')
            userterms=tokens(' '.join(text_content(n.get('message',{}).get('content',{})) for n in mp.values() if isinstance(n,dict) and isinstance(n.get('message'),dict) and (n['message'].get('author') or {}).get('role')=='user'))
            for term in tokens(byid[cid]['title'])-userterms:exclusions[term].append(positions[cid])
            if cur not in mp:
                parents={n.get('parent') for n in mp.values() if isinstance(n,dict)}
                leaves=[k for k in mp if k not in parents]
                cur=max(leaves,key=lambda k:float((mp[k].get('message') or {}).get('create_time') or 0),default=None)
            pathkeys=[];visited=set()
            while cur in mp and cur not in visited:
                visited.add(cur);pathkeys.append(cur);cur=mp[cur].get('parent')
            candidates=[];seen=set();activity[byid[cid]['date']].add(cid)
            for k in reversed(pathkeys):
                n=mp[k];m=n.get('message')
                if not isinstance(m,dict):continue
                mid=m.get('id') or k
                if mid in seen:continue
                seen.add(mid);meta=m.get('metadata') or {};content=m.get('content') or {};role=(m.get('author') or {}).get('role')
                if any(meta.get(x) or m.get(x) or n.get(x) for x in ('is_deleted','deleted','is_visually_hidden_from_conversation')):continue
                if content.get('content_type') in ('thoughts','reasoning_recap','reasoning') or role not in ('user','assistant'):continue
                txt=text_content(content)
                if not txt.strip() and content.get('content_type') in ('text',None) and not meta.get('attachments'):continue
                t=m.get('create_time')
                if isinstance(t,(int,float)) and 0<t<4102444800:activity[dt.datetime.fromtimestamp(t,TZ).date().isoformat()].add(cid)
                if role=='user' and txt.strip():candidates.append(txt)
            chosen=next((s for s in candidates if len(s.strip())>=30 and len(s.split())>=5),next(iter(candidates),''))
            snippets[cid]=safe_snippet(chosen)
    assert len(sources)==len(rows),'Missing recovered source records'
    index=collections.defaultdict(list)
    for r in rows:
        index[r['date'][5:]].append(dict(conversation_id=r['id'],title=r['title'],created_date=r['date'],created_timestamp=r['create_date'],year=r['year'],month=r['month'],day=r['day'],primary_category=r['category'],secondary_category=r['secondary_category'],message_count=r['message_count'],user_message_count=r['user_message_count'],word_count=r['word_count'],short_snippet=snippets.get(r['id'],''),chatgpt_url=r['url']))
    for values in index.values():values.sort(key=lambda r:-(r['user_message_count']*3+r['message_count']+r['word_count']/250))
    def write(name,obj):(root/'data'/name).write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':')))
    write('on-this-day-index.json',dict(sorted(index.items())))
    write('user-search-exclusions.json',dict(exclusions))
    write('discovery.json',{'version':2,'snippets':snippets,'day_conversations':{d:sorted(ids) for d,ids in sorted(activity.items()) if d},'source_files':sources,'source_archive':str(archive)})
    result={'indexed_conversations':len(rows),'unique_month_day_keys':len(index),'index_bytes':(root/'data/on-this-day-index.json').stat().st_size,'discovery_bytes':(root/'data/discovery.json').stat().st_size}
    print(json.dumps(result));return result
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--project',default=str(pathlib.Path(__file__).resolve().parent.parent));p.add_argument('--archive',default=DEFAULT_ARCHIVE);a=p.parse_args();derive(pathlib.Path(a.project),pathlib.Path(a.archive))
