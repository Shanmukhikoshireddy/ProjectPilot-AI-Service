"""Simple local email/password authentication. User data stays in the app DB."""
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from .store import read, save


def normalize(email):
    return str(email or '').strip().casefold()


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac('sha256', password.encode(), salt.encode(), 240000).hex()
    return salt, digest


def valid_password(password, saved):
    if not saved or not password:
        return False
    _, digest = password_hash(password, saved['salt'])
    return hmac.compare_digest(digest, saved['digest'])


def upsert_user(email, password, name, role='developer'):
    email = normalize(email)
    salt, digest = password_hash(password)
    row = {'email': email, 'name': name.strip() or email.split('@')[0], 'role': role, 'password': {'salt': salt, 'digest': digest}}
    save('users', email, row)
    return public_user(row)


def public_user(user):
    return {'email': user['email'], 'name': user['name'], 'role': user['role']}


def find_user(email, password):
    email = normalize(email)
    manager_email = normalize(__import__('os').getenv('MANAGER_EMAIL', 'pawan.p@enggis.com'))
    manager_password = __import__('os').getenv('MANAGER_PASSWORD', '')
    if email == manager_email and manager_password and hmac.compare_digest(password, manager_password):
        user = {'email': email, 'name': 'Pawan Pulivarthi', 'role': 'manager'}
        save('users', email, user)
        return user
    user = read('users').get(email)
    return user if user and valid_password(password, user.get('password')) else None


def create_session(user):
    token = secrets.token_urlsafe(32)
    save('sessions', token, {'email': user['email'], 'expires': (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()})
    return token


def session_user(token):
    if not token:
        return None
    session = read('sessions').get(token)
    if not session:
        return None
    if datetime.fromisoformat(session['expires']) < datetime.now(timezone.utc):
        return None
    user = read('users').get(session['email'])
    return public_user(user) if user else None


def request_password_reset(email, scope):
    import os, json, smtplib, ssl
    from email.message import EmailMessage
    from .store import db
    from .config import MODE, SCOPE, selected_project
    from urllib.parse import urlsplit
    email = normalize(email)
    if email == normalize(os.getenv('MANAGER_EMAIL', 'pawan.p@enggis.com')):
        return
    base = os.getenv('PROJECTPILOT_URL', '').rstrip('/')
    url = urlsplit(base)
    host, username, password = (os.getenv(k) for k in ('SMTP_HOST', 'SMTP_USERNAME', 'SMTP_PASSWORD'))
    if not (os.getenv('EMAIL_ENABLED', '').lower() == 'true' and host and username and password and url.netloc and (url.scheme == 'https' or (url.scheme == 'http' and url.hostname in ('localhost', '127.0.0.1'))) and not url.fragment):
        return
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    query = {'scope': scope, 'key': email, 'data.role': 'developer', 'data.password.digest': {'$exists': True}, '$or': [{'data.reset.requested': {'$exists': False}}, {'data.reset.requested': {'$lt': (now-timedelta(minutes=2)).isoformat()}}]}
    result = db.users.update_one(query, {'$set': {'data.reset': {'digest': hashlib.sha256(token.encode()).hexdigest(), 'requested': now.isoformat(), 'expires': (now+timedelta(minutes=20)).isoformat()}}})
    if not result.modified_count:
        return
    try:
        msg = EmailMessage()
        msg['From'] = os.getenv('SMTP_FROM_EMAIL') or username
        msg['To'] = email
        msg['Subject'] = 'Reset your ProjectPilot password'
        msg.set_content(f'Reset your password within 20 minutes: {base}/#reset={token}\nIf you did not request this, ignore this email.')
        with smtplib.SMTP(host, int(os.getenv('SMTP_PORT', '587')), timeout=10) as smtp:
            smtp.starttls(context=ssl.create_default_context())
            smtp.login(username, password)
            smtp.send_message(msg)
    except Exception:
        # Never expose account existence or token in a response or log.
        pass


def reset_password(token, password):
    import json
    from .store import db
    from .config import MODE, SCOPE, selected_project
    scope = SCOPE if MODE == 'demo' else json.dumps(selected_project())
    salt, digest = password_hash(password)
    user = db.users.find_one_and_update({'scope': scope, 'data.role': 'developer', 'data.reset.digest': hashlib.sha256(token.encode()).hexdigest(), 'data.reset.expires': {'$gt': datetime.now(timezone.utc).isoformat()}}, {'$set': {'data.password': {'salt': salt, 'digest': digest}}, '$unset': {'data.reset': ''}})
    if not user:
        return False
    db.sessions.delete_many({'scope': scope, 'data.email': user['key']})
    return True
