"use client";
import "./workspace.css";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import {
  Search, MessageSquare, ArrowUpRight, FileText, ShieldAlert, ListChecks,
  FileUp,

  LoaderCircle,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, deleteApi } from "../services/api";

type Message = { role: "user" | "assistant"; text: string; sources?: string[] };
type Doc = { name: string; characters: number; updated: string };
type Chat = { id: string; title: string; updated: string; count: number };

function inlineMarkdown(value: string): ReactNode[] {
  const parts = value
    .split(/(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\[[^\]]+\]\([^\)]+\))/g)
    .filter(Boolean);
  return parts.map((part, index) => {
    if (part.startsWith("**") || part.startsWith("__"))
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`"))
      return <code key={index}>{part.slice(1, -1)}</code>;
    const link = part.match(/^\[([^\]]+)\]\(([^\)]+)\)$/);
    if (link)
      return (
        <a key={index} href={link[2]} target="_blank" rel="noreferrer">
          {link[1]}
        </a>
      );
    return <span key={index}>{part}</span>;
  });
}

function renderAssistantText(value: string) {
  const lines = value.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flushList = () => {
    if (list.length) {
      blocks.push(<ul key={`list-${blocks.length}`}>{list}</ul>);
      list = [];
    }
  };
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    const bullet = trimmed.match(/^[-*+]\s+(.+)$/);
    const numbered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      list.push(
        <li key={`${index}-${list.length}`}>
          {inlineMarkdown((bullet || numbered)![1])}
        </li>,
      );
      return;
    }
    flushList();
    if (!trimmed) return;
    const heading = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      blocks.push(<h4 key={index}>{inlineMarkdown(heading[1])}</h4>);
      return;
    }
    if (trimmed.startsWith("> ")) {
      blocks.push(
        <blockquote key={index}>{inlineMarkdown(trimmed.slice(2))}</blockquote>,
      );
      return;
    }
    blocks.push(<p key={index}>{inlineMarkdown(trimmed)}</p>);
  });
  flushList();
  return <div className="assistant-content">{blocks}</div>;
}

export default function ProjectChat({
  canUpload = false,
  documentsOnly = false,
  canObserve = false,
}: {
  canUpload?: boolean;
  documentsOnly?: boolean;
  canObserve?: boolean;
}) {
  const [messages, setMessages] = useState<Message[]>([]),
    [question, setQuestion] = useState(""),
    [docs, setDocs] = useState<Doc[]>([]),
    [chats, setChats] = useState<Chat[]>([]),
    [chatId, setChatId] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [query,filterChats]=useState("");
  const threadList = useRef<HTMLDivElement>(null);
  const composer=useRef<HTMLInputElement>(null);
  const messageList=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const list=messageList.current;
    if(list) list.scrollTop=list.scrollHeight;
  },[messages]);
  const results=chats.filter(c=>c.title.toLowerCase().includes(query.trim().toLowerCase()));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void (async () => {
      try {
        const [documents, available] = await Promise.all([
          api<Doc[]>("rag/documents"),
          api<Chat[]>("rag/chats"),
        ]);
        setDocs(documents);
        const list = available.length
          ? [...available].sort((a,b) =>
              (Date.parse(b.updated) || 0) - (Date.parse(a.updated) || 0)
            )
          : [await api<Chat>("rag/chats", {})];
        setChats(list);
        setChatId(list[0].id);
        setMessages(
          await api<Message[]>(
            `rag/history?chat_id=${encodeURIComponent(list[0].id)}`,
          ),
        );
      } catch {
        setError("Unable to load private chat history.");
      }
    })();
  }, []);
  async function selectChat(id: string) {
    if (id === chatId || busy) return;
    setChatId(id);
    setError("");
    try {
      setMessages(
        await api<Message[]>(`rag/history?chat_id=${encodeURIComponent(id)}`),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to open this chat.",
      );
    }
  }
  async function newChat() {
    if (busy) return;
    try {
      const chat = await api<Chat>("rag/chats", {});
      setChats((current) => [chat, ...current]);
      setChatId(chat.id);
      filterChats("");
      threadList.current?.scrollTo(0,0);
      setMessages([]);
      setQuestion("");
      setError("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to start a new chat.",
      );
    }
  }
  async function removeChat(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteApi(`rag/chats/${encodeURIComponent(id)}`);
      const remaining = chats.filter((chat) => chat.id !== id);
      const next = remaining.length
        ? remaining
        : [await api<Chat>("rag/chats", {})];
      setChats(remaining.length ? remaining : next);
      if (id === chatId) {
        setChatId(next[0].id);
        setMessages(
          await api<Message[]>(
            `rag/history?chat_id=${encodeURIComponent(next[0].id)}`,
          ),
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete this chat.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function ask(e?: FormEvent) {
    e?.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    setQuestion("");
    setError("");
    setMessages((m) => [...m, { role: "user", text }]);
    setBusy(true);
    try {
      const result = await api<{
        answer: string;
        sources: string[];
        history: Message[];
        chat_id: string;
      }>("rag/chat", { question: text, chat_id: chatId || undefined });
      setChatId(result.chat_id);
      setMessages(result.history);
      setChats((current) => {
        const old = current.find(chat => chat.id === result.chat_id);
        const latest = {
          id: result.chat_id,
          title: old?.title && old.title !== "New chat" ? old.title : text.slice(0,52),
          updated: new Date().toISOString(),
          count: result.history.length,
        };
        return [latest, ...current.filter(chat => chat.id !== latest.id)];
      });
      filterChats("");
      threadList.current?.scrollTo(0,0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to answer this question.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function upload(file?: File) {
    if (!file || !canUpload) return;
    setBusy(true);
    setError("");
    try {
      let content: string;
      if (
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf")
      ) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000)
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        content = `data:application/pdf;base64,${btoa(binary)}`;
      } else content = await file.text();
      const saved = await api<Doc>("rag/documents", {
        name: file.name,
        content,
      });
      setDocs((current) => [
        saved,
        ...current.filter((doc) => doc.name !== saved.name),
      ]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to index this file.",
      );
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  async function refreshObservations() {
    if (!canObserve || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("observations/refresh", {});
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to refresh approved application observations.",
      );
    } finally {
      setBusy(false);
    }
  }
  const uploadControl = canUpload && (
    <label className="upload-button">
      <FileUp /> Upload docs
      <input
        ref={input}
        type="file"
        accept=".pdf,.txt,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.java,.sql,.yaml,.yml,.html,.css"
        multiple
        onChange={(e) => {
          for (const file of Array.from(e.target.files || []))
            void upload(file);
        }}
      />
    </label>
  );
  if (documentsOnly)
    return (
      <section className="project-chat panel document-library">
        <div className="project-chat-header">
          <div>
            <h2>Project documents</h2>
            <p>
              Upload approved project knowledge once. It is used by
              recommendations and chat for both manager and developers.
            </p>
          </div>
          {uploadControl}
        </div>
        <div className="chat-evidence document-list">
          {docs.length ? (
            docs.map((doc) => (
              <div key={doc.name}>
                <strong>{doc.name}</strong>
                <small>
                  {doc.characters.toLocaleString()} indexed characters ·{" "}
                  {doc.updated}
                </small>
              </div>
            ))
          ) : (
            <p className="chat-empty">No project documents indexed yet.</p>
          )}
        </div>
        {error && <div className="rose pad">{error}</div>}
      </section>
    );
  return (
    <section className="project-chat panel pp-assist">
      <div className="project-chat-header">
        <div>
          <h3>
            <Sparkles /> Project knowledge assistant
          </h3>
          <p>
            Explore requirements, sprint risks and work items.
          </p>
        </div>
        <div className="chat-header-actions">
          {canObserve && (
            <button
              className="new-chat-button"
              onClick={() => void refreshObservations()}
              disabled={busy}
            >
              Refresh app checks
            </button>
          )}
          <button
            className="new-chat-button"
            onClick={() => void newChat()}
            disabled={busy}
          >
            <MessageSquarePlus /> New chat
          </button>
        </div>
      </div>
      <div className="chat-evidence">
        <strong>{docs.length} {docs.length===1?"document":"documents"} indexed</strong>
        {docs.slice(0, 4).map((doc) => (
          <span key={doc.name}>{doc.name}</span>
        ))}
      </div>
      <div className="chat-layout">
        <div className="chat-history" aria-label="Private chat history">
          <div className="chat-history-title">Recent chats</div>
          <div className="pp-find"><Search size={15}/><input type="search" aria-label="Search chats" placeholder="Search chats" value={query} onChange={e=>filterChats(e.target.value)}/></div>
          <div className="pp-threads" ref={threadList}>
          {!results.length && <small>{query?"No matching chats":"No chats yet"}</small>}
          {results.map((chat) => (
            <div className="chat-history-row" key={chat.id}>
              <button
                className={chat.id === chatId ? "selected" : ""}
                onClick={() => void selectChat(chat.id)}
                title={chat.title}
              >
                <MessageSquare size={15}/><span className="chat-title">{chat.title}</span>
                <small>
                  {chat.count || ""}
                </small>
              </button>
              <button
                className="chat-delete"
                aria-label={`Delete ${chat.title}`}
                onClick={() => void removeChat(chat.id)}
                disabled={busy}
                type="button"
              >
                <Trash2 aria-hidden="true" />×
              </button>
            </div>
          ))}
        </div>
        </div>
        <div className="pp-dialog">
        <div ref={messageList} className="chat-messages" key={chatId}>
          {!messages.length && (
            <div className="pp-welcome">
              <Sparkles size={26}/><h2>What can I help you with?</h2>
              <p>Choose a question to edit or write your own.</p>
              {[
                {icon:ShieldAlert,text:"Which items put this sprint at risk?"},
                {icon:FileText,text:"Summarize the main project requirements."},
                {icon:ListChecks,text:"Which tasks are assigned to me this sprint?"}
              ].map(({icon:Icon,text})=><button key={text} type="button" onClick={()=>{setQuestion(text);composer.current?.focus()}}><Icon size={17}/>{text}<ArrowUpRight size={15}/></button>)}
            </div>
          )}
          {messages.map((message, index) => (
            <div
              className={`chat-message ${message.role}`}
              key={`${message.role}-${index}`}
            >
              <span>{message.role === "user" ? "You" : "ProjectPilot"}</span>
              {message.role === "assistant" ? (
                renderAssistantText(message.text)
              ) : (
                <div className="user-content">{message.text}</div>
              )}
              {message.sources?.length ? (
                <small>Sources: {message.sources.join(" · ")}</small>
              ) : null}
            </div>
          ))}
          {busy && (
            <div className="chat-loading">
              <LoaderCircle /> Thinking with project context…
            </div>
          )}
        </div>
      {error && <div className="rose pad">{error}</div>}
      <form className="chat-input" onSubmit={ask}>
        <input
          ref={composer} value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask anything about your project…"
          aria-label="Project question"
        />
        <button className="primary" disabled={busy || !question.trim()}>
          <Send /> Ask
        </button>
      </form>
        </div>
      </div>
    </section>
  );
}
