"""Workspace policy: one active workspace and immutable closed-day measurements.
Legacy secondary workspaces are retained as read-only archives, not silently deleted.
"""
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from .workspace import check


def enforce_history(old, new):
    zone = new.get('timezone', (old or {}).get('timezone', 'UTC'))
    check(isinstance(zone, str) and len(zone) <= 100, 'Invalid timezone')
    try:
        tz = ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError('Invalid timezone')
    cutoff = datetime.now(tz).date().isoformat()
    if old is None:
        check(len(new['profiles']) == 1, 'Only one workspace is supported')
        for p in new['profiles']:
            check(all(d <= cutoff for d in p['logs']), 'Future measurements are not allowed')
        return
    check('timezone' not in old or new.get('timezone') == old['timezone'], 'Your reporting timezone is fixed')
    before = {p['id']: p for p in old['profiles']}
    after = {p['id']: p for p in new['profiles']}
    check(set(before) == set(after) and new['active'] == old['active'], 'Only the existing active workspace can be edited; export archived workspaces for safekeeping')
    for pid, p in before.items():
        q = after[pid]
        if pid != old['active']:
            check(q == p, 'Archived workspaces are read-only')
            continue
        previous, current = p['logs'], q['logs']
        for day in previous.keys() | current.keys():
            if day != cutoff:
                check(previous.get(day) == current.get(day), 'Only today’s measurements can be changed')
        used = {mid for day, log in previous.items() if day != cutoff for mid in log['values'] if log['values'][mid] not in ('', None)}
        defs = {m['id']: m for m in q['metrics']}
        for m in p['metrics']:
            if m['id'] in used:
                n = defs.get(m['id'])
                check(n is not None and all(n.get(k) == m.get(k) for k in ('name','type','unit')), 'Historical metric names, units and types cannot be changed or deleted')
