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
