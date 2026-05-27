import axios from 'axios'

const api = axios.create({ baseURL: '/api' })

export const getProviders = () => api.get('/providers')
export const createConversation = (data) => api.post('/conversations', data)
export const listConversations = () => api.get('/conversations')
export const getConversation = (id) => api.get(`/conversations/${id}`)
export const cancelConversation = (id) => api.delete(`/conversations/${id}`)
export const getMessages = (id) => api.get(`/conversations/${id}/messages`)

export async function* streamChat(conversationId, content) {
  const resp = await fetch(`/api/conversations/${conversationId}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, stream: true }),
  })
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop()
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        try {
          yield JSON.parse(line.slice(6))
        } catch {}
      }
    }
  }
}

//const ingestion = axios.create({ baseURL: 'http://localhost:8001' })
const ingestion = axios.create({ baseURL: '/ingestion' })

export const getMetrics = () => ingestion.get('/metrics')
export const getLogs = (params) => ingestion.get('/logs', { params })