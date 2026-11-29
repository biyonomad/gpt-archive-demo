import json,re,pathlib,collections,datetime,unicodedata,hashlib,uuid
from zoneinfo import ZoneInfo
import argparse
parser=argparse.ArgumentParser(description='Local-only ChatGPT export processing');parser.add_argument('--archive',required=True);parser.add_argument('--output',required=True);parser.add_argument('--extraction-report',required=True);args=parser.parse_args()
ROOT=pathlib.Path(args.archive);OUT=pathlib.Path(args.output);(OUT/'data').mkdir(parents=True,exist_ok=True);(OUT/'assets').mkdir(exist_ok=True)
TZ=ZoneInfo('Europe/Berlin')
def stream_array(path,html=False):
 decoder=json.JSONDecoder();buf='';pos=0;started=False;eof=False
 with open(path,encoding='utf8') as f:
  if html:
   while 'var jsonData = ' not in buf:
    s=f.read(65536)
    if not s:raise ValueError('HTML JSON array not found')
    buf+=s
   buf=buf.split('var jsonData = ',1)[1]
  while True:
   if pos>0:buf=buf[pos:];pos=0
   if not eof:
    s=f.read(1024*1024);buf+=s;eof=not s
   pos=0
   if not started:
    while pos<len(buf) and buf[pos].isspace():pos+=1
    if pos>=len(buf):continue
    if buf[pos]!='[':raise ValueError('Expected JSON list')
    pos+=1;started=True
   while True:
    while pos<len(buf) and (buf[pos].isspace() or buf[pos]==','):pos+=1
    if pos<len(buf) and buf[pos]==']':return
    try:obj,end=decoder.raw_decode(buf,pos)
    except json.JSONDecodeError:
     if eof:raise
     break
    yield obj;pos=end

def norm(s):return ''.join(c for c in unicodedata.normalize('NFKD',s.casefold().replace('ı','i')) if not unicodedata.combining(c))
def tokens(s):return re.findall(r'[^\W_]+(?:[+#][+#]?)?',norm(s),re.UNICODE)
def text_content(content):
 if isinstance(content,str):return content
 if isinstance(content,list):return '\n'.join(filter(None,(text_content(x) for x in content)))
 if isinstance(content,dict):
  # Only explicit textual fields; asset URLs, IDs and metadata are not words.
  return '\n'.join(text_content(v) for k,v in content.items() if k in ('parts','text','transcript','transcription','caption'))
 return ''
def validtime(t):
 try:
  t=float(t)
  if 0<t<4102444800:return t
 except (TypeError,ValueError):pass
 return None
def date(t):return datetime.datetime.fromtimestamp(t,TZ).isoformat() if t else None
rules={
'MedTech / Quality / Regulatory':'capa|design quality|iso 13485|iso 14971|fda|mdr|medical device|medtech|quality assurance|quality management|regulatory|validation|verification|risk management|qualitatsmanagement|qualitatssicherung|tibbi cihaz|quality engineer|sop|audit|dhr|dhf',
'Career / Jobs / Salary':'salary|gehalt|bewerbung|lebenslauf|interview|job|jobs|career|kariyer|maas|recruiter|recruitment|resume|cover letter|hiring|employment|is basvurusu|stellenausschreibung|arbeitsvertrag|performance review',
'LinkedIn / Personal Brand':'linkedin|personal brand|kisisel marka|thought leadership',
'YouTube / Content Creation':'youtube|thumbnail|vidiq|video script|content creation|icerik uret|shorts|faceless|higgsfield|video editing|kanal|video senaryo',
'AI / ChatGPT / Codex / Automation':'chatgpt|codex|openai|claude|gemini|llm|artificial intelligence|yapay zeka|automation|otomasyon|agent|mcp|prompt|ai tool|gpt|n8n',
'Programming / Software Projects':'python|javascript|typescript|react|nextjs|next.js|github|gitlab|programming|yazilim|coding|debug|api|sql|database|docker|vercel|html|css|nodejs|app development|supabase',
'Germany / Bureaucracy / Immigration':'niederlassungserlaubnis|aufenthalt|einburgerung|auslander|citizenship|vatandaslik|oturum|vize|visa|immigration|burgeramt|anmeldung|blue card|blau karte|blaue karte|almanya|germany|bureaucracy|burokrasi|elterngeld|kindergeld',
'Finance / Banking / Budget':'bank|banking|budget|butce|kredi|credit|schufa|investment|yatirim|finanz|finance|steuer|tax|vergi|konto|ing diba|commerzbank|sparkasse|borsa|etf|bitcoin|savings|banka|n26',
'Family / Parenting / Baby':'baby|bebek|parenting|ebeveyn|cocuk|child|children|pregnancy|hamile|gebelik|dogum|geburt|familie|family|emzir|kindergarten|kita|oath',
'Relationship / Marriage':'marriage|evlilik|relationship|iliski|esim|karim|wife|husband|divorce|bosanma|couple|partner|heirat|ehe|sevgili',
'Health':'health|saglik|doctor|doktor|hospital|hastane|disease|hastalik|symptom|semptom|ilac|medication|pain|agri|tedavi|therapy|therapie|psikolog|anxiety|depression|kan tahlili|blood test',
'Fitness / Nutrition':'fitness|workout|gym|training plan|antrenman|egzersiz|nutrition|beslenme|diet|diyet|protein|calorie|kalori|kilo|weight loss|muscle|kas gelis|creatine|kreatin',
'Food / Cooking / Shopping':'recipe|tarif|cooking|yemek|food|alisveris|shopping|supermarket|market|rewe|edeka|aldi|lidl|kahve|coffee|restaurant|restoran|pisir|kofte|pizza',
'Travel':'travel|seyahat|tatil|holiday|vacation|antalya|hotel|otel|flight|ucus|flug|booking|airbnb|tourism|turizm|istanbul|kapadokya',
'Cars / Transport':'car|cars|araba|otomobil|auto|bmw|mercedes|volkswagen|audi|tesla|ehliyet|fuhrerschein|transport|ulasim|bahn|train|tren|bisiklet|bicycle|tuv',
'Technology / Apple':'apple|iphone|ipad|macbook|imac|macos|icloud|airpods|watch|laptop|computer|bilgisayar|monitor|wifi|router|samsung|telefon|phone',
'Languages / Translation':'translation|translate|ceviri|cevir|ubersetzen|ubersetzung|deutsch|almanca|english|ingilizce|turkce|grammar|gramer|language|vocabulary|sprach|b1|b2|c1',
'Social Media / Instagram':'instagram|tiktok|social media|sosyal medya|reels|facebook|twitter|threads',
'Legal / Insurance':'insurance|sigorta|versicherung|legal|hukuk|avukat|anwalt|recht|mahkeme|court|haftpflicht|rechtsschutz|contract|sozlesme|aok|tk|krankenkasse',
'Home / Household':'home|household|ev|wohnung|miete|rent|kira|mobilya|furniture|ikea|temizlik|cleaning|tas inma|tasinma|umzug|heizung|washing machine|camasir|bul asik|bulasik|elektrik|strom',
'Miscellaneous':''}
compiled={k:[(w,re.compile(r'(?<!\w)'+re.escape(w)+r'(?!\w)' if ' ' not in w else re.escape(w))) for w in v.split('|') if w] for k,v in rules.items()}
stop=set(tokens('bir bu ve ile icin ama daha cok gibi nasil neden nedir hangi bana bunu ben sen var yok ne mi da de the a an and or to of in is it that this for with on as be are was you i my me from can do how what please thanks thank merhaba lutfen simdi yap en also ist die der das und ich du es sie ein eine im den dem mit fur zu auf nicht als von wir um auch wird werden haben habe aber beni benim kadar sonra once tum her hem so at your about we our all have has will would should could just using use want need let say get yapar misin benim benimle evet hayir'))
quality=collections.Counter();convs={};fingerprints=collections.defaultdict(list);source_counts={};html_ids=[];html_hashes={};sources=[]
for p in sorted(ROOT.glob('conversations-*.json')):
 count=0
 for c in stream_array(p):
  count+=1;quality['source_records']+=1
  if not isinstance(c,dict):quality['invalid_records']+=1;continue
  cid=c.get('id') or c.get('conversation_id')
  if not cid:quality['missing_conversation_id']+=1;cid='missing-'+hashlib.sha256(json.dumps(c,sort_keys=True).encode()).hexdigest()[:24]
  if cid in convs:
   quality['duplicate_conversation_records']+=1
   old=convs[cid]
   if (validtime(c.get('update_time')) or 0,len(c.get('mapping',{})))<=(validtime(old.get('update_time')) or 0,len(old.get('mapping',{}))):continue
  convs[cid]=c
 source_counts[p.name]=count;sources.append(p.name)
for c in (stream_array(ROOT/'chat.html',True) if (ROOT/'chat.html').is_file() else ()):
 cid=c.get('id') or c.get('conversation_id');html_ids.append(cid);html_hashes[cid]=hashlib.sha256(json.dumps(c,sort_keys=True,separators=(',',':')).encode()).hexdigest()
quality['html_json_content_mismatches']=sum(html_hashes.get(cid)!=hashlib.sha256(json.dumps(c,sort_keys=True,separators=(',',':')).encode()).hexdigest() for cid,c in convs.items())
quality['html_records']=len(html_ids);quality['html_ids_missing_in_json']=len(set(html_ids)-set(convs));quality['json_ids_missing_in_html']=len(set(convs)-set(html_ids))
records=[];postings=collections.defaultdict(list);daily=collections.defaultdict(lambda:{'conversations':0,'messages':0,'words':0});monthly=collections.defaultdict(lambda:{'conversations':0,'messages':0,'words':0,'cohort_messages':0,'cohort_words':0});yearly=collections.defaultdict(lambda:{'conversations':0,'messages':0,'words':0});cy=collections.defaultdict(lambda:collections.defaultdict(lambda:{'conversations':0,'messages':0,'words':0}));cm=collections.defaultdict(collections.Counter);hours=[0]*24;week=[0]*7;activity_year=collections.defaultdict(lambda:{'hour':[0]*24,'weekday':[0]*7});cats=collections.Counter();category_scores=collections.Counter();uuid_ok=0
for idx,(cid,c) in enumerate(convs.items()):
 mp=c.get('mapping') or {};cur=c.get('current_node');nq=collections.Counter();all_m={};branch_users=[];attached=False;filerefs=set();types=collections.Counter();children=collections.Counter();seenids=set()
 for key,n in mp.items():
  if not isinstance(n,dict):quality['invalid_nodes']+=1;continue
  if n.get('parent'):children[n['parent']]+=1
  if n.get('parent') and n['parent'] not in mp:quality['missing_parent_references']+=1
  m=n.get('message')
  if not m:quality['null_message_nodes']+=1;continue
  if not isinstance(m,dict):quality['invalid_message_nodes']+=1;continue
  mid=m.get('id') or key
  if mid in seenids:quality['duplicate_message_ids_in_tree']+=1
  seenids.add(mid);all_m[key]=m;types[m.get('content',{}).get('content_type')]+=1
  role=m.get('author',{}).get('role');content=m.get('content',{});meta=m.get('metadata') or {}
  if role=='user':branch_users.append(text_content(content))
  blob=json.dumps(content,ensure_ascii=False)
  if meta.get('attachments') or 'asset_pointer' in blob or 'file-service://' in blob:attached=True
  for at in meta.get('attachments',[]):
   if isinstance(at,dict):filerefs.add(at.get('id') or at.get('name') or at.get('file_id') or '')
  if any(meta.get(k) or m.get(k) or n.get(k) for k in ('is_deleted','deleted','is_visually_hidden_from_conversation')):nq['deleted_or_hidden_nodes']+=1
 quality['branch_points']+=sum(v>1 for v in children.values());quality['conversations_with_branches']+=any(v>1 for v in children.values())
 if cur not in mp:
  quality['missing_current_node']+=1
  leaves=[k for k in mp if k not in children]
  cur=max(leaves,key=lambda k:validtime((mp[k].get('message') or {}).get('create_time')) or 0) if leaves else None
  nq['fallback_path']=1
 path=[];visited=set()
 while cur is not None:
  if cur in visited:quality['tree_cycles']+=1;break
  if cur not in mp:break
  visited.add(cur);path.append(cur);cur=mp[cur].get('parent')
 path.reverse();quality['off_path_message_nodes']+=sum(k not in visited for k in all_m)
 counted=[];active_ids=set();us=[];msg_times=[];usercount=assistantcount=words=0
 for k in path:
  m=all_m.get(k)
  if not m:continue
  mid=m.get('id') or k
  if mid in active_ids:quality['duplicate_message_ids_on_path']+=1;continue
  active_ids.add(mid);role=m.get('author',{}).get('role');content=m.get('content',{});ctype=content.get('content_type');meta=m.get('metadata') or {}
  if any(meta.get(x) or m.get(x) or mp[k].get(x) for x in ('is_deleted','deleted','is_visually_hidden_from_conversation')):
   quality['excluded_deleted_or_hidden_messages']+=1;continue
  if ctype in ('thoughts','reasoning_recap','reasoning'):
   quality['excluded_reasoning_nodes']+=1;continue
  if role not in ('user','assistant'):quality['excluded_other_roles']+=1;continue
  txt=text_content(content);media=ctype not in ('text',None) or meta.get('attachments')
  if not txt.strip() and not media:quality['excluded_empty_message_nodes']+=1;continue
  wc=len(re.findall(r'\b\w+\b',txt,re.UNICODE));words+=wc
  usercount+=role=='user';assistantcount+=role=='assistant'
  if role=='user':us.append(txt)
  t=validtime(m.get('create_time'));counted.append((t,wc))
  if not t:quality['counted_messages_missing_timestamps']+=1;continue
  msg_times.append(t);dt=datetime.datetime.fromtimestamp(t,TZ);d=dt.date().isoformat();mo=d[:7];yr=d[:4]
  daily[d]['messages']+=1;daily[d]['words']+=wc;monthly[mo]['messages']+=1;monthly[mo]['words']+=wc;yearly[yr]['messages']+=1;yearly[yr]['words']+=wc;hours[dt.hour]+=1;week[dt.weekday()]+=1;activity_year[yr]['hour'][dt.hour]+=1;activity_year[yr]['weekday'][dt.weekday()]+=1
 create=validtime(c.get('create_time'));update=validtime(c.get('update_time'))
 if not create:
  quality['missing_creation_timestamps']+=1;create=min(msg_times) if msg_times else None;nq['inferred_creation']=int(bool(create))
 if not update:quality['missing_update_timestamps']+=1;update=max(msg_times) if msg_times else create;nq['inferred_update']=int(bool(update))
 if update and create and update<create:quality['update_before_creation']+=1
 title=c.get('title') or '(Untitled)';title_n=norm(title);user_n=norm('\n'.join(us));scores=[];matched=[]
 for cat,phrases in compiled.items():
  hits=[];score=0
  for w,rx in phrases:
   t=len(rx.findall(title_n));b=len(rx.findall(user_n))
   if t or b:score+=t*6+min(b,5);hits.append(w)
  if score:scores.append((score,cat,hits))
 scores.sort(key=lambda x:-x[0]);primary=scores[0][1] if scores else 'Miscellaneous';secondary=scores[1][1] if len(scores)>1 else None
 tags=[w for _,_,hs in scores[:3] for w in hs][:10]
 freq=collections.Counter(w for w in tokens(title+' '+' '.join(us)) if len(w)>3 and w not in stop and not w.isdigit())
 keywords=[w for w,_ in freq.most_common(8)]
 try:uuid.UUID(str(cid));link='https://chatgpt.com/c/'+str(cid);uuid_ok+=1
 except (ValueError,TypeError):link=None;quality['invalid_link_ids']+=1
 ds=date(create);last=date(update);y=ds[:4] if ds else None;mo=ds[:7] if ds else None;day=ds[:10] if ds else None
 span=(max(msg_times)-min(msg_times))/86400 if msg_times else None
 r={'id':cid,'title':title,'create_date':ds,'last_update':last,'year':int(y) if y else None,'month':int(ds[5:7]) if ds else None,'day':int(ds[8:10]) if ds else None,'date':day,'message_count':usercount+assistantcount,'user_message_count':usercount,'assistant_message_count':assistantcount,'word_count':words,'conversation_span_days':round(span,4) if span is not None else None,'archived':bool(c.get('is_archived')),'attachments':attached,'file_reference_count':len(filerefs-{''}),'category':primary,'secondary_category':secondary,'tags':list(dict.fromkeys(tags)),'keywords':keywords,'url':None,'tree_nodes':len(mp),'off_path_messages':sum(k not in visited for k in all_m),'quality_flags':dict(nq)}
 records.append(r);cats[primary]+=1
 if not r['message_count']:quality['empty_conversations']+=1
 if not mp:quality['invalid_empty_mappings']+=1
 if day:
  daily[day]['conversations']+=1;monthly[mo]['conversations']+=1;monthly[mo]['cohort_messages']+=r['message_count'];monthly[mo]['cohort_words']+=words;yearly[y]['conversations']+=1;cy[y][primary]['conversations']+=1;cy[y][primary]['messages']+=r['message_count'];cy[y][primary]['words']+=words;cm[mo][primary]+=1
 # All user branches searchable; title and user tokens only. No full transcript in dashboard.
 for term in set(tokens(title+' '+' '.join(branch_users))):postings[term].append(idx)
 signature=hashlib.sha256(('\n'.join(us)).encode()).hexdigest()
 if us:fingerprints[signature].append(cid)
quality['identical_user_text_groups_different_ids']=sum(len(v)>1 for v in fingerprints.values());quality['identical_user_text_extra_records']=sum(len(v)-1 for v in fingerprints.values() if len(v)>1)
if monthly:
 first=min(monthly);last=max(monthly);yy,mm=map(int,first.split('-'))
 while f'{yy:04d}-{mm:02d}'<=last:
  monthly[f'{yy:04d}-{mm:02d}'];cm[f'{yy:04d}-{mm:02d}']
  mm+=1
  if mm==13:yy+=1;mm=1
for mo,v in monthly.items():v['average_messages']=v['cohort_messages']/v['conversations'] if v['conversations'] else None;v['average_words']=v['cohort_words']/v['conversations'] if v['conversations'] else None
for y,rows in cy.items():
 for cat,v in rows.items():v['percentage']=v['conversations']/yearly[y]['conversations']*100
summary={'total_conversations':len(records),'total_messages':sum(r['message_count'] for r in records),'user_messages':sum(r['user_message_count'] for r in records),'assistant_messages':sum(r['assistant_message_count'] for r in records),'total_words':sum(r['word_count'] for r in records),'first_conversation':min((r['create_date'] for r in records if r['create_date']),default=None),'latest_conversation':max((r['create_date'] for r in records if r['create_date']),default=None),'latest_activity':max((r['last_update'] for r in records if r['last_update']),default=None),'active_days':len(daily),'archived_conversations':sum(r['archived'] for r in records),'attachment_conversations':sum(r['attachments'] for r in records),'links_generated':0}
summary['average_conversations_per_active_day']=len(records)/len(daily)
extraction=json.load(open(args.extraction_report))
methods={'timezone':'Europe/Berlin (DST included)','messages':'Walk current_node → parent → root, reverse and deduplicate message IDs; only nonempty visible user/assistant messages; textless multimodal/attachment messages count. Exclude thoughts, reasoning_recap, other roles, deleted/hidden and null nodes. Off-path alternatives do not count. Missing current_node falls back to latest timestamp leaf and is flagged.','words':'Unicode \\b\\w+\\b tokens from explicit textual content fields of counted messages; file names, IDs, metadata, binary media and hidden reasoning excluded.','dates':'Conversations grouped by creation date; messages/words grouped by actual message timestamp. Missing conversation dates inferred from selected message timestamps and flagged. Missing message timestamps excluded from hourly/daily/monthly activity only.','active_days':'Union of days with conversation creation or at least one counted message.','span':'Latest minus earliest timestamped counted message on selected path; administrative update_time excluded.','search':'Normalized Unicode token postings for titles and all user-message branches. Multi-term AND, substring matching within tokens; no phrase-position guarantee. Full conversation text not included.','classification':'Deterministic keyword rules; title matches ×6, user matches capped at 5 per keyword; highest score primary, next score secondary. Categories inferred, not ground truth. Full rules shipped with processing script.','duplicates':'Deduplicate same conversation ID, prefer newest update_time then largest mapping. Identical text with different IDs is flagged but retained.','links':'External conversation links are omitted in this edition.','coverage':'Counts derive from the supplied fictional JSON shards.'}
analytics={'summary':summary,'by_year':dict(sorted(yearly.items())),'by_month':dict(sorted(monthly.items())),'daily_activity':dict(sorted(daily.items())),'activity_by_weekday':week,'activity_by_hour':hours,'activity_by_year':dict(activity_year),'categories_by_year':{y:dict(v) for y,v in sorted(cy.items())},'category_evolution':{m:dict(v) for m,v in sorted(cm.items())},'top_categories':cats.most_common(),'top_message_conversations':sorted(range(len(records)),key=lambda i:-records[i]['message_count'])[:20],'top_word_conversations':sorted(range(len(records)),key=lambda i:-records[i]['word_count'])[:20],'top_span_conversations':sorted(range(len(records)),key=lambda i:-(records[i]['conversation_span_days'] or 0))[:20],'most_active_days':sorted(daily.items(),key=lambda x:(-x[1]['conversations'],-x[1]['messages']))[:20],'most_active_months':sorted(monthly.items(),key=lambda x:(-x[1]['conversations'],-x[1]['messages']))[:20],'data_quality':dict(quality),'methods':methods,'sources':source_counts,'extraction':extraction,'category_list':list(rules),'link_samples':[r['id'] for r in records if r['url']][:3]}
def write(name,obj):
 with (OUT/'data'/name).open('w') as f:json.dump(obj,f,ensure_ascii=False,separators=(',',':'))
write('conversations-index.json',records);write('search-index.json',{'version':1,'fields':['title','all user branches'],'normalization':'NFKD, casefold, strip combining marks, dotless i → i','terms':dict(sorted(postings.items()))});write('analytics.json',analytics)
json.dump({'summary':summary,'quality':dict(quality),'sources':source_counts,'top_categories':cats.most_common(10),'search_terms':len(postings)},(OUT/'data/processing-summary.json').open('w'),ensure_ascii=False,indent=2)
print(json.dumps({'summary':summary,'quality':dict(quality),'sources':source_counts,'search_terms':len(postings)},indent=2))
