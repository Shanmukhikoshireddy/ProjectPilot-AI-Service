import hashlib
import json
from pymongo.operations import SearchIndexModel
from .config import ENCODER_ID
from .embedding import LocalEncoder
from .store import db, read

encoder = LocalEncoder()
INDEX = 'experience_vector'

def index():
    rows = read('experience', 'fiction')
    digest = hashlib.sha256((ENCODER_ID + json.dumps(rows, sort_keys=True)).encode()).hexdigest()[:20]
    return digest, rows

def build():
    digest, rows = index()
    collection = db['experience_vectors']
    vectors = encoder.encode_many([r['text'] for r in rows.values()])
    for row, vector in zip(rows.values(), vectors, strict=True):
        collection.update_one({'_id': row['id']}, {'$set': {'data': row, 'vector': vector, 'model': ENCODER_ID, 'fingerprint': digest}}, upsert=True)
    collection.delete_many({'fingerprint': {'$ne': digest}})
    indexes = list(collection.list_search_indexes())
    if not any(i['name'] == INDEX for i in indexes):
        collection.create_search_index(SearchIndexModel(name=INDEX, type='vectorSearch', definition={'fields': [{'type': 'vector', 'path': 'vector', 'numDimensions': 384, 'similarity': 'cosine'}]}))
    print('Atlas vector index may take several minutes to become READY. Check Search Indexes in Atlas.')

def retrieve(text):
    digest, rows = index()
    if not rows: return []
    v = encoder.encode_many([text])[0]
    pipeline = [{'$vectorSearch': {'index': INDEX, 'path': 'vector', 'queryVector': v, 'exact': True, 'limit': len(rows)}}, {'$project': {'data': 1, 'fingerprint': 1, 'score': {'$meta': 'vectorSearchScore'}}}]
    hits = list(db['experience_vectors'].aggregate(pipeline))
    if len(hits) != len(rows) or any(h['fingerprint'] != digest for h in hits):
        raise ValueError('Vector index is not ready or is stale. Retry after indexing.')
    return [(h['data'], 2 * h['score'] - 1) for h in hits]
