import { useState, useEffect } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import toast from 'react-hot-toast'
import { listConversations, cancelConversation, getProviders } from '../api'

function ProviderSection({ name, conversations, activeConvId, onCancel }) {
  const [open, setOpen] = useState(true)

  return (
    <div data-provider={name}>
      <button className="sb-prov-hdr" onClick={() => setOpen(o => !o)}>
        <span className="dot-p" style={{ width:6, height:6 }} />
        {name}
        <span className={`sb-chevron${open ? '' : ' sb-chevron--closed'}`}>
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
          </svg>
        </span>
      </button>

      {open && conversations.length === 0 && (
        <div className="sb-empty">No conversations yet</div>
      )}

      {open && conversations.map(conv => {
        const active = activeConvId === conv.id
        const cancelled = conv.status === 'cancelled'
        return (
          <Link
            key={conv.id}
            to={cancelled ? '#' : `/c/${conv.id}`}
            data-provider={name}
            className={`sb-conv${active ? ' sb-conv--active' : ''}${cancelled ? ' sb-conv--cancelled' : ''}`}
            style={{ borderLeftColor: active ? 'var(--p-dot)' : undefined }}
          >
            <span className="dot-p" style={{ width:5, height:5 }} />
            <span className={`sb-conv__title${active ? ' sb-conv__title--bold' : ''}`}>{conv.title}</span>
            {!cancelled && (
              <button
                className="sb-conv__del"
                onClick={e => onCancel(e, conv.id)}
                title="End conversation"
              >
                <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                  <path d="M1 1L8 8M8 1L1 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
                </svg>
              </button>
            )}
          </Link>
        )
      })}
    </div>
  )
}

export default function Sidebar() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { conversationId } = useParams()
  const [conversations, setConversations] = useState([])
  const [providers, setProviders] = useState([])
  const isAnalytics = pathname === '/analytics'

  const load = async () => {
    try { const { data } = await listConversations(); setConversations(data) } catch {}
    try { const { data } = await getProviders(); setProviders(Object.keys(data)) } catch {}
  }

  useEffect(() => { load(); const id = setInterval(load, 5000); return () => clearInterval(id) }, [pathname])

  const handleCancel = async (e, id) => {
    e.preventDefault(); e.stopPropagation()
    try {
      await cancelConversation(id)
      toast.success('Conversation ended')
      setConversations(prev => prev.map(c => c.id === id ? { ...c, status: 'cancelled' } : c))
      if (conversationId === id) navigate('/')
    } catch { toast.error('Failed to cancel') }
  }

  const byProvider = providers.reduce((acc, p) => {
    acc[p] = conversations.filter(c => c.provider === p)
    return acc
  }, {})

  return (
    <aside className="sidebar">
      {/* Logo */}
      <div className="sb-logo">
        <div className="sb-logo__icon">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M7 1.5L12.5 4.5V9.5L7 12.5L1.5 9.5V4.5L7 1.5Z" stroke="white" strokeWidth="1.2" fill="none"/>
            <circle cx="7" cy="7" r="2" fill="white"/>
          </svg>
        </div>
        <div>
          <div className="sb-logo__name">Inference</div>
          <div className="sb-logo__sub">LOGGER</div>
        </div>
      </div>

      {/* New conversation */}
      <Link to="/" className="sb-new">
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          <path d="M5 1.5V8.5M1.5 5H8.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
        </svg>
        New Conversation
      </Link>

      {/* Analytics nav */}
      <Link to="/analytics" className={`sb-nav${isAnalytics ? ' sb-nav--active' : ''}`}>
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path d="M2 10L4.5 7L7 9L9.5 5L12 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        Analytics
      </Link>

      {/* Providers label */}
      <div className="sb-section">PROVIDERS</div>

      {/* Conversations grouped by provider */}
      <div className="sb-scroll">
        {providers.map(p => (
          <ProviderSection
            key={p}
            name={p}
            conversations={byProvider[p] || []}
            activeConvId={conversationId}
            onCancel={handleCancel}
          />
        ))}
      </div>

      {/* Footer */}
      <div className="sb-footer">
        <span className="sb-footer__text">All inference logged</span>
        <button className="sb-footer__btn" title="Settings">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <circle cx="6.5" cy="6.5" r="2" stroke="currentColor" strokeWidth="1.1"/>
            <path d="M6.5 1v1.2M6.5 10.8V12M1 6.5h1.2M10.8 6.5H12M2.6 2.6l.85.85M9.55 9.55l.85.85M2.6 10.4l.85-.85M9.55 3.45l.85-.85" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/>
          </svg>
        </button>
      </div>
    </aside>
  )
}
