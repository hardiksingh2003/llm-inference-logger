import { useState, useEffect } from 'react'
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from 'recharts'
import { motion } from 'framer-motion'
import { getMetrics, getLogs } from '../api'

const PROV_COLORS = ['#3ecf8e', '#60a5fa', '#f59e0b', '#a78bfa', '#ef4444']
const AXIS_STYLE  = { fontSize:10, fill:'#444', fontFamily:'IBM Plex Mono, monospace' }

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  return (
    <div className="custom-tooltip">
      {payload.map((p, i) => (
        <div key={i} style={{ color: p.color || '#e0e0e0', marginBottom:2 }}>
          <span style={{ color:'#555', marginRight:6 }}>{p.name}</span>
          {typeof p.value === 'number' ? p.value.toLocaleString() : p.value}
          {(p.name?.includes('ms') || p.dataKey === 'latency') ? 'ms' : ''}
        </div>
      ))}
    </div>
  )
}

function StatCard({ label, value, sub, accent, delay=0 }) {
  return (
    <motion.div
      className="analytics__stat-card"
      initial={{ opacity:0, y:12 }}
      animate={{ opacity:1, y:0 }}
      transition={{ delay, duration:.3 }}
    >
      <div className="analytics__stat-accent" style={{ background:`linear-gradient(90deg,${accent}60 0%,transparent 60%)` }} />
      <div className="analytics__stat-label">{label}</div>
      <div className="analytics__stat-value">{value ?? '—'}</div>
      {sub && <div className="analytics__stat-sub">{sub}</div>}
    </motion.div>
  )
}

function ChartCard({ title, children, delay=0, full=false }) {
  return (
    <motion.div
      className={full ? 'analytics__chart-full' : 'analytics__chart-card'}
      initial={{ opacity:0, y:12 }}
      animate={{ opacity:1, y:0 }}
      transition={{ delay, duration:.3 }}
    >
      <div className="analytics__chart-title">{title}</div>
      {children}
    </motion.div>
  )
}

const fmtMs  = v => v == null ? '—' : `${Math.round(v).toLocaleString()}ms`
const fmtNum = v => v == null ? '—' : Math.round(v).toLocaleString()

export default function Analytics() {
  const [metrics, setMetrics] = useState(null)
  const [logs, setLogs]       = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(null)
  const [ts, setTs]           = useState(null)

  const load = async () => {
    try {
      setError(null)
      const [mRes, lRes] = await Promise.all([getMetrics(), getLogs({ limit:100 })])
      setMetrics(mRes.data); setLogs(lRes.data)
      setTs(new Date().toLocaleTimeString())
    } catch {
      setError('Cannot reach ingestion service — is it running on :8001?')
    } finally { setLoading(false) }
  }

  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t) }, [])

  if (loading) return (
    <div className="analytics">
      <div className="analytics__center">
        <div className="analytics__spinner" />
        <span className="analytics__spin-lbl">loading metrics…</span>
      </div>
    </div>
  )

  if (error) return (
    <div className="analytics">
      <div className="analytics__center">
        <div className="analytics__err-icon">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <circle cx="9" cy="9" r="7.5" stroke="#ef4444" strokeWidth="1.2"/>
            <path d="M9 5.5V9.5M9 12.5V12.5" stroke="#ef4444" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
        </div>
        <p className="analytics__err-msg">{error}</p>
        <button className="analytics__retry" onClick={load}>Retry</button>
      </div>
    </div>
  )

  const m = metrics || {}
  const errorRate = m.error_rate_pct ?? 0

  const latencySeries = (m.latency_series || []).map(p => ({
    latency: p.latency ? Math.round(p.latency) : null,
    status: p.status,
    provider: p.provider,
    t: p.t ? new Date(p.t).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }) : '',
  }))

  const throughputData = Object.entries(
    (m.latency_series || []).reduce((acc, p) => {
      const k = p.t ? p.t.slice(11,16) : '?'
      acc[k] = (acc[k] || 0) + 1
      return acc
    }, {})
  ).slice(-20).map(([t, count]) => ({ t, count }))

  return (
    <div className="analytics">
      {/* Header */}
      <div className="analytics__hdr">
        <span className="analytics__hdr-title">Analytics</span>
        <div className="analytics__hdr-right">
          {ts && <span className="analytics__ts">Updated {ts}</span>}
          <button className="analytics__refresh" onClick={load}>
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
              <path d="M9.5 5.5C9.5 7.7 7.7 9.5 5.5 9.5C3.3 9.5 1.5 7.7 1.5 5.5C1.5 3.3 3.3 1.5 5.5 1.5C6.8 1.5 8 2.1 8.7 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
              <path d="M9.5 1.5V3.5H7.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            Refresh
          </button>
        </div>
      </div>

      <div className="analytics__body">
        <div className="analytics__inner">

          {/* Stat cards */}
          <div className="analytics__stat-grid">
            <StatCard label="Total Requests"  value={fmtNum(m.total_requests)} sub="all time"            accent="#3ecf8e" delay={0}   />
            <StatCard label="Avg Latency"      value={fmtMs(m.avg_latency_ms)}  sub={`p99: ${fmtMs(m.p99_latency_ms)}`} accent="#60a5fa" delay={.05} />
            <StatCard label="Error Rate"       value={`${errorRate}%`}          sub={`${m.total_errors ?? 0} errors`}    accent={errorRate > 5 ? '#ef4444' : '#f59e0b'} delay={.1}  />
            <StatCard label="Total Tokens"     value={fmtNum(m.total_tokens)}   sub="across all calls"  accent="#a78bfa" delay={.15} />
          </div>

          {/* Charts row */}
          <div className="analytics__chart-grid">
            <ChartCard title="Latency over time (ms)" delay={.2}>
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={latencySeries}>
                  <defs>
                    <linearGradient id="latGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor="#3ecf8e" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#3ecf8e" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,.05)"/>
                  <XAxis dataKey="t" tick={AXIS_STYLE} tickLine={false} axisLine={false}/>
                  <YAxis tick={AXIS_STYLE} tickLine={false} axisLine={false} width={50}/>
                  <Tooltip content={<CustomTooltip />}/>
                  <Area type="monotone" dataKey="latency" name="latency ms" stroke="#3ecf8e" fill="url(#latGrad)" strokeWidth={1.5} dot={false}/>
                </AreaChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Throughput (requests / minute)" delay={.25}>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={throughputData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,.05)"/>
                  <XAxis dataKey="t" tick={AXIS_STYLE} tickLine={false} axisLine={false}/>
                  <YAxis tick={AXIS_STYLE} tickLine={false} axisLine={false} width={30}/>
                  <Tooltip content={<CustomTooltip />}/>
                  <Bar dataKey="count" name="requests" radius={[3,3,0,0]}>
                    {throughputData.map((_, i) => <Cell key={i} fill="#60a5fa" fillOpacity={.7}/>)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {/* Per-provider breakdown */}
          {(m.per_provider || []).length > 0 && (
            <ChartCard title="Provider breakdown" delay={.3} full>
              <div className="analytics__table-wrap">
                <table className="analytics__table">
                  <thead>
                    <tr>
                      <th>Provider</th><th>Calls</th><th>Avg Latency</th>
                      <th>Tokens</th><th>Errors</th><th>Error Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.per_provider.map((r, i) => (
                      <tr key={r.provider}>
                        <td style={{ color: PROV_COLORS[i % PROV_COLORS.length] }}>{r.provider}</td>
                        <td>{r.calls.toLocaleString()}</td>
                        <td>{fmtMs(r.avg_latency_ms)}</td>
                        <td>{(r.total_tokens || 0).toLocaleString()}</td>
                        <td>{r.errors}</td>
                        <td>
                          <span className={`analytics__badge ${r.error_rate > 5 ? 'analytics__badge--err' : 'analytics__badge--ok'}`}>
                            {r.error_rate}%
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>
          )}

          {/* Recent logs */}
          {logs.length > 0 && (
            <ChartCard title="Recent inference logs" delay={.35} full>
              <div className="analytics__table-wrap">
                <table className="analytics__table">
                  <thead>
                    <tr>
                      <th>Time</th><th>Provider</th><th>Model</th>
                      <th>Status</th><th>Latency</th><th>Tokens</th><th>Preview</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.slice(0, 50).map(r => (
                      <tr key={r.id}>
                        <td>{r.ingested_at ? new Date(r.ingested_at).toLocaleTimeString() : '—'}</td>
                        <td>{r.provider}</td>
                        <td>{r.model}</td>
                        <td>
                          <span className={`analytics__badge ${r.status === 'error' ? 'analytics__badge--err' : 'analytics__badge--ok'}`}>
                            {r.status}
                          </span>
                        </td>
                        <td>{fmtMs(r.latency_ms)}</td>
                        <td>{r.total_tokens || 0}</td>
                        <td style={{ maxWidth:200, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                          {r.input_preview || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>
          )}

        </div>
      </div>
    </div>
  )
}
