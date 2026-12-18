"""Optional, bounded explanation step. Only controlled vocabulary leaves the service."""
import json
import logging
import os
import re
import httpx

log = logging.getLogger(__name__)
# Only these phrases can be shared with the model. No timesheets or story text.
SIGNALS = {
    "local storage": r"indexeddb|local storage|localstorage|local persistence",
    "offline use": r"\boffline\b",
    "sync on reconnect": r"reconnect|sync.on.connect",
    "retry handling": r"retr(y|ies)|backoff",
    "synchronization": r"\bsync(?:hroni[sz]\w*)?\b",
    "file uploads": r"upload|file import",
    "image pairing": r"pairing|paired images",
    "asset selection": r"asset (?:mapping|selection)|select asset",
    "metadata validation": r"metadata validation|validate metadata",
    "camera profiles": r"camera profile",
    "data integrity": r"checksum|sha-?256|integrity",
    "API development": r"\bapis?\b|fastapi",
    "automated tests": r"pytest|unit test|automation test",
    "access control": r"permissions?|authentication|access control",
    "reporting": r"reports?|dashboard|export",
    "frontend components": r"\breact\b|angular|component",
    "error handling": r"error handling|exception handling",
}
TOPICS = {"File import","Image pairing","Asset mapping","File integrity","Context data",
          "Reporting","Access control","Synchronization","Ticket workflow","Payments","Accessibility"}
STREAMS = {"Implementation","Backend","Frontend","QA","AI/ML","DevOps"}

def signals(text):
    return [k for k, pattern in SIGNALS.items() if re.search(pattern, text or "", re.I)]

def generate(batch):
    key = os.getenv("COHERE_API_KEY", "").strip()
    if not key or os.getenv("COHERE_REASONS_ENABLED","").strip().lower() != "true" or not batch:
        return {}
    prompt = (
        'For each ID choose one relevant record and one need and one signal from it. '
        'Return JSON keyed by ID with values {"ref":1,"need":"exact need","signal":"exact signal",'
        '"link":"one short sentence explaining how the signal relates to the need"}. '
        'Start link with the exact signal and include the exact need. Describe how a technical '
        'mechanism helps, without claims about any person, past delivery, proficiency, '
        'availability, ranking or decision. Skip unrelated pairs. No markdown.'
    )
    try:
        response = httpx.post(os.getenv("COHERE_URL","https://api.cohere.com/v2/chat").strip(),
            headers={"Authorization":"Bearer "+key},timeout=6,
            json={"model":os.getenv("COHERE_MODEL","command-a-03-2025").strip(),
                  "temperature":0.1,"max_tokens":1400,"response_format":{"type":"json_object"},
                  "messages":[{"role":"system","content":prompt},
                              {"role":"user","content":json.dumps(batch)}]})
        response.raise_for_status()
        result = json.loads(response.json()["message"]["content"][0]["text"])
        return result if isinstance(result,dict) else {}
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError):
        log.warning("Cohere explanation unavailable. Using local evidence.")
        return {}

def valid(answer, facts):
    if not isinstance(answer,dict):
        return False
    ref, need, signal, link = [answer.get(k) for k in ("ref","need","signal","link")]
    return (type(ref) is int and str(ref) in facts["records"] and need in facts["needs"]
            and signal in facts["records"][str(ref)] and isinstance(link,str)
            and 15 <= len(link) <= 200 and link.lower().startswith(signal.lower())
            and need.lower() in link.lower()
            and not re.search(r'[\d@<>\n]|https?|\b(he|she|they|candidate|developer|hours?|expert|proven|best|recommend|assign|available|completed|worked|offer|hire|rank)\b',link,re.I))

def explain(result,item):
    needs = signals(" ".join(item.get(k) or "" for k in ("title","description","criteria")))
    batch, cards = {}, {}
    for stream, rows in result.get("groups",{}).items():
        for row in rows:
            refs = {str(i):signals(e.get("text")) for i,e in enumerate(row.get("examples",[])[:5],1)}
            refs = {i:v for i,v in refs.items() if v}
            topics = [t for t in row.get("matched",[]) if t in TOPICS]
            common = [(idx, term) for idx, terms in refs.items() for term in terms if term in needs]
            if common:
                idx, term = common[0]
                row["sharedEvidence"] = {"ref":int(idx), "term":term}
            if stream not in STREAMS or not refs or not (needs or topics) or len(batch)>=18:
                continue
            token = "r"+str(len(batch))
            batch[token] = {"stream":stream,"needs":needs or topics,"records":refs}
            cards[token] = row
    for token, answer in generate(batch).items():
        if token in cards and valid(answer,batch[token]):
            cards[token]["explanation"]={"ref":answer["ref"],"link":answer["link"]}
    return result
