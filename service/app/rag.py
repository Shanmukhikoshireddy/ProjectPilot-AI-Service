import base64
import io
import re
from datetime import date, datetime
from uuid import uuid4

import httpx
from fastapi import HTTPException
from pypdf import PdfReader

from .config import os
from .store import read, save

COHERE_KEY = os.getenv("COHERE_API_KEY", "").strip()
COHERE_MODEL = os.getenv("COHERE_MODEL", "command-a-03-2025").strip()
COHERE_URL = os.getenv("COHERE_URL", "https://api.cohere.com/v2/chat").rstrip("/")


def _tokens(value: str) -> set[str]:
    return {
        x
        for x in re.findall(r"[a-z0-9][a-z0-9_./-]{1,}", value.casefold())
        if len(x) > 2
    }


def save_document(name: str, content: str) -> dict:
    clean_name = name.strip()[:180]
    if content.startswith("data:application/pdf;base64,"):
        try:
            raw = base64.b64decode(content.split(",", 1)[1])
            clean_content = "\n".join(
                page.extract_text() or "" for page in PdfReader(io.BytesIO(raw)).pages
            ).strip()
        except Exception as exc:
            raise HTTPException(
                422, "The PDF could not be read. Try a text-based PDF."
            ) from exc
    else:
        clean_content = content.replace("\x00", "").strip()
    if not clean_name or not clean_content:
        raise HTTPException(422, "Document name and readable text are required.")
    if len(clean_content) > 2_000_000:
        raise HTTPException(413, "Document is too large. Upload files up to 2 MB.")
    key = re.sub(r"[^a-zA-Z0-9._-]+", "-", clean_name).strip("-").lower() or "document"
    save(
        "rag_documents",
        key,
        {"name": clean_name, "content": clean_content, "updated": str(date.today())},
    )
    return {"name": clean_name, "characters": len(clean_content)}


def documents() -> list[dict]:
    return [
        {
            "name": x["name"],
            "characters": len(x.get("content", "")),
            "updated": x.get("updated", ""),
        }
        for x in read("rag_documents").values()
    ]


def _chat_store(user_email: str) -> dict:
    value = read("rag_chats").get(user_email.casefold(), {})
    if isinstance(value, list):
        return {"default": {"title": "Previous chat", "updated": "", "messages": value}}
    return value if isinstance(value, dict) else {}


def chats(user_email: str) -> list[dict]:
    return [
        {
            "id": chat_id,
            "title": str(chat.get("title") or "New chat"),
            "updated": chat.get("updated", ""),
            "count": len(chat.get("messages", [])),
        }
        for chat_id, chat in _chat_store(user_email).items()
    ]


def create_chat(user_email: str) -> dict:
    chat_id = uuid4().hex
    chat = {
        "title": "New chat",
        "updated": datetime.now().astimezone().isoformat(),
        "messages": [],
    }
    store = _chat_store(user_email)
    store[chat_id] = chat
    save("rag_chats", user_email.casefold(), store)
    return {
        "id": chat_id,
        "title": chat["title"],
        "updated": chat["updated"],
        "count": 0,
    }


def delete_chat(user_email: str, chat_id: str) -> bool:
    store = _chat_store(user_email)
    if chat_id not in store:
        return False
    del store[chat_id]
    save("rag_chats", user_email.casefold(), store)
    return True


def history(user_email: str, chat_id: str | None = None) -> list[dict]:
    store = _chat_store(user_email)
    if chat_id and chat_id in store:
        return store[chat_id].get("messages", [])
    first = next(iter(store.values()), {})
    return first.get("messages", [])


def save_history(user_email: str, chat_id: str, messages: list[dict]) -> None:
    store = _chat_store(user_email)
    chat = store.setdefault(
        chat_id, {"title": "New chat", "updated": "", "messages": []}
    )
    user_message = next(
        (
            message.get("text", "")
            for message in messages
            if message.get("role") == "user"
        ),
        "",
    )
    chat["title"] = (
        chat.get("title")
        if chat.get("title") not in (None, "", "New chat")
        else (user_message[:52] or "New chat")
    )
    chat["updated"] = datetime.now().astimezone().isoformat()
    chat["messages"] = messages[-40:]
    save("rag_chats", user_email.casefold(), store)


def _retrieve(
    question: str,
    ado_rows: list[dict],
    timesheet_rows: list[dict] | None = None,
    observation_rows: list[dict] | None = None,
) -> list[tuple[str, str]]:
    wanted = _tokens(question)
    candidates: list[tuple[int, str, str]] = []
    for doc in read("rag_documents").values():
        text = doc.get("content", "")
        for chunk in (text[i : i + 1800] for i in range(0, len(text), 1500)):
            score = len(wanted & _tokens(chunk))
            if score or not wanted:
                candidates.append((score, f"Document: {doc['name']}", chunk))
    for row in ado_rows:
        text = " | ".join(
            str(row.get(k) or "")
            for k in (
                "id",
                "kind",
                "title",
                "state",
                "description",
                "criteria",
                "ownerName",
            )
        )
        score = len(wanted & _tokens(text))
        if score or not wanted:
            candidates.append((score + 2, f"Azure work item #{row.get('id')}", text))
    for row in timesheet_rows or []:
        text = f"Developer: {row.get('developer', '')} | Date: {row.get('date', '')} | Approved work description: {row.get('text', '')}"
        score = len(wanted & _tokens(text))
        if score or not wanted:
            candidates.append(
                (
                    score + 3,
                    f"{row.get('source', 'Approved company timesheet')} · {row.get('developer', '')} · {row.get('date', '')}",
                    text,
                )
            )
    for row in observation_rows or []:
        text = str(row.get("text", ""))
        source = str(row.get("source", "Observed application"))
        score = len(wanted & _tokens(f"{source} {text}"))
        if score or not wanted:
            candidates.append((score + 2, source, text))
    candidates.sort(key=lambda x: x[0], reverse=True)
    return [(source, text) for _, source, text in candidates[:8]]


def answer(
    question: str,
    ado_rows: list[dict],
    project: str,
    sprint: str,
    history: list[dict] | None = None,
    timesheet_rows: list[dict] | None = None,
    observation_rows: list[dict] | None = None,
) -> dict:
    question = question.strip()
    if not question:
        raise HTTPException(422, "Ask a project question.")
    conversation = "\n".join(
        f"{turn.get('role', 'user').title()}: {str(turn.get('text', ''))[:3000]}"
        for turn in (history or [])[-10:]
    )
    evidence = _retrieve(
        f"{question}\n{conversation}", ado_rows, timesheet_rows, observation_rows
    )
    context = "\n\n".join(f"[{source}]\n{text}" for source, text in evidence)
    prompt = f"""You are ProjectPilot, a warm and practical engineering assistant for the {project} project.
Answer the user's question using only the project evidence below. Azure DevOps, company timesheets, and observed application data are read-only.
If evidence is insufficient, say exactly what is missing and give a clearly labelled general recommendation.
Write like a clear human teammate: explain unfamiliar terms, use short sections, and avoid robotic or overly terse answers.
For implementation questions, provide concise numbered steps, risks, and a testing approach.
Do not invent people, work-item status, requirements, dates, hours, or timesheet activity. Treat approved timesheet descriptions as evidence of recorded work, not proof of future availability or completion.
Treat observed application records as point-in-time snapshots, not proof that every flow works. Say what was observed, when it was observed, and what still needs verification. Never claim that an application was tested beyond the recorded observation.
Use the recent conversation to resolve pronouns such as "she", "he", or "they" and to identify the candidate and work item being discussed. For suitability questions, answer directly with one of: Suitable, Potentially suitable, or Insufficient evidence. Then explain the decision using the candidate's approved timesheet work, skills/experience evidence, and the story's requirements. Do not discuss unrelated developers unless comparing candidates was requested.
For questions asking for assigned items, use Azure DevOps assignment and sprint membership as the source of truth. Use timesheets only to add recorded-work context; never present a timesheet-only activity as an assigned Azure item.
Project: {project}; sprint: {sprint}; current local date/time: {datetime.now().astimezone().isoformat()}

Recent conversation:
{conversation or "This is the first question."}

Evidence:
{context or "No uploaded project documents matched. Use the Azure work-item context if available."}

Question: {question}
Answer:"""
    if not COHERE_KEY:
        return {
            "answer": "Cohere is not configured yet. Add COHERE_API_KEY to .env and restart the backend.",
            "sources": [],
            "model": COHERE_MODEL,
            "used_model": False,
        }
    failure = "Cohere could not answer this request."
    try:
        result = httpx.post(
            COHERE_URL,
            headers={
                "Authorization": f"Bearer {COHERE_KEY}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            json={
                "model": COHERE_MODEL,
                "messages": [
                    {
                        "role": "system",
                        "content": "Answer clearly, naturally, and helpfully as a senior project teammate.",
                    },
                    {"role": "user", "content": prompt},
                ],
                "temperature": 0.2,
                "max_tokens": 900,
            },
            timeout=120,
        )
        result.raise_for_status()
        body = result.json()
        text = "".join(
            str(part.get("text", ""))
            for part in body.get("message", {}).get("content", [])
        ).strip()
        if text:
            return {
                "answer": text,
                "sources": [x[0] for x in evidence],
                "model": COHERE_MODEL,
                "used_model": True,
            }
    except httpx.HTTPStatusError as exc:
        try:
            detail = (
                exc.response.json()
                .get("error", {})
                .get("message", "HTTP request rejected")
            )
        except (ValueError, AttributeError):
            detail = "HTTP request rejected"
        failure = f"Cohere request failed ({exc.response.status_code}): {detail}"
    except httpx.RequestError as exc:
        failure = f"Cohere network request failed: {exc.__class__.__name__}. Check firewall or proxy settings."
    except (ValueError, KeyError, TypeError):
        failure = (
            "Cohere returned an unexpected response. Check COHERE_MODEL and retry."
        )
    return {
        "answer": failure,
        "sources": [x[0] for x in evidence],
        "model": COHERE_MODEL,
        "used_model": False,
    }
