import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'
import { getProviders, createConversation, getMessages, getConversation, streamChat } from '../api'

const CAPS = ['rag-search','web-scraping','web-browsing','save-file-to-browser','list-documents','summarize-document','chart-generation']
const PROVIDERS = ['openai','anthropic','gemini','deepseek']

/* ── read a file as text (or label binary files) ── */
function readFileAsText(file) {
  return new Promise(resolve => {
    const text_types = ['text/', 'application/json', 'application/xml', 'application/csv']
    const text_exts  = ['.txt','.md','.json','.csv','.xml','.js','.jsx','.ts','.tsx','.py','.yaml','.yml','.toml','.sh','.env']
    const isText = text_types.some(t => file.type.startsWith(t)) || text_exts.some(e => file.name.endsWith(e))
    if (isText) {
      const r = new FileReader()
      r.onload = e => resolve({ name: file.name, content: e.target.result, size: file.size })
      r.readAsText(file)
    } else {
      resolve({ name: file.name, content: `[Attached binary file: ${file.name} (${(file.size/1024).toFixed(1)} KB)]`, size: file.size })
    }
  })
}

/* ── Welcome card ── */
function Welcome({ provider, model, providers, onChange }) {
  return (
    <motion.div className="welcome" initial={{ opacity:0, y:10 }} animate={{ opacity:1, y:0 }} transition={{ duration:.35 }}>
      <div className="welcome__card">
        <div className="welcome__agent-row" data-provider={provider}>
          <span className="dot-p dot-glow" style={{ width:8, height:8 }} />
          <span className="welcome__agent-name">@agent</span>
          <span className="welcome__agent-desc">— the default agent for this workspace.</span>
        </div>

        <div className="welcome__caps">
          {CAPS.map(cap => <span key={cap} className="welcome__cap">{cap}</span>)}
        </div>

        <div className="welcome__soon">custom agents are coming soon</div>

        {Object.keys(providers).length > 0 && (
          <>
            <div className="welcome__label">Select Provider</div>
            <div className="welcome__provs">
              {Object.keys(providers).map(p => (
                <button
                  key={p}
                  data-provider={p}
                  className={`welcome__prov-btn${p === provider ? ' welcome__prov-btn--active' : ''}`}
                  onClick={() => onChange(p, providers[p]?.[0]?.id || '')}
                >
                  <span className="dot-p" style={{ width:6, height:6 }} />
                  {p}
                </button>
              ))}
            </div>

            {providers[provider]?.length > 0 && (
              <>
                <div className="welcome__model-label">Model</div>
                <select
                  className="welcome__model-sel"
                  value={model}
                  onChange={e => onChange(provider, e.target.value)}
                >
                  {providers[provider].map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </>
            )}
          </>
        )}
      </div>
    </motion.div>
  )
}

/* ── Single message ── */
function Message({ msg, isStreaming }) {
  const isUser = msg.role === 'user'
  return (
    <motion.div
      className={`msg${isUser ? ' msg--user' : ''}`}
      initial={{ opacity:0, y:6 }}
      animate={{ opacity:1, y:0 }}
      transition={{ duration:.2 }}
    >
      <div className={`msg__avatar${isUser ? ' msg__avatar--user' : ' msg__avatar--ai'}`}>
        {isUser
          ? <span className="msg__av-label">U</span>
          : <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
              <path d="M5.5 1L10 3.5V7.5L5.5 10L1 7.5V3.5L5.5 1Z" stroke="#3ecf8e" strokeWidth="1.1" fill="none"/>
              <circle cx="5.5" cy="5.5" r="1.5" fill="#3ecf8e" opacity=".6"/>
            </svg>
        }
      </div>
      <div className="msg__body">
        <div className={`msg__bubble${isUser ? ' msg__bubble--user' : ' msg__bubble--ai'}`}>
          {msg.content}
          {isStreaming && <span className="cursor-blink">▋</span>}
        </div>
      </div>
    </motion.div>
  )
}

/* ── Thinking indicator ── */
function ThinkingDots() {
  return (
    <div className="thinking">
      <div className="thinking__av">
        <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
          <path d="M5.5 1L10 3.5V7.5L5.5 10L1 7.5V3.5L5.5 1Z" stroke="#3ecf8e" strokeWidth="1.1" fill="none"/>
        </svg>
      </div>
      <div className="thinking__bubble">
        <span className="thinking__dot" />
        <span className="thinking__dot" />
        <span className="thinking__dot" />
      </div>
    </div>
  )
}

/* ── Main Chat ── */
export default function Chat() {
  const { conversationId } = useParams()
  const navigate = useNavigate()

  const [providers, setProviders]       = useState({})
  const [provider, setProvider]         = useState('openai')
  const [model, setModel]               = useState('')
  const [messages, setMessages]         = useState([])
  const [input, setInput]               = useState('')
  const [streaming, setStreaming]       = useState(false)
  const [streamContent, setStreamContent] = useState('')
  const [convId, setConvId]             = useState(conversationId || null)
  const [conv, setConv]                 = useState(null)
  const [files, setFiles]               = useState([])   /* attached files */

  const abortRef  = useRef(false)
  const bottomRef = useRef(null)
  const taRef     = useRef(null)
  const fileRef   = useRef(null)   /* hidden file input */

  /* load providers */
  useEffect(() => {
    getProviders().then(({ data }) => {
      setProviders(data)
      const first = Object.keys(data)[0]
      if (first) { setProvider(first); setModel(data[first][0]?.id || '') }
    }).catch(() => {})
  }, [])

  /* load conversation */
  useEffect(() => {
    if (conversationId) {
      setConvId(conversationId)
      getMessages(conversationId).then(({ data }) => setMessages(data)).catch(() => toast.error('Failed to load'))
      getConversation(conversationId).then(({ data }) => {
        setConv(data)
        if (data.provider) setProvider(data.provider)
        if (data.model)    setModel(data.model)
      }).catch(() => {})
    } else { setConvId(null); setConv(null); setMessages([]) }
  }, [conversationId])

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior:'smooth' }) }, [messages, streamContent])

  /* handle file selection */
  const handleFileSelect = async e => {
    const selected = Array.from(e.target.files || [])
    if (!selected.length) return
    const read = await Promise.all(selected.map(readFileAsText))
    setFiles(prev => [...prev, ...read])
    e.target.value = ''          /* allow re-selecting same file */
  }

  const removeFile = idx => setFiles(prev => prev.filter((_, i) => i !== idx))

  /* send message */
  const send = useCallback(async () => {
    if (!input.trim() || streaming) return

    let text = input.trim()
    /* append file contents to the message */
    if (files.length > 0) {
      const fileBlock = files.map(f =>
        `\n\n--- Attached: ${f.name} ---\n${f.content}`
      ).join('')
      text += fileBlock
    }

    setInput('')
    setFiles([])
    if (taRef.current) taRef.current.style.height = 'auto'

    let activeId = convId
    if (!activeId) {
      try {
        const { data } = await createConversation({ provider, model })
        activeId = data.id; setConvId(activeId)
        navigate(`/c/${activeId}`, { replace:true })
      } catch { toast.error('Failed to create conversation'); return }
    }

    setMessages(prev => [...prev, { id: Date.now(), role:'user', content: text }])
    setStreaming(true); setStreamContent(''); abortRef.current = false
    let full = ''

    try {
      for await (const chunk of streamChat(activeId, text)) {
        if (abortRef.current) break
        if (chunk.type === 'delta')  { full += chunk.content; setStreamContent(full) }
        else if (chunk.type === 'done')  {
          setMessages(prev => [...prev, { id: Date.now()+1, role:'assistant', content: full }])
          setStreamContent('')
        }
        else if (chunk.type === 'error') toast.error(chunk.message || 'LLM error')
      }
    } catch (err) { toast.error('Stream failed: ' + err.message) }
    finally { setStreaming(false); setStreamContent('') }
  }, [input, files, streaming, convId, provider, model, navigate])

  const handleKey   = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }
  const handleInput = e => {
    setInput(e.target.value)
    const ta = e.target; ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'
  }

  const isCancelled = conv?.status === 'cancelled'
  const hasInput    = input.trim().length > 0 || files.length > 0

  return (
    <div className="chat">

      {/* ── Header ── */}
      <div className="chat__hdr">
        <div className="chat__hdr-left">
          <span className={`chat__title${(!conv?.title || conv.title === 'New conversation') ? ' chat__title--empty' : ''}`}>
            {conv?.title && conv.title !== 'New conversation' ? conv.title : 'New conversation'}
          </span>
          {isCancelled && <span className="chat__ended-badge">ENDED</span>}
        </div>

        {convId && conv && (
          <div className="chat__prov-badge" data-provider={conv.provider}>
            <span className="dot-p" style={{ width:5, height:5 }} />
            <span className="chat__prov-text">{conv.provider} / {conv.model}</span>
          </div>
        )}
      </div>

      {/* ── Messages ── */}
      <div className="chat__messages">
        <div className="chat__msgs-wrap">
          {messages.length === 0 && !streaming && (
            <Welcome
              provider={provider}
              model={model}
              providers={providers}
              onChange={(p, m) => { setProvider(p); setModel(m) }}
            />
          )}
          <div className="chat__msg-list">
            {messages.map(msg => <Message key={msg.id} msg={msg} isStreaming={false} />)}
            {streaming && streamContent && <Message msg={{ role:'assistant', content:streamContent }} isStreaming />}
            {streaming && !streamContent && <ThinkingDots />}
            <div ref={bottomRef} />
          </div>
        </div>
      </div>

      {/* ── Input ── */}
      <div className="chat__input-area">
        <div className="chat__input-wrap">
          {isCancelled ? (
            <div className="chat__ended-bar">
              This conversation has ended — start a new one
            </div>
          ) : (
            <div className="chat__input-box">

              {/* Hidden file input */}
              <input
                ref={fileRef}
                type="file"
                multiple
                style={{ display:'none' }}
                onChange={handleFileSelect}
                accept="*/*"
              />

              {/* Attached file chips */}
              {files.length > 0 && (
                <div className="chat__files">
                  {files.map((f, i) => (
                    <div key={i} className="chat__file-chip">
                      <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                        <path d="M8.5 5L5 8.5C4.2 9.3 2.8 9.3 2 8.5C1.2 7.7 1.2 6.3 2 5.5L5.5 2C6 1.5 6.8 1.5 7.3 2C7.8 2.5 7.8 3.3 7.3 3.8L4 7.1C3.8 7.3 3.5 7.3 3.3 7.1C3.1 6.9 3.1 6.6 3.3 6.4L6.2 3.6" stroke="currentColor" strokeWidth="1" strokeLinecap="round"/>
                      </svg>
                      <span className="chat__file-name">{f.name}</span>
                      <button className="chat__file-rm" onClick={() => removeFile(i)} title="Remove file">×</button>
                    </div>
                  ))}
                </div>
              )}

              <textarea
                ref={taRef}
                rows={1}
                value={input}
                onChange={handleInput}
                onKeyDown={handleKey}
                disabled={streaming}
                placeholder="Send a message…"
                className="chat__textarea"
              />

              <div className="chat__toolbar">
                {/* Attach file button — connected to hidden input */}
                <button
                  className="chat__tb-btn"
                  onClick={() => fileRef.current?.click()}
                  title="Attach file (txt, md, json, csv, code…)"
                  disabled={streaming}
                >
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                    <path d="M11 6L6 11C5 12 3.2 12 2.2 11C1.2 10 1.2 8.2 2.2 7.2L7.2 2.2C7.9 1.5 8.9 1.5 9.5 2.2C10.1 2.8 10.1 3.8 9.5 4.5L5 9C4.7 9.3 4.3 9.3 4 9C3.7 8.7 3.7 8.3 4 8L8 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                  {files.length > 0 && <span style={{ fontSize:9, marginLeft:2, color:'var(--green)' }}>{files.length}</span>}
                </button>

                <span className="chat__spacer" />

                {/* Model hint on new conversation */}
                {!convId && model && (
                  <div className="chat__model-hint" data-provider={provider}>
                    <span className="dot-p" style={{ width:5, height:5 }} />
                    <span className="chat__model-text">{model.split('-').slice(0,2).join('-')}</span>
                  </div>
                )}

                {streaming ? (
                  <button className="chat__stop-btn" onClick={() => { abortRef.current = true }}>
                    <svg width="9" height="9" viewBox="0 0 9 9" fill="currentColor">
                      <rect x=".5" y=".5" width="8" height="8" rx="1.5"/>
                    </svg>
                    Stop
                  </button>
                ) : (
                  <button
                    className={`chat__send-btn${hasInput ? ' chat__send-btn--on' : ' chat__send-btn--off'}`}
                    onClick={send}
                    disabled={!hasInput}
                    title="Send (Enter)"
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="white">
                      <path d="M11 6L1 1.5L3.5 6L1 10.5L11 6Z"/>
                    </svg>
                  </button>
                )}
              </div>
            </div>
          )}

          {!convId && messages.length === 0 && (
            <p className="chat__hint">↵ to send · ⇧↵ for new line · 📎 attach files</p>
          )}
        </div>
      </div>
    </div>
  )
}
