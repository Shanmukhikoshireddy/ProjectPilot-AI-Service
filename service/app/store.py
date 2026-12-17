from pymongo import MongoClient, ASCENDING
from pymongo.errors import DuplicateKeyError
from .config import os, fixture, SCOPE, MODE, selected_project
import json

TABLES = ('team_config','developers', 'weeks', 'experience', 'plans', 'offers', 'manual', 'release', 'identity_mappings', 'users', 'sessions', 'task_hours', 'rag_documents', 'rag_chats', 'observations')
client = MongoClient(os.environ['MONGODB_URI'], serverSelectionTimeoutMS=10000)
db = client[os.getenv('MONGODB_DATABASE', 'projectpilot')]

def setup_indexes():
    for name in TABLES:
        db[name].create_index([('scope', ASCENDING), ('key', ASCENDING)], unique=True)

def read(name, scope=None):
    if scope is None: scope = SCOPE if MODE=="demo" else json.dumps(selected_project())
    if name not in TABLES: raise ValueError('Invalid collection')
    return {r['key']: r['data'] for r in db[name].find({'scope': scope}, {'key': 1, 'data': 1})}

def save(name, key, data, scope=None):
    if scope is None: scope = SCOPE if MODE=="demo" else json.dumps(selected_project())
    if name not in TABLES: raise ValueError('Invalid collection')
    query = {'scope': scope, 'key': key}
    update = {'$setOnInsert': {'data': data}} if name == 'offers' else {'$set': {'data': data}}
    try:
        db[name].update_one(query, update, upsert=True)
    except DuplicateKeyError:
        if name != 'offers': raise

def seed():
    setup_indexes()
    for name in ('developers', 'weeks', 'experience'):
        for row in fixture(name):
            key = row['developer'] + row['start'] if name == 'weeks' else row['id']
            save(name, key, row, 'fiction')

def reset():
    for name in TABLES:
        db[name].delete_many({'scope': 'demo'})
