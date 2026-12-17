"""Read-only company data and explicitly verified Azure team identity mappings."""
import os
import unicodedata
from collections import Counter
from functools import lru_cache
from bson import ObjectId
from pymongo import MongoClient
from pymongo.read_preferences import ReadPreference
from fastapi import HTTPException
from .config import PROJECT, selected_project
from .store import read
from .providers import azure


def normalized(value):
    return ' '.join(unicodedata.normalize('NFKC', str(value or '')).casefold().split())


def normalized_email(value):
    return normalized(value).replace(' ', '')


def email_of(value):
    if not isinstance(value, dict):
        return ''
    for key in ('email', 'emailAddress', 'workEmail', 'userPrincipalName', 'uniqueName', 'mail'):
        candidate = value.get(key)
        if isinstance(candidate, str) and '@' in candidate:
            return normalized_email(candidate)
    contact = value.get('contact')
    return email_of(contact) if isinstance(contact, dict) else ''


def employee_key(employee):
    return str(employee.get('employeeId') or employee['_id'])


def manager_values(employee):
    values = []
    for key in ('reportingManagerEmail', 'managerEmail', 'reporting_manager_email', 'manager_email', 'reportingManagerName', 'managerName', 'reporting_manager_name', 'manager_name'):
        if employee.get(key):
            values.append(employee[key])
    job = employee.get('job') if isinstance(employee.get('job'), dict) else {}
    manager = employee.get('reportingManager') or employee.get('manager') or job.get('reportingManager')
    if isinstance(manager, dict):
        first = normalized(manager.get('firstName'))
        last = normalized(manager.get('lastName'))
        if first or last:
            values.append(f'{first} {last}'.strip())
        values.extend(manager.values())
    elif manager:
        values.append(manager)
    return [normalized_email(v) if isinstance(v, str) and '@' in v else normalized(v) for v in values]


def is_project_developer(employee):
    full_name = normalized(f"{employee.get('firstName', '')} {employee.get('lastName', '')}")
    if full_name in {'auto assign leaves', 'auto assign'}:
        return False
    configured_email = normalized_email(os.getenv('COMPANY_MANAGER_EMAIL'))
    configured_name = normalized(os.getenv('COMPANY_MANAGER_NAME', 'Pawan Pulivarthi'))
    values = manager_values(employee)
    if configured_email:
        return configured_email in values
    return configured_name in values


def matches(members, employees, mappings):
    """Match only exact email identities; mappings remain approval-gated."""
    employee_emails = Counter(email_of(e) for e in employees if email_of(e))
    team_emails = Counter(email_of(m.get('identity', {})) for m in members if email_of(m.get('identity', {})))
    result = []
    for m in members:
        identity = m.get('identity', {})
        uid, display = str(identity.get('id', '')), identity.get('displayName', '')
        azure_email = email_of(identity)
        if not uid or not display:
            raise HTTPException(503, 'Azure team membership has an incomplete identity.')
        suggestions = [employee_key(e) for e in employees if azure_email and email_of(e) == azure_email]
        approved = mappings.get(uid)
        eligible = approved and approved.get('eligible') is True
        resolved = next((e for e in employees if approved and approved.get('employee_id') in {employee_key(e), str(e['_id'])}), None)
        email_match = bool(resolved and azure_email and email_of(resolved) == azure_email)
        unambiguous_email = bool(azure_email and team_emails[azure_email] == 1 and employee_emails[azure_email] == 1)
        result.append({'azure_id': uid, 'name': display, 'suggestions': suggestions, 'ambiguous': len(suggestions) > 1 or not unambiguous_email, 'employee_id': str(resolved['_id']) if resolved else None, 'verified': bool(email_match and eligible and unambiguous_email), 'employee': resolved if email_match and eligible and unambiguous_email else None})
    counts = Counter(r['employee_id'] for r in result if r['verified'])
    for r in result:
        if r['verified'] and counts[r['employee_id']] > 1:
            r.update(verified=False, employee=None, ambiguous=True)
    return result


@lru_cache(maxsize=1)
def company_db():
    uri = os.getenv('COMPANY_MONGODB_URI')
    name = os.getenv('COMPANY_MONGODB_DATABASE')
    if not uri or not name:
        raise HTTPException(503, 'Configure the company read-only MongoDB connection and database.')
    return MongoClient(
        uri,
        serverSelectionTimeoutMS=10000, socketTimeoutMS=15000,
        appname='ProjectPilotReadOnly',
        read_preference=ReadPreference.SECONDARY_PREFERRED,
    )[name]


def team_members(project=None):
    members, skip = [], 0
    while True:
        page = azure('members', skip=skip, project=project).get('value')
        if not isinstance(page, list): raise HTTPException(503, 'Invalid Azure team response.')
        members.extend(page)
        if len(page) < 100: break
        skip += len(page)
        if skip > 10000: raise HTTPException(503, 'Team member limit exceeded.')
    if len({m.get('identity', {}).get('id') for m in members}) != len(members):
        raise HTTPException(503, 'Duplicate or missing Azure identities.')
    return members


def team(project=None):
    try:
        collection = os.getenv('COMPANY_EMPLOYEES_COLLECTION', 'employees')
        employees = list(company_db()[collection].find({}, {'firstName': 1, 'lastName': 1, 'employeeId': 1, 'email': 1, 'emailAddress': 1, 'workEmail': 1, 'userPrincipalName': 1, 'mail': 1, 'contact': 1, 'reportingManager': 1, 'manager': 1, 'job': 1, 'reportingManagerEmail': 1, 'managerEmail': 1, 'reporting_manager_email': 1, 'manager_email': 1, 'reportingManagerName': 1, 'managerName': 1, 'reporting_manager_name': 1, 'manager_name': 1, 'role': 1, 'roles': 1, 'skills': 1, 'learningGoals': 1, 'employeeStatus': 1, 'is_deleted': 1}).limit(10001))
        if len(employees) > 10000: raise HTTPException(503, 'Employee directory limit exceeded; configure a narrower source.')
        employees = [e for e in employees if is_project_developer(e)]
        mappings = read('identity_mappings')
        # Prefer the strict email join. If Azure returns only the reporting
        # manager, keep the verified company directory visible rather than
        # rendering an empty workload. The reporting-manager filter still
        # applies and Azure remains the selected read-only project scope.
        members = team_members() if project is None else team_members(project)
        joined = [m for m in matches(members, employees, mappings) if m['suggestions'] or m['verified']]
        if joined:
            return joined
        email_counts = Counter(email_of(e) for e in employees if email_of(e))
        return [
            {
                'azure_id': 'company:' + employee_key(e),
                'name': ' '.join(x for x in (e.get('firstName'), e.get('lastName')) if x),
                'suggestions': [employee_key(e)],
                'ambiguous': False,
                'employee_id': employee_key(e),
                'verified': True,
                'employee': e,
            }
            for e in employees
            if email_of(e) and email_counts[email_of(e)] == 1
        ]
    except HTTPException: raise
    except Exception: raise HTTPException(503, 'Unable to read the company employee directory.') from None


def oid_value(value):
    return ObjectId(value) if ObjectId.is_valid(value) else value


def histories(member):
    """Use submitted, approved task descriptions as evidence. Do not infer hours."""
    if not member['verified']: return []
    eid = member['employee_id']
    employee = member.get('employee') or {}
    candidates = [eid, employee.get('employeeId'), str(employee.get('_id', ''))]
    candidates = [c for c in candidates if c]
    if ObjectId.is_valid(eid): candidates.append(ObjectId(eid))
    try:
        collection = os.getenv('COMPANY_TIMESHEETS_COLLECTION', 'timesheets')
        docs = company_db()[collection].find({'employeeId': {'$in': candidates}}, {'employeeId': 1, 'divisionSubmissions': 1, 'dailySubmissions': 1, 'workDescription': 1}).limit(2001)
        evidence, seen = [], set()
        for count, doc in enumerate(docs):
            if count >= 2000: raise HTTPException(503, 'Timesheet limit exceeded. Narrow the approved source.')
            legacy = doc.get('divisionSubmissions') or {}
            daily = doc.get('dailySubmissions') or {}
            if daily:
                for day, daily_data in daily.items():
                    for project in (daily_data or {}).get('projects', []):
                        for task in project.get('tasks', []):
                            text = task.get('workDescription')
                            if task.get('status') != 'APPROVED' or not isinstance(text, str) or not text.strip(): continue
                            fingerprint = (str(doc['_id']), normalized(text))
                            if fingerprint in seen: continue
                            seen.add(fingerprint)
                            evidence.append({'developer': member['azure_id'], 'id': str(doc['_id']) + ':' + str(day), 'source': str(doc['_id']), 'date': str(day), 'text': text.strip()[:4000]})
                continue
            for day, divisions in legacy.items():
                if not isinstance(divisions, list): continue
                for division in divisions:
                    for task in division.get('tasks', []):
                        for entry in [task, *task.get('subTasks', [])]:
                            text = entry.get('workDescription')
                            if entry.get('status') != 'APPROVED' or not isinstance(text, str) or not text.strip(): continue
                            # Weekly descriptions may be copied into multiple daily buckets.
                            fingerprint = (str(doc['_id']), normalized(text))
                            if fingerprint in seen: continue
                            seen.add(fingerprint)
                            evidence.append({'developer': member['azure_id'], 'id': str(doc['_id']) + ':' + str(day), 'source': str(doc['_id']), 'date': str(day), 'text': text.strip()[:4000]})
        return evidence
    except HTTPException: raise
    except Exception: raise HTTPException(503, 'Unable to read approved company timesheets.') from None


def timesheet_context(user_email=None, include_all=False, start=None, end=None):
    """Return approved timesheet evidence for RAG; this function only reads company data."""
    result = []
    requested = normalized_email(user_email)
    for member in team():
        if not member.get('verified'):
            continue
        employee_email = email_of(member.get('employee') or {})
        if not include_all and employee_email != requested:
            continue
        for entry in histories(member)[-20:]:
            entry_date = str(entry.get('date', ''))
            if start and entry_date < start:
                continue
            if end and entry_date > end:
                continue
            result.append({
                'developer': member.get('name', member.get('azure_id', '')),
                'date': entry_date,
                'text': entry.get('text', ''),
                'source': 'Approved company timesheet',
            })
    return result


def real_roster(project=None, members=None):
    result = []
    for m in (members if members is not None else (team() if project is None else team(project))):
        # Keep current Azure team members visible even before identity approval.
        # Unverified members intentionally expose no company-directory fields and
        # remain ineligible for evidence-based recommendations.
        e = m['employee'] if m['verified'] else {}
        skills = e.get('skills') if isinstance(e.get('skills'), list) else []
        goals = e.get('learningGoals') if isinstance(e.get('learningGoals'), list) else []
        designation = ((e.get('job') or {}).get('designation') or {}).get('title') if isinstance(e.get('job'), dict) else None
        person = {'_employee_key':employee_key(e) if e else None,'id':m['azure_id'], 'name':m['name'], 'team':selected_project(project)[2], 'role':str(e.get('role') or designation or ('Needs identity confirmation' if not m['verified'] else 'Team member')), 'skills':[x for x in skills if isinstance(x,str)], 'learning_goals':[x for x in goals if isinstance(x,str)], 'support':None, 'hours':None}
        if email_of(e):
            person['email'] = email_of(e)
        result.append(person)
    from .team_roles import assign_profiles
    return assign_profiles(result)
