"""Run from ProjectPilot-AI-Service. Only changes two dashboard reads."""
from pathlib import Path
from shutil import copy2

def update(source):
    if "from .workspace_reads import together" in source:
        return source
    changes = [
        ('''    sprint_rows = sprints()
    if sid == "all":
        from .providers import assigned_items

        rows = assigned_items(user["email"])''',
         '''    if sid == "all":
        from .providers import assigned_items
        from .workspace_reads import together

        sprint_rows, rows = together(sprints, lambda: assigned_items(user["email"]))'''),
        ('''        sprint = find(sprint_rows, sid)''','''        sprint_rows = sprints()
        sprint = find(sprint_rows, sid)'''),
        ('''    rows = list(map(risk, items(s)))''','''    from .workspace_reads import together
    raw_items, members = together(lambda: items(s), lambda: roster(s))
    rows = list(map(risk, raw_items))'''),
        ('''    people = workload(roster(s), rows)''','''    people = workload(members, rows)''')]
    for old,new in changes:
        if source.count(old)!=1:
            raise SystemExit("Your main.py differs from the expected version. Left it unchanged.")
        source=source.replace(old,new)
    compile(source,'main.py','exec')
    return source

if __name__=='__main__':
    target=Path(__file__).parent/'service/app/main.py'
    data=target.read_bytes()
    original=data.decode('utf-8').replace('\r\n','\n')
    patched=update(original)
    if original==patched:
        print('Parallel reads already enabled.')
    else:
        backup=target.with_suffix('.before_loading_fix.bak')
        if backup.exists():
            raise SystemExit('Backup exists. No files changed.')
        copy2(target,backup)
        temp=target.with_suffix('.loading.tmp')
        temp.write_bytes((patched.replace('\n','\r\n') if b'\r\n' in data else patched).encode())
        temp.replace(target)
        print('Parallel reads enabled. Original saved as',backup)
