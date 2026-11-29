"""Reproducible V2.1 metadata overlay, category audit, real network and trend windows.
All corpus inspection is local. V1 records, analytics, postings and raw sources are read-only.
"""
import argparse, collections, datetime as dt, hashlib, json, math, pathlib, random, re, unicodedata

def normalize(s):
    return ''.join((c for c in unicodedata.normalize('NFKD', s.casefold().replace('ı', 'i')) if not unicodedata.combining(c)))

def month_start(date, months_back):
    y, m = map(int, date[:7].split('-'))
    n = y * 12 + m - 1 - months_back
    return f'{n // 12:04d}-{n % 12 + 1:02d}-01'

def build(root, changed_ids=None):

    def read(name):
        return json.loads((root / 'data' / name).read_text())

    def write(name, obj):
        path = root / 'data' / name
        temporary = path.with_suffix(path.suffix + '.tmp')
        temporary.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')))
        temporary.replace(path)
    rows = read('conversations-index.json')
    a = read('analytics.json')
    d = read('discovery.json')
    expected = a['summary']
    assert len(rows) == expected['total_conversations'] and sum(r['message_count'] for r in rows) == expected['total_messages'] and sum(r['user_message_count'] for r in rows) == expected['user_messages'] and sum(r['assistant_message_count'] for r in rows) == expected['assistant_messages'] and sum(r['word_count'] for r in rows) == expected['total_words'] and len(d['day_conversations']) == expected['active_days'], 'STOP: metadata totals differ from analytics'
    previous = read('category-reclassification-audit.json') if (root/'data/category-reclassification-audit.json').exists() else {}
    previous_overlay = read('category-refinements.json')['primary_overrides'] if (root/'data/category-refinements.json').exists() else {}
    rules = json.loads((root / 'processing/category_rules.json').read_text())
    original = collections.Counter((r['category'] for r in rows))
    misc = [r for r in rows if r['category'] == 'Miscellaneous' and (changed_ids is None or r['id'] in changed_ids)]
    audit = [entry for entry in previous.get('changes',[]) if changed_ids is not None and entry['conversation_id'] not in changed_ids]
    candidates = {}
    review = [entry for entry in previous.get('all_miscellaneous_review',[]) if changed_ids is not None and entry['conversation_id'] not in changed_ids]
    from build_discovery import text_content, safe_snippet
    first_users = {}
    misc_ids = {r['id'] for r in misc}
    archive = pathlib.Path(d['source_archive'])
    for shard in sorted({archive/d['source_files'][cid] for cid in misc_ids}):
        for c in json.loads(shard.read_text()):
            cid = c.get('id') or c.get('conversation_id')
            if cid not in misc_ids or archive/d['source_files'][cid] != shard:
                continue
            mp = c.get('mapping') or {}
            cur = c.get('current_node')
            path = []
            visited = set()
            while cur in mp and cur not in visited:
                visited.add(cur)
                path.append(cur)
                cur = mp[cur].get('parent')
            user = []
            for key in reversed(path):
                node = mp[key]
                m = node.get('message') or {}
                meta = m.get('metadata') or {}
                if (m.get('author') or {}).get('role') != 'user' or any((meta.get(k) or m.get(k) or node.get(k) for k in ('is_deleted', 'deleted', 'is_visually_hidden_from_conversation'))):
                    continue
                text = text_content(m.get('content') or {}).strip()
                if text:
                    user.append(text)
            first_users[cid] = next((t for t in user if len(t) >= 30 and len(t.split()) >= 5), next(iter(user), ''))[:1600]
    for r in misc:
        fields = {'title': normalize(r['title']), 'keywords': normalize(' '.join(r['keywords'] + r['tags'])), 'first_user': normalize(first_users.get(r['id'], d['snippets'].get(r['id'], '')))}
        scores = []
        for cat, patterns in rules['rules'].items():
            evidence = []
            score = 0
            for pattern in patterns:
                rx = re.compile('(?<!\\w)(?:' + pattern + ')\\w*(?!\\w)')
                matched = [field for field, text in fields.items() if rx.search(text)]
                if matched:
                    value = sum(({'title': 8, 'keywords': 2, 'first_user': 3}[field] for field in matched))
                    score += value
                    evidence.append({'rule': pattern, 'fields': matched})
            if evidence:
                scores.append((score, cat, evidence))
        scores.sort(key=lambda x: (-x[0], x[1]))
        winner = scores[0] if scores else None
        runner = scores[1][0] if len(scores) > 1 else 0
        qualifies = bool(winner and winner[0] >= rules['minimum_score'] and (winner[0] - runner >= rules['minimum_margin']) and (any(('title' in x['fields'] for x in winner[2])) or len(winner[2]) >= 2))
        review.append({'conversation_id': r['id'], 'title': r['title'], 'keywords': r['keywords'], 'short_snippet': d['snippets'].get(r['id'], ''), 'secondary_category': r['secondary_category'], 'candidate_category': winner[1] if winner else None, 'score': winner[0] if winner else 0, 'runner_up_score': runner, 'accepted': qualifies, 'evidence': winner[2] if winner else []})
        if qualifies:
            candidates[r['id']] = winner
    if changed_ids is not None:
        a['category_list'] = list(dict.fromkeys(a['category_list'] + list(previous_overlay.values())))
    new_counts = collections.Counter((cat for _, cat, _ in candidates.values() if cat not in a['category_list']))
    allowed_new = {c for c, n in new_counts.items() if n >= rules['new_category_minimum']}
    overlay = {cid:cat for cid,cat in previous_overlay.items() if changed_ids is not None and cid not in changed_ids}
    for r in misc:
        winner = candidates.get(r['id'])
        if not winner:
            continue
        score, cat, evidence = winner
        if cat not in a['category_list'] and cat not in allowed_new:
            continue
        overlay[r['id']] = cat
        audit.append({'conversation_id': r['id'], 'title': r['title'], 'old_primary_category': 'Miscellaneous', 'new_primary_category': cat, 'secondary_category': r['secondary_category'], 'classification_reason': f"Deterministic local rule score {score}; strong title evidence or at least two distinct contextual rules in metadata and the first meaningful visible user message; winning margin ≥ {rules['minimum_margin']}.", 'matched_keywords_or_rules': evidence})
    for entry in review:
        if changed_ids is not None and entry['conversation_id'] not in changed_ids:
            continue
        candidate_accepted = entry['accepted']
        entry['accepted'] = entry['conversation_id'] in overlay
        entry['decision'] = 'Reassigned with direct topic evidence' if entry['accepted'] else 'New cluster below three qualifying conversations' if candidate_accepted else 'Insufficient or competing topic evidence'
        first = first_users.get(entry['conversation_id'], '')
        first_normal = normalize(first)
        match = None
        for evidence in entry['evidence']:
            if 'first_user' in evidence['fields']:
                match = re.search('(?<!\\w)(?:' + evidence['rule'] + ')\\w*', first_normal)
                if match:
                    break
        position = match.start() if match else 0
        entry['evidence_excerpt'] = safe_snippet(first[max(0, position - 60):position + 160])
    effective = [{**r, 'category': overlay.get(r['id'], r['category'])} for r in rows]
    counts = collections.Counter((r['category'] for r in effective))
    changed_counts = collections.Counter(overlay.values())
    cat_list = [c for c in a['category_list'] if counts[c]] + sorted(allowed_new)
    cy = collections.defaultdict(lambda: collections.defaultdict(lambda: {'conversations': 0, 'messages': 0, 'words': 0}))
    cm = collections.defaultdict(collections.Counter)
    for r in effective:
        v = cy[str(r['year'])][r['category']]
        v['conversations'] += 1
        v['messages'] += r['message_count']
        v['words'] += r['word_count']
        cm[r['date'][:7]][r['category']] += 1
    for year, cs in cy.items():
        for v in cs.values():
            v['percentage'] = 100 * v['conversations'] / a['by_year'][year]['conversations']
    write('category-refinements.json', {'version': '2.1', 'rules_version': rules['version'], 'primary_overrides': overlay, 'category_analytics': {'category_list': cat_list, 'top_categories': counts.most_common(), 'categories_by_year': dict(cy), 'category_evolution': {m: dict(cm[m]) for m in a['category_evolution']}}})
    all_new = allowed_new | set(previous.get('summary',{}).get('new_categories',{}))
    summary = {'before': original['Miscellaneous'], 'after': counts['Miscellaneous'], 'reduction_percent': round(100 * len(overlay) / max(1, original['Miscellaneous']), 2), 'reassigned_existing': sum((n for c, n in changed_counts.items() if c not in all_new)), 'reassigned_new': sum((n for c, n in changed_counts.items() if c in all_new)), 'new_categories': {c: counts[c] for c in sorted(all_new) if counts[c]}, 'destination_counts': dict(changed_counts), 'reviewed': len(review), 'reviewed_this_update': len(misc), 'rules_sha256': hashlib.sha256((root / 'processing/category_rules.json').read_bytes()).hexdigest()}
    rng = random.Random(2105)
    sample = []
    for cat in sorted(changed_counts):
        bucket = [x for x in review if overlay.get(x['conversation_id']) == cat]
        rng.shuffle(bucket)
        sample.extend(bucket[:2])
    remaining = [x for x in review if x['conversation_id'] in overlay and x not in sample]
    rng.shuffle(remaining)
    sample.extend(remaining[:max(0, 20 - len(sample))])
    write('category-reclassification-audit.json', {'version': '2.1', 'summary': summary, 'changes': audit, 'representative_examples': sample, 'all_miscellaneous_review': review, 'discovery': {'title_terms': collections.Counter((w for r in misc for w in sorted(set(re.findall('\\w+', normalize(r['title'])))) if len(w) > 3)).most_common(80), 'normalized_keywords': collections.Counter((w for r in misc for w in sorted(set(r['keywords'])))).most_common(80), 'secondary_counts': {'none': sum((r['secondary_category'] is None for r in misc))}}})
    index = read('on-this-day-index.json')
    for entries in index.values():
        for entry in entries:
            entry['primary_category'] = overlay.get(entry['conversation_id'], next((r['category'] for r in rows if r['id'] == entry['conversation_id'])))
    write('on-this-day-index.json', index)
    pair_ids = collections.defaultdict(set)
    for r in effective:
        secondary = r['secondary_category']
        if secondary and secondary in cat_list and (secondary != r['category']):
            pair_ids[tuple(sorted((r['category'], secondary)))].add(r['id'])
    edges = [{'source': c1, 'target': c2, 'weight': len(ids), 'conversation_ids': sorted(ids)} for (c1, c2), ids in sorted(pair_ids.items()) if len(ids) >= 2]
    nodes = []
    for i, cat in enumerate(sorted(cat_list, key=lambda c: (-counts[c], c))):
        rs = [r for r in effective if r['category'] == cat]
        related = sorted([{'category': e['target'] if e['source'] == cat else e['source'], 'weight': e['weight']} for e in edges if cat in (e['source'], e['target'])], key=lambda x: (-x['weight'], x['category']))
        ring = 0 if i == 0 else 1 if i <= 8 else 2
        slot = 0 if ring == 0 else i - 1 if ring == 1 else i - 9
        slots = 1 if ring == 0 else 8 if ring == 1 else max(1, len(cat_list) - 9)
        angle = 2 * math.pi * slot / slots - 0.35
        x = 450 + [0, 160, 320][ring] * math.cos(angle)
        y = 290 + [0, 130, 230][ring] * math.sin(angle)
        nodes.append({'id': cat, 'category': cat, 'conversation_count': len(rs), 'message_count': sum((r['message_count'] for r in rs)), 'word_count': sum((r['word_count'] for r in rs)), 'x': round(x, 1), 'y': round(y, 1), 'radius': round(9 + math.sqrt(len(rs)) / 1.4, 1), 'related': related, 'representative_conversations': [r['id'] for r in sorted(rs, key=lambda r: -(r['user_message_count'] * 3 + r['message_count'] + r['word_count'] / 250))[:20]], 'top_tags': collections.Counter((tag for r in rs for tag in sorted(set(r['tags'])))).most_common(5)})
    write('topic-network.json', {'version': '2.1', 'edge_definition': 'Unique conversations whose effective primary category and preserved secondary category form this pair. Weight = unique conversation count. Display edges require weight ≥ 2.', 'nodes': nodes, 'edges': edges})
    ref = max(a['summary']['latest_conversation'], a['summary']['latest_activity'])[:10]
    recent_start = month_start(ref, 2)
    prior_start = month_start(ref, 5)
    end = ref
    recent_all = sum((recent_start <= r['date'] <= end for r in effective))
    prior_all = sum((prior_start <= r['date'] < recent_start for r in effective))
    history = []
    for cat in cat_list:
        rs = [r for r in effective if r['category'] == cat]
        dates = sorted((r['date'] for r in rs))
        monthly = collections.Counter((r['date'][:7] for r in rs))
        peak = max(monthly, key=lambda m: (monthly[m], m))
        recent = [r for r in rs if recent_start <= r['date'] <= end]
        prior = [r for r in rs if prior_start <= r['date'] < recent_start]
        age = (dt.date.fromisoformat(ref) - dt.date.fromisoformat(dates[-1])).days
        old = [r for r in rs if r['date'] < recent_start]
        recent_share = len(recent) / max(1, recent_all)
        prior_share = len(prior) / max(1, prior_all)
        ratio = recent_share / max(1 / max(1, prior_all), prior_share)
        significant = len(old) >= 5 and len(monthly) >= 3
        ids = {r['id'] for r in rs}
        activity_dates = [date for date, active in d['day_conversations'].items() if date <= ref and ids.intersection(active)]
        last_activity = max(activity_dates, default=dates[-1])
        activity_age = (dt.date.fromisoformat(ref) - dt.date.fromisoformat(last_activity)).days
        recent_active = {cid for date, active in d['day_conversations'].items() if recent_start <= date <= ref for cid in active if cid in ids}
        dormant = significant and activity_age >= 90 and (len(recent) == 0) and (not recent_active)
        trend = 'Dormant' if dormant else 'New' if dates[0] >= prior_start else 'Growing' if len(recent) >= 3 and ratio >= 1.5 and (len(recent) > len(prior)) else 'Declining' if len(prior) >= 3 and ratio <= 0.5 else 'Stable'
        dormancy = (len(old) + sum((r['message_count'] for r in old)) / 50 + len(monthly) * 3) * min(activity_age / 90, 6) * (1 - recent_share) if dormant else 0
        meaning = [r for r in rs if r['message_count'] >= 6 and r['user_message_count'] >= 2 and (r['word_count'] >= 150)]
        history.append({'category': cat, 'first_date': dates[0], 'last_date': dates[-1], 'last_activity_date': last_activity, 'last_meaningful_date': max((date for date, active in d['day_conversations'].items() if date <= ref and {r['id'] for r in meaning}.intersection(active)), default=None), 'peak_month': peak, 'peak_count': monthly[peak], 'active_months': len(monthly), 'historical_conversations': len(old), 'historical_messages': sum((r['message_count'] for r in old)), 'total_conversations': len(rs), 'recent_activity': len(recent), 'previous_activity': len(prior), 'recent_share': round(recent_share, 5), 'previous_share': round(prior_share, 5), 'days_since_last': activity_age, 'recent_active_conversations': len(recent_active), 'dormancy_score': round(dormancy, 2), 'dormant': dormant, 'trend': trend, 'representative_conversation_ids': [r['id'] for r in sorted(meaning or rs, key=lambda r: -(r['message_count'] + r['word_count'] / 250))[:5]]})
    write('dormant-topics.json', {'version': '2.1', 'reference_date': ref, 'recent_start': recent_start, 'previous_start': prior_start, 'windows': 'Recent: current archive month + two preceding calendar months through latest creation date; prior: three preceding months. Shares normalized by total archive creation activity per window.', 'topics': history, 'candidates': sorted([t for t in history if t['dormant']], key=lambda t: -t['dormancy_score'])})
    print(json.dumps({'classification': summary, 'network_nodes': len(nodes), 'network_edges': len(edges), 'dormant_topics': len([t for t in history if t['dormant']]), 'index_bytes': (root / 'data/on-this-day-index.json').stat().st_size}))
if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--project', default=str(pathlib.Path(__file__).resolve().parent.parent))
    args = p.parse_args()
    build(pathlib.Path(args.project))
